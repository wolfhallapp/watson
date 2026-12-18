// Kitchen TV: what we're out of (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Read-only from Wolf Hall's
// GET /provisions: the open NEED items by store with who added them; never amounts, prices, budgets or the bought list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needCard, needWho, tvState, applyInfoControls } from '../server/tv.js';
import { infoCards, INFO_CARDS, cardOrder, DEFAULT_ORDER } from '../public/tv-deck.js';

const row = (item, store, addedBy, over = {}) => ({ id: 'x', item, kind: 'Need', status: 'Open', icon: '', category: 'Other', store, amount: '2 for $5', addedBy, addedAt: '2026-12-17', gotAt: null, ...over });
const view = (list) => ({
  ok: true, have: [{ item: 'Rice', quantity: 2 }], list,
  bought: [{ label: 'Walmart order', total: 123.45 }], people: [], meals: [], locations: [], categories: [],
  order: { status: 'Collecting', submitted: [], store: 'Walmart' }, orderNeeds: ['Horace', 'Taylor', 'Jake'],
});

test('needCard: open NEEDs only, grouped by store (Walmart, HEB, any store, then others), who added each', () => {
  const c = needCard(view([
    row('Paper towels', 'Walmart', 'Jake'), row('Tortillas', 'HEB', 'Taylor'), row('Milk', 'Either', 'Horace'),
    row('Wood screws', 'Home Depot', 'Jake'), row('Eggs', 'Walmart', 'The Oracle'),
    row('Chips', 'Walmart', 'Taylor', { kind: 'Want' }), row('Bread', 'Walmart', 'Taylor', { status: 'Got' }),
    row('paper towels', 'Walmart', 'Taylor'),
  ]));
  assert.deepEqual(c.stores.map((g) => g.store), ['Walmart', 'HEB', 'Any store', 'Home Depot']);
  assert.deepEqual(c.stores[0].items, [{ item: 'Paper towels', who: 'Jake' }, { item: 'Eggs', who: 'the Oracle' }], 'a duplicate once, family names and the Oracle');
  assert.equal(c.total, 5); assert.equal(c.more, 0);
  assert.doesNotMatch(JSON.stringify(c), /\$|amount|123|total":1/);
});

test('needCard: money, Botanical, gambling and grown-up items are left off; a private store name is hidden; caps', () => {
  const c = needCard(view([
    row('Botanical refill', 'Walmart', 'Horace'), row('Gift card', 'Walmart', 'Horace'), row('Cigs', 'Walmart', 'Taylor'),
    row('Lottery scratch-offs', 'Walmart', 'Taylor'), row('Beer', 'HEB', 'Taylor'), row('Pay the bill', 'Walmart', 'Horace'),
    row('Dog food', 'Casino gift shop', 'Taylor'), row('Soap', 'Walmart', 'Katana'),
  ]));
  assert.deepEqual(c.stores, [{ store: 'Walmart', items: [{ item: 'Soap', who: 'Katana' }], more: 0 }, { store: 'Other stores', items: [{ item: 'Dog food', who: 'Taylor' }], more: 0 }]);
  const many = needCard(view(Array.from({ length: 9 }, (_, i) => row('Thing ' + i, 'Walmart', 'Jake')).concat(['A', 'B', 'C', 'D'].map((s) => row('Item ' + s, 'Store ' + s, 'Jake')))));
  assert.equal(many.stores.length, 4); assert.equal(many.stores[0].items.length, 6); assert.equal(many.stores[0].more, 3);
  assert.equal(many.total, 13); assert.equal(many.more, 13 - 6 - 3);
  assert.equal(needCard({ ok: false }), null);
  assert.equal(needCard({ ok: true }), null);
  assert.equal(needCard(view([])), null, 'nothing needed: no card');
  assert.equal(needCard(view([row('Botanical', 'Walmart', 'Horace')])), null, 'only private items: no card');
});

test('the card: after What\'s for dinner, escaped, no money, can be switched off', () => {
  assert.equal(DEFAULT_ORDER.indexOf('need'), DEFAULT_ORDER.indexOf('dinner') + 1);
  assert.ok(INFO_CARDS.some((c) => c.key === 'need'));
  const s = { need: needCard(view([row('Paper towels', 'Walmart', 'Jake'), row('Salsa <b>', 'HEB', 'Taylor'), row('Milk', 'Either', '')])) };
  const html = infoCards(s).find((c) => c.key === 'need').html;
  assert.match(html, /What we(&#39;|')re out of/);
  assert.match(html, /3 things on the list/);
  assert.match(html, /<li><b>Walmart<\/b> <span class="nitem">Paper towels <i>\(Jake\)<\/i><\/span><\/li>/);
  assert.match(html, /Salsa &lt;b&gt;/);
  assert.match(html, /<b>Any store<\/b> <span class="nitem">Milk<\/span>/);
  assert.doesNotMatch(html, /\$|money|budget|price|More on the list/i);
  const big = { need: needCard(view(['A', 'B', 'C', 'D', 'E'].map((x) => row('Item ' + x, 'Store ' + x, 'Jake')))) };
  assert.match(infoCards(big).find((c) => c.key === 'need').html, /More on the list in the Wolf Hall app/);
  assert.equal(infoCards({ ...s, cardsOff: ['need'] }).some((c) => c.key === 'need'), false);
  assert.equal(applyInfoControls({ ...s }, ['need']).need, null);
  assert.equal(infoCards({}).some((c) => c.key === 'need'), false);
  const o = cardOrder(DEFAULT_ORDER.filter((k) => k !== 'need'));
  assert.equal(o.indexOf('need'), o.indexOf('dinner') + 1, 'a saved order from before gets it right after dinner');
});

test('tvState: reads /provisions and fills s.need; a refused read leaves it off', async () => {
  const asked = [];
  const get = async (p) => { asked.push(p); return { status: 200, body: JSON.stringify(p === '/provisions' ? view([row('Milk', 'Walmart', 'Taylor')]) : { ok: true }) }; };
  const s = await tvState({ get, weather: async () => ({ short: '40°F' }), now: new Date(2026, 10, 3, 9), sources: false });
  assert.ok(asked.includes('/provisions'));
  assert.equal(s.need.stores[0].items[0].item, 'Milk');
  assert.doesNotMatch(JSON.stringify(s.need), /\$|123/);
});

test('needWho: household names in any case, the Oracle by either spelling, nothing else (Night Shift 12/18)', () => {
  for (const [v, want] of [['Jake', 'Jake'], ['jake', 'Jake'], [' TAYLOR ', 'Taylor'], ['Katana', 'Katana'],
    ['The Oracle', 'the Oracle'], ['Oracle', 'the Oracle'], ['the oracle', 'the Oracle'],
    ['', ''], [null, ''], [undefined, ''], [42, ''], ['hall.someone@example.com', ''], ['Morpheus', ''], ['Oracle bot', ''], ['Jakey', '']]) {
    assert.equal(needWho(v), want, JSON.stringify(v));
  }
  const c = needCard(view([row('Eggs', 'Walmart', 'The Oracle'), row('Milk', 'Walmart', 'horace'), row('Soap', 'Walmart', 'Stranger')]));
  assert.deepEqual(c.stores[0].items.map((x) => x.who), ['the Oracle', 'Horace', '']);
  const html = infoCards({ need: c }).find((x) => x.key === 'need').html;
  assert.match(html, /Eggs <i>\(the Oracle\)<\/i>/);
  assert.doesNotMatch(html, /Stranger/);
});
