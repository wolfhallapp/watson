// Face lab page (Oracle front door, step 1). Talks to server/facelab.js; the token rides in the URL hash (#k=...).
import { TalkingHead } from 'talkinghead';

const $ = (id) => document.getElementById(id);
const key = new URLSearchParams(location.hash.slice(1)).get('k') || '';
const LINES = [
  '[warm] Good evening, Horace. I wondered when you\'d wander in.',
  '[amused] Now, sugar, you know I already saw that coming.',
  '[serious] Keymaster says the Pool is steady, but Friday will be tight.',
  '[warm] Sit down a minute. The kettle\'s on, and the crew is working.',
  '[concerned] You sound tired, honey. When did you last eat something?',
  '[delighted] Oh, the girls are going to love this. Well done.',
  '[whisper] Between you and me, Jake has a surprise brewing.',
  '[serious] Tank says the graphics card is busy. I\'ll keep my face simple for a bit.',
  '[amused] Five fine fellows fixed five old fences by the river.',
  '[warm] Peter picked a peck of peppers, and Mabel made muffins for Monday.',
];
const log = { turns: [] };
window.lab = { log };
let head, ws, cur = null, firstPlayed = false, faceUp = false, stillMode = false;
// Clips play one after another through this chain, so a takeover and later phrases keep their order.
let playChain = Promise.resolve();
const queueClip = (m) => { playChain = playChain.then(() => playClip(m)).catch((e) => status('Problem: ' + e.message)); return playChain; };
window.lab.takeovers = [];
const note = (what, data) => { try { ws?.send(JSON.stringify({ type: 'lab-note', what, data })); } catch { /* */ } };
// Her presence face (OracleFace, stage 3): when it is up the PC window speaks; this page stays silent, captions only.
function setFace(up) {
  faceUp = up;
  document.body.classList.toggle('face-app', up);
  $('avatar').style.opacity = up ? '0.25' : '';
  $('avatar').title = up ? 'Her face is speaking in the OracleFace window; this page shows captions only.' : '';
}

function status(t) { $('status').textContent = t; }
async function loadFace(name) {
  status('Loading her face…');
  await head.showAvatar({ url: `/facelab/avatar/${name}.glb`, body: 'F', avatarMood: 'neutral', lipsyncLang: 'en' });
  head.setView($('view').value);
  status('Ready');
}
async function boot() {
  head = new TalkingHead($('avatar'), {
    ttsEndpoint: null, lipsyncModules: ['en'], cameraView: 'head', avatarIgnoreCamera: false,
    modelFPS: 30, modelPixelRatio: Math.min(2, devicePixelRatio || 1),
  });
  window.lab.head = head;
  // Note the exact moment each phrase's sound reaches the speakers (start time + the output's own latency),
  // so the sync meter measures against what Horace hears, not against a caption callback.
  const ctx = head.audioCtx, mk = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const s = mk(), st = s.start.bind(s);
    s.start = (when = 0, ...rest) => {
      const lead = Math.max(0, when - ctx.currentTime) * 1000 + ((ctx.outputLatency || ctx.baseLatency || 0) * 1000);
      const rec = (cur?.clips || []).find((c) => c.audio === s.buffer);
      if (rec) { rec.soundAbs = performance.now() + lead; scheduleFrames(rec); }
      return st(when, ...rest);
    };
    return s;
  };
  await loadFace($('face').value);
  requestAnimationFrame(sampleMouth);
  const eng = await (await fetch('/facelab/engines')).json();
  $('engine').innerHTML = eng.map((e) => `<option value="${e.key}">${e.label.replace(/</g, '&lt;')}</option>`).join('');
  $('lines').innerHTML = LINES.map((l, i) => `<li>${l.replace(/^\[\w+\]\s*/, '').replace(/</g, '&lt;')}<button data-i="${i}">play</button></li>`).join('');
  connect();
}
function connect() {
  ws = new WebSocket(`ws://${location.host}/facelab/ws?k=${encodeURIComponent(key)}`);
  ws.onopen = () => { status('Connected. Warming her voice…'); ws.send(JSON.stringify({ type: 'warm', engine: $('engine').value })); };
  ws.onclose = () => { status('Disconnected (token missing or server stopped). Retrying…'); setTimeout(connect, 3000); };
  ws.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'warm') status(`Ready: ${$('engine').selectedOptions[0]?.text || m.engine}`);
    else if (m.type === 'error') status('Problem: ' + m.message);
    else if (m.type === 'turn') { if (cur && !cur.turn) cur.turn = m.turn; status('Thinking…'); }
    else if (m.type === 'mark' && cur) cur.marks[m.what] = m.ms;
    else if (m.type === 'hello') { setFace(!!m.face); if (m.faceStatus) showFaceStatus(m.faceStatus); }
    else if (m.type === 'face') {
      // Stage 4: she is stepping aside (a Tank turn, a guard, lite) or her app closed. The light face here takes over
      // every phrase she hasn't finished, in her same voice and captions.
      if (!m.up && (faceUp || m.leaving)) takeover(m.reason || 'her app closed');
      setFace(m.up);
      status(m.up ? 'Her face app is up: captions only here' : `Her face app ${m.leaving ? 'is stepping aside' : 'closed'}: this page speaks${m.reason ? ` (${m.reason})` : ''}`);
    }
    else if (m.type === 'face-status') showFaceStatus(m);
    else if (m.type === 'face-still') setStill(m.still);
    else if (m.type === 'face-done') { const r = cur?.clips.find((c) => c.face && c.n === m.n && m.turn === cur.turn); if (r && !m.cut) r.faceDone = true; }
    else if (m.type === 'face-playing') facePlaying(m);
    else if (m.type === 'face-stats') { window.lab.faceStats = m; }
    else if (m.type === 'clip' && m.faceApp && faceUp) faceClip(m);
    else if (m.type === 'clip') {
      // A phrase the server didn't give her app means she is stepping aside: what she hasn't finished goes first.
      if (cur && m.turn === cur.turn && cur.clips.some((c) => c.face && !c.faceDone && !c.taken)) takeover('her app stopped taking phrases');
      queueClip(m);
    }
    else if (m.type === 'done' && cur) { cur.server = m.marks; status('Done'); }
  };
}
// A phrase her face app is playing: a row now, the caption when the app says its sound started.
function faceClip(m) {
  if (!cur || m.turn !== cur.turn) return;
  const row = document.createElement('tr');
  const t = m.timing;
  row.innerHTML = `<td>${m.n + 1}</td><td class="t"></td><td>${m.mood}</td><td class="n">${t.phraseAt}</td><td class="n">${t.ttsMs}</td><td class="n">${t.alignMs}</td><td class="n" data-play>app…</td><td class="n">app</td>`;
  row.children[1].textContent = m.text;
  $('rows').append(row);
  cur.clips.push({ ...t, n: m.n, text: m.text, row, face: true, played: null, msg: m });
}
// Her face app is leaving mid-answer: play what she hasn't finished (a phrase cut off part-way starts again).
function takeover(reason) {
  if (!cur) return;
  const left = cur.clips.filter((c) => c.face && !c.faceDone && !c.taken);
  if (!left.length) return;
  const rec = { reason, at: performance.now(), atMs: Math.round(performance.now() - cur.t0), phrases: left.map((c) => c.n), firstSoundMs: null };
  window.lab.takeovers.push(rec);
  note('takeover', { reason, phrases: rec.phrases });
  for (const c of left) { c.taken = true; c.row.querySelector('[data-play]').textContent = 'light'; queueClip({ ...c.msg, faceApp: false, takeover: rec }); }
}
// Her face app's state and the full | lite switch.
function showFaceStatus(st) {
  window.lab.faceStatus = st;
  const el = $('faceState'); if (!el) return;
  el.textContent = st.leaving ? 'stepping aside' : st.launching ? 'starting' : st.up ? `up (pid ${st.pid})` : st.running ? 'starting' : 'off';
  $('faceMode').textContent = st.mode;
  $('faceFull').setAttribute('aria-pressed', String(st.mode === 'full'));
  $('faceLite').setAttribute('aria-pressed', String(st.mode === 'lite'));
  $('faceWhy').textContent = st.blockers?.length ? 'Held back by: ' + st.blockers.join('; ') : (st.up ? '' : 'Free: she comes up when there is room on the graphics card.');
}
// GPU at 85 C or more: a still picture of her, her voice and captions only.
function setStill(still) {
  stillMode = !!still;
  document.body.classList.toggle('still', stillMode);
  try { if (stillMode) head?.stop?.(); else head?.start?.(); } catch { /* */ }
  status(stillMode ? 'Graphics card is hot: a still picture for now' : 'Her light face moves again');
}
window.lab.snap = (name) => { head.renderer.render(head.scene, head.camera); ws?.send(JSON.stringify({ type: 'snap', name, img: head.renderer.domElement.toDataURL('image/jpeg', 0.9) })); };
window.lab.mode = (mode) => window.lab.face('mode', { mode });
function facePlaying(m) {
  if (!cur || m.turn !== cur.turn) return;
  const rec = cur.clips.find((c) => c.face && c.n === m.n);
  $('cap').textContent = rec?.text || '';
  const played = Math.round(performance.now() - cur.t0);
  if (rec) { rec.played = played; rec.appLatMs = m.latMs; rec.rtMs = m.rtMs; rec.row.querySelector('[data-play]').textContent = played; }
  if (!firstPlayed) { firstPlayed = true; cur.first = played; $('first').textContent = (played / 1000).toFixed(2) + ' s'; }
}
window.lab.face = (op, extra = {}) => ws?.send(JSON.stringify({ type: 'face', op, ...extra }));
async function playClip(m) {
  if (!cur || m.turn !== cur.turn) return; // a late clip from a turn he already talked over is dropped
  const mine = cur;
  if (stillMode) { // a still picture: her voice and captions only
    const a = new Audio(m.url);
    $('cap').textContent = m.text;
    if (m.takeover && m.takeover.firstSoundMs == null) { m.takeover.firstSoundMs = Math.round(performance.now() - m.takeover.at); note('takeover-sound', { ms: m.takeover.firstSoundMs, n: m.n, still: true }); }
    await a.play().catch(() => {}); await new Promise((r) => { a.onended = r; a.onerror = r; });
    return;
  }
  const ab = await (await fetch(m.url)).arrayBuffer();
  const audio = await head.audioCtx.decodeAudioData(ab);
  const row = document.createElement('tr');
  const t = m.timing;
  row.innerHTML = `<td>${m.n + 1}</td><td class="t"></td><td>${m.mood}</td><td class="n">${t.phraseAt}</td><td class="n">${t.ttsMs}</td><td class="n">${t.alignMs}</td><td class="n" data-play>…</td><td class="n" data-sync>…</td>`;
  row.children[1].textContent = m.text;
  $('rows').append(row);
  const rec = { ...t, n: m.n, text: m.text, url: m.url, words: m.words, wtimes: m.wtimes, wdurations: m.wdurations, played: null, audio, startAbs: null, light: !!m.takeover };
  if (m.takeover) row.children[2].textContent = m.mood + ' (light)';
  cur.clips.push(rec);
  head.setMood(m.face);
  let started = false;
  // TalkingHead starts the mouth when it starts the sound, but the sound reaches the speakers outputLatency later
  // (40 ms on this PC; more through a TV). Shift the mouth by that much so it meets the sound Horace hears.
  // Real lips also move before the sound: a P or B closes during the silent gap before its burst, which is where
  // the aligner marks the word. Measured 12/3 (lab.closures, 19 P/B/M words): lips peaked a median 97 ms after the
  // sound's closure with no lead, so the mouth leads by lab.leadMs (default 80).
  const outMs = Math.round(((head.audioCtx.outputLatency || head.audioCtx.baseLatency || 0) * 1000)) - (window.lab.leadMs ?? 80);
  head.speakAudio({ audio, words: m.words, wtimes: m.wtimes.map((x) => x + outMs), wdurations: m.wdurations }, { lipsyncLang: 'en' }, (node) => {
    if (!started) {
      started = true;
      if (m.takeover && m.takeover.firstSoundMs == null) {
        // When the takeover's first sound reached the speakers (soundAbs: start time + output latency).
        m.takeover.firstSoundMs = Math.round((rec.soundAbs || performance.now()) - m.takeover.at);
        note('takeover-sound', { ms: m.takeover.firstSoundMs, n: m.n });
      }
      rec.startAbs = performance.now() - (m.wtimes[0] || 0);
      setTimeout(() => { const s = syncLag(rec); rec.sync = s; row.querySelector('[data-sync]').textContent = `${s.lag > 0 ? '+' : ''}${s.lag}`; }, audio.duration * 1000 + 900);
      rec.played = Math.round(performance.now() - mine.t0);
      row.querySelector('[data-play]').textContent = rec.played;
      if (mine === cur && !firstPlayed) { firstPlayed = true; cur.first = rec.played; $('first').textContent = (rec.played / 1000).toFixed(2) + ' s'; }
    }
    $('cap').textContent = m.text;
  });
}
// ── Sync meter: how far the mouth leads or lags the sound ──
// Every frame we note how open her mouth is (jaw + strongest viseme). After a phrase, we line that up with the
// loudness of the phrase's audio and find the shift (lag) where they match best. Near 0 ms is good; film
// dubbing is judged out of sync past about +/-80 ms (mouth late) or 45 ms (mouth early).
const mouth = [];
function sampleMouth() {
  const m = head?.morphs?.[0], d = m?.morphTargetDictionary;
  if (d) {
    let v = m.morphTargetInfluences[d.jawOpen] || 0;
    for (const k in d) if (k.startsWith('viseme_') && k !== 'viseme_sil') v = Math.max(v, m.morphTargetInfluences[d[k]] * 0.8);
    mouth.push([performance.now(), v, m.morphTargetInfluences[d.viseme_PP] || 0]);
    if (mouth.length > 3000) mouth.splice(0, 1000);
  }
  requestAnimationFrame(sampleMouth);
}
function envelope(audio, stepMs) {
  // Loudness every stepMs over a 40 ms window (about one syllable's attack), so it moves the way a jaw does.
  const ch = audio.getChannelData(0), sr = audio.sampleRate, n = Math.floor(audio.duration * 1000 / stepMs), half = Math.round(sr * 0.02), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const c = Math.round(i * stepMs * sr / 1000); let s = 0, k = 0; for (let j = Math.max(0, c - half); j < Math.min(ch.length, c + half); j++, k++) s += ch[j] * ch[j]; out[i] = Math.sqrt(s / Math.max(1, k)); }
  return out;
}
function syncLag(rec) {
  const step = 10, env = envelope(rec.audio, step);
  const at = (t) => { // mouth openness at absolute time t (nearest sample)
    let lo = 0, hi = mouth.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (mouth[mid][0] < t) lo = mid + 1; else hi = mid; }
    return mouth[lo]?.[1] ?? 0;
  };
  const corr = (lag) => {
    let sxy = 0, sx = 0, sy = 0, sxx = 0, syy = 0, n = env.length;
    for (let i = 0; i < n; i++) { const x = env[i], y = at(rec.soundAbs + i * step + lag); sxy += x * y; sx += x; sy += y; sxx += x * x; syy += y * y; }
    return (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy) || 1);
  };
  let best = { lag: 0, r: -2 };
  for (let lag = -500; lag <= 500; lag += 10) { const r = corr(lag); if (r > best.r) best = { lag, r }; }
  return { lag: best.lag, r: +best.r.toFixed(2) };
}
// ── Contact sheet: a frame of her face captured in the middle of every word, for close-up checking ──
// Turn on with lab.capture = true, play a line, then lab.showSheet().
window.lab.capture = false;
window.lab.frames = [];
function scheduleFrames(rec) {
  if (!window.lab.capture || !rec.soundAbs) return;
  // lab.captureAt: ms into each word (default 30: a P, B or M is still closed), or a list of offsets.
  const offs = [].concat(window.lab.captureAt ?? 30);
  rec.words.forEach((w, i) => offs.forEach((off) => {
    const at = rec.soundAbs + rec.wtimes[i] + off;
    setTimeout(() => {
      head.renderer.render(head.scene, head.camera);
      window.lab.frames.push({ word: offs.length > 1 ? `${w} ${off > 0 ? '+' : ''}${off}` : w, ms: rec.wtimes[i] + off, img: head.renderer.domElement.toDataURL('image/jpeg', 0.85) });
    }, Math.max(0, at - performance.now()));
  }));
}
// Shows each captured frame cropped to her mouth. The head sways while she talks, so each frame finds her lips
// by their colour (pink-red pixels) and centres the crop there. cols: tiles per row.
window.lab.showSheet = async (cols = 4, cw = 260, ch = 170) => {
  document.getElementById('sheet')?.remove();
  const el = document.createElement('div'); el.id = 'sheet';
  el.style.cssText = `position:fixed;inset:0;z-index:9;overflow:auto;background:#120a16;display:grid;grid-template-columns:repeat(${cols},1fr);gap:6px;padding:8px;align-content:start`;
  document.body.append(el); el.onclick = () => el.remove();
  for (const f of window.lab.frames) {
    const im = new Image(); im.src = f.img; await im.decode();
    const W = im.naturalWidth, H = im.naturalHeight, s = document.createElement('canvas'); s.width = W; s.height = H;
    const g = s.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, W, H).data; let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2]; if (r > 140 && r - gg > 55 && r - b > 40 && gg < 150) { sx += x; sy += y; n++; } }
    const cx = n ? sx / n : W / 2, cy = n ? sy / n : H / 2;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch; c.style.width = '100%';
    c.getContext('2d').drawImage(im, cx - cw / 2, cy - ch / 2, cw, ch, 0, 0, cw, ch);
    const fig = document.createElement('figure'); fig.style.cssText = 'margin:0;position:relative';
    const cap = document.createElement('figcaption'); cap.textContent = f.word; cap.style.cssText = 'position:absolute;left:4px;bottom:4px;font:600 15px system-ui;color:#fff;text-shadow:0 1px 3px #000';
    fig.append(c, cap); el.append(fig);
  }
  return window.lab.frames.length;
};
window.lab.syncAll =() => (log.turns.at(-1)?.clips || []).filter((c) => c.soundAbs).map((c) => ({ n: c.n, text: c.text.slice(0, 40), ...syncLag(c) }));

function send(type, text) {
  if (!ws || ws.readyState !== 1) { status('Not connected'); return; }
  head.audioCtx.resume();
  head.stopSpeaking(); // a new question cuts her off, as talking over her will once she has ears (step 5)
  $('rows').innerHTML = ''; $('first').textContent = '…'; $('cap').textContent = '';
  firstPlayed = false;
  cur = { type, text, engine: $('engine').value, t0: performance.now(), marks: {}, clips: [] };
  log.turns.push(cur);
  ws.send(JSON.stringify({ type, text, engine: $('engine').value }));
}
$('ask').onclick = () => send('ask', $('text').value);
$('say').onclick = () => send('say', $('text').value);
$('engine').onchange = () => { status('Loading that voice…'); ws?.send(JSON.stringify({ type: 'warm', engine: $('engine').value })); };
$('face').onchange = () => loadFace($('face').value);
$('view').onchange = () => head.setView($('view').value);
$('lines').onclick = (e) => { const i = e.target.dataset?.i; if (i != null) send('say', LINES[i]); };
$('allLines').onclick = () => send('say', LINES.join(' '));
boot().catch((e) => status('Face failed to load: ' + e.message));

// ── Lip-closure check: the objective sync test ──
// For every word that starts with P, B or M, the sound itself shows when the lips close: a P or B is a near-silent
// gap before its burst, an M a quiet hum. Find that quiet moment in the audio, find when her viseme_PP (lips
// together) peaked, and report the difference. Negative = lips closed before the sound did.
window.lab.closures = () => {
  const res = [];
  for (const c of log.turns.at(-1)?.clips || []) {
    if (!c.soundAbs) continue;
    const ch = c.audio.getChannelData(0), sr = c.audio.sampleRate;
    const rms = (t) => { let s = 0, k = 0; for (let j = Math.max(0, Math.round((t - 0.01) * sr)); j < Math.min(ch.length, Math.round((t + 0.01) * sr)); j++, k++) s += ch[j] * ch[j]; return Math.sqrt(s / Math.max(1, k)); };
    c.words.forEach((w, i) => {
      if (!/^[pbm]/i.test(w)) return;
      const wt = c.wtimes[i] / 1000;
      let dip = wt, dv = Infinity; // quietest 20 ms in the 150 ms before the word's next 60 ms
      for (let t = Math.max(0.01, wt - 0.15); t <= wt + 0.06; t += 0.005) { const v = rms(t); if (v < dv) { dv = v; dip = t; } }
      let pk = null, pv = 0; // when lips-together peaked, in audio time
      for (const [abs, , pp] of mouth) { const t = (abs - c.soundAbs) / 1000; if (t > wt - 0.2 && t < wt + 0.2 && pp > pv) { pv = pp; pk = t; } }
      if (pk != null) res.push({ word: w, dipMs: Math.round(dip * 1000), lipsMs: Math.round(pk * 1000), lag: Math.round((pk - dip) * 1000), closed: +pv.toFixed(2) });
    });
  }
  const lags = res.map((r) => r.lag).sort((a, b) => a - b);
  return { words: res, medianLag: lags.length ? lags[lags.length >> 1] : null, n: lags.length };
};
$('faceFull').onclick = () => window.lab.mode('full');
$('faceLite').onclick = () => window.lab.mode('lite');
