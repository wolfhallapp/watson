// Mifune's Storehouse tool (12/3/2026): read the list, change counts in one tapped call, log every change.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { storehousePathOk, storehouseFetch, createStorehouseTools } from '../server/storehouse-tool.js';
import { subRunBlock, subRunPrompt } from '../server/crew.js';
import { classify } from '../server/approvals.js';

const ID1 = '1a2b3c4d5e6f47a8b9c0d1e2f3a4b5c6';
const ID2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const items = [
  { id: ID1, item: 'H-E-B frozen meatballs', category: 'protein', location: 'freezer', quantity: 1, unit: 'bag', lowThreshold: 1 },
  { id: ID2, item: 'Prego mushroom & green pepper', category: 'pantry', location: 'shelf-stable', quantity: 3, unit: 'jar', lowThreshold: 1 },
];
const fakeFetcher = (calls) => async (method, p, body) => {
  calls.push({ method, p, body });
  if (method === 'GET') return { status: 200, json: { ok: true, items }, body: '' };
  return { status: 200, json: { ok: true, id: p.split('/').pop() }, body: '' };
};
const run = async (tools, name, args) => (await tools.find((t) => t.name === name).handler(args, {})).content[0].text;

test('the tool reaches only the Storehouse list and its rows, with GET and PATCH only', async () => {
  assert.ok(storehousePathOk('/pantry/inventory'));
  assert.ok(storehousePathOk(`/pantry/inventory/${ID1}`));
  assert.ok(storehousePathOk(`/pantry/inventory/${ID2}`));
  for (const p of ['/pool', '/pantry/restock/generate', '/pantry/inventory/../pool', '/pantry/inventory/x', `/pantry/inventory/${ID1}/x`]) assert.equal(storehousePathOk(p), false, p);
  const f = async () => { throw new Error('should not fetch'); };
  await assert.rejects(storehouseFetch('GET', '/pool', null, { fetchImpl: f, key: 'k' }), /only reaches the Storehouse/);
  await assert.rejects(storehouseFetch('DELETE', `/pantry/inventory/${ID1}`, null, { fetchImpl: f, key: 'k' }), /only reads and changes counts/);
  await assert.rejects(storehouseFetch('POST', '/pantry/inventory', {}, { fetchImpl: f, key: 'k' }), /only reads and changes counts/);
});

test('the key goes in the header from code, never from the model', async () => {
  let seen;
  const f = async (url, o) => { seen = { url, o }; return { status: 200, text: async () => '{"ok":true,"items":[]}' }; };
  await storehouseFetch('GET', '/pantry/inventory', null, { fetchImpl: f, key: () => 'secret-k' });
  assert.equal(seen.o.headers['X-Worker-Key'], 'secret-k');
  assert.match(seen.url, /\/pantry\/inventory$/);
});

test('update_counts changes only the quantity, logs before and after, and flags the low mark', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storehouse-'));
  const logFile = path.join(dir, 'storehouse-log.jsonl');
  const calls = [];
  const tools = createStorehouseTools({ card: 'o-test', logFile, fetcher: fakeFetcher(calls), now: () => new Date('2026-12-04T05:00:00Z') });
  const out = await run(tools, 'update_counts', { changes: [
    { id: ID1, quantity: 0.5, why: 'Meatball Tortellini, half the bag' },
    { id: ID2, quantity: 2, why: 'Meatball Tortellini, 1 jar' },
    { id: 'nope', quantity: 1, why: 'not real' },
  ] });
  assert.match(out, /H-E-B frozen meatballs: 1 -> 0.5 bag \(at or under its low mark 1\)/);
  assert.match(out, /Prego mushroom & green pepper: 3 -> 2 jar$/m);
  assert.match(out, /skipped nope/);
  const patches = calls.filter((c) => c.method === 'PATCH');
  assert.deepEqual(patches.map((c) => c.body), [{ quantity: 0.5 }, { quantity: 2 }]);
  const log = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(log.length, 2);
  assert.deepEqual({ card: log[0].card, before: log[0].before, after: log[0].after, item: log[0].item }, { card: 'o-test', before: 1, after: 0.5, item: 'H-E-B frozen meatballs' });
});

test('list returns the items with their ids', async () => {
  const tools = createStorehouseTools({ fetcher: fakeFetcher([]) });
  const got = JSON.parse(await run(tools, 'list', {}));
  assert.equal(got.length, 2);
  assert.equal(got[0].id, ID1);
});

test('only Mifune gets the Storehouse connector, and a change asks for a tap while a read does not', () => {
  assert.equal(subRunBlock('mifune', 'mcp__storehouse__update_counts', {}), null);
  assert.equal(subRunBlock('mifune', 'mcp__storehouse__list', {}), null);
  assert.match(subRunBlock('keymaster', 'mcp__storehouse__update_counts', {}), /no connectors/);
  assert.match(subRunBlock('mifune', 'mcp__claude_ai_Gmail__send_message', {}), /no connectors/);
  assert.equal(classify('mcp__storehouse__list', {}, { trust: false }), null);
  assert.equal(classify('mcp__storehouse__update_counts', {}, { trust: false })?.level, 'medium');
  assert.match(subRunPrompt({ name: 'Mifune', id: 'o-x', ask: 'take out dinner', builtOn: 'x', sources: [{ label: 'a', url: 'b' }] }), /update_counts/);
  assert.doesNotMatch(subRunPrompt({ name: 'Kid', id: 'o-x', ask: 'take out dinner', builtOn: 'x', sources: [{ label: 'a', url: 'b' }] }), /update_counts/);
});
