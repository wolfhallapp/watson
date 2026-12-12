// The launch doors on her page (12/12, his item 6: fewer words, more pictures): every door from the old More list is
// still there, as a big icon in the header and in the More grid, and the header doors open the same buttons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const doors = html.match(/<nav class="doors"[\s\S]*?<\/nav>/)?.[0] || '';
const more = html.match(/<nav class="door-menu-list"[\s\S]*?<\/nav>/)?.[0] || '';

test('launch doors: every function is still reachable, each with an icon', () => {
  for (const href of ['her.html', 'usage.html', 'booth.html', 'budget.html', 'tvroom.html']) {
    assert.match(doors, new RegExp(`href="${href.replace('.', '\\.')}"`), `header door ${href}`);
    assert.match(more, new RegExp(`href="${href.replace('.', '\\.')}"`), `More door ${href}`);
  }
  for (const id of ['menu-crew', 'menu-activity', 'btn-settings']) {
    assert.match(more, new RegExp(`id="${id}"`), `More button ${id}`);
    assert.match(doors, new RegExp(`data-door="${id}"`), `header door for ${id}`);
  }
  const tiles = doors.match(/class="door"/g) || [];
  assert.equal(tiles.length, (doors.match(/<use href="#i-[a-z]+"\/>/g) || []).length, 'one icon per door');
  for (const m of doors.matchAll(/<use href="#(i-[a-z]+)"/g)) assert.match(html, new RegExp(`<symbol id="${m[1]}"`), `${m[1]} is in the sprite`);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>|\sstyle="(?!position:absolute)/, 'no inline script or style (her page policy)');
});

test('launch doors: the header doors click the same buttons', () => {
  const js = fs.readFileSync(new URL('../public/oracle-desk.js', import.meta.url), 'utf8');
  assert.match(js, /\.doors \[data-door\][\s\S]*?\$\(b\.dataset\.door\)\?\.click\(\)/);
});
