// Backup health in the daily system check (Night Shift 12/17): temp folders of fake _summary.json files; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBackups } from '../server/notion-backup.js';
import { attention, renderSystemState } from '../server/system-state.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'whbh-'));
function night(dir, day, counts, errors = {}) {
  fs.mkdirSync(path.join(dir, day), { recursive: true });
  fs.writeFileSync(path.join(dir, day, '_summary.json'), JSON.stringify({ day, ok: !Object.keys(errors).length, counts, errors }));
}
const AT_7AM_1217 = new Date('2026-12-17T13:00:00Z'); // 7 AM Central
const AT_2AM_1217 = new Date('2026-12-17T08:00:00Z'); // 2 AM Central, tonight's backup not due yet

test('no folder or no summaries: none, nothing said', () => {
  assert.equal(checkBackups({ dir: path.join(tmp(), 'missing'), now: AT_7AM_1217 }).status, 'none');
  const d = tmp(); fs.mkdirSync(path.join(d, '2026-12-16'));
  assert.equal(checkBackups({ dir: d, now: AT_7AM_1217 }).status, 'none');
});

test('a good backup this morning is ok, with tables and rows', () => {
  const d = tmp();
  night(d, '2026-12-16', { bills: 100, tiny: 2 });
  night(d, '2026-12-17', { bills: 101, tiny: 0 }); // tiny tables never count as shrinking
  const r = checkBackups({ dir: d, now: AT_7AM_1217 });
  assert.equal(r.status, 'ok'); assert.equal(r.lastGood, '2026-12-17'); assert.equal(r.tables, 2); assert.equal(r.rows, 101);
  assert.equal(r.words, undefined);
});

test('one missed night is not flagged; two are (stale)', () => {
  const d = tmp();
  night(d, '2026-12-16', { bills: 100 });
  assert.equal(checkBackups({ dir: d, now: AT_7AM_1217 }).status, 'ok'); // tonight's missing only
  assert.equal(checkBackups({ dir: d, now: new Date('2026-12-18T07:00:00Z') }).status, 'ok'); // 1 AM 12/18: not due yet
  const r = checkBackups({ dir: d, now: new Date('2026-12-18T13:00:00Z') });
  assert.equal(r.status, 'stale'); assert.match(r.words, /since Dec 16/);
});

test('before 5 AM, last night is still yesterday', () => {
  const d = tmp();
  night(d, '2026-12-15', { bills: 100 });
  assert.equal(checkBackups({ dir: d, now: AT_2AM_1217 }).status, 'ok');
  assert.equal(checkBackups({ dir: d, now: AT_7AM_1217 }).status, 'stale');
});

test('a newest night with failed tables is partial and names them', () => {
  const d = tmp();
  night(d, '2026-12-16', { bills: 100, receipts: 50 });
  night(d, '2026-12-17', { bills: 100 }, { receipts: 'HTTP 500' });
  const r = checkBackups({ dir: d, now: AT_7AM_1217 });
  assert.equal(r.status, 'partial'); assert.deepEqual(r.failed, ['receipts']);
  assert.match(r.words, /missed 1 table \(receipts\).*Dec 16/);
});

test('a table that lost most of its rows since the night before is shrunk', () => {
  const d = tmp();
  night(d, '2026-12-16', { 'bill-payment-log': 400, small: 10, wishlist: 40 });
  night(d, '2026-12-17', { 'bill-payment-log': 120, small: 1, wishlist: 35 });
  const r = checkBackups({ dir: d, now: AT_7AM_1217 });
  assert.equal(r.status, 'shrunk');
  assert.deepEqual(r.shrunk, [{ name: 'bill-payment-log', before: 400, after: 120 }]);
  assert.match(r.words, /bill-payment-log 400 to 120 rows since Dec 16/);
});

test('an old drop is not re-flagged once the backup is stale (stale wins)', () => {
  const d = tmp();
  night(d, '2026-12-10', { bills: 400 });
  night(d, '2026-12-11', { bills: 10 });
  assert.equal(checkBackups({ dir: d, now: AT_7AM_1217 }).status, 'stale');
});

test('system check: words go under Needs you and the Oracle line shows the newest copy', () => {
  const base = { agents: [], night: { queue: [], branches: {} }, wolfHall: {}, oracle: {}, problems: [] };
  const okState = { ...base, backup: { status: 'ok', lastGood: '2026-12-17', tables: 57, rows: 4085 } };
  assert.equal(attention(okState).length, 0);
  assert.match(renderSystemState(okState), /Notion backup: newest good copy 2026-12-17 \(57 tables, 4,085 rows\)/);
  const bad = { ...base, backup: { status: 'stale', lastGood: '2026-12-10', tables: 1, rows: 5, words: 'The nightly Wolf Hall backup hasn\'t saved a good copy since Dec 10.' } };
  assert.ok(attention(bad).some((x) => /since Dec 10/.test(x)));
  assert.match(renderSystemState(bad), /; stale/);
});
