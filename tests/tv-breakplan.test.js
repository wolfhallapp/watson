// Kitchen TV: the girls' Christmas break plan card (Night Shift 12/17). Only while Girls are here is on, only on a
// planned day; today's ideas plus a line for tomorrow; family-friendly; the control room can switch it off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakPlan, BREAK_PLAN, hereSeason, tvState, applyInfoControls } from '../server/tv.js';
import { infoCards, INFO_CARDS, cardOrder, DEFAULT_ORDER } from '../public/tv-deck.js';

const on = { on: true };

test('breakPlan: only while the girls are here, only on a planned day', () => {
  assert.equal(breakPlan(new Date(2026, 11, 25, 9), null), null);
  assert.equal(breakPlan(new Date(2026, 11, 25, 9), { on: false }), null);
  assert.equal(breakPlan(new Date(2026, 11, 20, 9), on), null, 'before the stay: nothing');
  assert.equal(breakPlan(new Date(2027, 0, 4, 9), on), null, 'after the plan: nothing');
  const x = breakPlan(new Date(2026, 11, 25, 7), on);
  assert.deepEqual(x.names, ['Tatiyana', 'Katana']);
  assert.equal(x.today.title, 'Christmas Day');
  assert.equal(x.today.ideas[0].when, 'Morning');
  assert.equal(x.tomorrow.title, 'Saturday');
  assert.equal(breakPlan(new Date(2026, 11, 31, 23, 59), on).tomorrow.title, 'New Year\'s Day', 'crosses the year');
  assert.equal(breakPlan(new Date(2027, 0, 3, 20), on).tomorrow, null, 'last day has no tomorrow');
});

test('every planned day is a real date in the break and the words stay family-friendly', () => {
  for (const [d, v] of Object.entries(BREAK_PLAN)) {
    assert.match(d, /^(2026-12-(2[5-9]|3[01])|2027-01-0[1-3])$/);
    assert.ok(v.title && v.ideas.length);
    for (const [when, what] of v.ideas) {
      assert.ok(when && what);
      assert.doesNotMatch(what, /\$|money|prize|budget|casino|gambl|botanical|pay|cost|buy/i, what);
    }
  }
  assert.equal(new Date(2026, 11, 26).getDay(), 6, 'the 26th is a Saturday as titled');
  assert.equal(new Date(2027, 0, 3).getDay(), 0, '1/3 is a Sunday as titled');
});

test('hereSeason covers December and 1/1-1/3 only', () => {
  assert.equal(hereSeason(new Date(2026, 11, 1)), true);
  assert.equal(hereSeason(new Date(2027, 0, 3, 22)), true);
  assert.equal(hereSeason(new Date(2027, 0, 4)), false);
  assert.equal(hereSeason(new Date(2026, 10, 30)), false);
});

test('the card: today lines, tomorrow line, after the Christmas card, can be switched off', () => {
  assert.equal(INFO_CARDS[1].key, 'breakplan');
  const s = { breakPlan: breakPlan(new Date(2026, 11, 31, 9), on) };
  const card = infoCards(s).find((c) => c.key === 'breakplan');
  assert.match(card.html, /Today with Tatiyana &amp; Katana/);
  assert.match(card.html, /New Year(&#39;|')s Eve · ideas, pick and mix/);
  assert.match(card.html, /<b>Evening<\/b>Bonfire/);
  assert.match(card.html, /Tomorrow \(New Year(&#39;|')s Day\): Pancakes/);
  assert.doesNotMatch(card.html, /\$|money|budget/i);
  assert.equal(infoCards({ ...s, cardsOff: ['breakplan'] }).some((c) => c.key === 'breakplan'), false);
  assert.equal(applyInfoControls({ ...s }, ['breakplan']).breakPlan, null);
  assert.equal(infoCards({}).some((c) => c.key === 'breakplan'), false, 'no plan, no card');
  const old = DEFAULT_ORDER.filter((k) => k !== 'breakplan');
  const o = cardOrder(old);
  assert.equal(o.indexOf('breakplan'), o.indexOf('christmas') + 1, 'a saved order from before gets it right after Christmas');
});

test('tvState: the break plan shows on New Year\'s Day, when the Christmas card is gone', async () => {
  const asked = [];
  const get = async (p) => { asked.push(p); return { status: 200, body: JSON.stringify(p === '/kid/here' ? { ok: true, here: { on: true, by: 'Katana' } } : { ok: true }) }; };
  const s = await tvState({ get, weather: async () => ({ short: '40°F' }), now: new Date(2027, 0, 1, 9), sources: false });
  assert.ok(asked.includes('/kid/here'));
  assert.equal(s.christmas, null);
  assert.equal(s.breakPlan.today.title, 'New Year\'s Day');
  assert.equal('by' in s.breakPlan, false, 'who flipped it never reaches the TV');
});
