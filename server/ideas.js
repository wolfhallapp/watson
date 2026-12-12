// The Ideas board (12/12, Horace): improvement ideas the Oracle has, about herself or anything in his life and apps,
// as small cards under the notepad on her page. She adds them without being asked; he drags them to set priority and
// drags one onto the notepad to adopt it. Kept in data/ideas.json, modeled on notepad.js.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';

export const IDEAS_MAX = 40;
const TITLE_CHARS = 90;
const NOTE_CHARS = 160;
const TAG_CHARS = 20;

// The first six, from the Oracle (12/12). Only used when data/ideas.json does not exist yet.
export const IDEAS_SEED = [
  { title: 'Reach me on your phone from anywhere', note: 'Needs a permanent link', tag: 'Oracle' },
  { title: "Live line: what I'm doing + how long, and a stuck-watchdog", tag: 'Oracle' },
  { title: 'Speak up on my own when something matters', tag: 'Oracle' },
  { title: 'Morning briefing as a picture card', tag: 'Oracle' },
  { title: "Wolf Hall: one-tap 'can we afford it?' on the phone", tag: 'Wolf Hall' },
  { title: 'Yard map from photos with Jake', tag: 'Home' },
];

const squash = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const newId = () => crypto.randomBytes(4).toString('hex');

/**
 * One change to the board. Cards are { id, title, note, tag, at }; the order is the priority (1 = top).
 * A card is picked by id (the page) or n (1-based, as she'd say it). to: up, down, top, bottom or a position number.
 * Returns { items, said, item? } or throws with a plain message.
 */
export function applyIdea(items, { action, title, note, tag, n, id, to } = {}, now = () => new Date().toISOString()) {
  const list = items.map((i) => ({ ...i }));
  const pick = () => {
    if (id != null) {
      const i = list.findIndex((x) => x.id === String(id));
      if (i < 0) throw new Error('That idea is not on the board any more.');
      return i;
    }
    const i = n == null ? list.length - 1 : Number(n) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= list.length) throw new Error(list.length ? `There is no idea number ${n}; the board has ${list.length}.` : 'The ideas board is empty.');
    return i;
  };
  switch (action) {
    case 'add': {
      const t = squash(title, TITLE_CHARS);
      if (!t) throw new Error('Give the idea a short title.');
      if (list.length >= IDEAS_MAX) throw new Error(`The ideas board is full (${IDEAS_MAX}). Remove some first.`);
      const item = { id: newId(), title: t, note: squash(note, NOTE_CHARS), tag: squash(tag, TAG_CHARS) || 'Oracle', at: now() };
      if (n != null) list.splice(Math.max(0, Math.min(list.length, Number(n) - 1)), 0, item); else list.push(item);
      return { items: list, said: `Idea added: ${t}`, item };
    }
    case 'edit': {
      const i = pick();
      if (title != null) { const t = squash(title, TITLE_CHARS); if (!t) throw new Error('The title cannot be empty.'); list[i].title = t; }
      if (note != null) list[i].note = squash(note, NOTE_CHARS);
      if (tag != null) list[i].tag = squash(tag, TAG_CHARS) || list[i].tag;
      return { items: list, said: `Changed idea ${i + 1}.`, item: list[i] };
    }
    case 'remove': { const i = pick(); const [gone] = list.splice(i, 1); return { items: list, said: `Removed idea: ${gone.title}`, item: gone }; }
    case 'move': {
      const i = pick();
      const j = Math.max(0, Math.min(list.length - 1, (to === 'top' ? 1 : to === 'bottom' ? list.length : to === 'up' ? i : to === 'down' ? i + 2 : Number(to)) - 1));
      if (!Number.isInteger(j)) throw new Error('Say where to move it: up, down, top, bottom or a number.');
      const [it] = list.splice(i, 1); list.splice(j, 0, it);
      return { items: list, said: `Moved it to number ${j + 1}.`, item: it };
    }
    case 'view': return { items: list, said: list.length ? list.map((x, k) => `${k + 1}. [${x.tag}] ${x.title}${x.note ? ` (${x.note})` : ''}`).join('\n') : 'The ideas board is empty.' };
    default: throw new Error('Unknown ideas action.');
  }
}

export function createIdeas(file = path.join(DATA_DIR, 'ideas.json'), { seed = IDEAS_SEED } = {}) {
  let items;
  try { items = JSON.parse(fs.readFileSync(file, 'utf8')).items || []; } catch {
    items = null;
  }
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ items }, null, 1)); };
  if (!items) { // first run: seed and save, so the card ids stay the same across restarts
    items = seed.map((s) => ({ id: newId(), title: s.title, note: s.note || '', tag: s.tag || 'Oracle', at: new Date().toISOString() }));
    if (items.length) try { save(); } catch { /* read-only folder: keep them in memory */ }
  }
  return {
    items: () => items.map((i) => ({ ...i })),
    apply(change) {
      const r = applyIdea(items, change);
      if (change.action !== 'view') { items = r.items; save(); }
      return r;
    },
  };
}

// Made on first use, so importing this file (tests, tools) never seeds data/ideas.json by itself.
let board = null;
const get = () => (board ||= createIdeas());
export const ideas = { items: () => get().items(), apply: (change) => get().apply(change) };
