// The TV sandbox (12/4/2026, Horace's 5A): a slide maker and a script maker for commercials and skits. A save makes a
// draft in data/tv-sandbox/drafts/<id>.json; "Send to Sati" marks it requested and hands Sati a card through the
// crew bridge (server/crew.js, card only: Sati's renders stay in her own desktop session, never run from here).
// Nothing here ever airs: a finished commercial or slide lands in the control room's "Needs your OK" like anything new.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';
import { DESIGNED_VOICES } from './tts.js';
import { crewHandoff } from './crew.js';
import { SATI_STATUS_ASK } from './tv-sati.js';
import { PRIVATE_LINE, PHOTOS_DIR, tvPhotos } from './tv.js';
import { CAMERAS, STYLES, LIMITS, timeline, holdOf, pauseOf, speedOf } from '../public/studio-timing.js';

export const DRAFTS_DIR = path.join(DATA_DIR, 'tv-sandbox', 'drafts');

// Slide looks; the control room's preview draws each one the way the TV's own cards look.
export const SLIDE_TEMPLATES = [
  { id: 'matrix', name: 'Matrix card (green on black, like the TV’s info cards)' },
  { id: 'verse', name: 'Gold verse (big italic words, gold line)' },
  { id: 'photo', name: 'Photo and words (picture left, words right)' },
  { id: 'banner', name: 'Full photo with a banner' },
];
// Music moods, in the words the commercial maker's music model reads (data/commercials/specs/*.json "music.tags").
export const MOODS = [
  { id: 'jingle', name: 'Cheesy 80s jingle', tags: 'upbeat cheesy 1980s TV infomercial jingle, bright synth, claps, cheerful, retro, instrumental' },
  { id: 'trailer', name: 'Movie trailer', tags: 'epic cinematic movie trailer, booming drums, rising strings, dramatic, then a goofy comedic sting, instrumental' },
  { id: 'sitcom', name: 'Sitcom', tags: 'bouncy 1990s TV sitcom theme, slap bass, bright horns, playful, instrumental' },
  { id: 'country', name: 'Texas country', tags: 'upbeat Texas country, twangy guitar, fiddle, boot-stomping, cheerful, instrumental' },
  { id: 'cozy', name: 'Cozy and warm', tags: 'warm cozy acoustic guitar and soft piano, gentle, homey, heartfelt, instrumental' },
  { id: 'cartoon', name: 'Silly cartoon', tags: 'silly cartoon music, bouncy tuba, xylophone and slide whistle, playful, instrumental' },
  { id: 'none', name: 'No music', tags: '' },
];
export const voices = () => DESIGNED_VOICES.map((v) => ({ id: v.id, name: v.name }));

const one = (s, n) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const slug = (s) => one(s, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'untitled';
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const ID = /^tvd-\d{8}-[a-f0-9]{6}$/;
const fileOf = (dir, id) => { if (!ID.test(String(id || ''))) throw bad('bad draft id'); return path.join(dir, `${id}.json`); };
function writeAtomic(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = `${f}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(v, null, 1) + '\n'); fs.renameSync(tmp, f); }

/** Words that never go on the TV (money, bills, health, gifts: the TV's own privacy filter). */
export function privateWords(draft) {
  const texts = [draft.title, draft.line, draft.punch, ...(draft.scenes || []).flatMap((s) => [s.prompt, s.motion]), ...(draft.lines || []).map((l) => l.text)];
  return [...new Set(texts.filter(Boolean).map((t) => String(t).match(PRIVATE_LINE)?.[0]).filter(Boolean))];
}

/** A slide draft from the form: { template, title, line, photo }. */
function slideDraft(b, photos) {
  const template = SLIDE_TEMPLATES.some((t) => t.id === b.template) ? b.template : 'matrix';
  const title = one(b.title, 60), line = one(b.line, 160);
  if (!title) throw bad('a slide needs a title');
  const photo = b.photo ? String(b.photo) : null;
  if (photo && !photos.includes(photo)) throw bad('that photo isn’t one of the TV photos');
  if ((template === 'photo' || template === 'banner') && !photo) throw bad('this look needs a photo');
  return {
    name: `sandbox-${slug(title)}`, template, title, line, photo,
    photos: photo ? [path.relative(path.dirname(DATA_DIR), path.join(PHOTOS_DIR, `${photo}.jpg`)).split(path.sep).join('/')] : [],
  };
}

// R-rated drafts (the Merovingian, 12/4, Horace's picks): the kids never appear in them, by name, nickname or photo.
// Tatiyana (13), Katana (12) and Kai (5); a TV photo is theirs when its name starts with theirs (tati-..., kai-...).
export const KIDS = /\b(tatiyana|tati|tatty|katana|kat|kai)\b/i;
const kidPhoto = (p) => /^(tatiyana|tati|katana|kai|girls|hall-sisters)(-|$)/i.test(String(p));
export function kidsIn(spec, scenePhotos = []) {
  const texts = [spec.title, spec.punch, ...(spec.scenes || []).flatMap((x) => [x.prompt, x.motion]), ...(spec.lines || []).flatMap((l) => [l.text, l.speaker, l.delivery])];
  const words = [...new Set(texts.filter(Boolean).map((t) => String(t).match(KIDS)?.[0]).filter(Boolean))];
  const pics = [...(spec.photos || []).map((p) => String(p).split('/').pop().replace(/\.jpg$/, '')), ...scenePhotos].filter(kidPhoto);
  return [...words, ...pics];
}

/** A commercial or skit draft, in the shape of data/commercials/specs/*.json (name, voice, photos, scenes, lines, title, punch, music). */
function scriptDraft(b, photos) {
  const title = one(b.title, 60);
  if (!title) throw bad('a script needs a title');
  const format = b.format === 'skit' ? 'skit' : 'commercial';
  const voice = voices().some((v) => v.id === b.voice) ? b.voice : 'oracle';
  const mood = MOODS.find((m) => m.id === b.mood) || MOODS[0];
  const picked = (Array.isArray(b.photos) ? b.photos : []).map(String).filter((p) => photos.includes(p)).slice(0, 3);
  const scenesIn = Array.isArray(b.scenes) ? b.scenes.slice(0, LIMITS.scenes) : [];
  if (!scenesIn.length) throw bad('add at least one scene');
  const scenes = [], lines = [];
  // The Studio (12/4, his 2C 3A): each shot has a camera move, a key-shot flag (real video; the rest are stills
  // with the move), a hold after its last line and an optional rough picture; each line its own direction. The
  // timing comes from public/studio-timing.js, the same rules as the Control Room's rough cut.
  scenesIn.forEach((sc, i) => {
    const prompt = one(sc?.prompt, 400);
    if (!prompt) throw bad(`scene ${i + 1} needs a picture description`);
    const camera = CAMERAS.some((c) => c.id === sc?.camera) ? sc.camera : 'in';
    const photo = sc?.photo && photos.includes(String(sc.photo)) ? String(sc.photo) : null;
    scenes.push({ prompt, motion: one(sc?.motion, 200), camera, video: !!sc?.video, hold: holdOf(sc), ...(photo ? { photo } : {}) });
    const ls = (Array.isArray(sc?.lines) ? sc.lines : []).slice(0, LIMITS.lines).map((l) => {
      const text = one(l?.text, 300), stress = one(l?.stress, 40);
      const dur = Number(l?.dur), lineVoice = voices().some((v) => v.id === l?.voice) ? l.voice : '';
      return { speaker: one(l?.speaker, 40) || 'Narrator', text, delivery: one(l?.delivery, 120),
        style: STYLES.some((x) => x.id === l?.style) ? l.style : 'natural', pause: pauseOf(l), speed: speedOf(l),
        ...(stress && new RegExp(`\\b${stress.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text) ? { stress } : {}),
        ...(lineVoice ? { voice: lineVoice } : {}), ...(dur > 0 && dur < 30 ? { dur: Math.round(dur * 100) / 100 } : {}) };
    }).filter((l) => l.text);
    ls.forEach((l) => lines.push({ scene: i + 1, ...l }));
  });
  const tl = timeline(scenes.map((sc, i) => ({ ...sc, lines: lines.filter((l) => l.scene === i + 1) })));
  if (tl.total > LIMITS.total) throw bad(`that runs ${tl.total} seconds; keep it under ${LIMITS.total}`);
  const rating = b.rating === 'mature' ? 'mature' : 'family';
  if (rating === 'mature') {
    const kids = kidsIn({ title, punch: b.punch, scenes, lines, photos: picked }, scenes.map((x) => x.photo).filter(Boolean));
    if (kids.length) throw bad(`An R-rated draft never has the kids in it (${kids.join(', ')}). Take them out, or make it family-rated.`);
  }
  tl.scenes.forEach((t, i) => { scenes[i].seconds = t.seconds; });
  let k = 0;
  tl.scenes.forEach((t) => t.lines.forEach((x) => { lines[k] = { at: x.at, ...lines[k] }; k++; }));
  if (!lines.length) throw bad('add at least one spoken line');
  return {
    name: `ad-sandbox-${slug(title)}`, format, voice,
    photos: picked.map((p) => path.relative(path.dirname(DATA_DIR), path.join(PHOTOS_DIR, `${p}.jpg`)).split(path.sep).join('/')),
    scenes, lines, seconds: tl.total, rating, title: title.toUpperCase(), punch: one(b.punch, 60).toUpperCase(),
    ...(mood.tags ? { music: { tags: mood.tags, lyrics: '[instrumental]' } } : {}),
    mood: mood.id,
  };
}

/** Save a new draft or change one. body: { id?, type: 'slide'|'script', ...fields }. Returns { draft, warnings }. */
export function saveDraft(body, { dir = DRAFTS_DIR, now = new Date(), photos = tvPhotos() } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const type = b.type === 'script' ? 'script' : b.type === 'slide' ? 'slide' : null;
  if (!type) throw bad('type: slide or script');
  const spec = type === 'slide' ? slideDraft(b, photos) : scriptDraft(b, photos);
  const at = now.toISOString();
  let meta = { id: 'tvd-' + at.slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex'), type, status: 'draft', created: at };
  if (b.id) {
    const old = readDraft(b.id, { dir });
    if (!old) throw Object.assign(new Error('no such draft'), { status: 404 });
    if (old.draft.type !== type) throw bad('a draft keeps its type');
    meta = { ...old.draft, status: 'draft', ...(old.draft.status === 'requested' ? { editedAfterSend: at } : {}) };
  }
  const by = b.by === 'merovingian' ? 'merovingian' : 'horace';
  const draft = { ...spec, draft: { ...meta, updated: at, by } };
  writeAtomic(fileOf(dir, meta.id), draft);
  const words = draft.rating === 'mature' ? [] : privateWords(draft);
  return { draft, warnings: words.length ? [`These words never go on the TV: ${words.join(', ')}. Change them before sending it to Sati.`] : [] };
}

export function readDraft(id, { dir = DRAFTS_DIR } = {}) {
  try { const d = JSON.parse(fs.readFileSync(fileOf(dir, id), 'utf8')); return d?.draft?.id === id ? d : null; } catch (e) { if (e.status) throw e; return null; }
}

export function listDrafts({ dir = DRAFTS_DIR } = {}) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => /^tvd-\d{8}-[a-f0-9]{6}\.json$/.test(f)); } catch { return []; }
  return names.map((f) => readDraft(f.slice(0, -5), { dir })).filter(Boolean)
    .sort((a, b) => String(b.draft.updated).localeCompare(String(a.draft.updated)));
}

export function deleteDraft(id, { dir = DRAFTS_DIR } = {}) {
  const f = fileOf(dir, id);
  if (!fs.existsSync(f)) throw Object.assign(new Error('no such draft'), { status: 404 });
  fs.unlinkSync(f);
  return { ok: true };
}

/** "Send to Sati to make": a crew card for Sati (never a sub-run, never a render) and the draft marked requested. */
export async function sendToSati(id, { dir = DRAFTS_DIR, now = new Date(), handoff = crewHandoff } = {}) {
  const d = readDraft(id, { dir });
  if (!d) throw Object.assign(new Error('no such draft'), { status: 404 });
  if (d.draft.status === 'requested') throw Object.assign(new Error('already sent to Sati'), { status: 409 });
  const words = d.rating === 'mature' ? [] : privateWords(d); // an R cut never airs, so only family cuts are held to the TV's privacy words
  if (words.length) throw bad(`Not sent: these words never go on the TV (${words.join(', ')}).`);
  const file = fileOf(dir, id);
  const what = d.draft.type === 'slide' ? 'TV slide' : `TV ${d.format || 'commercial'}`;
  const r = await handoff({
    to: 'sati', title: `${what}: ${one(d.title, 60)}`, needsHorace: false,
    ask: `${d.rating === 'mature' ? 'R-RATED (plays on Horace\'s PC only, never the kitchen TV; keep "rating": "mature" in the spec). ' : ''}Make this ${what} for ${d.rating === 'mature' ? 'Horace\'s Control Room' : 'the kitchen TV'} from Horace's sandbox draft "${one(d.title, 60)}" (${d.draft.type === 'slide' ? `look: ${d.template}` : `voice: ${d.voice}, ${d.scenes.length} scene${d.scenes.length === 1 ? '' : 's'}`}). The draft spec is at ${file}.${d.draft.type === 'slide' ? '' : ` He timed it in the Studio (${d.seconds || '?'} s): make it with scripts/commercials/commercial.py, which keeps his timing, reads each line with his direction (the takes he heard come from the Studio's cache), animates only the "video": true key shots and gives the rest their camera move.`} When it's made it lands in the TV control room's "Needs your OK" and airs only after he switches it on. Keep "draft": "${id}" in the spec. ${SATI_STATUS_ASK}`,
    builtOn: 'nothing live: a TV sandbox draft from the control room',
    sources: [{ label: 'Sandbox draft', url: file }],
  });
  if (!r?.ok) throw Object.assign(new Error(r?.message || 'the crew card was not written'), { status: 400 });
  const at = now.toISOString();
  d.draft = { ...d.draft, status: 'requested', requestedAt: at, card: r.id || null, updated: at };
  delete d.draft.editedAfterSend;
  writeAtomic(file, d);
  return { draft: d, card: r.id || null, message: r.message };
}
