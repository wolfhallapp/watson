#!/usr/bin/env node
// How fast the Oracle answers (Night Shift 12/14). Read-only.
//   node scripts/latency-report.mjs [days]   (default 7)
// 1. From the transcripts: for each message Horace spoke (data/history.jsonl, role "you"), the time to her first
//    model output and to her first words, split by whether the reply opened with words or with a tool call.
// 2. From data/latency-log.jsonl (written since the 12/14 change): the quick-line and first-text times per turn.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.WATSON_DATA || path.join(ROOT, 'data'); // a night worktree has no data: point it at the real one
const days = Number(process.argv[2]) || 7;
const since = Date.now() - days * 864e5;
const rd = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const pct = (a, p) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : null; };
const line = (label, a) => `${label}: n ${a.filter((x) => x != null).length}, p50 ${fmt(pct(a, 0.5))}, p90 ${fmt(pct(a, 0.9))}`;
const fmt = (s) => (s == null ? '-' : `${s.toFixed(1)} s`);

const said = rd(path.join(DATA, 'history.jsonl')).filter((e) => e.role === 'you' && Date.parse(e.at) >= since);
const dir = path.join(os.homedir(), '.claude', 'projects', '-home-horacehall-projects-wolf-hall-app');
const rows = [];
let files = [];
try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)).filter((p) => fs.statSync(p).mtimeMs >= since); } catch {}
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : '');
const isToolResult = (e) => Array.isArray(e.message?.content) && e.message.content.some((b) => b.type === 'tool_result');
for (const p of files) {
  const L = rd(p);
  for (let i = 0; i < L.length; i++) {
    const e = L[i];
    if (e.type !== 'user' || e.isSidechain || isToolResult(e)) continue;
    const t0 = Date.parse(e.timestamp), t = textOf(e.message?.content);
    // His message, matched by its words and a time within 15 s of the history line.
    if (!t || !said.some((h) => t.includes(h.text.trim().slice(0, 60)) && Math.abs(Date.parse(h.at) - t0) < 15000)) continue;
    let first = null, firstText = null;
    for (let j = i + 1; j < L.length && !firstText; j++) {
      const a = L[j];
      if (a.type === 'user' && !isToolResult(a)) break;
      if (a.type !== 'assistant' || a.isSidechain) continue;
      for (const b of a.message?.content || []) {
        if (b.type === 'thinking') continue;
        if (!first) first = { s: (Date.parse(a.timestamp) - t0) / 1000, kind: b.type };
        if (b.type === 'text' && b.text.trim() && !firstText) firstText = (Date.parse(a.timestamp) - t0) / 1000;
      }
    }
    if (first) rows.push({ ...first, textS: firstText });
  }
}
const words = rows.filter((r) => r.kind === 'text'), tools = rows.filter((r) => r.kind === 'tool_use');
console.log(`The Oracle's reply speed, last ${days} days (${rows.length} of Horace's messages matched)`);
console.log(line('  To her first model output', rows.map((r) => r.s)));
console.log(line('  To her first words (all replies)', rows.map((r) => r.textS)));
console.log(line(`  Replies that spoke first (${words.length})`, words.map((r) => r.textS)));
console.log(line(`  Replies that ran a tool first (${tools.length})`, tools.map((r) => r.textS)));
console.log(line('  ...with the quick line, first words at the tool call', tools.map((r) => r.s)));
console.log('  (Transcript times are when a block finished; streamed sentences start a little sooner. Speech-to-text and the voice add ~0.5-1.5 s on top.)');

const lat = rd(path.join(DATA, 'latency-log.jsonl')).filter((e) => Date.parse(e.at) >= since);
if (lat.length) {
  console.log(`\nMeasured live since the 12/14 change (${lat.length} turns, data/latency-log.jsonl):`);
  console.log(line('  To the first thing she says (quick line or words)', lat.map((e) => (e.ackMs ?? e.textMs) / 1000)));
  console.log(line('  Quick lines (tool first)', lat.filter((e) => e.toolFirst).map((e) => e.ackMs / 1000)));
  console.log(line('  Words first', lat.filter((e) => !e.toolFirst).map((e) => (e.textMs == null ? null : e.textMs / 1000))));
}
