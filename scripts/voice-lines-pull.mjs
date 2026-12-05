#!/usr/bin/env node
// Pull Taylor's and Jake's voice lines (Wolf Hall "Record your voice", 12/5) onto the PC for the Studio's voice building.
// Read-only on the Wolf Hall side: GET /voice-lines?who= and /voice-lines/audio with the worker key.
// Takes land in ~/.oracle-private/voices/<name>/ (never this repo: it is public), with lines.json holding each line's text,
// mood and take time. A redone take replaces the old file; a take the person deleted is deleted here too.
// Usage: node scripts/voice-lines-pull.mjs [Taylor|Jake]   (default both)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path';
const BASE = 'https://wolf-hall.hall-horace.workers.dev';
const KEY = readFileSync(path.join(os.homedir(), 'projects/wolf-hall-app/.worker-key'), 'utf8').trim();
const OUT = path.join(os.homedir(), '.oracle-private/voices');
const who = process.argv[2] ? [process.argv[2]] : ['Taylor', 'Jake'];
const ext = t => /mp4|aac/.test(t) ? 'm4a' : /mpeg/.test(t) ? 'mp3' : /ogg/.test(t) ? 'ogg' : /wav/.test(t) ? 'wav' : 'webm';
for (const name of who) {
  const r = await fetch(`${BASE}/voice-lines?who=${name}`, { headers: { 'X-Worker-Key': KEY } });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.ok) { console.log(`${name}: couldn't read (${r.status} ${d?.error || ''})`); continue; }
  const dir = path.join(OUT, name.toLowerCase()); mkdirSync(dir, { recursive: true });
  const manPath = path.join(dir, 'lines.json');
  const man = existsSync(manPath) ? JSON.parse(readFileSync(manPath, 'utf8')) : {};
  const keep = new Set(); let got = 0;
  for (const l of d.lines) {
    if (!l.take) continue;
    const have = man[l.id];
    if (have && have.at === l.take.at && existsSync(path.join(dir, have.file))) { keep.add(have.file); continue; }
    const a = await fetch(`${BASE}/voice-lines/audio?who=${name}&line=${l.id}`, { headers: { 'X-Worker-Key': KEY } });
    if (!a.ok) { console.log(`${name} ${l.id}: audio ${a.status}`); if (have) keep.add(have.file); continue; }
    const file = `${l.id}-${l.mood}.${ext(a.headers.get('content-type') || '')}`;
    writeFileSync(path.join(dir, file), Buffer.from(await a.arrayBuffer()));
    man[l.id] = { file, mood: l.mood, text: l.text, at: l.take.at, secs: l.take.secs }; keep.add(file); got++;
  }
  for (const id of Object.keys(man)) if (!keep.has(man[id].file)) delete man[id];
  for (const f of readdirSync(dir)) if (f !== 'lines.json' && !keep.has(f)) unlinkSync(path.join(dir, f)); // deleted in the app = deleted here
  writeFileSync(manPath, JSON.stringify(man, null, 1));
  console.log(`${name}: ${d.done} of ${d.total} recorded${d.consent ? '' : ' (no yes yet)'}; ${got} new or redone take(s) pulled to ${dir}`);
}
