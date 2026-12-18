// Kitchen TV: birthdays coming up (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Family and pets, days to go and
// the age they turn, the next 3 within 60 days, a happy-birthday look on the day, and a control-room switch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { birthdaysCard, applyInfoControls, BIRTHDAYS, PRIVATE_LINE } from '../server/tv.js';
import { infoCards, INFO_CARDS, DEFAULT_ORDER } from '../public/tv-deck.js';

const at = (y, m, d, h = 21) => new Date(y, m - 1, d, h, 17);

test('birthdaysCard: from 12/18/2026 the next ones within 60 days are Jake (turns 19) and Leia (turns 1)', () => {
  const c = birthdaysCard(at(2026, 12, 18));
  assert.deepEqual(c.items.map((b) => [b.who, b.turns, b.days]), [['Jake', 19, 51], ['Leia', 1, 59]]);
  assert.equal(c.items[1].icon, '🐶'); assert.equal(c.items[1].pet, true);
  assert.deepEqual(c.today, []);
});

test('birthdaysCard: on the day, age "is", only the next 3, no age without a birth year, nothing too far off', () => {
  const k = birthdaysCard(at(2027, 6, 22, 8));
  assert.equal(k.items[0].who, 'Kai'); assert.equal(k.items[0].turns, 6); assert.equal(k.items[0].days, 0);
  assert.deepEqual(k.today, ['Kai']);
  const spring = birthdaysCard(at(2027, 3, 10));
  assert.deepEqual(spring.items.map((b) => b.who), ['Tatiyana', 'Snowball', 'Taylor'], 'the next 3 only');
  assert.equal(spring.items[2].turns, undefined, 'Taylor: no birth year on record, so no age');
  assert.equal(birthdaysCard(at(2027, 11, 1)), null, 'nothing within 60 days (11/1 -> Jake 2/7 is 98 days)');
  assert.equal(birthdaysCard(at(2027, 11, 1), { within: 100 }).items[0].who, 'Jake');
  // Leia's own birth date (2/15/2026) is not a birthday: turning 0 is left off.
  assert.ok(!birthdaysCard(at(2026, 2, 15)).items.some((b) => b.who === 'Leia'));
  // Feb 29 birthdays fall on Feb 28 in other years.
  assert.equal(birthdaysCard(at(2027, 2, 20), { list: [{ who: 'Leap', y: 2024, m: 2, d: 29 }] }).items[0].days, 8);
});

test('the TV card: list, party look on the day, family-friendly text, control-room switch', () => {
  const html = (s) => infoCards(s).find((c) => c.key === 'birthdays')?.html || '';
  const plain = html({ birthdays: birthdaysCard(at(2026, 12, 18)) });
  assert.match(plain, /Birthdays coming up/); assert.match(plain, /Jake<\/b> turns 19/); assert.match(plain, /in 59 days/);
  const party = html({ birthdays: birthdaysCard(at(2027, 6, 22)) });
  assert.match(party, /Happy birthday, Kai!/); assert.match(party, /bday-day/);
  assert.ok(!/Kai<\/b>/.test(party), 'the birthday person is in the banner, not repeated in the list');
  for (const b of BIRTHDAYS) assert.ok(!PRIVATE_LINE.test(b.who));
  assert.ok(!PRIVATE_LINE.test(plain.replace(/<[^>]+>/g, ' ')), 'no money words on the card');
  assert.ok(INFO_CARDS.some((c) => c.key === 'birthdays')); assert.ok(DEFAULT_ORDER.includes('birthdays'));
  const s = { birthdays: birthdaysCard(at(2026, 12, 18)) };
  applyInfoControls(s, ['birthdays']);
  assert.equal(s.birthdays, null); assert.equal(html(s), '');
});
