// The kitchen TV's deck (12/4/2026, Horace's 2C): one function builds the order the TV plays things in, used by BOTH the
// TV (public/tv-app.js) and the TV control room's "Coming up next" strip (server/tv-room.js), so the strip is the truth.
// Moved here unchanged from tv-app.js's render(); the only new things are the saved card order and the switched-off
// cards (s.cardOrder, s.cardsOff, both from GET /tv/state). An ES module: the browser and Node load the same file.

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The information cards, in the TV's own order (the default). Verses and facts are separate cards spread through the deck.
export const INFO_CARDS = [
  { key: 'christmas', label: 'Christmas with the girls' },
  { key: 'breakplan', label: 'The girls\' break plan (today and tomorrow)' },
  { key: 'house', label: 'Around the house' },
  { key: 'chores', label: 'Today\'s chores' },
  { key: 'dinner', label: 'What\'s for dinner' },
  { key: 'need', label: 'What we\'re out of' },
  { key: 'projects', label: 'House Projects' },
  { key: 'trip', label: 'Road trip countdown' },
  { key: 'verse1', label: 'A word for today (verse 1)' },
  { key: 'forecast', label: 'The forecast' },
  { key: 'sky', label: 'The sky today' },
  { key: 'school', label: 'School · Jarrell ISD' },
  { key: 'fact1', label: 'Did you know? (fact 1)' },
  { key: 'verse2', label: 'A word for today (verse 2)' },
  { key: 'space', label: 'Space picture of the day' },
  { key: 'fact2', label: 'Did you know? (fact 2)' },
  { key: 'birthdays', label: 'Birthdays coming up' },
  { key: 'cup', label: 'Arcade Cup Race' },
  { key: 'countdowns', label: 'Coming up (countdowns)' },
  { key: 'church', label: 'Church this week' },
  { key: 'packing', label: 'Before we leave (trip list)' },
  { key: 'shipped', label: 'New in Wolf Hall' },
  { key: 'fact3', label: 'Did you know? (fact 3)' },
  { key: 'onthisday', label: 'On this day' },
  { key: 'sports', label: 'Texas sports' },
  { key: 'fact4', label: 'Did you know? (fact 4)' },
  { key: 'traffic', label: 'Traffic report' },
  { key: 'kitchen', label: 'Pappy’s kitchen tip' },
  { key: 'fact5', label: 'Did you know? (fact 5)' },
  { key: 'pet', label: 'Pet corner' },
  { key: 'petcare', label: 'Pet care (flea, heartworm, vet)' },
  { key: 'spanish', label: 'Spanish word of the day' },
  { key: 'riddle', label: 'Riddle of the day' },
  { key: 'verse3', label: 'A word for today (verse 3)' },
];
export const DEFAULT_ORDER = INFO_CARDS.map((c) => c.key);
export const infoLabel = (key) => (INFO_CARDS.find((c) => c.key === key) || { label: key }).label;

/** A saved order made whole: known keys in his order, once each; a card he never placed goes after its usual neighbour. */
export function cardOrder(saved) {
  const out = [];
  for (const k of Array.isArray(saved) ? saved : []) if (DEFAULT_ORDER.includes(k) && !out.includes(k)) out.push(k);
  DEFAULT_ORDER.forEach((k, i) => {
    if (out.includes(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const p = out.indexOf(DEFAULT_ORDER[j]); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, k);
  });
  return out;
}

// One picture or commercial after every few information cards, spread evenly; never two back to back
// (extras wait for a later load).
export function mixIn(info, media) {
  const m = media.slice(0, Math.max(0, info.length - 1)); if (!m.length) return info;
  // The k-th one goes after information card floor((k+1)·L/(M+1)): those are all different and below L, since M < L.
  const L = info.length, M = m.length, out = []; let k = 0;
  info.forEach((c, i) => { out.push(c); if (k < M && Math.floor((k + 1) * L / (M + 1)) === i + 1) out.push(m[k++]); });
  return out;
}
// A soft blurred copy fills the sides of a picture that isn't widescreen, so there are no black bars.
export function withBackdrop(html) { return html.replace(/<img ([^>]*)>/, '<img class="bg" $1><img $1>'); }
export function daysLabel(n) { return n === 0 ? 'TODAY' : n === 1 ? 'DAY' : 'DAYS'; }
// The k-th to k+n-th of a list, wrapping around.
export function take(list, start, n) { return list.length ? Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(start + i) % list.length]) : []; }

/** The information cards for this state: [{ kind: 'info', key, html }], in his saved order, switched-off ones left out. */
export function infoCards(s, { token = '', now = new Date(), pass = 0 } = {}) {
  const by = {};
  const add = (key, html) => { (by[key] = by[key] || []).push(html); };
  // 12/13 Christmas mode: only while Girls are here is on in December (GET /tv/state leaves s.christmas out otherwise).
  if (s.christmas) {
    const x = s.christmas;
    add('christmas', '<h2>Christmas at Wolf Hall</h2><div class="xmas"><div class="names">' + (x.names || []).map(esc).join(' &amp; ') + '</div>'
      + (x.after || x.days === 0 ? '<div class="big">🎄 ' + esc(x.line) + '</div>'
        : '<div class="trip"><span class="n">' + esc(x.days) + '</span> <span class="big">' + (x.days === 1 ? 'sleep until Christmas' : 'sleeps until Christmas') + '</span></div>')
      + '<div class="orn" aria-hidden="true">🎄 ⭐ 🎁 ❄️ 🦌 ⛄</div></div>');
  }
  // 12/17 the girls' break plan: today's ideas and tomorrow's, only while Girls are here is on (server/tv.js breakPlan).
  if (s.breakPlan && s.breakPlan.today) {
    const b = s.breakPlan, li = (i) => '<li><b>' + esc(i.when) + '</b>' + esc(i.what) + '</li>';
    add('breakplan', '<h2>Today with ' + (b.names || []).map(esc).join(' &amp; ') + '</h2><div class="bsub">' + esc(b.today.title) + ' · ideas, pick and mix</div>'
      + '<ul class="lines">' + b.today.ideas.map(li).join('') + '</ul>'
      + (b.tomorrow ? '<div class="bsub">Tomorrow (' + esc(b.tomorrow.title) + '): ' + b.tomorrow.ideas.map((i) => esc(i.what)).join(' · ') + '</div>' : ''));
  }
  const today = (s.today || []).concat(s.weekLines || []).slice(0, 6);
  if (today.length) add('house', '<h2>Around the house</h2><ul class="lines">' + today.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul>');
  // 12/18 today's chores: who has which, with a check when it's ticked (server/tv.js choresCard; never XP or money).
  if (s.chores && s.chores.people && s.chores.people.length) {
    const c = s.chores, item = (x) => '<span class="' + (x.done ? 'cdone' : 'cdue') + '">' + (x.done ? '✅ ' : '⬜ ') + esc(x.name) + (x.covering ? ' (for ' + esc(x.covering) + ')' : '') + '</span>';
    add('chores', '<h2>Today\'s chores</h2><div class="bsub">' + esc(c.done) + ' of ' + esc(c.total) + ' done' + (c.done === c.total ? ' · great job, everybody!' : '') + '</div>'
      + '<ul class="lines chores">' + c.people.map((p) => '<li><b>' + esc(p.who) + '</b>' + p.chores.map(item).join(' ') + '</li>').join('') + '</ul>'
      + (c.weekLeft ? '<div class="bsub">' + esc(c.weekLeft) + ' more to do this week</div>' : ''));
  }
  // 12/18 what's for dinner: tonight's cook and dish, then who cooks the next nights (server/tv.js dinnerCard; never money).
  if (s.dinner && s.dinner.tonight) {
    const t = s.dinner.tonight, wk = (s.dinner.week || []).filter((w) => w.cook || w.note);
    const head = t.what ? (t.cook ? esc(t.cook) + ' is making' : 'Tonight:') + ' <b>' + esc(t.what) + '</b>' + (t.time ? ', about ' + esc(t.time) : '')
      : t.cook ? esc(t.cook) + ' is cooking tonight' : (t.note ? esc(t.note) : 'No one is cooking tonight');
    const sub = t.what ? t.dishNote : (t.cook ? 'Dinner isn\'t picked yet' + (t.usual ? ' · usually about ' + t.usual : '') : '');
    add('dinner', '<h2>What\'s for dinner</h2><div class="dinner-now">' + head + '</div>' + (sub ? '<div class="bsub">' + esc(sub) + '</div>' : '')
      + (wk.length ? '<ul class="lines dinner-week">' + wk.map((w) => '<li><b>' + esc(w.day) + '</b> ' + (w.cook ? esc(w.cook) + ' cooks' : esc(w.note)) + '</li>').join('') + '</ul>' : ''));
  }
  // 12/18 what we're out of: the open NEED list by store, with who added each (server/tv.js needCard; names only, never money).
  if (s.need && Array.isArray(s.need.stores) && s.need.stores.length) {
    const n = s.need;
    add('need', '<h2>What we\'re out of</h2><div class="bsub">' + esc(n.total) + (n.total === 1 ? ' thing' : ' things') + ' on the list</div>'
      + '<ul class="lines need">' + n.stores.map((g) => '<li><b>' + esc(g.store) + '</b> ' + g.items.map((x) => '<span class="nitem">' + esc(x.item) + (x.who ? ' <i>(' + esc(x.who) + ')</i>' : '') + '</span>').join(' ')
        + (g.more ? ' <span class="nmore">+' + esc(g.more) + ' more</span>' : '') + '</li>').join('') + '</ul>'
      + (n.more > n.stores.reduce((m, g) => m + g.more, 0) ? '<div class="bsub">More on the list in the Wolf Hall app</div>' : ''));
  }
  // 12/18 House Projects: steps done of total and the next step (server/tv.js projectsCard; never any cost).
  if (s.projects && Array.isArray(s.projects.rows) && s.projects.rows.length) {
    add('projects', '<h2>House Projects</h2><ul class="lines projects">' + s.projects.rows.map((p) => {
      return '<li><b>' + esc(p.name) + '</b> <span class="pstat">' + (p.total ? esc(p.done) + ' of ' + esc(p.total) + ' steps' : esc(p.status)) + '</span>'
        + (p.total ? '<progress class="pbar" max="' + esc(p.total) + '" value="' + esc(p.done) + '"></progress>' : '')
        + (p.next ? '<div class="bsub">Next: ' + esc(p.next) + (p.nextWho ? ' (' + esc(p.nextWho) + ')' : '') + '</div>' : p.total && p.done === p.total ? '<div class="bsub">All steps done!</div>' : '') + '</li>';
    }).join('') + '</ul>');
  }
  // 12/18 pet care: flea, heartworm and vet dates, the late ones first (server/tv.js petCareCard; dates only, never a cost).
  if (s.petCare && Array.isArray(s.petCare.rows) && s.petCare.rows.length) {
    const pc = s.petCare;
    const when = (r) => r.days < 0 ? (r.days === -1 ? '1 day late' : esc(-r.days) + ' days late') : r.days === 0 ? 'today' : r.days === 1 ? 'tomorrow'
      : r.days <= 60 ? 'in ' + esc(r.days) + ' days' : esc(new Date(r.due + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    add('petcare', '<h2>Pet care</h2>' + (pc.late ? '<div class="bsub">' + esc(pc.late) + (pc.late === 1 ? ' thing is' : ' things are') + ' late. Check the Pets screen.</div>' : '')
      + '<ul class="lines petcare">' + pc.rows.map((r) => '<li' + (r.days < 0 ? ' class="warn"' : r.days <= 3 ? ' class="pcsoon"' : '') + '>' + esc(r.icon || '🐾') + ' <b>' + esc(r.pet) + '</b> ' + esc(r.what)
        + (r.product ? ' <i>(' + esc(r.product) + ')</i>' : '') + ' <span class="pcwhen">' + when(r) + '</span>'
        + (r.lastBy ? '<span class="pcby">last by ' + esc(r.lastBy) + '</span>' : '') + '</li>').join('') + '</ul>'
      + (pc.more ? '<div class="bsub">+' + esc(pc.more) + ' more in the Wolf Hall app</div>' : ''));
  }
  if (s.trip) {
    const t = s.trip, target = new Date(t.phase === 'before' ? t.leave : t.back), days = Math.max(0, Math.ceil((target - now) / 86400000));
    add('trip', '<h2>' + (t.phase === 'before' ? 'Road trip to Hugo' : 'Back home') + '</h2><div class="trip"><span class="n">' + days + '</span> <span class="big">' + (days === 1 ? 'day' : 'days') + (t.phase === 'before' ? ' until we leave' : ' until we\'re home') + '</span></div>'
      + (t.freezes && t.freezes.length ? '<ul class="lines">' + t.freezes.map((f) => '<li class="warn">❄️ ' + esc(f) + '</li>').join('') + '</ul>' : ''));
  }
  // 11/24 (Horace: "more verses, more informative data"): the forecast, the sky, school, facts, a space picture,
  // and three verses spread through the deck.
  const verses = (s.verses && s.verses.length ? s.verses : s.verse ? [s.verse] : []);
  const verseCard = (v) => '<h2>A word for today</h2><div class="verse">“' + esc(v.text) + '”<cite>' + esc(v.ref) + ' (ESV)</cite></div>';
  const factCard = (f) => '<h2>Did you know?</h2><div class="fact">' + esc(f) + '</div>';
  if (verses[0]) add('verse1', verseCard(verses[0]));
  if (s.forecast) add('forecast', '<h2>The forecast</h2><div class="fc">' + s.forecast.periods.map((p) => '<div class="' + (p.day ? 'd' : 'n') + '"><b>' + esc(p.name) + '</b><span class="t">' + esc(p.temp) + '°</span><span>' + esc(p.text) + '</span>'
    + (p.rain >= 20 ? '<span class="r">💧 ' + esc(p.rain) + '%</span>' : '') + '</div>').join('') + '</div>'
    + (s.forecast.alerts.length ? '<ul class="lines">' + s.forecast.alerts.map((a) => '<li class="warn">⚠️ ' + esc(a) + '</li>').join('') + '</ul>'
      : s.forecast.alertsMissed ? '<ul class="lines"><li class="warn">⚠️ Weather alerts didn\'t load, so a warning may be missing here.</li></ul>' : ''));
  if (s.sky) add('sky', '<h2>The sky today</h2><div class="sky"><div><div class="n">🌅</div><b>' + esc(s.sky.sunrise) + '</b><span>Sunrise</span></div><div><div class="n">🌇</div><b>' + esc(s.sky.sunset) + '</b><span>Sunset</span></div>'
    + '<div><div class="n">☀️</div><b>' + esc(s.sky.daylight) + '</b><span>Daylight</span></div><div><div class="n">' + esc(s.sky.moon.icon) + '</div><b>' + esc(s.sky.moon.name) + '</b><span>Full moon: ' + esc(s.sky.moon.toFull) + '</span></div></div>');
  if (s.school) add('school', '<h2>School · Jarrell ISD</h2><ul class="lines"><li><b>' + esc(s.school.today) + '</b>' + esc(s.school.back || '') + '</li>' + s.school.upcoming.map((u) => '<li>📅 ' + esc(u) + '</li>').join('') + '</ul>');
  if (s.facts && s.facts[0]) add('fact1', factCard(s.facts[0]));
  if (verses[1]) add('verse2', verseCard(verses[1]));
  if (s.space) add('space', '<h2>Space picture of the day</h2><div class="space"><img src="tv/space.img?t=' + encodeURIComponent(token) + '" alt=""><div><b>' + esc(s.space.title) + '</b><p>' + esc(s.space.text) + '</p><small>NASA</small></div></div>');
  if (s.facts && s.facts[1]) add('fact2', factCard(s.facts[1]));
  // 12/18 birthdays coming up (server/tv.js birthdaysCard): days to go and the age they turn; a party look on the day.
  if (s.birthdays && s.birthdays.items && s.birthdays.items.length) {
    const b = s.birthdays, turns = (x) => (x.turns ? (x.days === 0 ? ' is ' : ' turns ') + esc(x.turns) : '');
    const head = b.today && b.today.length ? '<div class="bday-day">🎉 Happy birthday, ' + b.today.map(esc).join(' &amp; ') + '! 🎉</div>' : '';
    add('birthdays', '<h2>' + (head ? 'Birthday today!' : 'Birthdays coming up') + '</h2>' + head + '<ul class="lines bdays">' + b.items.filter((x) => x.days > 0 || !head).map((x) => '<li>' + esc(x.icon) + ' <b>' + esc(x.who) + '</b>' + turns(x)
      + ' <span class="bsub">' + (x.days === 0 ? 'today!' : 'in ' + esc(x.days) + (x.days === 1 ? ' day' : ' days')) + '</span></li>').join('') + '</ul>');
  }
  // 12/18 the Arcade Cup Race (server/tv.js cupCard): places, Cup points, days left; the champion once it's decided.
  if (s.cup && ((s.cup.rows && s.cup.rows.length) || (s.cup.champ && s.cup.champ.length))) {
    const c = s.cup, medal = (p) => ['🥇', '🥈', '🥉'][p - 1] || p + '.';
    const top = c.final ? '<div class="cup-champ">🏆 ' + c.champ.map(esc).join(' &amp; ') + (c.champ.length > 1 ? ' win' : ' wins') + ' the Cup! 🏆</div>'
      : '<div class="cup-left">' + (c.over ? 'The race is over: the winner is named soon' : esc(c.daysLeft) + (c.daysLeft === 1 ? ' day left' : ' days left')) + '</div>';
    add('cup', '<h2>🏆 Arcade Cup Race</h2>' + top + '<ul class="lines cup">' + (c.rows || []).map((r) => '<li>' + medal(r.place) + ' <b>' + esc(r.who) + '</b> <span class="bsub">'
      + esc(r.cup) + (r.cup === 1 ? ' Cup point' : ' Cup points') + '</span></li>').join('') + '</ul>' + (c.prize ? '<div class="cup-prize">Prize: ' + esc(c.prize) + '</div>' : ''));
  }
  if (s.countdowns && s.countdowns.length) add('countdowns', '<h2>Coming up</h2><div class="cd">' + s.countdowns.slice(0, 4).map((c) => '<div><div class="n">' + (c.days === 0 ? '🎉' : c.days) + '</div><div class="u">' + daysLabel(c.days) + '</div><div class="w">' + esc(c.icon + ' ' + c.name) + '</div></div>').join('') + '</div>');
  if (s.church && s.church.length) add('church', '<h2>Church this week</h2><ul class="lines">' + s.church.map((c) => '<li><b>' + esc(c.when) + ' · ' + esc(c.time) + '</b>' + esc(c.what) + '</li>').join('') + '</ul>');
  if (s.packing && s.packing.length) add('packing', '<h2>Before we leave</h2><ul class="lines">' + s.packing.map((t) => '<li>☐ ' + esc(t) + '</li>').join('') + '</ul>');
  if (s.shipped) add('shipped', '<h2>New in Wolf Hall · ' + esc(s.shipped.version) + '</h2><ul class="lines">' + s.shipped.items.map((t) => '<li>✦ ' + esc(t.charAt(0).toUpperCase() + t.slice(1)) + '</li>').join('') + '</ul>');
  if (s.facts && s.facts[2]) add('fact3', factCard(s.facts[2]));
  // 12/3 (Horace: sports, more facts, On this day, traffic and other news).
  if (s.onThisDay) add('onthisday', '<h2>On this day · ' + esc(s.onThisDay.date) + '</h2><div class="fact"><b class="yr">' + esc(s.onThisDay.year) + '</b> ' + esc(s.onThisDay.text) + '</div>');
  if (s.sports) for (let i = 0; i < s.sports.length; i += 4) add('sports', '<h2>Texas sports</h2><ul class="lines sports">' + s.sports.slice(i, i + 4).map((t) => '<li><b>' + esc(t.icon + ' ' + t.name) + (t.record ? ' · ' + esc(t.record) : '') + '</b>'
    + (t.last ? 'Last: ' + esc(t.last) : '') + (t.last && t.next ? ' &nbsp;·&nbsp; ' : '') + (t.next ? 'Next: ' + esc(t.next) : '') + '</li>').join('') + '</ul>');
  if (s.facts && s.facts[3]) add('fact4', factCard(s.facts[3]));
  if (s.traffic) add('traffic', '<h2>Traffic report</h2><ul class="lines">' + s.traffic.map((r) => '<li><b>' + (r.level === 'heavy' ? '🔴' : r.level === 'slow' ? '🟡' : '🟢') + ' ' + esc(r.name) + ' · ' + esc(r.min) + ' min</b>'
    + (r.delay >= 1 ? esc(r.delay) + ' min slower than usual' : 'Roads are clear') + '</li>').join('') + '</ul>');
  if (s.kitchenTip) add('kitchen', '<h2>Pappy&rsquo;s kitchen tip</h2><div class="fact">🍳 ' + esc(s.kitchenTip) + '</div>');
  if (s.facts && s.facts[4]) add('fact5', factCard(s.facts[4]));
  if (s.petTip) add('pet', '<h2>Pet corner</h2><div class="fact">🐾 ' + esc(s.petTip) + '</div>');
  // 12/18 a Spanish word and a kids' riddle of the day (server/tv-words.js). The riddle's answer shows on the next pass
  // through the deck (odd passes), so there's a turn to guess first.
  if (s.spanish) {
    const w = s.spanish;
    add('spanish', '<h2>Spanish word of the day</h2><div class="es"><div class="es-word">' + esc(w.word) + '</div><div class="es-say">say it: ' + esc(w.say)
      + '</div><div class="es-means">' + esc(w.means) + '</div><div class="es-ex">“' + esc(w.example) + '”<span>' + esc(w.exampleEn) + '</span></div></div>');
  }
  if (s.riddle) {
    const show = pass % 2 === 1;
    add('riddle', '<h2>Riddle of the day</h2><div class="riddle"><div class="rq">🤔 ' + esc(s.riddle.q) + '</div>'
      + (show ? '<div class="ra">' + esc(s.riddle.a) + '</div>' : '<div class="rhint">The answer comes up next time around. Guess!</div>') + '</div>');
  }
  if (verses[2]) add('verse3', verseCard(verses[2]));
  const off = new Set(Array.isArray(s.cardsOff) ? s.cardsOff : []);
  const out = [];
  for (const key of cardOrder(s.cardOrder)) if (!off.has(key)) for (const html of by[key] || []) out.push({ kind: 'info', key, html });
  return out;
}

/**
 * 12/18 (Night Shift fit check): keep an information card on the screen. A .card hides overflow, so a long list used to
 * be cut off silently (the Arcade Cup's prize line under five players; 12 chores; 4 stores of shopping). This shrinks
 * the card's text (CSS zoom on an inner .fit box) down to `min`, and if it still spills, hides the last lines of its
 * last list and says "+N more in the Wolf Hall app". Pictures and commercials are never touched. Safe to call again
 * (each call starts from full size). Browser only; returns the zoom used, or null for a card it skips.
 */
export function fitCard(card, min = 0.7) {
  if (!card || (card.dataset.kind && card.dataset.kind !== 'info')) return null;
  let box = card.children.length === 1 && card.firstElementChild.classList.contains('fit') ? card.firstElementChild : null;
  if (!box) { box = card.ownerDocument.createElement('div'); box.className = 'fit'; while (card.firstChild) box.appendChild(card.firstChild); card.appendChild(box); }
  box.style.zoom = '';
  box.querySelectorAll('.fit-more').forEach((e) => e.remove());
  box.querySelectorAll('[data-fit-hidden]').forEach((e) => { e.hidden = false; delete e.dataset.fitHidden; });
  const over = () => card.scrollHeight > card.clientHeight + 1;
  if (!card.clientHeight || !over()) return 1;
  let z = 1;
  while (over() && z > min) { z = Math.max(min, Math.round((z - 0.05) * 100) / 100); box.style.zoom = String(z); }
  const lists = box.querySelectorAll('ul.lines');
  const ul = lists[lists.length - 1];
  if (over() && ul) {
    const lis = [...ul.children], more = card.ownerDocument.createElement('li');
    more.className = 'fit-more'; ul.appendChild(more);
    let n = 0;
    for (let i = lis.length - 1; i > 0 && over(); i--) { lis[i].hidden = true; lis[i].dataset.fitHidden = '1'; n++; more.textContent = '+' + n + ' more in the Wolf Hall app'; }
    if (!n) more.remove();
    // With lines moved off, the rest may fit bigger again: grow back while it still fits.
    while (n && z < 1) { const up = Math.min(1, Math.round((z + 0.05) * 100) / 100); box.style.zoom = String(up); if (over()) { box.style.zoom = String(z); break; } z = up; }
  }
  return z;
}

/**
 * The whole deck for one pass: information cards with slides, photos and commercials mixed in, exactly as the TV plays
 * it. Each item is { kind: 'info'|'slide'|'photo'|'commercial'|'live', key, name?, html }.
 */
export function buildDeck(s, { token = '', pass = 0, now = new Date() } = {}) {
  const cards = infoCards(s, { token, now, pass });
  // 11/24 (Horace: "intermix the commercials and slides so they are not in a row"): slides, photos and commercials
  // take turns, and each lands between information cards, never two in a row.
  const t = encodeURIComponent(token);
  const lists = [
    (s.slides || []).map((n) => ({ kind: 'slide', key: 'slide:' + n, name: n, html: withBackdrop('<div class="slide"><img src="tv/slide/' + encodeURIComponent(n) + '.png?t=' + t + '" alt=""></div>') })),
    (s.photos || []).map((n) => ({ kind: 'photo', key: 'photo:' + n, name: n, html: withBackdrop('<div class="slide photo"><img src="tv/photo/' + encodeURIComponent(n) + '.jpg?t=' + t + '" alt=""></div>') })),
    (s.commercials || []).map((n) => ({ kind: 'commercial', key: 'commercial:' + n, name: n, html: '<video class="ad" src="tv/media/' + encodeURIComponent(n) + '.mp4?t=' + t + '" playsinline preload="metadata"></video>' })),
  ];
  const media = s.live ? [{ kind: 'live', key: 'live', name: String(s.live), html: '<div class="livetag"><i></i>LIVE · ' + esc(s.live) + '</div><div class="livewait">Looking outside...</div><video class="ad cam" playsinline muted></video>' }] : [];
  // Two slides then a family photo, and after every four pictures one commercial; the deck has room for one between
  // each pair of information cards (the live video takes one of the places).
  const room = Math.max(0, cards.length - 1 - media.length), ads = Math.floor(room / 5), pics = room - ads;
  const nPhotos = Math.min(lists[1].length, Math.floor(pics / 3)), nSlides = pics - nPhotos;
  const sl = take(lists[0], pass * nSlides, nSlides), ph = take(lists[1], pass * nPhotos, nPhotos), ad = take(lists[2], pass * ads, ads);
  const pictures = []; while (sl.length || ph.length) { if (sl.length) pictures.push(sl.shift()); if (sl.length) pictures.push(sl.shift()); if (ph.length) pictures.push(ph.shift()); }
  pictures.forEach((p, i) => { media.push(p); if (i % 4 === 3 && ad.length) media.push(ad.shift()); });
  media.push(...ad);
  return mixIn(cards, media);
}
