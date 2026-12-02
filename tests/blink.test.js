// Blink cameras (stage 2). No network and no Blink account. Run: node --test tests/blink.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeBlink, pruneSnapshots, snapshotFile, statusText, GAP_MS } from '../server/blink.js';
import { classify } from '../server/approvals.js';
import { unattendedBlock } from '../server/agent.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'blink-'));
const OK = { ok: true, systems: [{ name: 'Home', armed: true }], hubs: [{ name: 'Hub', status: 'online' }], cameras: [{ name: 'Yard', where: 'outdoor', online: true, battery: 'ok', motion: false }] };

test('a disarm needs his yes even in trust mode; arm, status and a picture do not', () => {
  for (const trust of [true, false]) {
    assert.equal(classify('mcp__watson__blink', { action: 'disarm' }, { trust })?.keep, true);
    for (const action of ['status', 'arm', 'snapshot']) assert.equal(classify('mcp__watson__blink', { action }, { trust }), null);
  }
});

test('the helper and the token file cannot be reached around the gate', () => {
  for (const command of ['~/blink-venv/bin/python scripts/blink/blink_ctl.py disarm', 'cat data/blink-auth.json', 'python3 x/blink_signin.py status', 'python3 -c "import blinkpy"']) {
    assert.equal(classify('Bash', { command }, { trust: true })?.keep, true, command);
  }
  assert.equal(classify('Read', { file_path: '/x/data/blink-auth.json' }, { trust: true })?.keep, true);
  assert.equal(classify('Grep', { path: '/x/data/blink-auth.json' }, { trust: true })?.keep, true);
  assert.equal(classify('Bash', { command: 'grep -n blinkMark cloudflare-worker.js' }, { trust: false }), null);
});

test('unattended routines get status only', () => {
  assert.equal(unattendedBlock('mcp__watson__blink', { action: 'status' }), null);
  for (const action of ['arm', 'disarm', 'snapshot']) assert.ok(unattendedBlock('mcp__watson__blink', { action }));
});

test('each kind at most once a minute, and a fresh status is reused', async () => {
  let t = 1e9; const calls = [];
  const b = makeBlink({ now: () => t, run: async (a) => { calls.push(a[0]); return a[0] === 'status' ? OK : { ok: true, armed: a[0] === 'arm', confirmed: true }; } });
  await b.status();
  assert.equal((await b.status()).cached, true);
  assert.equal((await b.arm(false)).ok, true);
  assert.equal((await b.status()).systems[0].armed, false); // the kept status follows the change
  assert.match((await b.arm(true)).error, /just asked/);
  assert.equal((await b.status()).systems[0].armed, false);
  assert.deepEqual(calls, ['status', 'disarm']);
  t += GAP_MS + 1;
  await b.arm(true);
  assert.deepEqual(calls, ['status', 'disarm', 'arm']);
});

test('two requests at once: the second is refused', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const b = makeBlink({ dir: tmp(), run: async () => { await gate; return OK; } });
  const first = b.status();
  assert.match((await b.snapshot('Yard')).error, /busy/);
  release();
  assert.equal((await first).ok, true);
});

test('a picture gets a plain file name inside the folder', async () => {
  const dir = tmp(); let args;
  const b = makeBlink({ dir, now: () => 5, run: async (a) => { args = a; return { ok: true, camera: 'Yard', bytes: 3 }; } });
  const r = await b.snapshot('../../Yard & Drive');
  assert.equal(r.file, 'yard-drive-5.jpg');
  assert.equal(path.dirname(args[2]), dir);
});

test('only plain picture names are served', () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'yard-1.jpg'), 'x');
  assert.ok(snapshotFile('yard-1.jpg', dir));
  for (const n of ['../blink-auth.json', 'yard-2.jpg', 'yard-1.png', '..%2fx.jpg', '', null]) assert.equal(snapshotFile(n, dir), null);
});

test('pictures older than 7 days go; newer ones and other files stay', () => {
  const dir = tmp(); const now = Date.now();
  for (const [f, days] of [['old-1.jpg', 7.1], ['new-1.jpg', 6.9], ['notes.txt', 30]]) {
    const p = path.join(dir, f), s = (now - days * 864e5) / 1000;
    fs.writeFileSync(p, 'x'); fs.utimesSync(p, s, s);
  }
  assert.equal(pruneSnapshots(now, dir), 1);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['new-1.jpg', 'notes.txt']);
});

test('the status reads plainly', () => {
  assert.equal(statusText(OK), 'System Home: armed\nHub Hub: online\noutdoor Yard: online, motion off, battery ok');
  assert.equal(statusText({ ok: false, error: 'x' }), 'x');
});
