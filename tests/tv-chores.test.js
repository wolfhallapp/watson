// Kitchen TV: today's chores card (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Read-only from Wolf Hall's
// GET /chores: who has which chore today, a check when it's ticked, no XP or money, and the control room can switch it off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choresCard, tvState, applyInfoControls } from '../server/tv.js';
import { infoCards, INFO_CARDS, cardOrder, DEFAULT_ORDER } from '../public/tv-deck.js';

// The shape of GET /chores (choreView) on Thursday 12/17/2026, trimmed.
const ch = (o) => ({ room: 'Kitchen', light: true, locked: false, covering: '', date: null, until: null, xp: 5, canTick: false, canUndo: false, done: null, ...o });
const view = (over = {}) => ({
  ok: true, today: '2026-12-17', away: false, xp: { Jake: 315 }, canEdit: false, mine: [],
  rooms: [
    { room: 'Kitchen', chores: [
      ch({ id: 'dishes', name: 'Do the dishes', every: 'daily', who: 'Jake', status: 'done', done: { by: 'Jake', at: '2026-12-17T20:00:00Z' } }),
      ch({ id: 'kitchen-wipe', name: 'Wipe down the stove, table and appliances', every: 'daily', who: 'Taylor', status: 'due' }),
      ch({ id: 'fridge', name: 'Toss old food from the fridges', every: 'weekly', day: 'Thursday', who: 'Horace', status: 'due' }),
    ] },
    { room: 'Living room', chores: [
      ch({ id: 'living-tidy', name: 'Pick up the living room', every: 'daily', who: 'Anyone', status: 'due' }),
      ch({ id: 'vacuum', name: 'Vacuum the rugs and the couch', every: 'weekly', day: 'Wednesday', who: 'Jake', status: 'this week' }),
      ch({ id: 'floors', name: 'Sweep and mop the floors', every: 'weekly', day: 'Saturday', who: 'Jake', status: 'done', done: { by: 'Jake', at: 'x' } }),
    ] },
    { room: 'Bedrooms', chores: [
      ch({ id: 'girls-room', name: "Get the girls' room ready for Christmas (bedding, space)", every: 'once', who: 'Horace', date: '2026-12-21', until: '2026-12-22', status: 'soon' }),
      ch({ id: 'pay', name: 'Pay the light bill', every: 'daily', who: 'Horace', status: 'due' }),
    ] },
  ],
  ...over,
});

test('choresCard: only today\'s chores, grouped by who, with done ticks', () => {
  const c = choresCard(view());
  assert.deepEqual(c.people.map((p) => p.who), ['Horace', 'Taylor', 'Jake', 'Anyone']);
  assert.deepEqual(c.people[0].chores, [{ name: 'Toss old food from the fridges', done: false }], 'weekly chore due today shows; money chore and a "soon" one do not');
  assert.deepEqual(c.people[2].chores, [{ name: 'Do the dishes', done: true }]);
  assert.equal(c.done, 1); assert.equal(c.total, 4);
  assert.equal(c.weekLeft, 1, 'vacuum (not done, due another day) counts; floors (done) does not');
  assert.doesNotMatch(JSON.stringify(c), /xp|315|canTick|\bat\b|light bill|\$/i);
});

test('choresCard: a one-time chore on its days, a cover note, and nothing when away or broken', () => {
  const v = view({ today: '2026-12-21' });
  v.rooms[2].chores[0].status = 'due';
  v.rooms[0].chores[1].covering = 'Jake'; v.rooms[0].chores[1].who = 'Horace';
  const c = choresCard(v);
  assert.ok(c.people[0].chores.some((x) => x.name.startsWith("Get the girls' room")));
  assert.ok(c.people[0].chores.some((x) => x.covering === 'Jake'));
  assert.equal(choresCard(view({ away: true })), null);
  assert.equal(choresCard({ ok: false }), null);
  assert.equal(choresCard({ ok: true }), null);
  assert.equal(choresCard(view({ rooms: [] })), null);
});

test('the card: after Around the house, shows ticks, can be switched off', () => {
  assert.equal(DEFAULT_ORDER.indexOf('chores'), DEFAULT_ORDER.indexOf('house') + 1);
  assert.ok(INFO_CARDS.some((c) => c.key === 'chores'));
  const s = { chores: choresCard(view()) };
  const card = infoCards(s).find((c) => c.key === 'chores');
  assert.match(card.html, /Today(&#39;|')s chores/);
  assert.match(card.html, /1 of 4 done/);
  assert.match(card.html, /<b>Jake<\/b><span class="cdone">✅ Do the dishes/);
  assert.match(card.html, /<span class="cdue">⬜ Wipe down the stove/);
  assert.match(card.html, /1 more to do this week/);
  assert.doesNotMatch(card.html, /\$|money|budget|xp/i);
  const all = { chores: { people: [{ who: 'Jake', chores: [{ name: 'Do the dishes', done: true }] }], done: 1, total: 1, weekLeft: 0 } };
  assert.match(infoCards(all).find((c) => c.key === 'chores').html, /great job, everybody/);
  assert.equal(infoCards({ ...s, cardsOff: ['chores'] }).some((c) => c.key === 'chores'), false);
  assert.equal(applyInfoControls({ ...s }, ['chores']).chores, null);
  assert.equal(infoCards({}).some((c) => c.key === 'chores'), false, 'no chores, no card');
  const o = cardOrder(DEFAULT_ORDER.filter((k) => k !== 'chores'));
  assert.equal(o.indexOf('chores'), o.indexOf('house') + 1, 'a saved order from before gets it right after Around the house');
});

test('tvState: reads /chores and fills s.chores', async () => {
  const asked = [];
  const get = async (p) => { asked.push(p); return { status: 200, body: JSON.stringify(p === '/chores' ? view() : { ok: true }) }; };
  const s = await tvState({ get, weather: async () => ({ short: '40°F' }), now: new Date(2026, 10, 2, 9), sources: false });
  assert.ok(asked.includes('/chores'));
  assert.equal(s.chores.total, 4);
});
