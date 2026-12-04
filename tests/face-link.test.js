// The live Oracle's link to her presence face (front door step 4): plain text for her voice, and a reply handed to
// a fake Face Lab is voiced by "her face", wakes her first after a launch, and falls back to the page when she leaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facelink-'));
fs.writeFileSync(path.join(dir, 'lab.key'), 'k1');
process.env.ORACLE_FACE_KEY_FILE = path.join(dir, 'lab.key');
process.env.ORACLE_FACE_WAKE_MS = '50';
const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
await new Promise((r) => wss.on('listening', r));
process.env.ORACLE_FACE_LAB = `ws://127.0.0.1:${wss.address().port}/facelab/ws`;
const { createFaceLink, faceText } = await import('../server/face-link.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 2000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await wait(10); } };

test('faceText: plain speech with a mood tag', () => {
  assert.equal(faceText('**Hi** there, see https://x.y/z'), '[warm] Hi there, see the link');
  assert.equal(faceText('[concerned] Careful, honey.'), '[concerned] Careful, honey.');
  assert.equal(faceText('- one\n- two'), '[warm] one two');
  assert.equal(faceText('   '), '');
});

test('a reply goes to her face, wakes her first, and reports spoken / fallback', async () => {
  const got = []; let lab = null;
  wss.on('connection', (ws, req) => {
    assert.match(req.url, /k=k1/);
    lab = ws;
    ws.on('message', (raw) => {
      const m = JSON.parse(raw); got.push(m);
      if (m.type === 'say') {
        ws.send(JSON.stringify({ type: 'turn', turn: 't1' }));
        ws.send(JSON.stringify({ type: 'clip', turn: 't1', n: 0, faceApp: true, text: '[warm] Hello.' }));
        ws.send(JSON.stringify({ type: 'clip', turn: 't1', n: 1, faceApp: true, text: '[warm] Again.' }));
        ws.send(JSON.stringify({ type: 'done', turn: 't1' }));
      }
    });
    ws.send(JSON.stringify({ type: 'hello', face: false, faceStatus: null }));
  });
  const events = [];
  const link = createFaceLink({ log: () => {}, onEvent: (e) => events.push(e) });
  await until(() => lab && link.status().lab);
  assert.equal(link.say('Hello. Again.'), false, 'not up: the page speaks');
  lab.send(JSON.stringify({ type: 'face', up: true, pid: 42 }));
  await until(() => link.status().up);
  assert.equal(link.status().asleep, true, 'a fresh launch opens asleep');
  assert.equal(link.say('Hello. Again.'), true);
  await until(() => got.some((m) => m.type === 'say'));
  const iw = got.findIndex((m) => m.type === 'face' && m.state === 'waking');
  assert.ok(iw >= 0 && iw < got.findIndex((m) => m.type === 'say'), 'waking is sent before the words');
  assert.equal(link.status().asleep, false);
  lab.send(JSON.stringify({ type: 'face-done', turn: 't1', n: 0 }));
  lab.send(JSON.stringify({ type: 'face-done', turn: 't1', n: 1 }));
  await until(() => events.some((e) => e.type === 'face_spoken'));
  // second reply: she leaves mid-turn, the page gets what she didn't say
  link.say('Second. Third.');
  await until(() => got.filter((m) => m.type === 'say').length === 2);
  lab.send(JSON.stringify({ type: 'face-done', turn: 't1', n: 0 }));
  lab.send(JSON.stringify({ type: 'face', up: false, leaving: true }));
  await until(() => events.some((e) => e.type === 'face_fallback'));
  assert.equal(events.find((e) => e.type === 'face_fallback').text, 'Again.');
  assert.ok(link.mode('lite'));
  await until(() => got.some((m) => m.type === 'face' && m.op === 'mode' && m.mode === 'lite'));
  link.close(); wss.close();
});
