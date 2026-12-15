// The Line, fast (Horace 12/14: phone answers in 3-5 s). Questions arrive over Wolf Hall's line hub; Horace's answers
// stream back sentence by sentence with voice clips; Notion stays the record and the backstop; Taylor's path is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { splitSentences, answerHorace, processHubAsk, processLine, askLiveAgent, claimLine, horaceAsk, lineSeen, GAP_SWEEP_MS, BACKSTOP_MS } from '../server/line.js';
import { connectHub, hubUrl, wavTo16, liveClip, LIVE_VOICES, MAX_CLIP_B64, closeWhy } from '../server/line-hub.js';

const fakeHub = () => { const sent = []; return { open: true, sent, send: (m) => { sent.push(m); return true; } }; };
// A live agent that "writes" its answer in pieces through onPart, like agent.js does from stream events.
const streamingLive = (pieces, result = pieces.join(' ')) => async (_a, _prompt, { onPart } = {}) => { for (const p of pieces) onPart?.(p); return result; };

test('sentences are split at their ends; nothing empty', () => {
  assert.deepEqual(splitSentences('Yes, it is paid. The next one is Friday!  Want more? '), ['Yes, it is paid.', 'The next one is Friday!', 'Want more?']);
  assert.deepEqual(splitSentences('  '), []);
  assert.deepEqual(splitSentences('No end yet'), ['No end yet']);
});

test('Horace\'s phone prompt asks for a short first sentence', () => {
  assert.match(horaceAsk({ agent: 'morpheus', question: 'hi' }), /one short sentence of under ten words/);
});

test('answerHorace streams each sentence, then its clip, then done; the saved answer is everything he heard', async () => {
  const hub = fakeHub();
  const clips = [];
  const clip = async (agent, s) => { clips.push([agent, s]); return 'QUJD'; };
  const out = await answerHorace({ id: 'aaaaaaaa11', agent: 'morpheus', question: 'hi' }, { agents: { morpheus: {} }, hub, clip, live: streamingLive(['On it, Neo.', 'The **pool** is fine. Bills are paid.']), log: {} });
  assert.equal(out, 'On it, Neo. The pool is fine. Bills are paid.');
  const parts = hub.sent.filter((m) => m.type === 'part');
  assert.deepEqual(parts.map((m) => [m.n, m.text]), [[0, 'On it, Neo.'], [1, 'The pool is fine.'], [2, 'Bills are paid.']]);
  assert.deepEqual(hub.sent.filter((m) => m.type === 'audio').map((m) => m.n), [0, 1, 2]);
  assert.equal(hub.sent[0].type, 'take'); assert.equal(hub.sent.at(-1).type, 'done');
  assert.ok(hub.sent.every((m) => m.id === 'aaaaaaaa11'));
  assert.deepEqual(clips.map((c) => c[0]), ['morpheus', 'morpheus', 'morpheus']);
});

test('answerHorace with the line down: no hub messages, the agent\'s own reply as before', async () => {
  const hub = { open: false, send: () => { throw new Error('should not send'); } };
  const out = await answerHorace({ id: 'aaaaaaaa12', agent: 'oracle', question: 'hi' }, { agents: { oracle: {} }, hub, clip: null, live: async () => 'Final words.', log: {} });
  assert.equal(out, 'Final words.');
});

test('answerHorace: a failed answer tells the phone (fail) and throws', async () => {
  const hub = fakeHub();
  await assert.rejects(answerHorace({ id: 'aaaaaaaa13', agent: 'oracle' }, { agents: { oracle: {} }, hub, clip: null, live: async () => { throw new Error('took too long'); }, log: {} }), /took too long/);
  assert.deepEqual(hub.sent.map((m) => m.type), ['take', 'fail']);
});

test('processHubAsk: only Horace\'s questions, with a known agent and a real id', async () => {
  const calls = [];
  const fetcher = async (m, p, b) => { calls.push([m, p, b?.status]); return { status: 200 }; };
  const opts = { agents: { oracle: {}, morpheus: {} }, hub: fakeHub(), fetcher, clip: null, live: async () => 'x', log: {} };
  assert.equal(await processHubAsk({ person: 'Taylor', id: 'bbbbbbbb01', agent: 'oracle', question: 'hi' }, opts), false);
  assert.equal(await processHubAsk({ person: 'Taylor', id: 'bbbbbbbb02', agent: 'morpheus', question: 'hi' }, opts), false);
  assert.equal(await processHubAsk({ person: 'Horace', id: '../bills2', agent: 'oracle', question: 'hi' }, opts), false);
  assert.equal(await processHubAsk({ person: 'Horace', id: 'bbbbbbbb03', agent: 'keymaster', question: 'hi' }, opts), false);
  assert.deepEqual(calls, []);
});

test('processHubAsk answers once, saves to Notion (no Working save first), and the backstop poll skips it', async () => {
  const calls = [];
  let asked = 0;
  const fetcher = async (m, p, b) => {
    calls.push([m, p, b?.status]);
    if (p === '/line/pending') return { status: 200, json: { pending: [{ person: 'Horace', id: 'cccccccc01', agent: 'oracle', question: 'hi' }] } };
    return { status: 200 };
  };
  const live = async (_a, _p, { onPart } = {}) => { asked++; onPart?.('Done.'); return 'Done.'; };
  const chat = { person: 'Horace', id: 'cccccccc01', agent: 'oracle', question: 'hi' };
  const hub = fakeHub();
  assert.equal(await processHubAsk(chat, { agents: { oracle: {} }, hub, fetcher, live, clip: null, log: {} }), true);
  assert.deepEqual(calls, [['PATCH', '/line/Horace/cccccccc01', 'Answered']]);
  assert.equal(await processHubAsk(chat, { agents: { oracle: {} }, hub, fetcher, live, clip: null, log: {} }), false, 'a second delivery is ignored');
  await processLine({ agents: { oracle: {} }, fetcher, live, hub, clip: null, log: {} });
  assert.equal(asked, 1, 'Notion still showing it Waiting (search lag) does not ask again');
});

test('processHubAsk: the save is tried again when the question was not saved yet (404 at first)', async () => {
  const st = [404, 404, 200]; const calls = [];
  const fetcher = async (m, p, b) => { calls.push(b?.status); return { status: st.shift() }; };
  const ok = await processHubAsk({ person: 'Horace', id: 'dddddddd01', agent: 'trinity', question: 'hi' }, { agents: { trinity: {} }, hub: fakeHub(), fetcher, clip: null, live: async () => 'Peace.', log: { warn() {} }, retryMs: 1 });
  assert.equal(ok, true); assert.deepEqual(calls, ['Answered', 'Answered', 'Answered']);
});

test('processHubAsk: a failed answer is marked Failed in Notion and freed', async () => {
  const calls = [];
  const fetcher = async (m, p, b) => { calls.push(b?.status); return { status: 200 }; };
  await processHubAsk({ person: 'Horace', id: 'eeeeeeee01', agent: 'oracle', question: 'hi', askedAt: new Date().toISOString() }, { agents: { oracle: {} }, hub: fakeHub(), fetcher, clip: null, live: async () => { throw new Error('boom'); }, log: { warn() {} } });
  assert.deepEqual(calls, ['Failed']);
  assert.ok(!lineSeen.has('eeeeeeee01'));
});

test('Taylor\'s questions still go through processLine to the walled-off runner, never streamed', async () => {
  const hub = fakeHub(); const calls = [];
  const fetcher = async (m, p, b) => { calls.push([m, p, b?.status]); return p === '/line/pending' ? { status: 200, json: { pending: [{ person: 'Taylor', id: 'ffffffff01', agent: 'oracle', question: 'hi' }], taylor: {} } } : { status: 200 }; };
  let liveRan = false;
  await processLine({ agents: { oracle: {} }, fetcher, hub, clip: null, live: async () => { liveRan = true; return 'x'; }, taylor: async () => 'Roads are clear.', log: {} });
  assert.equal(liveRan, false); assert.deepEqual(hub.sent, []);
  assert.deepEqual(calls.slice(1), [['PATCH', '/line/Taylor/ffffffff01', 'Working'], ['PATCH', '/line/Taylor/ffffffff01', 'Answered']]);
});

test('claimLine: taken while answering, free again after', () => {
  assert.equal(claimLine('gggggggg01', 1000), true);
  assert.equal(claimLine('gggggggg01', 2000), false);
  assert.equal(claimLine('gggggggg01', 1000 + 16 * 60000), true, 'a stuck claim expires');
});

test('askLiveAgent hands onPart to the agent beside onceDone, and clears it on a timeout', async () => {
  const agent = { busy: false, onceDone: null, onPart: null, ask() { this.onPart('Hi.'); setTimeout(() => this.onceDone(true, '', 'Hi.'), 5); } };
  const got = [];
  assert.equal(await askLiveAgent(agent, 'q', { onPart: (t) => got.push(t) }), 'Hi.');
  assert.deepEqual(got, ['Hi.']);
  const slow = { busy: false, onceDone: null, onPart: null, ask() {} };
  await assert.rejects(askLiveAgent(slow, 'q', { timeoutMs: 10, onPart: () => {} }), /took too long/);
  assert.equal(slow.onPart, null);
});

test('agent.js passes each streamed sentence, the quick first line and the unstreamed rest to onPart, and clears it at the result', () => {
  const src = fs.readFileSync(new URL('../server/agent.js', import.meta.url), 'utf8');
  assert.match(src, /this\.send\(\{ type: 'say_part', text: ack, origin: this\.origin, ack: true \}\); this\.#part\(ack, \{ ack: true \}\);/);
  assert.match(src, /this\.send\(\{ type: 'say_part', text, origin: this\.origin \}\); this\.#part\(text\);/);
  assert.match(src, /this\.#part\(block\.text\.slice\(spoken\)\)/);
  assert.match(src, /this\.onceDone = null; this\.onPart = null;/);
});

test('wavTo16 halves Kokoro\'s float WAV into 16-bit PCM; other audio is left alone', () => {
  const n = 4, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVE', 8, 'ascii'); b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(3, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(32, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 4, 40); [0, 0.5, -1, 2].forEach((v, i) => b.writeFloatLE(v, 44 + i * 4));
  const o = wavTo16(b);
  assert.equal(o.length, 44 + n * 2); assert.equal(o.readUInt16LE(20), 1); assert.equal(o.readUInt16LE(34), 16); assert.equal(o.readUInt32LE(24), 24000);
  assert.deepEqual([0, 1, 2, 3].map((i) => o.readInt16LE(44 + i * 2)), [0, 16384, -32767, 32767]);
  const pcm = Buffer.from(o); assert.equal(wavTo16(pcm).length, pcm.length);
});

test('liveClip uses each agent\'s page voice and drops clips too big for the line', async () => {
  assert.deepEqual(LIVE_VOICES, { oracle: 'af_sarah~0.86', trinity: 'af_heart', morpheus: 'am_onyx~0.9' });
  let used = null;
  const b64 = await liveClip('morpheus', 'Hi.', { synth: async (t, v) => { used = v; return { ok: true, audio: Buffer.from('RIFFxxxx') }; } });
  assert.equal(used, 'am_onyx~0.9'); assert.equal(Buffer.from(b64, 'base64').toString(), 'RIFFxxxx');
  assert.equal(await liveClip('morpheus', 'Long.', { synth: async () => ({ ok: true, audio: Buffer.alloc(MAX_CLIP_B64) }) }), null);
  assert.equal(await liveClip('morpheus', 'x', { synth: async () => ({ ok: false }) }), null);
  assert.equal(await liveClip('keymaster', 'x', { synth: async () => ({ ok: true, audio: Buffer.from('x') }) }), null);
});

test('every streaming voice is a real Kokoro voice (an unknown id would quietly become Heart)', async () => {
  const { KOKORO_VOICES } = await import('../server/tts.js');
  const ids = new Set(KOKORO_VOICES.map((v) => v.id));
  for (const [agent, voice] of Object.entries(LIVE_VOICES)) assert.ok(ids.has(voice), `${agent}: ${voice}`);
});

test('connectHub: master key header, asks and nudges handed on, pings, reconnects after a close', async () => {
  const made = [];
  class FakeWS extends EventEmitter { constructor(url, opts) { super(); this.url = url; this.opts = opts; this.out = []; made.push(this); } send(s) { this.out.push(s); } close() { this.emit('close'); } }
  const asks = [], nudges = [];
  const h = connectHub({ onAsk: (c) => asks.push(c), onNudge: () => nudges.push(1), key: () => 'K', url: 'wss://x/line/connect', WS: FakeWS, log: { log() {}, warn() {} }, pingMs: 5 });
  assert.equal(made[0].opts.headers['X-Worker-Key'], 'K');
  assert.equal(h.open, false); assert.equal(h.send({ a: 1 }), false);
  made[0].emit('open');
  assert.equal(h.open, true);
  made[0].emit('message', Buffer.from(JSON.stringify({ type: 'ask', chat: { id: 'x' } })));
  made[0].emit('message', Buffer.from(JSON.stringify({ type: 'nudge' })));
  made[0].emit('message', Buffer.from('pong'));
  assert.deepEqual(asks, [{ id: 'x' }]); assert.equal(nudges.length, 1);
  assert.equal(h.send({ type: 'part' }), true); assert.equal(made[0].out[0], '{"type":"part"}');
  await new Promise((ok) => setTimeout(ok, 15));
  assert.ok(made[0].out.includes('ping'));
  made[0].emit('close');
  assert.equal(h.open, false);
  await new Promise((ok) => setTimeout(ok, 1100));
  assert.equal(made.length, 2, 'reconnected');
  h.stop();
  assert.equal(hubUrl('https://wolf-hall.example.dev'), 'wss://wolf-hall.example.dev/line/connect');
});

test('a phone turn runs at a lower effort, set before the question goes in; the agent puts it back at the result', async () => {
  const order = [];
  const agent = { busy: false, onceDone: null, onPart: null,
    async setTurnEffort(l) { order.push('effort:' + l); return true; },
    ask() { order.push('ask'); setTimeout(() => this.onceDone(true, '', 'Hi.'), 5); } };
  assert.equal(await askLiveAgent(agent, 'q', { effort: 'low' }), 'Hi.');
  assert.deepEqual(order, ['effort:low', 'ask']);
  let used = null;
  await answerHorace({ id: 'hhhhhhhh01', agent: 'oracle', question: 'q' }, { agents: { oracle: {} }, clip: null, live: async (_a, _p, o) => { used = o.effort; return 'x'; }, log: {} });
  assert.equal(used, 'low');
  const src = fs.readFileSync(new URL('../server/agent.js', import.meta.url), 'utf8');
  assert.match(src, /if \(this\.turnEffort\) \{ this\.turnEffort = null; q\.applyFlagSettings\?\.\(\{ effortLevel: config\.effort \}\)/);
  assert.match(src, /if \(!level \|\| this\.busy \|\| !this\.q\?\.applyFlagSettings\) return false;/);
});

test('a closed line says why: close code, reason and how long it was up (12/15 sweep)', () => {
  assert.equal(closeWhy(1006, Buffer.from(''), 14 * 60000), 'code 1006, up 14 min');
  assert.equal(closeWhy(1000, 'bye', 45000), 'code 1000, "bye", up 45 s');
  assert.equal(closeWhy(undefined, '', -5), 'code ?, up 0 s');
  const made = [], warns = [];
  let t = 0;
  class FakeWS extends EventEmitter { constructor() { super(); made.push(this); } send() {} close() { this.emit('close', 1006, Buffer.from('')); } }
  const h = connectHub({ key: () => 'K', url: 'wss://x', WS: FakeWS, log: { log() {}, warn: (m) => warns.push(m) }, pingMs: 1e6, now: () => t });
  made[0].emit('open'); t = 3 * 60000; made[0].emit('close', 1006, Buffer.from(''));
  h.stop();
  assert.match(warns[0], /closed \(code 1006, up 3 min\); reconnecting/);
});

test('a line that stops answering pings is dropped after three silent pings; never before the first pong', async () => {
  const made = [], warns = [];
  let t = 0;
  class FakeWS extends EventEmitter { constructor() { super(); this.out = []; this.killed = 0; made.push(this); } send(s) { this.out.push(s); } terminate() { this.killed++; this.emit('close', 1006, ''); } }
  const h = connectHub({ key: () => 'K', url: 'wss://x', WS: FakeWS, log: { log() {}, warn: (m) => warns.push(m) }, pingMs: 5, now: () => t });
  made[0].emit('open');
  t = 1000; await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(made[0].killed, 0, 'no pong yet: watchdog not armed');
  made[0].emit('message', Buffer.from('pong'));
  t = 1010; await new Promise((ok) => setTimeout(ok, 15));
  assert.equal(made[0].killed, 0, 'heard 10 ms ago: kept');
  t = 1100; await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(made[0].killed, 1, 'silent past 3 pings: dropped');
  assert.ok(warns.some((w) => /went silent/.test(w)));
  h.stop();
});

test('a reconnect sweeps Notion at once and a drop puts the poll back on its normal pace (12/15 gap sweep)', async () => {
  const made = []; const calls = [];
  class FakeWS extends EventEmitter { constructor() { super(); made.push(this); } send() {} close() { this.emit('close', 1006, ''); } }
  const h = connectHub({ key: () => 'K', url: 'wss://x', WS: FakeWS, log: { log() {}, warn() {} }, pingMs: 1e6,
    onOpen: () => calls.push('open'), onClose: () => calls.push('close') });
  made[0].emit('error', new Error('refused')); made[0].emit('close', 1006, ''); // never opened: no onClose
  assert.deepEqual(calls, []);
  await new Promise((r) => setTimeout(r, 1100));
  made[1].emit('open'); made[1].emit('close', 1006, '');
  assert.deepEqual(calls, ['open', 'close']);
  h.stop();
  const src = fs.readFileSync(new URL('../server/line.js', import.meta.url), 'utf8');
  assert.match(src, /onOpen: \(\) => poke\(GAP_SWEEP_MS\)/);
  assert.match(src, /onClose: \(\) => poke\(lineDelay\(/);
  assert.ok(GAP_SWEEP_MS < 1000 && BACKSTOP_MS >= 60000);
});
