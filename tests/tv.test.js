// The house TV (11/23): GET /tv/state shows only what anyone walking by may see. No money, no bills, nothing private.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tvState, publicLines, countdowns, churchNext, verseOfDay, tripPanel } from '../server/tv.js';

const day = { ok: true, today: { lines: [
  { k: 'weather', t: 'Weather: tonight 41°F' }, { k: 'bills', t: 'Bills tomorrow: T-Mobile $228' },
  { k: 'care', t: 'Care jobs due: Change the A/C filter' }, { k: 'church', t: 'Ephesians class tonight' },
  { k: 'x', t: 'Pool is low' }, { k: 'x', t: 'Taylor\'s payday Friday' } ] },
  week: { lines: [{ k: 'weather', t: 'Weather: Tue 52°' }, { k: 'money', t: 'Spend $40 on gas' }, { k: 'trash', t: 'Trash goes out Thursday' }] } };
const away = { ok: true, on: true, phase: 'before', leave: '2026-11-25T12:00', back: '2026-11-29T19:00', freezes: [{ name: 'Wednesday Night', low: 32 }],
  checklist: [{ item: 'Thermostat' }] };
const get = async (p) => ({ status: 200, body: JSON.stringify(p === '/dayahead' ? day : away) });

test('no money or bills ever reach the TV', async () => {
  const s = await tvState({ get, weather: async () => ({ short: '41°F, partly cloudy' }), now: new Date(2026, 10, 23, 20), sources: false });
  const all = JSON.stringify(s);
  assert.doesNotMatch(all, /\$|T-Mobile|Pool|payday|Spend/);
  assert.deepEqual(s.today, ['Ephesians class tonight']);
  assert.deepEqual(s.weekLines, ['Trash goes out Thursday']);
  assert.equal(s.weather, '41°F, partly cloudy');
  assert.equal(s.week, 'Weather: Tue 52°');
  assert.equal(s.trip.phase, 'before');
  assert.equal(s.trip.checklist, undefined, 'the away checklist stays off the TV');
  assert.deepEqual(s.trip.freezes, ['Wednesday Night: low 32°F']);
});

test('publicLines drops private kinds and words', () => {
  assert.deepEqual(publicLines([{ k: 'health', t: 'x' }, { k: 'gifts', t: 'y' }, { k: 'a', t: 'Jake\'s meds at 8' }, { k: 'a', t: 'Feed the dogs' }]), ['Feed the dogs']);
});

test('countdowns: Thanksgiving 2026 is Thu 11/26, soonest first', () => {
  const c = countdowns(new Date(2026, 10, 23, 20));
  assert.equal(c[0].name, 'Thanksgiving'); assert.equal(c[0].days, 3); assert.equal(c[0].date, '2026-11-26');
  assert.equal(c[1].name, 'Christmas'); assert.equal(c[1].days, 32);
});

test('church: Monday night shows Ephesians first', () => {
  const c = churchNext(new Date(2026, 10, 23, 20));
  assert.equal(c[0].when, 'Today'); assert.equal(c[0].what, 'Ephesians class');
  assert.equal(c[1].what, 'Wednesday night service');
});

test('a verse every day and no trip panel when Away is off', () => {
  assert.match(verseOfDay(new Date(2026, 10, 23)).ref, /\d+:\d+/);
  assert.equal(tripPanel({ ok: true, on: false }), null);
});

test('packing, what shipped and commercials stay public', async () => {
  const { tripTodo, shippedFrom, commercials } = await import('../server/tv.js');
  assert.deepEqual(tripTodo({ ok: true, on: true, phase: 'before', checklist: [{ item: 'Thermostat set for an empty house (heat no lower than 55°F)', done: false }, { item: 'Pay the $40 bill', done: false }, { item: 'Lock up', done: true }] }), ['Thermostat set for an empty house']);
  assert.deepEqual(tripTodo({ ok: true, on: true, phase: 'away', checklist: [{ item: 'x' }] }), []);
  const p = '# Progress\n## 2026-11-23 (agents) - v343 deployed: day-ahead, Land walk fix, Ram stall help, real paydays\n- x\n## 2026-11-22 - v339 deployed: older';
  assert.deepEqual(shippedFrom(p), { version: 'v343', items: ['day-ahead', 'Land walk fix', 'Ram stall help'] });
  assert.equal(shippedFrom('nothing here'), null);
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-'));
  fs.mkdirSync(path.join(d, 'pappy-skillet')); fs.writeFileSync(path.join(d, 'pappy-skillet', 'pappy-skillet.mp4'), 'x');
  fs.mkdirSync(path.join(d, 'empty'));
  assert.deepEqual(commercials(d), ['pappy-skillet']);
});

test('the TV page has no inline style or script (the Oracle\'s security policy blocks them)', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../public/tv.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<style|<script>(?!<\/script>)|<script(?![^>]*\bsrc=)/);
  assert.match(html, /href="tv\.css"/); assert.match(html, /src="tv-app\.js"/);
});

// 11/24 (Horace: "more verses, more informative data")
import { versesOfDay, factsOfDay, sunTimes, moonPhase, forecastCard, schoolCard, VERSES, FACTS } from '../server/tv.js';
test('three different verses and three facts a day, and tomorrow is different', () => {
  const a = versesOfDay(new Date(2026, 10, 24)), b = versesOfDay(new Date(2026, 10, 25));
  assert.equal(new Set(a.map((v) => v.ref)).size, 3);
  assert.notDeepEqual(a.map((v) => v.ref), b.map((v) => v.ref));
  assert.ok(VERSES.length >= 40 && FACTS.length >= 25);
  assert.equal(new Set(factsOfDay(new Date(2026, 10, 24))).size, 5);
  for (const f of FACTS) assert.doesNotMatch(f, /\$|bill|pool|budget|money|casino|health|gift/i);
});
test('sunrise and sunset for central Texas on Nov 24 are about 7:03 AM and 5:32 PM', () => {
  const s = sunTimes(new Date(2026, 10, 24, 12));
  assert.match(s.sunrise, /^7:0\d AM$/); assert.match(s.sunset, /^5:3\d PM$/);
});
test('the moon: Nov 24, 2026 is a full moon', () => { assert.equal(moonPhase(new Date(Date.UTC(2026, 10, 24, 18))).name, 'Full moon'); });
test('forecast and school cards carry only weather and the school calendar, never attendance', () => {
  assert.equal(forecastCard([{ name: 'Today', temperature: 53, shortForecast: 'Showers', isDaytime: true, probabilityOfPrecipitation: { value: 22 } }]).periods[0].rain, 22);
  assert.equal(forecastCard([]), null);
  const c = schoolCard({ ok: true, day: { school: false, why: 'Thanksgiving Break' }, back: '2026-11-30', upcoming: [{ when: 'Mon Dec 21 - Fri Jan 1', title: 'Christmas Break' }], alerts: [{ student: 'Katana', kind: 'absent' }] });
  assert.equal(c.today, 'No school today (Thanksgiving Break)');
  assert.ok(!JSON.stringify(c).includes('absent') && !JSON.stringify(c).includes('Katana'));
  assert.equal(schoolCard({ ok: true, yearOver: true }), null);
});

test('only reviewed slides reach the TV, four at a time', async () => {
  const { approvedSlides, slidesNow, slideFile } = await import('../server/tv.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slides-'));
  for (const n of ['a-01', 'b-02', 'c-03', 'unreviewed']) fs.writeFileSync(path.join(dir, n + '.png'), 'x');
  const list = path.join(dir, 'tv-slides.json');
  assert.deepEqual(approvedSlides(dir, list), []); // no list yet: nothing shows
  fs.writeFileSync(list, JSON.stringify(['a-01', 'b-02', 'c-03', 'missing', '../etc']));
  assert.deepEqual(approvedSlides(dir, list), ['a-01', 'b-02', 'c-03']);
  assert.equal(slideFile('unreviewed', dir, list), null);
  assert.ok(slideFile('b-02', dir, list).endsWith('b-02.png'));
  assert.equal(slidesNow(['a', 'b', 'c', 'd', 'e', 'f'], new Date(0)).length, 4);
  assert.notDeepEqual(slidesNow(['a', 'b', 'c', 'd', 'e', 'f'], new Date(0)), slidesNow(['a', 'b', 'c', 'd', 'e', 'f'], new Date(20 * 60000)));
});

test('photos: only files in tv-photos are listed and served', async () => {
  const { tvPhotos, photoFile } = await import('../server/tv.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
  for (const n of ['taylor-1.jpg', 'tati-2.jpg', 'Bad Name.jpg', 'notes.txt']) fs.writeFileSync(path.join(dir, n), 'x');
  assert.deepEqual(tvPhotos(dir), ['taylor-1', 'tati-2'].sort());
  assert.equal(photoFile('notes', dir), null);
  assert.ok(photoFile('tati-2', dir).endsWith('tati-2.jpg'));
});

test('slides, photos and commercials never land two in a row on the TV', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../public/tv-app.js', import.meta.url), 'utf8');
  const body = src.match(/function mixIn\(info, media\) \{[\s\S]*?\n  \}/)[0];
  const mixIn = new Function(body + '; return mixIn;')();
  for (const L of [3, 8, 14, 17]) for (const M of [0, 1, 2, 5, 10, 20]) {
    const out = mixIn(Array.from({ length: L }, (_, i) => 'i' + i), Array.from({ length: M }, (_, i) => 'm' + i));
    assert.equal(out.filter((c) => c[0] === 'i').length, L);
    assert.equal(out.filter((c) => c[0] === 'm').length, Math.min(M, L - 1));
    for (let j = 0; j < out.length; j++) assert.ok(!(out[j][0] === 'm' && out[(j + 1) % out.length][0] === 'm'), `L=${L} M=${M} at ${j}`);
  }
});

// 12/3: On this day, sports and traffic stay family-safe and private.
test('On this day: checked list first, and grim Wikipedia events never show', async () => {
  const { onThisDay, ON_THIS_DAY, MORE_FACTS } = await import('../server/tv-extra.js');
  assert.equal(onThisDay(new Date(2026, 11, 29)).text, ON_THIS_DAY['12-29'][1]);
  assert.equal(Object.keys(ON_THIS_DAY).length, 62);
  const wiki = [{ year: 2014, text: 'A school shooting took place.' }, { year: 2010, text: 'A sculpture was sold for £65 million.' }, { year: 1959, text: 'Barbie made her debut at a New York toy fair.' }];
  assert.deepEqual(onThisDay(new Date(2027, 2, 9), wiki), { date: 'March 9', year: '1959', text: 'Barbie made her debut at a New York toy fair.' });
  assert.equal(onThisDay(new Date(2027, 2, 9), wiki.slice(0, 2)), null);
  assert.equal(new Set(MORE_FACTS).size, MORE_FACTS.length);
});
test('sports: records and games only, and out-of-season teams drop off', async () => {
  const { teamLine } = await import('../server/tv-extra.js');
  const now = new Date('2026-12-03T18:00:00Z');
  const team = (h, a) => ({ team: { abbreviation: h }, homeAway: 'home' }) && [{ team: { abbreviation: h, shortDisplayName: h }, homeAway: 'home', score: { value: 20 } }, { team: { abbreviation: a, shortDisplayName: a }, homeAway: 'away', score: { value: 17 } }];
  const info = { team: { abbreviation: 'DAL', record: { items: [{ summary: '5-7' }] }, nextEvent: [{ date: '2026-12-08T01:15Z', competitions: [{ status: { type: { completed: false } }, competitors: team('SEA', 'DAL'), odds: [{ details: 'DAL -3' }] }] }] } };
  const sched = { events: [{ date: '2026-11-27T21:30Z', competitions: [{ status: { type: { completed: true } }, competitors: team('DAL', 'PHI') }] }] };
  const l = teamLine({ name: 'Cowboys', icon: '🏈' }, info, sched, now);
  assert.equal(l.record, '5-7'); assert.match(l.last, /^Won 20–17 vs PHI$/); assert.match(l.next, /at SEA$/);
  assert.doesNotMatch(JSON.stringify(l), /-3|odds|spread/);
  assert.equal(teamLine({ name: 'X' }, { team: { abbreviation: 'DAL', nextEvent: [] } }, { events: [{ date: '2026-02-01T00:00Z', competitions: sched.events[0].competitions }] }, now), null);
});
test('traffic: nothing without the private file, and only names and minutes when it is there', async () => {
  const { trafficReport } = await import('../server/tv-extra.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const morning = new Date('2026-12-08T12:30:00Z'); // Tuesday 6:30 AM Central
  assert.equal(await trafficReport(morning, { file: path.join(os.tmpdir(), 'no-such-traffic.json') }), null);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tr-')), 'traffic.json');
  fs.writeFileSync(f, JSON.stringify({ key: 'k', from: [1, 2], to: [{ name: 'Taylor\'s office', at: [3, 4] }, { name: 'Horace\'s office', at: [5, 6], days: [2] }, { name: 'Sunday only', at: [7, 8], days: [0] }] }));
  const fetchImpl = async () => ({ ok: true, json: async () => ({ routes: [{ summary: { travelTimeInSeconds: 2700, trafficDelayInSeconds: 600 } }] }) });
  const r = await trafficReport(morning, { file: f, fetchImpl });
  assert.deepEqual(r, [{ name: 'Taylor\'s office', min: 45, delay: 10, level: 'slow' }, { name: 'Horace\'s office', min: 45, delay: 10, level: 'slow' }]);
  assert.equal(await trafficReport(new Date('2026-12-08T17:00:00Z'), { file: f, fetchImpl }), null, 'not at 11 AM');
});
test('traffic: addresses are looked up once and saved in the private file', async () => {
  const { trafficReport } = await import('../server/tv-extra.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tr-')), 'traffic.json');
  fs.writeFileSync(f, JSON.stringify({ key: 'k', from: '1 Home Rd', to: [{ name: 'Work', address: '2 Work St' }] }));
  const calls = [];
  const fetchImpl = async (u) => { calls.push(u); return { ok: true, json: async () => u.includes('/geocode/') ? { results: [{ position: { lat: 30.1, lon: -97.1 } }] } : { routes: [{ summary: { travelTimeInSeconds: 3000, trafficDelayInSeconds: 1200 } }] } }; };
  const morning = new Date('2026-12-08T12:30:00Z');
  assert.deepEqual(await trafficReport(morning, { file: f, fetchImpl }), [{ name: 'Work', min: 50, delay: 20, level: 'heavy' }]);
  const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.deepEqual(saved.from, [30.1, -97.1]); assert.deepEqual(saved.to[0].at, [30.1, -97.1]);
  calls.length = 0; await trafficReport(morning, { file: f, fetchImpl });
  assert.equal(calls.filter((u) => u.includes('/geocode/')).length, 0);
  fs.writeFileSync(f, JSON.stringify({ key: 'PASTE_KEY_HERE', from: 'x', to: [] }));
  assert.equal(await trafficReport(morning, { file: f, fetchImpl }), null);
});
