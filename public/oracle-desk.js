// Her desk, the task board and the log: the Oracle page rework (Horace's answers, 12/3).
//  - Desk: what she puts in front of him (show_on_screen). Lettered options become buttons that send his picks
//    ("1A 2C"); mockups (format "html") show in a sandboxed frame; "Handled" takes an item off the desk into the log.
//  - Tasks: hers, his and done, dragged between lanes; desk items can be dragged onto a lane to become tasks.
//  - Log: everything they have ever said plus handled items and cleared tasks, searchable (GET /desk/log).
//  - Her look: a few colours and a font she sets herself (set_my_look); Settings → Reset her look.
// app.js owns the connection and the chat; this listens to the same events (agent:event).
const $ = (id) => document.getElementById(id);
const app = () => window.agentApp;
const R = () => app().render;
const send = (m) => app()?.send(m);
const tokenNow = () => app()?.token() || '';

// ── Views on a narrow window (phone, or a half-width window): Chat | Desk | Tasks & log ──
function showView(v) {
  document.body.dataset.view = v;
  document.querySelectorAll('.views button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
}
document.querySelectorAll('.views button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
showView('chat');

// ── Composer: Enter sends, Shift+Enter is a new line; the box grows with what you type ──
const input = $('type-input');
function fit() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight + 2, 180) + 'px';
  input.classList.toggle('tall', input.scrollHeight > 180);
}
input.addEventListener('input', fit);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('type-form').requestSubmit(); }
});
$('type-form').addEventListener('submit', () => setTimeout(fit, 0));

// ── More menu: Settings and Activity live there now ──
const closeMenu = () => { const m = $('door-menu'); if (m) m.open = false; };
$('btn-settings').addEventListener('click', closeMenu);
$('menu-activity').addEventListener('click', () => { showView('side'); });
// The launch doors in the header (12/12) open the same things as the More grid's buttons.
document.querySelectorAll('.doors [data-door]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); $(b.dataset.door)?.click(); }));
$('activity-close').addEventListener('click', () => showTab('tasks'));
$('look-reset').addEventListener('click', () => { if (confirm('Put her page colours and font back to the default?')) send({ type: 'look_reset' }); });
$('open-log').addEventListener('click', () => { showView('side'); showTab('log'); $('log-q').focus(); });

function showTab(name) {
  document.querySelectorAll('.side .tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.side .tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
  window.dispatchEvent(new CustomEvent('agent:tab', { detail: name }));
  if (name === 'log') loadLog();
}
// app.js wires .tabs buttons to its own showTab (which toggles the same panels); ours adds the log's loading.
document.querySelectorAll('.side .tabs button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab === 'log') loadLog(); }));

// ── Her look ──
const FONTS = { serif: 'var(--serif)', sans: 'var(--sans)', mono: 'var(--mono)' };
function applyLook(look) {
  const s = document.documentElement.style;
  for (const k of ['--accent', '--accent2', '--her-font']) s.removeProperty(k);
  if (!look) return;
  if (look.accent) s.setProperty('--accent', look.accent);
  if (look.accent2) s.setProperty('--accent2', look.accent2);
  if (look.font && FONTS[look.font]) s.setProperty('--her-font', FONTS[look.font]);
}

// ── Her desk ──
const deskBox = $('desk');
const items = new Map(); // id -> { item, el, picks: Map(q -> letter) }
const OPT = /^\s*(?:[-*+]\s+)?(?:\*\*)?([A-H])[.)](?:\*\*)?\s+/;
const QNUM = /^\s*(?:#{1,6}\s+)?(?:\*\*)?(\d{1,2})[.)]\s+/;

/** The lettered options in her markdown, in order, each with the question number it belongs to (0 = none). */
export function parseOptions(src) {
  const out = [];
  let q = 0;
  let inCode = false;
  for (const line of String(src || '').split('\n')) {
    if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const o = line.match(OPT);
    if (o) { out.push({ q, letter: o[1] }); continue; }
    const n = line.match(QNUM);
    if (n) q = Number(n[1]);
  }
  return out;
}

function renderCount() {
  const n = items.size;
  for (const id of ['desk-count', 'desk-count-m']) { const el = $(id); el.textContent = n; el.hidden = !n; }
  deskBox.classList.toggle('has-items', n > 0);
}

function bodyHtml(item) {
  const r = R();
  if (item.format === 'diff') return r.diff(item.content);
  if (item.format === 'code') return `<pre class="block"><code>${r.esc(item.content)}</code></pre>`;
  if (item.format === 'text') return `<p>${r.esc(item.content).replace(/\n/g, '<br>')}</p>`;
  if (item.format === 'html') return '';
  return r.markdown(item.content);
}

function addItem(item, { fresh = true } = {}) {
  if (!item?.id || items.has(item.id)) return;
  const r = R();
  const el = document.createElement('article');
  el.className = 'desk-item' + (fresh ? ' fresh' : '');
  el.dataset.id = item.id;
  // 12/6 (Horace): only the grip drags, so the text can be selected with the mouse and copied.
  el.innerHTML = `
    <header class="di-head">
      <span class="di-grip" draggable="true" title="Drag onto a task lane to make it a task" aria-hidden="true">⋮⋮</span>
      <h3>${r.esc(item.title || 'From her')}</h3>
      <time>${r.time(item.at)}</time>
      <div class="di-actions">
        <button type="button" class="ghost small-btn" data-act="copy" title="Copy the whole item to the clipboard">Copy</button>
        <button type="button" class="ghost small-btn" data-act="reply">Reply</button>
        <button type="button" class="ghost small-btn" data-act="task" title="Put this on your task list">To my tasks</button>
        <button type="button" class="primary small-btn" data-act="done" title="Handled: off the desk, into the log">Handled ✓</button>
      </div>
    </header>
    <div class="md di-body">${bodyHtml(item)}</div>
    <div class="di-picks" hidden><span>Your picks: <b class="di-picked"></b></span><button type="button" class="primary small-btn" data-act="send-picks">Send picks</button></div>
    <form class="di-reply" hidden autocomplete="off"><input type="text" placeholder="Answer her about this…" aria-label="Reply about this item"><button class="ghost small-btn" type="submit">Send</button></form>`;
  const body = el.querySelector('.di-body');
  if (item.format === 'html') {
    const frame = document.createElement('iframe');
    frame.className = 'di-mock';
    frame.title = item.title || 'Mockup';
    frame.setAttribute('sandbox', ''); // no scripts, no same-origin: her mockup is a picture she can style
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.src = `desk/mock/${encodeURIComponent(item.id)}?t=${encodeURIComponent(tokenNow())}`;
    body.append(frame);
  }
  if (/^\/blink\/snap\/[a-z0-9-]+\.jpg$/.test(item.image || '')) {
    const img = document.createElement('img');
    img.alt = item.title; img.className = 'screen-img';
    img.addEventListener('error', () => img.replaceWith(document.createTextNode('This picture has been deleted.')));
    img.src = `${item.image}?t=${encodeURIComponent(tokenNow())}`;
    body.append(img);
  }
  const rec = { item, el, picks: new Map() };
  // Lettered options → buttons (only in markdown; the k-th option element is the k-th option line).
  if (!item.format || item.format === 'markdown') {
    const opts = parseOptions(item.content);
    const els = [...body.querySelectorAll('li, p')].filter((x) => OPT.test(x.textContent));
    els.forEach((x, k) => {
      const o = opts[k];
      if (!o) return;
      x.classList.add('opt');
      x.tabIndex = 0;
      x.setAttribute('role', 'button');
      x.dataset.q = o.q; x.dataset.letter = o.letter;
      const pick = () => {
        const key = String(o.q);
        if (rec.picks.get(key) === o.letter) rec.picks.delete(key); else rec.picks.set(key, o.letter);
        body.querySelectorAll(`.opt[data-q="${o.q}"]`).forEach((y) => y.classList.toggle('picked', rec.picks.get(key) === y.dataset.letter));
        renderPicks(rec);
      };
      x.addEventListener('click', pick);
      x.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
  }
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'copy') copyText(item.content || '', e.target.closest('[data-act]'));
    else if (act === 'done') { el.classList.add('leaving'); send({ type: 'desk_done', id: item.id, how: 'handled' }); }
    else if (act === 'reply') { const f = el.querySelector('.di-reply'); f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input').focus(); }
    else if (act === 'task') send({ type: 'task_add', text: item.title || 'From her desk', owner: 'horace' });
    else if (act === 'send-picks') {
      const picks = pickText(rec);
      if (picks && app().ask(`Re "${item.title}": ${picks}`)) { el.querySelector('.di-picks').classList.add('sent'); el.querySelector('[data-act="send-picks"]').textContent = 'Sent ✓'; }
    }
  });
  el.querySelector('.di-reply').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = e.target.querySelector('input');
    const t = i.value.trim();
    if (t && app().ask(`Re "${item.title}": ${t}`)) { i.value = ''; e.target.hidden = true; }
  });
  const grip = el.querySelector('.di-grip');
  grip.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/x-desk', JSON.stringify({ id: item.id, title: item.title }));
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setDragImage(el, 16, 16);
    el.classList.add('dragging');
  });
  grip.addEventListener('dragend', () => el.classList.remove('dragging'));
  items.set(item.id, rec);
  deskBox.prepend(el);
  renderCount();
  if (fresh) setTimeout(() => el.classList.remove('fresh'), 2400);
}
// Copy button: the item's own text, with a fallback where the clipboard API isn't allowed (not localhost/https).
async function copyText(text, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  if (btn) { btn.textContent = ok ? 'Copied ✓' : 'Copy failed'; setTimeout(() => { btn.textContent = 'Copy'; }, 1800); }
}
function pickText(rec) {
  return [...rec.picks.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([q, l]) => (q === '0' ? l : `${q}${l}`)).join(' ');
}
function renderPicks(rec) {
  const bar = rec.el.querySelector('.di-picks');
  const t = pickText(rec);
  bar.hidden = !t;
  bar.classList.remove('sent');
  rec.el.querySelector('.di-picked').textContent = t;
  rec.el.querySelector('[data-act="send-picks"]').textContent = 'Send picks';
}
function removeItem(id) {
  const rec = items.get(id);
  if (!rec) return;
  items.delete(id);
  rec.el.classList.add('leaving');
  setTimeout(() => rec.el.remove(), 620); // the torn-page animation (.desk-item.leaving) runs 0.6 s
  renderCount();
  if ($('tab-log').classList.contains('active')) refreshLogSoon();
}

// ── Task board ──
let tasks = [];
const laneOf = (t) => (t.status === 'done' ? 'done' : t.owner);
function renderTasks() {
  const r = R();
  for (const ol of document.querySelectorAll('.lane-list')) {
    const lane = ol.dataset.lane;
    const list = tasks.filter((t) => laneOf(t) === lane);
    ol.innerHTML = list.length ? '' : `<li class="lane-empty">${lane === 'done' ? 'Nothing finished yet' : lane === 'oracle' ? 'Nothing on her plate' : 'Nothing on yours'}</li>`;
    for (const t of list) {
      const li = document.createElement('li');
      li.className = 'task' + (t.status === 'doing' ? ' doing' : '');
      li.draggable = true;
      li.dataset.id = t.id;
      li.innerHTML = `<button type="button" class="tick" title="${t.status === 'done' ? 'Not done' : 'Done'}" aria-label="${t.status === 'done' ? 'Mark not done' : 'Mark done'}"></button>`
        + `<span class="task-text">${r.esc(t.text)}${t.note ? `<small>${r.esc(t.note)}</small>` : ''}</span>`
        + (t.status === 'doing' ? '<span class="task-badge">doing</span>' : '')
        + `<button type="button" class="x" title="Remove" aria-label="Remove">✕</button>`;
      li.querySelector('.tick').onclick = () => send({ type: 'task_move', id: t.id, status: t.status === 'done' ? 'todo' : 'done' });
      li.querySelector('.x').onclick = () => send({ type: 'task_remove', id: t.id });
      li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-task', t.id); e.dataTransfer.effectAllowed = 'move'; li.classList.add('dragging'); });
      li.addEventListener('dragend', () => li.classList.remove('dragging'));
      ol.append(li);
    }
    ol.closest('.lane').querySelector('.lane-n').textContent = list.length || '';
  }
}
function dropIndex(ol, y) {
  const cards = [...ol.querySelectorAll('.task:not(.dragging)')];
  const i = cards.findIndex((c) => { const b = c.getBoundingClientRect(); return y < b.top + b.height / 2; });
  return i < 0 ? cards.length : i;
}
for (const lane of document.querySelectorAll('.lane')) {
  const ol = lane.querySelector('.lane-list');
  const name = lane.dataset.lane;
  lane.addEventListener('dragover', (e) => {
    const types = [...e.dataTransfer.types];
    if (!types.includes('text/x-task') && !types.includes('text/x-desk')) return;
    e.preventDefault();
    lane.classList.add('over');
  });
  lane.addEventListener('dragleave', (e) => { if (!lane.contains(e.relatedTarget)) lane.classList.remove('over'); });
  lane.addEventListener('drop', (e) => {
    e.preventDefault();
    lane.classList.remove('over');
    const id = e.dataTransfer.getData('text/x-task');
    if (id) {
      const t = tasks.find((x) => x.id === id);
      const msg = { type: 'task_move', id, index: dropIndex(ol, e.clientY) };
      if (name === 'done') msg.status = 'done';
      else { msg.owner = name; if (t?.status === 'done') msg.status = 'todo'; }
      send(msg);
      return;
    }
    const d = e.dataTransfer.getData('text/x-desk');
    if (d) { try { const { title } = JSON.parse(d); send({ type: 'task_add', text: title || 'From her desk', owner: name === 'done' ? 'horace' : name, status: name === 'done' ? 'done' : 'todo' }); } catch { /* */ } }
  });
}
$('task-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('task-text').value.trim();
  if (t && send({ type: 'task_add', text: t, owner: $('task-owner').value })) $('task-text').value = '';
});
$('tasks-clear').addEventListener('click', () => send({ type: 'tasks_clear_done' }));

// ── The log ──
let logBefore = '', logLoading = false, logTimer = null;
const logList = $('log');
function dayLabel(iso) {
  const d = new Date(iso), today = new Date();
  const y = new Date(today); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
const WHO = { you: 'You', watson: 'Her', system: 'Note', error: 'Error', horace: 'You', oracle: 'Her' };
async function loadLog({ more = false } = {}) {
  if (logLoading) return;
  logLoading = true;
  if (!more) logBefore = '';
  const q = $('log-q').value.trim();
  try {
    const res = await fetch(`desk/log?limit=80&q=${encodeURIComponent(q)}&before=${encodeURIComponent(logBefore)}`, { headers: { Authorization: 'Bearer ' + tokenNow() }, cache: 'no-store' });
    const data = res.ok ? await res.json() : { rows: [], error: res.status };
    if (!more) logList.innerHTML = '';
    if (!data.rows.length && !more) logList.innerHTML = `<li class="empty">${data.error ? 'The log could not be read right now.' : q ? 'Nothing matches.' : 'The log is empty.'}</li>`;
    let lastDay = logList.querySelector('.log-day:last-of-type')?.dataset.day || '';
    const r = R();
    for (const row of data.rows) {
      const day = new Date(row.at).toDateString();
      if (day !== lastDay) { const h = document.createElement('li'); h.className = 'log-day'; h.dataset.day = day; h.textContent = dayLabel(row.at); logList.append(h); lastDay = day; }
      const li = document.createElement('li');
      li.className = `log-row ${row.kind} who-${row.who || ''}`;
      const text = String(row.text || '');
      const long = text.length > 420;
      const label = row.kind === 'desk' ? `Desk · ${row.how || 'handled'}` : row.kind === 'task' ? `Task · ${row.how === 'done' ? 'done' : 'removed'}` : (WHO[row.who] || row.who || '');
      li.innerHTML = `<div class="log-meta"><b>${r.esc(label)}</b><time>${r.time(row.at)}</time></div>`
        + (row.title ? `<div class="log-title">${r.esc(row.title)}</div>` : '')
        + `<div class="log-text">${r.esc(long ? text.slice(0, 420) + '…' : text)}</div>`;
      if (long) { li.classList.add('long'); li.title = 'Click to show all'; li.addEventListener('click', () => { li.querySelector('.log-text').textContent = text; li.classList.remove('long'); }, { once: true }); }
      logList.append(li);
    }
    if (data.rows.length) logBefore = data.rows[data.rows.length - 1].at;
    $('log-more').hidden = !data.more;
  } catch { if (!more) logList.innerHTML = '<li class="empty">The log could not be read right now.</li>'; }
  logLoading = false;
}
function refreshLogSoon() { clearTimeout(logTimer); logTimer = setTimeout(() => { if (!$('log-q').value.trim()) loadLog(); }, 800); }
$('log-more').addEventListener('click', () => loadLog({ more: true }));
let qTimer = null;
$('log-q').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => loadLog(), 300); });
$('log-form').addEventListener('submit', (e) => { e.preventDefault(); loadLog(); });

// ── The Ideas board (12/12): her improvement ideas as cards. Drag to reorder (top = most wanted), drag onto the
// notepad to adopt (the server adds it there and takes it off the board). Up/down/adopt buttons do the same without a mouse.
const ideasBox = $('ideas');
let ideaList = [];
function renderIdeas(list) {
  if (!ideasBox) return;
  ideaList = list;
  const r = R();
  const n = $('ideas-count');
  if (n) { n.textContent = list.length; n.hidden = !list.length; }
  ideasBox.innerHTML = list.length ? list.map((x, i) => `
    <li class="idea" draggable="true" data-id="${r.esc(x.id)}">
      <div class="idea-main"><b>${r.esc(x.title)}</b>${x.note ? `<small>${r.esc(x.note)}</small>` : ''}</div>
      <span class="idea-tag" data-tag="${r.esc(String(x.tag || '').toLowerCase())}">${r.esc(x.tag || '')}</span>
      <span class="idea-btns">
        <button type="button" class="link" data-idea="up" title="Higher" aria-label="Move up"${i === 0 ? ' disabled' : ''}>▲</button>
        <button type="button" class="link" data-idea="down" title="Lower" aria-label="Move down"${i === list.length - 1 ? ' disabled' : ''}>▼</button>
        <button type="button" class="link" data-idea="adopt" title="Put it on the notepad" aria-label="Adopt onto the notepad">✎</button>
      </span>
    </li>`).join('') : '<li class="empty">No ideas yet</li>';
}
if (ideasBox) {
  let dragId = null;
  const clearMarks = () => ideasBox.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
  ideasBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-idea]');
    const id = b?.closest('.idea')?.dataset.id;
    if (!id) return;
    if (b.dataset.idea === 'adopt') send({ type: 'ideas_adopt', id });
    else send({ type: 'ideas_move', id, to: b.dataset.idea });
  });
  ideasBox.addEventListener('dragstart', (e) => {
    const li = e.target.closest?.('.idea');
    if (!li) return;
    dragId = li.dataset.id;
    e.dataTransfer.setData('text/x-idea', dragId);
    e.dataTransfer.effectAllowed = 'move';
    li.classList.add('dragging');
  });
  ideasBox.addEventListener('dragend', () => { ideasBox.querySelector('.dragging')?.classList.remove('dragging'); clearMarks(); $('notepad')?.classList.remove('drop-ok'); dragId = null; });
  ideasBox.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const li = e.target.closest('.idea');
    clearMarks();
    if (li && li.dataset.id !== dragId) { const box = li.getBoundingClientRect(); li.classList.add(e.clientY < box.top + box.height / 2 ? 'drop-before' : 'drop-after'); }
  });
  ideasBox.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const li = ideasBox.querySelector('.drop-before, .drop-after');
    if (!li) return clearMarks();
    const order = ideaList.map((x) => x.id).filter((x) => x !== dragId);
    const at = order.indexOf(li.dataset.id) + (li.classList.contains('drop-after') ? 1 : 0);
    clearMarks();
    send({ type: 'ideas_move', id: dragId, to: at + 1 });
  });
  // The notepad takes an idea dropped on it.
  const pad = $('notepad');
  if (pad) {
    pad.addEventListener('dragover', (e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; pad.classList.add('drop-ok'); });
    pad.addEventListener('dragleave', (e) => { if (!pad.contains(e.relatedTarget)) pad.classList.remove('drop-ok'); });
    pad.addEventListener('drop', (e) => { if (!dragId) return; e.preventDefault(); pad.classList.remove('drop-ok'); send({ type: 'ideas_adopt', id: dragId }); });
  }
}

// ── Events from her (via app.js) ──
window.addEventListener('agent:event', (e) => {
  const ev = e.detail;
  switch (ev.type) {
    case 'welcome':
      items.clear();
      deskBox.querySelectorAll('.desk-item').forEach((x) => x.remove());
      for (const s of ev.screens || []) addItem(s, { fresh: false });
      tasks = ev.tasks || []; renderTasks();
      applyLook(ev.look || null);
      renderIdeas(ev.ideas || []);
      break;
    case 'screen': addItem(ev); if (!matchMedia('(min-width: 1100px)').matches && document.body.dataset.view === 'chat') $('desk-count-m').classList.add('ping'); break;
    case 'desk_done': removeItem(ev.id); break;
    case 'tasks': tasks = ev.tasks || []; renderTasks(); break;
    case 'ideas': renderIdeas(ev.items || []); break;
    case 'look': applyLook(ev.look || null); break;
    case 'say': case 'heard': if ($('tab-log').classList.contains('active')) refreshLogSoon(); break;
  }
});

// ── Her status wall (12/3, his 2C): the clock ticks here; the rest comes from GET /desk/wall (read-only) ──
const TZ = 'America/Chicago';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function wallClock() {
  const d = new Date();
  $('wall-time').textContent = d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  $('wall-date').textContent = d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'short', day: 'numeric' });
}
// The weather tile's icon (12/12): picked from the sky words; the moon after dark when the sky is clear.
function skyIcon(text) {
  const use = $('wall-sky-ico')?.querySelector('use');
  if (!use) return;
  const t = String(text || '').toLowerCase();
  const h = Number(new Date().toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hour12: false })) % 24;
  const night = h < 6 || h >= 19;
  const id = /thunder|storm|lightning/.test(t) ? 'i-storm'
    : /rain|shower|drizzle|sleet|snow|hail/.test(t) ? 'i-rain'
    : /cloud|overcast|fog|mist|haze|smoke/.test(t) ? 'i-cloud'
    : night ? 'i-moon' : 'i-sun';
  use.setAttribute('href', '#' + id);
}
const whenText = (iso) => {
  const d = new Date(iso), now = new Date();
  const day = (x) => x.toLocaleDateString('en-US', { timeZone: TZ });
  const t = d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  if (day(d) === day(now)) return t;
  const tmw = new Date(now.getTime() + 864e5);
  return (day(d) === day(tmw) ? 'Tomorrow ' : d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' }) + ' ') + t;
};
let wallBusy = false;
async function wallLoad() {
  if (wallBusy || !tokenNow()) return;
  wallBusy = true;
  try {
    const r = await fetch('desk/wall', { headers: { Authorization: 'Bearer ' + tokenNow() }, cache: 'no-store' });
    if (!r.ok) return;
    const w = await r.json();
    if (w.weather?.ok) { $('wall-temp').textContent = `${w.weather.temp}°`; $('wall-sky').textContent = [w.weather.text, w.weather.wind].filter(Boolean).join(', wind '); }
    else { $('wall-temp').textContent = '--'; $('wall-sky').textContent = "The weather service didn't answer"; }
    skyIcon(w.weather?.ok ? w.weather.text : '');
    renderShe(w.she || {});
    // 12/14: her own helpers sit with the crew; a stopped or quiet one says so (never "still working")
    const helperRows = (w.helpers || []).map((h) => `<li title="${esc(h.text)}"><span class="wall-dot ${h.state === 'running' ? 'running' : 'stuck'}"></span><span>Helper: ${esc(h.text)}</span></li>`);
    const crewRows = (w.crew || []).map((c) => `<li title="${esc(c.title)}"><span class="wall-dot ${esc(c.status)}"></span><span>${esc(c.owner)}: ${esc(c.title)}</span></li>`);
    $('wall-crew').innerHTML = helperRows.length + crewRows.length
      ? [...helperRows, ...crewRows].join('')
      : '<li class="wall-sub">Nobody\'s on a job right now</li>';
    $('wall-next').innerHTML = (w.next || []).length
      ? w.next.map((n) => `<li title="${esc(n.text)}"><span>${esc(whenText(n.due))}: ${esc(n.text)}</span></li>`).join('')
      : '<li class="wall-sub">No reminders</li>';
  } catch { /* the next tick tries again */ } finally { wallBusy = false; }
}
// The live line (12/12, notepad items 10 and 14): what she is doing in plain words, how long, her ETA, and amber
// "Might be stuck" when the server's watchdog says so. Times arrive as "ago" numbers; this page counts on from them.
let sheNow = null; // { she, at }
const mins = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); return m < 1 ? 'just started' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export function sheLines(she, sinceMs = 0) {
  const l = she?.live;
  if (!l || (she.kind !== 'working' && she.kind !== 'stuck')) return { main: she?.text || '', meta: '' };
  const el = (l.elapsedMs || 0) + sinceMs;
  const inText = el < 60000 ? 'just started' : `${mins(el)} in`;
  const bits = [];
  if (l.etaMinutes) bits.push(`about ${mins(l.etaMinutes * 60000)}`);
  bits.push(inText);
  if (l.helpers > 0) bits.push(`${l.helpers} helper${l.helpers > 1 ? 's' : ''} working`);
  if (she.kind === 'stuck') {
    const s = l.stall || {};
    const main = s.reason === 'eta'
      ? `Might be stuck: ${mins(Math.max(60000, (l.etaElapsedMs || 0) + sinceMs - l.etaMinutes * 60000))} past my estimate`
      : `Might be stuck: no progress for ${mins(Math.max(60000, (l.quietMs || 0) + sinceMs))}`;
    return { main, meta: [`last: ${she.text}`, ...bits].join(' · ') };
  }
  return { main: she.text, meta: bits.join(' · ') };
}
function renderShe(she, keepClock = false) {
  if (!keepClock) sheNow = { she, at: Date.now() };
  const { main, meta } = sheLines(she, keepClock && sheNow ? Date.now() - sheNow.at : 0);
  const el = $('wall-she');
  if (!el) return;
  el.closest('.wall-she')?.classList.toggle('is-stuck', she.kind === 'stuck');
  el.innerHTML = `<span class="wall-dot ${esc(she.kind)}"></span><span class="she-words"><b>${esc(main)}</b>${meta ? `<small class="she-meta">${esc(meta)}</small>` : ''}</span>`;
}
function onLive(lv) {
  if (!lv?.busy) return; // the busy event reloads the wall for the free state
  if (sheNow?.she?.kind === 'waiting') return; // his tap first
  const stuck = !!lv.stall?.stalled;
  renderShe({ kind: stuck ? 'stuck' : 'working', text: lv.doing || 'Working on it', live: { elapsedMs: lv.elapsedMs, etaMinutes: lv.etaMinutes, etaElapsedMs: lv.etaElapsedMs, quietMs: lv.quietMs, helpers: lv.helpers || 0, stall: lv.stall } });
}
if ($('wall')) {
  setInterval(() => { if (sheNow?.she?.live) renderShe(sheNow.she, true); }, 5000);
  window.addEventListener('agent:event', (e) => {
    const ev = e.detail;
    if (ev?.type === 'live') onLive(ev.live);
    else if (ev?.type === 'helpers') wallLoad(); // a helper started, ended or went quiet (12/14)
    else if (ev?.type === 'welcome' && ev.live?.busy) onLive(ev.live);
  });
}
if ($('wall')) {
  wallClock(); setInterval(wallClock, 15000);
  setTimeout(wallLoad, 1500); setInterval(wallLoad, 60000);
  window.addEventListener('agent:event', (e) => { if (['busy', 'approval', 'approval_closed', 'reminders_changed'].includes(e.detail?.type)) setTimeout(wallLoad, 300); });
}
