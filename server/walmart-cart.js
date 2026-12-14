// Safe Walmart cart helper (Horace 12/13). Pure logic, no network: the browser side is scripts/walmart-cart.mjs.
// Why: on 12/13 the first "Add to cart" on a product page belonged to a recommended-items carousel, so a $34 body
// mist and a $25 oil went into Katana's cart instead of her items. Rules here:
//  1. Add by item id only, and only with the product's own buy-box button (never a carousel or "similar items" one).
//  2. After adding, read the cart and check every line against what we meant to add: name, size, color, seller,
//     shipping fee, arrival date and quantity. Anything in the cart we didn't mean to add is flagged too.
//  3. Never check out, never pay, never touch a "Place order" or "Continue to checkout" button.

export const CART_URL = 'https://www.walmart.com/cart';

// Walmart item ids are 6 to 12 digits (the number at the end of a /ip/ link).
export function itemIdOf(urlOrId) {
  const s = String(urlOrId ?? '').trim();
  if (/^\d{6,12}$/.test(s)) return s;
  const m = s.match(/\/ip\/(?:[^/?#]*\/)?(\d{6,12})(?:[/?#]|$)/);
  return m ? m[1] : null;
}

export function productUrl(itemId) {
  const id = itemIdOf(itemId);
  if (!id) throw new Error(`not a Walmart item id: ${itemId}`);
  return `https://www.walmart.com/ip/${id}`;
}

// Words that mark a button as one we must never press.
export const FORBIDDEN_BUTTON = /check\s*out|place\s+(your\s+)?order|continue\s+to\s+(checkout|payment)|pay\s+now|buy\s+now|submit\s+order/i;

export function isForbiddenButton(label) {
  return FORBIDDEN_BUTTON.test(String(label || ''));
}

// Containers that hold OTHER products: an add button inside one of these is never ours.
export const NOT_OURS = /carousel|recommend|similar|sponsored|related|also[-_ ]?(viewed|bought)|frequently|compare|item[-_ ]?stack|swiper|sp-|ad-?unit|bundle|customers[-_ ]who|more[-_ ]to[-_ ]consider|people[-_ ]also/i;

// Pick the buy-box button from a list of add-to-cart candidates the page reported.
// Each candidate: { label, automationId, dcaName, ancestry: [strings: ids, classes, data-testids, aria-labels of
// its ancestors], itemId (an /ip/ id found in the nearest product link, if any) }.
// Returns { pick: index } or { error } — exactly one safe candidate, or we refuse.
export function pickBuyBoxButton(candidates, wantItemId) {
  const want = itemIdOf(wantItemId);
  const safe = [];
  candidates.forEach((c, i) => {
    if (isForbiddenButton(c.label)) return;
    if (!/add\s+to\s+cart|^add$/i.test(String(c.label || '').trim())) return;
    if ((c.ancestry || []).some(a => NOT_OURS.test(String(a)))) return;
    if (c.itemId && want && itemIdOf(c.itemId) !== want) return; // the button sits on another product's tile
    safe.push({ i, c });
  });
  // Prefer Walmart's own buy-box markers when present.
  const marked = safe.filter(({ c }) => /buybox|buy-box/i.test(`${c.dcaName || ''} ${(c.ancestry || []).join(' ')}`) || c.automationId === 'atc');
  const pool = marked.length ? marked : safe;
  if (pool.length === 1) return { pick: pool[0].i };
  if (!pool.length) return { error: 'no buy-box Add to cart button found (out of stock, a pick-an-option page, or the page changed)' };
  return { error: `${pool.length} possible Add to cart buttons and none is clearly the buy box; not guessing` };
}

const money = s => { const n = Number(String(s).replace(/[$,]/g, '')); return Number.isFinite(n) ? n : null; };
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

// "Arrives by Tue, Dec 16" / "Delivery by Dec 16" / "Arrives Dec 16 - Dec 18" (the LAST date is the promise).
// Returns YYYY-MM-DD in the year that keeps it within ~10 months of `today`, or null.
export function parseArrival(text, today = new Date()) {
  const re = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/gi;
  // The first arrival/delivery phrase that carries a date ("Sold and shipped by" never counts).
  const zones = [...String(text).matchAll(/(arriv|deliver|get it|ships\b)[^\n]{0,80}/gi)].map(z => z[0]);
  const zone = zones.find(z => new RegExp(re.source, 'i').test(z));
  if (!zone) return null;
  let last = null, m;
  while ((m = re.exec(zone))) last = m;
  if (!last) return null;
  const mon = MONTHS[last[1].slice(0, 3).toLowerCase()], day = Number(last[2]);
  let y = today.getFullYear();
  if (mon < today.getMonth() - 2) y += 1; // a January date seen in December is next year
  return `${y}-${String(mon + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Read one cart line's text (the browser hands us innerText of the line's box plus its product link).
export function parseCartLine(text, { href = '', today } = {}) {
  const t = String(text || '');
  const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
  const seller = (t.match(/sold\s+(?:and\s+shipped\s+)?by\s+([^\n]+?)(?:\s*$|\n|\s{2,})/im) || [])[1]?.trim() || null;
  let shipping = null;
  if (/free\s+(shipping|delivery)/i.test(t)) shipping = 0;
  const feeBefore = t.match(/\$([\d,]+\.\d{2})\s+(?:shipping|delivery)/i);  // "$5.99 shipping"
  const feeAfter = t.match(/(?:shipping|delivery)\s+(?:fee\s+)?\$([\d,]+\.\d{2})/i); // "Shipping fee $5.99"
  if (feeBefore || feeAfter) shipping = money((feeBefore || feeAfter)[1]);
  const prices = [...t.matchAll(/\$([\d,]+\.\d{2})/g)].map(x => money(x[1]));
  const qty = Number((t.match(/\bqty\.?\s*:?\s*(\d+)/i) || t.match(/\bquantity\s*:?\s*(\d+)/i) || [])[1]) || 1;
  const name = lines.find(l => l.length > 12 && !/^\$|sold|shipp|arriv|deliver|qty|quantity|save|remove|pickup|^was\b/i.test(l)) || lines[0] || '';
  return {
    itemId: itemIdOf(href),
    name,
    seller,
    walmartSells: seller ? /^walmart(\.com)?$/i.test(seller) : null,
    shipping,
    price: prices.length ? prices[0] : null,
    qty,
    arrives: parseArrival(t, today || new Date()),
    text: t,
  };
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
const has = (hay, needle) => norm(hay).includes(norm(needle));

// Compare the cart with what we meant to add.
// expected: [{ itemId, name?, size?, color?, qty? (default 1), arriveBy? 'YYYY-MM-DD', maxShipping? (default 0) }]
// Returns { ok, problems: [plain-words strings], lines: [{ ...line, problems }] }.
export function checkCart(cartLines, expected, { allowExtras = false } = {}) {
  const problems = [];
  const want = new Map(expected.map(e => [itemIdOf(e.itemId), e]));
  const seen = new Set();
  const lines = cartLines.map(line => {
    const p = [];
    const e = line.itemId ? want.get(line.itemId) : null;
    if (!e) {
      if (!allowExtras) p.push(`not on the list: "${line.name}"${line.price != null ? ` ($${line.price.toFixed(2)})` : ''}. Remove it`);
    } else {
      seen.add(line.itemId);
      if (e.name && !norm(e.name).split(' ').filter(w => w.length > 3).every(w => has(line.name, w))) p.push(`name doesn't match "${e.name}"`);
      if (e.size && !has(line.text, e.size)) p.push(`size "${e.size}" not shown on the line`);
      if (e.color && !has(line.text, e.color)) p.push(`color "${e.color}" not shown on the line`);
      if ((e.qty || 1) !== line.qty) p.push(`quantity is ${line.qty}, wanted ${e.qty || 1}`);
      if (e.arriveBy && line.arrives && line.arrives > e.arriveBy) p.push(`arrives ${line.arrives}, after ${e.arriveBy}`);
      if (e.arriveBy && !line.arrives) p.push('no arrival date shown');
    }
    if (line.walmartSells === false) p.push(`third-party seller: ${line.seller}`);
    if (line.seller == null) p.push('seller not shown');
    const maxShip = e?.maxShipping ?? 0;
    if (line.shipping != null && line.shipping > maxShip) p.push(`charges $${line.shipping.toFixed(2)} shipping`);
    if (line.shipping == null && line.walmartSells === false) p.push('shipping fee not shown for a third-party seller');
    if (p.length) problems.push(`${line.name || line.itemId || 'a line'}: ${p.join('; ')}`);
    return { ...line, problems: p };
  });
  for (const [id, e] of want) if (!seen.has(id)) problems.push(`missing from the cart: ${e.name || id}`);
  return { ok: problems.length === 0, problems, lines };
}
