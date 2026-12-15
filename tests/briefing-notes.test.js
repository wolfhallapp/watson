// One-off briefing lines left by night tasks (Night Shift 12/14): data/briefing-notes.json.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { noteLines, readNotes, prepareBriefingExtras } from '../server/briefing-extras.js';
import { WEATHER_UNAVAILABLE } from '../server/weather.js';

test('noteLines: only the notes due today, trimmed; bad entries skipped', () => {
  const notes = [
    { line: ' 💸 Cost cuts ready. ', from: '2026-12-14', until: '2026-12-16' },
    { line: 'too early', from: '2026-12-15' },
    { line: 'too late', until: '2026-12-13' },
    { line: 'always' },
    { line: '' }, null, { from: '2026-12-01' }, { line: 42 },
  ];
  assert.deepEqual(noteLines(notes, '2026-12-14'), ['💸 Cost cuts ready.', 'always']);
  assert.deepEqual(noteLines(notes, '2026-12-16'), ['💸 Cost cuts ready.', 'too early', 'always']);
  assert.deepEqual(noteLines(notes, '2026-12-17'), ['too early', 'always']);
  assert.deepEqual(noteLines(null, '2026-12-14'), []);
  assert.deepEqual(noteLines({ line: 'x' }, '2026-12-14'), []);
});

test('readNotes: file next to the state file; missing or broken file = no notes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  const statePath = path.join(dir, 'briefing-extras.json');
  assert.deepEqual(readNotes(statePath), []);
  fs.writeFileSync(path.join(dir, 'briefing-notes.json'), '{not json');
  assert.deepEqual(readNotes(statePath), []);
  fs.writeFileSync(path.join(dir, 'briefing-notes.json'), JSON.stringify([{ line: 'hi' }]));
  assert.deepEqual(readNotes(statePath), [{ line: 'hi' }]);
});

test('prepareBriefingExtras adds due notes at the end, and a failing notes reader is only logged', async () => {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-')), 'briefing-extras.json');
  const base = { construct: () => null, nightStuck: async () => null, get: async () => { throw new Error('offline'); }, branches: () => [], statePath, now: new Date('2026-12-14T12:40:00Z'), log: () => {} };
  assert.deepEqual(await prepareBriefingExtras({ ...base, notes: () => [{ line: 'note A', until: '2026-12-20' }, { line: 'old', until: '2026-12-01' }] }), [WEATHER_UNAVAILABLE, 'note A']);
  const logs = [];
  assert.deepEqual(await prepareBriefingExtras({ ...base, log: (m) => logs.push(m), notes: () => { throw new Error('boom'); } }), [WEATHER_UNAVAILABLE]);
  assert.ok(logs.some(m => /notes skipped/.test(m)));
});
