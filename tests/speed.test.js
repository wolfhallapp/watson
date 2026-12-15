import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { speedReport, readSpeedReport, firstWord, pctl, parseRows } from '../server/speed.js';

const NOW = new Date('2026-12-15T06:00:00Z');

test('first words: PC turns use textMs (ackMs when a tool came first), phone turns add the pickup', () => {
  assert.deepEqual(firstWord({ agent: 'oracle', textMs: 2400, doneMs: 9000 }), { where: 'pc', ms: 2400 });
  assert.deepEqual(firstWord({ agent: 'oracle', ackMs: 1800, toolFirst: true }), { where: 'pc', ms: 1800 });
  assert.deepEqual(firstWord({ kind: 'phone', agent: 'morpheus', pickMs: 700, firstMs: 2100 }), { where: 'phone', ms: 2800 });
  assert.deepEqual(firstWord({ kind: 'phone', agent: 'morpheus', firstMs: 2100 }), { where: 'phone', ms: 2100 });
  assert.equal(firstWord({ kind: 'phone', agent: 'morpheus', quickMs: 900, doneMs: 4000 }), null); // the quick line alone isn't first words
  assert.equal(firstWord({ agent: 'oracle', doneMs: 4000 }), null);
  assert.equal(firstWord({ kind: 'other', agent: 'oracle', textMs: 10 }), null);
});

test('nearest-rank percentiles', () => {
  assert.equal(pctl([], 0.5), null);
  assert.equal(pctl([5], 0.9), 5);
  assert.equal(pctl([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5), 5);
  assert.equal(pctl([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9);
});

test('report: last 7 days only, PC and phone apart, slowest first, under-5-s count', () => {
  const rows = [
    { at: '2026-12-01T00:00:00Z', agent: 'oracle', textMs: 99000 }, // too old
    { at: '2026-12-14T15:00:00Z', agent: 'oracle', textMs: 2000 },
    { at: '2026-12-14T15:01:00Z', agent: 'oracle', textMs: 4000 },
    { at: '2026-12-14T15:02:00Z', agent: 'oracle', textMs: 9000 },
    { at: '2026-12-14T15:03:00Z', agent: 'architect', textMs: 12000 },
    { at: '2026-12-15T01:00:00Z', kind: 'phone', agent: 'morpheus', pickMs: 500, firstMs: 2500 },
    { at: '2026-12-15T01:05:00Z', kind: 'phone', agent: 'oracle', firstMs: 6000 },
  ];
  const r = speedReport(rows, { now: NOW });
  assert.equal(r.days, 7);
  assert.deepEqual(r.pc.map((a) => a.agent), ['architect', 'oracle']);
  assert.deepEqual(r.pc[1], { agent: 'oracle', turns: 3, p50: 4000, p90: 9000, fast: 2 });
  assert.deepEqual(r.phone.map((a) => [a.agent, a.p50, a.fast]), [['oracle', 6000, 0], ['morpheus', 3000, 1]]);
});

test('reads the log file; bad lines and a missing file are fine', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-'));
  const f = path.join(dir, 'latency-log.jsonl');
  fs.writeFileSync(f, '{"at":"2026-12-14T15:00:00Z","agent":"oracle","textMs":3000}\nnot json\n\n');
  assert.equal(parseRows(fs.readFileSync(f, 'utf8')).length, 1);
  assert.equal(readSpeedReport({ file: f, now: NOW }).pc[0].p50, 3000);
  const none = readSpeedReport({ file: path.join(dir, 'missing.jsonl'), now: NOW });
  assert.deepEqual([none.pc, none.phone], [[], []]);
});

test('the Usage page asks for and draws the Speed card', () => {
  const html = fs.readFileSync(new URL('../public/usage.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../public/usage.js', import.meta.url), 'utf8');
  const srv = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(html, /id="speed"/);
  assert.match(js, /function speed\(\)/);
  assert.match(js, /speed\(\); \}/);
  assert.match(srv, /speed: readSpeedReport\(/);
});
