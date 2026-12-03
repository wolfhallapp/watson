// The Her page (Oracle front door step 2): her mood, trait sliders, people cards, the timeline with Undo and
// "restore as of a date", her journal, and her core (read-only, with its hash state). Horace's token only.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NS = 'http://www.w3.org/2000/svg';
const num = (n) => (Math.round(n * 100) / 100).toFixed(2);
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–');
const WHO = { horace: 'You', oracle: 'Her', reflection: 'Reflection', crew: 'Crew', seed: 'Seed' };

let token = ''; try { token = JSON.parse(localStorage.getItem('watson.token') || '""'); } catch {}
const hash = new URLSearchParams(location.hash.slice(1)).get('token'); if (hash) { token = hash; localStorage.setItem('watson.token', JSON.stringify(token)); history.replaceState(null, '', location.pathname); }
async function api(p, body) {
  const r = await fetch(p, body ? { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401) { $('login').hidden = false; throw new Error('auth'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || d.why || r.status), { data: d });
  return d;
}
$('lf').onsubmit = (e) => { e.preventDefault(); token = $('tok').value.trim(); localStorage.setItem('watson.token', JSON.stringify(token)); $('login').hidden = true; load(); };
const sync = (text, err) => { $('sync').textContent = text; $('sync').classList.toggle('err', !!err); };
let toastT = 0;
function toast(text, err) {
  const t = $('toast'); t.textContent = text; t.classList.toggle('err', !!err); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000);
}

let S = null;
async function load() {
  sync('reading her self…');
  try { S = await api('/self/state'); sync(`as of ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`); draw(); }
  catch (e) { if (e.message !== 'auth') sync('could not read: ' + e.message, true); }
}
function draw() { mood(); core(); traits(); people(); timeline(); journal(); }

// ── Mood: a dot on the pleased × energised plane; sure-of-herself as its size; the baseline as a ring ──
function svg(tag, attrs, parent) { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); parent?.appendChild(el); return el; }
function mood() {
  const m = S.mood, pl = $('plane');
  pl.replaceChildren();
  svg('rect', { x: -100, y: -100, width: 200, height: 200, class: 'pbox' }, pl);
  svg('line', { x1: -100, y1: 0, x2: 100, y2: 0, class: 'axis' }, pl);
  svg('line', { x1: 0, y1: -100, x2: 0, y2: 100, class: 'axis' }, pl);
  for (const [x, y, t, a] of [[96, -4, 'pleased', 'end'], [-96, -4, 'troubled', 'start'], [4, -90, 'energised', 'start'], [4, 96, 'tired', 'start']]) svg('text', { x, y, class: 'plab', 'text-anchor': a }, pl).textContent = t;
  svg('circle', { cx: m.baseline.p * 100, cy: -m.baseline.a * 100, r: 9, class: 'base' }, pl);
  const r = 6 + 6 * (m.d + 1) / 2;
  svg('circle', { cx: m.p * 100, cy: -m.a * 100, r: r + 8, class: 'glow' }, pl);
  const dot = svg('circle', { cx: m.p * 100, cy: -m.a * 100, r, class: 'dot' }, pl);
  svg('title', {}, dot).textContent = `pleased ${num(m.p)}, energised ${num(m.a)}, sure of herself ${num(m.d)}`;
  $('reading').textContent = m.reading[0].toUpperCase() + m.reading.slice(1);
  $('pad').innerHTML = [['p', 'Pleased'], ['a', 'Energised'], ['d', 'Sure of herself']].map(([k, label]) => {
    return `<div class="padrow"><span>${label}</span><span class="pbar" aria-hidden="true"><i class="mid"></i><i class="v" data-v="${m[k]}" data-b="${m.baseline[k]}"></i><i class="b" data-b="${m.baseline[k]}"></i></span><span class="n">${num(m[k])}</span></div>`;
  }).join('');
  for (const i of $('pad').querySelectorAll('i.v')) { const v = +i.dataset.v; i.style.left = (v >= 0 ? 50 : 50 + v * 50) + '%'; i.style.width = Math.abs(v) * 50 + '%'; }
  for (const i of $('pad').querySelectorAll('i.b')) i.style.left = (50 + +i.dataset.b * 50) + '%';
  const last = m.last;
  $('moodNote').innerHTML = `Eases back to her normal (the ring) with a half-life of ${m.halfLifeMin} min. Moves her face and voice only, never what she'll do.`
    + (last ? `<br>Last moved ${esc(when(last.at))}${last.why ? `: ${esc(last.why)}` : ''}.` : '');
  $('moodWhen').textContent = `voice ×${m.expression.voice.speed} · smile ${Math.round(m.expression.face.smile * 100)}%`;
}

// ── Core ──
function core() {
  const c = S.core, b = $('coreBadge');
  b.textContent = c.ok ? 'SIGNED · UNCHANGED' : 'NOT SIGNED';
  b.className = 'badge ' + (c.ok ? 'ok' : 'bad');
  $('coreMeta').innerHTML = `${esc(c.reason[0].toUpperCase() + c.reason.slice(1))}. Signed ${esc(when(c.signedAt))}${c.signedBy ? ` by ${esc(c.signedBy)}` : ''}.<br>Fingerprint <code title="${esc(c.hash)}">${esc((c.hash || '').slice(0, 16))}…</code>${!c.ok && c.signedHash ? `, signed <code>${esc(c.signedHash.slice(0, 16))}…</code>` : ''}`;
  $('coreText').textContent = c.text || '(missing)';
}

// ── Traits ──
function traits() {
  const t = S.traits;
  $('budgetLbl').textContent = `drift budget ${num(t.used)} of ${num(t.budget)} used`;
  $('budgetBar').style.width = Math.min(100, (t.used / t.budget) * 100) + '%';
  $('budgetBar').classList.toggle('hot', t.used / t.budget > 0.8);
  $('traits').innerHTML = t.list.map((x) => `
    <div class="trait" data-k="${esc(x.key)}">
      <label for="tr-${esc(x.key)}">${esc(x.label)}</label>
      <div class="slide">
        <span class="lo">${num(x.min)}</span>
        <span class="track"><span class="share" data-lo="${Math.max(x.min, x.default - x.share)}" data-hi="${Math.min(x.max, x.default + x.share)}" data-min="${x.min}" data-max="${x.max}"></span><span class="tick" data-d="${x.default}" data-min="${x.min}" data-max="${x.max}" title="her starting point (${num(x.default)})"></span>
          <input type="range" id="tr-${esc(x.key)}" min="${x.min}" max="${x.max}" step="0.01" value="${x.value}" aria-describedby="tw-${esc(x.key)}"></span>
        <span class="hi">${num(x.max)}</span>
      </div>
      <span class="val">${num(x.value)}</span>
      <span class="words" id="tw-${esc(x.key)}">${esc(x.now)}</span>
    </div>`).join('');
  const pos = (v, lo, hi) => ((v - lo) / (hi - lo || 1)) * 100;
  for (const s of $('traits').querySelectorAll('.share')) { const a = pos(+s.dataset.lo, +s.dataset.min, +s.dataset.max), b = pos(+s.dataset.hi, +s.dataset.min, +s.dataset.max); s.style.left = a + '%'; s.style.width = (b - a) + '%'; }
  for (const k of $('traits').querySelectorAll('.tick')) k.style.left = pos(+k.dataset.d, +k.dataset.min, +k.dataset.max) + '%';
  for (const row of $('traits').querySelectorAll('.trait')) {
    const input = row.querySelector('input'), val = row.querySelector('.val');
    input.oninput = () => { val.textContent = num(+input.value); };
    input.onchange = async () => {
      input.disabled = true;
      try {
        const r = await api('/self/trait', { key: row.dataset.k, value: +input.value });
        toast(r.unchanged ? 'No change.' : `${row.querySelector('label').textContent}: ${num(r.from)} → ${num(r.value)}${r.clipped?.length ? ` (held: ${r.clipped.join('; ')})` : ''}`);
      } catch (e) { if (e.message !== 'auth') toast('Not saved: ' + e.message, true); }
      await load();
    };
  }
}

// ── People ──
function people() {
  $('people').innerHTML = S.people.filter((p) => !p.missing).map((p) => `
    <article class="person">
      <header><b>${esc(p.name)}</b><span class="dim">${esc(p.pronouns)}</span><span class="scope">${esc(p.scope)}</span></header>
      ${p.id !== 'household' ? `<div class="rap"><span class="dim">rapport</span><span class="rbar" aria-hidden="true"><i data-r="${p.rapport}"></i></span><span class="n">${num(p.rapport)}</span></div>` : ''}
      <p>${esc(p.about)}</p>
      ${p.howWeTalk.length ? `<h3>How we talk</h3><ul>${p.howWeTalk.map((n) => `<li>${esc(n.text)} <span class="dim">${esc(n.since)}</span></li>`).join('')}</ul>` : ''}
      ${p.threads.length ? `<h3>Running threads</h3><ul>${p.threads.map((n) => `<li>${esc(n.text)} <span class="dim">${esc(n.since)}</span></li>`).join('')}</ul>` : ''}
      ${!p.howWeTalk.length && !p.threads.length ? '<p class="dim">No notes yet.</p>' : ''}
    </article>`).join('');
  for (const i of $('people').querySelectorAll('.rbar i')) i.style.width = (+i.dataset.r * 100) + '%';
}

// ── Timeline ──
function timeline() {
  const list = S.history;
  if (!list.length) { $('timeline').innerHTML = '<li class="dim">No changes yet. Her first changes will show here.</li>'; return; }
  $('timeline').innerHTML = list.map((e) => `
    <li class="k-${esc(e.kind)}">
      <span class="when">${esc(when(e.at))}</span><span class="who">${esc(WHO[e.by] || e.by)}</span>
      <span class="what">${esc(e.summary)}${e.why && e.kind !== 'undo' && e.kind !== 'restore' ? `<small>${esc(e.why)}</small>` : ''}</span>
      ${e.target ? `<button class="undo" data-id="${esc(e.id)}" title="Undo this change">Undo</button>` : ''}
    </li>`).join('');
  for (const b of $('timeline').querySelectorAll('button.undo')) b.onclick = async () => {
    b.disabled = true;
    try { await api('/self/undo', { id: b.dataset.id }); toast('Undone.'); }
    catch (e) { if (e.message !== 'auth') toast('Not undone: ' + e.message, true); }
    await load();
  };
}
$('rdate').value = new Date(Date.now() - 864e5).toLocaleDateString('en-CA');
$('restore').onsubmit = async (e) => {
  e.preventDefault();
  const d = $('rdate').value;
  if (!d || !confirm(`Put her traits and people notes back the way they were at the end of ${d}? This adds new entries; nothing is erased, and each can be undone.`)) return;
  try { const r = await api('/self/restore', { date: d }); toast(r.changed.length ? `Restored ${r.changed.length} thing${r.changed.length === 1 ? '' : 's'} as of ${d}.` : `Nothing to change: she was already as of ${d}.`); }
  catch (err) { if (err.message !== 'auth') toast('Not restored: ' + err.message, true); }
  await load();
};

// ── Journal ──
function journal() {
  const j = S.journal;
  $('journal').innerHTML = j.length ? j.map((x) => `<li><span class="when">${esc(when(x.at))}</span><span class="imp" title="importance">${esc(x.importance)}</span><span>${esc(x.text)} <span class="dim">${esc(x.who)}</span></span></li>`).join('') : '<li class="dim">Nothing yet.</li>';
}

$('refresh').onclick = load;
if (token) load(); else $('login').hidden = false;
setInterval(() => { if (!document.hidden && token) load(); }, 60000);
