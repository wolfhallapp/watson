// The live notepad (12/12, Horace: "yeah I like that a lot"). While they talk, the Oracle jots what they decide on a
// panel on her page, and he changes it by voice ("scratch that", "move that up"). It's kept in data/notepad.json, so it
// survives restarts and new conversations, until he says to clear it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';

export const NOTEPAD_MAX = 40;
const ITEM_CHARS = 300;

/**
 * One change to the list. Items are { id, text, done, at }. n is 1-based, as she'd say it ("number 2"); n omitted on
 * remove/done means the newest item ("scratch that"). Returns { items, said } or throws with a plain message.
 */
export function applyNote(items, { action, text = '', n, to } = {}, now = () => new Date().toISOString()) {
  const list = items.map((i) => ({ ...i }));
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, ITEM_CHARS);
  const pick = (k) => {
    const i = k == null ? list.length - 1 : Number(k) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= list.length) throw new Error(list.length ? `There is no number ${k}; the notepad has ${list.length}.` : 'The notepad is empty.');
    return i;
  };
  switch (action) {
    case 'add': {
      if (!clean) throw new Error('Say what to write.');
      if (list.length >= NOTEPAD_MAX) throw new Error(`The notepad is full (${NOTEPAD_MAX}). Clear done items first.`);
      const item = { id: crypto.randomBytes(4).toString('hex'), text: clean, done: false, at: now() };
      if (n != null) list.splice(Math.max(0, Math.min(list.length, Number(n) - 1)), 0, item); else list.push(item);
      return { items: list, said: `Wrote: ${clean}` };
    }
    case 'edit': { if (!clean) throw new Error('Say the new words.'); const i = pick(n); list[i].text = clean; return { items: list, said: `Changed number ${i + 1}.` }; }
    case 'remove': { const i = pick(n); const [gone] = list.splice(i, 1); return { items: list, said: `Scratched: ${gone.text}` }; }
    case 'done': case 'undone': { const i = pick(n); list[i].done = action === 'done'; return { items: list, said: `Number ${i + 1} ${action === 'done' ? 'checked off' : 'open again'}.` }; }
    case 'move': {
      const i = pick(n);
      const j = Math.max(0, Math.min(list.length - 1, (to === 'top' ? 1 : to === 'bottom' ? list.length : to === 'up' ? i : to === 'down' ? i + 2 : Number(to)) - 1));
      if (!Number.isInteger(j)) throw new Error('Say where to move it: up, down, top, bottom or a number.');
      const [it] = list.splice(i, 1); list.splice(j, 0, it);
      return { items: list, said: `Moved it to number ${j + 1}.` };
    }
    case 'clear_done': return { items: list.filter((i) => !i.done), said: 'Cleared the checked-off items.' };
    case 'clear': return { items: [], said: 'The notepad is clear.' };
    case 'view': return { items: list, said: list.length ? list.map((i, k) => `${k + 1}. ${i.done ? '[done] ' : ''}${i.text}`).join('\n') : 'The notepad is empty.' };
    default: throw new Error('Unknown notepad action.');
  }
}

export function createNotepad(file = path.join(DATA_DIR, 'notepad.json')) {
  let items = [];
  try { items = JSON.parse(fs.readFileSync(file, 'utf8')).items || []; } catch { /* first run */ }
  return {
    items: () => items.map((i) => ({ ...i })),
    apply(change) {
      const r = applyNote(items, change);
      if (change.action !== 'view') {
        items = r.items;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ items }, null, 1));
      }
      return r;
    },
  };
}

export const notepad = createNotepad();
