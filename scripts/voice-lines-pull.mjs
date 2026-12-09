#!/usr/bin/env node
// Pull Taylor's and Jake's voice lines (Wolf Hall "Record your voice", 12/5) onto the PC for the Studio's voice building.
// Read-only on the Wolf Hall side: GET /voice-lines?who= and /voice-lines/audio with the worker key.
// Takes land in ~/.oracle-private/voices/<name>/ (never this repo: it is public), with lines.json holding each line's text,
// mood and take time. A redone take replaces the old file; a take the person deleted is deleted here too.
// --show (12/9, Wolf Hall v778): their LIBERTY HELL show lines instead. GET /voice-lines/show/takes and
// /voice-lines/show/audio; takes land in ~/.oracle-private/voices/lh/show-takes/<name>/<set>/<line id>.<ext> with
// takes.json (set, line, take time, seconds, file). The worker never sends the script, so the text stays in the
// private lines file the PC pushed (e.g. voices/lh/app-act1-lines.json); match it by line id.
// Usage: node scripts/voice-lines-pull.mjs [--show] [Taylor|Jake]   (default both)
// WH_BASE, WH_KEY_FILE and VOICES_DIR override the worker, key file and output folder (the tests use them).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, existsSync, rmdirSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path';
const BASE = process.env.WH_BASE || 'https://wolf-hall.hall-horace.workers.dev';
const KEY = readFileSync(process.env.WH_KEY_FILE || path.join(os.homedir(), 'projects/wolf-hall-app/.worker-key'), 'utf8').trim();
const OUT = process.env.VOICES_DIR || path.join(os.homedir(), '.oracle-private/voices');
const args = process.argv.slice(2), show = args.includes('--show');
const named = args.filter(a => a !== '--show');
const who = named.length ? named : ['Taylor', 'Jake'];
const ext = t => /mp4|aac/.test(t) ? 'm4a' : /mpeg/.test(t) ? 'mp3' : /ogg/.test(t) ? 'ogg' : /wav/.test(t) ? 'wav' : 'webm';
const safe = s => /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(String(s || '')); // set and line ids become folder and file names
const H = { headers: { 'X-Worker-Key': KEY } };

if (show) await pullShow(); else await pullLines();

async function pullLines() {
  for (const name of who) {
    const r = await fetch(`${BASE}/voice-lines?who=${name}`, H);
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
      const a = await fetch(`${BASE}/voice-lines/audio?who=${name}&line=${l.id}`, H);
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
}

async function pullShow() {
  const asked = named.length === 1 ? `?who=${encodeURIComponent(named[0])}` : '';
  const r = await fetch(`${BASE}/voice-lines/show/takes${asked}`, H);
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.ok || !d.people) { console.log(`show lines: couldn't read (${r.status} ${d?.error || ''})`); process.exitCode = 1; return; }
  for (const name of who) {
    const p = d.people[name];
    if (!p) { console.log(`${name}: not in the show list`); continue; }
    const dir = path.join(OUT, 'lh', 'show-takes', name.toLowerCase()); mkdirSync(dir, { recursive: true });
    const manPath = path.join(dir, 'takes.json');
    const man = existsSync(manPath) ? JSON.parse(readFileSync(manPath, 'utf8')) : {};
    const keep = new Set(); let got = 0, failed = 0;
    for (const t of p.takes || []) {
      if (!safe(t.set) || !safe(t.line)) { console.log(`${name}: skipped a take with an odd id (${String(t.set).slice(0, 40)}/${String(t.line).slice(0, 40)})`); continue; }
      const k = `${t.set}/${t.line}`, have = man[k];
      if (have && have.at === t.at && existsSync(path.join(dir, have.file))) { keep.add(have.file); continue; }
      const a = await fetch(`${BASE}/voice-lines/show/audio?who=${encodeURIComponent(name)}&set=${encodeURIComponent(t.set)}&line=${encodeURIComponent(t.line)}`, H);
      if (!a.ok) { console.log(`${name} ${k}: audio ${a.status}`); failed++; if (have) keep.add(have.file); continue; }
      const file = `${t.set}/${t.line}.${ext(a.headers.get('content-type') || t.mime || '')}`;
      mkdirSync(path.join(dir, t.set), { recursive: true });
      writeFileSync(path.join(dir, file), Buffer.from(await a.arrayBuffer()));
      man[k] = { file, set: t.set, line: t.line, at: t.at, secs: t.secs }; keep.add(file); got++;
    }
    for (const k of Object.keys(man)) if (!keep.has(man[k].file)) delete man[k];
    // removed in the app (a redo in another format, Delete all, or his yes taken back) = removed here. Only the set
    // folders are swept; anything else a person puts in show-takes/<name>/ is left alone.
    for (const s of readdirSync(dir, { withFileTypes: true })) {
      if (!s.isDirectory() || !safe(s.name)) continue;
      for (const f of readdirSync(path.join(dir, s.name))) if (!keep.has(`${s.name}/${f}`)) unlinkSync(path.join(dir, s.name, f));
      if (!readdirSync(path.join(dir, s.name)).length) rmdirSync(path.join(dir, s.name));
    }
    writeFileSync(manPath, JSON.stringify(man, null, 1));
    console.log(`${name}: ${p.done} of ${p.total} show lines recorded${p.set ? ` (${p.set})` : ' (no set yet)'}${p.consent ? '' : ' (no yes yet)'}; ${got} new or redone take(s)${failed ? `, ${failed} couldn't download` : ''} pulled to ${dir}`);
  }
}
