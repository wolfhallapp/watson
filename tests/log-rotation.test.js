// Log rotation (12/12): data/server.log had grown to 40 MB and data/night-history.jsonl to 6.5 MB, never rotated.
// Both now rotate like data/voice-log.jsonl: past the limit the file becomes <file>.1 (replacing the old .1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { rotateIfBig, makeHistory, HISTORY_MAX } from '../server/store.js';
import { DATA_DIR } from '../server/config.js';
import { NIGHT } from '../server/agent.js';

const run = promisify(execFile);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('rotateIfBig: over the limit the file becomes .1, replacing the old .1; under it nothing moves', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rot-')), f = path.join(dir, 'a.log');
  assert.equal(HISTORY_MAX, 5_000_000);
  assert.equal(rotateIfBig(f, 10), false, 'missing file: nothing to do');
  fs.writeFileSync(f, 'small');
  assert.equal(rotateIfBig(f, 10), false);
  fs.writeFileSync(f + '.1', 'very old');
  fs.writeFileSync(f, 'x'.repeat(11));
  assert.equal(rotateIfBig(f, 10), true);
  assert.equal(fs.existsSync(f), false);
  assert.equal(fs.readFileSync(f + '.1', 'utf8'), 'x'.repeat(11), 'one old copy: the previous .1 is replaced');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a history with maxBytes rotates before an append and recent() still reads across into .1', () => {
  const name = `test-rotate-${process.pid}.jsonl`, f = path.join(DATA_DIR, name);
  try {
    const h = makeHistory(name, { maxBytes: 200 });
    for (let i = 0; i < 6; i++) h.append({ role: 'night', text: `entry ${i} ` + 'y'.repeat(40) });
    assert.ok(fs.existsSync(f + '.1'), 'rotated');
    assert.ok(fs.statSync(f).size <= 200 + 120, 'the live file stays small');
    const got = h.recent(4).map((e) => e.text.split(' ')[1]);
    assert.deepEqual(got, ['2', '3', '4', '5'], 'the newest entries, oldest first, even right after a rotation');
    // A history without maxBytes never rotates (the Oracle's own history.jsonl is searched by the desk log).
    const plain = makeHistory(name);
    fs.rmSync(f + '.1');
    plain.append({ text: 'z'.repeat(300) });
    assert.equal(fs.existsSync(f + '.1'), false);
  } finally { for (const x of [f, f + '.1']) fs.rmSync(x, { force: true }); }
});

test('the Night Shift history rotates at 5 MB', () => {
  const src = fs.readFileSync(new URL('../server/agent.js', import.meta.url), 'utf8');
  assert.match(src, /makeHistory\('night-history\.jsonl', \{ maxBytes: HISTORY_MAX \}\)/);
  assert.equal(typeof NIGHT.history.append, 'function');
});

test('run.sh rotates data/server.log over 5 MB at start and at every restart (rotate_log in run-lib.sh)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rotlog-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(path.join(ROOT, 'scripts', 'run-lib.sh'), path.join(dir, 'scripts', 'run-lib.sh'));
  const lib = (cmd) => run('bash', ['-c', `. scripts/run-lib.sh; ${cmd}`], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'big.log'), 'x'.repeat(30));
  fs.writeFileSync(path.join(dir, 'big.log.1'), 'old');
  fs.writeFileSync(path.join(dir, 'small.log'), 'x'.repeat(5));
  await lib('rotate_log big.log 20; rotate_log small.log 20; rotate_log missing.log 20');
  assert.equal(fs.existsSync(path.join(dir, 'big.log')), false);
  assert.equal(fs.readFileSync(path.join(dir, 'big.log.1'), 'utf8'), 'x'.repeat(30));
  assert.equal(fs.readFileSync(path.join(dir, 'small.log'), 'utf8'), 'x'.repeat(5));
  assert.equal(fs.existsSync(path.join(dir, 'missing.log.1')), false);
  // default limit is 5 MB
  fs.writeFileSync(path.join(dir, 'mid.log'), Buffer.alloc(4_000_000));
  await lib('rotate_log mid.log');
  assert.ok(fs.existsSync(path.join(dir, 'mid.log')), '4 MB stays');
  fs.rmSync(dir, { recursive: true, force: true });
  const sh = fs.readFileSync(path.join(ROOT, 'scripts', 'run.sh'), 'utf8');
  assert.ok(sh.indexOf('rotate_log data/server.log') < sh.indexOf('git pull'), 'before the first write');
  assert.match(sh, /while true; do\n  rotate_log data\/server\.log\n  node server\/index\.js/);
});
