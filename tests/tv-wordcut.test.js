// Kitchen TV: long names are cut at a word with "…", never mid-word (Night Shift 12/18). A live-data check of the new
// cards found the House Projects card showing "Mount 3 indoor Blink cameras - front doo".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutWords, projectsCard, needCard, choresCard } from '../server/tv.js';

test('short text is untouched (spaces tidied)', () => {
  assert.equal(cutWords('  Kitchen   wall and floor ', 40), 'Kitchen wall and floor');
  assert.equal(cutWords('x'.repeat(40), 40), 'x'.repeat(40));
  assert.equal(cutWords(null, 10), '');
});

test('long text is cut at a word, fits in n, ends with …', () => {
  const a = cutWords('Mount 3 indoor Blink cameras - front door, back door, Horace\'s room', 40);
  assert.equal(a, 'Mount 3 indoor Blink cameras - front…');
  assert.ok(a.length <= 40);
  // A trailing "+" or dash goes before the "…".
  assert.equal(cutWords('Blink Cameras - Connect to Wolf Hall + the Oracle', 40), 'Blink Cameras - Connect to Wolf Hall…');
  assert.equal(cutWords('Blink Cameras - Connect to the Wolf Hall app', 16), 'Blink Cameras…');
});

test('one very long word is still cut to fit', () => {
  const s = cutWords('Supercalifragilisticexpialidocious stuff', 12);
  assert.equal(s, 'Supercalifr…');
  assert.equal(s.length, 12);
});

test('cards use it: project names and steps, NEED items, chores', () => {
  const p = { id: 'a', name: 'Mount 3 indoor Blink cameras - front door, back door, Horace\'s room', status: 'In Progress', who: ['Jake'], progress: { steps: 2, stepsDone: 1 } };
  const steps = { ok: true, steps: [{ step: 'Done', done: true }, { step: 'Run the cable along the hallway ceiling and staple it every two feet', done: false, who: 'Jake' }] };
  const card = projectsCard([p], { a: steps });
  assert.equal(card.rows[0].name, 'Mount 3 indoor Blink cameras - front…');
  assert.equal(card.rows[0].next, 'Run the cable along the hallway ceiling and staple it…');
  const need = needCard({ ok: true, list: [{ item: 'Great Value frozen pineapple chunks family size', kind: 'Need', status: 'Open', store: 'Walmart', addedBy: 'Jake' }] });
  assert.equal(need.stores[0].items[0].item, 'Great Value frozen pineapple chunks…');
  const ch = choresCard({ ok: true, today: '2026-12-18', away: false, rooms: [{ chores: [{ name: 'Wipe '.repeat(20) + 'end', who: 'Jake', every: 'daily', status: 'due' }] }] });
  const name = ch.people[0].chores[0].name;
  assert.ok(name.length <= 80 && name.endsWith('Wipe…'));
});
