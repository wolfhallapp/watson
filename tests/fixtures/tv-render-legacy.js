// A frozen copy of the TV's card building from public/tv-app.js at main 999ae67 (before the 12/4 control room),
// extracted verbatim by script; only the trip card's new Date() became the `now` argument. tests/tv-control.test.js
// checks that public/tv-deck.js builds exactly the same deck when there are no controls. Do not edit.
/* eslint-disable */
export function legacyCards(s, token, pass, now) {
  let cards;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function mixIn(info, media) {
    const m = media.slice(0, Math.max(0, info.length - 1)); if (!m.length) return info;
    // The k-th one goes after information card floor((k+1)·L/(M+1)): those are all different and below L, since M < L.
    const L = info.length, M = m.length, out = []; let k = 0;
    info.forEach((c, i) => { out.push(c); if (k < M && Math.floor((k + 1) * L / (M + 1)) === i + 1) out.push(m[k++]); });
    return out;
  }
  function withBackdrop(html) { return html.replace(/<img ([^>]*)>/, '<img class="bg" $1><img $1>'); }
  function daysLabel(n) { return n === 0 ? 'TODAY' : n === 1 ? 'DAY' : 'DAYS'; }
  // The k-th to k+n-th of a list, wrapping around.
  function take(list, start, n) { return list.length ? Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(start + i) % list.length]) : []; }
    cards = [];
    const today = (s.today || []).concat(s.weekLines || []).slice(0, 6);
    if (today.length) cards.push('<h2>Around the house</h2><ul class="lines">' + today.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>');
    if (s.trip) {
      const t = s.trip, target = new Date(t.phase === 'before' ? t.leave : t.back), days = Math.max(0, Math.ceil((target - now) / 86400000));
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
    return cards;
}
