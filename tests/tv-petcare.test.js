// Kitchen TV: pet care (Night Shift 12/18, Horace 12/17 "kitchen TV slides"). Read-only from Wolf Hall's GET /pets/care:
// flea & tick, heartworm and the yearly vet visit with their dates; never a cost, never the heat-cycle row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { petCareCard, tvState, applyInfoControls } from '../server/tv.js';
import { infoCards, INFO_CARDS, cardOrder, DEFAULT_ORDER } from '../public/tv-deck.js';

const item = (pet, kinds, status, due, over = {}) => ({ id: pet + '|' + kinds.join('+'), petId: pet, pet, kinds, label: kinds.map((k) => ({ flea: 'Flea & tick', heartworm: 'Heartworm', vet: 'Yearly vet visit & vaccines' }[k])).join(' + '),
  owner: 'Horace', product: null, status, due, last: null, lastBy: null, text: 'x', ...over });
const care = (...items) => ({ ok: true, today: '2026-12-18', items });

test('petCareCard: dated rows only, late first, no heat, no ask/start rows, no cost', () => {
  const c = petCareCard(care(
    { ...item('Leia', ['heat'], 'heat', null), inHeat: true, apart: 'Keep Leia and Snowball apart' },
    item('Leia', ['flea', 'heartworm'], 'soon', '2026-12-20', { product: 'Simparica Trio', last: '2026-11-20', lastBy: 'Jake' }),
    item('Luke', ['flea', 'heartworm'], 'ask', null),
    item('Snowball', ['flea'], 'start', null, { product: 'NexGard' }),
    item('Snowball', ['vet'], 'overdue', '2026-12-10', { last: '2025-12-10' }),
    item('Luke', ['vet'], 'ok', '2027-04-02'),
    item('Leia', ['vet'], 'due', '2026-12-18', { lastBy: 'Somebody', last: '2025-12-18' }),
  ));
  assert.deepEqual(c.rows.map((r) => [r.pet, r.days]), [['Snowball', -8], ['Leia', 0], ['Leia', 2], ['Luke', 105]]);
  assert.equal(c.late, 1);
  assert.equal(c.more, 0);
  assert.deepEqual(c.rows[2], { pet: 'Leia', what: 'Flea & tick + Heartworm', icon: '🐜', product: 'Simparica Trio', due: '2026-12-20', days: 2, lastBy: 'Jake' });
  assert.equal(c.rows[1].lastBy, undefined, 'only household names');
  assert.doesNotMatch(JSON.stringify(c), /heat|apart|Ask Horace|\$|cost/i);
  assert.equal(petCareCard(care(item('Luke', ['vet'], 'ask', null))), null);
  assert.equal(petCareCard({ ok: false, error: 'x' }), null);
  assert.equal(petCareCard({ ok: true, items: [] }), null);
  assert.equal(petCareCard(care(item('Leia', ['vet'], 'ok', '2027-06-10'))), null, 'nothing within 30 days: no card (the live data on 12/17)');
  assert.equal(petCareCard(care(item('Leia', ['vet'], 'ok', '2027-01-17'))).rows.length, 1, 'day 30 still counts');
  const many = petCareCard(care(...Array.from({ length: 8 }, (_, i) => item('Pet' + i, ['vet'], 'ok', '2027-01-0' + (i + 1)))), 6);
  assert.equal(many.rows.length, 6);
  assert.equal(many.more, 2);
});

test('the card: after Pet corner, escaped, late and day wording, can be switched off', () => {
  assert.equal(DEFAULT_ORDER.indexOf('petcare'), DEFAULT_ORDER.indexOf('pet') + 1);
  assert.ok(INFO_CARDS.some((c) => c.key === 'petcare'));
  const s = { petCare: petCareCard(care(
    item('Snow<ball>', ['vet'], 'overdue', '2026-12-17'),
    item('Leia', ['flea', 'heartworm'], 'soon', '2026-12-19', { product: 'Simparica Trio', last: '2026-11-19', lastBy: 'Taylor' }),
    item('Luke', ['vet'], 'ok', '2027-03-05'),
    item('Leia', ['vet'], 'ok', '2027-01-10'),
  )) };
  const html = infoCards(s).find((c) => c.key === 'petcare').html;
  assert.match(html, /<h2>Pet care<\/h2><div class="bsub">1 thing is late\. Check the Pets screen\.<\/div>/);
  assert.match(html, /<li class="warn">🩺 <b>Snow&lt;ball&gt;<\/b> Yearly vet visit &amp; vaccines <span class="pcwhen">1 day late<\/span><\/li>/);
  assert.match(html, /<li class="pcsoon">🐜 <b>Leia<\/b> Flea &amp; tick \+ Heartworm <i>\(Simparica Trio\)<\/i> <span class="pcwhen">tomorrow<\/span><span class="pcby">last by Taylor<\/span><\/li>/);
  assert.match(html, /<span class="pcwhen">in 23 days<\/span>/);
  assert.match(html, /<span class="pcwhen">Mar 5<\/span>/);
  assert.doesNotMatch(html, /\$|cost|price|style=/i);
  assert.equal(infoCards({ ...s, cardsOff: ['petcare'] }).some((c) => c.key === 'petcare'), false);
  assert.equal(applyInfoControls({ ...s }, ['petcare']).petCare, null);
  assert.equal(infoCards({}).some((c) => c.key === 'petcare'), false);
  const o = cardOrder(DEFAULT_ORDER.filter((k) => k !== 'petcare'));
  assert.equal(o.indexOf('petcare'), o.indexOf('pet') + 1, 'a saved order from before gets it right after Pet corner');
});

test('tvState: reads GET /pets/care into s.petCare', async () => {
  const asked = [];
  const get = async (p) => {
    asked.push(p);
    if (p === '/pets/care') return { status: 200, body: JSON.stringify(care(item('Leia', ['vet'], 'soon', '2026-12-20'))) };
    return { status: 200, body: JSON.stringify({ ok: true }) };
  };
  const s = await tvState({ get, weather: async () => ({ short: '40°F' }), now: new Date(2026, 11, 18, 9), sources: false });
  assert.ok(asked.includes('/pets/care'));
  assert.deepEqual(s.petCare.rows.map((r) => [r.pet, r.days]), [['Leia', 2]]);
});
