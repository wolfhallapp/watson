// Kitchen TV: what's for dinner (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Read-only from Wolf Hall's
// GET /provisions/cook: tonight's cook and dish, who cooks the next nights, no money, and a control-room switch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dinnerCard, tvState, applyInfoControls } from '../server/tv.js';
import { infoCards, INFO_CARDS, cardOrder, DEFAULT_ORDER } from '../public/tv-deck.js';

// The live shape of GET /provisions/cook on Thursday 12/17/2026 (the key's view).
const days = [['2026-12-17', 'Thursday', 'Taylor'], ['2026-12-18', 'Friday', 'Jake'], ['2026-12-19', 'Saturday', 'Horace'], ['2026-12-20', 'Sunday', 'Jake'],
  ['2026-12-21', 'Monday', 'Taylor'], ['2026-12-22', 'Tuesday', 'Horace'], ['2026-12-23', 'Wednesday', 'Jake']];
const view = (over = {}) => ({
  ok: true, today: { date: '2026-12-17', day: 'Thursday', cook: 'Taylor', note: '', from: 'week', decided: null },
  week: days.map(([date, day, cook]) => ({ date, day, cook, note: '', from: 'week' })),
  chart: [], start: '2026-11-30', people: ['Horace', 'Taylor', 'Jake'], mine: false, canDecide: false, canEdit: false, time: '7:30 PM', ...over,
});

test('dinnerCard: not decided yet -> tonight\'s cook, the usual time, the next 6 nights', () => {
  const c = dinnerCard(view());
  assert.deepEqual(c.tonight, { day: 'Thursday', cook: 'Taylor', note: '', what: '', time: '', dishNote: '', usual: '7:30 PM' });
  assert.deepEqual(c.week.map((w) => w.day + ' ' + w.cook), ['Fri Jake', 'Sat Horace', 'Sun Jake', 'Mon Taylor', 'Tue Horace', 'Wed Jake']);
});

test('dinnerCard: decided dish, a money word dropped, a no-cook night, broken input', () => {
  const v = view();
  v.today.decided = { date: '2026-12-17', cook: 'Taylor', what: 'Smothered chicken and rice', time: '7:30 PM', note: 'Under budget tonight', by: 'Taylor', at: 'x', pushes: 1 };
  v.week[2] = { ...v.week[2], cook: '', note: 'Oklahoma trip', from: 'swap' };
  const c = dinnerCard(v);
  assert.equal(c.tonight.what, 'Smothered chicken and rice'); assert.equal(c.tonight.time, '7:30 PM');
  assert.equal(c.tonight.dishNote, '', 'a note with a money word is left off');
  assert.equal(c.tonight.usual, '');
  assert.deepEqual(c.week[1], { day: 'Sat', cook: '', note: 'Oklahoma trip' });
  v.today.decided = { ...v.today.decided, date: '2026-12-16' };
  assert.equal(dinnerCard(v).tonight.what, '', 'yesterday\'s decision is not tonight\'s');
  v.today.decided = { ...v.today.decided, date: '2026-12-17', what: 'Pay day steak' };
  assert.equal(dinnerCard(v).tonight.what, '', 'a dish name with a money word is left off too');
  assert.equal(dinnerCard({ ok: false }), null);
  assert.equal(dinnerCard({ ok: true }), null);
  assert.equal(dinnerCard(view({ today: { date: 'nope' } })), null);
  const empty = view({ week: days.map(([date, day]) => ({ date, day, cook: '', note: '' })) }); empty.today.cook = '';
  assert.equal(dinnerCard(empty), null, 'no cook anywhere and nothing decided: no card');
  const stranger = view(); stranger.today.cook = 'Someone'; stranger.week = [];
  assert.equal(dinnerCard(stranger), null, 'only the three cooks are named');
});

test('the card: after Today\'s chores, both looks, can be switched off', () => {
  assert.equal(DEFAULT_ORDER.indexOf('dinner'), DEFAULT_ORDER.indexOf('chores') + 1);
  assert.ok(INFO_CARDS.some((c) => c.key === 'dinner'));
  const s = { dinner: dinnerCard(view()) };
  let html = infoCards(s).find((c) => c.key === 'dinner').html;
  assert.match(html, /What(&#39;|')s for dinner/);
  assert.match(html, /Taylor is cooking tonight/);
  assert.match(html, /isn(&#39;|')t picked yet · usually about 7:30 PM/);
  assert.match(html, /<li><b>Fri<\/b> Jake cooks<\/li>/);
  assert.equal((html.match(/<li>/g) || []).length, 6);
  const v = view(); v.today.decided = { date: '2026-12-17', cook: 'Taylor', what: 'Frito pie <b>', time: '7 PM', note: 'Bring paper plates', by: 'Taylor', at: 'x' };
  html = infoCards({ dinner: dinnerCard(v) }).find((c) => c.key === 'dinner').html;
  assert.match(html, /Taylor is making <b>Frito pie &lt;b&gt;<\/b>, about 7 PM/);
  assert.match(html, /Bring paper plates/);
  assert.doesNotMatch(html, /\$|money|budget|price/i);
  assert.equal(infoCards({ ...s, cardsOff: ['dinner'] }).some((c) => c.key === 'dinner'), false);
  assert.equal(applyInfoControls({ ...s }, ['dinner']).dinner, null);
  assert.equal(infoCards({}).some((c) => c.key === 'dinner'), false, 'no rota, no card');
  const o = cardOrder(DEFAULT_ORDER.filter((k) => k !== 'dinner'));
  assert.equal(o.indexOf('dinner'), o.indexOf('chores') + 1, 'a saved order from before gets it right after the chores');
});

test('tvState: reads /provisions/cook and fills s.dinner', async () => {
  const asked = [];
  const get = async (p) => { asked.push(p); return { status: 200, body: JSON.stringify(p === '/provisions/cook' ? view() : { ok: true }) }; };
  const s = await tvState({ get, weather: async () => ({ short: '40°F' }), now: new Date(2026, 10, 2, 9), sources: false });
  assert.ok(asked.includes('/provisions/cook'));
  assert.equal(s.dinner.tonight.cook, 'Taylor');
});
