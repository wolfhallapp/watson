// D&D pre-game check on table-on (Night Shift 12/17): turning table mode on runs Wolf Hall's read-only
// scripts/dnd-preflight.mjs --live and hands the Oracle its findings; a missing script or failed check stays quiet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { findPreflightDir, preflightDnd } from '../server/dnd-session.js';

test('the checkout: only one that has scripts/dnd-preflight.mjs', () => {
  assert.equal(findPreflightDir(['/a', '/b'], (p) => p === '/b/scripts/dnd-preflight.mjs'), '/b');
  assert.equal(findPreflightDir(['/a'], () => false), null);
});

test('exit 0 = all clear; exit 2 = the findings, with a cue to tell Horace; it runs --live in that folder', async () => {
  let call;
  const clear = await preflightDnd({ dir: '/wh', run: (cmd, args, opts, cb) => { call = { args, cwd: opts.cwd }; cb(null, 'All clear.\n', ''); } });
  assert.deepEqual(call, { args: ['scripts/dnd-preflight.mjs', '--live'], cwd: '/wh' });
  assert.deepEqual(clear, { ok: true, clear: true, text: 'Pre-game check: all clear.' });
  const found = await preflightDnd({ dir: '/wh', run: (c, a, o, cb) => cb(Object.assign(new Error('x'), { code: 2 }), 'Rumble: still marked: Temp HP 4\n', '') });
  assert.equal(found.clear, false);
  assert.match(found.text, /^Pre-game check \(tell Horace/);
  assert.match(found.text, /Temp HP 4/);
});

test('no script, a read failure (exit 1) or a timeout says nothing and never throws', async () => {
  assert.equal((await preflightDnd({ dir: null })).text, '');
  assert.equal((await preflightDnd({ dir: '/wh', run: (c, a, o, cb) => cb(Object.assign(new Error('x'), { code: 1 }), '', 'dnd-preflight: 500') })).text, '');
  assert.equal((await preflightDnd({ dir: '/wh', run: (c, a, o, cb) => cb(Object.assign(new Error('t'), { code: null, killed: true }), '', '') })).text, '');
});

test('the dnd_table tool runs the check on on (and only on on)', () => {
  const src = fs.readFileSync(new URL('../server/tools.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ preflightDnd, saveDndSession \} from '\.\/dnd-session\.js'/);
  assert.match(src, /const check = action === 'on' \? \(await preflightDnd\(\)\)\.text : '';/);
  assert.match(src, /\$\{check \? `\\n\$\{check\}` : ''\}/);
});

// End to end with the real Wolf Hall script (when a checkout has it) against a fake worker serving session 2's end state.
const WH = [process.env.DND_WH_DIR, path.join(os.homedir(), 'night', 'wolf-hall-next'), path.join(os.homedir(), 'projects', 'wolf-hall-app')]
  .filter(Boolean).find((d) => fs.existsSync(path.join(d, 'scripts', 'dnd-preflight.mjs')));
const STATE = path.join(process.env.WATSON_DATA || '/mnt/c/Users/Owner/Documents/watson/data', 'dnd', 'state-2026-12-12-session2-end.json');
test('real script: session 2 end state shows the leftovers', { skip: !WH || !fs.existsSync(STATE) ? 'no checkout with the script or no saved state' : false }, async () => {
  const body = fs.readFileSync(STATE, 'utf8');
  let key = null;
  const srv = http.createServer((req, res) => { key = req.headers['x-worker-key']; res.setHeader('content-type', 'application/json'); res.end(req.url === '/dnd/state' ? body : '{}'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  fs.writeFileSync(path.join(tmp, 'k'), 'test-key\n');
  const old = { u: process.env.WORKER_URL, k: process.env.WH_KEY_FILE };
  process.env.WORKER_URL = `http://127.0.0.1:${srv.address().port}`;
  process.env.WH_KEY_FILE = path.join(tmp, 'k');
  try {
    const r = await preflightDnd({ dir: WH });
    assert.equal(key, 'test-key');
    assert.equal(r.clear, false, r.text);
    assert.match(r.text, /Guidance|Shield of Faith|Temp HP/);
  } finally {
    if (old.u === undefined) delete process.env.WORKER_URL; else process.env.WORKER_URL = old.u;
    if (old.k === undefined) delete process.env.WH_KEY_FILE; else process.env.WH_KEY_FILE = old.k;
    srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
});
