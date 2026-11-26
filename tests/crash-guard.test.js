// server/crash-guard.js (2026-11-26): phonemizer (loaded by the free voices) re-throws every uncaught
// error from inside its own minified file, so the Oracle died with exit 7 and the real error was lost.
// The guard logs the real error; a stray rejected promise no longer takes the Oracle down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describeError, installCrashGuard, uninstallCrashGuard, withoutForeignCrashHandlers } from '../server/crash-guard.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVENTS = ['uncaughtException', 'unhandledRejection'];
const GUARD = pathToFileURL(path.join(ROOT, 'server', 'crash-guard.js')).href;

// Runs a small ES module in a fresh node from the repo (so `phonemizer` resolves) and returns its result.
const child = (code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });

test('describeError gives the stack for an Error and the value otherwise', () => {
  const e = new Error('boom');
  assert.match(describeError(e), /Error: boom\n\s+at /);
  assert.equal(describeError('plain'), 'plain');
  assert.equal(describeError({ code: 7 }), '{"code":7}');
  assert.equal(describeError(undefined), 'undefined');
});

test('withoutForeignCrashHandlers removes only the handlers its import added', async () => {
  const mine = () => {};
  process.on('unhandledRejection', mine);
  const foreignA = () => {}, foreignB = () => {};
  try {
    const out = await withoutForeignCrashHandlers(async () => {
      process.on('uncaughtException', foreignA);
      process.on('unhandledRejection', foreignB);
      return 'loaded';
    });
    assert.equal(out, 'loaded');
    assert.ok(process.listeners('unhandledRejection').includes(mine));
    assert.ok(!process.listeners('unhandledRejection').includes(foreignB));
    assert.ok(!process.listeners('uncaughtException').includes(foreignA));
  } finally {
    process.off('unhandledRejection', mine);
  }
});

test('withoutForeignCrashHandlers still cleans up when the import fails', async () => {
  const foreign = () => {};
  await assert.rejects(withoutForeignCrashHandlers(async () => {
    process.on('uncaughtException', foreign);
    throw new Error('no such module');
  }), /no such module/);
  assert.ok(!process.listeners('uncaughtException').includes(foreign));
});

test('the guard logs a rejection and keeps running; an exception logs its stack and exits 1', () => {
  const lines = [], exits = [];
  const g = installCrashGuard({ log: (l) => lines.push(l), exit: (c) => exits.push(c), now: () => new Date('2026-11-26T07:00:00Z') });
  try {
    assert.equal(installCrashGuard(), g, 'installs once');
    g.onRejection(new Error('poller fetch failed'));
    assert.deepEqual(exits, []);
    assert.match(lines[0], /\[crash\] 2026-11-26T07:00:00.000Z unhandled promise rejection \(kept running\):\nError: poller fetch failed\n\s+at /);
    g.onException(new TypeError('x is not a function'));
    assert.deepEqual(exits, [1]);
    assert.match(lines[1], /uncaught exception, the Oracle will restart:\nTypeError: x is not a function\n\s+at /);
  } finally {
    uninstallCrashGuard();
  }
  assert.ok(!process.listeners('uncaughtException').includes(g.onException));
});

test('before: phonemizer hides an uncaught error behind exit 7', () => {
  const r = child(`await import('phonemizer'); setTimeout(() => { throw new Error('real-cause-1126'); }, 10);`);
  assert.equal(r.status, 7, r.stderr.slice(-500));
});

test('after: with the guard, the real error is logged, a rejection is survived, and the exit is 1', () => {
  const r = child(`
    import { installCrashGuard, withoutForeignCrashHandlers } from ${JSON.stringify(GUARD)};
    installCrashGuard();
    await withoutForeignCrashHandlers(() => import('phonemizer'));
    Promise.reject(new Error('stray-rejection-1126'));
    setTimeout(() => { console.log('still-alive'); throw new Error('real-cause-1126'); }, 50);
  `);
  assert.equal(r.status, 1, r.stderr.slice(-500));
  assert.match(r.stdout, /still-alive/);
  assert.match(r.stderr, /unhandled promise rejection \(kept running\):\nError: stray-rejection-1126/);
  assert.match(r.stderr, /uncaught exception, the Oracle will restart:\nError: real-cause-1126\n\s+at /);
  assert.doesNotMatch(r.stderr, /expectedDataFileDownloads/, 'no minified phonemizer dump');
});

test('tts.js loads kokoro-js through the guard, and index.js installs it', async () => {
  const fs = await import('node:fs');
  const tts = fs.readFileSync(path.join(ROOT, 'server', 'tts.js'), 'utf8');
  const idx = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
  assert.match(tts, /withoutForeignCrashHandlers\(\(\) => import\('kokoro-js'\)\)/);
  assert.doesNotMatch(tts.replace(/withoutForeignCrashHandlers\(\(\) => import\('kokoro-js'\)\)/, ''), /import\('kokoro-js'\)|from 'kokoro-js'/);
  assert.match(idx, /^installCrashGuard\(\);/m);
});

// 12/15 (Night Shift): the guard sat unmerged while the Oracle crashed with exit 7 thirteen more times (11/27-12/15).
test('the real kokoro-js import adds no crash handler when loaded through the guard', async () => {
  const before = EVENTS.map((e) => process.listeners(e).length);
  await withoutForeignCrashHandlers(() => import('kokoro-js'));
  assert.deepEqual(EVENTS.map((e) => process.listeners(e).length), before);
});

test('no other server file loads kokoro-js or phonemizer around the guard', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'server')).filter((n) => n.endsWith('.js') && n !== 'tts.js')) {
    const src = fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
    assert.doesNotMatch(src, /['"](kokoro-js|phonemizer)['"]/, f);
  }
});
