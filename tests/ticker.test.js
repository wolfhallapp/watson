// The news ticker (12/12): items from mocked sources, soft failures (a missing source hides its item, never a fake 0),
// and the worker reads cached so the free Cloudflare plan never feels it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTickerItems, makeTicker, uploadProgress, inWindow, whenDay } from '../server/ticker.js';
import { resetWallCache } from '../server/wall.js';

const NOW = new Date('2026-12-12T19:00:00Z'); // 1 PM Central, Saturday

test('ticker items: every source in plain words', () => {
  const items = buildTickerItems({
    spend: { ok: true, short: false, daily: 42.5 },
    upcoming: { ok: true, items: [
      { date: '2026-12-10', name: 'Old', amount: 5 }, // past: not "next"
      { date: '2026-12-13', name: 'Kept thing', amount: 9, kept: true }, // kept from his check: not a Pool bill
      { date: '2026-12-14', name: 'Allstate', amount: 156.52 },
      { date: '2026-12-13', name: 'Audible', amount: 16.18 },
    ] },
    casino: { ok: true, counts: { readyNow: 3 } },
    crew: [{ owner: 'Niobe', title: 'Ship v790' }],
    reminders: [{ due: '2026-12-12T23:00:00Z', text: 'Move the laundry' }],
    weather: { ok: true, temp: 78, text: 'Sunny', wind: 'S 10 mph' },
    night: { running: false, inWindow: false, start: 22 * 60, end: 6 * 60 },
    upload: '12% (1.2 GiB of 10 GiB), ETA 35m',
  }, NOW);
  assert.deepEqual(items.map((i) => i.text), [
    'Today you can spend $42.50',
    'Next bill: Audible $16.18, tomorrow',
    '3 free casino bonuses ready',
    'Crew working on Niobe: Ship v790',
    'Next reminder 5:00 PM: Move the laundry',
    'The Land: 78°, Sunny, wind S 10 mph',
    'Night Shift: next window 10 PM',
    'Phone backup: 12% (1.2 GiB of 10 GiB), ETA 35m',
  ]);
  assert.equal(buildTickerItems({ spend: { ok: true, short: true, shortBy: 80 } })[0].text, 'Hold off spending today (the Pool runs $80 short)');
  assert.equal(buildTickerItems({ night: { running: true } })[0].text, 'Night Shift: working now');
  assert.equal(buildTickerItems({ night: { inWindow: true, end: 360 } })[0].text, 'Night Shift: between jobs, window until 6 AM');
});

test('ticker items: a missing or broken source hides its item, never a fake 0', () => {
  assert.deepEqual(buildTickerItems({}), []);
  assert.deepEqual(buildTickerItems({
    spend: { ok: false, error: 'Notion down' }, upcoming: null, casino: { ok: true, counts: {} },
    weather: { ok: false }, crew: [], reminders: [], upload: null, night: null,
  }), []);
  assert.deepEqual(buildTickerItems({ spend: { ok: true } }), []); // no daily number: hidden, not $0
});

test('phone backup: the last rclone "Transferred:" byte line', () => {
  const log = [
    'Transferred:   	  512 MiB / 10 GiB, 5%, 4 MiB/s, ETA 40m',
    'Transferred:            3 / 120, 2%',
    'Transferred:   	  1.2 GiB / 10 GiB, 12%, 5 MiB/s, ETA 35m',
    'Transferred:            9 / 120, 7%',
  ].join('\n');
  assert.equal(uploadProgress(log), '12% (1.2 GiB of 10 GiB), ETA 35m');
  assert.equal(uploadProgress('rate limit exceeded'), null);
  assert.equal(uploadProgress('Transferred: 10 GiB / 10 GiB, 100%, 0 B/s, ETA -'), '100% (10 GiB of 10 GiB)');
});

test('night window and day words, in Central time', () => {
  assert.equal(inWindow({ start: 22 * 60, end: 6 * 60 }, new Date('2026-12-13T05:00:00Z')), true); // 11 PM
  assert.equal(inWindow({ start: 22 * 60, end: 6 * 60 }, NOW), false); // 1 PM
  assert.equal(whenDay('2026-12-12', NOW), 'today');
  assert.equal(whenDay('2026-12-16', NOW), 'Wed, Dec 16');
});

test('ticker route: answer cached 60 s, worker reads cached 5 min, never /forecast or /week-budget', async () => {
  resetWallCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticker-'));
  const log = path.join(dir, 'phone-upload.log');
  fs.writeFileSync(log, 'Transferred: 1 GiB / 4 GiB, 25%, 2 MiB/s, ETA 25m\n');
  let t = NOW.getTime();
  const calls = [];
  const bodies = { '/spend-today': { ok: true, short: false, daily: 20 }, '/upcoming': { ok: true, items: [{ date: '2026-12-14', name: 'Allstate', amount: 156.52 }] }, '/gambling/bonus-run': { ok: true, counts: { readyNow: 0 } } };
  const ticker = makeTicker({
    now: () => new Date(t),
    workerGet: async (p) => { calls.push(p); if (p === '/upcoming' && calls.length > 3) throw new Error('down'); return { status: 200, body: JSON.stringify(bodies[p]) }; },
    getWeather: async () => ({ periods: [{ temperature: 70, shortForecast: 'Clear' }] }),
    crewDir: () => dir, reminders: () => [], nightRunning: () => true, nightWindow: () => ({ start: 1320, end: 360 }), uploadLog: log,
  });
  const a = await ticker.get();
  assert.ok(a.items.some((i) => i.kind === 'spend' && /\$20/.test(i.text)));
  assert.ok(a.items.some((i) => i.text === 'No casino bonuses ready right now'));
  assert.ok(a.items.some((i) => i.text === 'Phone backup: 25% (1 GiB of 4 GiB), ETA 25m'));
  assert.ok(a.items.some((i) => i.text === 'Night Shift: working now'));
  assert.equal(calls.length, 3);
  t += 30 * 1000; await ticker.get();
  t += 2 * 60 * 1000; await ticker.get(); // a new answer, but the worker reads are still fresh
  assert.equal(calls.length, 3);
  t += 5 * 60 * 1000; const b = await ticker.get(); // 5 min on: one more round of 3, and /upcoming fails soft
  assert.equal(calls.length, 6);
  assert.equal(b.items.some((i) => i.kind === 'bill'), false);
  assert.ok(calls.every((p) => !/forecast|week-budget/.test(p)));
});
