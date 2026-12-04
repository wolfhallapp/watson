// Her desk (Oracle page rework, 12/3): what she puts in front of Horace, the task board they share, and the log.
//  - Desk items are show_on_screen items with an id. When Horace (or she) marks one handled, it leaves the desk and
//    goes into data/desk-log.jsonl, so the desk wipes itself clean and nothing is lost.
//  - Tasks (data/tasks.json): hers and his, dragged between lanes on the page; done ones are cleared into
//    data/tasks-log.jsonl.
//  - The log: the whole conversation (data/history.jsonl) plus handled desk items and cleared tasks, searchable.
//  - Her look (data/oracle-look.json): a few page colours and a font she may change herself, within limits.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';

export const OWNERS = ['oracle', 'horace'];
export const STATUSES = ['todo', 'doing', 'done'];
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const readJsonFile = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJsonFile(f, v) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 2)); fs.renameSync(tmp, f); }
const appendLine = (f, o) => fs.appendFileSync(f, JSON.stringify(o) + '\n');
function readLines(f) {
  try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

/** A desk item's id: new items get one when shown; older saved items fall back to their time and title. */
export function screenId(item) {
  if (item?.id) return String(item.id);
  return 'd' + crypto.createHash('sha1').update(`${item?.at}|${item?.title}`).digest('hex').slice(0, 12);
}

export function makeDesk(dir = DATA_DIR, { now = () => new Date() } = {}) {
  const f = (n) => path.join(dir, n);
  const TASKS = f('tasks.json'), TASKS_LOG = f('tasks-log.jsonl'), DESK_LOG = f('desk-log.jsonl'), HISTORY = f('history.jsonl'), LOOK = f('oracle-look.json');
  const iso = () => now().toISOString();

  const tasks = {
    all() { const v = readJsonFile(TASKS, []); return Array.isArray(v) ? v : []; },
    save(list) { writeJsonFile(TASKS, list); return list; },
    add({ text, owner = 'horace', status = 'todo', note = '', by = 'horace' }) {
      const t = clip(text, 300);
      if (!t) throw new Error('A task needs some words.');
      if (!OWNERS.includes(owner)) throw new Error(`Owner must be ${OWNERS.join(' or ')}.`);
      if (!STATUSES.includes(status)) throw new Error(`Status must be ${STATUSES.join(', ')}.`);
      const task = { id: 't' + crypto.randomBytes(5).toString('hex'), text: t, owner, status, note: clip(note, 600), by, at: iso() };
      if (status === 'done') task.doneAt = task.at;
      const list = this.all();
      list.push(task);
      this.save(list);
      return task;
    },
    /** Move or edit one task. `index` places it among the tasks of its (new) lane: 0 = top. */
    update(id, { owner, status, text, note, index } = {}) {
      const list = this.all();
      const i = list.findIndex((t) => t.id === id);
      if (i < 0) throw new Error('No such task.');
      const t = { ...list[i] };
      if (owner !== undefined) { if (!OWNERS.includes(owner)) throw new Error('Bad owner.'); t.owner = owner; }
      if (status !== undefined) {
        if (!STATUSES.includes(status)) throw new Error('Bad status.');
        if (status === 'done' && t.status !== 'done') t.doneAt = iso();
        if (status !== 'done') delete t.doneAt;
        t.status = status;
      }
      if (text !== undefined) { const v = clip(text, 300); if (v) t.text = v; }
      if (note !== undefined) t.note = clip(note, 600);
      list.splice(i, 1);
      if (Number.isInteger(index)) {
        // Lanes on the page: hers and his hold the open tasks; done is its own lane.
        const lane = (x) => (x.status === 'done' ? 'done' : x.owner);
        const same = list.map((x, k) => (lane(x) === lane(t) ? k : -1)).filter((k) => k >= 0);
        const at = index <= 0 || !same.length ? (same[0] ?? list.length) : index >= same.length ? same[same.length - 1] + 1 : same[index];
        list.splice(at, 0, t);
      } else list.push(t);
      this.save(list);
      return t;
    },
    remove(id) {
      const list = this.all();
      const t = list.find((x) => x.id === id);
      if (!t) return false;
      this.save(list.filter((x) => x.id !== id));
      appendLine(TASKS_LOG, { ...t, removedAt: iso(), kind: 'removed' });
      return true;
    },
    /** Done tasks leave the board and go into the log. */
    clearDone() {
      const list = this.all();
      const done = list.filter((t) => t.status === 'done');
      for (const t of done) appendLine(TASKS_LOG, { ...t, clearedAt: iso(), kind: 'done' });
      this.save(list.filter((t) => t.status !== 'done'));
      return done.length;
    },
  };

  /** Horace (or she) handled a desk item: off the desk, into the log. Returns the new desk list. */
  function handle(list, id, { how = 'handled', by = 'horace' } = {}) {
    const item = list.find((s) => screenId(s) === id);
    if (!item) return null;
    appendLine(DESK_LOG, { at: iso(), kind: 'desk', how: clip(how, 40), by, id, title: item.title, content: String(item.content || '').slice(0, 20000), format: item.format, shownAt: item.at });
    return list.filter((s) => screenId(s) !== id);
  }

  /** The log, newest first: conversation lines, handled desk items and cleared tasks. `before` pages back. */
  function log({ q = '', before = '', limit = 80 } = {}) {
    const needle = clip(q, 120).toLowerCase();
    const lim = Math.max(1, Math.min(300, Number(limit) || 80));
    const rows = [
      ...readLines(HISTORY).map((h) => ({ at: h.at, kind: 'chat', who: h.role, text: String(h.text ?? '') })),
      ...readLines(DESK_LOG).map((d) => ({ at: d.at, kind: 'desk', who: d.by, title: d.title, text: d.content, how: d.how })),
      ...readLines(TASKS_LOG).map((t) => ({ at: t.clearedAt || t.removedAt || t.at, kind: 'task', who: t.owner, text: t.text, how: t.kind })),
    ].filter((r) => r.at && (!before || r.at < before) && (!needle || `${r.title || ''} ${r.text}`.toLowerCase().includes(needle)));
    rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    const page = rows.slice(0, lim);
    return { rows: page, more: rows.length > lim, total: rows.length };
  }

  // Her look: bounded so she can't make the page unreadable.
  const FONTS = ['serif', 'sans', 'mono'];
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : null);
  const look = {
    get() { const v = readJsonFile(LOOK, null); return v && typeof v === 'object' ? v : null; },
    set({ accent, accent2, font, why = '' } = {}, by = 'oracle') {
      const cur = this.get() || {};
      const next = { ...cur, at: iso(), by, why: clip(why, 200) };
      if (accent !== undefined) { const h = hex(accent); if (!h) throw new Error('accent must be a colour like #e7b664'); if (lum(h) < 0.25) throw new Error('That accent is too dark to read on her page.'); next.accent = h; }
      if (accent2 !== undefined) { const h = hex(accent2); if (!h) throw new Error('accent2 must be a colour like #b9a6ff'); if (lum(h) < 0.25) throw new Error('That second colour is too dark to read.'); next.accent2 = h; }
      if (font !== undefined) { if (!FONTS.includes(font)) throw new Error(`font must be ${FONTS.join(', ')}`); next.font = font; }
      writeJsonFile(LOOK, next);
      appendLine(DESK_LOG, { at: next.at, kind: 'desk', how: 'look', by, id: 'look', title: 'Her look changed', content: JSON.stringify({ accent: next.accent, accent2: next.accent2, font: next.font, why: next.why }), format: 'text' });
      return next;
    },
    reset(by = 'horace') { try { fs.unlinkSync(LOOK); } catch { /* none */ } appendLine(DESK_LOG, { at: iso(), kind: 'desk', how: 'look', by, id: 'look', title: 'Her look reset to the default', content: '', format: 'text' }); return null; },
  };

  return { tasks, handle, log, look };
}

/** Relative luminance, 0 to 1. */
function lum(h) {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export const desk = makeDesk();

// Mockups she shows (format "html") are served alone at /desk/mock/<id> inside a sandboxed frame, with a page policy
// that lets their own styles run but no scripts and nothing from outside this PC.
export const MOCK_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data: 'self'; font-src data:; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
};
