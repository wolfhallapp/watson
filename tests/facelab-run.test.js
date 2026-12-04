// scripts/facelab-run.sh (12/3): her Face Lab starts with the Oracle, comes back if it dies, never runs twice,
// leaves a hand-started lab alone, and stops when the Oracle is gone or run.sh is stopped. ORACLE_FACE=0 = off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fake lab: listens on FACELAB_PORT (404 like the real one), notes each start and a clean stop.
const FAKE_LAB = `const fs = require('fs');
fs.appendFileSync('lab-starts', process.pid + '\\n');
const s = require('http').createServer((q, r) => { r.statusCode = 404; r.end('not found'); });
s.on('error', () => process.exit(3));
s.listen(+process.env.FACELAB_PORT, '127.0.0.1');
process.on('SIGTERM', () => { fs.appendFileSync('lab-stops', process.pid + '\\n'); process.exit(0); });`;

function sandbox(dotEnv) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oracle-facelab-'));
  mkdirSync(path.join(dir, 'scripts')); mkdirSync(path.join(dir, 'server'));
  for (const f of ['run-lib.sh', 'facelab-run.sh']) copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  writeFileSync(path.join(dir, 'server', 'facelab.js'), FAKE_LAB);
  writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}');
  if (dotEnv) writeFileSync(path.join(dir, '.env'), dotEnv);
  return dir;
}
const listen = (code = 200) => new Promise((res) => { const s = http.createServer((q, r) => { r.statusCode = code; r.end('ok'); }).listen(0, '127.0.0.1', () => res(s)); });
const freePort = async () => { const s = await listen(); const p = s.address().port; await new Promise((r) => s.close(r)); return String(p); };
const env = (dir, extra) => ({ ...process.env, HOME: dir, PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`, FACELAB_CHECK_S: '1', ...extra });
const lib = (dir, cmd, extra) => run('bash', ['-c', `. scripts/run-lib.sh; ${cmd}`], { cwd: dir, env: env(dir, extra), timeout: 40000 });
const lines = (dir, f) => (existsSync(path.join(dir, f)) ? readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean) : []);
const until = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(200); } return false; };
const alive = (pid) => { try { process.kill(+pid, 0); return true; } catch { return false; } };

test('env_value: environment, then .env, then the default', async () => {
  const dir = sandbox('ORACLE_FACE=0 # off\nFACELAB_PORT=9001\n');
  assert.equal((await lib(dir, 'env_value ORACLE_FACE 1', { ORACLE_FACE: '' })).stdout.trim(), '0');
  assert.equal((await lib(dir, 'env_value ORACLE_FACE 1', { ORACLE_FACE: '1' })).stdout.trim(), '1');
  assert.equal((await lib(dir, 'facelab_port', { FACELAB_PORT: '' })).stdout.trim(), '9001');
  assert.equal((await lib(sandbox(''), 'facelab_port', { FACELAB_PORT: '' })).stdout.trim(), '8790');
});

test('the lab starts with the Oracle, comes back if it dies, runs once, and stops with the supervisor', async () => {
  const oracle = await listen();
  const labPort = await freePort();
  const dir = sandbox('');
  const e = { WATSON_PORT: String(oracle.address().port), FACELAB_PORT: labPort, ORACLE_FACE: '' };
  try {
    await lib(dir, 'facelab_start; facelab_start', e); // the second start finds the lock held
    assert.ok(await until(() => lines(dir, 'lab-starts').length === 1), 'the lab started');
    await sleep(2500);
    assert.equal(lines(dir, 'lab-starts').length, 1, 'only one lab, from one supervisor');
    const sup = (await lib(dir, 'cat "$(facelab_lock)"', e)).stdout.trim();
    assert.ok(/^\d+$/.test(sup) && alive(sup), 'the supervisor runs and its pid is in the lock file');

    process.kill(+lines(dir, 'lab-starts')[0], 'SIGKILL'); // the lab dies
    assert.ok(await until(() => lines(dir, 'lab-starts').length === 2, 20000), 'started again');

    await lib(dir, 'facelab_stop', e);
    const second = lines(dir, 'lab-starts')[1];
    assert.deepEqual(lines(dir, 'lab-stops'), [second], 'the running lab got a clean stop\n' + readFileSync(path.join(dir, 'data', 'facelab', 'lab.log'), 'utf8'));
    assert.ok(!alive(second) && !alive(sup), 'lab and supervisor are gone');
    assert.match(readFileSync(path.join(dir, 'data', 'facelab', 'lab.log'), 'utf8'), /starting it again[\s\S]*stopped$/m);
  } finally { oracle.close(); }
});

test('a lab already on the port (started by hand) is left alone', async () => {
  const oracle = await listen();
  const other = await listen(404);
  const dir = sandbox('');
  const e = { WATSON_PORT: String(oracle.address().port), FACELAB_PORT: String(other.address().port), ORACLE_FACE: '' };
  try {
    await lib(dir, 'facelab_start', e);
    await sleep(3000);
    assert.equal(lines(dir, 'lab-starts').length, 0, 'no second lab');
    other.close();
    assert.ok(await until(() => lines(dir, 'lab-starts').length === 1), 'takes over once that lab is gone');
  } finally { await lib(dir, 'facelab_stop', e); oracle.close(); }
});

test('no Oracle for the grace time: the lab stops and the supervisor exits', async () => {
  const dir = sandbox('');
  const e = { WATSON_PORT: await freePort(), FACELAB_PORT: await freePort(), FACELAB_GRACE_S: '4', ORACLE_FACE: '' };
  await lib(dir, 'facelab_start', e);
  assert.ok(await until(() => lines(dir, 'lab-starts').length === 1), 'the lab started');
  assert.ok(await until(() => lines(dir, 'lab-stops').length === 1, 15000), 'stopped after the grace time');
  assert.match(readFileSync(path.join(dir, 'data', 'facelab', 'lab.log'), 'utf8'), /no Oracle on \d+ for 4s; stopping/);
});

test('ORACLE_FACE=0 in .env: no lab at all', async () => {
  const oracle = await listen();
  const dir = sandbox('ORACLE_FACE=0\n');
  const e = { WATSON_PORT: String(oracle.address().port), FACELAB_PORT: await freePort(), ORACLE_FACE: '' };
  try {
    await lib(dir, 'facelab_start', e);
    await sleep(2500);
    assert.equal(lines(dir, 'lab-starts').length, 0);
    assert.ok(!existsSync(path.join(dir, 'data')), 'the supervisor never ran');
  } finally { oracle.close(); }
});
