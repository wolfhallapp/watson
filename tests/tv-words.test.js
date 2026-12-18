// Kitchen TV: Spanish word and kids' riddle of the day (Night Shift 12/18, Horace 12/17 "kitchen TV slides").
// 120+ of each, picked by date, family-friendly (the girls see this screen), the riddle's answer on the next pass,
// and a control-room switch for each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPANISH_WORDS, RIDDLES, spanishOfDay, riddleOfDay } from '../server/tv-words.js';
import { applyInfoControls, PRIVATE_LINE } from '../server/tv.js';
import { infoCards, buildDeck, INFO_CARDS, DEFAULT_ORDER } from '../public/tv-deck.js';

const at = (y, m, d, h = 21) => new Date(y, m - 1, d, h, 17);

test('lists: 120+ of each, every entry complete, no repeats, nothing private or money-related', () => {
  assert.ok(SPANISH_WORDS.length >= 120, 'Spanish words: ' + SPANISH_WORDS.length);
  assert.ok(RIDDLES.length >= 120, 'riddles: ' + RIDDLES.length);
  for (const w of SPANISH_WORDS) { assert.equal(w.length, 5, String(w)); for (const x of w) assert.ok(x && typeof x === 'string', String(w)); }
  for (const r of RIDDLES) { assert.equal(r.length, 2, String(r)); assert.ok(r[0].trim() && r[1].trim()); }
  assert.equal(new Set(SPANISH_WORDS.map((w) => w[0])).size, SPANISH_WORDS.length, 'no repeated word');
  assert.equal(new Set(RIDDLES.map((r) => r[0])).size, RIDDLES.length, 'no repeated riddle');
  const all = SPANISH_WORDS.flat().concat(RIDDLES.flat()).join('\n');
  // The TV's own private-line check (money, bills, gambling...) must pass every entry.
  for (const line of all.split('\n')) assert.ok(!PRIVATE_LINE.test(line), 'private word in: ' + line);
  assert.ok(!/\bno[:,] |not a riddle/i.test(RIDDLES.map((r) => r[1]).join('\n')), 'answers are plain, no joke twists');
});

test('picked by date: same all day, changes the next day, walks the whole list', () => {
  assert.deepEqual(spanishOfDay(at(2026, 12, 18, 6)), spanishOfDay(at(2026, 12, 18, 23)));
  assert.deepEqual(riddleOfDay(at(2026, 12, 18, 6)), riddleOfDay(at(2026, 12, 18, 23)));
  assert.notDeepEqual(spanishOfDay(at(2026, 12, 18)), spanishOfDay(at(2026, 12, 19)));
  assert.notDeepEqual(riddleOfDay(at(2026, 12, 18)), riddleOfDay(at(2026, 12, 19)));
  const words = new Set(), riddles = new Set();
  for (let i = 0; i < 200; i++) { const d = new Date(2026, 11, 18 + i); words.add(spanishOfDay(d).word); riddles.add(riddleOfDay(d).q); }
  assert.equal(words.size, SPANISH_WORDS.length); assert.equal(riddles.size, RIDDLES.length);
  const w = spanishOfDay(at(2026, 12, 18));
  assert.deepEqual(Object.keys(w), ['word', 'say', 'means', 'example', 'exampleEn']);
});

test('the TV cards: word with how to say it, riddle answer only on the next pass, control-room switches', () => {
  const s = { spanish: spanishOfDay(at(2026, 12, 18)), riddle: riddleOfDay(at(2026, 12, 18)) };
  const card = (key, pass) => infoCards(s, { pass }).find((c) => c.key === key)?.html || '';
  assert.match(card('spanish', 0), /Spanish word of the day/);
  assert.ok(card('spanish', 0).includes(s.spanish.word) && card('spanish', 0).includes('say it: ' + s.spanish.say));
  const first = card('riddle', 0), next = card('riddle', 1);
  assert.ok(first.includes('Riddle of the day') && first.includes('next time around'));
  assert.ok(!first.includes('class="ra"'), 'no answer on the first pass');
  assert.ok(next.includes('class="ra"') && !next.includes('next time around'), 'answer on the next pass');
  // buildDeck passes its pass number through.
  assert.ok(buildDeck(s, { pass: 1 }).some((c) => c.key === 'riddle' && c.html.includes('class="ra"')));
  assert.ok(!buildDeck(s, { pass: 2 }).some((c) => c.key === 'riddle' && c.html.includes('class="ra"')));
  // HTML-escaped (an apostrophe or quote can't break the card).
  const tricky = infoCards({ riddle: { q: '<b>x</b>', a: 'y' } }).find((c) => c.key === 'riddle').html;
  assert.ok(tricky.includes('&lt;b&gt;x'));
  for (const k of ['spanish', 'riddle']) { assert.ok(INFO_CARDS.some((c) => c.key === k)); assert.ok(DEFAULT_ORDER.includes(k)); }
  assert.equal(infoCards({ ...s, cardsOff: ['riddle'] }).filter((c) => c.key === 'riddle').length, 0);
  const off = { ...s };
  applyInfoControls(off, ['spanish', 'riddle']);
  assert.equal(off.spanish, null); assert.equal(off.riddle, null);
  assert.equal(infoCards(off).filter((c) => c.key === 'spanish' || c.key === 'riddle').length, 0);
});
