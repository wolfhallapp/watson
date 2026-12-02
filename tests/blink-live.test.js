// Live outdoor video on the TV. No network and no Blink account. Run: node --test tests/blink-live.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { makeLive, EVERY_MS, LIVE_CAMERAS } from '../server/blink-live.js';

function setup({ ready = true, asleep = false } = {}) {
  const o = { t: 1e12, runs: [], kids: [] };
  const run = (camera) => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.killed = []; c.kill = (s) => c.killed.push(s); o.runs.push(camera); o.kids.push(c); return c; };
  o.live = makeLive({ run, now: () => o.t, ready: () => ready, asleep: () => asleep });
  o.res = () => { const r = new EventEmitter(); Object.assign(r, { code: 0, headers: null, body: [], ended: false, headersSent: false,
    writeHead(c, h) { r.code = c; r.headers = h; r.headersSent = true; return r; }, write(d) { r.body.push(d); }, end() { r.ended = true; } }); return r; };
  return o;
}

test('only Driveway and Backyard, taking turns, at most one start every EVERY_MS', () => {
  assert.deepEqual(LIVE_CAMERAS, ['Driveway', 'Backyard']);
  const o = setup();
  for (const want of ['Driveway', 'Backyard', 'Driveway']) {
    assert.equal(o.live.due(), want);
    const r = o.res(); o.live.stream(r);
    assert.equal(o.live.due(), null, 'never two at once');
    o.kids.at(-1).emit('close', 0);
    assert.equal(o.live.due(), null);
    const early = o.res(); o.live.stream(early); assert.equal(early.code, 409);
    o.t += EVERY_MS;
  }
  assert.deepEqual(o.runs, ['Driveway', 'Backyard', 'Driveway']);
});

test('passes the video through and ends with it', () => {
  const o = setup(), r = o.res();
  o.live.stream(r, { 'X-A': '1' });
  assert.equal(r.headersSent, false, 'no answer until video comes');
  o.kids[0].stdout.emit('data', 'a'); o.kids[0].stdout.emit('data', 'b');
  assert.equal(r.code, 200); assert.equal(r.headers['Content-Type'], 'video/mp2t'); assert.equal(r.headers['X-A'], '1'); assert.equal(r.headers['Cache-Control'], 'no-store');
  assert.deepEqual(r.body, ['a', 'b']);
  o.kids[0].emit('close', 0);
  assert.equal(r.ended, true);
});

test('a failure answers 502 once and still waits before the next start', () => {
  const o = setup(), r = o.res();
  o.live.stream(r);
  o.kids[0].emit('error', new Error('no helper')); o.kids[0].emit('close', 1);
  assert.equal(r.code, 502); assert.equal(o.live.due(), null);
});

test('when the TV page goes away the helper is told to stop', () => {
  const o = setup(), r = o.res();
  o.live.stream(r); o.kids[0].stdout.emit('data', 'a');
  r.emit('close');
  assert.deepEqual(o.kids[0].killed, ['SIGTERM']);
  o.kids[0].emit('close', 0);
  const r2 = o.res(); o.t += EVERY_MS; o.live.stream(r2); o.kids[1].emit('close', 1); r2.emit('close');
  assert.deepEqual(o.kids[1].killed, [], 'nothing to stop once it is over');
});

test('nothing happens without a Blink sign-in', () => {
  const o = setup({ ready: false }), r = o.res();
  assert.equal(o.live.due(), null); o.live.stream(r);
  assert.equal(r.code, 409); assert.deepEqual(o.runs, []);
});

test('no camera is woken after "time to sleep"', () => {
  const o = setup({ asleep: true }), r = o.res();
  assert.equal(o.live.due(), null); o.live.stream(r);
  assert.equal(r.code, 409); assert.deepEqual(o.runs, []);
});
