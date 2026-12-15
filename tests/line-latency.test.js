// Night Shift 12/15: phone turns are timed into the latency log, and the report reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answerHorace, phoneTiming, recordLatency } from '../server/line.js';
import { pct, phoneRows, serverLogRows, summarize, biggestStage, render } from '../scripts/line-latency-report.mjs';

const clock = (...ts) => { let i = 0; return () => ts[Math.min(i++, ts.length - 1)]; };

test('answerHorace logs one phone row: quick line apart from the first real sentence, first clip, done', async () => {
  const rows = [], sent = [];
  const hub = { open: true, send: (m) => sent.push(m) };
  const live = async (_a, _p, { onPart }) => { onPart('On it, Neo.', { ack: true }); onPart('The pool is fine. Bills are paid.'); return 'x'; };
  // now(): t0, quick, first-any, real first, (2nd sentence: no first-any), clip 1, clip 2..., end
  const t0 = 1_000_000;
  let tick = t0;
  const now = () => (tick += 500);
  await answerHorace({ id: 'llllllll01', agent: 'morpheus', question: 'hi', askedAt: new Date(t0 - 1000).toISOString() },
    { agents: { morpheus: {} }, hub, clip: async () => 'QQ', live, log: {}, source: 'hub', record: (r) => rows.push(r), now });
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.kind, 'phone'); assert.equal(r.agent, 'morpheus'); assert.equal(r.source, 'hub'); assert.equal(r.ok, true);
  assert.equal(r.pickMs, 1500);
  assert.ok(r.quickMs > 0 && r.firstMs > r.quickMs, 'the quick line is not the first words');
  assert.ok(r.clipMs > 0 && r.doneMs >= r.clipMs);
  assert.equal(r.sentences, 3);
  assert.ok(sent.some((m) => m.type === 'audio'));
});

test('a failed phone turn is logged too (ok false), and the error still reaches the caller', async () => {
  const rows = [];
  await assert.rejects(answerHorace({ id: 'llllllll02', agent: 'oracle' }, { agents: { oracle: {} }, clip: null, live: async () => { throw new Error('took too long'); }, log: {}, record: (r) => rows.push(r) }), /took too long/);
  assert.equal(rows.length, 1); assert.equal(rows[0].ok, false); assert.equal(rows[0].pickMs, undefined);
});

test('phoneTiming ignores a missing or far-future askedAt and clamps a slightly fast phone clock to 0', () => {
  const t0 = Date.parse('2026-12-15T10:00:00Z');
  assert.equal(phoneTiming({ agent: 'oracle', askedAt: '2026-12-15T10:00:02Z' }, { t0, end: t0 + 10 }).pickMs, 0);
  assert.equal(phoneTiming({ agent: 'oracle', askedAt: '2026-12-15T11:00:00Z' }, { t0, end: t0 + 10 }).pickMs, undefined);
  assert.equal(phoneTiming({ agent: 'oracle' }, { t0, end: t0 + 10 }).doneMs, 10);
});

test('recordLatency appends to a given file, and never writes the real log under npm test', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lat-')), 'l.jsonl');
  recordLatency({ a: 1 }, f); recordLatency({ a: 2 }, f);
  assert.deepEqual(fs.readFileSync(f, 'utf8').trim().split('\n').map(JSON.parse), [{ a: 1 }, { a: 2 }]);
  assert.ok(process.env.NODE_TEST_CONTEXT, 'node --test marks its children, which is what keeps the real log clean');
});

test('report: percentiles, rows since a date, older server-log turns, and the biggest stage over 5 s', () => {
  assert.equal(pct([5, 1, 3], 0.5), 3); assert.equal(pct([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9); assert.equal(pct([], 0.5), null);
  const text = [
    JSON.stringify({ at: '2026-12-14T18:00:00Z', kind: 'phone', agent: 'oracle', firstMs: 9000 }),
    JSON.stringify({ at: '2026-12-15T18:00:00Z', kind: 'phone', agent: 'oracle', pickMs: 800, firstMs: 6000, doneMs: 9000, ok: true }),
    JSON.stringify({ at: '2026-12-15T18:05:00Z', kind: 'phone', agent: 'oracle', pickMs: 900, firstMs: 5000, doneMs: 8000, ok: false }),
    JSON.stringify({ at: '2026-12-15T18:06:00Z', agent: 'oracle', textMs: 100 }), // a PC turn: not a phone row
    'not json',
  ].join('\n');
  const rows = phoneRows(text, '2026-12-15');
  assert.equal(rows.length, 2);
  const s = summarize(rows).oracle;
  assert.equal(s.turns, 2); assert.equal(s.failed, 1); assert.equal(s.first.p50, 5000); assert.equal(s.first.p90, 6000);
  assert.equal(biggestStage(s), 'first');
  assert.match(render(summarize(rows)), /over 5 s, biggest stage first/);
  const old = serverLogRows('x\n[line] oracle: first sentence to the phone after 2.7 s, done after 9.9 s\n[line] trinity: first sentence to the phone after 1.0 s, done after 3.0 s\n');
  assert.deepEqual(old.map((r) => [r.agent, r.firstMs, r.doneMs]), [['oracle', 2700, 9900], ['trinity', 1000, 3000]]);
  assert.match(render({}), /No phone turns logged yet/);
});
