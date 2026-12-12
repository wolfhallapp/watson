// The full Crew Board on her page (12/3/2026, Horace's yes): every card in crew\board-outbox.jsonl, replayed by the
// server (GET /crew/board, read-only). Opens from More → Crew Board or by tapping the "Crew cards" tile on her wall.
// Grouped Waiting on you / Open / Done, each by owner, newest first; tap a card for its ask, result and sources.
// The Notion Crew Board that Ghost copies to is the backup now. Nothing here writes anything.
const $ = (id) => document.getElementById(id);
const app = () => window.agentApp;
const tokenNow = () => app()?.token() || '';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = (t) => { const r = app()?.render; return r?.markdown ? r.markdown(String(t || '')) : `<p>${esc(t)}</p>`; };
const TZ = 'America/Chicago';
const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => x.toLocaleDateString('en-US', { timeZone: TZ });
  const t = d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  return day(d) === day(new Date()) ? t : `${d.toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' })}, ${t}`;
};
const SECTIONS = [
  ['waiting', 'Waiting on you', 'Open the owner\'s own session and answer there; approvals never happen on the board.'],
  ['open', 'Open', 'Being worked, held or watched by its owner.'],
  ['done', 'Done', 'Finished, with the owner\'s result.'],
];

const dlg = $('crew-board');
const body = $('cb-body');
let board = null; // the last answer from /crew/board
let filter = 'all';
const openIds = new Set(); // cards he has tapped open stay open across refreshes
let loading = false;

async function load({ force = false } = {}) {
  if (loading || !tokenNow()) return;
  loading = true;
  try {
    const since = !force && board?.stamp ? `?since=${encodeURIComponent(board.stamp)}` : '';
    const r = await fetch(`crew/board${since}`, { headers: { Authorization: 'Bearer ' + tokenNow() }, cache: 'no-store' });
    if (!r.ok) { if (dlg.open && !board) body.innerHTML = `<p class="empty cb-empty">The board couldn't be read right now (${r.status}).</p>`; return; }
    const b = await r.json();
    if (b.same) return;
    board = b;
    badge();
    if (dlg.open) render();
  } catch { if (dlg.open && !board) body.innerHTML = '<p class="empty cb-empty">The board couldn\'t be read right now.</p>'; }
  finally { loading = false; }
}

function badge() {
  const n = board?.needsHorace || 0;
  for (const id of ['cb-menu-n', 'cb-n-waiting']) { const el = $(id); if (el) { el.textContent = n; el.hidden = !n; } }
  $('door-menu')?.classList.toggle('has-waiting', n > 0); // a small amber dot on More when a card waits on him
  document.querySelector('.doors [data-door="menu-crew"]')?.classList.toggle('has-waiting', n > 0); // and on the Crew door (12/12)
}

function cardHtml(c) {
  const open = openIds.has(c.id);
  const src = c.sources.map((s) => {
    const web = /^https?:\/\//i.test(s.url);
    return `<li><b>${esc(s.label || 'Source')}</b> ${web ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url)}</a>` : `<code>${esc(s.url)}</code>`}</li>`;
  }).join('');
  const hidden = c.hidden.length ? '<p class="cb-hidden">Part of this card is left out here: the crew rules keep private matters, codes and account numbers off the board. Open the owner\'s session to see it.</p>' : '';
  const row = (label, v, asMd) => (v ? `<div class="cb-field"><div class="cb-lbl">${label}</div>${asMd ? `<div class="md">${md(v)}</div>` : `<div class="cb-val">${esc(v)}</div>`}</div>` : '');
  return `<li class="cb-card s-${esc(c.status)}${c.waiting ? ' waiting' : ''}${open ? ' open' : ''}" data-id="${esc(c.id)}">
    <button class="cb-head" type="button" aria-expanded="${open}">
      <span class="wall-dot ${c.waiting ? 'waiting' : esc(c.status)}"></span>
      <span class="cb-title">${esc(c.title)}</span>
      <span class="cb-status">${c.waiting ? 'needs you' : esc(c.status)}</span>
      <time datetime="${esc(c.updated)}">${esc(when(c.updated))}</time>
    </button>
    <div class="cb-detail"${open ? '' : ' hidden'}>
      ${hidden}
      ${row('Ask', c.ask, true)}
      ${row('Result', c.result, true)}
      ${row('Built on', c.builtOn)}
      ${row('Numbers', c.numbers)}
      ${row('Session', c.session)}
      ${src ? `<div class="cb-field"><div class="cb-lbl">Sources</div><ul class="cb-src">${src}</ul></div>` : ''}
      <div class="cb-foot">Card ${esc(c.id)}${c.from ? ` · from ${esc(c.from)}` : ''}${c.created ? ` · made ${esc(when(c.created))}` : ''} · updated ${esc(when(c.updated))}</div>
    </div>
  </li>`;
}

function render() {
  if (!board) { body.innerHTML = '<p class="empty cb-empty">Loading the board…</p>'; return; }
  const meta = [`${board.total} card${board.total === 1 ? '' : 's'}`, `${board.needsHorace} waiting on you`];
  if (board.bad) meta.push(`${board.bad} unreadable line${board.bad === 1 ? '' : 's'} skipped`);
  if (board.orphans) meta.push(`${board.orphans} update${board.orphans === 1 ? '' : 's'} for cards not in the outbox`);
  $('cb-meta').textContent = meta.join(' · ');
  document.querySelectorAll('#cb-filters button').forEach((b) => b.classList.toggle('active', b.dataset.f === filter));
  const shown = SECTIONS.filter(([k]) => filter === 'all' || filter === k);
  let html = '';
  for (const [k, label, note] of shown) {
    const groups = board.groups[k] || [];
    const n = groups.reduce((s, g) => s + g.cards.length, 0);
    if (!n && filter === 'all' && k !== 'waiting') continue;
    html += `<section class="cb-sec cb-${k}"><h3>${label} <span class="lane-n">${n}</span></h3><p class="cb-note">${note}</p>`;
    if (!n) html += `<p class="lane-empty">${k === 'waiting' ? 'Nothing is waiting on you.' : 'None.'}</p>`;
    for (const g of groups) html += `<div class="cb-owner"><h4>${esc(g.owner)} <span class="lane-n">${g.cards.length}</span></h4><ol class="cb-list">${g.cards.map(cardHtml).join('')}</ol></div>`;
    html += '</section>';
  }
  if (!board.total) html = `<p class="empty cb-empty">${board.missing ? 'No board outbox yet: no cards have been handed off from here.' : 'No cards yet.'}</p>`;
  const y = body.scrollTop;
  body.innerHTML = html;
  body.scrollTop = y;
}

body?.addEventListener('click', (e) => {
  const head = e.target.closest('.cb-head');
  if (!head) return;
  const li = head.closest('.cb-card');
  const id = li.dataset.id;
  const open = !openIds.has(id);
  if (open) openIds.add(id); else openIds.delete(id);
  li.classList.toggle('open', open);
  head.setAttribute('aria-expanded', String(open));
  li.querySelector('.cb-detail').hidden = !open;
});

function show(f) {
  if (f) filter = f;
  if ($('door-menu')) $('door-menu').open = false;
  if (!dlg.open) dlg.showModal();
  render();
  load({ force: true });
}

if (dlg) {
  $('menu-crew')?.addEventListener('click', () => show());
  $('cb-close')?.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // a tap outside the board closes it
  $('cb-filters')?.addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (b) { filter = b.dataset.f; render(); } });
  // The wall's "Crew cards" tile opens the whole board.
  const tile = $('wall-crew')?.closest('.wall-tile');
  if (tile) {
    tile.classList.add('cb-tile');
    tile.tabIndex = 0;
    tile.setAttribute('role', 'button');
    tile.title = 'Open the full Crew Board';
    tile.addEventListener('click', () => show());
    tile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
  }
  // Refresh when the outbox changes: a cheap "same?" check every 15 s while it's open, every minute for the badge.
  setTimeout(() => load(), 2000);
  let tick = 0;
  setInterval(() => { tick++; if (dlg.open || tick % 4 === 0) load(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.addEventListener('agent:event', (e) => { if (e.detail?.type === 'welcome') load(); });
}
