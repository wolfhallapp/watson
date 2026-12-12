// The Quality Lab (12/5/2026): a remake made under its own name lists its original's cuts, so Horace can play the
// old cut beside the new one. Everything runs in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLab } from '../server/tv-lab.js';

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-'));
  const com = path.join(root, 'commercials'), dir = path.join(root, 'lab');
  for (const n of ['ad-old', 'ad-new']) { fs.mkdirSync(path.join(com, n), { recursive: true }); fs.writeFileSync(path.join(com, n, `${n}.mp4`), n); }
  fs.mkdirSync(path.join(com, 'specs'), { recursive: true });
  fs.writeFileSync(path.join(com, 'specs', 'ad-new.json'), JSON.stringify({ name: 'ad-new', remakeOf: 'ad-old' }));
  return { root, com, dir };
}

test('a remake lists its original: live before scoring, kept cuts with their scores after', () => {
  const { com, dir } = setup();
  const lab = createLab({ dir, commercialsDir: com, list: () => ['ad-old', 'ad-new'], titleOf: (n) => ({ title: n.toUpperCase(), format: 'commercial' }) });
  let it = lab.state().items.find((i) => i.name === 'ad-new');
  assert.deepEqual(it.origin, { name: 'ad-old', title: 'AD-OLD', cuts: [], live: true });
  const card = lab.score({ name: 'ad-old', scores: { motion: 1, picture: 2 }, notes: 'bad' });
  it = lab.state().items.find((i) => i.name === 'ad-new');
  assert.equal(it.origin.cuts.length, 1);
  assert.equal(it.origin.cuts[0].cut, card.cut);
  assert.deepEqual(it.origin.cuts[0].scores, { motion: 1, picture: 2 });
  assert.ok(lab.cutFile('ad-old', card.cut));
  assert.equal(lab.state().items.find((i) => i.name === 'ad-old').origin, null);
});

test('no origin when the spec names itself, a bad name, or nothing is left of the original', () => {
  const { com, dir } = setup();
  const lab = createLab({ dir, commercialsDir: com, list: () => ['ad-new'] });
  for (const of of ['ad-new', '../etc', 'ad-gone']) {
    fs.writeFileSync(path.join(com, 'specs', 'ad-new.json'), JSON.stringify({ name: 'ad-new', remakeOf: of }));
    assert.equal(lab.state().items[0].origin, null, of);
  }
});
