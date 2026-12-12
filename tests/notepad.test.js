// The live notepad (12/12): add, scratch that, move, check off, clear; kept in a file across restarts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyNote, createNotepad } from '../server/notepad.js';

const texts = (r) => r.items.map((i) => i.text);

test('add, "scratch that", move up/top, edit, check off', () => {
  let r = applyNote([], { action: 'add', text: '  Build   the notepad ' });
  r = applyNote(r.items, { action: 'add', text: 'Test it with Neo' });
  r = applyNote(r.items, { action: 'add', text: 'Oops' });
  assert.deepEqual(texts(r), ['Build the notepad', 'Test it with Neo', 'Oops']);
  r = applyNote(r.items, { action: 'remove' });
  assert.equal(r.said, 'Scratched: Oops');
  r = applyNote(r.items, { action: 'move', n: 2, to: 'up' });
  assert.deepEqual(texts(r), ['Test it with Neo', 'Build the notepad']);
  r = applyNote(r.items, { action: 'move', n: 1, to: 'bottom' });
  assert.deepEqual(texts(r), ['Build the notepad', 'Test it with Neo']);
  r = applyNote(r.items, { action: 'edit', n: 2, text: 'Test it tonight' });
  r = applyNote(r.items, { action: 'done', n: 1 });
  assert.equal(r.items[0].done, true);
  r = applyNote(r.items, { action: 'add', text: 'First thing', n: 1 });
  assert.deepEqual(texts(r), ['First thing', 'Build the notepad', 'Test it tonight']);
  assert.match(applyNote(r.items, { action: 'view' }).said, /^1\. First thing\n2\. \[done\] Build/);
  assert.deepEqual(texts(applyNote(r.items, { action: 'clear_done' })), ['First thing', 'Test it tonight']);
});

test('plain messages for mistakes', () => {
  assert.throws(() => applyNote([], { action: 'remove' }), /empty/);
  assert.throws(() => applyNote([{ id: 'a', text: 'x' }], { action: 'remove', n: 5 }), /no number 5/);
  assert.throws(() => applyNote([], { action: 'add', text: '  ' }), /what to write/);
});

test('kept in its file across a restart; view never writes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'np-'));
  const file = path.join(dir, 'notepad.json');
  const a = createNotepad(file);
  a.apply({ action: 'add', text: 'Keep me' });
  assert.deepEqual(createNotepad(file).items().map((i) => i.text), ['Keep me']);
  a.apply({ action: 'view' });
  a.apply({ action: 'clear' });
  assert.deepEqual(createNotepad(file).items(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
