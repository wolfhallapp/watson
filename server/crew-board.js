// The full Crew Board on her own page (12/3/2026, Horace's yes ~11:55 PM): Horace can't reach Ghost's session from
// the Oracle, so the cards wait in crew\board-outbox.jsonl until Ghost copies them to the Notion Crew Board. This
// replays that outbox (read-only) so her page shows every card; the Notion board becomes the backup.
//
// Outbox lines: { at, op: 'write'|'add'|'update'|'delete', path: 'cards/<id>', value: {...} }, replayed in order.
// write/add put the whole card; update merges into it. Anything that isn't a readable card line is skipped and counted.
// Nothing the crew rulebook's NEVER_WRITE lint would refuse (Botanical, PINs and codes, account numbers) is returned:
// that field is left out and named in card.hidden, and a hidden title hides the whole card's text.
import fs from 'node:fs';
import path from 'node:path';
import { lint } from './crew.js';

const MAX_BYTES = 8 * 1024 * 1024; // the outbox is add-only; past this, read its newest 8 MB
const TEXT = ['title', 'ask', 'result', 'builtOn', 'numbers', 'session', 'from'];
const str = (v, n) => String(v ?? '').slice(0, n);
const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : -Infinity; };

/** One field through the NEVER_WRITE lint: { ok: false } when it may not be shown. Only the field's name is passed
 *  on, never the lint's reason, since the reason can name the private thing ("Botanical is private…"). */
function screen(v) {
  return { ok: !lint({ v }) };
}

/** Replays the outbox text. Returns { cards (newest first), bad, orphans }. */
export function replayOutbox(text) {
  const cards = new Map();
  let bad = 0, orphans = 0;
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { bad++; continue; }
    const id = typeof e?.path === 'string' && e.path.startsWith('cards/') ? e.path.slice(6).trim() : '';
    if (!id) { bad++; continue; }
    const at = typeof e.at === 'string' ? e.at : '';
    if (e.op === 'delete' || e.op === 'remove') { cards.delete(id); continue; }
    if (!e.value || typeof e.value !== 'object' || Array.isArray(e.value)) { bad++; continue; }
    if (e.op === 'write' || e.op === 'add') cards.set(id, { ...e.value, _created: at, _at: at });
    else if (e.op === 'update') {
      const was = cards.get(id);
      if (!was) { orphans++; continue; } // an update for a card this outbox never wrote (Ghost's own, or trimmed)
      Object.assign(was, e.value, { _at: at || was._at });
    } else bad++;
  }
  const list = [...cards.entries()].map(([id, c]) => shape(id, c));
  list.sort((a, b) => ms(b.updated) - ms(a.updated) || ms(b.created) - ms(a.created));
  return { cards: list, bad, orphans };
}

/** One card as the page sees it, with the private things taken out. */
export function shape(id, c) {
  const updated = [c.updated, c._at, c._created].filter((x) => typeof x === 'string' && ms(x) > -Infinity).sort((a, b) => ms(a) - ms(b)).pop() || '';
  const status = str(c.status || 'open', 20).toLowerCase();
  const kind = str(c.kind, 20).toLowerCase();
  const needsHorace = c.needsHorace === true || (c.needsHorace !== false && kind === 'waiting');
  const card = {
    id: str(id, 80), owner: str(c.owner || c.to || 'Unassigned', 40), status, kind, needsHorace,
    waiting: needsHorace && status !== 'done',
    created: str(c._created, 40), updated: str(updated, 40), hidden: [],
  };
  for (const k of TEXT) {
    const v = str(c[k], k === 'ask' || k === 'result' ? 4000 : 600);
    const s = screen(v);
    card[k] = s.ok ? v : '';
    if (!s.ok) card.hidden.push(k);
  }
  card.sources = (Array.isArray(c.sources) ? c.sources : []).slice(0, 20).map((s) => ({ label: str(s?.label, 200), url: str(s?.url, 600) }))
    .filter((s) => {
      if (!s.label && !s.url) return false;
      const sc = screen(s);
      if (!sc.ok) card.hidden.push('source');
      return sc.ok;
    });
  if (card.hidden.includes('title')) {
    // A hidden title hides the whole card's text: only who, status and when stay.
    for (const k of TEXT) card[k] = '';
    card.sources = [];
    card.title = 'Hidden card (it holds something private)';
  }
  if (!card.title) card.title = card.ask ? card.ask.slice(0, 90) : card.id;
  return card;
}

/** Splits cards into the board's three groups, each grouped by owner (owners and cards newest first). */
export function groupCards(cards) {
  const groups = { waiting: [], open: [], done: [] };
  for (const c of cards) groups[c.waiting ? 'waiting' : c.status === 'done' ? 'done' : 'open'].push(c);
  const byOwner = (list) => {
    const m = new Map();
    for (const c of list) { if (!m.has(c.owner)) m.set(c.owner, []); m.get(c.owner).push(c); }
    return [...m.entries()].map(([owner, cs]) => ({ owner, cards: cs }));
  };
  return { waiting: byOwner(groups.waiting), open: byOwner(groups.open), done: byOwner(groups.done) };
}

/** Reads and replays crew\board-outbox.jsonl. A missing file is an empty board, not an error. */
export function readBoard(crewDir) {
  const file = path.join(crewDir, 'board-outbox.jsonl');
  let st;
  try { st = fs.statSync(file); } catch { return { cards: [], bad: 0, orphans: 0, stamp: 'none', missing: true }; }
  const start = Math.max(0, st.size - MAX_BYTES);
  const fd = fs.openSync(file, 'r');
  let text;
  try { const buf = Buffer.alloc(st.size - start); fs.readSync(fd, buf, 0, buf.length, start); text = buf.toString('utf8'); } finally { fs.closeSync(fd); }
  if (start > 0) text = text.slice(text.indexOf('\n') + 1); // drop the cut-off first line
  const r = replayOutbox(text);
  return { ...r, stamp: `${st.size}-${Math.round(st.mtimeMs)}`, trimmed: start > 0 };
}

/**
 * GET /crew/board (Bearer token, read-only). ?since=<stamp> answers { same: true } when the outbox hasn't changed.
 * deps: { authOk(req), json(res, code, body), crewDir }.
 */
export function handleCrewBoard(req, res, url, { authOk, json, crewDir }) {
  if (!authOk(req)) { json(res, 401, { error: 'bad token' }); return; }
  if (req.method !== 'GET') { json(res, 405, { error: 'read-only' }); return; }
  try {
    const b = readBoard(crewDir);
    if (url.searchParams.get('since') && url.searchParams.get('since') === b.stamp) { json(res, 200, { same: true, stamp: b.stamp }); return; }
    const needs = b.cards.filter((c) => c.waiting).length;
    json(res, 200, { at: new Date().toISOString(), stamp: b.stamp, total: b.cards.length, needsHorace: needs, bad: b.bad, orphans: b.orphans, trimmed: !!b.trimmed, missing: !!b.missing, cards: b.cards, groups: groupCards(b.cards) });
  } catch (e) { json(res, 500, { error: `The board outbox couldn't be read: ${e.message}` }); }
}
