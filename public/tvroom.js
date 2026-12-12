// The TV control room (12/4/2026, Horace's picks 1A 2C 3A 4B 5A 6A 7A): the library with a switch on everything,
// "Needs your OK", the info cards' order, "Coming up next" (built by the TV's own deck code on the server), and the
// sandbox. Every write goes to /tvroom/* with his token in the Authorization header.
import { CAMERAS, STYLES, LIMITS, timeline } from './studio-timing.js';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
const dayTime = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

let token = ''; try { token = JSON.parse(localStorage.getItem('watson.token') || '""'); } catch {}
const hash = new URLSearchParams(location.hash.slice(1)).get('token'); if (hash) { token = hash; localStorage.setItem('watson.token', JSON.stringify(token)); history.replaceState(null, '', location.pathname); }
async function api(p, body) {
  const r = await fetch(p, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { $('login').hidden = false; throw new Error('auth'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
  return d;
}
$('lf').onsubmit = (e) => { e.preventDefault(); token = $('tok').value.trim(); localStorage.setItem('watson.token', JSON.stringify(token)); $('login').hidden = true; load(); loadSandbox(); vtvStart(); };
const sync = (text, err) => { $('sync').textContent = text; $('sync').classList.toggle('err', !!err); };
const fileUrl = (kind, name) => `tvroom/file/${kind}/${encodeURIComponent(name)}.${{ slide: 'png', photo: 'jpg', commercial: 'mp4' }[kind]}?t=${encodeURIComponent(token)}`;

let st = null, tab = 'onair', filter = 'all', query = '', busy = false;
const KIND_NAME = { info: 'Info card', slide: 'Slide', photo: 'Photo', commercial: 'Commercial', live: 'Live camera' };

async function load() {
  if (!token) { $('login').hidden = false; return; }
  sync('loading…');
  try { apply(await api('tvroom/state')); } catch (e) { if (e.message !== 'auth') sync("couldn't load: " + e.message, true); }
}
function apply(s) {
  st = s;
  sync(`as of ${time(s.at)}`);
  const b = $('banner');
  b.hidden = s.mode !== 'fallback';
  b.textContent = s.mode === 'fallback' ? 'The TV\'s control file couldn\'t be read, so the TV is airing everything the way it did before the control room. Your next switch writes a fresh file (the old one is kept aside).' : '';
  renderUpNext(); renderPending(); renderInfo(); renderGrid('slide'); renderGrid('photo'); renderGrid('commercial'); renderFilter();
  // Room counts in the sidebar: how many are on, of how many.
  for (const [k, id] of [['info', 'navInfo'], ['slide', 'navSlide'], ['photo', 'navPhoto'], ['commercial', 'navCommercial']]) {
    const all = s.library[k] || []; $(id).textContent = `${all.filter((x) => x.on).length}/${all.length}`; $(id).title = `${all.filter((x) => x.on).length} on, of ${all.length}`;
  }
  vtvSend({ cmd: 'status' }); // the Virtual TV's line names things from the library, now that it's here
}
$('refresh').onclick = () => { load(); loadSandbox(); satiLoad(); };

// ── Coming up next ──
function thumb(kind, name, small) {
  if (kind === 'slide' || kind === 'photo') return `<img src="${esc(fileUrl(kind, name))}" alt="" loading="lazy">`;
  if (kind === 'commercial') return small ? '🎬' : `<video src="${esc(fileUrl(kind, name))}#t=1" preload="metadata" muted playsinline></video>`;
  if (kind === 'live') return '🔴';
  return '';
}
function renderUpNext() {
  const pos = st.position;
  $('posnote').textContent = pos ? `from what the TV is showing now (it checked in at ${time(new Date(pos.at).toISOString())})` : 'the TV hasn\'t checked in lately, so this starts from the top of its deck';
  $('upnext').innerHTML = st.upNext.length ? st.upNext.map((it, i) => `<button type="button" class="up ${esc(it.kind)}" data-act="view" data-kind="${esc(it.kind)}" data-name="${esc(it.name || '')}" data-label="${esc(it.label)}">
    <div class="th"><span class="n">${i + 1}</span>${it.kind === 'info' ? esc(it.label) : thumb(it.kind, it.name, true)}</div>
    <div class="l"><span class="k">${esc(KIND_NAME[it.kind] || it.kind)}</span>${esc(it.label)}</div></button>`).join('') : '<p class="note">Nothing is set to play. Switch something on below.</p>';
}

// ── Library ──
const switchHtml = (key, on) => `<button type="button" class="sw" role="switch" aria-checked="${on ? 'true' : 'false'}" data-act="switch" data-key="${esc(key)}" title="${on ? 'On the TV. Tap to switch off.' : 'Off. Tap to put it on the TV.'}"><i></i><span>${on ? 'On' : 'Off'}</span></button>`;
function tile(kind, it, pendingView) {
  const sub = it.mature ? 'R · your PC only' : it.pending ? 'new · needs your OK' : it.on ? 'on the TV' : 'off';
  const name = kind === 'commercial' ? it.title : it.name, small = kind === 'commercial' ? `${it.format} · ${it.name} · ${sub}` : sub;
  return `<div class="tile ${it.pending ? 'pending' : it.on ? '' : 'off'}">
    <button type="button" class="th" data-act="view" data-kind="${kind}" data-name="${esc(it.name)}" data-label="${esc(name)}" aria-label="Preview ${esc(name)}">${thumb(kind, it.name)}${kind === 'commercial' ? '<span class="play">▶ play</span>' : ''}</button>
    <div class="meta"><div class="t" title="${esc(name)}">${esc(name)}<small>${esc(small)}</small></div><button type="button" class="vbtn" data-act="vtv-play" data-kind="${kind}" data-name="${esc(it.name)}" title="Play it on the Virtual TV now">▶ TV</button>${pendingView ? '' : it.mature ? '<span class="rtag" title="R-rated: plays here on your PC, never on the kitchen TV">R</span>' : switchHtml(it.key, it.on)}</div>
    ${pendingView ? `<div class="acts"><button type="button" data-act="ok" data-key="${esc(it.key)}">Put it on</button><button type="button" class="warn" data-act="nope" data-key="${esc(it.key)}">Keep off</button></div>` : ''}
  </div>`;
}
function renderPending() {
  const items = ['slide', 'photo', 'commercial'].flatMap((k) => st.library[k].filter((x) => x.pending).map((x) => ({ k, x })));
  $('pendingPanel').hidden = !items.length;
  $('pendingN').textContent = items.length;
  $('okBadge').hidden = $('navPending').hidden = !items.length;
  $('okBadgeN').textContent = $('navPending').textContent = items.length;
  $('pending').innerHTML = items.map(({ k, x }) => tile(k, x, true)).join('');
}
function renderGrid(kind) {
  const all = st.library[kind];
  const q = query.trim().toLowerCase();
  const list = all.filter((x) => filter === 'all' || (filter === 'on' && x.on && !x.pending) || (filter === 'off' && !x.on && !x.pending) || (filter === 'new' && x.pending))
    .filter((x) => !q || `${x.name} ${x.title || ''}`.toLowerCase().includes(q));
  $('grid-' + kind).innerHTML = list.length ? list.map((x) => tile(kind, x, false)).join('') : `<p class="note">${q ? `Nothing matches “${esc(query.trim())}”.` : 'Nothing here.'}</p>`;
}
function renderFilter() {
  const media = tab === 'slide' || tab === 'photo' || tab === 'commercial';
  $('filter').hidden = !media;
  if (!media) return;
  $('libTitle').innerHTML = { slide: 'SLIDES <span class="dim">pictures with words, made by Sati</span>', photo: 'PHOTOS <span class="dim">family photos the TV shows</span>', commercial: 'COMMERCIALS &amp; SKITS <span class="dim">tap one to watch it</span>' }[tab];
  if (!st) return;
  const all = st.library[tab];
  $('fcount').textContent = `${all.filter((x) => x.on).length} on · ${all.filter((x) => !x.on && !x.pending).length} off · ${all.filter((x) => x.pending).length} need your OK`;
  document.querySelectorAll('#filter [data-f]').forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
}
// Rooms (12/5 rework): the sidebar's buttons. The Virtual TV is big in On Air and a corner screen everywhere else.
function goRoom(room) {
  const b = document.querySelector(`.side [data-tab="${room}"]`) || document.querySelector('.side [data-tab="onair"]');
  tab = b.dataset.tab;
  document.querySelectorAll('.side [data-tab]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
  document.querySelectorAll('#lib .tab').forEach((t) => { t.hidden = t.id !== 'tab-' + tab; });
  document.body.dataset.room = tab; try { localStorage.setItem('tvroom.room', tab); } catch { /* */ }
  if (tab !== 'slide' && tab !== 'photo' && tab !== 'commercial') { query = ''; $('libSearch').value = ''; }
  renderFilter(); if (st && (tab === 'slide' || tab === 'photo' || tab === 'commercial')) renderGrid(tab);
  requestAnimationFrame(vtvFit); vtvSound();
  if (tab === 'lab') loadLab();
  if (tab === 'director') dirStart();
  if (tab === 'sati') satiLoad();
}
document.querySelectorAll('.side [data-tab]').forEach((b) => { b.onclick = () => { goRoom(b.dataset.tab); window.scrollTo({ top: 0 }); }; });
document.querySelectorAll('[data-room]').forEach((b) => { b.onclick = () => { goRoom(b.dataset.room); window.scrollTo({ top: 0, behavior: 'smooth' }); }; });
document.querySelectorAll('#filter [data-f]').forEach((b) => { b.onclick = () => { filter = b.dataset.f; renderFilter(); if (st) renderGrid(tab); }; });
$('libSearch').oninput = () => { query = $('libSearch').value; if (st) renderGrid(tab); };
const pipOff = (off) => { document.body.classList.toggle('pip-off', off); try { localStorage.setItem('tvroom.pipOff', off ? '1' : ''); } catch { /* */ } requestAnimationFrame(vtvFit); vtvSound(); };
// The Virtual TV stays quiet where it can't be seen or would talk over his work: the Director, Studio and Lab rooms
// (no corner screen there) and when the corner screen is tucked away. His own Mute box always wins.
const QUIET_ROOMS = ['director', 'sandbox', 'lab'];
function vtvSound() { vtvSend({ cmd: 'mute', on: $('vtvMute').checked || (tab !== 'onair' && (QUIET_ROOMS.includes(tab) || document.body.classList.contains('pip-off'))) }); }
$('pipHide').onclick = () => pipOff(true);

async function setSwitch(keys, on) {
  if (busy) return; busy = true;
  document.querySelectorAll('.sw, [data-act=ok], [data-act=nope], #okAll, #offAll').forEach((b) => { b.disabled = true; });
  sync('saving…');
  try { apply(await api('tvroom/switch', { keys, on })); sync(`saved ${time(new Date().toISOString())}`); }
  catch (e) { if (e.message !== 'auth') sync('not saved: ' + e.message, true); if (st) apply(st); }
  finally { busy = false; document.querySelectorAll('.sw, [data-act=ok], [data-act=nope], #okAll, #offAll').forEach((b) => { b.disabled = false; }); }
}
$('okAll').onclick = () => { if (st && st.pending.length && confirm(`Put all ${st.pending.length} new things on the TV?`)) setSwitch(st.pending, true); };
$('offAll').onclick = () => { if (st && st.pending.length) setSwitch(st.pending, false); };

// ── Info cards: switch, drag to reorder, ▲ ▼ ──
function renderInfo() {
  $('infoList').innerHTML = st.library.info.map((c, i, a) => `<li class="${c.on ? '' : 'off'}" data-id="${esc(c.id)}">
    <button type="button" class="handle" aria-label="Drag to move ${esc(c.label)}" title="Drag to move">⠿</button>
    <div class="lab"><b>${esc(c.label)}</b><span>${c.showing ? esc(c.sample) : '<em>Nothing to show right now; it appears when there is.</em>'}</span></div>
    <div class="ud"><button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">▲</button><button type="button" data-act="down" ${i === a.length - 1 ? 'disabled' : ''} aria-label="Move down">▼</button></div>
    ${switchHtml(c.key, c.on)}</li>`).join('');
}
const currentOrder = () => [...$('infoList').children].map((li) => li.dataset.id);
async function saveOrder(order) {
  sync('saving the order…');
  try { apply(await api('tvroom/order', { order })); sync(`order saved ${time(new Date().toISOString())}`); }
  catch (e) { if (e.message !== 'auth') sync('order not saved: ' + e.message, true); if (st) apply(st); }
}
let drag = null;
$('infoList').addEventListener('pointerdown', (e) => {
  const h = e.target.closest('.handle'); if (!h || busy) return;
  e.preventDefault();
  const li = h.closest('li');
  h.setPointerCapture(e.pointerId);
  drag = { li, before: currentOrder().join(','), id: e.pointerId };
  li.classList.add('dragging');
});
$('infoList').addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const y = e.clientY, list = $('infoList');
  let before = null;
  for (const it of list.children) { if (it === drag.li) continue; const r = it.getBoundingClientRect(); if (y < r.top + r.height / 2) { before = it; break; } }
  if (before !== drag.li.nextSibling) list.insertBefore(drag.li, before);
  if (y < 70) window.scrollBy(0, -14); else if (y > innerHeight - 70) window.scrollBy(0, 14);
});
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  drag.li.classList.remove('dragging');
  const changed = currentOrder().join(',') !== drag.before;
  drag = null;
  if (changed) saveOrder(currentOrder());
}
$('infoList').addEventListener('pointerup', endDrag);
$('infoList').addEventListener('pointercancel', endDrag);
$('infoList').addEventListener('keydown', (e) => {
  const h = e.target.closest('.handle'); if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault(); move(h.closest('li').dataset.id, e.key === 'ArrowUp' ? -1 : 1);
});
function move(id, by) {
  const o = currentOrder(), i = o.indexOf(id), j = i + by;
  if (i < 0 || j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]];
  saveOrder(o);
}

// ── Preview ──
function view(kind, name, label) {
  if (kind === 'info' || kind === 'live' || !name) return;
  const src = fileUrl(kind, name);
  $('vbody').innerHTML = (kind === 'commercial' ? `<video src="${esc(src)}" controls autoplay playsinline></video>` : `<img src="${esc(src)}" alt="">`) + `<div class="cap">${esc(label || name)}</div>`;
  $('viewer').hidden = false;
  $('vclose').focus();
}
function closeView() { $('viewer').hidden = true; $('vbody').innerHTML = ''; }
$('vclose').onclick = closeView;
$('viewer').addEventListener('click', (e) => { if (e.target === $('viewer')) closeView(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('viewer').hidden) closeView(); });

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const act = b.dataset.act;
  if (act === 'switch') setSwitch([b.dataset.key], b.getAttribute('aria-checked') !== 'true');
  else if (act === 'ok') setSwitch([b.dataset.key], true);
  else if (act === 'nope') setSwitch([b.dataset.key], false);
  else if (act === 'up' || act === 'down') move(b.closest('li').dataset.id, act === 'up' ? -1 : 1);
  else if (act === 'view') view(b.dataset.kind, b.dataset.name, b.dataset.label);
  else if (act.startsWith('vtv-')) vtvAct(act, b);
});

// ── Sandbox ──
let sbx = null, slideId = null;
// The Studio (12/4, his 2C 3A): every shot has a camera move, a key-shot switch (real video), a hold and a rough
// picture; every line its own voice, delivery, pause, speed and stressed word. Timing: public/studio-timing.js.
const blankLine = (speaker = 'Narrator') => ({ speaker, text: '', delivery: '', style: 'natural', pause: 0, speed: 1, stress: '', voice: '' });
const blankScene = () => ({ prompt: '', motion: '', camera: 'in', video: false, hold: 0.8, photo: '', lines: [blankLine()] });
const blankScript = () => ({ id: null, title: '', format: 'commercial', rating: 'family', voice: '', mood: 'jingle', punch: '', photos: [], scenes: [blankScene()] });
let script = blankScript();
const msg = (id, text, err) => { $(id).textContent = text; $(id).classList.toggle('err', !!err); };

async function loadSandbox() {
  if (!token) return;
  try {
    sbx = await api('tvroom/sandbox');
    const opts = (list, sel) => list.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const keepT = $('sTpl').value, keepP = $('sPhoto').value;
    $('sTpl').innerHTML = opts(sbx.templates, keepT || 'matrix');
    $('sPhoto').innerHTML = '<option value="">No photo</option>' + sbx.photos.map((p) => `<option value="${esc(p)}" ${p === keepP ? 'selected' : ''}>${esc(p)}</option>`).join('');
    $('cVoice').innerHTML = opts(sbx.voices, script.voice || (sbx.voices[0] && sbx.voices[0].id));
    $('cMood').innerHTML = opts(sbx.moods, script.mood);
    if (!script.voice && sbx.voices[0]) script.voice = sbx.voices[0].id;
    renderSlidePreview(); renderScriptForm(); renderDrafts();
  } catch (e) { if (e.message !== 'auth') msg('sMsg', "couldn't load the sandbox: " + e.message, true); }
}

// Slide maker
function renderSlidePreview() {
  const tpl = $('sTpl').value || 'matrix', title = $('sTitle').value.trim(), line = $('sLine').value.trim(), photo = $('sPhoto').value;
  const img = photo ? `<img src="${esc(fileUrl('photo', photo))}" alt="">` : '';
  const t = title ? esc(title) : '<span class="empty">Your title</span>', l = line ? esc(line) : '<span class="empty">Your line</span>';
  const p = $('sPreview');
  p.className = 'tvp tpl-' + tpl;
  p.innerHTML = tpl === 'verse' ? `<div class="in"><div class="v">“${l}”</div><cite>${t}</cite></div>`
    : tpl === 'photo' ? `${img}<div class="in"><h2>${t}</h2><div class="ln">${l}</div></div>`
    : tpl === 'banner' ? `${img}<div class="in"><h2>${t}</h2><div class="ln">${l}</div></div>`
    : `<div class="in"><h2>${t}</h2><div class="ln">${l}</div></div>`;
}
['sTpl', 'sTitle', 'sLine', 'sPhoto'].forEach((id) => $(id).addEventListener('input', renderSlidePreview));
$('sNew').onclick = () => { slideId = null; $('sTitle').value = ''; $('sLine').value = ''; $('sPhoto').value = ''; $('sTpl').value = 'matrix'; renderSlidePreview(); msg('sMsg', ''); };
$('sSave').onclick = async () => {
  msg('sMsg', 'saving…');
  try {
    const r = await api('tvroom/sandbox/save', { type: 'slide', id: slideId || undefined, template: $('sTpl').value, title: $('sTitle').value, line: $('sLine').value, photo: $('sPhoto').value || null });
    slideId = r.draft.draft.id;
    msg('sMsg', r.warnings.length ? r.warnings.join(' ') : `Saved as a draft (${time(r.draft.draft.updated)}).`, r.warnings.length > 0);
    loadSandbox();
  } catch (e) { if (e.message !== 'auth') msg('sMsg', 'Not saved: ' + e.message, true); }
};

// Script maker
function renderScriptForm() {
  $('cTitle').value = script.title; $('cFormat').value = script.format; $('cPunch').value = script.punch; $('cRating').value = script.rating || 'family';
  if (script.voice) $('cVoice').value = script.voice;
  $('cMood').value = script.mood;
  $('cPhotos').innerHTML = (sbx ? sbx.photos : []).map((p) => `<button type="button" class="chip" data-photo="${esc(p)}" aria-pressed="${script.photos.includes(p) ? 'true' : 'false'}"><img src="${esc(fileUrl('photo', p))}" alt="" loading="lazy">${esc(p)}</button>`).join('') || '<span class="dim">No TV photos yet.</span>';
  const sel = (f, list, v, label) => `<select data-f="${f}" aria-label="${label}">${list.map((x) => `<option value="${esc(x.id)}" ${x.id === v ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
  const num = (f, v, [lo, hi], step, label) => `<input type="number" data-f="${f}" min="${lo}" max="${hi}" step="${step}" value="${esc(v)}" aria-label="${label}" title="${label}">`;
  const photoOpts = [{ id: '', name: 'Rough picture: the words' }].concat((sbx ? sbx.photos : []).map((p) => ({ id: p, name: 'Photo: ' + p })));
  const voiceOpts = [{ id: '', name: 'Script voice' }].concat(sbx ? sbx.voices : []);
  $('scenes').innerHTML = script.scenes.map((sc, i) => `<div class="scene" data-s="${i}">
    <div class="sh"><span>SHOT ${i + 1} <span class="dim" data-len="${i}"></span></span>${script.scenes.length > 1 ? `<button type="button" class="warn" data-sx="del-scene" aria-label="Remove shot ${i + 1}">Remove</button>` : ''}</div>
    <textarea rows="2" data-f="prompt" maxlength="400" placeholder="What the picture shows: who is where, doing what, the setting and the light">${esc(sc.prompt)}</textarea>
    <input class="motion" data-f="motion" maxlength="200" placeholder="What moves in it (optional): he takes a bow and grins" value="${esc(sc.motion)}">
    <div class="shot">${sel('camera', CAMERAS, sc.camera, 'Camera move')}
      <label class="chk" title="Real video at the final render (slower to make); the rest are stills with the camera move"><input type="checkbox" data-f="video" ${sc.video ? 'checked' : ''}> Key shot: real video</label>
      <label class="lbl">Hold after ${num('hold', sc.hold, LIMITS.hold, 0.1, 'Seconds to hold the picture after the last line')} s</label>
      ${sel('photo', photoOpts, sc.photo || '', 'Rough picture for the preview')}</div>
    ${sc.lines.map((l, j) => `<div class="line" data-l="${j}">
      <input data-f="speaker" list="speakers" maxlength="40" placeholder="Speaker" value="${esc(l.speaker)}" aria-label="Speaker">
      <input class="ltxt" data-f="text" maxlength="300" placeholder="What they say" value="${esc(l.text)}" aria-label="Line">
      <button type="button" data-sx="hear" aria-label="Hear this line" title="Hear this line with its direction">▶</button>
      <button type="button" class="warn" data-sx="del-line" aria-label="Remove line" ${sc.lines.length > 1 ? '' : 'disabled'}>✕</button>
      <div class="dir">${sel('voice', voiceOpts, l.voice || '', 'Voice for this line')}${sel('style', STYLES, l.style || 'natural', 'Delivery')}
        <label class="lbl">Pause ${num('pause', l.pause ?? 0, LIMITS.pause, 0.1, 'Seconds of silence before this line')} s</label>
        <label class="lbl">Speed ${num('speed', l.speed ?? 1, LIMITS.speed, 0.05, 'Speed, 1 is normal')}</label>
        <input data-f="stress" maxlength="40" placeholder="Word to stress" value="${esc(l.stress || '')}" aria-label="Word to stress">
        <input data-f="delivery" maxlength="120" placeholder="Note for Sati (optional)" value="${esc(l.delivery)}" aria-label="Delivery note"></div></div>`).join('')}
    <div class="row"><button type="button" data-sx="add-line">+ Line</button></div></div>`).join('');
  renderBoard();
}
function renderBoard() {
  const n = script.scenes.length, tl = timeline(script.scenes);
  tl.scenes.forEach((t, i) => { const el = document.querySelector(`[data-len="${i}"]`); if (el) el.textContent = `· ${t.seconds} s${script.scenes[i].video ? ' · key shot' : ''}`; });
  renderTimeline(tl);
  $('board').innerHTML = script.scenes.map((sc, i) => `<div class="sb">
    ${i === 0 && script.title ? `<div class="cap">${esc(script.title.toUpperCase())}</div>` : ''}
    <div class="pic">🎞 ${esc(sc.prompt || 'Picture description…')}${sc.motion ? `<br><i>↻ ${esc(sc.motion)}</i>` : ''}<br><i>${esc((CAMERAS.find((c) => c.id === sc.camera) || CAMERAS[0]).name)}${sc.video ? ' · KEY SHOT, real video' : ''}</i></div>
    ${sc.lines.filter((l) => l.text).map((l) => { const st = STYLES.find((x) => x.id === l.style); const how = [st && st.id !== 'natural' ? st.name.toLowerCase() : '', Number(l.pause) ? `pause ${l.pause} s` : '', l.stress ? `stress “${l.stress}”` : '', l.delivery].filter(Boolean).join(', ');
      return `<p><b>${esc(l.speaker || 'Narrator')}</b>${how ? ` <i>(${esc(how)})</i>` : ''}: ${esc(l.text)}</p>`; }).join('') || '<p class="dim">No lines yet.</p>'}
    ${i === n - 1 && script.punch ? `<div class="cap">${esc(script.punch.toUpperCase())}</div>` : ''}
  </div>`).join('');
}
$('cTitle').addEventListener('input', (e) => { script.title = e.target.value; renderBoard(); });
$('cPunch').addEventListener('input', (e) => { script.punch = e.target.value; renderBoard(); });
$('cFormat').addEventListener('input', (e) => { script.format = e.target.value; });
$('cRating').addEventListener('input', (e) => { script.rating = e.target.value; });
$('cVoice').addEventListener('input', (e) => { script.voice = e.target.value; });
$('cMood').addEventListener('input', (e) => { script.mood = e.target.value; });
$('cPhotos').addEventListener('click', (e) => {
  const c = e.target.closest('[data-photo]'); if (!c) return;
  const p = c.dataset.photo, has = script.photos.includes(p);
  if (!has && script.photos.length >= 3) { msg('cMsg', 'Three photos at most.', true); return; }
  script.photos = has ? script.photos.filter((x) => x !== p) : script.photos.concat(p);
  c.setAttribute('aria-pressed', has ? 'false' : 'true');
});
$('scenes').addEventListener('input', (e) => {
  const f = e.target.dataset.f, s = e.target.closest('[data-s]'); if (!f || !s) return;
  const sc = script.scenes[+s.dataset.s], l = e.target.closest('[data-l]');
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value;
  if (l) { const line = sc.lines[+l.dataset.l]; line[f] = v; if (['text', 'voice', 'style', 'speed', 'stress'].includes(f)) delete line.dur; } else sc[f] = v;
  renderBoard();
});
$('scenes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sx]'); if (!b) return;
  const i = +b.closest('[data-s]').dataset.s, sc = script.scenes[i];
  if (b.dataset.sx === 'hear') { hearLine(sc.lines[+b.closest('[data-l]').dataset.l], b); return; }
  if (b.dataset.sx === 'add-line') { if (sc.lines.length < LIMITS.lines) sc.lines.push(blankLine(sc.lines[sc.lines.length - 1]?.speaker || 'Narrator')); }
  else if (b.dataset.sx === 'del-line') sc.lines.splice(+b.closest('[data-l]').dataset.l, 1);
  else if (b.dataset.sx === 'del-scene') script.scenes.splice(i, 1);
  renderScriptForm();
});
$('addScene').onclick = () => { if (script.scenes.length >= LIMITS.scenes) { msg('cMsg', `${LIMITS.scenes} shots at most.`, true); return; } script.scenes.push(blankScene()); renderScriptForm(); };
$('cNew').onclick = () => { stopCut(); script = blankScript(); if (sbx && sbx.voices[0]) script.voice = sbx.voices[0].id; renderScriptForm(); msg('cMsg', ''); };
$('cSave').onclick = async () => {
  msg('cMsg', 'saving…');
  try {
    const r = await api('tvroom/sandbox/save', { type: 'script', id: script.id || undefined, title: script.title, format: script.format, rating: script.rating, voice: script.voice, mood: script.mood, punch: script.punch, photos: script.photos, scenes: script.scenes });
    script.id = r.draft.draft.id;
    msg('cMsg', r.warnings.length ? r.warnings.join(' ') : `Saved as a draft (${time(r.draft.draft.updated)}).`, r.warnings.length > 0);
    loadSandbox();
  } catch (e) { if (e.message !== 'auth') msg('cMsg', 'Not saved: ' + e.message, true); }
};

// Drafts
function renderDrafts() {
  const list = sbx ? sbx.drafts : [];
  $('drafts').innerHTML = list.length ? list.map((d) => {
    const m = d.draft, req = m.status === 'requested';
    const what = m.type === 'slide' ? 'SLIDE' : (d.format || 'commercial').toUpperCase();
    const status = req ? `sent to Sati ${dayTime(m.requestedAt)}${m.card ? ` · card ${esc(m.card)}` : ''}` : m.editedAfterSend ? `changed after it went to Sati · send again so she has the new version` : `draft · saved ${dayTime(m.updated)}`;
    return `<div class="draft"><span class="tag">${what}</span><span class="grow">${esc(d.title)}<br><span class="st ${req ? 'req' : ''}">${status}</span></span>
      <button type="button" data-dx="edit" data-id="${esc(m.id)}">Edit</button>
      <button type="button" data-dx="send" data-id="${esc(m.id)}" ${req ? 'disabled' : ''}>Send to Sati to make</button>
      <button type="button" class="warn" data-dx="del" data-id="${esc(m.id)}">Delete</button></div>`;
  }).join('') : '<p class="note">No drafts yet.</p>';
}
$('drafts').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-dx]'); if (!b || b.disabled) return;
  const d = sbx.drafts.find((x) => x.draft.id === b.dataset.id); if (!d) return;
  if (b.dataset.dx === 'edit') {
    if (d.draft.type === 'slide') {
      slideId = d.draft.id; $('sTpl').value = d.template; $('sTitle').value = d.title; $('sLine').value = d.line || ''; $('sPhoto').value = d.photo || '';
      renderSlidePreview(); msg('sMsg', 'Editing a saved draft.'); $('sTitle').focus();
    } else {
      script = { id: d.draft.id, title: d.title, format: d.format || 'commercial', rating: d.rating || 'family', voice: d.voice, mood: d.mood || 'jingle', punch: d.punch || '',
        photos: (d.photos || []).map((p) => p.split('/').pop().replace(/\.jpg$/, '')),
        scenes: d.scenes.map((sc, i) => ({ ...blankScene(), prompt: sc.prompt, motion: sc.motion || '', camera: sc.camera || 'in', video: !!sc.video, hold: sc.hold ?? 0.8, photo: sc.photo || '',
          lines: d.lines.filter((l) => l.scene === i + 1).map((l) => ({ ...blankLine(l.speaker || 'Narrator'), text: l.text, delivery: l.delivery || '', style: l.style || 'natural',
            pause: l.pause ?? 0, speed: l.speed ?? 1, stress: l.stress || '', voice: l.voice || '', ...(l.dur ? { dur: l.dur } : {}) })) })) };
      script.scenes.forEach((sc) => { if (!sc.lines.length) sc.lines.push(blankLine()); });
      stopCut();
      renderScriptForm(); msg('cMsg', 'Editing a saved draft.'); $('cTitle').focus();
    }
  } else if (b.dataset.dx === 'send') {
    if (!confirm(`Send "${d.title}" to Sati to make? It goes on her list as a card; nothing airs until you OK what she makes.`)) return;
    b.disabled = true;
    try { const r = await api('tvroom/sandbox/send', { id: d.draft.id }); alert(`Sent. Sati's card: ${r.card || '(written)'}.`); }
    catch (er) { if (er.message !== 'auth') alert(er.message); }
    loadSandbox();
  } else if (b.dataset.dx === 'del') {
    if (!confirm(`Delete the draft "${d.title}"?`)) return;
    try { await api('tvroom/sandbox/delete', { id: d.draft.id }); if (slideId === d.draft.id) slideId = null; if (script.id === d.draft.id) script.id = null; } catch (er) { if (er.message !== 'auth') alert(er.message); }
    loadSandbox();
  }
});

if (token) { load(); loadSandbox(); } else $('login').hidden = false;
setInterval(() => { if (!document.hidden && token && !busy && !drag && $('viewer').hidden) load(); }, 60000);

// ── The Studio's rough cut (12/4, his 2C 3A): each line read by its real designed voice with his direction (cached on
// the server), laid on the timeline with his pauses and holds; the shots play as rough pictures with their camera
// move, the title on the first and the last-screen words on the last, over a stand-in music bed. ──
const cut = { ctx: null, bufs: new Map(), nodes: [], timers: [], raf: 0, t0: 0, total: 0, busy: false };
const sayKey = (l) => JSON.stringify([l.voice || script.voice, l.text.trim(), l.style || 'natural', Number(l.speed) || 1, (l.stress || '').trim()]);
async function postAudio(pth, body) {
  const r = await fetch(pth, { method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 401) { $('login').hidden = false; throw new Error('auth'); }
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'HTTP ' + r.status); }
  return r.arrayBuffer();
}
const audioCtx = () => (cut.ctx ||= new AudioContext());
async function lineBuffer(l) {
  const k = sayKey(l);
  if (!cut.bufs.has(k)) {
    const ab = await postAudio('tvroom/studio/say', { voice: l.voice || script.voice, text: l.text, style: l.style, speed: l.speed, stress: l.stress });
    cut.bufs.set(k, await audioCtx().decodeAudioData(ab));
  }
  const buf = cut.bufs.get(k);
  l.dur = Math.round(buf.duration * 100) / 100;
  return buf;
}
async function hearLine(l, btn) {
  if (!l.text.trim()) return;
  btn.disabled = true; msg('rcMsg', 'Voicing that line…');
  try { const src = audioCtx().createBufferSource(); src.buffer = await lineBuffer(l); src.connect(cut.ctx.destination); await cut.ctx.resume(); src.start(); msg('rcMsg', `${l.dur} s`); renderBoard(); }
  catch (e) { if (e.message !== 'auth') msg('rcMsg', "That line didn't voice: " + e.message, true); }
  btn.disabled = false;
}
function renderTimeline(tl) {
  const box = $('tline'); if (!box) return;
  const total = Math.max(tl.total, 0.1);
  box.innerHTML = tl.scenes.map((t, i) => `<div class="tl-s${script.scenes[i].video ? ' key' : ''}" data-i="${i}" title="Shot ${i + 1}: ${t.seconds} s"><span>${i + 1}</span>${t.lines.map((x, j) => `<i data-j="${j}"></i>`).join('')}</div>`).join('')
    + `<div class="tl-head" id="tlHead"></div><div class="tl-total">${tl.total} s${tl.guessed ? ' · some lines guessed until you hear them' : ''}</div>`;
  tl.scenes.forEach((t, i) => {
    const el = box.querySelector(`[data-i="${i}"]`); el.style.width = (t.seconds / total * 100) + '%';
    t.lines.forEach((x, j) => { const m = el.querySelector(`[data-j="${j}"]`); m.style.left = ((x.at - t.start) / t.seconds * 100) + '%'; m.style.width = (x.seconds / t.seconds * 100) + '%'; });
  });
}
const MOVES = { in: ['scale(1)', 'scale(1.14)'], out: ['scale(1.14)', 'scale(1)'], left: ['scale(1.12) translateX(4%)', 'scale(1.12) translateX(-4%)'], right: ['scale(1.12) translateX(-4%)', 'scale(1.12) translateX(4%)'], still: ['scale(1)', 'scale(1)'] };
function showShot(i, t) {
  const sc = script.scenes[i], last = i === script.scenes.length - 1;
  $('stage').innerHTML = `<div class="st-pic">${sc.photo ? `<img src="${esc(fileUrl('photo', sc.photo))}" alt="">` : `<div class="st-card">${esc(sc.prompt || 'Shot ' + (i + 1))}${sc.motion ? `<small>↻ ${esc(sc.motion)}</small>` : ''}</div>`}</div>
    ${sc.video ? '<div class="st-badge">KEY SHOT · real video</div>' : ''}${i === 0 && script.title ? `<div class="st-cap top">${esc(script.title.toUpperCase())}</div>` : ''}
    ${last && script.punch ? `<div class="st-cap low">${esc(script.punch.toUpperCase())}</div>` : ''}<div class="st-sub" id="stSub"></div>`;
  $('stage').querySelector('.st-pic').animate((MOVES[sc.camera] || MOVES.in).map((transform) => ({ transform })), { duration: t.seconds * 1000, fill: 'forwards', easing: 'ease-in-out' });
}
function stopCut() {
  cut.timers.forEach(clearTimeout); cut.timers = []; cancelAnimationFrame(cut.raf);
  cut.nodes.forEach((n) => { try { n.stop(); } catch { /* not started */ } }); cut.nodes = [];
  const h = $('tlHead'); if (h) h.style.left = '0';
  $('rcStop').disabled = true; $('rcPlay').disabled = false;
}
async function roughCut() {
  if (cut.busy) return;
  stopCut();
  const said = script.scenes.flatMap((sc) => sc.lines).filter((l) => l.text.trim());
  if (!said.length) { msg('rcMsg', 'Write a line first.', true); return; }
  if (!script.voice) { msg('rcMsg', 'Pick a voice first.', true); return; }
  cut.busy = true; $('rcPlay').disabled = true;
  try {
    const ctx = audioCtx(); await ctx.resume();
    for (let k = 0; k < said.length; k++) { if (!cut.bufs.has(sayKey(said[k]))) msg('rcMsg', `Voicing line ${k + 1} of ${said.length}…`); await lineBuffer(said[k]); }
    const tl = timeline(script.scenes); renderBoard();
    if (tl.total > LIMITS.total) { msg('rcMsg', `That runs ${tl.total} seconds; keep it under ${LIMITS.total}.`, true); return; }
    let music = null;
    if ($('rcMusic').checked && script.mood !== 'none') { const k = 'music:' + Math.ceil(tl.total + 1); if (!cut.bufs.has(k)) cut.bufs.set(k, await ctx.decodeAudioData(await postAudio('tvroom/studio/music', { seconds: Math.ceil(tl.total + 1) }))); music = cut.bufs.get(k); }
    const t0 = ctx.currentTime + 0.25; cut.t0 = t0; cut.total = tl.total;
    if (music) { const g = ctx.createGain(); g.gain.value = 0.14; g.connect(ctx.destination); const m = ctx.createBufferSource(); m.buffer = music; m.connect(g); m.start(t0); m.stop(t0 + tl.total); cut.nodes.push(m); }
    let k = 0;
    tl.scenes.forEach((t, i) => {
      cut.timers.push(setTimeout(() => showShot(i, t), 250 + t.start * 1000));
      script.scenes[i].lines.filter((l) => l.text.trim()).forEach((l, j) => {
        const src = ctx.createBufferSource(); src.buffer = cut.bufs.get(sayKey(said[k++])); src.connect(ctx.destination); src.start(t0 + t.lines[j].at); cut.nodes.push(src);
        cut.timers.push(setTimeout(() => { const s = $('stSub'); if (s) s.innerHTML = `<b>${esc(l.speaker || 'Narrator')}</b> ${esc(l.text)}`; }, 250 + t.lines[j].at * 1000));
        cut.timers.push(setTimeout(() => { const s = $('stSub'); if (s) s.textContent = ''; }, 250 + (t.lines[j].at + t.lines[j].seconds) * 1000));
      });
    });
    cut.timers.push(setTimeout(() => { stopCut(); msg('rcMsg', `That's the cut: ${tl.total} s.`); }, 250 + tl.total * 1000 + 300));
    const tick = () => { const h = $('tlHead'); if (h) h.style.left = Math.min(100, Math.max(0, (cut.ctx.currentTime - cut.t0) / cut.total * 100)) + '%'; cut.raf = requestAnimationFrame(tick); };
    cut.raf = requestAnimationFrame(tick);
    $('rcStop').disabled = false;
    msg('rcMsg', `Playing ${tl.total} s.`);
  } catch (e) { if (e.message !== 'auth') msg('rcMsg', "The rough cut stopped: " + e.message, true); stopCut(); }
  finally { cut.busy = false; if ($('rcStop').disabled) $('rcPlay').disabled = false; }
}
$('rcPlay').onclick = roughCut;
$('rcStop').onclick = () => { stopCut(); msg('rcMsg', 'Stopped.'); };

// ── The Quality Lab (12/4, his 1D step C): a scorecard per cut, the old cut beside the new, and his notes going to
// Sati with the remake or into a Studio draft. Server: server/tv-lab.js. ──
let labSt = null, labName = null, labPick = {};
const cutUrl = (name, cut) => `tvroom/lab/cut/${encodeURIComponent(name)}/${encodeURIComponent(cut)}.mp4?t=${encodeURIComponent(token)}`;
const cutWhen = (cut) => { const ms = Number(String(cut).slice(1, 14)); return ms ? dayTime(new Date(ms).toISOString()) : ''; };
const avg = (sc) => { const v = Object.values(sc || {}); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
async function loadLab() {
  if (!token) return;
  try { labSt = await api('tvroom/lab'); renderLab(); } catch (e) { if (e.message !== 'auth') msg('labMsg', "couldn't load the lab: " + e.message, true); }
}
function renderLab() {
  const items = labSt.items.slice().sort((a, b) => (a.scoredThisCut - b.scoredThisCut) || a.title.localeCompare(b.title));
  $('labList').innerHTML = items.map((it) => {
    const a = it.last ? avg(it.last.scores) : null;
    const tag = !it.last ? '<span class="dim">not scored yet</span>' : it.scoredThisCut ? `★ ${a ?? '—'}` : `<span class="newcut">new cut since your ★ ${a ?? '—'}</span>`;
    return `<button type="button" class="lab-item${it.name === labName ? ' on' : ''}" data-lab="${esc(it.name)}"><b>${esc(it.title)}</b><small>${esc(it.format)} · ${tag}</small></button>`;
  }).join('') || '<p class="note">No commercials or skits yet.</p>';
  if (labName) openLab(labName, true);
}
function openLab(name, keep) {
  const it = labSt.items.find((x) => x.name === name); if (!it) { $('labPanel').hidden = true; labName = null; return; }
  const changed = labName !== name; labName = name;
  document.querySelectorAll('.lab-item').forEach((b) => b.classList.toggle('on', b.dataset.lab === name));
  $('labPanel').hidden = false; $('labTitle').textContent = it.title.toUpperCase();
  if (changed || !keep) { $('labA').src = fileUrl('commercial', name); labPick = {}; $('labNotes').value = ''; msg('labMsg', ''); }
  const older = it.cuts.filter((c) => c !== it.cut);
  const scoreOf = (cut) => { const c = it.cards.find((x) => x.cut === cut); return c ? ` · ★ ${avg(c.scores) ?? '—'}` : ''; };
  const prev = $('labCut').value;
  // A remake under its own name lists its original first (12/5: "compare it with the original").
  const o = it.origin, opts = [];
  if (o) {
    o.cuts.forEach((c) => opts.push({ v: `o:${c.cut}`, label: `Original: ${cutWhen(c.cut)}${c.scores ? ` · ★ ${avg(c.scores) ?? '—'}` : ''}`, url: cutUrl(o.name, c.cut) }));
    if (o.live && !o.cuts.length) opts.push({ v: 'o:live', label: 'Original (as it is now)', url: fileUrl('commercial', o.name) });
  }
  older.forEach((c) => opts.push({ v: `s:${c}`, label: `${cutWhen(c)}${scoreOf(c)}`, url: cutUrl(name, c) }));
  $('labCut').innerHTML = opts.length ? opts.map((x) => `<option value="${esc(x.v)}">${esc(x.label)}</option>`).join('') : '<option value="">No earlier cut kept yet</option>';
  if (opts.some((x) => x.v === prev)) $('labCut').value = prev;
  const want = opts.find((x) => x.v === $('labCut').value)?.url || '';
  if ((changed || !keep) || $('labB').dataset.src !== want) { $('labB').dataset.src = want; if (want) $('labB').src = want; else $('labB').removeAttribute('src'); }
  $('labB').muted = $('labMuteB').checked;
  $('labMarks').innerHTML = labSt.marks.map((m) => `<div class="mark"><span class="mn">${esc(m.name)}<small>${esc(m.hint)}</small></span>
    ${[1, 2, 3, 4, 5].map((v) => `<button type="button" class="star" data-mark="${m.id}" data-v="${v}" aria-pressed="${labPick[m.id] >= v ? 'true' : 'false'}" aria-label="${esc(m.name)} ${v} of 5">★</button>`).join('')}</div>`).join('');
  $('labCards').innerHTML = it.cards.length ? it.cards.map((c) => `<div class="lab-card"><span class="grow"><b>${esc(dayTime(c.at))}</b>${c.cut === it.cut ? ' · this cut' : ` · cut of ${esc(cutWhen(c.cut))}`}<br>
    ${labSt.marks.filter((m) => c.scores[m.id]).map((m) => `${esc(m.name)} ${'★'.repeat(c.scores[m.id])}${'☆'.repeat(5 - c.scores[m.id])}`).join(' · ')}
    ${c.notes ? `<br><i>${esc(c.notes)}</i>` : ''}</span><span class="st ${c.sentAt ? 'req' : ''}">${c.sentAt ? `sent to Sati ${esc(dayTime(c.sentAt))}` : ''}</span></div>`).join('') : '<p class="note">No scorecards yet.</p>';
  $('labStudio').disabled = !it.hasSpec;
  $('labRemake').disabled = !it.last || !!it.last.sentAt;
}
$('labList').addEventListener('click', (e) => { const b = e.target.closest('[data-lab]'); if (b) { openLab(b.dataset.lab); $('labPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
$('labCut').onchange = () => openLab(labName, true);
$('labMuteB').onchange = () => { $('labB').muted = $('labMuteB').checked; };
$('labMarks').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mark]'); if (!b) return;
  const id = b.dataset.mark, v = +b.dataset.v; labPick[id] = labPick[id] === v ? undefined : v;
  document.querySelectorAll(`[data-mark="${id}"]`).forEach((x) => x.setAttribute('aria-pressed', labPick[id] >= +x.dataset.v ? 'true' : 'false'));
});
$('labBoth').onclick = () => { for (const v of [$('labA'), $('labB')]) { if (!v.getAttribute('src')) continue; v.currentTime = 0; v.play().catch(() => {}); } };
$('labStop').onclick = () => { for (const v of [$('labA'), $('labB')]) v.pause(); };
$('labSave').onclick = async () => {
  msg('labMsg', 'saving…');
  try { labSt = await api('tvroom/lab/score', { name: labName, scores: labPick, notes: $('labNotes').value }); labPick = {}; $('labNotes').value = ''; renderLab(); msg('labMsg', 'Saved, and this cut is kept for side by side.'); }
  catch (e) { if (e.message !== 'auth') msg('labMsg', 'Not saved: ' + e.message, true); }
};
$('labRemake').onclick = async () => {
  const it = labSt.items.find((x) => x.name === labName);
  if (!confirm(`Send your newest scorecard for "${it.title}" to Sati to remake? It goes on her list as a card; nothing airs until you OK the new cut.`)) return;
  try { const r = await api('tvroom/lab/remake', { name: labName }); msg('labMsg', `Sent. Sati's card: ${r.card || '(written)'}.`); loadLab(); }
  catch (e) { if (e.message !== 'auth') msg('labMsg', e.message, true); }
};
$('labStudio').onclick = async () => {
  try {
    const r = await api('tvroom/lab/studio', { name: labName });
    await loadSandbox();
    goRoom('sandbox');
    const ed = document.querySelector(`[data-dx="edit"][data-id="${r.draft.draft.id}"]`); if (ed) ed.click();
    msg('cMsg', `Opened from the Lab as a new draft${r.warnings.length ? ': ' + r.warnings.join(' ') : ''}. Shots open as stills with a camera move; tick "Key shot" where real video earns its keep.`, r.warnings.length > 0);
    $('cTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { if (e.message !== 'auth') msg('labMsg', e.message, true); }
};

// ── The Director tab (12/4, his 1A 2A 3A 4A): the Merovingian's page in a frame, his newest storyboard beside it
// (refreshed every few seconds while the tab is open), and his self with an undo on every change. ──
let dirTimer = 0, dirSeen = '', dirSelfAt = '';
function dirStart() {
  if (!token) return;
  if ($('dirFrame').getAttribute('src') === 'about:blank') $('dirFrame').src = 'merovingian.html';
  dirPoll(); clearInterval(dirTimer);
  dirTimer = setInterval(() => { if (tab === 'director' && !document.hidden) dirPoll(); }, 4000);
}
async function dirPoll() {
  try {
    sbx = await api('tvroom/sandbox');
    const his = sbx.drafts.filter((d) => d.draft.type === 'script' && d.draft.by === 'merovingian');
    const keep = $('dirPick').value;
    const stamp = his.map((d) => d.draft.id + d.draft.updated).join('|');
    if (stamp !== dirSeen) {
      // A new draft of his jumps to the front; otherwise stay on the one Horace picked.
      const newest = his[0] && !dirSeen.includes(his[0].draft.id) ? his[0].draft.id : keep;
      dirSeen = stamp;
      $('dirPick').innerHTML = his.length ? his.map((d) => `<option value="${esc(d.draft.id)}">${esc(d.title)} · ${d.rating === 'mature' ? 'R' : 'family'} · ${esc(String(d.seconds || '?'))} s</option>`).join('') : '<option value="">No storyboards from him yet</option>';
      if (his.some((d) => d.draft.id === newest)) $('dirPick').value = newest;
      dirRender();
    }
    const self = await api('tvroom/director/self');
    const sAt = JSON.stringify(self.log.length ? self.log[self.log.length - 1] : null) + self.persona;
    if (sAt !== dirSelfAt) { dirSelfAt = sAt; dirSelfRender(self); }
  } catch (e) { if (e.message !== 'auth') msg('dirMsg', "couldn't refresh: " + e.message, true); }
}
function dirRender() {
  const d = sbx && sbx.drafts.find((x) => x.draft.id === $('dirPick').value);
  if (!d) { $('dirBoard').innerHTML = '<p class="note">Nothing yet. Tell him what you want to make.</p>'; return; }
  const n = d.scenes.length;
  $('dirBoard').innerHTML = `<p class="dim">${d.rating === 'mature' ? '<span class="rtag">R</span> your PC only · ' : ''}${esc(d.format || 'commercial')} · ${esc(String(d.seconds || '?'))} s · ${n} shot${n === 1 ? '' : 's'} · voice ${esc(d.voice)} · saved ${esc(time(d.draft.updated))}</p>` + d.scenes.map((sc, i) => `<div class="sb">
    ${i === 0 && d.title ? `<div class="cap">${esc(d.title)}</div>` : ''}
    <div class="pic">🎞 ${esc(sc.prompt)}${sc.motion ? `<br><i>↻ ${esc(sc.motion)}</i>` : ''}<br><i>${esc((CAMERAS.find((c) => c.id === sc.camera) || CAMERAS[0]).name)}${sc.video ? ' · KEY SHOT, real video' : ''} · ${esc(String(sc.seconds || '?'))} s</i></div>
    ${d.lines.filter((l) => l.scene === i + 1).map((l) => { const st = STYLES.find((x) => x.id === l.style); const how = [st && st.id !== 'natural' ? st.name.toLowerCase() : '', Number(l.pause) ? `pause ${l.pause} s` : '', l.stress ? `stress “${l.stress}”` : '', l.delivery].filter(Boolean).join(', ');
      return `<p><b>${esc(l.speaker || 'Narrator')}</b>${how ? ` <i>(${esc(how)})</i>` : ''}: ${esc(l.text)}</p>`; }).join('')}
    ${i === n - 1 && d.punch ? `<div class="cap">${esc(d.punch)}</div>` : ''}</div>`).join('');
}
function dirSelfRender(self) {
  const log = self.log.map((e, i) => ({ e, i })).reverse().slice(0, 30);
  $('dirSelf').innerHTML = `<p><b>How he is these days:</b> ${esc(self.persona)}</p>
    ${self.taste.length ? `<p><b>What he's learned of your taste:</b></p><ul>${self.taste.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="dim">He hasn\'t learned your taste yet.</p>'}
    ${log.length ? `<p><b>Changes</b></p>${log.map(({ e, i }) => `<div class="lab-card"><span class="grow"><b>${esc(dayTime(e.at))}</b> · ${esc(e.field === 'persona' ? 'how he is' : 'your taste')}${e.by === 'horace' ? ' · your undo' : ''}<br><i>${esc(e.why)}</i></span>${e.undone || e.by === 'horace' ? `<span class="st">${e.undone ? 'undone' : ''}</span>` : `<button type="button" class="warn" data-undo="${i}">Undo</button>`}</div>`).join('')}` : ''}`;
}
$('dirPick').onchange = dirRender;
$('dirSelf').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-undo]'); if (!b) return;
  if (!confirm('Undo this change to the Merovingian? He won\'t put it back.')) return;
  try { dirSelfRender(await api('tvroom/director/undo', { i: +b.dataset.undo })); dirSelfAt = ''; } catch (er) { if (er.message !== 'auth') msg('dirMsg', er.message, true); }
});
$('dirOpen').onclick = async () => {
  const id = $('dirPick').value; if (!id) return;
  await loadSandbox();
  goRoom('sandbox');
  const ed = document.querySelector(`[data-dx="edit"][data-id="${id}"]`); if (ed) ed.click();
  $('cTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// ── Sati's queue (12/5, his "yes with a progress bar, suggestions and her feedback"): her cards, each render's real
// progress (commercial.py writes it), her own notes back, and suggestions. Read-only; it refreshes while the room is open. ──
let satiQ = null, satiTimer = 0;
const KIND_TAG = { make: 'Make', remake: 'Remake', slide: 'Slide', other: 'Card' };
const STEPS = [['waiting', 'Sent'], ['working', 'Picked up'], ['making', 'Making'], ['ready', 'Ready for your OK']];
function stepIndex(c) { return { waiting: 0, working: c.progress ? 2 : 1, stalled: 2, stuck: c.progress ? 2 : 1, made: 3, ready: 3, done: 4 }[c.stage] ?? 0; }
async function satiLoad() {
  if (!token) return;
  try { satiQ = await api('tvroom/sati'); satiRender(); } catch (e) { if (e.message !== 'auth') msg('satiMsg', "couldn't read her queue: " + e.message, true); }
}
function satiCard(c) {
  const at = stepIndex(c), left = c.eta ? Math.max(1, Math.round((new Date(c.eta) - Date.now()) / 60000)) : null;
  const her = c.her && (c.her.note || c.her.suggestions.length) ? `<div class="her"><b>Sati says</b>${c.her.updated ? ` <span class="dim">${esc(dayTime(c.her.updated))}</span>` : ''}
      ${c.her.note ? `<p>${esc(c.her.note)}</p>` : ''}${c.her.suggestions.length ? `<ul>${c.her.suggestions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : '';
  const inLib = c.render && st?.library?.commercial?.some((x) => x.name === c.render);
  return `<div class="scard st-${esc(c.stage)}">
    <div class="sc-h"><span class="ktag k-${esc(c.kind)}">${esc(KIND_TAG[c.kind] || 'Card')}</span>${c.mature ? '<span class="rtag">R</span>' : ''}<b>${esc(c.title.replace(/^(Remake|TV \w+):\s*/i, ''))}</b><span class="dim">sent ${esc(dayTime(c.sent))}</span></div>
    <ol class="steps">${STEPS.map(([, n], i) => `<li class="${i < at ? 'did' : i === at ? 'now' : ''}">${esc(n)}</li>`).join('')}</ol>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${c.pct}"><i data-pct="${c.pct}"></i></div>
    <div class="sc-l"><span>${esc(c.label)}</span><span>${c.pct}%${left ? ` · about ${left} min left (≈${esc(time(c.eta))})` : ''}</span></div>
    ${her}
    ${c.result ? `<p class="dim">Card result: ${esc(c.result)}</p>` : ''}
    <div class="row">${c.draft ? `<button type="button" data-sati="draft" data-id="${esc(c.draft)}">Open the draft in Studio</button>` : ''}${inLib ? `<button type="button" class="vbtn" data-act="vtv-play" data-kind="commercial" data-name="${esc(c.render)}">▶ TV</button>` : ''}${c.stage === 'ready' ? '<button type="button" data-sati="onair">OK it in On Air</button>' : ''}${c.stage === 'waiting' || c.stage === 'stuck' || c.stage === 'stalled' ? '<button type="button" class="ghost" data-sati="copy">Copy "check your inbox"</button>' : ''}</div>
    <details class="ask"><summary>What she was asked</summary><p>${esc(c.ask)}</p></details>
  </div>`;
}
function satiRender() {
  const q = satiQ; if (!q) return;
  const live = q.cards.filter((c) => c.stage !== 'done'), done = q.cards.filter((c) => c.stage === 'done').slice(0, 15);
  $('navSati').textContent = live.length || ''; $('navSati').classList.toggle('hot', live.some((c) => c.stage === 'ready' || c.stage === 'stuck' || c.stage === 'stalled'));
  $('satiSession').textContent = q.session;
  $('satiGpu').innerHTML = q.gpu.free ? '<b class="ok">●</b> Graphics card free' : `<b class="busy">●</b> Graphics card busy: ${esc(q.gpu.who)} until ${esc(time(q.gpu.until))}`;
  $('satiSug').innerHTML = q.suggestions.map((x) => `<li><i>${esc(x.icon)}</i><span>${esc(x.text)}</span>${x.act === 'copy' ? '<button type="button" class="ghost" data-sati="copy">Copy</button>' : x.act === 'onair' ? '<button type="button" data-sati="onair">On Air</button>' : ''}</li>`).join('');
  $('satiCards').innerHTML = live.length ? live.map(satiCard).join('') : '<p class="note">Nothing in the works. Send her something from the Director, the Studio or the Quality Lab.</p>';
  $('satiDone').innerHTML = done.map(satiCard).join(''); $('satiDoneN').textContent = done.length ? `(${done.length})` : '';
  // Widths set from script: the page's security rules block inline style attributes.
  document.querySelectorAll('#tab-sati .bar i[data-pct]').forEach((i) => { i.style.width = `${i.dataset.pct}%`; });
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* older path below */ }
  const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove(); return ok;
}
$('satiCopy').onclick = async () => { msg('satiMsg', (await copyText(satiQ?.phrase || "Check your inbox and make what's waiting.")) ? `Copied. Paste it into her "${satiQ?.session || 'Kitchen TV'}" session in Claude.` : 'Copy didn\'t work; type it in her session.'); };
$('tab-sati').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-sati]'); if (!b) return;
  if (b.dataset.sati === 'copy') $('satiCopy').click();
  else if (b.dataset.sati === 'onair') goRoom('onair');
  else if (b.dataset.sati === 'draft') {
    await loadSandbox(); goRoom('sandbox');
    const ed = document.querySelector(`[data-dx="edit"][data-id="${b.dataset.id}"]`); if (ed) ed.click(); else msg('cMsg', 'That draft is gone from the Studio.', true);
    $('cTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});
// Every 8 s while the room is open, every minute otherwise (for the sidebar's count).
satiTimer = setInterval(() => { if (!document.hidden && (tab === 'sati' || Date.now() % 60000 < 8000)) satiLoad(); }, 8000);

// ── Virtual TV (12/4, Horace's 1D): tv.html?preview=1 in a frame, driven by messages. It plays the same deck as the
// kitchen TV but never reports a position, never speaks and keeps its sound on this PC, so nothing here changes the
// real TV. "▶ TV" on any slide, photo or commercial plays it now, even if it's off or waiting for his OK. ──
let vtv = { held: false, muted: false };
const vtvFrame = $('vtv');
function vtvSend(m) { try { vtvFrame.contentWindow.postMessage(m, location.origin); } catch { /* not loaded yet */ } }
function vtvFit() { const w = vtvFrame.parentElement.clientWidth; vtvFrame.style.transform = `scale(${w / 1920})`; }
new ResizeObserver(vtvFit).observe(vtvFrame.parentElement); vtvFit();
function vtvStart() { if (token && vtvFrame.getAttribute('src') === 'about:blank') vtvFrame.src = 'tv.html?preview=1'; }
function vtvLabel(m) {
  if (!m.key) return '';
  const lib = st?.library || {};
  if (m.kind === 'info') return (lib.info || []).find((c) => c.key === m.key || c.key === 'info:' + m.key)?.label || m.key;
  if (m.kind === 'commercial') return (lib.commercial || []).find((c) => c.name === m.name)?.title || m.name;
  if (m.kind === 'live') return m.name + ' (plays live on the kitchen TV only)';
  return m.name;
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== vtvFrame.contentWindow || e.data?.type !== 'vtv') return;
  const m = e.data; vtv = m;
  const at = new Date(m.at);
  $('vtvStatus').innerHTML = m.n ? `<b>${esc(KIND_NAME[m.kind] || m.kind || '…')}</b> · ${esc(vtvLabel(m))}${m.oneoff ? ' <span class="dim">(played from the library)</span>' : ''}<br>`
    + `${m.oneoff ? 'one-off' : `${m.idx + 1} of ${m.n}`} · pass ${m.pass + 1} · ${esc(at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}${m.held ? ' · <b>held</b>' : ''}${m.muted ? ' · muted' : ''}` : 'nothing to show yet';
  const h = $('vtvHold'); h.textContent = m.held ? '▶ Go' : '⏸ Hold'; h.classList.toggle('on', !!m.held);
  const ph = document.querySelector('.pipHold'); ph.textContent = m.held ? '▶' : '⏸'; ph.classList.toggle('on', !!m.held);
});
function vtvAct(act, b) {
  if (act === 'vtv-prev') vtvSend({ cmd: 'prev' });
  else if (act === 'vtv-next') vtvSend({ cmd: 'next' });
  else if (act === 'vtv-hold') vtvSend({ cmd: 'hold', on: !vtv.held });
  else if (act === 'vtv-skip') vtvSend({ cmd: 'skip', passes: 1 });
  else if (act === 'vtv-sync') {
    const p = st?.position;
    if (p) vtvSend({ cmd: 'sync', idx: p.idx, pass: p.pass });
    else $('vtvStatus').textContent = "The kitchen TV hasn't checked in lately, so there's nothing to match. Is it on?";
  } else if (act === 'vtv-play') {
    vtvSend({ cmd: 'play', kind: b.dataset.kind, name: b.dataset.name });
    if (tab === 'onair') $('vtvPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    else pipOff(false); // the corner screen plays it, and comes back if it was tucked away
  }
}
$('vtvTime').onchange = () => {
  const h = $('vtvTime').value;
  if (!h) { vtvSend({ cmd: 'time', at: null }); return; }
  const d = new Date(); d.setHours(Number(h), 0, 0, 0);
  vtvSend({ cmd: 'time', at: d.toISOString() });
};
$('vtvMute').onchange = () => vtvSound();
vtvFrame.addEventListener('load', () => { vtvSound(); if ($('vtvTime').value) $('vtvTime').onchange(); });
vtvStart();
try { if (localStorage.getItem('tvroom.pipOff')) document.body.classList.add('pip-off'); } catch { /* */ }
goRoom((() => { try { return localStorage.getItem('tvroom.room') || 'onair'; } catch { return 'onair'; } })());
satiLoad();
