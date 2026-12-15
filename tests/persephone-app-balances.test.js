// Night Shift 12/15: balances Horace types on the app's Collected button (Wolf Hall v237) reach Persephone's
// balance log, once each, without doubling the ones she set herself. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'persephone-bal-'));
process.env.PERSEPHONE_DIR = dir;
const P = await import('../server/persephone.js');

const site = (id, name, scBalance, balanceUpdated) => ({ id, name, scBalance, balanceUpdated });

test('app balances are copied in once, with the app time and source "app"', () => {
  const run = { sites: [site('a', 'AceBet', 0.02, '2026-12-15T00:25:00.000+00:00'), site('b', 'Slot Spot', 0.48, '2026-12-14T15:13:00.000+00:00')],
    paused: [site('c', 'Old Site', 3, '2026-12-01T10:00:00.000Z')] };
  assert.equal(P.recordAppBalances(run), 3);
  const rows = P.readJsonl('balances.jsonl');
  assert.deepEqual(rows.find((r) => r.siteId === 'a'), { at: '2026-12-15T00:25:00.000Z', site: 'AceBet', siteId: 'a', sc: 0.02, source: 'app' });
  assert.equal(P.recordAppBalances(run), 0, 'a second sync adds nothing');
  assert.equal(P.readJsonl('balances.jsonl').length, 3);
});

test('a newer app balance is added; blank or undated ones are skipped', () => {
  const n = P.recordAppBalances({ sites: [site('a', 'AceBet', 0.6, '2026-12-16T01:00:00Z'), site('d', 'NoBal', null, '2026-12-16T01:00:00Z'), site('e', 'NoDate', 1, null)] });
  assert.equal(n, 1);
  const a = P.readJsonl('balances.jsonl').filter((r) => r.siteId === 'a');
  assert.deepEqual(a.map((r) => r.sc), [0.02, 0.6]);
});

test("a balance she set herself isn't doubled when the app stamps it a moment later", () => {
  P.recordBalance('Funrize', 'f', 1.5, 'Persephone', new Date('2026-12-16T02:00:00Z'));
  assert.equal(P.recordAppBalances({ sites: [site('f', 'Funrize', 1.5, '2026-12-16T02:00:01Z')] }), 0);
  assert.equal(P.recordAppBalances({ sites: [site('f', 'Funrize', 2, '2026-12-17T02:00:00Z')] }), 1);
});

test('balance growth per day in patterns uses the copied app balances', () => {
  const items = [{ id: 'x', type: 'Bonus Claim', site: 'AceBet', at: '2026-12-15T00:25:00Z', day: '2026-12-14', sc: null }];
  const p = P.patterns({ items, emails: [], balances: P.readJsonl('balances.jsonl') });
  const s = p.sites.find((x) => x.name === 'AceBet');
  assert.ok(s, 'AceBet in patterns');
  assert.ok(JSON.stringify(s).includes('0.6'), JSON.stringify(s));
});
