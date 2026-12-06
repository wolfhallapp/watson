// The Voice Booth (12/6/2026): one line at a time with its direction, a record button, and every take saved to
// ~/.oracle-private/voices/lh as 16-bit mono WAV (made here, so no converter is needed). Space records and stops; arrows move.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let token = ''; try { token = JSON.parse(localStorage.getItem('watson.token') || '""'); } catch {}
const hash = new URLSearchParams(location.hash.slice(1)).get('token'); if (hash) { token = hash; localStorage.setItem('watson.token', JSON.stringify(token)); history.replaceState(null, '', location.pathname); }
async function api(p, opt = {}) {
  const r = await fetch(p, { ...opt, headers: { Authorization: 'Bearer ' + token, ...(opt.headers || {}) } });
  if (r.status === 401) { $('login').hidden = false; throw new Error('auth'); }
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  return d;
}
const post = (p, body) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
$('lf').onsubmit = (e) => { e.preventDefault(); token = $('tok').value.trim(); localStorage.setItem('watson.token', JSON.stringify(token)); $('login').hidden = true; load(); };
const sync = (text, err) => { $('sync').textContent = text; $('sync').classList.toggle('err', !!err); };

let S = null, lines = [], at = 0;
const POS = 'booth.pos';

async function load() {
  sync('reading…');
  try {
    S = await api('/booth/script');
    if (!S.script) { $('title').textContent = 'No voice script yet. Save a "...-voice-scripts.md" file to the Desktop and press Refresh.'; sync(''); return; }
    $('title').textContent = S.script.title + (S.script.files.length > 1 ? ` (+${S.script.files.length - 1} more)` : '');
    $('folder').textContent = `Takes are saved privately in ${S.folder} (never in git).`;
    lines = [];
    for (const c of S.script.characters) for (const l of c.lines) lines.push({ ...l, c });
    const saved = localStorage.getItem(POS);
    const i = lines.findIndex((l) => l.id === saved);
    at = i >= 0 ? i : Math.min(at, lines.length - 1);
    sync('');
    cast(); show();
  } catch (e) { if (e.message !== 'auth') sync('could not read: ' + e.message, true); }
}

const takesOf = (id) => (S.takes[id] || []);
function cast() {
  let done = 0;
  $('cast').innerHTML = S.script.characters.map((c) => {
    const n = c.lines.filter((l) => takesOf(l.id).some((t) => !t.bad)).length; done += n;
    return `<div class="ch"><div class="cn"><span>${esc(c.name)}</span><span class="dim">${n}/${c.lines.length}</span></div>${c.lines.map((l) => {
      const tk = takesOf(l.id), cls = tk.some((t) => t.keep) ? 'kept' : tk.some((t) => !t.bad) ? 'has' : '';
      return `<button class="ln ${cls} ${lines[at] && lines[at].id === l.id ? 'on' : ''}" data-id="${esc(l.id)}"><span class="d"></span><span class="t">${esc(l.text)}</span></button>`;
    }).join('')}</div>`;
  }).join('');
  $('done').textContent = `${done}/${lines.length} recorded`;
  for (const b of $('cast').querySelectorAll('.ln')) b.onclick = () => go(lines.findIndex((l) => l.id === b.dataset.id));
}

function show() {
  const l = lines[at]; if (!l) return;
  localStorage.setItem(POS, l.id);
  $('cname').textContent = l.c.name;
  $('cdesc').textContent = l.c.desc ? `(${l.c.desc})` : '';
  $('cnotes').textContent = l.c.notes.join(' ');
  $('lnum').textContent = l.kind === 'sound' ? `SOUND · ${l.num}` : l.num.toUpperCase();
  $('lpos').textContent = `· ${at + 1} of ${lines.length} · file lh-${l.id}-tN.wav`;
  $('ldir').textContent = l.dir ? `(${l.dir})` : '';
  $('ltext').textContent = l.kind === 'line' ? `“${l.text}”` : l.text;
  $('cchoices').textContent = l.c.choices || 'None for this one.';
  $('note').value = S.notes[l.id] || '';
  takes();
  for (const b of $('cast').querySelectorAll('.ln')) b.classList.toggle('on', b.dataset.id === l.id);
  const on = $('cast').querySelector('.ln.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}

function takes() {
  const l = lines[at], tk = takesOf(l.id);
  $('tcount').textContent = tk.length ? `${tk.length} so far (3 suggested)` : '(none yet)';
  $('takes').innerHTML = tk.map((t) => `<div class="tk ${t.keep ? 'keep' : ''} ${t.bad ? 'bad' : ''}"><b>Take ${t.n}</b><span class="dim">${t.seconds ?? '?'} s</span>
    <audio controls preload="none" src="/booth/audio/${esc(t.file)}?t=${encodeURIComponent(token)}"></audio>
    <button data-f="${esc(t.file)}" data-k="keep" class="${t.keep ? 'on' : ''}" title="The one to use">★ Keeper</button>
    <button data-f="${esc(t.file)}" data-k="bad" class="${t.bad ? 'on' : ''}" title="Mark it bad (it stays on disk)">✕ Bad</button></div>`).join('') || '<p class="dim">Press record when you\'re ready.</p>';
  for (const b of $('takes').querySelectorAll('button')) b.onclick = async () => {
    const t = tk.find((x) => x.file === b.dataset.f);
    try { S.takes = (await post('/booth/mark', { file: t.file, [b.dataset.k]: !t[b.dataset.k] })).takes; takes(); cast(); }
    catch (e) { sync(e.message, true); }
  };
}

function go(i) { if (rec) return; if (i < 0 || i >= lines.length) return; at = i; show(); }
$('prev').onclick = () => go(at - 1);
$('next').onclick = () => go(at + 1);
$('refresh').onclick = load;

let noteTimer = null;
$('note').oninput = () => {
  const id = lines[at].id, text = $('note').value;
  S.notes[id] = text; clearTimeout(noteTimer);
  noteTimer = setTimeout(() => post('/booth/note', { id, text }).then(() => sync('note saved'), (e) => sync(e.message, true)), 700);
};

// ---- Recording: raw samples from the mic, written out as a WAV file ----
let rec = null;
async function mics() {
  try {
    const ds = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    const cur = $('mic').value || localStorage.getItem('booth.mic') || '';
    $('mic').innerHTML = '<option value="">Default</option>' + ds.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Microphone')}</option>`).join('');
    $('mic').value = ds.some((d) => d.deviceId === cur) ? cur : '';
  } catch {}
}
$('mic').onchange = () => localStorage.setItem('booth.mic', $('mic').value);

async function start() {
  const id = $('mic').value;
  // Clean audio for a voice changer: no echo cancelling, noise gate or auto volume.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  node.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0); chunks.push(new Float32Array(d));
    let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    $('level').style.width = Math.min(100, peak * 100) + '%';
    $('level').classList.toggle('clip', peak > 0.98);
  };
  src.connect(node); node.connect(ctx.destination);
  const t0 = performance.now();
  const tick = setInterval(() => { $('timer').textContent = ((performance.now() - t0) / 1000).toFixed(1) + ' s'; }, 100);
  rec = { stream, ctx, node, src, chunks, tick, id: lines[at].id, peak: 0 };
  $('recbtn').classList.add('on'); $('recbtn').querySelector('span').textContent = 'STOP';
  $('hint').textContent = 'Recording… space or the button to stop.';
  mics();
}

async function stop() {
  const r = rec; rec = null;
  clearInterval(r.tick);
  r.node.disconnect(); r.src.disconnect(); r.stream.getTracks().forEach((t) => t.stop());
  const rate = r.ctx.sampleRate; await r.ctx.close();
  $('recbtn').classList.remove('on'); $('recbtn').querySelector('span').textContent = 'REC'; $('level').style.width = '0';
  const wav = toWav(r.chunks, rate);
  if (wav.byteLength < 44 + rate * 0.3 * 2) { $('hint').textContent = 'Too short, not saved.'; return; }
  $('hint').textContent = 'Saving…';
  try {
    const d = await api('/booth/take?id=' + encodeURIComponent(r.id), { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
    S.takes = d.takes; takes(); cast();
    $('hint').textContent = `Saved ${d.file}. Space for another take, → for the next line.`;
  } catch (e) { $('hint').textContent = 'Could not save: ' + e.message; }
}

function toWav(chunks, rate) {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) { const s = Math.max(-1, Math.min(1, c[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return buf;
}

$('recbtn').onclick = () => (rec ? stop() : start().catch((e) => { $('hint').textContent = 'Microphone: ' + e.message; }));
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); $('recbtn').click(); }
  else if (e.key === 'ArrowRight') go(at + 1);
  else if (e.key === 'ArrowLeft') go(at - 1);
});

mics(); load();
