// The house TV (11/23). Loaded as a file: the Oracle's security policy blocks inline scripts. An ES module since 12/4,
// so it shares the deck builder with the TV control room.
import { buildDeck, mixIn, esc } from './tv-deck.js';

(function () {
  const $ = (id) => document.getElementById(id);
  let token = ''; try { token = JSON.parse(localStorage.getItem('watson.token') || '""'); } catch (e) { /* */ }
  const hashTok = new URLSearchParams(location.hash.slice(1)).get('token');
  if (hashTok) { token = hashTok; try { localStorage.setItem('watson.token', JSON.stringify(token)); } catch (e) { /* */ } history.replaceState(null, '', location.pathname); }
  $('lf').onsubmit = (e) => { e.preventDefault(); token = $('tok').value.trim(); try { localStorage.setItem('watson.token', JSON.stringify(token)); } catch (er) { /* */ } $('login').hidden = true; load(); };

  // Clock
  function tick() {
    const d = new Date();
    let h = d.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    $('clock').innerHTML = h + ':' + String(d.getMinutes()).padStart(2, '0') + '<small>' + ap + '</small>';
    $('date').textContent = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  }
  tick(); setInterval(tick, 1000);

  // Boot screen: a short Matrix-style start each time the TV page opens.
  const bootLines = ['> jacking in to wolf hall...', '> signal found: the house', '> the oracle is watching over the kitchen', '> welcome home.'];
  (function boot() {
    let i = 0, j = 0, out = '';
    const step = () => {
      if (i >= bootLines.length) { setTimeout(() => $('boot').classList.add('gone'), 900); return; }
      if (j <= bootLines[i].length) { $('bootText').innerHTML = esc(out + bootLines[i].slice(0, j)) + '<span class="cursor">&nbsp;</span>'; j++; setTimeout(step, 45); }
      else { out += bootLines[i] + '\n'; i++; j = 0; setTimeout(step, 350); }
    };
    step();
  })();

  // Sound comes out of the kitchen TV, not the PC's speakers (Horace 12/2). The TV is the AMD graphics HDMI output; Chrome
  // only names the outputs when the Oracle's page has the microphone allowed. Not found: the PC's default, as before.
  let sink = '';
  function route(el) { return sink && el.setSinkId ? el.setSinkId(sink).catch(() => {}) : Promise.resolve(); }
  function routeAll() { document.querySelectorAll('video.ad:not(.cam)').forEach(route); }
  async function findSink() {
    try { sink = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audiooutput' && d.label.startsWith('Digital Audio (HDMI)'))?.deviceId || ''; } catch (e) { sink = ''; }
    routeAll();
  }
  findSink(); navigator.mediaDevices?.addEventListener?.('devicechange', findSink);

  // 12/1 Horace: information cards 10 s, pictures 15 s, a commercial about every 2 minutes (it holds the screen until
  // it ends). Each pass through the deck takes the next slides, so thousands can take turns.
  let cards = [], idx = 0, timer = null, pass = 0, last = null;
  let playing = false;
  function next() {
    const n = $('cards').children.length;
    if (n && idx + 1 >= n && last) { pass++; idx = 0; render(last); } else show(idx + 1);
  }
  function arm(isPic) { clearTimeout(timer); timer = setTimeout(() => { if (!playing) next(); }, isPic ? 15000 : 10000); }
  // Live outdoor video (12/2, Horace: 20 seconds on its own among the slides and commercials). No sound.
  let liveEl = null, livePlayer = null, liveTimer = null;
  function stopLive() {
    clearTimeout(liveTimer);
    if (livePlayer) { try { livePlayer.destroy(); } catch (e) { /* */ } livePlayer = null; }
    if (liveEl) { liveEl.dataset.done = '1'; liveEl = null; playing = false; if (last) last.live = null; } // a later pass never repeats it (batteries)
  }
  function startLive(el, v) {
    const done = () => { if (liveEl === el) { stopLive(); next(); } };
    clearTimeout(timer); liveEl = el; playing = true; v.muted = true;
    liveTimer = setTimeout(done, 45000); // whatever happens, the TV moves on
    v.onplaying = () => { if (el.classList.contains('onair')) return; el.classList.add('onair'); clearTimeout(liveTimer); liveTimer = setTimeout(done, 20000); };
    v.onended = v.onerror = done;
    try {
      const p = livePlayer = window.mpegts.createPlayer({ type: 'mpegts', isLive: true, hasAudio: false, url: new URL('tv/live.ts?t=' + encodeURIComponent(token), location.href).href }, { enableWorker: false, lazyLoad: false });
      p.on(window.mpegts.Events.ERROR, () => setTimeout(done, 0));
      p.attachMediaElement(v); p.load(); p.play()?.catch?.(() => {});
    } catch (e) { setTimeout(done, 0); }
  }
  function show(n) {
    const els = $('cards').children; if (!els.length) return;
    stopLive();
    idx = (n + els.length) % els.length;
    [...els].forEach((c, i) => c.classList.toggle('on', i === idx));
    // A commercial holds the screen until it ends (muted until sound is on).
    [...els].forEach((c, i) => { const v = c.querySelector('video'); if (v && i !== idx) { v.pause(); } });
    const v = els[idx].querySelector('video');
    playing = false;
    document.body.classList.toggle('full', !!els[idx].querySelector('.ad, .slide'));
    if (v && v.classList.contains('cam')) {
      if (els.length > 1 && (els[idx].dataset.done || !window.mpegts?.isSupported())) { next(); return; }
      if (!els[idx].dataset.done) startLive(els[idx], v); else arm(false);
    } else if (v) {
      // 12/1 Horace: sound on all day. Chrome may refuse sound until the site is allowed or someone clicks; then it plays muted.
      clearTimeout(timer); v.muted = night; v.currentTime = 0; playing = true;
      v.onended = v.onerror = () => { if (playing && els[idx] && els[idx].contains(v)) { playing = false; next(); } };
      v.play().then(() => { if (!v.muted) { soundOn = true; $('hint').hidden = true; } })
        .catch((e) => { if (e.name !== 'NotAllowedError') throw e; v.muted = true; return v.play(); })
        .catch(() => { if (els[idx] && els[idx].contains(v)) { playing = false; arm(false); } });
    } else arm(!!els[idx].querySelector('.slide'));
    $('dots').innerHTML = [...els].map((_, i) => '<i class="' + (i === idx ? 'on' : '') + '"></i>').join('');
  }
  // The deck itself (the cards, their order, and where pictures and commercials land) is built by tv-deck.js, shared
  // with the TV control room so its "Coming up next" strip is the truth (12/4).
  window.__tvMixIn = mixIn;
  function render(s) {
    last = s;
    $('wx').textContent = s.weather || '';
    $('wk').textContent = (s.week || '').replace(/^Weather:\s*/i, '');
    cards = buildDeck(s, { token, pass }).map((c) => c.html);
    $('cards').innerHTML = cards.map((c) => '<section class="card">' + c + '</section>').join('');
    routeAll();
    show(idx);
  }
  async function load() {
    if (!token) { $('login').hidden = false; return; }
    if (playing) return; // never cut a commercial off mid-play; the next refresh picks it up
    try {
      // Where the TV is in its deck rides along, so the control room's "Coming up next" starts from here (12/4).
      const r = await fetch('tv/state?pos=' + idx + '&pass=' + pass, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
      if (r.status === 401) { $('login').hidden = false; return; }
      if (r.ok) render(await r.json());
    } catch (e) { /* the PC's server is restarting; keep the last screen */ }
  }
  load();
  setInterval(load, 2 * 60000); // picks up the next set of slides and photos soon after it changes

  // ── The Oracle's voice on the TV (her designed voice, through the PC). Chrome needs one click before sound. ──
  let soundOn = false, talking = Promise.resolve();
  function say(text) {
    if (!soundOn || night) return talking;
    talking = talking.then(async () => {
      try {
        const r = await fetch('tts', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice: 'dv:oracle' }) });
        if (!r.ok) return;
        const a = new Audio(URL.createObjectURL(await r.blob()));
        document.querySelectorAll('video').forEach((v) => { v.volume = 0.25; });
        await route(a); await a.play(); await new Promise((res) => { a.onended = a.onerror = res; });
        document.querySelectorAll('video').forEach((v) => { v.volume = 1; });
      } catch (e) { /* the PC voice is busy or off */ }
    });
    return talking;
  }
  function partOfDay(h) { return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; }
  function enableSound() {
    if (soundOn) return;
    soundOn = true; $('hint').hidden = true;
    say('Good ' + partOfDay(new Date().getHours()) + ', Wolf Hall. The screen is awake, and so am I.');
  }
  document.addEventListener('click', enableSound);
  // On the hour, 7 AM to 10 PM: the time and the weather.
  let lastHour = -1;
  setInterval(() => {
    const d = new Date(), h = d.getHours();
    if (d.getMinutes() !== 0 || h === lastHour || h < 7 || h > 22) return;
    lastHour = h;
    const w = $('wx').textContent ? ' ' + $('wx').textContent.replace(/(\d+)°/, '$1 degrees') + '.' : '';
    say("It's " + (h % 12 || 12) + " o'clock." + w);
  }, 15000);

  // ── Quiet hours, 11 PM to 6 AM: the TV keeps going all night (Horace 12/2) but silently. ──
  let night = false;
  function nightCheck() {
    const h = new Date().getHours(); const n = h >= 23 || h < 6;
    if (n === night) return; night = n;
    document.querySelectorAll('video').forEach((v) => { v.muted = !soundOn || night; });
  }
  nightCheck(); setInterval(nightCheck, 60000);
  setTimeout(() => location.reload(), 6 * 3600000); // a fresh start every 6 hours
  document.addEventListener('dblclick', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); });
})();
