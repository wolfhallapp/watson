// Small JSON/text persistence under data/: conversation history, session id,
// The Oracle's long-term memory notes and reminders.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const file = (name) => path.join(DATA_DIR, name);

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, value) {
  const tmp = file(name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file(name));
}

// ── Session state (lets the Oracle resume the same conversation after a restart) ──
export const state = {
  get() { return readJson('state.json', {}); },
  set(patch) { writeJson('state.json', { ...this.get(), ...patch }); },
};

// ── Conversation history shown in the UI (one file per agent: the Oracle, the Architect) ──
// Log rotation (12/12: night-history.jsonl had reached 6.5 MB): over maxBytes, <file> becomes <file>.1, replacing the
// old .1, so one old copy is kept, the same way data/voice-log.jsonl rotates. Returns true when it rotated.
export const HISTORY_MAX = 5_000_000;
export function rotateIfBig(f, maxBytes = HISTORY_MAX) {
  try { if (fs.statSync(f).size > maxBytes) { fs.renameSync(f, f + '.1'); return true; } } catch { /* missing file: nothing to do */ }
  return false;
}
const readLines = (f) => { try { return fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean); } catch { return []; } };
/** maxBytes (optional): rotate the file to .1 before an append would grow it past that; recent() then reads into .1. */
export function makeHistory(name, { maxBytes = 0 } = {}) {
  return {
    append(entry) {
      if (maxBytes) rotateIfBig(file(name), maxBytes);
      fs.appendFileSync(file(name), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
    },
    recent(n = 150) {
      let lines = readLines(file(name));
      if (maxBytes && lines.length < n) lines = [...readLines(file(name) + '.1'), ...lines]; // just rotated: the rest is in .1
      return lines.slice(-n).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    },
  };
}
export const history = makeHistory('history.jsonl');

// ── Long-term memory: one fact per line in data/memory.md ──
const MEMORY = 'memory.md';
export const memory = {
  all() {
    try { return fs.readFileSync(file(MEMORY), 'utf8').split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2)); } catch { return []; }
  },
  add(fact) {
    const clean = fact.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const facts = this.all();
    if (!facts.includes(clean)) facts.push(clean);
    this.save(facts);
  },
  remove(match) {
    const needle = match.toLowerCase();
    const facts = this.all();
    const kept = facts.filter((f) => !f.toLowerCase().includes(needle));
    this.save(kept);
    return facts.length - kept.length;
  },
  save(facts) {
    fs.writeFileSync(file(MEMORY), '# Things the Oracle remembers\n\n' + facts.map((f) => `- ${f}`).join('\n') + '\n');
  },
};

// ── Reminders ──
export const reminders = {
  all() { return readJson('reminders.json', []); },
  save(list) { writeJson('reminders.json', list); },
  add(r) { const list = this.all(); list.push(r); this.save(list); return r; },
  remove(id) { const list = this.all(); const kept = list.filter((r) => r.id !== id); this.save(kept); return list.length !== kept.length; },
};

// ── Screens: the last few show_on_screen items per agent, kept in data/screens.json so a
// restart doesn't blank the Screen tab. The Oracle, the Architect and Persephone are saved; Trinity's
// and Morpheus's screens stay in memory (Morpheus's private material lives in ~/.oracle-private).
export const SCREEN_LIMIT = 20; // her desk (12/3): handled items leave, so it can hold more
export const SAVED_SCREENS = ['oracle', 'architect', 'persephone'];
export function makeScreenStore(filePath = file('screens.json'), keys = SAVED_SCREENS) {
  const read = () => {
    try { const v = JSON.parse(fs.readFileSync(filePath, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
  };
  return {
    load(key) {
      if (!keys.includes(key)) return [];
      const list = read()[key];
      return Array.isArray(list) ? list.filter((s) => s && s.type === 'screen').slice(-SCREEN_LIMIT) : [];
    },
    save(key, list) {
      if (!keys.includes(key)) return false;
      try {
        const all = read();
        all[key] = list.slice(-SCREEN_LIMIT);
        const tmp = filePath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(all, null, 2));
        fs.renameSync(tmp, filePath);
        return true;
      } catch (err) { console.warn(`  Couldn't save screens: ${err.message}`); return false; }
    },
  };
}
export const screens = makeScreenStore();
