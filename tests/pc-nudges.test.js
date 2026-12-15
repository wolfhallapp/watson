// Fewer Notion calls (Night Shift 12/15): helpers look at once on a Wolf Hall nudge and poll only as a backstop while
// the line is open and the hub's hello names their kind; otherwise they keep their old pace.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { BACKSTOP_MS, setHubOpen, setHello, nudged, pollEvery, onNudge, emitNudge, makeGate, _reset } from '../server/pc-nudges.js';
import { connectHub } from '../server/line-hub.js';
import { processAccountant, accountantPathOk, ACCT_POLL } from '../server/accountant.js';

beforeEach(() => _reset());

test('a helper keeps its own pace unless the line is open AND the hub named its kind', () => {
  assert.equal(pollEvery('tts', 10000), 10000);
  setHello(['tts', 'workshop']);
  assert.equal(nudged('tts'), false, 'line closed: no nudges will come');
  let open = true; setHubOpen(() => open);
  assert.equal(nudged('tts'), true);
  assert.equal(pollEvery('tts', 10000), BACKSTOP_MS);
  assert.equal(pollEvery('accountant', 30000), 30000, 'an older worker that never named it: old pace');
  open = false;
  assert.equal(pollEvery('tts', 10000), 10000, 'line dropped: back to the old pace at once');
  open = true; setHello([]);
  assert.equal(pollEvery('workshop', 30000), 30000, 'cleared hello (the line closed): old pace');
});

test('nudges reach only their own kind', () => {
  const got = [];
  const off = onNudge('tts', () => got.push('tts'));
  onNudge('workshop', () => got.push('workshop'));
  assert.equal(emitNudge('tts'), 1);
  assert.equal(emitNudge('trinity'), 0);
  off(); emitNudge('tts');
  assert.deepEqual(got, ['tts']);
});

test('the gate: due at once, then only after the interval, and at once on a flag', () => {
  let t = 0; setHubOpen(() => true); setHello(['workshop']);
  const g = makeGate(30000, { now: () => t });
  assert.equal(g.due('workshop'), true, 'first look');
  t = 31000; assert.equal(g.due('workshop'), false, 'nudges cover it: backstop is a minute');
  t = 61000; assert.equal(g.due('workshop'), true);
  g.flag('workshop'); assert.equal(g.pending(), true);
  t = 62000; assert.equal(g.due('workshop'), true, 'a nudge: look now');
  assert.equal(g.pending(), false);
  assert.equal(g.due('trinity'), true); t = 93000; assert.equal(g.due('trinity'), true, 'not named: every 30 s as before');
});

test('the line client passes the kind and the hello through, and clears the hello when the line closes', async () => {
  const seen = [];
  class FakeWS extends EventEmitter { constructor() { super(); FakeWS.last = this; } send() {} close() {} }
  const hub = connectHub({ WS: FakeWS, key: () => 'k', url: 'ws://x', log: {}, pingMs: 1e9,
    onNudge: (k) => seen.push(['nudge', k]), onHello: (k) => seen.push(['hello', k]) });
  const ws = FakeWS.last;
  ws.emit('open');
  ws.emit('message', JSON.stringify({ type: 'hello', nudges: ['tts'] }));
  ws.emit('message', JSON.stringify({ type: 'nudge', for: 'tts' }));
  ws.emit('message', JSON.stringify({ type: 'nudge' }));
  hub.stop?.();
  ws.emit('close');
  assert.deepEqual(seen, [['hello', ['tts']], ['nudge', 'tts'], ['nudge', null], ['hello', []]]);
});

test('the Accountant idles on ?light=1 and reads all four tables only when something waits or every 30 minutes', async () => {
  assert.equal(accountantPathOk('/accountant/pending?light=1'), true);
  assert.equal(accountantPathOk('/accountant/pending?x=1'), false);
  let t = 1e12; ACCT_POLL.lastFull = 0;
  let waiting = [];
  const calls = [];
  const fetcher = async (m, p) => { calls.push(p); if (p.startsWith('/accountant/pending')) return { status: 200, json: { pending: waiting, profile: null }, body: '' }; return { status: 200, json: { ok: true }, body: '' }; };
  const run = async () => 'ok';
  await processAccountant({ fetcher, run, log: {}, now: () => t });
  assert.deepEqual(calls, ['/accountant/pending?light=1', '/accountant/pending'], 'first pass: the full read for the gifts');
  calls.length = 0; t += 30000;
  await processAccountant({ fetcher, run, log: {}, now: () => t });
  assert.deepEqual(calls, ['/accountant/pending?light=1'], 'idle: the light look only');
  calls.length = 0; t += 30000; waiting = [{ id: 'aaa', askedAt: new Date(t).toISOString() }];
  await processAccountant({ fetcher, run, log: {}, now: () => t });
  assert.equal(calls[0], '/accountant/pending?light=1'); assert.equal(calls[1], '/accountant/pending', 'a question waits: full read, then answered');
  calls.length = 0; waiting = []; t += 31 * 60000;
  await processAccountant({ fetcher, run, log: {}, now: () => t });
  assert.deepEqual(calls, ['/accountant/pending?light=1', '/accountant/pending'], 'every 30 minutes the full read again');
});
