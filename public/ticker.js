// The news ticker along the bottom of her page (12/12, Horace): gold on black, read-only. Items come from
// GET /desk/ticker every 60 s (the server caches it; worker reads are cached 5 min there). Scrolls like a news crawl
// and pauses on hover; with reduced motion it shows one line at a time instead.
const $ = (id) => document.getElementById(id);
const tokenNow = () => window.agentApp?.token() || '';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = { spend: '$', bill: '◆', casino: '♣', crew: '⚙', reminder: '⏰', weather: '☀', night: '☾', upload: '⇪' };
const still = window.matchMedia?.('(prefers-reduced-motion: reduce)');
let items = [], idx = 0, sig = '';

function draw() {
  const bar = $('ticker'), track = $('ticker-track');
  if (!bar || !track) return;
  bar.hidden = !items.length;
  if (!items.length) return;
  const one = (i) => `<span class="tk-item tk-${esc(i.kind)}"><b aria-hidden="true">${esc(ICON[i.kind] || '•')}</b>${esc(i.text)}</span>`;
  if (still?.matches) {
    bar.classList.add('still');
    track.innerHTML = one(items[idx % items.length]);
    track.style.removeProperty('--tk-dur');
    return;
  }
  bar.classList.remove('still');
  const run = items.map(one).join('<span class="tk-sep" aria-hidden="true">✦</span>');
  // Two copies side by side; the crawl moves one copy's width, then loops seamlessly.
  track.innerHTML = `<span class="tk-run">${run}<span class="tk-sep" aria-hidden="true">✦</span></span><span class="tk-run" aria-hidden="true">${run}<span class="tk-sep">✦</span></span>`;
  const chars = items.reduce((n, i) => n + i.text.length + 4, 0);
  track.style.setProperty('--tk-dur', `${Math.max(25, Math.round(chars / 7))}s`); // about 7 characters a second
}

async function load() {
  if (!tokenNow()) return;
  try {
    const r = await fetch('desk/ticker', { headers: { Authorization: 'Bearer ' + tokenNow() }, cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json();
    const next = Array.isArray(d.items) ? d.items.filter((i) => i && i.text) : [];
    const s = JSON.stringify(next);
    if (s === sig) return; // same news: don't restart the crawl
    sig = s; items = next; draw();
  } catch { /* the next minute tries again */ }
}

if ($('ticker')) {
  setTimeout(load, 2500);
  setInterval(load, 60000);
  setInterval(() => { if (still?.matches && items.length > 1) { idx++; draw(); } }, 6000);
  still?.addEventListener?.('change', draw);
}
