// Kitchen TV: cards that would be cut off shrink, then trim (Night Shift 12/18). A .card hides overflow, so before this the
// Arcade Cup's prize line under five players, a full chores day or four stores of shopping were cut off silently.
// fitCard (public/tv-deck.js) shrinks the text to 70% at most, then moves the last lines of the last list to "+N more".
// This test uses a tiny fake DOM whose height follows the zoom and the hidden lines; scripts/tv-fit-check.mjs checks the
// real thing in Chrome at 1920x1080, 1366x768 and 1280x720.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitCard, infoCards } from '../public/tv-deck.js';
import { worstState } from '../scripts/tv-fit-check.mjs';

function el(tag, cls = '') {
  const e = { tag, className: cls, children: [], dataset: {}, style: {}, hidden: false, textContent: '', parent: null,
    classList: { contains: (c) => e.className.split(/\s+/).includes(c) },
    get firstElementChild() { return e.children[0] || null; },
    get firstChild() { return e.children[0] || null; },
    appendChild(c) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); c.parent = e; e.children.push(c); return c; },
    remove() { if (e.parent) e.parent.children.splice(e.parent.children.indexOf(e), 1); e.parent = null; },
    all() { return e.children.flatMap((c) => [c, ...c.all()]); },
    querySelectorAll(sel) {
      const m = sel === '.fit-more' ? (x) => x.className === 'fit-more' : sel === '[data-fit-hidden]' ? (x) => !!x.dataset.fitHidden : sel === 'ul.lines' ? (x) => x.tag === 'ul' && x.classList.contains('lines') : () => false;
      return e.all().filter(m);
    },
  };
  e.ownerDocument = { createElement: (t) => el(t) };
  return e;
}
/** A card whose content is `head` px plus `line` px per visible list line, times the zoom; the box is `box` px. */
function fakeCard({ lines = 5, line = 100, head = 120, box = 678, kind = 'info' } = {}) {
  const card = el('section', 'card'); card.dataset.kind = kind;
  const h2 = el('h2'); const ul = el('ul', 'lines');
  for (let i = 0; i < lines; i++) ul.appendChild(el('li'));
  card.appendChild(h2); card.appendChild(ul);
  Object.defineProperty(card, 'clientHeight', { get: () => box });
  Object.defineProperty(card, 'scrollHeight', { get: () => {
    const fit = card.children[0]; const z = Number(fit?.style?.zoom || 1);
    const vis = ul.children.filter((li) => !li.hidden).length;
    return Math.max(box, Math.round((head + vis * line) * z));
  } });
  return { card, ul };
}

test('a card that fits is left at full size and not trimmed', () => {
  const { card, ul } = fakeCard({ lines: 4 }); // 520 px in a 678 px box
  assert.equal(fitCard(card), 1);
  assert.equal(card.children.length, 1);
  assert.equal(card.children[0].className, 'fit');
  assert.equal(ul.children.filter((l) => l.hidden).length, 0);
});

test('a slightly long card shrinks its text and keeps every line (the Cup with five players)', () => {
  const { card, ul } = fakeCard({ lines: 6 }); // 720 px -> needs about 94%
  const z = fitCard(card);
  assert.ok(z < 1 && z >= 0.9, 'zoom ' + z);
  assert.equal(ul.children.filter((l) => l.hidden).length, 0);
  assert.ok(card.scrollHeight <= 679);
});

test('a very long card stops shrinking at 70% and moves the last lines to "+N more"', () => {
  const { card, ul } = fakeCard({ lines: 12 });
  const z = fitCard(card);
  assert.ok(z >= 0.7);
  const hidden = ul.children.filter((l) => l.hidden);
  const more = ul.children.find((l) => l.className === 'fit-more');
  assert.ok(hidden.length > 0 && more, 'some lines moved');
  assert.equal(more.textContent, '+' + hidden.length + ' more in the Wolf Hall app');
  assert.equal(ul.children[0].hidden, false, 'the first line always stays');
  assert.ok(card.scrollHeight <= 679);
});

test('calling it again starts from full size (no stacked "+N more", lines come back when there is room)', () => {
  const { card, ul } = fakeCard({ lines: 12 });
  fitCard(card); fitCard(card);
  assert.equal(ul.children.filter((l) => l.className === 'fit-more').length, 1);
  assert.equal(card.children.length, 1, 'wrapped once');
  ul.children.filter((l) => l.className !== 'fit-more').slice(4).forEach((l) => l.remove()); // the list got shorter
  assert.equal(fitCard(card), 1);
  assert.equal(ul.children.filter((l) => l.hidden || l.className === 'fit-more').length, 0);
});

test('pictures, commercials and the live camera are never touched', () => {
  for (const kind of ['slide', 'photo', 'commercial', 'live']) {
    const { card } = fakeCard({ lines: 12, kind });
    assert.equal(fitCard(card), null);
    assert.equal(card.children[0].tag, 'h2', kind + ' not wrapped');
  }
  assert.equal(fitCard(null), null);
});

test('the fit check\'s worst-case data really builds the nine new cards at their server caps', () => {
  const keys = infoCards(worstState()).map((c) => c.key);
  for (const k of ['chores', 'dinner', 'need', 'projects', 'petcare', 'birthdays', 'cup', 'spanish', 'riddle']) assert.ok(keys.includes(k), k);
  const s = worstState();
  assert.equal(s.need.stores.length * s.need.stores[0].items.length, 24);
  assert.equal(s.chores.total, 12);
  assert.equal(s.dinner.week.length, 6);
  assert.equal(s.petCare.rows.length, 6);
});
