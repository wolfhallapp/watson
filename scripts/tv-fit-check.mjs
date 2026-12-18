#!/usr/bin/env node
// Kitchen TV fit check (Night Shift 12/18). Renders every information card in real Chrome at TV sizes with the
// LARGEST data each server card can produce (server/tv.js caps: 12 chores, 6 dinner nights, 4 stores x 6 items,
// 4 projects, 6 pet rows, 3 birthdays, 5 Cup rows, the longest Spanish word and riddle) and reports any card whose
// content is cut off (the .card box hides overflow, so a spill is silent on the TV).
// Each card goes through fitCard (tv-deck.js) first, exactly as the TV does; --no-fit measures the raw cards.
// Usage: node scripts/tv-fit-check.mjs [--size 1920x1080] [--shots <dir>] [--no-fit]   Exit 1 when a card spills.
// Read-only: a local static server over public/, no Oracle server, no token, nothing live.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPANISH_WORDS, RIDDLES } from '../server/tv-words.js';
import { CUP_PRIZE } from '../server/tv.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const PW = process.env.PW_CORE || '/home/horacehall/.architect/browser/node_modules/playwright-core/index.mjs';
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const sizes = (opt('--size') ? [opt('--size')] : ['1920x1080', '1366x768', '1280x720']).map((s) => s.split('x').map(Number));
const shots = opt('--shots');

const longest = (list, f) => list.reduce((a, b) => (f(b).length > f(a).length ? b : a));
const x = (n, ch = 'W') => ch.repeat(n); // wide letters: the worst case for a capped text field
const word = (n) => ('Wash the dog bowls and wipe down the kitchen table and the chairs and sweep under the fridge ' + x(80, 'm')).slice(0, n);

/** The biggest state each new card can get from server/tv.js. */
export function worstState() {
  const sp = longest(SPANISH_WORDS, (w) => w.word + w.say + w.means + w.example + w.exampleEn);
  const rd = longest(RIDDLES, (r) => r.q + r.a);
  const who = ['Horace', 'Taylor', 'Jake', 'Anyone'];
  return {
    chores: { people: who.map((w, i) => ({ who: w, chores: [0, 1, 2].map((j) => ({ name: word(80), done: (i + j) % 2 === 0, ...(j === 2 ? { covering: 'Taylor' } : {}) })) })), done: 6, total: 12, weekLeft: 9 },
    dinner: { tonight: { cook: 'Taylor', what: word(40), time: '6:30 PM', dishNote: word(40) }, week: ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'].map((d, i) => (i % 3 === 2 ? { day: d, cook: '', note: word(40) } : { day: d, cook: who[i % 3] })) },
    need: { total: 40, more: 16, stores: ['Walmart', 'HEB', 'Any store', 'Home Depot'].map((s) => ({ store: s, items: Array.from({ length: 6 }, (_, i) => ({ item: word(40), who: who[i % 3] })), more: 4 })) },
    projects: { rows: Array.from({ length: 4 }, (_, i) => ({ name: word(40), status: 'In Progress', done: i + 3, total: 14, next: word(60), nextWho: 'Horace, Taylor, Jake' })) },
    petCare: { late: 2, more: 3, rows: Array.from({ length: 6 }, (_, i) => ({ icon: '🐕', pet: 'Snowball' + x(12, 'W').slice(0, 12), what: word(40), product: 'Simparica Trio', days: [-12, -1, 0, 2, 25, 90][i], due: '2027-03-15', lastBy: 'Taylor' })) },
    birthdays: { items: [{ icon: '🎂', who: 'Tatiyana', turns: 14, days: 99 }, { icon: '🐾', who: 'Snowball', turns: 7, days: 120 }, { icon: '🎂', who: 'Katana', turns: 13, days: 250 }], today: [] },
    birthdaysToday: { items: [{ icon: '🎂', who: 'Tatiyana', turns: 14, days: 0 }, { icon: '🎂', who: 'Katana', turns: 13, days: 0 }, { icon: '🐾', who: 'Snowball', turns: 7, days: 1 }], today: ['Tatiyana', 'Katana'] },
    cup: { rows: ['Tatiyana', 'Katana', 'Jake', 'Horace', 'Taylor'].map((w, i) => ({ who: w, cup: 120 - i * 7, place: i + 1 })), daysLeft: 75, over: false, final: false, champ: [], prize: CUP_PRIZE },
    spanish: sp,
    riddle: rd,
  };
}

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="tv.css"></head><body>
<div class="tv"><header><div><div class="clock">12:05<small>AM</small></div><div class="date">Friday, December 18</div></div>
<div class="wx"><div class="now">41° Clear</div><div class="wk">Low 33 tonight</div></div></header><main id="cards"></main><footer><span>Wolf Hall</span><span class="dots"></span></footer></div>
<script type="module">
import { infoCards, fitCard } from './tv-deck.js';
window.fitCard = fitCard;
window.render = (s, pass) => { const c = infoCards(s, { pass }); document.getElementById('cards').innerHTML = c.map((k) => '<section class="card" data-key="' + k.key + '">' + k.html + '</section>').join(''); return c.map((k) => k.key); };
window.ready = true;
</script></body></html>`;

const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/favicon.ico' || u.startsWith('/tv/')) { res.writeHead(204); return res.end(); } // no live pictures here
  if (u === '/fit.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(page); }
  const f = path.join(pub, path.normalize(u));
  if (!f.startsWith(pub) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const { chromium } = await import(PW);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const s = worstState();
  const states = [['worst', { ...s, birthdaysToday: undefined }, 0], ['riddle answer + birthday today', { riddle: s.riddle, birthdays: s.birthdaysToday }, 1]];
  // The older cards with everyday data: they should keep their full size (a regression check for the .fit wrapper).
  states.push(['older cards', { today: ['Trash goes out tonight', 'Leia to the vet at 10', 'Church at 6 PM'], verses: [{ text: 'This is the day that the Lord has made; let us rejoice and be glad in it.', ref: 'Psalm 118:24' }],
    forecast: { periods: [1, 2, 3, 4].map((i) => ({ name: 'Day ' + i, day: i % 2 === 1, temp: 50 + i, text: 'Sunny', rain: 20 })), alerts: [] },
    sky: { sunrise: '7:22 AM', sunset: '5:36 PM', daylight: '10h 14m', moon: { icon: '🌔', name: 'Waxing gibbous', toFull: '5 days' } },
    school: { today: 'No school today', back: ' · back Jan 6', upcoming: ['Jan 6: classes start', 'Jan 19: MLK Day'] },
    space: { title: 'A galaxy far away', text: 'A spiral galaxy seen by the Webb telescope, its arms full of new stars.' }, facts: ['Honey never spoils.'],
    church: [{ when: 'Sunday', time: '10 AM', what: 'Worship' }, { when: 'Wednesday', time: '7 PM', what: 'Bible class' }] }, 0]);
  const bad = [], errors = [];
  try {
    for (const [w, h] of sizes) {
      const p = await browser.newPage({ viewport: { width: w, height: h } });
      p.on('pageerror', (e) => errors.push(String(e)));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await p.goto(origin + '/fit.html');
      await p.waitForFunction(() => window.ready);
      if (args.includes('--no-fit')) await p.evaluate(() => { window.noFit = true; });
      for (const [label, st, pass] of states) {
        const keys = await p.evaluate(([st, pass]) => window.render(st, pass), [st, pass]);
        for (let i = 0; i < keys.length; i++) {
          const m = await p.evaluate((i) => {
            const cs = [...document.querySelectorAll('.card')]; cs.forEach((c, j) => c.classList.toggle('on', j === i));
            const c = cs[i]; c.style.transition = 'none';
            const before = c.scrollHeight;
            const zoom = window.noFit ? 1 : window.fitCard(c);
            return { before, zoom, hid: c.querySelectorAll('[data-fit-hidden]').length, sh: c.scrollHeight, ch: c.clientHeight, sw: c.scrollWidth, cw: c.clientWidth };
          }, i);
          const over = Math.max(0, m.sh - m.ch), wide = Math.max(0, m.sw - m.cw);
          const fix = m.before > m.ch + 1 ? ` [was ${m.before}px; text at ${Math.round(m.zoom * 100)}%${m.hid ? `, ${m.hid} line(s) moved to "+N more"` : ''}]` : '';
          const line = `${w}x${h} ${label} ${keys[i]}: ${over > 1 || wide > 1 ? 'SPILLS' : 'fits'} (content ${m.sh}px / box ${m.ch}px${wide ? `, ${wide}px too wide` : ''})${fix}`;
          console.log(line);
          if (over > 1 || wide > 1) bad.push(line);
          if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, `${w}x${h}-${pass}-${keys[i]}.png`) }); }
        }
      }
      await p.close();
    }
  } finally { await browser.close(); server.close(); }
  for (const e of errors) console.log('PAGE ERROR: ' + e);
  console.log(bad.length || errors.length ? `\n${bad.length} card(s) spill, ${errors.length} page error(s)` : '\nEvery card fits.');
  process.exitCode = bad.length || errors.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
