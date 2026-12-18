// The TV control room (12/4/2026): the control file, the filters, the card order, the shared deck builder, the routes'
// auth, and the sandbox. Everything runs in temp folders; nothing touches data/ or the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { tvState } from '../server/tv.js';
import { readControl, syncControl, controlsFor, setSwitch, setOrder, inventory, airableNow, parseKey, isPending } from '../server/tv-control.js';
import { createTvRoom, upNext, parsePosition } from '../server/tv-room.js';
import { buildDeck, infoCards, cardOrder, mixIn, DEFAULT_ORDER } from '../public/tv-deck.js';
import { legacyCards } from './fixtures/tv-render-legacy.js';
import { saveDraft, sendToSati, listDrafts, readDraft, deleteDraft, voices } from '../server/tv-sandbox.js';
import { studioSay, studioMusic } from '../server/tv-studio.js';
import { timeline, stressed } from '../public/studio-timing.js';
import { createLab } from '../server/tv-lab.js';
import { kidsIn } from '../server/tv-sandbox.js';
import { isMatureCommercial } from '../server/tv.js';
import { blockTool as merovingianBlock } from '../server/merovingian.js';
import { readSelf, evolve, undoChange, START_PERSONA } from '../server/merovingian-self.js';
import { setCrewDir, getCrewDir } from '../server/crew.js';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const NOW = new Date(2026, 11, 4, 13, 0);

/** A fake media library: data/commercials with slides, the reviewed list, photos and commercial folders. */
function library({ slides = ['s-01', 's-02', 's-03', 's-04', 's-05', 's-06'], listed = slides, photos = ['p-1', 'p-2', 'p-3'], ads = ['ad-one', 'ad-two', 'ad-three'] } = {}) {
  const root = tmp('tvlib-');
  const dirs = { commercialsDir: root, slidesDir: path.join(root, 'slides'), slidesList: path.join(root, 'tv-slides.json'), photosDir: path.join(root, 'tv-photos') };
  fs.mkdirSync(dirs.slidesDir); fs.mkdirSync(dirs.photosDir);
  for (const s of slides) fs.writeFileSync(path.join(dirs.slidesDir, s + '.png'), 'png:' + s);
  fs.writeFileSync(dirs.slidesList, JSON.stringify(listed));
  for (const p of photos) fs.writeFileSync(path.join(dirs.photosDir, p + '.jpg'), 'jpg:' + p);
  for (const a of ads) addAd(dirs, a);
  return { root, dirs, file: path.join(root, 'ctl', 'tv-control.json') };
}
function addAd(dirs, a) { fs.mkdirSync(path.join(dirs.commercialsDir, a), { recursive: true }); fs.writeFileSync(path.join(dirs.commercialsDir, a, a + '.mp4'), 'mp4:' + a.repeat(20)); }

const day = { ok: true, today: { lines: [{ k: 'church', t: 'Ephesians class tonight' }] }, week: { lines: [{ k: 'trash', t: 'Trash goes out Thursday' }] } };
const fakeGet = async (p) => ({ status: 200, body: JSON.stringify(p === '/dayahead' ? day : p === '/school' ? { ok: false } : { ok: true, on: false }) });
const fakeState = (opts) => tvState({ ...opts, get: fakeGet, weather: async () => ({ short: '55°F, clear', periods: [{ name: 'Today', temperature: 55, shortForecast: 'Sunny', isDaytime: true }] }), sources: false, progress: () => '## 2026-12-03 - v769 deployed: Copy button, Pool check fix' });

// ── The control file ──
test('first run: everything airing today is grandfathered on, and the file is written', () => {
  const L = library();
  const inv = inventory(L.dirs);
  assert.equal(readControl(L.file).state, 'missing');
  const s = syncControl({ file: L.file, inv, now: NOW });
  assert.equal(s.mode, 'controlled'); assert.equal(s.first, true);
  const saved = JSON.parse(fs.readFileSync(L.file, 'utf8'));
  for (const k of ['slide:s-01', 'photo:p-2', 'commercial:ad-three']) { assert.ok(saved.approved[k], k); assert.ok(saved.seenAt[k], k); }
  assert.deepEqual(saved.cardOrder, DEFAULT_ORDER);
  assert.deepEqual(saved.off, {});
  const c = controlsFor(s, inv);
  assert.deepEqual([...c.allow.commercial].sort(), ['ad-one', 'ad-three', 'ad-two']);
});

test('a corrupt control file falls back to today\'s TV (everything airs) and is never overwritten on its own', async () => {
  const L = library();
  fs.mkdirSync(path.dirname(L.file), { recursive: true });
  for (const bad of ['{not json', '[1,2]', 'null', '"x"']) {
    fs.writeFileSync(L.file, bad);
    assert.equal(readControl(L.file).state, 'corrupt', bad);
    const s = syncControl({ file: L.file, inv: inventory(L.dirs), now: NOW });
    assert.equal(s.mode, 'fallback');
    assert.equal(controlsFor(s, inventory(L.dirs)), null);
    assert.equal(fs.readFileSync(L.file, 'utf8'), bad, 'left alone');
    assert.equal(airableNow('commercial:ad-one', L.file), true);
  }
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW });
  const st = await room.stateForTv();
  assert.equal(st.commercials.length, 3); assert.ok(st.slides.length > 0); assert.ok(st.photos.length > 0);
  assert.equal(st.cardsOff, undefined, 'no controls at all: the TV as it was');
  // His next switch keeps the bad file aside and starts a fresh, grandfathered one.
  setSwitch({ file: L.file, keys: ['slide:s-02'], on: false, inv: inventory(L.dirs), now: NOW });
  const fresh = readControl(L.file);
  assert.equal(fresh.state, 'ok'); assert.equal(fresh.data.off['slide:s-02'], true); assert.ok(fresh.data.approved['slide:s-01']);
  assert.ok(fs.readdirSync(path.dirname(L.file)).some((f) => f.startsWith('tv-control.json.bad-')));
});

test('a readable file with junk in it keeps only real keys', () => {
  const L = library();
  fs.mkdirSync(path.dirname(L.file), { recursive: true });
  fs.writeFileSync(L.file, JSON.stringify({ off: { 'slide:s-01': true, '../etc': true, 'info:nope': true, 'info:sports': true }, approved: 'x', cardOrder: ['sports', 'zzz', 'sports'] }));
  const r = readControl(L.file);
  assert.equal(r.state, 'ok');
  assert.deepEqual(r.data.off, { 'slide:s-01': true, 'info:sports': true });
  assert.deepEqual(r.data.approved, {});
  assert.equal(r.data.cardOrder.filter((k) => k === 'sports').length, 1); assert.equal(r.data.cardOrder.length, DEFAULT_ORDER.length);
  assert.equal(parseKey('info:house').name, 'house'); assert.equal(parseKey('slide:A B'), null); assert.equal(parseKey('video:x'), null);
});

// ── The filters ──
test('off things are never in /tv/state, and they stay off until he turns them back on', async () => {
  const L = library();
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW });
  await room.stateForTv(); // first run
  setSwitch({ file: L.file, keys: ['commercial:ad-two', 'slide:s-03', 'photo:p-1', 'info:verse1', 'info:fact2', 'info:house'], on: false, inv: inventory(L.dirs), now: NOW });
  for (let i = 0; i < 3; i++) {
    const s = await room.stateForTv();
    const all = JSON.stringify(s);
    assert.ok(!all.includes('ad-two') && !all.includes('s-03') && !all.includes('p-1'), 'off media left out');
    assert.equal(s.verses[0], null); assert.equal(s.facts[1], null); assert.deepEqual(s.today, []); assert.deepEqual(s.weekLines, []);
    assert.ok(!all.includes('Ephesians class tonight'));
    assert.deepEqual(s.cardsOff.sort(), ['fact2', 'house', 'verse1']);
    assert.ok(!buildDeck(s).some((c) => ['verse1', 'fact2', 'house'].includes(c.key)));
  }
  assert.equal(airableNow('commercial:ad-two', L.file), false);
  assert.equal(airableNow('commercial:ad-one', L.file), true);
  setSwitch({ file: L.file, keys: ['commercial:ad-two', 'info:verse1'], on: true, inv: inventory(L.dirs), now: NOW });
  const s = await room.stateForTv();
  assert.ok(s.commercials.includes('ad-two'), 'back on the TV');
  assert.notEqual(s.verses[0], null);
  assert.equal(airableNow('commercial:ad-two', L.file), true);
});

test('anything new (a commercial folder or a newly listed slide) waits in "Needs your OK" and does not air', async () => {
  const L = library({ ads: ['ad-one'] });
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW });
  await room.stateForTv(); // grandfathers ad-one and the six slides
  addAd(L.dirs, 'ad-brand-new');
  fs.writeFileSync(path.join(L.dirs.slidesDir, 's-new.png'), 'x');
  fs.writeFileSync(L.dirs.slidesList, JSON.stringify(['s-01', 's-02', 's-03', 's-04', 's-05', 's-06', 's-new']));
  fs.writeFileSync(path.join(L.dirs.photosDir, 'p-new.jpg'), 'x');
  for (let i = 0; i < 4; i++) {
    const s = await room.stateForTv();
    assert.ok(!JSON.stringify(s).match(/ad-brand-new|s-new|p-new/), 'pending never airs');
  }
  const ctl = readControl(L.file).data;
  for (const k of ['commercial:ad-brand-new', 'slide:s-new', 'photo:p-new']) { assert.ok(ctl.seenAt[k], 'seen ' + k); assert.ok(isPending(ctl, k), 'pending ' + k); }
  assert.equal(airableNow('commercial:ad-brand-new', L.file), false, 'the TV can\'t fetch it either');
  const rs = await room.roomState();
  assert.deepEqual(rs.pending.sort(), ['commercial:ad-brand-new', 'photo:p-new', 'slide:s-new']);
  assert.equal(rs.library.commercial.find((c) => c.name === 'ad-one').on, true, 'grandfathered stays on');
  setSwitch({ file: L.file, keys: ['commercial:ad-brand-new'], on: true, inv: inventory(L.dirs), now: NOW });
  setSwitch({ file: L.file, keys: ['slide:s-new'], on: false, inv: inventory(L.dirs), now: NOW });
  const after = await room.roomState();
  assert.deepEqual(after.pending, ['photo:p-new']);
  const s = await room.stateForTv();
  assert.ok(s.commercials.includes('ad-brand-new'));
  assert.ok(!JSON.stringify(s).includes('s-new'));
  // A slide on disk that Sati never listed is not in the library at all (her review list still gates it).
  fs.writeFileSync(path.join(L.dirs.slidesDir, 'ad-one-scene1.png'), 'x');
  assert.ok(!(await room.roomState()).library.slide.some((x) => x.name === 'ad-one-scene1'));
});

// ── Card order ──
test('card order: his order is kept, unknown keys dropped, cards he never placed keep their usual neighbours', () => {
  assert.deepEqual(cardOrder(null), DEFAULT_ORDER);
  const mine = ['pet', 'kitchen', ...DEFAULT_ORDER.filter((k) => k !== 'pet' && k !== 'kitchen')];
  assert.deepEqual(cardOrder([...mine, 'bogus', 'pet']), mine, 'his whole order kept; junk and repeats dropped');
  // A card he never placed (say, one added to the TV later) lands right after its usual neighbour.
  const without = mine.filter((k) => k !== 'onthisday');
  const o = cardOrder(without);
  assert.equal(o.length, DEFAULT_ORDER.length); assert.equal(o[o.indexOf('fact3') + 1], 'onthisday');
  assert.equal(new Set(cardOrder(['pet', 'house', 'bogus', 'pet'])).size, DEFAULT_ORDER.length);
  const L = library();
  setOrder({ file: L.file, order: ['info:verse3', 'sports', ...DEFAULT_ORDER.filter((k) => k !== 'verse3' && k !== 'sports')], inv: inventory(L.dirs), now: NOW });
  const saved = readControl(L.file).data.cardOrder;
  assert.deepEqual(saved.slice(0, 3), ['verse3', 'sports', 'christmas']); // 12/13: Christmas mode's card is first by default
  assert.throws(() => setOrder({ file: L.file, order: 'x', inv: inventory(L.dirs) }), /order/);
});

test('the TV plays the info cards in the saved order', async () => {
  const L = library();
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW });
  await room.stateForTv();
  setOrder({ file: L.file, order: ['pet', 'kitchen', 'verse3', ...DEFAULT_ORDER.filter((k) => !['pet', 'kitchen', 'verse3'].includes(k))], inv: inventory(L.dirs), now: NOW });
  const s = await room.stateForTv();
  const keys = infoCards(s, { now: NOW }).map((c) => c.key);
  assert.deepEqual(keys.slice(0, 3), ['pet', 'kitchen', 'verse3']);
});

// ── The shared deck builder ──
const rich = (over = {}) => ({
  weather: '55°F', week: 'Weather: Tue 52°', today: ['Ephesians class tonight', 'A <b>bold</b> & "quoted" line'], weekLines: ['Trash goes out Thursday'],
  trip: { phase: 'before', leave: '2026-12-20T12:00', back: '2026-12-28T19:00', freezes: ['Wed Night: low 30°F'] },
  countdowns: [{ name: 'Christmas', icon: '🎄', days: 21 }, { name: 'New Year', icon: '🎆', days: 0 }, { name: 'Jake', icon: '🎂', days: 1 }],
  church: [{ when: 'Today', time: 'Evening', what: 'Bible History' }],
  verses: [{ ref: 'Psalm 23:1', text: 'The LORD is my shepherd' }, { ref: 'John 3:16', text: 'For God so loved' }, { ref: 'Micah 6:8', text: 'Do justice' }],
  facts: ['f1', 'f2', 'f3', 'f4', 'f5'], onThisDay: { date: 'December 4', year: '1791', text: 'The Observer was first published.' },
  kitchenTip: 'Rest the brisket.', petTip: 'Brush Leia.', sports: [{ icon: '🏈', name: 'Cowboys', record: '5-7', last: 'Won 20-17', next: 'at SEA' }, { icon: '🏀', name: 'Spurs' }, { icon: '⚾', name: 'Rangers', next: 'Apr 1' }, { icon: '🏒', name: 'Stars' }, { icon: '⚽', name: 'Austin FC', last: 'Lost' }],
  traffic: [{ name: 'Work', min: 45, delay: 10, level: 'slow' }, { name: 'School', min: 12, delay: 0, level: 'clear' }],
  forecast: { periods: [{ name: 'Today', temp: 55, text: 'Sunny', rain: 30, day: true }, { name: 'Tonight', temp: 40, text: 'Clear', rain: 0, day: false }], alerts: ['Freeze Watch'] },
  sky: { sunrise: '7:15 AM', sunset: '5:30 PM', daylight: '10h 15m', moon: { icon: '🌕', name: 'Full moon', toFull: 'Tonight' } },
  school: { today: 'School today', back: null, upcoming: ['Dec 21: Christmas Break'] }, space: { title: 'A nebula', text: 'Gas & dust.' },
  packing: ['Thermostat', 'Lock up'], shipped: { version: 'v769', items: ['copy button', 'pool check fix'] },
  slides: Array.from({ length: 60 }, (_, i) => 'slide-' + i), photos: ['p-a', 'p-b', 'p-c', 'p-d'], commercials: ['ad-x', 'ad-y', 'ad-z'],
  ...over,
});

test('the shared deck builder makes exactly the deck the old TV code made, when there are no controls', () => {
  const states = [rich(), rich({ live: 'Front door' }), rich({ trip: null, sports: null, traffic: null, space: null, packing: [] }), rich({ slides: [], photos: [], commercials: [] }),
    rich({ verses: [], verse: { ref: 'Psalm 46:10', text: 'Be still' } }), rich({ today: [], weekLines: [], facts: [], countdowns: [], church: [], shipped: null, onThisDay: null, kitchenTip: null, petTip: null, forecast: null, sky: null, school: null }), {}];
  for (const [si, s] of states.entries()) for (const pass of [0, 1, 2, 7]) for (const token of ['', 'a b&c']) {
    const now = new Date(2026, 11, 4, 9 + pass);
    assert.deepEqual(buildDeck(s, { token, pass, now }).map((c) => c.html), legacyCards(s, token, pass, now), `state ${si} pass ${pass}`);
  }
  // And the deck from the real /tv/state with everything grandfathered on equals the one with no controls at all.
});

test('a grandfathered first run gives the TV the same deck as before the control room', async () => {
  const L = library();
  const before = await fakeState({ ...L.dirs, now: NOW });
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW });
  const after = await room.stateForTv();
  // Cards added after the control room (12/18 Spanish word, riddle) have no legacy version; compare the rest.
  const old = (s) => ({ ...s, spanish: null, riddle: null });
  assert.ok(after.spanish && after.riddle, 'the new cards are in the real state');
  for (const pass of [0, 1, 3]) assert.deepEqual(buildDeck(old(after), { token: 't', pass, now: NOW }).map((c) => c.html), legacyCards(old(before), 't', pass, NOW));
  assert.deepEqual(after.commercials, before.commercials); assert.deepEqual(after.slides, before.slides); assert.deepEqual(after.photos, before.photos);
});

test('mixIn (now in tv-deck.js) never puts two pictures or commercials back to back', () => {
  for (const L of [3, 8, 14, 17]) for (const M of [0, 1, 2, 5, 10, 20]) {
    const out = mixIn(Array.from({ length: L }, (_, i) => 'i' + i), Array.from({ length: M }, (_, i) => 'm' + i));
    for (let j = 0; j < out.length; j++) assert.ok(!(out[j][0] === 'm' && out[(j + 1) % out.length][0] === 'm'));
  }
});

test('"Coming up next" starts after what the TV is showing and runs on into its next pass', () => {
  const s = rich();
  const d0 = buildDeck(s, { pass: 3 }), d1 = buildDeck(s, { pass: 4 });
  const u = upNext(s, { position: { idx: d0.length - 2, pass: 3 }, n: 20 });
  assert.equal(u.length, 20);
  assert.equal(u[0].key, d0[d0.length - 1].key);
  assert.deepEqual(u.slice(1).map((x) => x.key), d1.slice(0, 19).map((x) => x.key));
  assert.deepEqual(upNext(s, { n: 5 }).map((x) => x.key), buildDeck(s).slice(0, 5).map((x) => x.key));
  const live = upNext(rich({ live: 'Front door' }), { n: 200 });
  assert.equal(live.filter((x) => x.kind === 'live').length, 1, 'the live camera plays once');
  assert.equal(parsePosition(new URL('http://x/tv/state?pos=4&pass=2')).idx, 4);
  assert.equal(parsePosition(new URL('http://x/tv/state?pos=-1&pass=2')), null);
  assert.equal(parsePosition(new URL('http://x/tv/state')), null);
});

// ── The routes' auth ──
const HORACE = 'h'.repeat(32), TV = 't'.repeat(32);
async function serve(room) {
  const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  const readJson = async (req) => { let b = ''; for await (const c of req) b += c; return JSON.parse(b || '{}'); };
  const refused = [];
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    room.handle(req, res, url, { whoIs: (t) => (t === HORACE ? 'horace' : t === TV ? 'tv' : null), refuse: (r) => refused.push(r), json, readJson })
      .catch((e) => json(res, e.status || 500, { error: e.message }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, refused, close: () => new Promise((r) => srv.close(r)) };
}
const post = (base, p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('control room routes: Horace\'s token in the header only; the TV token and URL tokens can\'t change anything', async () => {
  const L = library();
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW, draftsDir: tmp('drafts-') });
  const S = await serve(room);
  try {
    assert.equal((await fetch(S.base + '/tvroom/state')).status, 401);
    assert.equal((await fetch(S.base + '/tvroom/state', { headers: { Authorization: 'Bearer ' + TV } })).status, 403);
    const ok = await fetch(S.base + '/tvroom/state', { headers: { Authorization: 'Bearer ' + HORACE } });
    assert.equal(ok.status, 200);
    const st = await ok.json();
    assert.equal(st.library.info.length, DEFAULT_ORDER.length); assert.equal(st.upNext.length, 20);
    assert.equal(st.library.commercial.length, 3);
    // Writes: the TV's token is refused, and so is his own token riding the URL.
    assert.equal((await post(S.base, '/tvroom/switch', { keys: ['commercial:ad-one'], on: false }, { Authorization: 'Bearer ' + TV })).status, 403);
    assert.equal((await post(S.base, `/tvroom/switch?t=${HORACE}`, { keys: ['commercial:ad-one'], on: false })).status, 401);
    assert.equal((await post(S.base, '/tvroom/order', { order: ['pet'] }, { Authorization: 'Bearer ' + TV })).status, 403);
    assert.equal((await post(S.base, '/tvroom/sandbox/save', { type: 'slide', title: 'x' }, { Authorization: 'Bearer ' + TV })).status, 403);
    assert.equal((await post(S.base, '/tvroom/sandbox/send', { id: 'tvd-20261204-abcdef' }, { Authorization: 'Bearer ' + TV })).status, 403);
    assert.equal(readControl(L.file).data.off['commercial:ad-one'], undefined, 'nothing changed');
    const r = await post(S.base, '/tvroom/switch', { keys: ['commercial:ad-one'], on: false }, { Authorization: 'Bearer ' + HORACE });
    assert.equal(r.status, 200);
    assert.equal(readControl(L.file).data.off['commercial:ad-one'], true);
    assert.equal((await r.json()).library.commercial.find((c) => c.name === 'ad-one').on, false);
    assert.equal((await post(S.base, '/tvroom/switch', { keys: ['slide:../x'], on: true }, { Authorization: 'Bearer ' + HORACE })).status, 400);
    assert.equal((await post(S.base, '/tvroom/order', { order: ['pet', ...DEFAULT_ORDER.filter((k) => k !== 'pet')] }, { Authorization: 'Bearer ' + HORACE })).status, 200);
    assert.equal(readControl(L.file).data.cardOrder[0], 'pet');
    // Previews: his token in the URL works (a picture can't send a header) even for an off item; the TV's doesn't.
    const f = await fetch(`${S.base}/tvroom/file/commercial/ad-one.mp4?t=${HORACE}`, { headers: { Range: 'bytes=0-3' } });
    assert.equal(f.status, 206); assert.equal(await f.text(), 'mp4:');
    assert.equal((await fetch(`${S.base}/tvroom/file/slide/s-01.png?t=${TV}`)).status, 403);
    assert.equal((await fetch(`${S.base}/tvroom/file/slide/s-01.png?t=nope`)).status, 401);
    assert.equal(await (await fetch(`${S.base}/tvroom/file/slide/s-01.png?t=${HORACE}`)).text(), 'png:s-01');
    assert.equal((await fetch(`${S.base}/tvroom/file/slide/s-01.jpg?t=${HORACE}`)).status, 404);
    assert.equal((await fetch(`${S.base}/tvroom/file/slide/missing.png?t=${HORACE}`)).status, 404);
    assert.ok(S.refused.length >= 3);
  } finally { await S.close(); }
});

test('the server gives the TV-only token read access to /tv/* and nothing else', () => {
  const src = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(src, /function tvTokenOk\(/);
  assert.match(src, /config\.tvToken === config\.token\) return false/);
  // The control room's own check decides 'horace' only on the full Oracle token.
  assert.match(src, /tokenOk\(t\) \? 'horace' : tvTokenOk\(t\) \? 'tv' : null/);
  // The TV's picture and video routes also ask the control file before serving anything.
  assert.match(src, /tvRoom\.airable\(`\$\{tvs\[1\]\}:\$\{tvs\[2\]\}`\)/);
  assert.match(src, /tvRoom\.airable\(`commercial:\$\{tvm\[1\]\}`\)/);
  // tvTokenOk appears only in the /tv/* reads and the control room's who-is check.
  const uses = src.split('\n').filter((l) => /tvReadOk\(|tvTokenOk\(/.test(l) && !/^function|^const tvReadOk/.test(l.trim()));
  for (const l of uses) assert.match(l, /tv (request|live video|image|media)|'tv' : null/, l);
});

// ── The sandbox ──
const SCRIPT = {
  type: 'script', title: 'Dad Joke Deluxe', format: 'skit', voice: 'pappy', mood: 'sitcom', punch: 'now 50% cornier', photos: ['p-1', 'not-a-photo'],
  scenes: [
    { prompt: 'He stands on a small comedy stage with a microphone.', motion: 'he grins', lines: [{ speaker: 'Narrator', text: 'Live, for one night only.', delivery: 'booming' }, { speaker: 'Horace', text: 'Is this thing on?', delivery: 'deadpan' }] },
    { prompt: 'He takes a bow.', lines: [{ text: 'He has heard your groans.' }, { text: '' }] },
  ],
};

test('sandbox: a script saves as a draft spec in the commercial maker\'s shape, never in the commercials folder', () => {
  const dir = tmp('drafts-');
  const { draft, warnings } = saveDraft(SCRIPT, { dir, now: NOW, photos: ['p-1', 'p-2'] });
  assert.deepEqual(warnings, []);
  assert.equal(draft.name, 'ad-sandbox-dad-joke-deluxe'); assert.equal(draft.voice, 'pappy'); assert.equal(draft.format, 'skit');
  assert.equal(draft.kind, undefined, 'spec "kind" means person/dog/cat to the maker, so commercial|skit is "format"');
  assert.deepEqual(draft.photos, ['data/commercials/tv-photos/p-1.jpg']);
  // No Studio fields yet: a zoom in, no key shot, the default hold, and a timing guessed from the words.
  assert.deepEqual(draft.scenes, [{ prompt: 'He stands on a small comedy stage with a microphone.', motion: 'he grins', camera: 'in', video: false, hold: 0.8, seconds: 5.5 },
    { prompt: 'He takes a bow.', motion: '', camera: 'in', video: false, hold: 0.8, seconds: 3.1 }]);
  assert.deepEqual(draft.lines.map((l) => [l.at, l.scene, l.speaker, l.text, l.delivery]), [
    [0.4, 1, 'Narrator', 'Live, for one night only.', 'booming'], [2.8, 1, 'Horace', 'Is this thing on?', 'deadpan'], [5.5, 2, 'Narrator', 'He has heard your groans.', '']]);
  assert.equal(draft.seconds, 8.6);
  assert.equal(draft.title, 'DAD JOKE DELUXE'); assert.equal(draft.punch, 'NOW 50% CORNIER');
  assert.match(draft.music.tags, /sitcom/); assert.equal(draft.music.lyrics, '[instrumental]');
  assert.equal(draft.draft.status, 'draft'); assert.match(draft.draft.id, /^tvd-20261204-[a-f0-9]{6}$/);
  assert.ok(fs.existsSync(path.join(dir, draft.draft.id + '.json')));
  assert.equal(listDrafts({ dir }).length, 1);
  assert.ok(voices().some((v) => v.id === 'oracle') && voices().some((v) => v.id === 'pappy'));
  // A change keeps the id; a bad id, an empty scene or no lines are refused.
  const again = saveDraft({ ...SCRIPT, id: draft.draft.id, title: 'Dad Joke Deluxe 2' }, { dir, now: NOW, photos: [] });
  assert.equal(again.draft.draft.id, draft.draft.id); assert.equal(listDrafts({ dir }).length, 1);
  assert.throws(() => saveDraft({ ...SCRIPT, id: '../../x' }, { dir, photos: [] }), /bad draft id/);
  assert.throws(() => saveDraft({ ...SCRIPT, scenes: [{ prompt: '', lines: [{ text: 'hi' }] }] }, { dir, photos: [] }), /scene 1 needs a picture/);
  assert.throws(() => saveDraft({ ...SCRIPT, scenes: [{ prompt: 'x', lines: [] }] }, { dir, photos: [] }), /spoken line/);
  assert.throws(() => saveDraft({ type: 'nope' }, { dir }), /type/);
});

test('sandbox: a slide draft, and money or private words get a warning and can\'t go to Sati', async () => {
  const dir = tmp('drafts-');
  assert.throws(() => saveDraft({ type: 'slide', template: 'photo', title: 'Hi' }, { dir, photos: ['p-1'] }), /needs a photo/);
  assert.throws(() => saveDraft({ type: 'slide', title: 'Hi', photo: 'ghost' }, { dir, photos: ['p-1'] }), /TV photos/);
  const ok = saveDraft({ type: 'slide', template: 'banner', title: 'Taylor\'s Brisket', line: 'Twelve hours of smoke.', photo: 'p-1' }, { dir, now: NOW, photos: ['p-1'] });
  assert.equal(ok.draft.template, 'banner'); assert.equal(ok.draft.photo, 'p-1'); assert.equal(ok.draft.draft.type, 'slide');
  const money = saveDraft({ type: 'slide', title: 'The Pool is full', line: 'We have $500 left' }, { dir, now: NOW, photos: [] });
  assert.equal(money.warnings.length, 1); assert.match(money.warnings[0], /never go on the TV/);
  let called = 0;
  await assert.rejects(sendToSati(money.draft.draft.id, { dir, handoff: async () => { called++; return { ok: true, id: 'o-x' }; } }), /never go on the TV/);
  assert.equal(called, 0);
  deleteDraft(money.draft.draft.id, { dir });
  assert.equal(readDraft(money.draft.draft.id, { dir }), null);
});

test('sandbox: "Send to Sati" writes one crew card for Sati (card only, never a run) and marks the draft requested', async () => {
  const dir = tmp('drafts-');
  const { draft } = saveDraft(SCRIPT, { dir, now: NOW, photos: ['p-1'] });
  const calls = [];
  const fake = async (h) => { calls.push(h); return { ok: true, id: 'o-20261204-abc123', message: 'Handed to Sati' }; };
  const r = await sendToSati(draft.draft.id, { dir, now: NOW, handoff: fake });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'sati'); assert.equal(calls[0].run, undefined); assert.equal(calls[0].needsHorace, false);
  assert.match(calls[0].ask, /Dad Joke Deluxe/i); assert.ok(calls[0].ask.includes(path.join(dir, draft.draft.id + '.json')));
  assert.equal(r.card, 'o-20261204-abc123');
  const saved = readDraft(draft.draft.id, { dir });
  assert.equal(saved.draft.status, 'requested'); assert.equal(saved.draft.card, 'o-20261204-abc123');
  await assert.rejects(sendToSati(draft.draft.id, { dir, handoff: fake }), /already sent/);
  assert.equal(calls.length, 1);
  // Changing it after sending makes it sendable again.
  saveDraft({ ...SCRIPT, id: draft.draft.id }, { dir, now: NOW, photos: [] });
  assert.equal(readDraft(draft.draft.id, { dir }).draft.status, 'draft');
  // With the real crew bridge (pointed at a temp crew folder): Sati's inbox gets the handoff, the board gets a card.
  const crew = tmp('crew-'), was = getCrewDir();
  setCrewDir(crew);
  try {
    const real = await sendToSati(draft.draft.id, { dir, now: NOW });
    const inbox = fs.readdirSync(path.join(crew, 'sati', 'inbox'));
    assert.deepEqual(inbox, [real.card + '.json']);
    const rec = JSON.parse(fs.readFileSync(path.join(crew, 'sati', 'inbox', inbox[0]), 'utf8'));
    assert.equal(rec.to, 'Sati'); assert.equal(rec.card.status, 'open'); assert.equal(rec.needsHorace, false);
    assert.match(fs.readFileSync(path.join(crew, 'handoffs.md'), 'utf8'), /Oracle -> Sati \(card o-\d{8}-[a-f0-9]{6}, open\) \| Make this TV skit .*DAD JOKE DELUXE/);
    assert.equal(fs.readFileSync(path.join(crew, 'board-outbox.jsonl'), 'utf8').trim().split('\n').length, 1, 'card only, no run');
  } finally { setCrewDir(was); }
});

test('sandbox routes save, list and send through the control room', async () => {
  const L = library();
  const draftsDir = tmp('drafts-'), sent = [];
  const room = createTvRoom({ file: L.file, dirs: L.dirs, tvStateImpl: fakeState, now: () => NOW, draftsDir, handoff: async (h) => { sent.push(h); return { ok: true, id: 'o-1' }; } });
  const S = await serve(room);
  const H = { Authorization: 'Bearer ' + HORACE };
  try {
    const sb = await (await fetch(S.base + '/tvroom/sandbox', { headers: H })).json();
    assert.deepEqual(sb.photos, ['p-1', 'p-2', 'p-3']); assert.ok(sb.voices.length >= 4); assert.ok(sb.templates.length >= 3); assert.ok(sb.moods.length >= 3);
    const saved = await (await post(S.base, '/tvroom/sandbox/save', { type: 'slide', title: 'Leia', line: 'Good girl', photo: 'p-2', template: 'photo' }, H)).json();
    assert.equal(saved.ok, true);
    const r = await post(S.base, '/tvroom/sandbox/send', { id: saved.draft.draft.id }, H);
    assert.equal(r.status, 200); assert.equal(sent.length, 1); assert.equal(sent[0].to, 'sati');
    assert.equal((await post(S.base, '/tvroom/sandbox/send', { id: saved.draft.draft.id }, H)).status, 409);
    // Nothing in the sandbox airs.
    assert.ok(!JSON.stringify(await room.stateForTv()).includes('sandbox'));
  } finally { await S.close(); }
});

// ── The pages ──
function tagsBalanced(html) {
  const VOID = new Set(['meta', 'link', 'input', 'br', 'img', 'hr', 'source', 'option']);
  const stack = [];
  for (const m of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g)) {
    const [, close, name, self] = m, tag = name.toLowerCase();
    if (tag === '!doctype' || VOID.has(tag) || self) continue;
    if (!close) stack.push(tag);
    else { const top = stack.pop(); if (top !== tag) return `</${tag}> closes <${top}>`; }
  }
  return stack.length ? `unclosed: ${stack.join(', ')}` : null;
}
test('the control room page: no inline script or style, tags balanced, linked from the Oracle\'s More menu', () => {
  const html = fs.readFileSync(new URL('../public/tvroom.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<style|<script>(?!<\/script>)|<script(?![^>]*\bsrc=)|\sstyle=|\son[a-z]+=/i);
  assert.match(html, /src="tvroom\.js"/); assert.match(html, /href="tvroom\.css"/);
  assert.equal(tagsBalanced(html), null);
  const tv = fs.readFileSync(new URL('../public/tv.html', import.meta.url), 'utf8');
  assert.match(tv, /<script type="module" src="tv-app\.js"><\/script>/);
  assert.equal(tagsBalanced(tv), null);
  const oracle = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(oracle, /<nav class="door-menu-list"[\s\S]*?<a href="tvroom\.html"[^>]*>(?:<svg[^]*?<\/svg>)?TV<\/a>[\s\S]*?<\/nav>/);
  const app = fs.readFileSync(new URL('../public/tv-app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{ buildDeck, mixIn, esc(, withBackdrop)?(, fitCard)? \} from '\.\/tv-deck\.js'/);
  assert.match(app, /buildDeck\(s, \{ token, pass(, now: simNow\(\))? \}\)/);
});

test('the Virtual TV (Horace\'s 1D): a preview that can never change the real TV', () => {
  const app = fs.readFileSync(new URL('../public/tv-app.js', import.meta.url), 'utf8');
  // It never reports a position (so "Coming up next" follows the real TV), never routes sound to the kitchen TV,
  // never speaks, never reloads, never wakes the camera, and only takes orders from its own parent page.
  assert.match(app, /fetch\(preview \? 'tv\/state' : 'tv\/state\?pos='/);
  assert.match(app, /if \(!preview\) \{ findSink\(\);/);
  assert.match(app, /if \(!soundOn \|\| night \|\| preview\) return talking;/);
  assert.match(app, /if \(!preview\) setTimeout\(\(\) => location\.reload\(\)/);
  assert.match(app, /function startLive\(el, v\) \{\s*\/\/[^\n]*\n\s*if \(preview\) \{/);
  assert.match(app, /e\.origin !== location\.origin \|\| e\.source !== parent/);
  assert.match(app, /'tvroom\/file\/' \+ kind/);
  const room = fs.readFileSync(new URL('../public/tvroom.js', import.meta.url), 'utf8');
  assert.match(room, /vtvFrame\.src = 'tv\.html\?preview=1'/);
  assert.match(room, /e\.origin !== location\.origin \|\| e\.source !== vtvFrame\.contentWindow/);
  assert.match(room, /postMessage\(m, location\.origin\)/);
  const html = fs.readFileSync(new URL('../public/tvroom.html', import.meta.url), 'utf8');
  for (const act of ['vtv-prev', 'vtv-hold', 'vtv-next', 'vtv-skip', 'vtv-sync']) assert.match(html, new RegExp(`data-act="${act}"`));
  assert.match(html, /<iframe id="vtv"[^>]*src="about:blank"/);
});

// ── The Studio (12/4, his 2C 3A) ──
test('studio timing: pauses, measured lengths and holds set each shot; the first line gets a breath', () => {
  const tl = timeline([
    { hold: 1, lines: [{ text: 'Are you tired?', dur: 1.2 }, { text: 'Of THIS?', pause: 1.5, dur: 0.8 }] },
    { camera: 'still', hold: null, lines: [{ text: '' }] },
  ]);
  assert.deepEqual(tl.scenes[0].lines, [{ at: 0.4, seconds: 1.2 }, { at: 3.3, seconds: 0.8 }]);
  assert.equal(tl.scenes[0].seconds, 5.2); // 0.4 + 1.2 + .15 + 1.5 + .8 + .15 + hold 1
  assert.deepEqual(tl.scenes[1], { start: 5.2, seconds: 2, lines: [] }); // a shot with no words still lasts 2 s
  assert.equal(tl.total, 7.2); assert.equal(tl.guessed, false);
  assert.equal(timeline([{ lines: [{ text: 'one two three' }] }]).guessed, true);
  assert.equal(stressed('is this thing on', 'thing'), 'is this THING on');
  assert.equal(stressed('nothing here', 'thing'), 'nothing here', 'whole words only');
});

test('studio: a draft keeps every shot\'s and line\'s direction, drops what isn\'t real, and refuses over a minute', () => {
  const dir = tmp('drafts-');
  const { draft } = saveDraft({ ...SCRIPT, scenes: [
    { prompt: 'A stage.', camera: 'left', video: 1, hold: 9, photo: 'p-1',
      lines: [{ text: 'Is this thing on?', style: 'deadpan', pause: 1.2, speed: 2, stress: 'thing', voice: 'oracle', dur: 1.6 },
        { text: 'Hello', style: 'shouting', stress: 'nope', voice: 'ghost', dur: 99 }] },
    { prompt: 'A bow.', camera: 'sideways', photo: 'ghost', lines: [{ text: 'Thank you.' }] },
  ] }, { dir, now: NOW, photos: ['p-1'] });
  assert.deepEqual(draft.scenes[0], { prompt: 'A stage.', motion: '', camera: 'left', video: true, hold: 4, photo: 'p-1', seconds: draft.scenes[0].seconds });
  assert.deepEqual(draft.scenes[1].camera, 'in'); assert.equal(draft.scenes[1].photo, undefined);
  const [a, b] = draft.lines;
  assert.deepEqual([a.at, a.style, a.pause, a.speed, a.stress, a.voice, a.dur], [1.6, 'deadpan', 1.2, 1.25, 'thing', 'oracle', 1.6]);
  assert.deepEqual([b.style, b.stress, b.voice, b.dur], ['natural', undefined, undefined, undefined]);
  assert.equal(draft.seconds, draft.scenes[0].seconds + draft.scenes[1].seconds);
  const long = { prompt: 'x', hold: 4, lines: [{ text: 'a', pause: 3, dur: 20 }] };
  saveDraft({ ...SCRIPT, scenes: [long, long, long] }, { dir, photos: [] }); // 81 s: fine since 12/4 (deeper skits)
  assert.throws(() => saveDraft({ ...SCRIPT, scenes: Array(7).fill(long) }, { dir, photos: [] }), /under 180/);
});

test('studio: a line is voiced with its direction once, then served from the cache; bad asks are refused', async () => {
  const dir = tmp('vc-'), calls = [];
  const synth = async (text, voice, speed, opts) => { calls.push({ text, voice, speed, ...opts.say }); return { ok: true, audio: Buffer.from('RIFFfake') }; };
  const ask = { voice: 'pappy', text: 'Is this thing on?', style: 'deadpan', speed: 0.9, stress: 'thing' };
  const r1 = await studioSay(ask, { dir, synth });
  assert.equal(r1.ok, true); assert.equal(r1.cached, false);
  assert.deepEqual(calls, [{ text: 'Is this THING on?', voice: 'pappy', speed: 0.9, exaggeration: 0.25, cfg: 0.4 }]);
  const r2 = await studioSay(ask, { dir, synth });
  assert.equal(r2.cached, true); assert.equal(calls.length, 1); assert.equal(r2.audio.toString(), 'RIFFfake');
  assert.equal((await studioSay({ ...ask, voice: 'nobody' }, { dir, synth })).status, 400);
  assert.equal((await studioSay({ ...ask, text: '  ' }, { dir, synth })).status, 400);
  const down = await studioSay({ ...ask, text: 'new' }, { dir, synth: async () => ({ ok: false, status: 503, error: 'Designed voice: busy' }) });
  assert.deepEqual([down.ok, down.status, down.error], [false, 503, 'Designed voice: busy']);
  const wav = studioMusic(3);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF'); assert.equal(wav.readUInt32LE(24), 22050);
});

// ── The Quality Lab (12/4, his 1D step C) ──
test('lab: a scorecard keeps the scored cut, a re-render is a new cut, notes go to Sati once, and a spec opens in the Studio', async () => {
  const cdir = tmp('com-'), dir = tmp('lab-'), drafts = tmp('dr-'), cards = [];
  fs.mkdirSync(path.join(cdir, 'ad-pappy'), { recursive: true }); fs.mkdirSync(path.join(cdir, 'specs'));
  fs.writeFileSync(path.join(cdir, 'ad-pappy', 'ad-pappy.mp4'), 'cut one');
  fs.writeFileSync(path.join(cdir, 'specs', 'pappy.json'), JSON.stringify({ name: 'ad-pappy', title: "PAPPY'S KITCHEN", voice: 'pappy', punch: 'COME AND GET IT',
    scenes: [{ prompt: 'a soggy supper', motion: 'rain' }, { prompt: 'Pappy and his skillet', motion: 'he grins' }],
    lines: [{ at: 0.6, text: 'Tired of soggy suppers?' }, { at: 5.6, text: "I'm Pappy Skillet." }] }));
  let t = Date.parse('2026-12-04T20:00:00Z');
  const lab = createLab({ dir, commercialsDir: cdir, list: () => ['ad-pappy'], titleOf: () => ({ title: "Pappy's Kitchen", format: 'commercial' }),
    handoff: async (c) => { cards.push(c); return { ok: true, id: 'card-' + cards.length }; }, draftsDir: drafts, now: () => new Date(t += 1000) });
  assert.throws(() => lab.score({ name: 'ad-pappy', scores: { timing: 6 } }), /1 to 5/);
  assert.throws(() => lab.score({ name: 'ad-pappy', scores: {} }), /at least one/);
  assert.throws(() => lab.score({ name: '../x', scores: { timing: 2 } }), /no such/);
  await assert.rejects(lab.remake({ name: 'ad-pappy' }), /score it first/);
  const c1 = lab.score({ name: 'ad-pappy', scores: { timing: 2, voice: 4, motion: 1 }, notes: 'Hold the skillet shot a beat longer.' });
  assert.equal(fs.readFileSync(lab.cutFile('ad-pappy', c1.cut), 'utf8'), 'cut one');
  assert.equal(lab.cutFile('ad-pappy', '../../etc'), null);
  let s = lab.state().items[0];
  assert.equal(s.scoredThisCut, true); assert.deepEqual(s.cuts, [c1.cut]); assert.equal(s.hasSpec, true);
  // Sati gets the scores, the notes and what to fix first; a second send waits for a new score.
  const r = await lab.remake({ name: 'ad-pappy' });
  assert.equal(r.card, 'card-1'); assert.equal(cards[0].to, 'sati'); assert.equal(cards[0].needsHorace, false);
  assert.match(cards[0].ask, /Timing 2\/5, Voice 4\/5, Motion 1\/5/); assert.match(cards[0].ask, /Hold the skillet shot/); assert.match(cards[0].ask, /Fix the timing and motion first/);
  await assert.rejects(lab.remake({ name: 'ad-pappy' }), /already went/);
  // Sati's remake replaces the mp4: a new cut, not yet scored, with the old one kept for side by side.
  const later = new Date(Date.now() + 60000); fs.writeFileSync(path.join(cdir, 'ad-pappy', 'ad-pappy.mp4'), 'cut two, longer'); fs.utimesSync(path.join(cdir, 'ad-pappy', 'ad-pappy.mp4'), later, later);
  s = lab.state().items[0];
  assert.equal(s.scoredThisCut, false); assert.notEqual(s.cut, c1.cut); assert.deepEqual(s.cuts, [c1.cut]);
  const c2 = lab.score({ name: 'ad-pappy', scores: { timing: 4 } });
  assert.deepEqual(lab.state().items[0].cuts, [c2.cut, c1.cut]);
  // Open in Studio: an old spec becomes a Studio draft, lines in their 5-second scenes, stills by default.
  const { draft } = lab.toStudio({ name: 'ad-pappy' });
  assert.equal(draft.title, "PAPPY'S KITCHEN"); assert.equal(draft.voice, 'pappy');
  assert.deepEqual(draft.lines.map((l) => [l.scene, l.text]), [[1, 'Tired of soggy suppers?'], [2, "I'm Pappy Skillet."]]);
  assert.deepEqual(draft.scenes.map((x) => [x.camera, x.video]), [['in', false], ['in', false]]);
  assert.ok(fs.existsSync(path.join(drafts, draft.draft.id + '.json')));
});

// ── The Merovingian (12/4, his 1A 2A 3A 4A) ──
test('R-rated drafts never have the kids in them, by name, nickname or photo; family drafts may', () => {
  const dir = tmp('drafts-');
  const R = { ...SCRIPT, rating: 'mature', title: 'Reservoir Hogs', scenes: [{ prompt: 'Taylor in a black suit at the smoker, slow motion', lines: [{ text: 'You shoot me in a dream, you better wake up and apologize.' }] }] };
  assert.equal(saveDraft(R, { dir, photos: ['taylor-1'] }).draft.rating, 'mature');
  assert.throws(() => saveDraft({ ...R, scenes: [{ prompt: 'Kai with a bazooka', lines: [{ text: 'Boom.' }] }] }, { dir, photos: [] }), /never has the kids in it \(Kai\)/);
  assert.throws(() => saveDraft({ ...R, scenes: [{ prompt: 'a standoff', lines: [{ speaker: 'Tati', text: 'Hands up.' }] }] }, { dir, photos: [] }), /Tati/);
  assert.throws(() => saveDraft({ ...R, scenes: [{ prompt: 'a standoff', photo: 'katana-3', lines: [{ text: 'Hands up.' }] }] }, { dir, photos: ['katana-3'] }), /katana-3/);
  assert.throws(() => saveDraft({ ...R, photos: ['tati-2'] }, { dir, photos: ['tati-2'] }), /tati-2/);
  assert.equal(saveDraft({ ...R, rating: 'family', scenes: [{ prompt: 'Kai the superhero', lines: [{ text: 'Kai saves the day.' }] }] }, { dir, photos: [] }).draft.rating, 'family');
  assert.equal(saveDraft({ ...R, rating: 'nope' }, { dir, photos: [] }).draft.rating, 'family', 'anything else is family');
  // "Kathy" and "Kaiser" are not the kids.
  assert.equal(saveDraft({ ...R, scenes: [{ prompt: 'Kathy at the Kaiser roll stand', lines: [{ text: 'Hey.' }] }] }, { dir, photos: [] }).draft.rating, 'mature');
  assert.equal(kidsIn({ title: 'x', scenes: [], lines: [] }).length, 0);
});

test('R-rated cuts never reach the kitchen TV, whatever the switches say', async () => {
  const cdir = tmp('com-');
  for (const n of ['ad-hogs', 'ad-pappy']) { fs.mkdirSync(path.join(cdir, n), { recursive: true }); fs.writeFileSync(path.join(cdir, n, `${n}.mp4`), 'x'); }
  fs.mkdirSync(path.join(cdir, 'specs')); fs.writeFileSync(path.join(cdir, 'specs', 'hogs.json'), JSON.stringify({ title: 'RESERVOIR HOGS', rating: 'mature' }));
  assert.equal(isMatureCommercial('ad-hogs', cdir), true); assert.equal(isMatureCommercial('ad-pappy', cdir), false);
  const s = await tvState({ commercialsDir: cdir, slidesDir: tmp('sl-'), photosDir: tmp('ph-'), get: async () => ({ status: 500 }), weather: async () => null, progress: () => '' });
  assert.ok(!JSON.stringify(s.commercials).includes('ad-hogs')); assert.ok(JSON.stringify(s.commercials).includes('ad-pappy'));
  const room = createTvRoom({ file: path.join(tmp('ctl-'), 'c.json'), dirs: { commercialsDir: cdir, slidesDir: tmp('sl-'), photosDir: tmp('ph-') }, draftsDir: tmp('dr-') });
  assert.equal(room.airable('commercial:ad-hogs'), false); assert.equal(room.airable('commercial:ad-pappy'), true);
  const st = await room.roomState();
  const hogs = st.library.commercial.find((x) => x.name === 'ad-hogs');
  assert.deepEqual([hogs.mature, hogs.on, hogs.pending], [true, false, false]);
});

test('the Merovingian only reads and writes drafts; his self grows, is logged, and Horace can undo it', () => {
  for (const t of ['Bash', 'Write', 'Edit', 'mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__trash_thread', 'mcp__watson__wolf_hall', 'mcp__claude_ai_Notion__notion-update-page'])
    assert.ok(merovingianBlock(t), `${t} is refused`);
  for (const t of ['mcp__merovingian__write_draft', 'Read', 'Grep', 'mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Google_Calendar__list_events', 'mcp__claude_ai_Google_Drive__read_file_content'])
    assert.equal(merovingianBlock(t), null, `${t} is allowed`);
  const file = path.join(tmp('mero-'), 'self.json');
  assert.equal(readSelf(file).persona, START_PERSONA);
  assert.throws(() => evolve({ persona: 'x' }, { file }), /why/);
  evolve({ addTaste: ['Loves a slow deadpan stare before the punchline', 'Hates fart jokes'], why: 'he laughed at the stare' }, { file, now: NOW });
  evolve({ persona: 'Warmer with Neo now; still vicious with a punchline.', why: 'three good sessions' }, { file, now: NOW });
  assert.equal(evolve({ addTaste: ['hates FART jokes'], why: 'again' }, { file }).changed, false, 'no duplicates');
  let s = readSelf(file);
  assert.equal(s.taste.length, 2); assert.equal(s.log.length, 2); assert.match(s.persona, /Warmer/);
  s = undoChange(1, { file, now: NOW });
  assert.equal(s.persona, START_PERSONA); assert.equal(s.log[1].undone, true); assert.equal(s.log[2].by, 'horace');
  assert.throws(() => undoChange(1, { file }), /no such change/);
  s = undoChange(0, { file, now: NOW });
  assert.deepEqual(s.taste, []);
});
