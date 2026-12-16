#!/usr/bin/env node
// Night Shift duplicate check (Night Shift 12/16, self-chosen).
// Before a self-chosen task, one command shows whether a topic is already covered:
// matching night-ideas files (name, title, INDEX line), queue lines and report headings.
// Usage: node scripts/night-dupes.mjs [--data <dir>] <keyword> [keyword ...]
// A file or line matches when it contains ANY keyword (case-insensitive); results list the
// ones matching the most keywords first. Read-only: it never writes anything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readSafe(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

function score(text, words) {
  const t = text.toLowerCase();
  return words.filter((w) => t.includes(w)).length;
}

function clip(s, n = 160) {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// True when dir holds the Night Shift's files (night-ideas/ or night-queue.md).
export function hasNightData(dir) {
  return fs.existsSync(path.join(dir, 'night-ideas')) || fs.existsSync(path.join(dir, 'night-queue.md'));
}

export function findDupes(dataDir, keywords, { limit = 15 } = {}) {
  const words = [...new Set(keywords.map((k) => String(k).toLowerCase().trim()).filter(Boolean))];
  const out = { words, ideas: [], queue: [], reports: [] };
  if (!words.length) return out;

  // Ideas: the file name, its first heading and its INDEX.md line.
  const ideasDir = path.join(dataDir, 'night-ideas');
  const index = readSafe(path.join(ideasDir, 'INDEX.md')).split('\n');
  let files = [];
  try { files = fs.readdirSync(ideasDir).filter((f) => f.endsWith('.md') && f !== 'INDEX.md'); } catch { /* none yet */ }
  for (const f of files) {
    const head = readSafe(path.join(ideasDir, f)).split('\n').find((l) => l.startsWith('#')) || '';
    const idx = index.find((l) => l.includes(f)) || '';
    const s = score(`${f} ${head} ${idx}`, words);
    if (s) out.ideas.push({ score: s, file: f, title: clip(head.replace(/^#+\s*/, '')) });
  }

  // Queue: every task line (checked, unchecked or blocked).
  for (const line of readSafe(path.join(dataDir, 'night-queue.md')).split('\n')) {
    const m = line.match(/^- \[([ x~])\]/);
    if (!m) continue;
    const s = score(line, words);
    if (s) out.queue.push({ score: s, state: m[1], text: clip(line) });
  }

  // Reports: section headings, newest report first.
  const repDir = path.join(dataDir, 'night-reports');
  let reps = [];
  try { reps = fs.readdirSync(repDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse(); } catch { /* none */ }
  for (const r of reps) {
    for (const line of readSafe(path.join(repDir, r)).split('\n')) {
      if (!/^#{2,3} /.test(line)) continue;
      const s = score(line, words);
      if (s) out.reports.push({ score: s, report: r, text: clip(line.replace(/^#+\s*/, '')) });
    }
  }

  const byScore = (a, b) => b.score - a.score;
  out.ideas.sort((a, b) => byScore(a, b) || b.file.localeCompare(a.file));
  out.queue.sort(byScore);
  out.reports.sort(byScore); // stable: newest report first within a score
  out.total = { ideas: out.ideas.length, queue: out.queue.length, reports: out.reports.length };
  out.ideas = out.ideas.slice(0, limit);
  out.queue = out.queue.slice(0, limit);
  out.reports = out.reports.slice(0, limit);
  return out;
}

export function formatDupes(r) {
  if (!r.words.length) return 'Give one or more keywords, e.g. node scripts/night-dupes.mjs fence goats';
  const lines = [`Keywords: ${r.words.join(', ')}`];
  const sec = (name, items, total, fmt) => {
    lines.push(`\n${name}: ${total}${total > items.length ? ` (top ${items.length})` : ''}`);
    for (const it of items) lines.push(`  [${it.score}] ${fmt(it)}`);
  };
  sec('Idea files', r.ideas, r.total.ideas, (i) => `${i.file}${i.title ? ' — ' + i.title : ''}`);
  sec('Queue lines', r.queue, r.total.queue, (q) => q.text);
  sec('Report headings', r.reports, r.total.reports, (h) => `${h.report}: ${h.text}`);
  if (!r.total.ideas && !r.total.queue && !r.total.reports) lines.push('\nNothing found: the topic looks new.');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let dataDir = process.env.WATSON_DATA_DIR || path.join(ROOT, 'data');
  const di = args.indexOf('--data');
  if (di !== -1) { dataDir = args[di + 1]; args.splice(di, 2); }
  if (!hasNightData(dataDir)) {
    // From a git worktree the data folder is empty (it isn't in git), and a silent
    // "nothing found" would send the run off to redo covered work (12/16).
    console.error(`night-dupes: no night-ideas folder or night-queue.md in ${dataDir}. Pass --data <the Oracle's data folder>.`);
    process.exit(2);
  }
  console.log(formatDupes(findDupes(dataDir, args)));
}
