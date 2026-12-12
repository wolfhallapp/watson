// The Ideas board (12/12): add, edit, move by number or id, remove, view; kept in a file; seeded on first run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyIdea, createIdeas, IDEAS_MAX, IDEAS_SEED } from '../server/ideas.js';

const titles = (r) => r.items.map((i) => i.title);

test('add with note and tag, move up/top/by id, edit, remove, view', () => {
  let r = applyIdea([], { action: 'add', title: '  Phone   link ', note: 'permanent', tag: 'Oracle' });
  assert.deepEqual(r.items[0], { ...r.items[0], title: 'Phone link', note: 'permanent', tag: 'Oracle' });
  r = applyIdea(r.items, { action: 'add', title: 'Yard map', tag: 'Home' });
  r = applyIdea(r.items, { action: 'add', title: 'Afford it?' });
  assert.equal(r.items[2].tag, 'Oracle'); // default tag
  r = applyIdea(r.items, { action: 'move', n: 3, to: 'top' });
  assert.deepEqual(titles(r), ['Afford it?', 'Phone link', 'Yard map']);
  const yard = r.items[2].id;
  r = applyIdea(r.items, { action: 'move', id: yard, to: 1 });
  assert.deepEqual(titles(r), ['Yard map', 'Afford it?', 'Phone link']);
  r = applyIdea(r.items, { action: 'move', n: 1, to: 'down' });
  assert.deepEqual(titles(r), ['Afford it?', 'Yard map', 'Phone link']);
  r = applyIdea(r.items, { action: 'edit', n: 1, note: 'one tap', tag: 'Wolf Hall' });
  assert.equal(r.items[0].note, 'one tap');
  assert.equal(r.items[0].tag, 'Wolf Hall');
  r = applyIdea(r.items, { action: 'remove', id: yard });
  assert.equal(r.said, 'Removed idea: Yard map');
  assert.match(applyIdea(r.items, { action: 'view' }).said, /^1\. \[Wolf Hall\] Afford it\? \(one tap\)\n2\. \[Oracle\] Phone link/);
});

test('plain messages for mistakes, and a cap', () => {
  assert.throws(() => applyIdea([], { action: 'remove' }), /empty/);
  assert.throws(() => applyIdea([{ id: 'a', title: 'x' }], { action: 'remove', id: 'zz' }), /not on the board/);
  assert.throws(() => applyIdea([], { action: 'add', title: ' ' }), /short title/);
  const full = Array.from({ length: IDEAS_MAX }, (_, i) => ({ id: String(i), title: 'x' + i, note: '', tag: 'Oracle' }));
  assert.throws(() => applyIdea(full, { action: 'add', title: 'one more' }), /full/);
});

test('seeded on first run, kept across a restart; view never writes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-'));
  const file = path.join(dir, 'ideas.json');
  const a = createIdeas(file);
  assert.deepEqual(a.items().map((i) => i.title), IDEAS_SEED.map((s) => s.title));
  const ids = a.items().map((i) => i.id);
  assert.deepEqual(createIdeas(file).items().map((i) => i.id), ids); // the seed is saved, so ids survive a restart
  const before = fs.readFileSync(file, 'utf8');
  a.apply({ action: 'view' });
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  a.apply({ action: 'remove', n: 1 });
  const b = createIdeas(file);
  assert.equal(b.items().length, IDEAS_SEED.length - 1);
  assert.equal(b.items()[0].title, IDEAS_SEED[1].title);
  assert.deepEqual(createIdeas(path.join(dir, 'none.json'), { seed: [] }).items(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
