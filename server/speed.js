// The Usage page's Speed card (Night Shift 12/15, per Horace's 12/14 "3-5 seconds"): how soon the first words come,
// read from data/latency-log.jsonl. Two kinds of rows live there:
//  - PC turns (agent.js): textMs = his message -> first words written; toolFirst turns carry ackMs instead.
//  - Phone turns (line.js, kind "phone"): pickMs = his tap -> the PC took it, firstMs = took it -> first real sentence.
// First words on the phone = pickMs + firstMs (just firstMs when the pickup wasn't logged). Read-only.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

export const LATENCY_LOG = path.join(ROOT, 'data', 'latency-log.jsonl');
export const FAST_MS = 5000; // Horace's bar (12/14): first words in 3-5 s

/** Nearest-rank percentile (null when empty). */
export function pctl(xs, p) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1))];
}

/** First-word ms of one row, and where it happened ('pc' | 'phone'); null when the row has no first-word time. */
export function firstWord(r) {
  if (!r || !r.agent) return null;
  if (r.kind === 'phone') {
    if (!Number.isFinite(r.firstMs)) return null;
    return { where: 'phone', ms: (Number.isFinite(r.pickMs) ? r.pickMs : 0) + r.firstMs };
  }
  if (r.kind) return null; // some other kind of row: not ours to count
  const ms = Number.isFinite(r.textMs) ? r.textMs : Number.isFinite(r.ackMs) ? r.ackMs : null;
  return ms == null ? null : { where: 'pc', ms };
}

/** { days, since, pc: [{agent, turns, p50, p90, fast}], phone: [...] } for the last `days` days, slowest p50 first. */
export function speedReport(rows, { now = new Date(), days = 7 } = {}) {
  const since = new Date(+now - days * 86400000).toISOString();
  const groups = { pc: {}, phone: {} };
  for (const r of rows) {
    if (!r?.at || String(r.at) < since || String(r.at) > now.toISOString()) continue;
    const f = firstWord(r);
    if (f) (groups[f.where][r.agent] ||= []).push(f.ms);
  }
  const list = (g) => Object.entries(g).map(([agent, xs]) => ({
    agent, turns: xs.length, p50: pctl(xs, 0.5), p90: pctl(xs, 0.9), fast: xs.filter((x) => x <= FAST_MS).length,
  })).sort((a, b) => b.p50 - a.p50 || a.agent.localeCompare(b.agent));
  return { days, since, fastMs: FAST_MS, pc: list(groups.pc), phone: list(groups.phone) };
}

export function parseRows(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && typeof r === 'object') out.push(r); } catch {}
  }
  return out;
}

export function readSpeedReport({ file = LATENCY_LOG, now = new Date(), days = 7 } = {}) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  return speedReport(parseRows(text), { now, days });
}
