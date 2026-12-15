// 12/15 (Night Shift, queue: "Stop means stop"): Horace taps Stop on a talking screen mid-answer. The hub tells the PC
// ({type:'stop', id}); the PC ends that turn at once (only that phone turn, never one at the PC), saves what he heard
// with a short note, and the next question starts without waiting. A stop before the PC started it is never answered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { answerHorace, askLiveAgent, processHubAsk, processLine, stopLine, wasStopped, lineStops, lineStopped, STOPPED_NOTE } from '../server/line.js';
import { connectHub } from '../server/line-hub.js';

const fakeHub = () => { const sent = []; return { open: true, sent, send: (m) => { sent.push(m); return true; } }; };
const tick = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
// An agent like agent.js: ask() streams through onPart; interrupt() ends the turn, and its result arrives a moment later.
const fakeAgent = () => {
  const a = { busy: false, onceDone: null, onPart: null, interrupted: 0, asked: [],
    ask(prompt) { a.busy = true; a.asked.push(prompt); a.onPart?.('On it, Neo.'); },
    async interrupt() { a.interrupted++; a.busy = false; setTimeout(() => { const d = a.onceDone; a.onceDone = null; a.onPart = null; d?.(false, 'interrupted', ''); }, 5); },
    finish(text) { a.busy = false; const d = a.onceDone; a.onceDone = null; a.onPart = null; d?.(true, '', text); } };
  return a;
};

test('Stop mid-answer interrupts that turn at once; what he heard is saved with a note; nothing more goes out', async () => {
  const agent = fakeAgent(), hub = fakeHub();
  const p = answerHorace({ id: 'stopaaaa01', agent: 'oracle', question: 'tell me a long story' }, { agents: { oracle: agent }, hub, clip: null, log: {} });
  await tick();
  assert.deepEqual(hub.sent.map((m) => m.type), ['take', 'part']);
  assert.ok(lineStops.has('stopaaaa01'), 'the running turn can be found by its id');
  assert.equal(stopLine('stopaaaa01'), true);
  assert.equal(await p, `On it, Neo. ${STOPPED_NOTE}`);
  assert.equal(agent.interrupted, 1);
  assert.equal(hub.sent.at(-1).type, 'part', 'no done/fail after a stop: the hub already shows it stopped');
  assert.equal(lineStops.has('stopaaaa01'), false);
  await tick(20);
  assert.equal(agent.onceDone, null, 'the interrupted result frees the agent');
});

test('the next question starts right after a stop (no 6-minute wait behind the old turn)', async () => {
  const agent = fakeAgent(), hub = fakeHub();
  const p1 = answerHorace({ id: 'stopaaaa02', agent: 'oracle', question: 'one' }, { agents: { oracle: agent }, hub, clip: null, log: {} });
  await tick();
  stopLine('stopaaaa02');
  await p1;
  const t0 = Date.now();
  const p2 = answerHorace({ id: 'stopaaaa03', agent: 'oracle', question: 'two' }, { agents: { oracle: agent }, hub, clip: null, log: {}, live: (a, pr, o) => askLiveAgent(a, pr, { ...o, waitMs: 60000 }) });
  await tick(700);
  assert.equal(agent.asked.length, 2, 'the second question went in');
  agent.finish('Two.');
  assert.equal(await p2, 'On it, Neo.');
  assert.ok(Date.now() - t0 < 1500, 'within a moment, not behind the old turn');
});

test('a stop while still waiting its turn (busy at the PC) gives up without touching his PC turn', async () => {
  const agent = fakeAgent(); agent.busy = true; // Horace is talking to her at the PC
  const p = askLiveAgent(agent, 'q', { stop: { on: (f) => setTimeout(f, 10) } });
  await assert.rejects(p, /stopped/);
  assert.equal(agent.interrupted, 0, 'a turn that isn\'t ours is never interrupted');
  assert.equal(agent.asked.length, 0);
});

test('a stop that arrives before the PC started it: saved as stopped, never answered (hub path and Notion backstop)', async () => {
  let asked = 0;
  const live = async () => { asked++; return 'Answer.'; };
  assert.equal(stopLine('stopbbbb01'), false, 'not running here: remembered');
  assert.equal(wasStopped('stopbbbb01'), true);
  const calls = [];
  const fetcher = async (m, p, b) => { calls.push([m, p, b?.status, b?.answer]); if (p === '/line/pending') return { status: 200, json: { pending: [{ person: 'Horace', id: 'stopbbbb02', agent: 'oracle', question: 'x' }] } }; return { status: 200 }; };
  assert.equal(await processHubAsk({ person: 'Horace', id: 'stopbbbb01', agent: 'oracle', question: 'x' }, { agents: { oracle: {} }, hub: fakeHub(), fetcher, live, clip: null, log: {} }), true);
  assert.deepEqual(calls[0], ['PATCH', '/line/Horace/stopbbbb01', 'Answered', STOPPED_NOTE]);
  stopLine('stopbbbb02'); calls.length = 0;
  await processLine({ agents: { oracle: {} }, fetcher, live, hub: fakeHub(), clip: null, log: {} });
  assert.deepEqual(calls.filter((c) => c[0] === 'PATCH'), [['PATCH', '/line/Horace/stopbbbb02', 'Answered', STOPPED_NOTE]]);
  assert.equal(asked, 0);
});

test('a stop with nothing said yet saves just the note; a bad id is ignored; stops are forgotten after 30 minutes', async () => {
  const agent = { busy: false, onceDone: null, onPart: null, ask() {}, async interrupt() { setTimeout(() => { const d = agent.onceDone; agent.onceDone = null; d?.(false, 'x', ''); }, 1); } };
  const p = answerHorace({ id: 'stopcccc01', agent: 'trinity', question: 'q' }, { agents: { trinity: agent }, hub: fakeHub(), clip: null, log: {} });
  await tick();
  stopLine('stopcccc01');
  assert.equal(await p, STOPPED_NOTE);
  assert.equal(stopLine('NOT VALID'), false); assert.equal(lineStopped.has('NOT VALID'), false);
  stopLine('stopcccc02', 1000);
  assert.equal(wasStopped('stopcccc02', 1000 + 29 * 60000), true);
  assert.equal(wasStopped('stopcccc02', 1000 + 31 * 60000), false);
});

test('an interrupt whose result never comes still frees the agent after 10 s (no stuck phone line)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const agent = { busy: false, onceDone: null, onPart: null, ask() {}, async interrupt() {} };
  let stopIt; const p = askLiveAgent(agent, 'q', { stop: { on: (f) => { stopIt = f; } } });
  await Promise.resolve(); await Promise.resolve();
  assert.ok(agent.onceDone, 'our turn is running');
  stopIt();
  await assert.rejects(p, /stopped/);
  assert.ok(agent.onceDone, 'kept until the result (nothing starts early)');
  t.mock.timers.tick(10000);
  assert.equal(agent.onceDone, null);
});

test('connectHub hands a stop from the hub to onStop', () => {
  class FakeWS extends EventEmitter { constructor() { super(); FakeWS.last = this; } send() {} close() {} }
  const stops = [];
  const h = connectHub({ onStop: (id) => stops.push(id), key: () => 'K', url: 'wss://x/line/connect', WS: FakeWS, log: { log() {}, warn() {} }, pingMs: 100000 });
  FakeWS.last.emit('open');
  FakeWS.last.emit('message', Buffer.from(JSON.stringify({ type: 'stop', id: 'stopdddd01' })));
  assert.deepEqual(stops, ['stopdddd01']);
  h.stop();
});
