// Kitchen TV: the Arcade Cup Race leaderboard (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Standings from
// Wolf Hall's GET /kid/games/race (v853): places, Cup points, days left, the champion; the $50 prize line is Horace's one
// money exception (12/2) and the only money that may reach this card. Control-room switch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cupCard, CUP_PRIZE, applyInfoControls, PRIVATE_LINE, tvState } from '../server/tv.js';
import { infoCards, INFO_CARDS, DEFAULT_ORDER } from '../public/tv-deck.js';

const at = (y, m, d, h = 21) => new Date(y, m - 1, d, h, 17);
const race = (o = {}) => ({ ok: true, today: '2026-12-18', race: { name: 'Cup Race', start: '2026-12-03', end: '2027-03-03', prize: CUP_PRIZE, weeks: 13, week: 3, daysLeft: 76,
  started: true, over: false, final: false, champ: [], rows: [{ who: 'Katana', cup: 18, place: 1 }, { who: 'Jake', cup: 12, place: 2 }, { who: 'Horace', cup: 12, place: 2 }, { who: 'Tatiyana', cup: 5, place: 4 }], ...o } });
const html = (s) => infoCards(s).find((c) => c.key === 'cup')?.html || '';

test('cupCard: places in order, days left counted from today, the prize line', () => {
  const c = cupCard(race(), at(2026, 12, 18));
  assert.deepEqual(c.rows.map((r) => [r.who, r.cup, r.place]), [['Katana', 18, 1], ['Horace', 12, 2], ['Jake', 12, 2], ['Tatiyana', 5, 4]]);
  assert.equal(c.daysLeft, 76); assert.equal(c.over, false); assert.equal(c.final, false); assert.equal(c.prize, CUP_PRIZE);
  assert.equal(cupCard(race(), at(2027, 3, 3)).daysLeft, 1, 'the last day');
});

test('cupCard: only the five players, top 5, nothing odd in the numbers, any other prize text dropped', () => {
  const c = cupCard(race({ prize: '$500 cash', rows: [{ who: 'Mallory', cup: 99, place: 1 }, { who: 'Kai', cup: 9, place: 1 }, { who: 'Taylor', cup: '7', place: 2 }, { who: 'Katana', cup: -4, place: 'x' }] }), at(2026, 12, 18));
  assert.deepEqual(c.rows.map((r) => [r.who, r.cup, r.place]), [['Katana', 0, 1], ['Taylor', 7, 2]]);
  assert.equal(c.prize, undefined, 'only the exact Cup prize line is ever shown');
  const many = cupCard(race({ rows: ['Horace', 'Taylor', 'Jake', 'Tatiyana', 'Katana', 'Horace'].map((who, i) => ({ who, cup: 9 - i, place: i + 1 })) }), at(2026, 12, 18), 3);
  assert.equal(many.rows.length, 3);
});

test('cupCard: off before the start, with no scores, on a bad reply; the champion for 14 days after', () => {
  assert.equal(cupCard(race(), at(2026, 12, 2)), null, 'before 12/3');
  assert.equal(cupCard(race({ rows: [] }), at(2026, 12, 18)), null, 'nobody on the board yet');
  assert.equal(cupCard(null), null); assert.equal(cupCard({ ok: false }), null); assert.equal(cupCard({ ok: true, race: { rows: 'x' } }), null);
  const over = cupCard(race({ over: true }), at(2027, 3, 5));
  assert.equal(over.over, true); assert.equal(over.daysLeft, 0); assert.equal(over.final, false);
  const done = cupCard(race({ over: true, final: true, champ: ['Katana'] }), at(2027, 3, 10));
  assert.equal(done.final, true); assert.deepEqual(done.champ, ['Katana']);
  assert.ok(cupCard(race({ over: true, final: true, champ: ['Katana'] }), at(2027, 3, 17)), '14 days after: still up');
  assert.equal(cupCard(race({ over: true, final: true, champ: ['Katana'] }), at(2027, 3, 18)), null, '15 days after: gone');
});

test('the TV card: medals, days left, prize; the champion banner; family-friendly; control-room switch', () => {
  const plain = html({ cup: cupCard(race(), at(2026, 12, 18)) });
  assert.match(plain, /Arcade Cup Race/); assert.match(plain, /76 days left/); assert.match(plain, /🥇 <b>Katana<\/b>/); assert.match(plain, /18 Cup points/);
  assert.match(plain, /Prize: \$50 and the Cup Trophy/);
  // The prize line is the one money exception: take it out and nothing else on the card trips the money filter.
  assert.ok(!PRIVATE_LINE.test(plain.replace(/<div class="cup-prize">[^<]*<\/div>/, '').replace(/<[^>]+>/g, ' ')));
  const champ = html({ cup: cupCard(race({ over: true, final: true, champ: ['Katana'] }), at(2027, 3, 5)) });
  assert.match(champ, /Katana wins the Cup!/);
  const tie = html({ cup: cupCard(race({ over: true, final: true, champ: ['Katana', 'Jake'] }), at(2027, 3, 5)) });
  assert.match(tie, /Katana &amp; Jake win the Cup!/);
  assert.match(html({ cup: cupCard(race({ over: true }), at(2027, 3, 4)) }), /winner is named soon/);
  assert.ok(INFO_CARDS.some((c) => c.key === 'cup')); assert.ok(DEFAULT_ORDER.includes('cup'));
  const s = { cup: cupCard(race(), at(2026, 12, 18)) };
  applyInfoControls(s, ['cup']);
  assert.equal(s.cup, null); assert.equal(html(s), '');
});

test('tvState reads GET /kid/games/race (read-only GET) and builds the card from it', async () => {
  const seen = [];
  const get = async (p) => { seen.push(p); if (p === '/kid/games/race') return { status: 200, body: JSON.stringify(race()) }; return { status: 200, body: '{"ok":false}' }; };
  const s = await tvState({ get, weather: async () => null, now: at(2026, 12, 18), progress: () => '', sources: false });
  assert.ok(seen.includes('/kid/games/race'));
  assert.equal(s.cup.rows[0].who, 'Katana'); assert.equal(s.cup.daysLeft, 76);
});
