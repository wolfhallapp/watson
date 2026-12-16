// Kitchen TV Christmas mode (Horace 12/13): while Girls are here is on in December, a Christmas card for Tatiyana and
// Katana opens the deck and the page puts on lights and snow. Off, or not December: nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { christmasMode, tvState, applyInfoControls } from '../server/tv.js';
import { buildDeck, infoCards, INFO_CARDS } from '../public/tv-deck.js';

test('christmasMode: only in December, only while the girls are here', () => {
  assert.equal(christmasMode(new Date(2026, 11, 14), null), null);
  assert.equal(christmasMode(new Date(2026, 11, 14), { on: false }), null);
  assert.equal(christmasMode(new Date(2026, 10, 30), { on: true }), null, 'November stays plain');
  assert.equal(christmasMode(new Date(2027, 0, 1), { on: true }), null, 'January stays plain');
  const x = christmasMode(new Date(2026, 11, 14, 23, 30), { on: true });
  assert.deepEqual(x.names, ['Tatiyana', 'Katana']);
  assert.equal(x.days, 11);
  assert.equal(x.line, '11 sleeps until Christmas');
  assert.equal(christmasMode(new Date(2026, 11, 24), { on: true }).line, 'Christmas is tomorrow!');
  assert.equal(christmasMode(new Date(2026, 11, 25), { on: true }).line, 'Merry Christmas!');
  const after = christmasMode(new Date(2026, 11, 28), { on: true });
  assert.equal(after.after, true); assert.equal(after.days, 0);
});

test('after Christmas the card counts to New Year\'s Day, family-friendly', () => {
  const on = { on: true };
  assert.equal(christmasMode(new Date(2026, 11, 26, 8), on).line, '6 sleeps until New Year\'s Day');
  assert.equal(christmasMode(new Date(2026, 11, 30, 23, 59), on).line, '2 sleeps until New Year\'s Day');
  const nye = christmasMode(new Date(2026, 11, 31, 0, 1), on);
  assert.equal(nye.line, 'Happy New Year\'s Eve!'); assert.equal(nye.after, true); assert.equal(nye.days, 0);
  assert.equal(christmasMode(new Date(2027, 0, 1, 0, 1), on), null, 'New Year\'s Day itself stays plain (December only)');
  const html = infoCards({ christmas: nye }).find((c) => c.key === 'christmas').html;
  assert.match(html, /Happy New Year(&#39;|&#x27;|')s Eve!/);
  assert.doesNotMatch(html, /\$|gift|money|budget/i);
});

test('the Christmas card leads the deck, family-friendly, and the control room can switch it off', () => {
  assert.equal(INFO_CARDS[0].key, 'christmas');
  const s = { christmas: christmasMode(new Date(2026, 11, 14), { on: true }), verses: [{ text: 'Glory to God', ref: 'Luke 2:14' }] };
  const cards = infoCards(s);
  assert.equal(cards[0].key, 'christmas');
  assert.match(cards[0].html, /Tatiyana &amp; Katana/);
  assert.match(cards[0].html, /11<\/span> <span class="big">sleeps until Christmas/);
  assert.doesNotMatch(cards[0].html, /\$|gift|money|budget/i);
  assert.equal(buildDeck(s)[0].key, 'christmas');
  assert.equal(infoCards({ ...s, cardsOff: ['christmas'] }).some((c) => c.key === 'christmas'), false);
  assert.equal(applyInfoControls({ ...s }, ['christmas']).christmas, null);
  assert.equal(infoCards({ verses: s.verses }).some((c) => c.key === 'christmas'), false, 'no card when it is off');
});

test('tvState reads Girls are here only in December and fails safe', async () => {
  const asked = [];
  const mk = (here) => async (p) => { asked.push(p); return { status: 200, body: JSON.stringify(p === '/kid/here' ? { ok: true, here } : { ok: true }) }; };
  const wx = async () => ({ short: '50°F' });
  const s = await tvState({ get: mk({ on: true, by: 'Tatiyana', at: 'x' }), weather: wx, now: new Date(2026, 11, 14, 9), sources: false });
  assert.deepEqual(s.christmas.names, ['Tatiyana', 'Katana']);
  assert.equal(JSON.stringify(s.christmas).includes('by'), false, 'who flipped it never reaches the TV');
  assert.ok(asked.includes('/kid/here'));
});

test('a saved card order from before Christmas mode still puts the Christmas card first', async () => {
  const { cardOrder, DEFAULT_ORDER } = await import('../public/tv-deck.js');
  const old = DEFAULT_ORDER.filter((k) => k !== 'christmas').reverse();
  assert.equal(cardOrder(old)[0], 'christmas');
});
