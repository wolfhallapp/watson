// Her status wall (12/3/2026, Horace's 2C): crew cards, next reminders, her state, weather that fails quietly.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crewCards, nextReminders, herState, wallState, resetWallCache } from '../server/wall.js';

test('crew cards: newest first, each with its latest status', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wall-'));
  const f = path.join(dir, 'board-outbox.jsonl');
  const w = (at, op, id, value) => JSON.stringify({ at, op, path: `cards/${id}`, value });
  fs.writeFileSync(f, [
    w('1', 'write', 'a', { title: 'First', owner: 'Mifune', status: 'running' }),
    w('2', 'write', 'b', { title: 'Second', owner: 'Ghost', status: 'open' }),
    'not json',
    w('3', 'update', 'a', { status: 'done' }),
    w('4', 'update', 'zzz', { status: 'done' }),
  ].join('\n') + '\n');
  assert.deepEqual(crewCards(f).map((c) => [c.id, c.owner, c.status]), [['b', 'Ghost', 'open'], ['a', 'Mifune', 'done']]);
  assert.deepEqual(crewCards(path.join(dir, 'missing.jsonl')), []);
  fs.appendFileSync(f, w('5', 'write', 'c', { title: 'Third', owner: 'Keymaster', status: 'running' }) + '\n');
  assert.deepEqual(crewCards(f, 4, 256 * 1024, { active: true }).map((c) => c.id), ['c']);
});

test('next reminders: only future ones, soonest first, at most three', () => {
  const now = new Date('2026-12-04T05:00:00Z');
  const list = [
    { due: '2026-12-04T04:00:00Z', text: 'past' },
    { due: '2026-12-05T13:00:00Z', text: 'later' },
    { due: '2026-12-04T13:00:00Z', text: 'wake' },
    { due: '2026-12-06T13:00:00Z', text: 'third' },
    { due: '2026-12-07T13:00:00Z', text: 'fourth' },
  ];
  assert.deepEqual(nextReminders(list, now).map((r) => r.text), ['wake', 'later', 'third']);
  assert.deepEqual(nextReminders(null, now), []);
});

test('her state: a waiting tap beats working beats free', () => {
  assert.equal(herState({ busy: true, approvals: [{ title: 'Mifune wants to change counts' }] }).kind, 'waiting');
  assert.match(herState({ approvals: [{ title: 'A' }, { title: 'B' }] }).text, /A \(\+1 more\)/);
  assert.equal(herState({ busy: true }).kind, 'working');
  assert.equal(herState({}).kind, 'free');
});

test('weather: shown when NWS answers, a plain "not ok" when it does not, and cached', async () => {
  resetWallCache();
  let calls = 0;
  const good = async () => { calls++; return { periods: [{ temperature: 48, temperatureUnit: 'F', shortForecast: 'Clear', windDirection: 'N', windSpeed: '5 mph' }] }; };
  const now = new Date('2026-12-04T05:00:00Z');
  const a = await wallState({ now, getWeather: good });
  assert.deepEqual(a.weather, { ok: true, temp: 48, unit: 'F', text: 'Clear', wind: 'N 5 mph' });
  await wallState({ now: new Date(now.getTime() + 60000), getWeather: good });
  assert.equal(calls, 1);
  resetWallCache();
  const b = await wallState({ now, getWeather: async () => { throw new Error('NWS down'); } });
  assert.deepEqual(b.weather, { ok: false });
  assert.deepEqual(b.crew, []);
});
