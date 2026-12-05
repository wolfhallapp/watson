// The TV control room (12/4/2026, Horace's picks): public/tvroom.html on his Oracle screen (More -> TV).
//   GET  /tvroom/state                     the library (info cards, slides, photos, commercials & skits) with each
//                                          one's switch, "Needs your OK", and the next ~20 things the TV will play
//   POST /tvroom/switch { keys, on }       on/off (on = OK'd); off stays off until he turns it back on
//   POST /tvroom/order { order }           the info cards' order
//   GET  /tvroom/file/<kind>/<name>.<ext>?t=   a thumbnail or preview of anything in the library, even if off or new
//   GET  /tvroom/sandbox                   drafts, slide looks, voices, music moods, photos
//   POST /tvroom/sandbox/save | send | delete   drafts, and "Send to Sati to make" (a crew card, never a render)
//   GET  /tvroom/sati                      Sati's queue: her cards, each render's progress, her notes, suggestions (read-only)
// Horace's Oracle token only. A TV-only token (WATSON_TV_TOKEN) is refused here, and a write must carry his token in
// the Authorization header: a token riding a URL (?t=, as the TV's pictures and videos do) never changes anything.
import fs from 'node:fs';
import path from 'node:path';
import { tvState, COMMERCIALS_DIR, SLIDES_DIR, PHOTOS_DIR, isMatureCommercial } from './tv.js';
import { CONTROL_FILE, inventory, syncControl, controlsFor, isOn, isPending, setSwitch, setOrder, airableNow, MEDIA_KINDS } from './tv-control.js';
import { buildDeck, INFO_CARDS, infoLabel, cardOrder } from '../public/tv-deck.js';
import * as sandbox from './tv-sandbox.js';
import { studioSay, studioMusic } from './tv-studio.js';
import { createLab } from './tv-lab.js';
import { readSelf, undoChange, SELF_FILE } from './merovingian-self.js';
import { satiQueue } from './tv-sati.js';
import { getCrewDir } from './crew.js';

const strip = (html) => String(html || '').replace(/<h2>[\s\S]*?<\/h2>/, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&rsquo;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
const human = (n) => String(n).replace(/^ad-/, '').replace(/-/g, ' ');

/** A commercial's title from its spec (data/commercials/specs/<name>.json, or without the "ad-"), else its name. */
export function commercialTitle(name, dir = COMMERCIALS_DIR) {
  for (const f of [`${name}.json`, `${name.replace(/^ad-/, '')}.json`]) {
    try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'specs', f), 'utf8')); if (s?.title) return { title: String(s.title), format: s.format === 'skit' || s.group ? 'skit' : 'commercial' }; } catch { /* no spec */ }
  }
  return { title: human(name), format: 'commercial' };
}

/** Where the TV said it was (GET /tv/state?pos=&pass=), trusted for a few minutes. */
export function parsePosition(url, now = Date.now()) {
  if (!url.searchParams.has('pos') || !url.searchParams.has('pass')) return null;
  const idx = Number(url.searchParams.get('pos')), pass = Number(url.searchParams.get('pass'));
  if (!Number.isInteger(idx) || !Number.isInteger(pass) || idx < 0 || pass < 0 || idx > 10000 || pass > 1e6) return null;
  return { idx, pass, at: now };
}

/** The next n things the TV will play, from where it is (or the top of the deck), using the TV's own deck builder. */
export function upNext(s, { position = null, n = 20, now = new Date(), labelOf = (it) => it.key } = {}) {
  let pass = position ? position.pass : 0, start = position ? position.idx + 1 : 0, state = s;
  const out = [];
  for (let guard = 0; out.length < n && guard < 6; guard++) {
    const deck = buildDeck(state, { token: '', pass, now });
    if (!deck.length) break;
    for (let i = start; i < deck.length && out.length < n; i++) {
      const it = deck[i];
      out.push({ kind: it.kind, key: it.key, name: it.name || null, label: labelOf(it), pass, at: i });
    }
    pass++; start = 0;
    state = { ...state, live: null }; // the live camera plays once, then a later pass never repeats it
  }
  return out;
}

export function createTvRoom({ file = CONTROL_FILE, dirs = {}, draftsDir = sandbox.DRAFTS_DIR, live = () => null, tvStateImpl = tvState,
  handoff, now = () => new Date(), photos, say = studioSay, labDir, selfFile = SELF_FILE } = {}) {
  let position = null;
  const inv = () => inventory(dirs);
  const photoList = () => (photos ? photos() : inv().photo);
  const lab = createLab({ ...(labDir ? { dir: labDir } : {}), commercialsDir: dirs.commercialsDir || COMMERCIALS_DIR, list: () => inv().commercial,
    titleOf: (n) => commercialTitle(n, dirs.commercialsDir || COMMERCIALS_DIR), ...(handoff ? { handoff } : {}), draftsDir, photos: photoList, now });

  /** What GET /tv/state answers: today's TV with his switches and order applied (live camera included). */
  async function stateForTv() {
    const i = inv();
    const sync = syncControl({ file, inv: i, now: now() });
    const s = await tvStateImpl({ ...dirs, now: now(), controls: controlsFor(sync, i) });
    return { ...s, live: live() };
  }

  function notePosition(url) { const p = parsePosition(url); if (p) position = p; }
  const freshPosition = () => (position && Date.now() - position.at < 6 * 60000 ? position : null);

  async function roomState() {
    const i = inv();
    const sync = syncControl({ file, inv: i, now: now() });
    const d = sync.data;
    const s = await tvStateImpl({ ...dirs, now: now(), controls: controlsFor(sync, i) });
    const full = { ...s, live: live() };
    // The info cards' samples come from today's state with nothing switched off, so an off card still shows what it holds.
    const sample = {};
    const everything = await tvStateImpl({ ...dirs, now: now(), controls: { cardsOff: [], cardOrder: d.cardOrder } });
    for (const it of buildDeck({ ...everything, slides: [], photos: [], commercials: [], live: null }, { now: now() })) {
      if (!sample[it.key]) sample[it.key] = strip(it.html).slice(0, 160);
    }
    const titles = Object.fromEntries(i.commercial.map((n) => [n, commercialTitle(n, dirs.commercialsDir)]));
    const media = (kind) => i[kind].map((name) => {
      const key = `${kind}:${name}`;
      return { key, name, on: sync.mode === 'fallback' ? true : isOn(d, key), pending: sync.mode === 'fallback' ? false : isPending(d, key), seenAt: d.seenAt[key] || null,
        ...(kind === 'commercial' ? { ...titles[name], ...(mature(key) ? { mature: true, on: false, pending: false } : {}) } : { title: human(name) }) };
    });
    const library = {
      info: cardOrder(d.cardOrder).map((k) => ({ key: `info:${k}`, id: k, label: infoLabel(k), on: !d.off[`info:${k}`], sample: sample[k] || '', showing: !!sample[k] })),
      slide: media('slide'), photo: media('photo'), commercial: media('commercial'),
    };
    const labelOf = (it) => (it.kind === 'info' ? infoLabel(it.key) : it.kind === 'commercial' ? titles[it.name]?.title || human(it.name) : it.kind === 'live' ? `Live camera · ${it.name}` : human(it.name));
    const pos = freshPosition();
    return {
      ok: true, at: now().toISOString(), mode: sync.mode, grandfatheredAt: d.grandfatheredAt || null,
      library, pending: MEDIA_KINDS.flatMap((k) => library[k].filter((x) => x.pending).map((x) => x.key)),
      upNext: upNext(full, { position: pos, now: now(), labelOf }), position: pos,
    };
  }

  /** May the TV be sent /tv/<kind>/<name>? */
  const mature = (key) => String(key).startsWith('commercial:') && isMatureCommercial(String(key).slice(11), dirs.commercialsDir || COMMERCIALS_DIR);
  const airable = (key) => !mature(key) && airableNow(key, file); // R-rated cuts never reach the TV

  function serveFile(req, res, f, type, headers) {
    const size = fs.statSync(f).size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    const base = { ...headers, 'Content-Type': type, 'Cache-Control': 'private, max-age=600', 'Accept-Ranges': 'bytes' };
    if (range && type === 'video/mp4') {
      const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end || start >= size) { res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end(); return; }
      res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(f, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...base, 'Content-Length': size });
      fs.createReadStream(f).pipe(res);
    }
  }

  /**
   * ctx: { whoIs(token) -> 'horace'|'tv'|null (null also when locked out), refuse(reason), json, readJson, headers }.
   */
  async function handle(req, res, url, ctx) {
    const { whoIs, refuse, json, readJson, headers = {} } = ctx;
    const p = url.pathname;
    const header = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const fm = p.match(/^\/tvroom\/file\/(slide|photo|commercial)\/([a-z0-9-]+)\.(png|jpg|mp4)$/);
    if (fm) {
      const who = whoIs(url.searchParams.get('t') || header);
      if (who !== 'horace') { if (!who) refuse('tv room picture with a bad token'); res.writeHead(who ? 403 : 401, headers).end(who ? 'not for this token' : 'bad token'); return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers).end(); return; }
      const [, kind, name, ext] = fm, i = inv();
      const want = { slide: 'png', photo: 'jpg', commercial: 'mp4' }[kind];
      if (ext !== want || !i[kind].includes(name)) { res.writeHead(404, headers).end('Not found'); return; }
      const dir = { slide: dirs.slidesDir || SLIDES_DIR, photo: dirs.photosDir || PHOTOS_DIR, commercial: path.join(dirs.commercialsDir || COMMERCIALS_DIR, name) }[kind];
      serveFile(req, res, path.join(dir, `${name}.${ext}`), { png: 'image/png', jpg: 'image/jpeg', mp4: 'video/mp4' }[ext], headers);
      return;
    }
    const lm = p.match(/^\/tvroom\/lab\/cut\/([a-z0-9-]+)\/(c\d{13}-\d{1,10})\.mp4$/);
    if (lm) { // a kept cut, for the Lab's side by side (his token only, like the library's files)
      const who = whoIs(url.searchParams.get('t') || header);
      if (who !== 'horace') { if (!who) refuse('tv lab cut with a bad token'); res.writeHead(who ? 403 : 401, headers).end(who ? 'not for this token' : 'bad token'); return; }
      const f = lab.cutFile(lm[1], lm[2]);
      if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(f ? 405 : 404, headers).end(); return; }
      serveFile(req, res, f, 'video/mp4', headers);
      return;
    }
    const who = whoIs(header);
    if (!who) { refuse('tv room request with a bad token'); json(res, 401, { error: 'bad token' }); return; }
    if (who !== 'horace') { json(res, 403, { error: 'the TV’s token can’t change the TV; open this on the Oracle with your own token' }); return; }
    if (req.method === 'GET' && p === '/tvroom/state') { json(res, 200, await roomState()); return; }
    if (req.method === 'GET' && p === '/tvroom/sandbox') {
      json(res, 200, { drafts: sandbox.listDrafts({ dir: draftsDir }), templates: sandbox.SLIDE_TEMPLATES, voices: sandbox.voices(), moods: sandbox.MOODS.map(({ id, name }) => ({ id, name })), photos: photoList() });
      return;
    }
    if (req.method === 'GET' && p === '/tvroom/lab') { json(res, 200, lab.state()); return; }
    if (req.method === 'GET' && p === '/tvroom/sati') {
      const s = await roomState();
      json(res, 200, { ok: true, ...satiQueue({ crewDir: getCrewDir(), workDir: path.join(dirs.commercialsDir || COMMERCIALS_DIR, 'work'), draftsDir, library: s.library.commercial, now: now() }) });
      return;
    }
    if (req.method === 'GET' && p === '/tvroom/director/self') { json(res, 200, readSelf(selfFile)); return; }
    if (req.method !== 'POST') { json(res, 404, { error: 'not found' }); return; }
    const b = await readJson(req, 100000);
    if (p === '/tvroom/switch') {
      // R-rated cuts play on his PC only: never switched on for the kitchen TV ("OK all" just skips them).
      let keys = b.keys ?? b.key;
      if (b.on) { const all = (Array.isArray(keys) ? keys : [keys]).map(String); keys = all.filter((k) => !mature(k)); if (!keys.length && all.length) { json(res, 400, { error: 'R-rated cuts play on your PC only, never on the kitchen TV' }); return; } }
      setSwitch({ file, keys, on: !!b.on, inv: inv(), now: now() }); json(res, 200, await roomState()); return;
    }
    if (p === '/tvroom/order') { setOrder({ file, order: b.order, inv: inv(), now: now() }); json(res, 200, await roomState()); return; }
    if (p === '/tvroom/sandbox/save') { json(res, 200, { ok: true, ...sandbox.saveDraft(b, { dir: draftsDir, now: now(), photos: photoList() }) }); return; }
    if (p === '/tvroom/sandbox/delete') { json(res, 200, sandbox.deleteDraft(b.id, { dir: draftsDir })); return; }
    // The Studio's rough cut: a line in its real voice with his direction, and a stand-in music bed (audio, not JSON).
    if (p === '/tvroom/studio/say') {
      const r = await say(b);
      if (!r.ok) { json(res, r.status, { error: r.error }); return; }
      res.writeHead(200, { ...headers, 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store', 'X-Cached': r.cached ? '1' : '0' }).end(r.audio);
      return;
    }
    if (p === '/tvroom/studio/music') { res.writeHead(200, { ...headers, 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }).end(studioMusic(b.seconds)); return; }
    if (p === '/tvroom/director/undo') { json(res, 200, undoChange(b.i, { file: selfFile, now: now() })); return; }
    if (p === '/tvroom/lab/score') { json(res, 200, { ok: true, card: lab.score(b), ...lab.state() }); return; }
    if (p === '/tvroom/lab/remake') { json(res, 200, { ok: true, ...(await lab.remake(b)) }); return; }
    if (p === '/tvroom/lab/studio') { json(res, 200, { ok: true, ...lab.toStudio(b) }); return; }
    if (p === '/tvroom/sandbox/send') { json(res, 200, { ok: true, ...(await sandbox.sendToSati(b.id, { dir: draftsDir, now: now(), ...(handoff ? { handoff } : {}) })) }); return; }
    json(res, 404, { error: 'not found' });
  }

  return { stateForTv, roomState, notePosition, airable, handle, get position() { return freshPosition(); } };
}

export { INFO_CARDS };
