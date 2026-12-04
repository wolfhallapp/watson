// The house TV (11/23). Loaded as a file: the Oracle's security policy blocks inline scripts.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
  // One picture or commercial after every few information cards, spread evenly; never two back to back
  // (extras wait for a later load).
  function mixIn(info, media) {
    const m = media.slice(0, Math.max(0, info.length - 1)); if (!m.length) return info;
    // The k-th one goes after information card floor((k+1)·L/(M+1)): those are all different and below L, since M < L.
    const L = info.length, M = m.length, out = []; let k = 0;
    info.forEach((c, i) => { out.push(c); if (k < M && Math.floor((k + 1) * L / (M + 1)) === i + 1) out.push(m[k++]); });
    return out;
  }
  window.__tvMixIn = mixIn;
  // A soft blurred copy fills the sides of a picture that isn't widescreen, so there are no black bars.
  function withBackdrop(html) { return html.replace(/<img ([^>]*)>/, '<img class="bg" $1><img $1>'); }
  function daysLabel(n) { return n === 0 ? 'TODAY' : n === 1 ? 'DAY' : 'DAYS'; }
  // The k-th to k+n-th of a list, wrapping around.
  function take(list, start, n) { return list.length ? Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(start + i) % list.length]) : []; }
  function render(s) {
    last = s;
    $('wx').textContent = s.weather || '';
    $('wk').textContent = (s.week || '').replace(/^Weather:\s*/i, '');
    cards = [];
    const today = (s.today || []).concat(s.weekLines || []).slice(0, 6);
    if (today.length) cards.push('<h2>Around the house</h2><ul class="lines">' + today.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>');
    if (s.trip) {
      const t = s.trip, target = new Date(t.phase === 'before' ? t.leave : t.back), days = Math.max(0, Math.ceil((target - new Date()) / 86400000));
      cards.push('<h2>' + (t.phase === 'before' ? 'Road trip to Hugo' : 'Back home') + '</h2><div class="trip"><span class="n">' + days + '</span> <span class="big">' + (days === 1 ? 'day' : 'days') + (t.phase === 'before' ? ' until we leave' : ' until we\'re home') + '</span></div>'
        + (t.freezes && t.freezes.length ? '<ul class="lines">' + t.freezes.map((f) => '<li class="warn">❄️ ' + esc(f) + '</li>').join('') + '</ul>' : ''));
    }
    // 11/24 (Horace: "more verses, more informative data"): the forecast, the sky, school, facts, a space picture,
    // and three verses spread through the deck.
    const verses = (s.verses && s.verses.length ? s.verses : s.verse ? [s.verse] : []);
    const verseCard = (v) => '<h2>A word for today</h2><div class="verse">“' + esc(v.text) + '”<cite>' + esc(v.ref) + ' (ESV)</cite></div>';
    if (verses[0]) cards.push(verseCard(verses[0]));
    if (s.forecast) cards.push('<h2>The forecast</h2><div class="fc">' + s.forecast.periods.map((p) => '<div class="' + (p.day ? 'd' : 'n') + '"><b>' + esc(p.name) + '</b><span class="t">' + esc(p.temp) + '°</span><span>' + esc(p.text) + '</span>'
      + (p.rain >= 20 ? '<span class="r">💧 ' + esc(p.rain) + '%</span>' : '') + '</div>').join('') + '</div>'
      + (s.forecast.alerts.length ? '<ul class="lines">' + s.forecast.alerts.map((a) => '<li class="warn">⚠️ ' + esc(a) + '</li>').join('') + '</ul>' : ''));
    if (s.sky) cards.push('<h2>The sky today</h2><div class="sky"><div><div class="n">🌅</div><b>' + esc(s.sky.sunrise) + '</b><span>Sunrise</span></div><div><div class="n">🌇</div><b>' + esc(s.sky.sunset) + '</b><span>Sunset</span></div>'
      + '<div><div class="n">☀️</div><b>' + esc(s.sky.daylight) + '</b><span>Daylight</span></div><div><div class="n">' + esc(s.sky.moon.icon) + '</div><b>' + esc(s.sky.moon.name) + '</b><span>Full moon: ' + esc(s.sky.moon.toFull) + '</span></div></div>');
    if (s.school) cards.push('<h2>School · Jarrell ISD</h2><ul class="lines"><li><b>' + esc(s.school.today) + '</b>' + esc(s.school.back || '') + '</li>' + s.school.upcoming.map((u) => '<li>📅 ' + esc(u) + '</li>').join('') + '</ul>');
    if (s.facts && s.facts[0]) cards.push('<h2>Did you know?</h2><div class="fact">' + esc(s.facts[0]) + '</div>');
    if (verses[1]) cards.push(verseCard(verses[1]));
    if (s.space) cards.push('<h2>Space picture of the day</h2><div class="space"><img src="tv/space.img?t=' + encodeURIComponent(token) + '" alt=""><div><b>' + esc(s.space.title) + '</b><p>' + esc(s.space.text) + '</p><small>NASA</small></div></div>');
    if (s.facts && s.facts[1]) cards.push('<h2>Did you know?</h2><div class="fact">' + esc(s.facts[1]) + '</div>');
    if (s.countdowns && s.countdowns.length) cards.push('<h2>Coming up</h2><div class="cd">' + s.countdowns.slice(0, 4).map((c) => '<div><div class="n">' + (c.days === 0 ? '🎉' : c.days) + '</div><div class="u">' + daysLabel(c.days) + '</div><div class="w">' + esc(c.icon + ' ' + c.name) + '</div></div>').join('') + '</div>');
    if (s.church && s.church.length) cards.push('<h2>Church this week</h2><ul class="lines">' + s.church.map((c) => '<li><b>' + esc(c.when) + ' · ' + esc(c.time) + '</b>' + esc(c.what) + '</li>').join('') + '</ul>');
    if (s.packing && s.packing.length) cards.push('<h2>Before we leave</h2><ul class="lines">' + s.packing.map((t) => '<li>☐ ' + esc(t) + '</li>').join('') + '</ul>');
    if (s.shipped) cards.push('<h2>New in Wolf Hall · ' + esc(s.shipped.version) + '</h2><ul class="lines">' + s.shipped.items.map((t) => '<li>✦ ' + esc(t.charAt(0).toUpperCase() + t.slice(1)) + '</li>').join('') + '</ul>');
    if (s.facts && s.facts[2]) cards.push('<h2>Did you know?</h2><div class="fact">' + esc(s.facts[2]) + '</div>');
    // 12/3 (Horace: sports, more facts, On this day, traffic and other news).
    if (s.onThisDay) cards.push('<h2>On this day · ' + esc(s.onThisDay.date) + '</h2><div class="fact"><b class="yr">' + esc(s.onThisDay.year) + '</b> ' + esc(s.onThisDay.text) + '</div>');
    if (s.sports) for (let i = 0; i < s.sports.length; i += 4) cards.push('<h2>Texas sports</h2><ul class="lines sports">' + s.sports.slice(i, i + 4).map((t) => '<li><b>' + esc(t.icon + ' ' + t.name) + (t.record ? ' · ' + esc(t.record) : '') + '</b>'
      + (t.last ? 'Last: ' + esc(t.last) : '') + (t.last && t.next ? ' &nbsp;·&nbsp; ' : '') + (t.next ? 'Next: ' + esc(t.next) : '') + '</li>').join('') + '</ul>');
    if (s.facts && s.facts[3]) cards.push('<h2>Did you know?</h2><div class="fact">' + esc(s.facts[3]) + '</div>');
    if (s.traffic) cards.push('<h2>Traffic report</h2><ul class="lines">' + s.traffic.map((r) => '<li><b>' + (r.level === 'heavy' ? '🔴' : r.level === 'slow' ? '🟡' : '🟢') + ' ' + esc(r.name) + ' · ' + esc(r.min) + ' min</b>'
      + (r.delay >= 1 ? esc(r.delay) + ' min slower than usual' : 'Roads are clear') + '</li>').join('') + '</ul>');
    if (s.kitchenTip) cards.push('<h2>Pappy&rsquo;s kitchen tip</h2><div class="fact">🍳 ' + esc(s.kitchenTip) + '</div>');
    if (s.facts && s.facts[4]) cards.push('<h2>Did you know?</h2><div class="fact">' + esc(s.facts[4]) + '</div>');
    if (s.petTip) cards.push('<h2>Pet corner</h2><div class="fact">🐾 ' + esc(s.petTip) + '</div>');
    if (verses[2]) cards.push(verseCard(verses[2]));
    // 11/24 (Horace: "intermix the commercials and slides so they are not in a row"): slides, photos and commercials
    // take turns, and each lands between information cards, never two in a row.
    const t = encodeURIComponent(token);
    const lists = [
      (s.slides || []).map((n) => '<div class="slide"><img src="tv/slide/' + encodeURIComponent(n) + '.png?t=' + t + '" alt=""></div>').map(withBackdrop),
      (s.photos || []).map((n) => '<div class="slide photo"><img src="tv/photo/' + encodeURIComponent(n) + '.jpg?t=' + t + '" alt=""></div>').map(withBackdrop),
      (s.commercials || []).map((n) => '<video class="ad" src="tv/media/' + encodeURIComponent(n) + '.mp4?t=' + t + '" playsinline preload="metadata"></video>'),
    ];
    const media = s.live ? ['<div class="livetag"><i></i>LIVE · ' + esc(s.live) + '</div><div class="livewait">Looking outside...</div><video class="ad cam" playsinline muted></video>'] : [];
    // Two slides then a family photo, and after every four pictures one commercial; the deck has room for one between
    // each pair of information cards (the live video takes one of the places).
    const room = Math.max(0, cards.length - 1 - media.length), ads = Math.floor(room / 5), pics = room - ads;
    const nPhotos = Math.min(lists[1].length, Math.floor(pics / 3)), nSlides = pics - nPhotos;
    const sl = take(lists[0], pass * nSlides, nSlides), ph = take(lists[1], pass * nPhotos, nPhotos), ad = take(lists[2], pass * ads, ads);
    const pictures = []; while (sl.length || ph.length) { if (sl.length) pictures.push(sl.shift()); if (sl.length) pictures.push(sl.shift()); if (ph.length) pictures.push(ph.shift()); }
    pictures.forEach((p, i) => { media.push(p); if (i % 4 === 3 && ad.length) media.push(ad.shift()); });
    media.push(...ad);
    cards = mixIn(cards, media);
    $('cards').innerHTML = cards.map((c) => '<section class="card">' + c + '</section>').join('');
    routeAll();
    show(idx);
  }
  async function load() {
    if (!token) { $('login').hidden = false; return; }
    if (playing) return; // never cut a commercial off mid-play; the next refresh picks it up
    try {
      const r = await fetch('tv/state', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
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
