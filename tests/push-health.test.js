import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pushOutcome, notePush, recorderFor, checkPushHealth, KEEP } from '../server/push-health.js';
import { attention, renderSystemState, gatherSystemState } from '../server/system-state.js';
import { pushHorace } from '../server/signin-watch.js';
import { pushHorace as uptimePush } from '../server/uptime.js';
import { pushMorpheus } from '../server/journal-prompt.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pushh-'));
const at = (s) => new Date(s);
// The real 12/7 -> 12/10 shape: the 12/7 evening note reached his phone; 12/8 the internet was down (no answer);
// 12/9 and 12/10 the app answered "sent 0".
function realShape(file) {
  notePush({ from: 'Tonight from the Night Shift', outcome: 'sent', sent: 1 }, { file, now: at('2026-12-08T03:00:00Z') });
  notePush({ from: 'Tonight from the Night Shift', outcome: 'failed', sent: 0 }, { file, now: at('2026-12-09T03:00:00Z') });
  notePush({ from: 'Tonight from the Night Shift', outcome: 'nophone', sent: 0 }, { file, now: at('2026-12-10T03:00:00Z') });
  notePush({ from: 'Tonight from the Night Shift', outcome: 'nophone', sent: 0 }, { file, now: at('2026-12-11T03:00:00Z') });
}

test('pushOutcome: a phone took it, the app answered with no phone, or no real answer', () => {
  assert.equal(pushOutcome(true, { ok: true, sent: 1 }), 'sent');
  assert.equal(pushOutcome(true, { ok: true, sent: 0, inactive: 1 }), 'nophone');
  assert.equal(pushOutcome(true, { ok: true }), 'nophone');
  assert.equal(pushOutcome(false, { error: 'Notion API error 429' }), 'failed');
  assert.equal(pushOutcome(true, null), 'failed');
  assert.equal(pushOutcome(true, { ok: false, error: 'VAPID keys not set' }), 'failed');
});

test('no record yet, or only dropped connections: nothing to say', () => {
  const dir = tmp(), file = path.join(dir, 'p.jsonl');
  try {
    assert.deepEqual(checkPushHealth(file), { status: 'none' });
    notePush({ from: 'x', outcome: 'failed' }, { file });
    assert.deepEqual(checkPushHealth(file), { status: 'none' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the 12/9-12/10 shape: no working phone since Dec 7, two in a row, with the fix in plain words', () => {
  const dir = tmp(), file = path.join(dir, 'p.jsonl');
  try {
    realShape(file);
    const h = checkPushHealth(file);
    assert.equal(h.status, 'nophone');
    assert.equal(h.count, 2);
    assert.equal(h.lastOkAt, '2026-12-08T03:00:00.000Z');
    assert.match(h.words, /since Dec 7/);              // 9 PM Central on the 7th
    assert.match(h.words, /the last 2 \(newest Dec 10\)/);
    assert.match(h.words, /Settings, tap Turn on under "Notifications on this phone"/);
    assert.doesNotMatch(h.words, /endpoint|subscription|VAPID|\{/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('one that reaches the phone again clears it; a dropped connection after it does not bring it back', () => {
  const dir = tmp(), file = path.join(dir, 'p.jsonl');
  try {
    realShape(file);
    notePush({ from: 'Morpheus', outcome: 'sent', sent: 1 }, { file, now: at('2026-12-11T15:00:00Z') });
    notePush({ from: 'Morpheus', outcome: 'failed' }, { file, now: at('2026-12-11T16:00:00Z') });
    const h = checkPushHealth(file);
    assert.equal(h.status, 'ok');
    assert.equal(h.words, undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('never worked in the record: "since at least" the first miss; one miss says "the last one"', () => {
  const dir = tmp(), file = path.join(dir, 'p.jsonl');
  try {
    notePush({ from: 'x', outcome: 'nophone' }, { file, now: at('2026-12-10T03:00:00Z') });
    const h = checkPushHealth(file);
    assert.equal(h.status, 'nophone');
    assert.match(h.words, /since at least Dec 9: .* on the last one \(newest Dec 9\)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the record stays small and skips garbled lines', () => {
  const dir = tmp(), file = path.join(dir, 'p.jsonl');
  try {
    fs.writeFileSync(file, 'not json\n{"at":"bad","outcome":"sent"}\n');
    for (let i = 0; i < KEEP + 10; i++) notePush({ from: 'x', outcome: 'sent', sent: 1 }, { file, now: new Date(Date.UTC(2026, 11, 1, 0, i)) });
    assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, KEEP);
    assert.equal(checkPushHealth(file).status, 'ok');
    notePush({ from: 'x', outcome: 'sent' }, { file: path.join(dir, 'no', 'such', 'dir', 'p.jsonl') }); // never throws
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('only the real fetch writes the real record (tests with their own fetch never touch it)', () => {
  assert.equal(recorderFor(globalThis.fetch), notePush);
  assert.notEqual(recorderFor(async () => ({})), notePush);
});

test('all three senders note what the app answered, through the record they are given', async () => {
  const notes = [];
  const record = (e) => notes.push(e);
  const answer = (j, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => j });
  await pushHorace('hi', { fetchImpl: answer({ ok: true, sent: 0, inactive: 1 }), key: () => 'k', title: 'Tonight from the Night Shift', record });
  await pushMorpheus('hi', { fetchImpl: answer({ ok: true, sent: 1 }), key: () => 'k', record });
  await uptimePush('hi', { fetchImpl: answer({ error: 'down' }, false), key: 'k', record }).catch(() => {});
  assert.deepEqual(notes, [
    { from: 'Tonight from the Night Shift', outcome: 'nophone', sent: 0 },
    { from: 'Morpheus', outcome: 'sent', sent: 1 },
    { from: 'Wolf Hall uptime', outcome: 'failed', sent: 0 },
  ]);
});

test('the system check: one "Needs you" line and a line in the Oracle section', async () => {
  const dir = tmp();
  try {
    realShape(path.join(dir, 'push-horace.jsonl'));
    const s = await gatherSystemState({ now: at('2026-12-11T07:30:00Z'), tests: false, dataDir: dir, branches: () => [],
      get: async () => ({ status: 200, body: '{"version":"v779-x"}' }), room: async () => ({ availMB: 20000, totalMB: 24000, holders: [] }) });
    assert.equal(s.phonePush.status, 'nophone');
    const lines = attention(s).filter((l) => /Wolf Hall notification/.test(l));
    assert.equal(lines.length, 1);
    assert.match(renderSystemState(s), /- Your phone's notifications: no working phone since 2026-12-08/);
    // Working again: no line in Needs you, a "working" line in the Oracle section.
    notePush({ from: 'x', outcome: 'sent', sent: 1 }, { file: path.join(dir, 'push-horace.jsonl'), now: at('2026-12-11T08:00:00Z') });
    const s2 = await gatherSystemState({ now: at('2026-12-11T08:30:00Z'), tests: false, dataDir: dir, branches: () => [],
      get: async () => ({ status: 200, body: '{"version":"v779-x"}' }), room: async () => ({ availMB: 20000, totalMB: 24000, holders: [] }) });
    assert.equal(attention(s2).filter((l) => /Wolf Hall notification/.test(l)).length, 0);
    assert.match(renderSystemState(s2), /- Your phone's notifications: working \(last taken 2026-12-11\)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
