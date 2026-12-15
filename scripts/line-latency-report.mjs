#!/usr/bin/env node
// How fast are the talking screens? (Night Shift 12/15, after v806's fast line.) Reads the phone turns that
// server/line.js times into data/latency-log.jsonl (kind "phone") and prints p50/p90 per agent for each stage:
// pick (asked -> PC picked it up), quick (the "On it, Neo." line), first (first real sentence sent), clip (first voice
// clip sent), done. Turns from before the log existed are read from the server logs' "[line] ... first sentence" lines
// (only first + done, and those logs carry no dates), and only while the jsonl has no phone turns of its own.
//   node scripts/line-latency-report.mjs [--since 2026-12-14] [--json] [--data dir] [--log file] [--no-server-log]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STAGES = ['pick', 'quick', 'first', 'clip', 'done'];

/** Nearest-rank percentile of a list of numbers (null when empty). */
export function pct(xs, p) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1))];
}

/** Phone rows from the jsonl text, since an ISO date (inclusive). Bad lines are skipped. */
export function phoneRows(text, since = '') {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (r?.kind !== 'phone' || !r.agent) continue;
    if (since && String(r.at || '') < since) continue;
    out.push(r);
  }
  return out;
}

/** "[line] oracle: first sentence to the phone after 2.7 s, done after 9.9 s" lines from a server log. */
export function serverLogRows(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/\[line\] (\w+): first sentence to the phone after ([\d.]+) s, done after ([\d.]+) s/g)) {
    out.push({ kind: 'phone', agent: m[1], source: 'server-log', firstMs: Math.round(m[2] * 1000), doneMs: Math.round(m[3] * 1000) });
  }
  return out;
}

/** { agent: { turns, failed, stage: { n, p50, p90 } } } */
export function summarize(rows) {
  const by = {};
  for (const r of rows) (by[r.agent] ||= []).push(r);
  const out = {};
  for (const [agent, rs] of Object.entries(by)) {
    const s = { turns: rs.length, failed: rs.filter((r) => r.ok === false).length };
    for (const st of STAGES) {
      const xs = rs.map((r) => r[`${st}Ms`]).filter((x) => Number.isFinite(x));
      s[st] = { n: xs.length, p50: pct(xs, 0.5), p90: pct(xs, 0.9) };
    }
    out[agent] = s;
  }
  return out;
}

/** The stage that costs the most at p50 before the first real word reaches him: pick, or first after pick. */
export function biggestStage(s) {
  const pick = s.pick?.p50 ?? 0, first = s.first?.p50 ?? null;
  if (first == null) return null;
  return pick > first ? 'pick' : 'first';
}

const sec = (ms) => (ms == null ? '   -  ' : `${(ms / 1000).toFixed(1).padStart(5)}s`);
export function render(sum, { since = '', note = '' } = {}) {
  const lines = [`Talking screens: phone turn timings${since ? ` since ${since}` : ''}${note ? ` (${note})` : ''}`];
  if (!Object.keys(sum).length) return `${lines[0]}\nNo phone turns logged yet.`;
  lines.push('agent      turns  stage   n    p50     p90');
  for (const [agent, s] of Object.entries(sum)) {
    let head = `${agent.padEnd(10)} ${String(s.turns).padStart(4)}${s.failed ? ` (${s.failed} failed)` : ''}`;
    for (const st of STAGES) {
      if (!s[st].n) continue;
      lines.push(`${head.padEnd(16)} ${st.padEnd(6)} ${String(s[st].n).padStart(3)} ${sec(s[st].p50)} ${sec(s[st].p90)}`);
      head = '';
    }
    const p50 = (s.pick.p50 || 0) + (s.first.p50 || 0);
    if (s.first.n) lines.push(`${''.padEnd(16)} first real words about ${(p50 / 1000).toFixed(1)} s ${s.pick.n ? 'after he asked (p50, pick + first)' : 'after the PC took it (pickup not logged)'}${p50 > 5000 ? `: over 5 s, biggest stage ${biggestStage(s)}` : ''}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const since = arg('--since') || '';
  const dir = arg('--data') || path.join(ROOT, 'data');
  const file = arg('--log') || path.join(dir, 'latency-log.jsonl');
  let rows = phoneRows(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', since);
  let note = '';
  if (!rows.length && !process.argv.includes('--no-server-log')) { // only until the log has its own turns (the server log repeats them)
    const logs = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f === 'server.log' || /^restart-.*\.log$/.test(f));
    const old = logs.flatMap((f) => serverLogRows(fs.readFileSync(path.join(dir, f), 'utf8')));
    if (old.length) { rows = rows.concat(old); note = `${old.length} older turn(s) from the server logs, first + done only, undated`; }
  }
  const sum = summarize(rows);
  console.log(process.argv.includes('--json') ? JSON.stringify(sum, null, 2) : render(sum, { since, note }));
}
