// Her desk, the task board, the log and her look (Oracle page rework, 12/3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeDesk, screenId, MOCK_HEADERS } from '../server/desk.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'desk-'));
let clock = Date.parse('2026-12-03T20:00:00Z');
const now = () => new Date(clock += 1000);

test('tasks: add, move between lanes with an index, done, clear into the log', () => {
  const d = makeDesk(tmp(), { now });
  const a = d.tasks.add({ text: 'Order the mic', owner: 'horace' });
  const b = d.tasks.add({ text: 'Sort branches', owner: 'oracle' });
  const c = d.tasks.add({ text: 'Ask Persephone', owner: 'oracle' });
  assert.throws(() => d.tasks.add({ text: '  ' }), /needs some words/);
  assert.throws(() => d.tasks.add({ text: 'x', owner: 'taylor' }), /Owner/);
  // His task dragged to the top of her lane
  d.tasks.update(a.id, { owner: 'oracle', index: 0 });
  const hers = d.tasks.all().filter((t) => t.owner === 'oracle').map((t) => t.id);
  assert.deepEqual(hers, [a.id, b.id, c.id]);
  // ...and to the bottom
  d.tasks.update(a.id, { index: 99 });
  assert.deepEqual(d.tasks.all().filter((t) => t.owner === 'oracle').map((t) => t.id), [b.id, c.id, a.id]);
  d.tasks.update(b.id, { status: 'done' });
  assert.ok(d.tasks.all().find((t) => t.id === b.id).doneAt);
  d.tasks.update(b.id, { status: 'todo' });
  assert.equal(d.tasks.all().find((t) => t.id === b.id).doneAt, undefined);
  d.tasks.update(b.id, { status: 'done' });
  assert.equal(d.tasks.clearDone(), 1);
  assert.equal(d.tasks.all().length, 2);
  const log = d.log({ q: 'sort branches' });
  assert.equal(log.rows.length, 1);
  assert.equal(log.rows[0].kind, 'task');
});

test('desk: handled items leave the desk and land in the log; old items get a stable id', () => {
  const d = makeDesk(tmp(), { now });
  const old = { type: 'screen', title: 'Old item', content: 'from before ids', at: '2026-12-01T10:00:00Z' };
  const fresh = { type: 'screen', id: 'dabc123def456', title: 'Choices', content: '1. Pick\n- A) One\n- B) Two', at: '2026-12-03T10:00:00Z' };
  assert.equal(screenId(old), screenId({ ...old })); // same item, same id after a restart
  assert.equal(screenId(fresh), 'dabc123def456');
  const left = d.handle([old, fresh], screenId(old), { how: 'handled' });
  assert.deepEqual(left, [fresh]);
  assert.equal(d.handle([fresh], 'dnope', {}), null);
  const r = d.log({ q: 'from before ids' });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].kind, 'desk');
  assert.equal(r.rows[0].title, 'Old item');
});

test('log: the whole conversation, newest first, searchable, paged with before', () => {
  const dir = tmp();
  const lines = Array.from({ length: 12 }, (_, i) => JSON.stringify({ at: `2026-11-${String(10 + i).padStart(2, '0')}T12:00:00.000Z`, role: i % 2 ? 'watson' : 'you', text: `line ${i}${i === 3 ? ' about the roof' : ''}` }));
  fs.writeFileSync(path.join(dir, 'history.jsonl'), lines.join('\n') + '\nnot json\n');
  const d = makeDesk(dir, { now });
  const p1 = d.log({ limit: 5 });
  assert.equal(p1.rows.length, 5);
  assert.equal(p1.rows[0].text, 'line 11');
  assert.equal(p1.more, true);
  const p2 = d.log({ limit: 5, before: p1.rows[4].at });
  assert.equal(p2.rows[0].text, 'line 6');
  assert.deepEqual(d.log({ q: 'ROOF' }).rows.map((r) => r.text), ['line 3 about the roof']);
});

test('her look: bounded colours and fonts, and a reset', () => {
  const d = makeDesk(tmp(), { now });
  assert.equal(d.look.get(), null);
  assert.throws(() => d.look.set({ accent: 'red' }), /colour/);
  assert.throws(() => d.look.set({ accent: '#101010' }), /too dark/);
  assert.throws(() => d.look.set({ font: 'comic' }), /font/);
  const l = d.look.set({ accent: '#F0C070', font: 'sans', why: 'feeling brighter' });
  assert.equal(l.accent, '#f0c070');
  assert.equal(d.look.get().font, 'sans');
  d.look.reset();
  assert.equal(d.look.get(), null);
});

test('mockups are served with no scripts allowed', () => {
  const csp = MOCK_HEADERS['Content-Security-Policy'];
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /script-src/);
});
