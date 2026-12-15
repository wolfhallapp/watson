// 12/15 (Night Shift): restarts never cut off a phone question. On 12/14 at 10:50 a restart killed Morpheus mid-answer to
// Horace's "I'm struggling mentally today" and left his phone stuck on "thinking".
//  - The server counts app questions being answered (server/inflight.js) and shows them in the Oracle's welcome;
//    busy-all prints them, so both restart scripts wait for them (and for every live agent).
//  - The Line saves each question it takes, and the next server answers the ones a restart cut off at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as inflight from '../server/inflight.js';
import { processLine, processHubAsk, lineSeen } from '../server/line.js';
import { processPending } from '../server/workshop.js';
import { welcomeLines, AGENTS } from '../scripts/busy-all.mjs';

const run = promisify(execFile);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpFile = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'oracle-inflight-')), 'line', 'inflight.json');
const fakeHub = () => ({ open: true, sent: [], send(m) { this.sent.push(m); return true; } });

test('inflight: lanes count while a question is answered and clear after', () => {
  inflight._reset();
  inflight.begin('line', 'a1'); inflight.begin('line', 'a2'); inflight.begin('workshop', 'w1');
  assert.deepEqual(inflight.busyLanes(), { line: 2, workshop: 1 });
  inflight.end('line', 'a1'); inflight.end('workshop', 'w1');
  assert.deepEqual(inflight.busyLanes(), { line: 1 });
  inflight.end('line', 'a2');
  assert.deepEqual(inflight.busyLanes(), {});
});

test('inflight file: taken questions survive, finished ones drop, old ones are left to Wolf Hall', () => {
  const f = tmpFile(), now = Date.parse('2026-12-15T10:50:00Z');
  inflight.saveTaken(f, { id: 'm1', person: 'Horace', agent: 'morpheus', question: 'struggling' }, null, now);
  inflight.saveTaken(f, { id: 't1', person: 'Taylor', agent: 'oracle', question: 'hi' }, { briefing: { x: 1 } }, now);
  inflight.saveTaken(f, { id: 'old', person: 'Horace', agent: 'oracle', question: 'x' }, null, now - 40 * 60000);
  inflight.saveTaken(f, { id: 'done', person: 'Horace', agent: 'oracle', question: 'y' }, null, now);
  inflight.dropTaken(f, 'done');
  const left = inflight.takeLeftovers(f, now + 60000);
  assert.deepEqual(left.map((x) => x.chat.id), ['m1', 't1']);
  assert.deepEqual(left[1].ctx, { briefing: { x: 1 } });
  assert.deepEqual(inflight.takeLeftovers(f, now + 60000), [], 'taken once: the file is emptied');
  assert.deepEqual(inflight.takeLeftovers(path.join(os.tmpdir(), 'no-such-dir-xyz', 'f.json')), [], 'no file: nothing');
});

test('processLine answers the questions a restart cut off first, with Taylor\'s saved context', async () => {
  inflight._reset(); lineSeen.clear();
  const calls = [];
  const fetcher = async (m, p, b) => { calls.push([m, p, b?.status]); return p === '/line/pending' ? { status: 200, json: { pending: [] } } : { status: 200, json: {} }; };
  const resume = [
    { chat: { person: 'Horace', id: 'mmmmmmmm01', agent: 'morpheus', question: "I'm struggling mentally today" }, at: Date.now() },
    { chat: { person: 'Taylor', id: 'tttttttt01', agent: 'oracle', question: 'Good morning' }, ctx: { briefing: { x: 7 } }, at: Date.now() },
  ];
  const n = await processLine({ agents: { morpheus: { name: 'M' } }, fetcher, live: async (a) => `${a.name} is here`, taylor: async (_c, ctx) => `brief ${ctx.briefing?.x}`, resume, log: {} });
  assert.equal(n, 2);
  assert.deepEqual(calls.filter((c) => c[0] === 'PATCH').map((c) => `${c[1]} ${c[2]}`), [
    '/line/Horace/mmmmmmmm01 Working', '/line/Horace/mmmmmmmm01 Answered', '/line/Taylor/tttttttt01 Working', '/line/Taylor/tttttttt01 Answered']);
  assert.deepEqual(inflight.busyLanes(), {});
});

test('processLine: a resumed question Wolf Hall already lists is answered once; one already answered is skipped', async () => {
  inflight._reset(); lineSeen.clear();
  let asked = 0;
  const fetcher = async (m, p, b) => {
    if (p === '/line/pending') return { status: 200, json: { pending: [{ person: 'Horace', id: 'aaaaaaaa11', agent: 'oracle', question: 'hi' }] } };
    if (p === '/line/Horace/aaaaaaaa12' && b?.status === 'Working') return { status: 200, json: { ok: true, skipped: 'already answered' } };
    return { status: 200, json: {} };
  };
  const resume = [{ chat: { person: 'Horace', id: 'aaaaaaaa11', agent: 'oracle', question: 'hi' }, at: Date.now() },
    { chat: { person: 'Horace', id: 'aaaaaaaa12', agent: 'oracle', question: 'done before' }, at: Date.now() }];
  const n = await processLine({ agents: { oracle: {} }, fetcher, live: async () => { asked++; return 'ok'; }, resume, log: {} });
  assert.equal(n, 1); assert.equal(asked, 1);
});

test('processLine: busy while answering, saved to the file, and both cleared when done (or failed)', async () => {
  inflight._reset(); lineSeen.clear();
  const f = tmpFile();
  const fetcher = async (m, p) => p === '/line/pending' ? { status: 200, json: { pending: [
    { person: 'Horace', id: 'bbbbbbbb11', agent: 'oracle', question: 'one' }, { person: 'Horace', id: 'bbbbbbbb12', agent: 'oracle', question: 'two' }] } } : { status: 200, json: {} };
  const during = [];
  const live = async (_a, prompt) => {
    during.push([inflight.busyLanes().line, JSON.parse(readFileSync(f, 'utf8')).map((x) => x.chat.id)]);
    if (prompt.includes('two')) throw new Error('down');
    return 'ok';
  };
  await processLine({ agents: { oracle: {} }, fetcher, live, inflightFile: f, log: { warn() {} } });
  assert.deepEqual(during, [[1, ['bbbbbbbb11']], [1, ['bbbbbbbb12']]]);
  assert.deepEqual(inflight.busyLanes(), {});
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), []);
});

test('processHubAsk: busy while streaming, saved, and cleared after', async () => {
  inflight._reset(); lineSeen.clear();
  const f = tmpFile();
  let seen = null;
  const live = async (_a, _p, { onPart } = {}) => { seen = [inflight.busyLanes().line, existsSync(f) && JSON.parse(readFileSync(f, 'utf8')).length]; onPart?.('Here.'); return 'Here.'; };
  const ok = await processHubAsk({ person: 'Horace', id: 'cccccccc11', agent: 'morpheus', question: 'hi' },
    { agents: { morpheus: {} }, hub: fakeHub(), fetcher: async () => ({ status: 200 }), live, clip: null, log: {}, inflightFile: f });
  assert.equal(ok, true);
  assert.deepEqual(seen, [1, 1]);
  assert.deepEqual(inflight.busyLanes(), {});
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), []);
});

test('the Workshop Helper counts as busy while it answers Jake', async () => {
  inflight._reset();
  let during = null;
  const fetcher = async (m, p) => p === '/workshop/pending' ? { status: 200, json: { pending: [{ id: 'w1', question: 'how do I' }] } } : { status: 200, json: {} };
  await processPending({ fetcher, run: async () => { during = inflight.busyLanes(); return { answer: 'like this', changes: [] }; }, log: {} });
  assert.deepEqual(during, { workshop: 1 });
  assert.deepEqual(inflight.busyLanes(), {});
});

test('busy-all: every live agent by default, and the helpers from the Oracle\'s welcome', () => {
  assert.deepEqual(AGENTS, ['oracle', 'architect', 'trinity', 'morpheus', 'keymaster', 'persephone']);
  assert.deepEqual(welcomeLines({ agent: 'oracle', status: { busy: false }, helpers: {} }), ['oracle: idle', 'helpers: idle']);
  assert.deepEqual(welcomeLines({ agent: 'oracle', status: { busy: false } }), ['oracle: idle', 'helpers: idle'], 'an older server: nothing to wait for');
  assert.deepEqual(welcomeLines({ agent: 'oracle', status: { busy: true }, helpers: { line: 1, workshop: 2 } }),
    ['oracle: BUSY', 'line: BUSY (1 question being answered)', 'workshop: BUSY (2 questions being answered)']);
  assert.deepEqual(welcomeLines({ agent: 'keymaster', status: { busy: false }, helpers: { line: 1 } }), ['keymaster: idle']);
});

// A throwaway copy of both restart scripts with a fake busy-all.mjs, a no-op sleep and a sandbox HOME (no nvm).
function sandbox(lines) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oracle-restart-'));
  mkdirSync(path.join(dir, 'scripts')); mkdirSync(path.join(dir, 'bin'));
  for (const f of ['restart-when-idle.sh', 'restart-when-all-idle.sh', 'server-pid.sh']) copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  writeFileSync(path.join(dir, 'scripts', 'busy-all.mjs'), `for (const l of ${JSON.stringify(lines)}) console.log(l);\n`);
  writeFileSync(path.join(dir, 'bin', 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const env = { ...process.env, HOME: dir, PS_EXE: '/nonexistent', PATH: `${path.join(dir, 'bin')}:${path.dirname(process.execPath)}:${process.env.PATH}` };
  return { dir, env };
}
const full = ({ dir, env }) => run('bash', ['scripts/restart-when-idle.sh'], { cwd: dir, env, timeout: 30000 }).then((r) => ({ code: 0, ...r }), (e) => e);

test('restart-when-idle.sh waits for the Line and the Workshop Helper too, not only the Oracle', async () => {
  const r = await full(sandbox(['oracle: idle', 'morpheus: idle', 'line: BUSY (1 question being answered)']));
  assert.equal(r.code, 1);
  assert.match(r.stdout, /Still busy after 30 minutes; not restarting\./);
  assert.match(r.stdout, /line: BUSY/, 'says what it waited on');
  const r2 = await full(sandbox(['oracle: idle', 'persephone: BUSY', 'helpers: idle']));
  assert.match(r2.stdout, /Still busy after 30 minutes/);
});

test('restart-when-idle.sh goes ahead when all is idle (and only for its own folder\'s server)', async () => {
  const r = await full(sandbox(['oracle: idle', 'architect: idle', 'trinity: idle', 'morpheus: idle', 'keymaster: idle', 'persephone: idle', 'helpers: idle']));
  assert.equal(r.code, 1);
  assert.match(r.stdout, /No Oracle is running from .*; not restarting\./);
  assert.doesNotMatch(r.stderr, /powershell\.exe: command not found/);
});

test('restart-when-idle.sh uses the shared idle check and the full PowerShell path', () => {
  const src = readFileSync(path.join(ROOT, 'scripts', 'restart-when-idle.sh'), 'utf8');
  assert.match(src, /\. scripts\/restart-when-all-idle\.sh/);
  assert.match(src, /all_idle/);
  assert.match(src, /pid=\$\(server_pid\)/);
  assert.match(src, /\/mnt\/c\/Windows\/System32\/WindowsPowerShell\/v1\.0\/powershell\.exe/);
});
