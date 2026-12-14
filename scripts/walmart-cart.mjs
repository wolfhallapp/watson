// Safe Walmart cart helper (Horace 12/13). Drives a Chrome that's already open with remote debugging
// (default port 9333, the Architect's shared browser; WALMART_CDP=http://127.0.0.1:PORT to change), signed in by Horace.
//   node scripts/walmart-cart.mjs add <itemId|url> [qty]   add ONE item with the product's own buy-box button
//   node scripts/walmart-cart.mjs cart                     read the cart lines as JSON
//   node scripts/walmart-cart.mjs check <expected.json>    read the cart and check it against the list
// It never checks out, never pays, never presses a checkout or place-order button. Logic: server/walmart-cart.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { productUrl, itemIdOf, pickBuyBoxButton, parseCartLine, checkCart, isForbiddenButton, CART_URL } from '../server/walmart-cart.js';

async function loadChromium() {
  try { return (await import('playwright-core')).chromium; } catch {}
  const req = createRequire(path.join(os.homedir(), '.architect/browser/package.json'));
  return req('playwright-core').chromium;
}

const [cmd, arg, arg2] = process.argv.slice(2);
if (!['add', 'cart', 'check'].includes(cmd)) {
  console.log('usage: walmart-cart.mjs add <itemId|url> [qty] | cart | check <expected.json>');
  process.exit(2);
}

const chromium = await loadChromium();
const browser = await chromium.connectOverCDP(process.env.WALMART_CDP || 'http://127.0.0.1:9333');
const ctx = browser.contexts()[0];
const page = ctx.pages()[0] || await ctx.newPage();
page.setDefaultTimeout(20000);
const settle = () => page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

async function readCart() {
  await page.goto(CART_URL, { waitUntil: 'domcontentloaded' });
  await settle();
  const raw = await page.evaluate(() => {
    const out = [], boxes = new Set();
    for (const a of document.querySelectorAll('main a[href*="/ip/"], [role="main"] a[href*="/ip/"]')) {
      if (a.closest('[class*="carousel" i], [data-testid*="carousel" i], [aria-label*="recommend" i], [class*="recommend" i]')) continue;
      // Climb to the smallest box that holds the line's price and seller/quantity text.
      let el = a;
      for (let i = 0; i < 10 && el.parentElement; i++) {
        el = el.parentElement;
        const t = el.innerText || '';
        if (/\$\d/.test(t) && /(sold|shipped|qty|quantity)/i.test(t)) break;
      }
      if (boxes.has(el)) continue;
      boxes.add(el);
      out.push({ href: a.href, text: el.innerText });
    }
    return out;
  });
  return raw.map(r => parseCartLine(r.text, { href: r.href }));
}

try {
  if (cmd === 'add') {
    const id = itemIdOf(arg);
    const qty = Math.max(1, Math.min(10, Number(arg2) || 1));
    await page.goto(productUrl(id), { waitUntil: 'domcontentloaded' });
    await settle();
    // The page must really be this item (Walmart sometimes redirects to a variant or a search).
    const landed = itemIdOf(page.url()) || itemIdOf(await page.getAttribute('link[rel="canonical"]', 'href').catch(() => ''));
    if (landed !== id) throw new Error(`the page is item ${landed || 'unknown'}, not ${id}; stopping`);
    const handles = await page.$$('button');
    const candidates = [];
    const btns = [];
    for (const h of handles) {
      const info = await h.evaluate(b => {
        const anc = [];
        for (let el = b.parentElement; el && el !== document.body; el = el.parentElement) {
          anc.push([el.id, el.className && String(el.className), el.getAttribute('data-testid'), el.getAttribute('data-automation-id'), el.getAttribute('aria-label'), el.getAttribute('data-dca-name')].filter(Boolean).join(' '));
        }
        const tile = b.closest('[data-item-id]');
        const link = tile && tile.querySelector('a[href*="/ip/"]');
        return {
          label: (b.innerText || b.getAttribute('aria-label') || '').trim(),
          automationId: b.getAttribute('data-automation-id'),
          dcaName: b.getAttribute('data-dca-name'),
          ancestry: anc,
          itemId: tile ? (tile.getAttribute('data-item-id') || (link && link.href)) : null,
          visible: !!(b.offsetWidth || b.offsetHeight),
        };
      });
      if (!info.visible) continue;
      candidates.push(info);
      btns.push(h);
    }
    const r = pickBuyBoxButton(candidates, id);
    if (r.error) throw new Error(r.error);
    if (isForbiddenButton(candidates[r.pick].label)) throw new Error('refusing a checkout button');
    await btns[r.pick].click();
    await settle();
    // Raise the quantity with the buy box's own + button, one press at a time.
    for (let n = 1; n < qty; n++) {
      const plus = page.locator('[data-dca-name="ItemBuyBoxAddToCartButton"] button[aria-label*="increase" i], button[aria-label*="increase quantity" i]').first();
      if (!(await plus.count())) throw new Error(`added 1, but couldn't find the + button for quantity ${qty}; fix it in the cart`);
      await plus.click();
      await settle();
    }
    console.log(JSON.stringify({ added: id, qty, note: 'now run: cart or check, and confirm every line' }));
  } else if (cmd === 'cart') {
    console.log(JSON.stringify((await readCart()).map(({ text, ...l }) => l), null, 1));
  } else {
    const expected = JSON.parse(fs.readFileSync(arg, 'utf8'));
    const res = checkCart(await readCart(), expected);
    console.log(JSON.stringify({ ok: res.ok, problems: res.problems, lines: res.lines.map(({ text, ...l }) => l) }, null, 1));
    process.exitCode = res.ok ? 0 : 1;
  }
} catch (e) {
  console.error('STOPPED:', e.message);
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
}
