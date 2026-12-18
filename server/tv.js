// The house TV (Horace 11/23): this PC drives the TV over its second HDMI, and the TV is seen from across the house,
// so it shows only what's fine for anyone who walks by: no money, no bills, no Pool, nothing private.
// GET /tv/state gathers it in one call; each source is cached, and a source that fails just leaves its panel out.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { workerGet } from './knowledge.js';
import { houseWeather } from './weather.js';
import { MORE_FACTS, onThisDay, kitchenTipOfDay, petTipOfDay, texasSports, trafficReport } from './tv-extra.js';
import { spanishOfDay, riddleOfDay } from './tv-words.js';

const cache = new Map();
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.v;
  try { const v = await fn(); cache.set(key, { at: Date.now(), v }); return v; }
  catch { return hit ? hit.v : null; }
}

// Lines from the day-ahead that are fine on a shared screen. Money never shows on the TV.
export const PRIVATE_LINE = /\$|bill|pool|budget|spend|balance|pay(ments?|days?|check)?\b|money|debt|credit|loan|gambl|casino|botanical|health|med(s|ication)?\b|gift/i;
export function publicLines(lines = []) {
  return lines.filter((l) => l && typeof l.t === 'string' && !/^(bills|money|pool|budget|health|gifts?)$/i.test(l.k || '') && !PRIVATE_LINE.test(l.t))
    .map((l) => l.t).slice(0, 6);
}

// Birthdays and the big days (from Horace 11/23). Month is 1-12.
export const BIG_DAYS = [
  { name: 'Jake\'s birthday', m: 2, d: 7, icon: '🎂' }, { name: 'Tatiyana\'s birthday', m: 3, d: 27, icon: '🎂' },
  { name: 'Taylor\'s birthday', m: 5, d: 3, icon: '🎂' }, { name: 'Kai\'s birthday', m: 6, d: 22, icon: '🎂' },
  { name: 'Katana\'s birthday', m: 8, d: 24, icon: '🎂' }, { name: 'Horace\'s birthday', m: 9, d: 27, icon: '🎂' },
  { name: 'Christmas', m: 12, d: 25, icon: '🎄' }, { name: 'New Year\'s Day', m: 1, d: 1, icon: '🎆' },
  { name: 'Independence Day', m: 7, d: 4, icon: '🎇' }, { name: 'Halloween', m: 10, d: 31, icon: '🎃' },
];
// One-off days with a real date (Night Shift 12/17): shown only in the GAME_DAY_LEAD days before, then gone.
// Sooners bowl: Citrus Bowl vs Wisconsin, Sat 1/2/2027 11 AM CT on ABC (data/night-ideas/2026-12-16-sooners-bowl.md).
export const ONE_OFF_DAYS = [
  { name: 'Sooners bowl game (11 AM)', date: '2027-01-02', icon: '🏈' },
];
export const GAME_DAY_LEAD = 21;
/** Thanksgiving: the 4th Thursday of November. */
function thanksgiving(y) { const d = new Date(y, 10, 1); const first = (11 - d.getDay()) % 7 + 1; return new Date(y, 10, first + 21); }
export function countdowns(now = new Date(), n = 5) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const next = (m, d) => { let t = new Date(today.getFullYear(), m - 1, d); if (t < today) t = new Date(today.getFullYear() + 1, m - 1, d); return t; };
  const items = BIG_DAYS.map((b) => ({ name: b.name, icon: b.icon, date: next(b.m, b.d) }));
  let tg = thanksgiving(today.getFullYear()); if (tg < today) tg = thanksgiving(today.getFullYear() + 1);
  items.push({ name: 'Thanksgiving', icon: '🦃', date: tg });
  for (const o of ONE_OFF_DAYS) {
    const [y, m, d] = o.date.split('-').map(Number), t = new Date(y, m - 1, d), left = Math.round((t - today) / 86400000);
    if (left >= 0 && left <= GAME_DAY_LEAD) items.push({ name: o.name, icon: o.icon, date: t });
  }
  return items.map((i) => ({ name: i.name, icon: i.icon, date: i.date.toISOString().slice(0, 10), days: Math.round((i.date - today) / 86400000) }))
    .sort((a, b) => a.days - b.days).slice(0, n);
}

// Christmas mode (Horace 12/13): while "Girls are here" is on in December, the deck opens with a Christmas card for
// Tatiyana and Katana and the page puts on its lights and snow. Family-friendly only: their names and a countdown, never
// money, gifts or anything private. `here` is GET /kid/here's { on }. Off, or not December: null (today's TV).
export const GIRLS = ['Tatiyana', 'Katana'];
export function christmasMode(now = new Date(), here = null) {
  if (!here || here.on !== true || now.getMonth() !== 11) return null;
  const today = new Date(now.getFullYear(), 11, now.getDate()), xmas = new Date(now.getFullYear(), 11, 25);
  const days = Math.round((xmas - today) / 86400000);
  // After Christmas (Night Shift 12/17): count sleeps to New Year's Day, and say so on New Year's Eve, instead of one
  // line all week. The card still runs only in December.
  const toNY = 32 - now.getDate();
  const line = days > 1 ? days + ' sleeps until Christmas' : days === 1 ? 'Christmas is tomorrow!' : days === 0 ? 'Merry Christmas!'
    : toNY === 1 ? 'Happy New Year\'s Eve!' : toNY + ' sleeps until New Year\'s Day';
  return { names: GIRLS.slice(), days: Math.max(0, days), line, after: days < 0 };
}

// The girls' Christmas break plan (Night Shift 12/17, from data/night-ideas/2026-12-16-christmas-break-girls.md): while
// Girls are here is on, a card shows today's ideas and tomorrow's. Ideas, not a schedule ("pick and mix"). Family-friendly
// only: no money, prizes, costs or anything private. Dates are this season's (the stay is saved as 12/25-1/1; 1/2 and
// 1/3 show only if the stay runs long). Change the lines here; a day not listed shows no card.
export const BREAK_PLAN = {
  '2026-12-25': { title: 'Christmas Day', ideas: [['Morning', 'Stockings and presents'], ['Afternoon', 'Cook the Christmas meal together'], ['Evening', 'Christmas movie night']] },
  '2026-12-26': { title: 'Saturday', ideas: [['Morning', 'Sleep in, then pancakes or breakfast hash'], ['Afternoon', 'Walk The Land with Leia and Snowball and take pictures for a map of it'], ['Evening', 'Board and card game night']] },
  '2026-12-27': { title: 'Sunday', ideas: [['Morning', 'Church'], ['Afternoon', 'Thank-you notes or drawings'], ['Evening', 'A read-aloud or an audiobook']] },
  '2026-12-28': { title: 'Monday', ideas: [['Morning', 'Maybe a trip to the library in Taylor and a park'], ['Evening', 'Arcade Cup games in the app']] },
  '2026-12-29': { title: 'Tuesday', ideas: [['Day', 'A quiet day at home'], ['Evening', 'Dinner together']] },
  '2026-12-30': { title: 'Wednesday', ideas: [['Morning', 'Bake something in the air fryer'], ['Afternoon', 'Year in review: pick your 5 best photos of 2026'], ['Evening', 'Movie night']] },
  '2026-12-31': { title: 'New Year\'s Eve', ideas: [['Morning', 'Tidy up together and do chores'], ['Afternoon', 'Make paper hats and noisemakers'], ['Evening', 'Bonfire out back (if there\'s no burn ban) and count down to midnight']] },
  '2027-01-01': { title: 'New Year\'s Day', ideas: [['Morning', 'Pancakes, and write 3 goals each for 2027'], ['Afternoon', 'Pack up']] },
  '2027-01-02': { title: 'Saturday', ideas: [['Day', 'Lazy day: games and a movie']] },
  '2027-01-03': { title: 'Sunday', ideas: [['Morning', 'Church'], ['Evening', 'Meteor shower tonight! Best around 9:30 PM out back. Bring blankets']] },
};
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
/** Today's and tomorrow's break ideas, or null (Girls are here off, or a day with no plan). */
export function breakPlan(now = new Date(), here = null, plan = BREAK_PLAN) {
  if (!here || here.on !== true) return null;
  const t = plan[ymd(now)];
  if (!t) return null;
  const n = plan[ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))];
  const lines = (d) => d.ideas.map(([when, what]) => ({ when, what }));
  return { names: GIRLS.slice(), today: { title: t.title, ideas: lines(t) }, tomorrow: n ? { title: n.title, ideas: lines(n) } : null };
}
// Girls are here is read in December and on 1/1-1/3 (the break plan runs to 1/3).
export const hereSeason = (now) => now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 3);

// The church week (Horace 11/23). day: 0 = Sunday.
export const CHURCH_WEEK = [
  { day: 0, time: '9:30 AM', what: 'Bible study' }, { day: 0, time: '10:30 AM', what: 'Sunday service (leave by 8:30)' },
  { day: 1, time: 'Evening', what: 'Ephesians class' }, { day: 3, time: 'Evening', what: 'Wednesday night service' },
  { day: 4, time: 'Evening', what: 'Bible History' },
];
export function churchNext(now = new Date(), n = 3) {
  const out = [];
  for (let i = 0; i < 7 && out.length < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    for (const c of CHURCH_WEEK) if (c.day === d.getDay() && out.length < n) out.push({ when: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long' }), time: c.time, what: c.what });
  }
  return out;
}

// Short ESV verses (Horace reads the ESV). 11/24 (Horace: "more verses"): three a day on the TV, morning to night.
export const VERSES = [
  ['Ephesians 2:8', 'For by grace you have been saved through faith. And this is not your own doing; it is the gift of God.'],
  ['Psalm 118:24', 'This is the day that the LORD has made; let us rejoice and be glad in it.'],
  ['Joshua 24:15', 'But as for me and my house, we will serve the LORD.'],
  ['Proverbs 3:5', 'Trust in the LORD with all your heart, and do not lean on your own understanding.'],
  ['Philippians 4:13', 'I can do all things through him who strengthens me.'],
  ['Ephesians 4:32', 'Be kind to one another, tenderhearted, forgiving one another, as God in Christ forgave you.'],
  ['Psalm 46:10', 'Be still, and know that I am God.'],
  ['Colossians 3:23', 'Whatever you do, work heartily, as for the Lord and not for men.'],
  ['1 Thessalonians 5:18', 'Give thanks in all circumstances; for this is the will of God in Christ Jesus for you.'],
  ['Isaiah 40:31', 'But they who wait for the LORD shall renew their strength; they shall mount up with wings like eagles.'],
  ['John 3:16', 'For God so loved the world, that he gave his only Son, that whoever believes in him should not perish but have eternal life.'],
  ['Psalm 23:1', 'The LORD is my shepherd; I shall not want.'],
  ['Romans 8:28', 'And we know that for those who love God all things work together for good, for those who are called according to his purpose.'],
  ['Jeremiah 29:11', 'For I know the plans I have for you, declares the LORD, plans for welfare and not for evil, to give you a future and a hope.'],
  ['Matthew 11:28', 'Come to me, all who labor and are heavy laden, and I will give you rest.'],
  ['Psalm 119:105', 'Your word is a lamp to my feet and a light to my path.'],
  ['Proverbs 17:17', 'A friend loves at all times, and a brother is born for adversity.'],
  ['Romans 12:12', 'Rejoice in hope, be patient in tribulation, be constant in prayer.'],
  ['1 John 4:19', 'We love because he first loved us.'],
  ['Galatians 6:9', 'And let us not grow weary of doing good, for in due season we will reap, if we do not give up.'],
  ['Psalm 34:8', 'Oh, taste and see that the LORD is good! Blessed is the man who takes refuge in him!'],
  ['Micah 6:8', 'He has told you, O man, what is good; and what does the LORD require of you but to do justice, and to love kindness, and to walk humbly with your God?'],
  ['Hebrews 13:8', 'Jesus Christ is the same yesterday and today and forever.'],
  ['Isaiah 41:10', 'Fear not, for I am with you; be not dismayed, for I am your God; I will strengthen you, I will help you, I will uphold you with my righteous right hand.'],
  ['Psalm 37:4', 'Delight yourself in the LORD, and he will give you the desires of your heart.'],
  ['Matthew 5:16', 'In the same way, let your light shine before others, so that they may see your good works and give glory to your Father who is in heaven.'],
  ['Proverbs 16:3', 'Commit your work to the LORD, and your plans will be established.'],
  ['Lamentations 3:22-23', 'The steadfast love of the LORD never ceases; his mercies never come to an end; they are new every morning; great is your faithfulness.'],
  ['2 Corinthians 5:17', 'Therefore, if anyone is in Christ, he is a new creation. The old has passed away; behold, the new has come.'],
  ['Philippians 4:6', 'Do not be anxious about anything, but in everything by prayer and supplication with thanksgiving let your requests be made known to God.'],
  ['James 1:19', 'Know this, my beloved brothers: let every person be quick to hear, slow to speak, slow to anger.'],
  ['Psalm 121:1-2', 'I lift up my eyes to the hills. From where does my help come? My help comes from the LORD, who made heaven and earth.'],
  ['Proverbs 22:6', 'Train up a child in the way he should go; even when he is old he will not depart from it.'],
  ['1 Corinthians 13:4', 'Love is patient and kind; love does not envy or boast; it is not arrogant.'],
  ['Romans 15:13', 'May the God of hope fill you with all joy and peace in believing, so that by the power of the Holy Spirit you may abound in hope.'],
  ['Psalm 28:7', 'The LORD is my strength and my shield; in him my heart trusts, and I am helped.'],
  ['Joshua 1:9', 'Be strong and courageous. Do not be frightened, and do not be dismayed, for the LORD your God is with you wherever you go.'],
  ['Matthew 6:33', 'But seek first the kingdom of God and his righteousness, and all these things will be added to you.'],
  ['Psalm 100:4', 'Enter his gates with thanksgiving, and his courts with praise! Give thanks to him; bless his name!'],
  ['Colossians 3:14', 'And above all these put on love, which binds everything together in perfect harmony.'],
  ['Nehemiah 8:10', 'Do not be grieved, for the joy of the LORD is your strength.'],
  ['Psalm 107:1', 'Oh give thanks to the LORD, for he is good, for his steadfast love endures forever!'],
  ['John 14:27', 'Peace I leave with you; my peace I give to you. Not as the world gives do I give to you. Let not your hearts be troubled, neither let them be afraid.'],
  ['Proverbs 15:1', 'A soft answer turns away wrath, but a harsh word stirs up anger.'],
  ['Zephaniah 3:17', 'The LORD your God is in your midst, a mighty one who will save; he will rejoice over you with gladness.'],
];
export function verseOfDay(now = new Date()) {
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  const [ref, text] = VERSES[day % VERSES.length];
  return { ref, text };
}
/** Three different verses for today (17 apart in the list, so neighbouring days don't repeat). */
export function versesOfDay(now = new Date(), n = 3) {
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return Array.from({ length: n }, (_, i) => { const [ref, text] = VERSES[(day * n + i * 17) % VERSES.length]; return { ref, text }; });
}

// "Did you know?" (11/24, Horace: "more informative data"): kid-friendly, family-safe facts, a few a day.
export const FACTS = [
  'Texas is so big that El Paso is closer to San Diego than it is to Beaumont.',
  'The Texas state tree is the pecan, and Texas grows more pecans than almost any other state.',
  'A bolt of lightning is about five times hotter than the surface of the sun.',
  'Honey never spoils: archaeologists have found honey in ancient Egyptian tombs that was still good to eat.',
  'Octopuses have three hearts and blue blood.',
  'Bluebonnets, the Texas state flower, bloom from March to May.',
  'The Moon moves about 1.5 inches farther from Earth every year.',
  'A group of flamingos is called a flamboyance.',
  'Your heart beats about 100,000 times a day.',
  'Dogs can smell about 10,000 to 100,000 times better than people.',
  'Cats spend about two thirds of their lives asleep.',
  'The Lone Star flag was adopted in 1839, when Texas was still its own country, the Republic of Texas.',
  'Sound travels about four times faster in water than in air.',
  'A single cloud can weigh more than a million pounds.',
  'Bananas are berries, but strawberries are not.',
  'The Eiffel Tower can grow about six inches taller in summer heat.',
  'Armadillos can hold their breath for about six minutes.',
  'The Colorado River, which runs through Austin, is the longest river that starts and ends in Texas.',
  'Sea otters hold hands while they sleep so they do not drift apart.',
  'There are more trees on Earth than stars in the Milky Way.',
  'A day on Venus is longer than a year on Venus.',
  'The San Antonio River Walk opened in 1941.',
  'Hummingbirds are the only birds that can fly backwards.',
  'An adult has 206 bones; a newborn baby has about 300 that fuse as they grow.',
  'The Gutenberg Bible, printed around 1455, was one of the first books printed with movable type in Europe.',
  'The Bible has been translated, in whole or in part, into more than 3,000 languages.',
  'The Ford F-Series pickup has been America’s best-selling vehicle for more than 40 years.',
  'Chess has more possible games than there are atoms in the observable universe.',
  'A barbecue brisket can smoke for 12 hours or more.',
  'The Dallas Cowboys have won five Super Bowls.',
];
// 12/3: plus MORE_FACTS (tv-extra.js), five a day.
export const ALL_FACTS = FACTS.concat(MORE_FACTS);
export function factsOfDay(now = new Date(), n = 5) {
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return Array.from({ length: n }, (_, i) => ALL_FACTS[(day * n + i * 11) % ALL_FACTS.length]);
}

// Sunrise and sunset (NOAA's simple formula) for central Texas: Austin's public city center, never the house.
const SUN_AT = { lat: 30.27, lon: -97.74 };
export function sunTimes(now = new Date(), { lat, lon } = SUN_AT) {
  const rad = Math.PI / 180, day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 0)) / 86400000);
  const g = 2 * Math.PI / 365 * (day - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
  const utcMin = (sign) => 720 - 4 * (lon + sign * ha) - eq; // minutes after UTC midnight
  const at = (m) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + m * 60000);
  const fmt = (d) => d.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
  const rise = at(utcMin(1)), set = at(utcMin(-1)), mins = Math.round((set - rise) / 60000);
  return { sunrise: fmt(rise), sunset: fmt(set), daylight: `${Math.floor(mins / 60)}h ${mins % 60}m` };
}
/** The Moon's phase from a known new moon (Jan 6, 2000 18:14 UTC). */
export function moonPhase(now = new Date()) {
  const age = (((now - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) % 29.530588853 + 29.530588853) % 29.530588853;
  const names = [['🌑', 'New moon'], ['🌒', 'Waxing crescent'], ['🌓', 'First quarter'], ['🌔', 'Waxing gibbous'], ['🌕', 'Full moon'], ['🌖', 'Waning gibbous'], ['🌗', 'Last quarter'], ['🌘', 'Waning crescent']];
  const [icon, name] = names[Math.floor((age / 29.530588853) * 8 + 0.5) % 8];
  const toFull = Math.round(((14.765 - age) + 29.530588853) % 29.530588853);
  return { icon, name, toFull: name === 'Full moon' || toFull === 0 || toFull >= 29 ? 'Tonight' : toFull === 1 ? '1 day' : `${toFull} days` };
}

/** The next forecast periods (NWS) for the forecast card: name, temp, short text, rain chance.
 *  alertsOk false (Wolf Hall v534: only the alerts call missed) sets alertsMissed, so an empty list isn't read as no warnings. */
export function forecastCard(periods = [], alerts = [], n = 6, alertsOk = true) {
  const out = (periods || []).slice(0, n).filter((p) => Number.isFinite(Number(p?.temperature)))
    .map((p) => ({ name: p.name, temp: p.temperature, text: p.shortForecast, rain: Number(p?.probabilityOfPrecipitation?.value) || 0, day: !!p.isDaytime }));
  const events = [...new Set((alerts || []).map((a) => String(a?.event || '').trim()).filter(Boolean))].slice(0, 3);
  return out.length ? { periods: out, alerts: events, alertsMissed: alertsOk === false && !events.length } : null;
}

/** School for the girls (Jarrell ISD calendar): today, when they're back, the next days off. No attendance, ever. */
export function schoolCard(s, now = new Date()) {
  if (!s?.ok || s.yearOver) return null;
  const label = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const today = s.day?.school ? 'School today' : `No school today${s.day?.why && !/weekend|summer/.test(s.day.why) ? ` (${s.day.why})` : ''}`;
  return { today, back: s.back ? `Back to school ${label(s.back)}` : null,
    upcoming: (s.upcoming || []).filter((u) => u && (u.title || u.label)).slice(0, 3).map((u) => `${u.when || u.range || label(u.from || u.date)}: ${u.title || u.label}`) };
}

// NASA's Astronomy Picture of the Day (free; DEMO_KEY is fine at one call a day). Images only.
export async function spacePicture({ fetchImpl = fetch } = {}) {
  const r = await fetchImpl('https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY', { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('APOD ' + r.status);
  const d = await r.json();
  // Only a real APOD image (the feed sometimes answers with NASA's logo instead).
  if (d.media_type !== 'image' || !/^https:\/\/apod\.nasa\.gov\/apod\/image\//.test(d.url || '') || !d.explanation) throw new Error('no picture today');
  const words = String(d.explanation || '').split(/(?<=\.)\s+/).slice(0, 2).join(' ');
  return { title: d.title, url: d.url, text: words.length > 320 ? words.slice(0, 317) + '...' : words };
}

// 12/18: a long name is cut at a word, with "…", never mid-word. The live House Projects card showed
// "Mount 3 indoor Blink cameras - front doo" and "Blink Cameras - Connect to Wolf Hall + t". The result is at most n
// characters; a single word longer than that is still cut to fit; a trailing dash, comma or "+" goes before the "…".
export function cutWords(t, n) {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const room = s.slice(0, n - 1);
  const sp = room.lastIndexOf(' ');
  const head = (sp >= Math.floor(n / 2) ? room.slice(0, sp) : room).replace(/[\s\-–—,;:+&/(]+$/, '');
  return (head || room) + '…';
}

// 12/18 (Horace 12/17: kitchen TV slides) Today's chores, from Wolf Hall's GET/chores (read-only). Only what is on
// today: the daily chores, weekly ones due today and a one-time chore on its days, grouped by who has it, with a done
// check. Chore names, who and done only: no XP, no edit rights, no tick times. A chore whose name trips PRIVATE_LINE
// (a money word added by hand) is left out, because the girls see this screen.
const CHORE_WHO = ['Horace', 'Taylor', 'Jake', 'Anyone'];
const CHORE_WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function choresCard(d, n = 12) {
  if (!d?.ok || d.away || !Array.isArray(d.rooms) || !/^\d{4}-\d{2}-\d{2}$/.test(d.today || '')) return null;
  const weekday = CHORE_WEEKDAY[new Date(d.today + 'T12:00:00Z').getUTCDay()];
  const all = d.rooms.flatMap((r) => (Array.isArray(r?.chores) ? r.chores : [])).filter((c) => c && typeof c.name === 'string' && c.name.trim() && !PRIVATE_LINE.test(c.name));
  const onToday = (c) => c.every === 'daily' || (c.every === 'weekly' && c.day === weekday) || (c.every === 'once' && (c.status === 'due' || c.status === 'late' || (c.status === 'done' && c.date <= d.today && d.today <= c.until)));
  const today = all.filter(onToday).slice(0, n);
  if (!today.length) return null;
  const people = [];
  for (const who of [...CHORE_WHO, ...new Set(today.map((c) => c.who))]) {
    if (people.some((p) => p.who === who)) continue;
    const chores = today.filter((c) => c.who === who).map((c) => ({ name: cutWords(c.name, 80), done: c.status === 'done', ...(c.covering ? { covering: String(c.covering) } : {}) }));
    if (chores.length) people.push({ who: String(who), chores });
  }
  const weekLeft = all.filter((c) => c.every === 'weekly' && c.day !== weekday && c.status !== 'done').length;
  return { people, done: today.filter((c) => c.status === 'done').length, total: today.length, weekLeft };
}

// 12/18 (Horace 12/17: kitchen TV slides) What's for dinner, from Wolf Hall's GET /provisions/cook (read-only, the
// cooking rota and "dinner's decided"). Tonight's cook, the dish once it's decided (and its time and note), then who
// cooks the next 6 nights. The meal plan itself lives on each phone, so the rota is what the house shares. Names, dishes
// and notes only; any text that trips PRIVATE_LINE (a money word typed by hand) is left off, because the girls see this.
const DINNER_COOKS = ['Horace', 'Taylor', 'Jake'];
const dinnerText = (t, n) => (typeof t === 'string' && t.trim() && !PRIVATE_LINE.test(t) ? cutWords(t, n) : '');
export function dinnerCard(d) {
  if (!d?.ok || !d.today || !/^\d{4}-\d{2}-\d{2}$/.test(d.today.date || '')) return null;
  const cook = (x) => (DINNER_COOKS.includes(x?.cook) ? x.cook : '');
  const t = d.today, dec = t.decided && t.decided.date === t.date ? t.decided : null;
  const tonight = { day: String(t.day || ''), cook: cook(t), note: dinnerText(t.note, 60), what: dec ? dinnerText(dec.what, 80) : '', time: dec ? dinnerText(dec.time, 20) : '', dishNote: dec ? dinnerText(dec.note, 120) : '', usual: dec ? '' : dinnerText(d.time, 20) };
  const week = (Array.isArray(d.week) ? d.week : []).filter((w) => w && w.date > t.date).slice(0, 6)
    .map((w) => ({ day: String(w.day || '').slice(0, 3), cook: cook(w), note: dinnerText(w.note, 40) }));
  if (!tonight.cook && !tonight.what && !week.some((w) => w.cook)) return null;
  return { tonight, week };
}

// 12/18 (Horace 12/17: kitchen TV slides) Birthdays coming up: family and pets, with days to go and the age they turn.
// The dates are the household's own (CLAUDE.md, from the Kids and Pet Profiles); a birth year is kept only where it is
// on record, so Horace's and Taylor's cards show no age. The next `n` within `within` days; on the day the TV puts on a
// happy-birthday look. Names, ages and days only (the girls see this screen).
export const BIRTHDAYS = [
  { who: 'Horace', m: 9, d: 27 }, { who: 'Taylor', m: 5, d: 3 },
  { who: 'Tatiyana', y: 2013, m: 3, d: 27 }, { who: 'Katana', y: 2014, m: 8, d: 24 },
  { who: 'Jake', y: 2008, m: 2, d: 7 }, { who: 'Kai', y: 2021, m: 6, d: 22 },
  { who: 'Leia', y: 2026, m: 2, d: 15, pet: '🐶' }, { who: 'Snowball', y: 2020, m: 4, d: 16, pet: '🐶' }, { who: 'Luke', y: 2022, m: 10, d: 24, pet: '🐱' },
];
export function birthdaysCard(now = new Date(), { n = 3, within = 60, list = BIRTHDAYS } = {}) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const items = list.map((b) => {
    let y = today.getFullYear(), t = new Date(y, b.m - 1, b.d);
    // Feb 29: kept on Feb 28 in other years (Date would roll it to Mar 1).
    if (t.getMonth() !== b.m - 1) t = new Date(y, b.m - 1, 28);
    if (t < today) { y += 1; t = new Date(y, b.m - 1, b.d); if (t.getMonth() !== b.m - 1) t = new Date(y, b.m - 1, 28); }
    const days = Math.round((t - today) / 86400000);
    return { who: b.who, icon: b.pet || '🎂', pet: !!b.pet, days, date: y + '-' + String(b.m).padStart(2, '0') + '-' + String(b.d).padStart(2, '0'), ...(b.y ? { turns: y - b.y } : {}) };
  }).filter((b) => b.days <= within && (b.turns === undefined || b.turns > 0)).sort((a, b) => a.days - b.days || a.who.localeCompare(b.who)).slice(0, n);
  if (!items.length) return null;
  return { items, today: items.filter((b) => b.days === 0).map((b) => b.who) };
}

// 12/18 (Horace 12/17: kitchen TV slides) The Arcade Cup Race leaderboard, from Wolf Hall's GET /kid/games/race (v853,
// read-only: names, Cup points, places, days left). The $50 prize line is Horace's one money exception (12/2: shown to
// everyone, the girls too), so it is a fixed line here, shown only when the worker's prize is exactly that one; nothing
// else about money ever reaches this card. Only the five Arcade players' names; top 5; the champion for 14 days after.
export const CUP_PLAYERS = ['Horace', 'Taylor', 'Jake', 'Tatiyana', 'Katana'];
export const CUP_PRIZE = '$50 and the Cup Trophy';
export function cupCard(d, now = new Date(), n = 5) {
  const r = d?.ok ? d.race : null;
  if (!r || !Array.isArray(r.rows) || !/^\d{4}-\d{2}-\d{2}$/.test(r.end || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.start || '')) return null;
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  if (today < r.start) return null;
  const gone = Math.round((new Date(today + 'T12:00:00') - new Date(r.end + 'T12:00:00')) / 86400000);
  if (gone > 14) return null; // the champion stays up two weeks, then the card goes quiet until a new race
  const num = (x) => (Number.isFinite(+x) && +x >= 0 ? Math.floor(+x) : 0);
  const rows = r.rows.filter((x) => x && CUP_PLAYERS.includes(x.who)).map((x) => ({ who: x.who, cup: num(x.cup), place: Math.max(1, num(x.place)) }))
    .sort((a, b) => a.place - b.place || a.who.localeCompare(b.who)).slice(0, n);
  const champ = r.final && Array.isArray(r.champ) ? r.champ.filter((w) => CUP_PLAYERS.includes(w)) : [];
  if (!rows.length && !champ.length) return null;
  const left = gone > 0 ? 0 : Math.round((new Date(r.end + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000) + 1;
  return { rows, daysLeft: left, over: gone > 0, final: champ.length > 0, champ, ...(r.prize === CUP_PRIZE ? { prize: CUP_PRIZE } : {}) };
}

// 12/18 (Horace 12/17: kitchen TV slides) What we're out of, from Wolf Hall's GET /provisions (read-only): the open NEED
// items, grouped by store, with who added each. Item names and names only: never the amount line, prices, budgets or the
// bought list (the girls see this screen). An item that trips PRIVATE_LINE or the grown-ups' list is left off, a store
// name that trips it reads "Other stores", and only household first names are shown.
const NEED_WHO = ['Horace', 'Taylor', 'Jake', 'Tatiyana', 'Katana', 'Kai'];
const NEED_ADULT = /\bcig|tobacco|\bvape|nicotine|\bbeer|\bwine\b|liquor|whiskey|vodka|alcohol|condom|lotter|scratch.?off/i;
const NEED_STORE_ORDER = ['Walmart', 'HEB', 'Either'];
// 12/18: who added it. A household first name in any case ("jake" -> "Jake"), or "the Oracle" for items she added
// ("The Oracle", "Oracle", "the oracle"); anything else (an email, a device, a stranger's name) shows no name.
export function needWho(v) {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!t) return '';
  if (t === 'oracle' || t === 'the oracle') return 'the Oracle';
  return NEED_WHO.find((n) => n.toLowerCase() === t) || '';
}
export function needCard(d, perStore = 6, maxStores = 4) {
  if (!d?.ok || !Array.isArray(d.list)) return null;
  const clean = (t, n) => (typeof t === 'string' && t.trim() && !PRIVATE_LINE.test(t) && !NEED_ADULT.test(t) ? cutWords(t, n) : '');
  const groups = new Map();
  for (const r of d.list) {
    if (!r || (r.kind || 'Need') !== 'Need' || (r.status || 'Open') !== 'Open') continue;
    const item = clean(r.item, 40);
    if (!item) continue;
    const raw = typeof r.store === 'string' && r.store.trim() ? r.store.trim() : 'Either';
    const store = NEED_STORE_ORDER.includes(raw) ? raw : (clean(raw, 24) || 'Other stores');
    if (!groups.has(store)) groups.set(store, []);
    const g = groups.get(store);
    if (!g.some((x) => x.item.toLowerCase() === item.toLowerCase())) g.push({ item, who: needWho(r.addedBy) });
  }
  if (!groups.size) return null;
  const rank = (k) => { const i = NEED_STORE_ORDER.indexOf(k); return i >= 0 ? i : 10; };
  const keys = [...groups.keys()].sort((a, b) => rank(a) - rank(b) || (a === 'Other stores') - (b === 'Other stores') || a.localeCompare(b));
  const total = [...groups.values()].reduce((n, g) => n + g.length, 0);
  const stores = keys.slice(0, maxStores).map((k) => ({ store: k === 'Either' ? 'Any store' : k, items: groups.get(k).slice(0, perStore), more: Math.max(0, groups.get(k).length - perStore) }));
  const shown = stores.reduce((n, g) => n + g.items.length, 0);
  return { total, stores, more: total - shown };
}

// 12/18 (Horace 12/17: kitchen TV slides) House Projects progress, from Wolf Hall's GET /homestead and each picked
// project's GET /homestead/:id/items (read-only). Name, status, steps done of total and the next open step only: never
// Estimated Cost, Actual Cost Spent, the materials' prices or matTotal/matToGet (the girls see this screen). A project
// or step whose text trips PRIVATE_LINE is left off; only household first names show.
const PROJ_RANK = { 'In Progress': 0, Sourcing: 1, Planning: 2, Idea: 3 };
const PROJ_WHO = ['Horace', 'Taylor', 'Jake', 'Tatiyana', 'Katana', 'Kai'];
/** The open projects worth a TV line (not Done; an Idea only once it has steps), busiest first, at most n. */
export function pickProjects(d, n = 4) {
  if (!Array.isArray(d?.projects)) return [];
  const open = d.projects.filter((p) => p && p.id && typeof p.name === 'string' && p.name.trim() && !PRIVATE_LINE.test(p.name)
    && p.status in PROJ_RANK && (p.status !== 'Idea' || (p.progress?.steps || 0) > 0));
  return open.map((p, i) => ({ p, i })).sort((a, b) => PROJ_RANK[a.p.status] - PROJ_RANK[b.p.status] || a.i - b.i).slice(0, n).map((x) => x.p);
}
export function projectsCard(picked, itemsById = {}) {
  const clean = (t, n) => (typeof t === 'string' && t.trim() && !PRIVATE_LINE.test(t) ? cutWords(t, n) : '');
  const rows = [];
  for (const p of picked || []) {
    const name = clean(p.name, 40);
    if (!name) continue;
    const it = itemsById[p.id];
    const steps = Array.isArray(it?.steps) ? it.steps.filter((x) => x && typeof x.step === 'string') : null;
    const total = steps ? steps.length : Number.isFinite(p.progress?.steps) ? p.progress.steps : 0;
    const done = steps ? steps.filter((x) => x.done).length : Number.isFinite(p.progress?.stepsDone) ? p.progress.stepsDone : 0;
    const nx = steps ? steps.find((x) => !x.done) : null;
    const next = nx ? clean(nx.step, 60) : '';
    const nextWho = nx && PROJ_WHO.includes(nx.who) ? nx.who : '';
    const who = (Array.isArray(p.who) ? p.who : []).filter((w) => PROJ_WHO.includes(w)).slice(0, 3);
    rows.push({ name, status: p.status, done, total, ...(next ? { next } : {}), ...(nextWho && next ? { nextWho } : {}), who });
  }
  return rows.length ? { rows } : null;
}

// 12/18 (Horace 12/17: kitchen TV slides) Pet care, from Wolf Hall's GET /pets/care (read-only, dates only, never a cost):
// flea & tick, heartworm and the yearly vet visit for each pet, overdue and due first, then the next ones coming up. Only
// rows with a due date: an "ask Horace" or not-started row is a job for the app, not the kitchen, and the heat-cycle row
// never shows (the girls and Kai see this screen). The card shows only when something is due within 30 days. Pet names, the care, the product name and who gave it last only.
const PET_CARE_KINDS = ['flea', 'heartworm', 'vet'];
const PET_CARE_WHO = ['Horace', 'Taylor', 'Jake'];
const PET_CARE_ICON = { flea: '🐜', heartworm: '❤️', vet: '🩺' };
const PET_CARE_STATUS = ['overdue', 'due', 'soon', 'ok'];
const isoDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));
const daysFrom = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
export function petCareCard(d, n = 6, soon = 30) {
  if (!d?.ok || !Array.isArray(d.items) || !isoDay(d.today)) return null;
  const clean = (t, k) => (typeof t === 'string' && t.trim() && !PRIVATE_LINE.test(t) ? cutWords(t, k) : '');
  const rows = [];
  for (const it of d.items) {
    if (!it || !Array.isArray(it.kinds) || !it.kinds.length || !it.kinds.every((k) => PET_CARE_KINDS.includes(k))) continue;
    if (!PET_CARE_STATUS.includes(it.status) || !isoDay(it.due)) continue;
    const pet = clean(it.pet, 20), what = clean(it.label, 40);
    if (!pet || !what) continue;
    const product = clean(it.product, 30);
    rows.push({ pet, what, icon: PET_CARE_ICON[it.kinds[0]], ...(product ? { product } : {}), due: it.due, days: daysFrom(d.today, it.due),
      ...(isoDay(it.last) && PET_CARE_WHO.includes(it.lastBy) ? { lastBy: it.lastBy } : {}) });
  }
  // Nothing within `soon` days (the usual on a quiet month): no card, so one date half a year out doesn't fill a slide.
  if (!rows.some((r) => r.days <= soon)) return null;
  rows.sort((a, b) => a.days - b.days || a.pet.localeCompare(b.pet));
  const shown = rows.slice(0, n);
  return { rows: shown, late: rows.filter((r) => r.days < 0).length, more: rows.length - shown.length };
}

/** The trip countdown and freeze warnings from /away, with no checklist or addresses. */
export function tripPanel(a) {
  if (!a?.ok || !a.on || a.expired) return null;
  return { phase: a.phase, leave: a.leave, back: a.back, freezes: (a.freezes || []).map((f) => `${f.name}: low ${f.low}°F`).slice(0, 3) };
}

/** The trip's open checklist items (the shared house list), never addresses or money. */
export function tripTodo(a, n = 6) {
  if (!a?.ok || !a.on || a.expired || a.phase !== 'before') return [];
  return (a.checklist || []).filter((c) => !c.done && c.item && !PRIVATE_LINE.test(c.item)).map((c) => c.item.replace(/\s*\(.*$/, '')).slice(0, n);
}

/** "What's new in Wolf Hall": the newest "vNNN deployed: a, b, c" heading in PROGRESS.md, private items dropped. */
export function shippedFrom(progress) {
  const m = String(progress || '').match(/^## \d{4}-\d{2}-\d{2}[^\n]*?\b(v\d+) deployed:\s*([^\n]+)/m);
  if (!m) return null;
  const items = m[2].split(/,\s*|\s+and\s+/).map((s) => s.trim()).filter((s) => s && !PRIVATE_LINE.test(s)).slice(0, 5);
  return items.length ? { version: m[1], items } : null;
}
export const PROGRESS_FILE = path.join(os.homedir(), 'projects', 'wolf-hall-app', 'PROGRESS.md');

// Commercials (Night Shift #122): data/commercials/<name>/<name>.mp4, played on the TV only (never posted).
export const COMMERCIALS_DIR = path.join(DATA_DIR, 'commercials');
export function commercials(dir = COMMERCIALS_DIR) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^[a-z0-9-]+$/.test(d.name))
      .filter((d) => fs.existsSync(path.join(dir, d.name, `${d.name}.mp4`))).map((d) => d.name);
  } catch { return []; }
}
/** An R-rated cut from the Studio's Director (12/4, Horace's 2A): its spec says "rating": "mature". Those play on his
 * PC only, never on the kitchen TV (Kai lives here and the girls visit), whatever the switches say. */
export function isMatureCommercial(name, dir = COMMERCIALS_DIR) {
  for (const f of [`${name}.json`, `${String(name).replace(/^ad-/, '')}.json`]) {
    try { return JSON.parse(fs.readFileSync(path.join(dir, 'specs', f), 'utf8'))?.rating === 'mature'; } catch { /* next */ }
  }
  return false;
}
/** The mp4 for /tv/media/<name>.mp4, or null. Only names from commercials() are served. */
export function commercialFile(name, dir = COMMERCIALS_DIR) {
  return commercials(dir).includes(name) ? path.join(dir, name, `${name}.mp4`) : null;
}

// The family slides (11/24): only the ones reviewed and listed in data/commercials/tv-slides.json go on the TV
// (Horace: "after review"). Four a load, a different four as the day goes on, so the deck doesn't fill with them.
export const SLIDES_DIR = path.join(COMMERCIALS_DIR, 'slides');
export function approvedSlides(dir = SLIDES_DIR, list = path.join(COMMERCIALS_DIR, 'tv-slides.json')) {
  try {
    const names = JSON.parse(fs.readFileSync(list, 'utf8'));
    return (Array.isArray(names) ? names : []).filter((n) => typeof n === 'string' && /^[a-z0-9-]+$/.test(n) && fs.existsSync(path.join(dir, `${n}.png`)));
  } catch { return []; }
}
export function slidesNow(names, now = new Date(), n = 4, minutes = 20) {
  if (!names.length) return [];
  const start = (Math.floor(now.getTime() / (minutes * 60000)) * n) % names.length; // a new set every few minutes
  return Array.from({ length: Math.min(n, names.length) }, (_, i) => names[(start + i) % names.length]);
}
/** The png for /tv/slide/<name>.png, or null. Only approved names are served. */
export function slideFile(name, dir = SLIDES_DIR, list) {
  return approvedSlides(dir, list).includes(name) ? path.join(dir, `${name}.png`) : null;
}

// Family photos (11/24): scripts/commercials/tv-photos.py puts checked copies in data/commercials/tv-photos.
export const PHOTOS_DIR = path.join(COMMERCIALS_DIR, 'tv-photos');
export function tvPhotos(dir = PHOTOS_DIR) {
  try { return fs.readdirSync(dir).filter((f) => /^[a-z0-9-]+\.jpg$/.test(f)).map((f) => f.slice(0, -4)).sort(); } catch { return []; }
}
/** The jpg for /tv/photo/<name>.jpg, or null. Only files in tv-photos are served. */
export function photoFile(name, dir = PHOTOS_DIR) {
  return tvPhotos(dir).includes(name) ? path.join(dir, `${name}.jpg`) : null;
}

/** The space picture's bytes, fetched by this PC (the TV page only loads its own images). */
export async function spaceImage({ fetchImpl = fetch } = {}) {
  return cached('space-img', 6 * 3600000, async () => {
    const s = await cached('space', 6 * 3600000, async () => spacePicture());
    if (!s?.url) return null;
    const r = await fetchImpl(s.url, { signal: AbortSignal.timeout(30000) });
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(jpeg|png|gif|webp)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length < 15e6 ? { type, buf } : null;
  });
}

// The TV control room (12/4, server/tv-control.js) hands in `controls`: { allow: { slide, photo, commercial } (Sets of
// names that may air; a missing kind airs everything as before), cardsOff: [info keys], cardOrder: [info keys] }.
// Off and not-yet-OK'd things are left out here, so they are never in /tv/state at all. No controls: today's TV.
const INFO_FIELDS = {
  house: (s) => { s.today = []; s.weekLines = []; }, trip: (s) => { s.trip = null; },
  verse1: (s) => { s.verses[0] = null; s.verse = null; }, verse2: (s) => { s.verses[1] = null; }, verse3: (s) => { s.verses[2] = null; },
  fact1: (s) => { s.facts[0] = null; }, fact2: (s) => { s.facts[1] = null; }, fact3: (s) => { s.facts[2] = null; }, fact4: (s) => { s.facts[3] = null; }, fact5: (s) => { s.facts[4] = null; },
  forecast: (s) => { s.forecast = null; }, sky: (s) => { s.sky = null; }, school: (s) => { s.school = null; }, space: (s) => { s.space = null; },
  countdowns: (s) => { s.countdowns = []; }, church: (s) => { s.church = []; }, packing: (s) => { s.packing = []; }, shipped: (s) => { s.shipped = null; },
  onthisday: (s) => { s.onThisDay = null; }, sports: (s) => { s.sports = null; }, traffic: (s) => { s.traffic = null; },
  kitchen: (s) => { s.kitchenTip = null; }, pet: (s) => { s.petTip = null; }, christmas: (s) => { s.christmas = null; }, breakplan: (s) => { s.breakPlan = null; },
  chores: (s) => { s.chores = null; }, dinner: (s) => { s.dinner = null; }, need: (s) => { s.need = null; }, projects: (s) => { s.projects = null; }, birthdays: (s) => { s.birthdays = null; },
  spanish: (s) => { s.spanish = null; }, riddle: (s) => { s.riddle = null; },
  cup: (s) => { s.cup = null; }, petcare: (s) => { s.petCare = null; },
};
export function applyInfoControls(s, cardsOff = []) {
  for (const k of cardsOff) INFO_FIELDS[k]?.(s);
  return s;
}

export async function tvState({ get = workerGet, weather = houseWeather, now = new Date(), progress = () => fs.readFileSync(PROGRESS_FILE, 'utf8'), commercialsDir, slidesDir, slidesList, photosDir, sources, controls = null } = {}) {
  const allowed = (kind, names) => (controls?.allow?.[kind] ? names.filter((n) => controls.allow[kind].has(n)) : names);
  const [wx, day, away, school, space, here, chores, dinner, cuprace, need, projects, petCare] = await Promise.all([
    cached('weather', 20 * 60000, async () => await weather()),
    cached('dayahead', 15 * 60000, async () => { const r = await get('/dayahead'); const d = JSON.parse(r.body); return d.ok ? d : null; }),
    cached('away', 15 * 60000, async () => { const r = await get('/away'); return JSON.parse(r.body); }),
    cached('school', 60 * 60000, async () => { const r = await get('/school'); const d = JSON.parse(r.body); return schoolCard(d, now); }),
    sources === false ? null : cached('space', 6 * 3600000, async () => spacePicture()),
    // Girls are here (12/13): only asked in December (and 1/1-1/3 for the break plan); a failed read leaves both off.
    hereSeason(now) ? cached('girlshere', 5 * 60000, async () => { const r = await get('/kid/here'); const d = JSON.parse(r.body); return d.ok ? d.here : null; }) : null,
    // Today's chores (12/18): a failed read leaves the card off.
    cached('chores', 5 * 60000, async () => { const r = await get('/chores'); return choresCard(JSON.parse(r.body)); }),
    // What's for dinner (12/18): the cooking rota and tonight's dish; a failed read leaves the card off.
    cached('dinner', 5 * 60000, async () => { const r = await get('/provisions/cook'); return dinnerCard(JSON.parse(r.body)); }),
    // Arcade Cup Race (12/18): standings from GET /kid/games/race (Wolf Hall v853); a failed read (an older worker) leaves it off.
    cached('cuprace', 10 * 60000, async () => { const r = await get('/kid/games/race'); return r.status === 200 ? JSON.parse(r.body) : null; }),
    // What we're out of (12/18): the open NEED list, names only; a failed read leaves the card off.
    cached('need', 5 * 60000, async () => { const r = await get('/provisions'); return r.status === 200 ? needCard(JSON.parse(r.body)) : null; }),
    // House Projects progress (12/18): the list, then the steps of up to 4 open projects; a failed list leaves the card off,
    // a failed steps read keeps that project's counts from the list with no next step.
    cached('projects', 15 * 60000, async () => {
      const r = await get('/homestead'); if (r.status !== 200) return null;
      const picked = pickProjects(JSON.parse(r.body)); if (!picked.length) return null;
      const items = {};
      await Promise.all(picked.map(async (p) => { try { const x = await get('/homestead/' + p.id + '/items'); if (x.status === 200) { const d = JSON.parse(x.body); if (d?.ok) items[p.id] = d; } } catch { /* counts only */ } }));
      return projectsCard(picked, items);
    }),
    // Pet care (12/18): flea, heartworm and vet dates from GET /pets/care; a failed read leaves the card off.
    cached('petcare', 15 * 60000, async () => { const r = await get('/pets/care'); return r.status === 200 ? petCareCard(JSON.parse(r.body)) : null; }),
  ]);
  // 12/3: sports, On this day and traffic; each is optional (sources: false keeps tests off the network).
  const [sports, traffic] = sources === false ? [null, null] : await Promise.all([
    cached('sports', 30 * 60000, async () => texasSports(now)),
    cached('traffic', 15 * 60000, async () => trafficReport(now)),
  ]);
  const w = wx?.short;
  const weekLines = publicLines(day?.week?.lines).filter((t) => !/^weather/i.test(t));
  const state = {
    ok: true, at: now.toISOString(),
    weather: w || null,
    week: day?.week?.lines?.find((l) => l.k === 'weather')?.t || null,
    today: publicLines(day?.today?.lines).filter((t) => !/^weather/i.test(t)).filter((t) => !/^care jobs/i.test(t)),
    weekLines,
    trip: tripPanel(away),
    christmas: christmasMode(now, here),
    breakPlan: breakPlan(now, here),
    chores: chores || null,
    dinner: dinner || null,
    need: need || null,
    projects: projects || null,
    petCare: petCare || null,
    birthdays: birthdaysCard(now),
    cup: cupCard(cuprace, now),
    countdowns: countdowns(now),
    church: churchNext(now),
    verse: verseOfDay(now),
    verses: versesOfDay(now),
    facts: factsOfDay(now),
    onThisDay: onThisDay(now),
    kitchenTip: kitchenTipOfDay(now),
    petTip: petTipOfDay(now),
    spanish: spanishOfDay(now),
    riddle: riddleOfDay(now),
    sports: sports && sports.length ? sports : null,
    traffic: traffic || null,
    forecast: forecastCard(wx?.periods, wx?.alerts, 6, wx?.alertsOk),
    sky: { ...sunTimes(now), moon: moonPhase(now) },
    school: school || null,
    space: space || null,
    packing: tripTodo(away),
    shipped: (() => { try { return shippedFrom(progress()); } catch { return null; } })(),
    commercials: slidesNow(allowed('commercial', commercials(commercialsDir).filter((n) => !isMatureCommercial(n, commercialsDir || COMMERCIALS_DIR))), now, 3, 10), // three a pass, so all 30 take turns
    // 12/1 (Horace: "thousands of slides"): 60 slides every 30 minutes (the page takes the next ones each pass) and four photos.
    slides: slidesNow(allowed('slide', approvedSlides(slidesDir, slidesList)), now, 60, 30),
    photos: slidesNow(allowed('photo', tvPhotos(photosDir)), now, 4, 10),
  };
  if (!controls) return state;
  const cardsOff = (controls.cardsOff || []).filter((k) => INFO_FIELDS[k]);
  applyInfoControls(state, cardsOff);
  return { ...state, cardsOff, cardOrder: Array.isArray(controls.cardOrder) ? controls.cardOrder : null };
}
