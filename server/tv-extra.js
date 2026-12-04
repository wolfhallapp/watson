// More for the house TV (12/3, Horace: "about 100 more slides: sports, more Did you knows that are right, On this day
// in history, an occasional traffic report, and other news"). Everything here is fine for anyone walking by.
// Sports never shows odds or betting lines; traffic shows names and minutes only, never an address.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const dayNo = (now) => Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
const pick = (list, now, n, step) => Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(dayNo(now) * n + i * step) % list.length]);

// More "Did you know?" facts, each checked against a standard source before it went in.
export const MORE_FACTS = [
  'The Alamo began as Mission San Antonio de Valero, founded in 1718.',
  'Texas has 254 counties, more than any other state.',
  'The King Ranch in South Texas covers more land than the whole state of Rhode Island.',
  'Dr Pepper was invented in Waco, Texas, in 1885.',
  'The Texas Capitol in Austin is taller than the U.S. Capitol in Washington.',
  'Jarrell sits in Williamson County, just north of Georgetown.',
  'The Texas horned lizard, or "horny toad," is the official state reptile.',
  'The mockingbird is the Texas state bird; it can copy the songs of dozens of other birds.',
  'Chili is the official state dish of Texas.',
  'Big Bend National Park is bigger than the state of Rhode Island.',
  'NASA\'s Mission Control for astronauts is at the Johnson Space Center in Houston.',
  'The name "Texas" comes from a Caddo word, táyshaʔ, meaning "friends."',
  'Texas was admitted as the 28th state on December 29, 1845.',
  'Every snowflake has six sides or six arms.',
  'Venus is the hottest planet, even though Mercury is closer to the Sun.',
  'Sunlight takes about 8 minutes to reach Earth.',
  'Saturn is less dense than water, so it would float in a big enough bathtub.',
  'A day on Jupiter lasts only about 10 hours, the shortest of any planet.',
  'More than a million Earths could fit inside the Sun.',
  'The International Space Station circles Earth about every 90 minutes.',
  'With no wind on the Moon, the astronauts\' footprints could last for millions of years.',
  'Polar bears have black skin under their fur, and the fur itself is see-through, not white.',
  'A cow\'s stomach has four sections.',
  'A giraffe has seven bones in its neck, the same number as a person.',
  'Koalas can sleep up to about 20 hours a day.',
  'An ostrich\'s eye is bigger than its brain.',
  'Butterflies taste with their feet.',
  'Dogs sweat mainly through their paw pads and cool off by panting.',
  'A dog\'s nose print is unique, just like a person\'s fingerprint.',
  'Cats can\'t taste sweet things.',
  'A cat has 32 muscles in each ear.',
  'Dolphins rest one half of their brain at a time, so they can keep swimming and breathing.',
  'Honeybees do a "waggle dance" to tell the hive where the flowers are.',
  'Owls can\'t move their eyes, so they turn their heads, up to about 270 degrees.',
  'A blue whale\'s heart weighs about 400 pounds.',
  'Peanuts aren\'t nuts; they\'re legumes, like beans and peas.',
  'Popcorn pops because the water inside each kernel turns to steam and bursts the shell.',
  'Apples float because about a quarter of an apple is air.',
  'A cared-for cast iron skillet can be handed down for more than 100 years.',
  'The Great Wall of China can\'t be seen from the Moon with the naked eye.',
  'The Pacific Ocean is bigger than all of Earth\'s land put together.',
  'Thunder is the sound of air expanding suddenly when lightning heats it.',
  'Antarctica is the largest desert on Earth, because so little rain or snow falls there.',
  'Russia stretches across 11 time zones.',
  'The 50-star U.S. flag has flown since July 4, 1960.',
  'The Statue of Liberty is made of copper; it turned green as the copper weathered.',
  'George Washington never lived in the White House; John Adams was the first president to move in, in 1800.',
  'Basketball was invented in 1891 by James Naismith, using peach baskets for hoops.',
  'An NFL field is 120 yards long when you count both end zones.',
  'Golf balls have dimples because they help the ball fly farther.',
  'Every Stanley Cup winning team gets its players\' names engraved on the trophy.',
  'A Major League baseball has 108 double stitches.',
  'Fingernails grow faster than toenails.',
  'You are a little taller in the morning than at night.',
  'Your brain uses about a fifth of your body\'s energy.',
  'The dot over a lowercase i or j is called a tittle.',
  'The shortest verse in the English Bible is John 11:35: "Jesus wept."',
  'The poinsettia is native to Mexico and is named for Joel Poinsett, the first U.S. minister to Mexico.',
  '"Jingle Bells" was the first song played in space, on a harmonica aboard Gemini 6 in December 1965.',
  'Rudolph the Red-Nosed Reindeer was created in 1939 for a Montgomery Ward Christmas booklet.',
  'Reindeer and caribou are the same species.',
  'Both male and female reindeer grow antlers.',
  'Mount Everest is the tallest mountain above sea level, at about 29,032 feet.',
  'The Rio Grande forms about 1,250 miles of the border between Texas and Mexico.',
];

// On this day (family-friendly, each date checked). Keyed MM-DD. Only this checked list is used: Wikipedia's
// list was tried and let terrible things through even with a filter, so a date not here shows no card.
export const ON_THIS_DAY = {
  '12-01': ['1955', 'Rosa Parks refused to give up her bus seat in Montgomery, Alabama, a turning point for civil rights.'],
  '12-02': ['1823', 'President James Monroe laid out the Monroe Doctrine in his message to Congress.'],
  '12-03': ['1967', 'Surgeon Christiaan Barnard performed the first human heart transplant, in Cape Town, South Africa.'],
  '12-04': ['1783', 'George Washington said farewell to his officers at Fraunces Tavern in New York City.'],
  '12-05': ['1901', 'Walt Disney was born in Chicago.'],
  '12-06': ['1865', 'The 13th Amendment was ratified, ending slavery in the United States.'],
  '12-07': ['1787', 'Delaware became the first state to ratify the U.S. Constitution.'],
  '12-08': ['1987', 'The U.S. and the Soviet Union signed the INF Treaty, cutting nuclear missiles.'],
  '12-09': ['1965', '"A Charlie Brown Christmas" aired on TV for the first time.'],
  '12-10': ['1901', 'The first Nobel Prizes were awarded.'],
  '12-11': ['1946', 'The United Nations created UNICEF to help children around the world.'],
  '12-12': ['1901', 'Guglielmo Marconi received the first radio signal sent across the Atlantic Ocean.'],
  '12-13': ['1642', 'Dutch explorer Abel Tasman became the first European to sight New Zealand.'],
  '12-14': ['1911', 'Roald Amundsen\'s team became the first people to reach the South Pole.'],
  '12-15': ['1791', 'The Bill of Rights, the first ten amendments, was ratified.'],
  '12-16': ['1773', 'Colonists dumped 342 chests of British tea into the harbor: the Boston Tea Party.'],
  '12-17': ['1903', 'The Wright brothers made the first powered airplane flights at Kitty Hawk, North Carolina.'],
  '12-18': ['1958', 'SCORE, the first communications satellite, launched; it soon broadcast President Eisenhower\'s Christmas message from space.'],
  '12-19': ['1843', 'Charles Dickens published "A Christmas Carol."'],
  '12-20': ['1803', 'The Louisiana Purchase was formally handed over to the United States in New Orleans.'],
  '12-21': ['1968', 'Apollo 8 launched: the first crewed mission to travel to the Moon.'],
  '12-22': ['1956', 'Colo, the first gorilla born in a zoo, was born at the Columbus Zoo in Ohio.'],
  '12-23': ['1947', 'Bell Labs scientists first demonstrated the transistor, the building block of every computer and phone.'],
  '12-24': ['1968', 'Orbiting the Moon on Christmas Eve, the Apollo 8 crew read from the book of Genesis to the world.'],
  '12-25': ['1776', 'George Washington led his army across the icy Delaware River on Christmas night.'],
  '12-26': ['1776', 'Washington\'s army won a surprise victory at Trenton, New Jersey, lifting American spirits.'],
  '12-27': ['1932', 'Radio City Music Hall opened in New York City.'],
  '12-28': ['1846', 'Iowa became the 29th state.'],
  '12-29': ['1845', 'Texas joined the United States as the 28th state.'],
  '12-30': ['1853', 'The U.S. signed the Gadsden Purchase, buying land that is now southern Arizona and New Mexico.'],
  '12-31': ['1879', 'Thomas Edison showed off his electric light bulb to the public at Menlo Park, New Jersey.'],
  '01-01': ['1863', 'The Emancipation Proclamation took effect.'],
  '01-02': ['1788', 'Georgia ratified the U.S. Constitution, the fourth state to do so.'],
  '01-03': ['1959', 'Alaska became the 49th state.'],
  '01-04': ['1896', 'Utah became the 45th state.'],
  '01-05': ['1933', 'Construction began on the Golden Gate Bridge in San Francisco.'],
  '01-06': ['1912', 'New Mexico became the 47th state.'],
  '01-07': ['1610', 'Galileo first spotted the moons of Jupiter through his telescope.'],
  '01-08': ['1935', 'Elvis Presley was born in Tupelo, Mississippi.'],
  '01-09': ['2007', 'Steve Jobs introduced the first iPhone.'],
  '01-10': ['1901', 'The Spindletop oil gusher blew in near Beaumont, Texas, starting the Texas oil boom.'],
  '01-11': ['1935', 'Amelia Earhart took off on the first solo flight from Hawaii to California.'],
  '01-12': ['1932', 'Hattie Caraway of Arkansas became the first woman elected to the U.S. Senate.'],
  '01-13': ['1910', 'The first public radio broadcast aired: a live opera from New York with Enrico Caruso.'],
  '01-14': ['1784', 'Congress ratified the Treaty of Paris, officially ending the Revolutionary War.'],
  '01-15': ['1967', 'The first Super Bowl was played: the Green Bay Packers beat the Kansas City Chiefs, 35–10.'],
  '01-16': ['1938', 'Benny Goodman played the first jazz concert at Carnegie Hall.'],
  '01-17': ['1706', 'Benjamin Franklin was born in Boston.'],
  '01-18': ['1778', 'Captain James Cook became the first European to reach the Hawaiian Islands.'],
  '01-19': ['1809', 'Writer Edgar Allan Poe was born in Boston.'],
  '01-20': ['1937', 'For the first time, a president was sworn in on January 20 instead of in March.'],
  '01-21': ['1954', 'The USS Nautilus, the first nuclear-powered submarine, was launched.'],
  '01-22': ['1984', 'Apple\'s famous "1984" Macintosh commercial aired during the Super Bowl.'],
  '01-23': ['1849', 'Elizabeth Blackwell became the first woman in the U.S. to earn a medical degree.'],
  '01-24': ['1848', 'Gold was found at Sutter\'s Mill, starting the California Gold Rush.'],
  '01-25': ['1924', 'The first Winter Olympics opened in Chamonix, France.'],
  '01-26': ['1837', 'Michigan became the 26th state.'],
  '01-27': ['1880', 'Thomas Edison received his patent for the electric light bulb.'],
  '01-28': ['1915', 'The U.S. Coast Guard was created.'],
  '01-29': ['1861', 'Kansas became the 34th state.'],
  '01-30': ['1933', '"The Lone Ranger" first aired on the radio.'],
  '01-31': ['1958', 'Explorer 1, the first American satellite, launched.'],
};
// Words that keep a Wikipedia event off the TV (sad, violent, or about money).
const GRIM = /\b(kill|dead|death|died|dies|murder|massacre|shoot|shot|war|battle|attack|bomb|terror|crash|derail|disaster|explo|fire|flood|earthquake|hurricane|tornado|execut|assassin|hostage|genocide|invasion|invade|riot|coup|uprising|protest|revolt|rebel|revolution|rage|police|violen|injur|sank|sinking|collapse|scandal|resign|prison|arrest|abuse|sold for|auction|million|billion|casino|gambl|nuclear|weapon|soldier|troops|military|army|navy|forces|militant|siege|defect|independence from|soviet|nazi|slave|lynch|own goal|defeat)|[£$]/i;
export function onThisDay(now = new Date(), wiki = null) {
  const key = String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const date = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  if (ON_THIS_DAY[key]) return { date, year: ON_THIS_DAY[key][0], text: ON_THIS_DAY[key][1] };
  const ok = (wiki || []).filter((e) => e && e.year && typeof e.text === 'string' && e.text.length < 220 && !GRIM.test(e.text));
  return ok[0] ? { date, year: String(ok[0].year), text: ok[0].text } : null;
}
export async function wikiOnThisDay(now = new Date(), { fetchImpl = fetch } = {}) {
  const mm = String(now.getMonth() + 1).padStart(2, '0'), dd = String(now.getDate()).padStart(2, '0');
  const r = await fetchImpl(`https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/selected/${mm}/${dd}`, { headers: { 'User-Agent': 'house-tv/1.0' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return [];
  const d = await r.json();
  return (d.selected || []).map((e) => ({ year: e.year, text: e.text }));
}

// Pappy Skillet's kitchen tips (food-safety temperatures are USDA's).
export const KITCHEN_TIPS = [
  'Chicken and turkey are done at 165°F in the thickest part. Trust the thermometer, not the color.',
  'Ground beef is safe at 160°F. Steaks, roasts and pork chops: 145°F, then rest 3 minutes.',
  'Let meat rest after cooking so the juices settle back in instead of running out on the board.',
  'Brisket is ready when a probe slides in like butter, usually around 200 to 205°F.',
  'Keep the fridge at 40°F or below and the freezer at 0°F.',
  'Thaw meat in the fridge, not on the counter. A big turkey needs about a day for every 4 to 5 pounds.',
  'Get leftovers into the fridge within 2 hours, and eat them within 3 to 4 days.',
  'Salt the pasta water: it should taste like the sea.',
  'Don\'t crowd the air fryer basket: hot air needs room to make things crispy.',
  'After washing a cast iron skillet, dry it on the stove and wipe on a thin coat of oil.',
  'Eggs a week or two old peel easier when hard-boiled than very fresh ones.',
  'For tender Instant Pot meat, let the pressure come down on its own for 10 to 15 minutes.',
  'Pat meat dry before searing: a dry surface browns, a wet one steams.',
  'Sharp knives are safer than dull ones because they don\'t slip.',
  'Use one cutting board for raw meat and another for vegetables.',
  'Preheat the pan before adding oil, and add food once the oil shimmers.',
];
// Pet corner, for Leia, Snowball and Luke.
export const PET_TIPS = [
  'Chocolate is poisonous to dogs: the darker the chocolate, the more dangerous.',
  'Grapes and raisins can hurt a dog\'s kidneys, even in small amounts.',
  'Onions and garlic, raw or cooked, are bad for both dogs and cats.',
  'Xylitol, a sweetener in some gum, candy and peanut butter, is very dangerous for dogs.',
  'Lilies are extremely toxic to cats: even the pollen or vase water can harm their kidneys.',
  'Christmas tinsel and ribbon are dangerous for cats if swallowed. Keep them up high.',
  'Cooked bones can splinter. Keep turkey and ham bones away from the dogs.',
  'Poinsettias can upset a pet\'s stomach, but they are much less dangerous than their reputation.',
  'In cold snaps, bring pets in: if it\'s too cold for you outside, it\'s too cold for them.',
  'Antifreeze tastes sweet to pets and is deadly. Wipe up any drips in the driveway.',
];
export const kitchenTipOfDay = (now = new Date()) => pick(KITCHEN_TIPS, now, 1, 1)[0];
export const petTipOfDay = (now = new Date()) => pick(PET_TIPS, now, 1, 1)[0];

// Texas sports from ESPN's free public feed (no key). Records, last result and next game only: no odds, ever.
export const TEAMS = [
  { name: 'Cowboys', icon: '🏈', path: 'football/nfl/teams/dal' },
  { name: 'Texans', icon: '🏈', path: 'football/nfl/teams/hou' },
  { name: 'Longhorns', icon: '🤘', path: 'football/college-football/teams/251' },
  { name: 'Aggies', icon: '👍', path: 'football/college-football/teams/245' },
  { name: 'Spurs', icon: '🏀', path: 'basketball/nba/teams/sa' },
  { name: 'Mavericks', icon: '🏀', path: 'basketball/nba/teams/dal' },
  { name: 'Rockets', icon: '🏀', path: 'basketball/nba/teams/hou' },
];
const CT = { timeZone: 'America/Chicago' };
function gameLine(ev, abbr, now) {
  const c = ev?.competitions?.[0]; if (!c) return null;
  const me = c.competitors.find((x) => x.team?.abbreviation === abbr), them = c.competitors.find((x) => x !== me);
  if (!me || !them) return null;
  const vs = (me.homeAway === 'home' || c.neutralSite ? 'vs ' : 'at ') + (them.team.shortDisplayName || them.team.abbreviation);
  if (c.status?.type?.completed) {
    const a = Number(me.score?.value ?? me.score?.displayValue ?? me.score), b = Number(them.score?.value ?? them.score?.displayValue ?? them.score);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return { done: true, text: `${a > b ? 'Won' : a < b ? 'Lost' : 'Tied'} ${a}–${b} ${vs}`, date: new Date(ev.date) };
  }
  const d = new Date(ev.date);
  const days = Math.round((new Date(d.toLocaleDateString('en-US', CT)) - new Date(now.toLocaleDateString('en-US', CT))) / 86400000);
  const when = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : d.toLocaleDateString('en-US', { ...CT, weekday: 'short', month: 'short', day: 'numeric' });
  return { done: false, text: `${when} ${d.toLocaleTimeString('en-US', { ...CT, hour: 'numeric', minute: '2-digit' })} ${vs}`, date: d };
}
export function teamLine(team, info, schedule, now = new Date()) {
  const t = info?.team; if (!t) return null;
  const abbr = t.abbreviation;
  const evs = (schedule?.events || []);
  const done = evs.filter((e) => e.competitions?.[0]?.status?.type?.completed);
  const last = gameLine(done[done.length - 1], abbr, now);
  const next = gameLine(t.nextEvent?.[0], abbr, now) || gameLine(evs.find((e) => !e.competitions?.[0]?.status?.type?.completed), abbr, now);
  const fresh = (l) => l && Math.abs(now - l.date) < 21 * 86400000; // in season: a game in the last or next three weeks
  if (!fresh(last) && !(next && !next.done && fresh(next))) return null;
  return { name: team.name, icon: team.icon, record: t.record?.items?.[0]?.summary || '', last: fresh(last) ? last.text : '', next: next && !next.done && fresh(next) ? next.text : '' };
}
export async function texasSports(now = new Date(), { fetchImpl = fetch } = {}) {
  const get = async (u) => { const r = await fetchImpl('https://site.api.espn.com/apis/site/v2/sports/' + u, { signal: AbortSignal.timeout(15000) }); return r.ok ? r.json() : null; };
  const rows = await Promise.all(TEAMS.map(async (tm) => {
    try { const [info, sched] = await Promise.all([get(tm.path), get(tm.path + '/schedule')]); return teamLine(tm, info, sched, now); } catch { return null; }
  }));
  return rows.filter(Boolean);
}

// Traffic (occasional): live drive times from TomTom's free tier, only when data/traffic.json is set up.
// That file (never in git) holds the key and the points; the TV gets only names and minutes.
// { "key": "...", "from": "street address" or [lat, lon], "to": [{ "name": "Horace's office", "address": "...", "days": [2] }, ...] }
// An address is looked up once with TomTom's geocoder and its point saved back into the same private file.
async function geocode(address, key, fetchImpl) {
  const u = `https://api.tomtom.com/search/2/geocode/${encodeURIComponent(address)}.json?countrySet=US&limit=1&key=${encodeURIComponent(key)}`;
  const r = await fetchImpl(u, { signal: AbortSignal.timeout(15000) });
  const pos = r.ok ? (await r.json())?.results?.[0]?.position : null;
  return pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon) ? [pos.lat, pos.lon] : null;
}
async function placePoints(cfg, file, fetchImpl) {
  let changed = false;
  if (typeof cfg.from === 'string') { const at = await geocode(cfg.from, cfg.key, fetchImpl); if (at) { cfg.fromAddress = cfg.from; cfg.from = at; changed = true; } }
  for (const t of cfg.to) if (t && !Array.isArray(t.at) && t.address) { const at = await geocode(t.address, cfg.key, fetchImpl); if (at) { t.at = at; changed = true; } }
  if (changed) try { fs.writeFileSync(file, JSON.stringify(cfg, null, 2)); } catch { /* looked up again next time */ }
}
export const TRAFFIC_FILE = path.join(DATA_DIR, 'traffic.json');
export function trafficDue(now = new Date()) {
  const h = Number(now.toLocaleString('en-US', { ...CT, hour: 'numeric', hour12: false })) % 24;
  return (h >= 4 && h < 9) || (h >= 14 && h < 19); // the morning drive and the afternoon drive home
}
export async function trafficReport(now = new Date(), { fetchImpl = fetch, file = TRAFFIC_FILE } = {}) {
  let cfg; try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!cfg?.key || /PASTE/i.test(cfg.key) || !cfg.from || !Array.isArray(cfg.to) || !trafficDue(now)) return null;
  await placePoints(cfg, file, fetchImpl);
  if (!Array.isArray(cfg.from)) return null;
  const wd = Number(new Date(now.toLocaleString('en-US', CT)).getDay());
  const rows = [];
  for (const t of cfg.to) {
    if (!t?.name || !Array.isArray(t.at) || (Array.isArray(t.days) && !t.days.includes(wd))) continue;
    try {
      const u = `https://api.tomtom.com/routing/1/calculateRoute/${cfg.from.join(',')}:${t.at.join(',')}/json?traffic=true&travelMode=car&key=${encodeURIComponent(cfg.key)}`;
      const r = await fetchImpl(u, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const s = (await r.json())?.routes?.[0]?.summary; if (!s) continue;
      const min = Math.round(s.travelTimeInSeconds / 60), delay = Math.round((s.trafficDelayInSeconds || 0) / 60);
      rows.push({ name: String(t.name), min, delay, level: delay >= 15 ? 'heavy' : delay >= 5 ? 'slow' : 'clear' });
    } catch { /* that route just stays off */ }
  }
  return rows.length ? rows : null;
}
