// The morning briefing as a picture card (12/12, Horace's notepad item 16): big weather icon and temperature, Spend
// Today in big type, bills as chips with amounts, the calendar as a short timeline, a casino line and reminders.
// It reads only the briefing text already saved (emoji-labelled lines, see the morningBriefing routine); it makes no
// money reads of its own. Shared by the server (morning tool, action card -> her desk) and her Morning tab.
// No DOM here, so tests can run it in Node.

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LINE = /^\s*((?:\p{Extended_Pictographic}|[☀-➿])[️‍\p{Extended_Pictographic}]*)?\s*([^:\n]{1,70}?):\s*(.+)$/u;
const MONEY = /\$\s?([\d,]+(?:\.\d{1,2})?)/;
const FILLER = /^(then|and|plus|also|overdue|next|after|with|but|so|due)$/i;
const sentences = (t) => String(t).split(/(?<=[.!?])\s+(?=[A-Z0-9"“$])/).map((s) => s.trim()).filter(Boolean);

/** One briefing line -> { emoji, label, text }, or { text } when it has no "label:" part. */
export function splitLine(line) {
  const m = LINE.exec(line);
  if (!m) return { emoji: '', label: '', text: String(line).trim() };
  return { emoji: m[1] || '', label: m[2].trim(), text: m[3].trim() };
}

/** "Today high 78, sunny, 0% rain. Tonight low 51. ..." -> { temp, low, sky, rain, icon, rest } */
export function parseWeather(text) {
  const t = String(text || '');
  const first = sentences(t)[0] || t;
  const temp = (/\bhigh (?:of |near |around )?(-?\d{1,3})/i.exec(first) || /(-?\d{1,3})\s*°/.exec(first) || /\bhigh (?:of |near |around )?(-?\d{1,3})/i.exec(t))?.[1];
  const low = /\blow (?:of |near |around )?(-?\d{1,3})/i.exec(t)?.[1];
  const rain = /(\d{1,3})\s*% (?:chance of )?(?:rain|precip)/i.exec(first)?.[1];
  const sky = first.replace(/^today[:,]?\s*/i, '').split(',').map((s) => s.trim())
    .filter((s) => s && !/\bhigh\b|\blow\b|%|^\d/.test(s)).join(', ').replace(/\.$/, '');
  const words = (sky || first).toLowerCase();
  const icon = /thunder|storm|lightning/.test(words) ? 'storm'
    : /rain|shower|drizzle|sleet|snow|hail/.test(words) || Number(rain) >= 50 ? 'rain'
      : /cloud|overcast|fog|mist|haze|smoke/.test(words) ? 'cloud' : 'sun';
  const rest = sentences(t).slice(1).filter((x) => !(low != null && /^tonight,? low/i.test(x))).join(' ');
  return { temp: temp == null ? null : Number(temp), low: low == null ? null : Number(low), sky: sky && sky[0].toUpperCase() + sky.slice(1), rain: rain == null ? null : Number(rain), icon, rest };
}

/** The bills line -> { pool, chips: [{ name, amount, when, overdue }] }. Names come from the words before each amount. */
export function parseBills(text) {
  const out = { pool: null, chips: [] };
  for (const s of sentences(text)) {
    const overdue = /\boverdue|past due|\blate\b/i.test(s);
    const re = new RegExp(MONEY.source, 'g');
    let m, from = 0;
    const inSentence = [];
    while ((m = re.exec(s))) {
      const before = s.slice(from, m.index).split(/[.,;:()]|\s(?:and|then)\s/i).pop().trim();
      let words = before.split(/\s+/).filter(Boolean).slice(-4);
      while (words.length && (FILLER.test(words[0]) || !/^[A-Z0-9]/.test(words[0]))) words.shift();
      const name = words.join(' ').replace(/\s+(is|was|of|for)$/i, '');
      const after = s.slice(re.lastIndex);
      const clause = after.split(/[,;]|\.(?:\s|$)|\s(?:and|then)\s/)[0];
      from = re.lastIndex;
      if (/\bpool\b/i.test(name) || (!name && /\bpool\b/i.test(before))) { if (out.pool == null) out.pool = m[1]; continue; }
      if (!name) continue;
      const paren = /^\s*\(([^)]{1,30})\)/.exec(after)?.[1];
      const when = paren ? (/^\d+ days?$/.test(paren) ? `${paren} late` : paren)
        : (/\b(today|tomorrow|tonight)\b/i.exec(clause)?.[1] || /\bon (the \d{1,2}(?:st|nd|rd|th)|\d{1,2}\/\d{1,2})/i.exec(clause)?.[1] || '');
      inSentence.push({ name: name.slice(0, 40), amount: m[1], when, overdue });
    }
    // "Katana's gifts $130 and Taylor's ChatGPT $108.25 on the 16th": a date later in the sentence covers the ones before it
    for (let i = inSentence.length - 1, carry = ''; i >= 0; i--) { if (inSentence[i].when) carry = inSentence[i].when; else if (carry && !inSentence[i].overdue) inSentence[i].when = carry; }
    out.chips.push(...inSentence);
  }
  return out;
}

/** The calendar line -> [{ when, text }] (at most 6). */
export function parseCalendar(text) {
  const TIME = /\b(\d{1,2}(?::\d\d)?\s*(?:AM|PM|a\.m\.|p\.m\.)(?:\s*(?:to|-|–)\s*(?:\d{1,2}(?::\d\d)?\s*(?:AM|PM|a\.m\.|p\.m\.)|noon))?|noon|midnight|all day)/i;
  return String(text || '').split(/;\s+|(?<=[.!?])\s+(?=[A-Z0-9])/).map((s) => s.trim().replace(/\.$/, '')).filter(Boolean).slice(0, 6).map((s) => {
    const time = TIME.exec(s)?.[1] || '';
    const day = /\b(today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.exec(s)?.[1] || '';
    const when = [day && day[0].toUpperCase() + day.slice(1).toLowerCase(), time].filter(Boolean).join(' ');
    const rest = s.replace(TIME, '').replace(/\b(today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i, '').replace(/^[\s,:–-]+|^(at|from)\s+/i, '').trim();
    return { when, text: when && rest ? rest[0].toUpperCase() + rest.slice(1) : s };
  });
}

const SIGN_OFF = /^(🕶️|🕶|📖)/u;
/** The whole briefing -> sections. Returns null when there is nothing to show. */
export function parseBriefing(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const card = { weather: null, extraWeather: [], spend: null, bills: null, billsText: '', calendar: null, casino: null, reminders: null, rows: [], signOff: [] };
  for (const raw of lines) {
    if (SIGN_OFF.test(raw)) { card.signOff.push(raw); continue; }
    const l = splitLine(raw);
    const lab = l.label.toLowerCase();
    if (/weather/.test(lab)) {
      if (!card.weather && /house|home|^weather$/.test(lab)) card.weather = { ...parseWeather(l.text), label: l.label, text: l.text };
      else card.extraWeather.push(l);
    } else if (/spend(ing)? today|safe to spend|free to spend/.test(lab) && MONEY.test(l.text)) card.spend = { amount: MONEY.exec(l.text)[1], text: l.text.replace(/^\$?\s?[\d,]+(\.\d{1,2})?\s*[.,;:-]?\s*/, '') };
    else if (/\bbills?\b/.test(lab) && !card.bills) { card.bills = parseBills(l.text); card.billsText = l.text; card.billsEmoji = l.emoji; }
    else if (/calendar|schedule/.test(lab) && !card.calendar) card.calendar = parseCalendar(l.text);
    else if (/casino|bonus run/.test(lab) || /🎰/u.test(l.emoji)) card.casino = l;
    else if (/remind/.test(lab) || /⏰/u.test(l.emoji)) card.reminders = l;
    else card.rows.push(l);
  }
  if (!card.weather && card.extraWeather.length) { const w = card.extraWeather.shift(); card.weather = { ...parseWeather(w.text), label: w.label, text: w.text }; }
  return card;
}

const ICONS = {
  sun: '<circle cx="32" cy="32" r="11"/><path d="M32 6v8M32 50v8M6 32h8M50 32h8M13.6 13.6l5.7 5.7M44.7 44.7l5.7 5.7M13.6 50.4l5.7-5.7M44.7 19.3l5.7-5.7"/>',
  cloud: '<path d="M19 48h27a10.5 10.5 0 0 0 1-21 14.5 14.5 0 0 0-28-2.4A11.8 11.8 0 0 0 19 48z"/>',
  rain: '<path d="M19 40h27a9.5 9.5 0 0 0 1-19 13 13 0 0 0-26-2.2A10.6 10.6 0 0 0 19 40z"/><path d="M23 47l-3 7M33 47l-3 7M43 47l-3 7"/>',
  storm: '<path d="M19 40h27a9.5 9.5 0 0 0 1-19 13 13 0 0 0-26-2.2A10.6 10.6 0 0 0 19 40z"/><path d="M34 40l-6 9h8l-6 10"/>',
};
const icon = (k) => `<svg class="bc-ico" viewBox="0 0 64 64" aria-hidden="true">${ICONS[k] || ICONS.sun}</svg>`;


/** The card as an HTML fragment (classes styled by public/briefing-card.css), or '' when there is no briefing. No inline styles (her page's policy blocks them). */
export function briefingCardHtml(textOrCard, { day = '' } = {}) {
  const c = typeof textOrCard === 'string' || textOrCard == null ? parseBriefing(textOrCard) : textOrCard;
  if (!c) return '';
  const parts = [];
  const top = [];
  if (c.weather) {
    const w = c.weather;
    const sub = [w.low != null ? `low ${w.low}°` : '', w.rain != null ? `${w.rain}% rain` : ''].filter(Boolean).join(' · ');
    top.push(`<div class="bc-wx">${icon(w.icon)}<div>${w.temp != null ? `<div class="bc-temp">${esc(w.temp)}°</div>` : ''}<div class="bc-sky">${esc(w.sky || w.text)}</div>${sub ? `<div class="bc-sub">${esc(sub)}</div>` : ''}${w.rest ? `<div class="bc-sub">${esc(w.rest)}</div>` : ''}</div></div>`);
  }
  if (c.spend) top.push(`<div class="bc-spend"><h6>Spend today</h6><b>$${esc(c.spend.amount)}</b>${c.spend.text ? `<div class="bc-sub">${esc(c.spend.text)}</div>` : ''}</div>`);
  else if (c.bills?.pool) top.push(`<div class="bc-spend"><h6>The Pool</h6><b>$${esc(c.bills.pool)}</b></div>`);
  if (top.length) parts.push(`<div class="bc-top${top.length === 1 ? ' one' : ''}">${top.join('')}</div>`);
  if (c.bills) {
    const chips = c.bills.chips.map((b) => `<span class="bc-chip${b.overdue ? ' late' : ''}">${esc(b.name)} <b>$${esc(b.amount)}</b>${b.when ? ` <i>${esc(b.when)}</i>` : ''}</span>`).join('');
    parts.push(`<section><h6>${esc(c.billsEmoji || '💵')} Bills</h6>${chips ? `<div class="bc-chips">${chips}</div>` : `<div class="bc-sub">${esc(c.billsText)}</div>`}</section>`);
  }
  if (c.calendar?.length) parts.push(`<section><h6>📅 Calendar</h6><ol class="bc-tl">${c.calendar.map((e) => `<li>${e.when ? `<b>${esc(e.when)}</b>` : ''}${esc(e.text)}</li>`).join('')}</ol></section>`);
  const row = (l) => `<div class="bc-row"><span>${esc(l.emoji || '•')}</span><span>${l.label ? `<b>${esc(l.label)}:</b> ` : ''}${esc(l.text)}</span></div>`;
  if (c.casino) parts.push(`<section><h6>🎰 Casino</h6><div class="bc-rows">${row({ ...c.casino, emoji: c.casino.emoji || '🎰', label: '' })}</div></section>`);
  if (c.reminders) parts.push(`<section><h6>⏰ Reminders</h6><div class="bc-rows">${row({ ...c.reminders, emoji: c.reminders.emoji || '⏰', label: '' })}</div></section>`);
  const rest = [...c.extraWeather, ...c.rows];
  if (rest.length) parts.push(`<section><div class="bc-rows">${rest.map(row).join('')}</div></section>`);
  if (c.signOff.length) parts.push(`<div class="bc-foot">${c.signOff.map(esc).join('<br>')}</div>`);
  return `<div class="bc">${day ? `<h6>${esc(day)}</h6>` : ''}${parts.join('')}</div>`;
}

/** A whole small page for her desk (show_on_screen format "html": its own styles inline, no scripts, no outside links). css = briefing-card.css. */
export function briefingCardDoc(text, { css = '', ...opts } = {}) {
  const frag = briefingCardHtml(text, opts);
  if (!frag) return '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#000}body{padding:6px}${String(css).replace(/<\/style/gi, '')}</style></head><body>${frag}</body></html>`;
}
