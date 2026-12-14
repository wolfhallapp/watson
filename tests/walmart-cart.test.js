// Safe Walmart cart helper (Horace 12/13). No network. Run: node --test tests/walmart-cart.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemIdOf, productUrl, pickBuyBoxButton, parseCartLine, parseArrival, checkCart, isForbiddenButton } from '../server/walmart-cart.js';

const DEC13 = new Date(2026, 11, 13);

test('item ids come from plain ids and /ip/ links only', () => {
  assert.equal(itemIdOf('5123456789'), '5123456789');
  assert.equal(itemIdOf('https://www.walmart.com/ip/Crocs-Classic-Clog/123456789?athbdg=L1600'), '123456789');
  assert.equal(itemIdOf('https://www.walmart.com/ip/987654321'), '987654321');
  assert.equal(itemIdOf('https://www.walmart.com/search?q=crocs'), null);
  assert.equal(productUrl('123456789'), 'https://www.walmart.com/ip/123456789');
  assert.throws(() => productUrl('crocs'));
});

test('the 12/13 bug: a carousel Add to cart that comes first on the page is never picked', () => {
  const cands = [
    { label: 'Add to cart', ancestry: ['carousel-container', 'Customers also viewed'], itemId: '111111111' },
    { label: 'Add', ancestry: ['sponsored products'], itemId: '222222222' },
    { label: 'Add to cart', automationId: 'atc', dcaName: 'ItemBuyBoxAddToCartButton', ancestry: ['buy-box'] },
  ];
  assert.deepEqual(pickBuyBoxButton(cands, '333333333'), { pick: 2 });
});

test('a button on another product tile is refused even outside a carousel', () => {
  const cands = [
    { label: 'Add to cart', ancestry: ['grid'], itemId: 'https://www.walmart.com/ip/x/111111111' },
    { label: 'Add to cart', ancestry: ['main'], itemId: null },
  ];
  assert.deepEqual(pickBuyBoxButton(cands, '333333333'), { pick: 1 });
});

test('two unmarked candidates or none: it refuses instead of guessing', () => {
  assert.match(pickBuyBoxButton([{ label: 'Add to cart', ancestry: ['a'] }, { label: 'Add to cart', ancestry: ['b'] }], '333333333').error, /not guessing/);
  assert.match(pickBuyBoxButton([{ label: 'Choose options', ancestry: [] }], '333333333').error, /no buy-box/);
});

test('checkout and pay buttons are never candidates', () => {
  for (const l of ['Check out', 'Continue to checkout', 'Place order', 'Buy now', 'Pay now']) assert.ok(isForbiddenButton(l), l);
  assert.ok(!isForbiddenButton('Add to cart'));
  assert.match(pickBuyBoxButton([{ label: 'Check out', automationId: 'atc', ancestry: ['buy-box'] }], '1234567').error, /no buy-box/);
});

test('arrival dates: the last date in the promise, rolling into next year', () => {
  assert.equal(parseArrival('Arrives by Tue, Dec 16', DEC13), '2026-12-16');
  assert.equal(parseArrival('Delivery Dec 18 - Dec 22', DEC13), '2026-12-22');
  assert.equal(parseArrival('Arrives Jan 3', DEC13), '2027-01-03');
  assert.equal(parseArrival('Rollback Dec 2', DEC13), null);
});

const MIST = 'Body Fantasies Vanilla Body Spray Mist, 8 fl oz\n$34.00\nSold and shipped by Walmart.com\nFree shipping, arrives by Tue, Dec 16\nQty 1';
const CROCS = 'Crocs Kids Classic Clog, Black, Size 4\n$29.99\nSold and shipped by Walmart.com\nFree shipping, arrives by Tue, Dec 16\nQty 1';
const SLIPPERS = 'Faux Fur Slippers for Girls, Pink, Size 3-4\n$14.99\nSold and shipped by CozyFeet Store\n$6.99 shipping\nArrives Dec 23 - Dec 29\nQty 1';

test('a cart line gives name, seller, shipping, price, quantity and arrival', () => {
  const l = parseCartLine(SLIPPERS, { href: 'https://www.walmart.com/ip/x/444444444', today: DEC13 });
  assert.equal(l.itemId, '444444444');
  assert.equal(l.name, 'Faux Fur Slippers for Girls, Pink, Size 3-4');
  assert.equal(l.seller, 'CozyFeet Store');
  assert.equal(l.walmartSells, false);
  assert.equal(l.shipping, 6.99);
  assert.equal(l.price, 14.99);
  assert.equal(l.qty, 1);
  assert.equal(l.arrives, '2026-12-29');
  const c = parseCartLine(CROCS, { href: '/ip/333333333', today: DEC13 });
  assert.equal(c.walmartSells, true);
  assert.equal(c.shipping, 0);
});

test('check flags the stray carousel item, the third-party fee, a late arrival and a missing item', () => {
  const lines = [
    parseCartLine(CROCS, { href: '/ip/333333333', today: DEC13 }),
    parseCartLine(MIST, { href: '/ip/111111111', today: DEC13 }),
    parseCartLine(SLIPPERS, { href: '/ip/444444444', today: DEC13 }),
  ];
  const r = checkCart(lines, [
    { itemId: '333333333', name: 'Crocs Classic Clog', color: 'Black', size: 'Size 4', arriveBy: '2026-12-20' },
    { itemId: '444444444', name: 'Faux Fur Slippers', color: 'Pink', arriveBy: '2026-12-20' },
    { itemId: '555555555', name: 'Milani mascara' },
  ]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.lines[0].problems, []);
  assert.match(r.lines[1].problems.join(), /not on the list.*\$34\.00/);
  const sp = r.lines[2].problems.join(' | ');
  assert.match(sp, /third-party seller: CozyFeet Store/);
  assert.match(sp, /\$6\.99 shipping/);
  assert.match(sp, /arrives 2026-12-29, after 2026-12-20/);
  assert.ok(r.problems.some(p => /missing from the cart: Milani mascara/.test(p)));
});

test('a clean cart passes; a wrong size, color or quantity does not', () => {
  const crocs = parseCartLine(CROCS, { href: '/ip/333333333', today: DEC13 });
  assert.equal(checkCart([crocs], [{ itemId: '333333333', name: 'Crocs Classic Clog', color: 'Black', size: 'Size 4' }]).ok, true);
  const bad = checkCart([crocs], [{ itemId: '333333333', color: 'White', size: 'Size 5', qty: 2 }]);
  assert.equal(bad.ok, false);
  assert.match(bad.problems[0], /size "Size 5".*color "White".*quantity is 1, wanted 2/);
});
