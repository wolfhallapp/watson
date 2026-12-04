// The TV control room's one control file (12/4/2026, Horace's picks 2C, 3A, 4B, 6A, 7A): data/tv-control.json,
// git-ignored like the rest of data/, written atomically.
//   { version: 1, off: { "slide:<name>": true, "info:sports": true, ... },   3A: off stays off until he turns it on
//     approved: { "commercial:<name>": "<ISO>", ... },                       6A: nothing new airs without his OK
//     cardOrder: ["house", "verse1", ...],                                   4B: the info cards' order
//     seenAt: { "slide:<name>": "<ISO>" }, grandfatheredAt: "<ISO>" }        7A: what aired on the first run stays on
// A missing file is the first run: everything airing today is approved and the file is written. A corrupt or
// unreadable file is never trusted and never overwritten on its own: the TV falls back to today's behavior
// (everything airs, the usual order), never a blank TV, until his next change writes a fresh file.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { commercials, approvedSlides, tvPhotos } from './tv.js';
import { DEFAULT_ORDER, cardOrder } from '../public/tv-deck.js';

export const CONTROL_FILE = path.join(DATA_DIR, 'tv-control.json');
export const MEDIA_KINDS = ['slide', 'photo', 'commercial'];

/** "kind:name" -> { kind, name }, or null. Info keys must be one of the TV's cards. */
export function parseKey(key) {
  const m = /^(info|slide|photo|commercial):([a-z0-9-]{1,80})$/.exec(String(key || ''));
  if (!m || (m[1] === 'info' && !DEFAULT_ORDER.includes(m[2]))) return null;
  return { kind: m[1], name: m[2] };
}

export function blank() { return { version: 1, off: {}, approved: {}, cardOrder: [...DEFAULT_ORDER], seenAt: {} }; }

const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const keep = (o) => Object.fromEntries(Object.entries(obj(o)).filter(([k, v]) => parseKey(k) && v));

/** { state: 'ok'|'missing'|'corrupt', data } (data is null unless ok). */
export function readControl(file = CONTROL_FILE) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { state: e.code === 'ENOENT' ? 'missing' : 'corrupt', data: null }; }
  try {
    const d = JSON.parse(text);
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('not an object');
    return { state: 'ok', data: { version: 1, off: keep(d.off), approved: keep(d.approved), cardOrder: cardOrder(d.cardOrder), seenAt: keep(d.seenAt), ...(d.grandfatheredAt ? { grandfatheredAt: String(d.grandfatheredAt) } : {}) } };
  } catch { return { state: 'corrupt', data: null }; }
}

export function writeControl(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + '\n');
  fs.renameSync(tmp, file);
}

/** Everything that could air now: { slide: [...], photo: [...], commercial: [...] } (slides: Sati's reviewed list). */
export function inventory({ commercialsDir, slidesDir, slidesList, photosDir } = {}) {
  return { slide: approvedSlides(slidesDir, slidesList), photo: tvPhotos(photosDir), commercial: commercials(commercialsDir) };
}
const invKeys = (inv) => MEDIA_KINDS.flatMap((k) => (inv[k] || []).map((n) => `${k}:${n}`));

function grandfather(inv, at) {
  const d = blank();
  for (const k of invKeys(inv)) { d.approved[k] = at; d.seenAt[k] = at; }
  d.grandfatheredAt = at;
  return d;
}

/**
 * Reads the file and notes anything new. Returns { mode: 'controlled'|'fallback', data, first }.
 * fallback (corrupt file): data says everything in the inventory is approved, in memory only.
 */
export function syncControl({ file = CONTROL_FILE, inv, now = new Date() } = {}) {
  const at = now.toISOString();
  const r = readControl(file);
  if (r.state === 'missing') {
    const data = grandfather(inv, at);
    try { writeControl(file, data); } catch (e) { console.warn('  TV control: could not write', file, e.message); }
    return { mode: 'controlled', data, first: true };
  }
  if (r.state !== 'ok') return { mode: 'fallback', data: grandfather(inv, at), first: false };
  const data = r.data;
  let changed = false;
  for (const k of invKeys(inv)) if (!data.seenAt[k]) { data.seenAt[k] = at; changed = true; }
  if (changed) { try { writeControl(file, data); } catch (e) { console.warn('  TV control: could not write', file, e.message); } }
  return { mode: 'controlled', data, first: false };
}

/** Pending = never OK'd and never switched off (6A: "Needs your OK"). Info cards are never pending. */
export const isPending = (data, key) => !key.startsWith('info:') && !data.approved[key] && !data.off[key];
/** May this air? Info cards: unless off. Media: OK'd and not off. */
export const isOn = (data, key) => !data.off[key] && (key.startsWith('info:') || !!data.approved[key]);

/** What tvState() needs: { allow: { slide, photo, commercial: Set }, cardsOff, cardOrder }, or null (fallback: today's TV). */
export function controlsFor(sync, inv) {
  if (!sync || sync.mode !== 'controlled') return null;
  const d = sync.data;
  const allow = Object.fromEntries(MEDIA_KINDS.map((k) => [k, new Set((inv[k] || []).filter((n) => isOn(d, `${k}:${n}`)))]));
  return { allow, cardsOff: DEFAULT_ORDER.filter((k) => d.off[`info:${k}`]), cardOrder: d.cardOrder };
}

/** May /tv/<kind>/<name> be served to the TV right now? Reads the file; a missing or bad file means today's rules. */
export function airableNow(key, file = CONTROL_FILE) {
  const r = readControl(file);
  return r.state !== 'ok' || isOn(r.data, key);
}

// ── His changes (always from the control room, with his own token) ──

/** The file to change: the saved one, or (first run, or a corrupt file, which is kept aside as .bad-<time>) a fresh grandfathered one. */
function loadForWrite(file, inv, now) {
  const r = readControl(file);
  if (r.state === 'ok') return r.data;
  if (r.state === 'corrupt') { try { fs.renameSync(file, `${file}.bad-${now.toISOString().replace(/[:.]/g, '-')}`); } catch { /* unreadable: overwrite */ } }
  return grandfather(inv, now.toISOString());
}

/** Switch things on or off. keys: ["slide:x", ...]. On = OK'd and airing; off = stays off until he turns it on. */
export function setSwitch({ file = CONTROL_FILE, keys, on, inv, now = new Date() }) {
  const list = (Array.isArray(keys) ? keys : [keys]).map(String);
  const bad = list.filter((k) => !parseKey(k));
  if (!list.length || bad.length) throw Object.assign(new Error(`unknown item${bad.length ? ': ' + bad.slice(0, 3).join(', ') : ''}`), { status: 400 });
  if (list.length > 2000) throw Object.assign(new Error('too many at once'), { status: 400 });
  const data = loadForWrite(file, inv, now);
  const at = now.toISOString();
  for (const k of list) {
    if (!data.seenAt[k] && !k.startsWith('info:')) data.seenAt[k] = at;
    if (on) { delete data.off[k]; if (!k.startsWith('info:')) data.approved[k] = at; } else data.off[k] = true;
  }
  writeControl(file, data);
  return data;
}

/** Save the info cards' order (unknown keys dropped; cards he didn't place keep their usual neighbours). */
export function setOrder({ file = CONTROL_FILE, order, inv, now = new Date() }) {
  if (!Array.isArray(order) || order.length > 200) throw Object.assign(new Error('order: a list of card keys'), { status: 400 });
  const data = loadForWrite(file, inv, now);
  data.cardOrder = cardOrder(order.map((k) => String(k).replace(/^info:/, '')));
  writeControl(file, data);
  return data;
}
