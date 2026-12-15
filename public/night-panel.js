// The Night Shift panel (12/12, Horace): the first tab of her left column. Read-only: GET /desk/night on load and
// every 2 minutes. Each open queue item is a short card (click to see the full text); Tonight / Later badges.
const $ = (id) => document.getElementById(id);
const tokenNow = () => window.agentApp?.token() || '';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FAIL = "Can't read the Night Shift queue right now";
const md = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
let sig = '';
const open = new Set(); // cards he expanded stay expanded across refreshes

function render(d) {
  const box = $('ns');
  if (!box) return;
  const head = [
    d.window ? `<div class="ns-window">☾ ${esc(d.window)}</div>` : '',
    d.stuck ? `<div class="ns-stuck" role="alert">⚠ ${esc(d.stuck)}</div>` : '',
    d.report ? `<div class="ns-report"><b>Last report ${esc(md(d.report.date))}</b>${d.report.summary ? ' · ' + esc(d.report.summary) : ''}</div>` : '',
  ].join('');
  let body;
  if (d.error || !Array.isArray(d.items)) body = `<p class="ns-empty">${esc(d.error || FAIL)}</p>`;
  else if (!d.items.length) body = '<p class="ns-empty">Nothing queued. Tonight she picks one improvement herself.</p>';
  else {
    body = '<ol class="ns-list">' + d.items.map((i) => {
      const badge = i.tonight ? '<span class="ns-badge tonight">Tonight</span>'
        : `<span class="ns-badge later">Later${i.gate ? ' · from ' + esc(md(i.gate)) : ''}</span>`;
      const rep = i.repeats ? '<span class="ns-rep" title="Stays on the list: it repeats every night">↻</span>' : '';
      return `<li class="ns-card${i.tonight ? ' is-tonight' : ''}"><details data-n="${i.n}"${open.has(i.n) ? ' open' : ''}>`
        + `<summary title="${esc(i.full)}">${badge}<span class="ns-short">${esc(i.short)}</span>${rep}</summary>`
        + `<div class="ns-full">${esc(i.full)}</div></details></li>`;
    }).join('') + '</ol>';
  }
  box.innerHTML = head + body;
  box.querySelectorAll('details').forEach((el) => el.addEventListener('toggle', () => {
    const n = Number(el.dataset.n); if (el.open) open.add(n); else open.delete(n);
  }));
}

async function load() {
  try {
    const r = await fetch('desk/night', { headers: { Authorization: 'Bearer ' + tokenNow() }, cache: 'no-store' });
    const d = r.ok ? await r.json() : { error: FAIL };
    const s = JSON.stringify({ ...d, at: 0 });
    if (s === sig) return; // nothing changed: keep any open card as it is
    sig = s; render(d);
  } catch { if (!sig) render({ error: FAIL }); }
}

if ($('ns')) {
  // The old task board is the second tab now; the small "Tasks" link opens it.
  $('ns-tasks')?.addEventListener('click', () => document.querySelector('.side .tabs button[data-tab="tasks"]')?.click());
  setTimeout(load, 1500); // after app.js has its token
  setInterval(load, 2 * 60 * 1000);
}
