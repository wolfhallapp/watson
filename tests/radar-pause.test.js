// Radar queue poll and Notion rate limits (Night Shift 12/16, port of 58397c7 from 12/09): the worker wraps a Notion 429
// as HTTP 500 with the reason in the body. processQueue must keep that text, and radarTick must hand a 429 to the
// Workshop Helper's 2-minute pause (onRateLimit) instead of logging 'queue: HTTP 500' and polling into the limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../server/radar.js';

const NOW = new Date('2026-12-16T09:00:00Z'); // 3 AM CST, no sweep slot near
const limitBody = JSON.stringify({ error: 'Notion 429: rate_limited' });

test('processQueue keeps the worker error text on a failed queue read', async () => {
  const fetcher = async () => ({ status: 500, body: limitBody, json: JSON.parse(limitBody) });
  await assert.rejects(R.processQueue({ fetcher, now: NOW }), (e) => /HTTP 500/.test(e.message) && /429/.test(e.message) && R.isRateLimit(e));
  const plain = async () => ({ status: 503, body: '', json: null });
  await assert.rejects(R.processQueue({ fetcher: plain, now: NOW }), (e) => e.message === 'queue: HTTP 503' && !R.isRateLimit(e));
});

const tick = (over) => R.radarTick({ now: NOW.getTime(), hasKey: () => true, state: () => ({}), sweepSlot: async () => null, ...over });

test('a 429 in the queue poll starts the helper pause and is not logged as an error', async () => {
  R.resetRadarTick();
  const paused = [], warned = [];
  const poll = async () => { throw new Error(`queue: HTTP 500 ${limitBody}`); };
  assert.equal(tick({ poll, warn: (...a) => warned.push(a.join(' ')), onRateLimit: (e) => paused.push(e.message) }), true);
  await R.radarTickSettled();
  assert.equal(paused.length, 1);
  assert.match(paused[0], /429/);
  assert.deepEqual(warned, []);
});

test('without a pause hook a 429 is one plain pause line, and other errors still warn', async () => {
  R.resetRadarTick();
  const warned = [];
  tick({ poll: async () => { throw new Error('queue: HTTP 500 rate limited'); }, warn: (...a) => warned.push(a.join(' ')) });
  await R.radarTickSettled();
  assert.equal(warned.length, 1);
  assert.match(warned[0], /rate-limiting/);

  R.resetRadarTick();
  const paused = [], warned2 = [];
  tick({ poll: async () => { throw new Error('queue: HTTP 500 boom'); }, warn: (...a) => warned2.push(a.join(' ')), onRateLimit: () => paused.push(1) });
  await R.radarTickSettled();
  assert.deepEqual(paused, []);
  assert.equal(warned2.length, 1);
  assert.match(warned2[0], /boom/);

  R.resetRadarTick();
  const warned3 = [];
  tick({ poll: async () => { throw new Error('fetch failed'); }, warn: (...a) => warned3.push(a.join(' ')) });
  await R.radarTickSettled();
  assert.deepEqual(warned3, []);
});

test('the poll runs at most once a minute between ticks', async () => {
  R.resetRadarTick();
  let polls = 0;
  const poll = async () => { polls++; };
  tick({ poll });
  await R.radarTickSettled();
  assert.equal(tick({ poll, now: NOW.getTime() + 30000 }), false);
  tick({ poll, now: NOW.getTime() + 61000 });
  await R.radarTickSettled();
  assert.equal(polls, 2);
  R.resetRadarTick();
});

test('the Workshop Helper hands its pause to the radar', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../server/workshop.js', import.meta.url), 'utf8');
  assert.match(src, /radarTick\(\{ onRateLimit: limited \}\)/);
});
