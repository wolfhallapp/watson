#!/usr/bin/env node
// Night Shift duplicate check (Night Shift 12/16, self-chosen).
// Before a self-chosen task, one command shows whether a topic is already covered:
// matching night-ideas files (name, title, INDEX line), queue lines and report headings.
// Usage: node scripts/night-dupes.mjs [--data <dir>] <keyword> [keyword ...]
// A file or line matches when it contains ANY keyword (case-insensitive; simple plurals, possessives and,
// for a phrase, its single words count too); results list the ones matching the most
// keywords first, whole-phrase hits above partial ones. Idea files that only mention the topic
// in their body are listed apart ("Mentioned inside"), most mentions first. Read-only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readSafe(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

// Filler words a phrase's single words skip (they would match almost everything).
const FILLER = new Set(['the', 'and', 'for', 'with', 'from', 'free', 'cheap', 'less', 'how', 'what', 'our', 'his', 'her', 'into', 'about', 'near']);

// A simple plural's singular form ("stars" -> "star", "puppies" -> "puppy", "boxes" -> "box").
export function singular(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ses|xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

// One keyword against a text: 1 when the whole keyword (or its singular) is there, or every
// word of a phrase is; 0.5 when only some of a phrase's words are (12/17: "puppy training"
// missed leia-training.md and "stars" missed stargazing, so those topics were redone).
// The plural's singular only counts as a whole word ("star", not "start").
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// An -ing word's base forms ("smoking" -> smoke, "gardening" -> garden, "quitting" -> quit),
// 12/18: "smoking" found no idea file though 2026-12-16-smoke-less-free-help.md is exactly it.
// Bases only count as whole words (or with -s/-ed/-er), so "quitting" never matches "quite".
export function ingStems(w) {
  if (!/^[a-z]+ing$/.test(w) || w.length < 6) return [];
  const base = w.slice(0, -3);
  const m = base.match(/([b-df-hj-np-tv-z])\1$/);
  if (m && !/[lsfz]$/.test(base)) return [base, base.slice(0, -1)];
  return [base, base + 'e'];
}
export function ingHit(t, w) {
  return ingStems(w).some((s) => new RegExp(`\\b${esc(s)}(s|es|ed|er|ers)?\\b`).test(t));
}

function hasWord(t, w) {
  const one = singular(w);
  return new RegExp(`\\b${esc(w)}`).test(t) || (one !== w && new RegExp(`\\b${esc(one)}\\b`).test(t)) || ingHit(t, w);
}

// Related words for household topics the files name differently (12/17: "devotional" found
// nothing, yet bible-plan-2027.md is a family devotional plan, so the topic was nearly redone).
// When a keyword itself is missing, one of these in the text scores half, like a partial phrase.
export const RELATED = {
  devotional: ['bible', 'scripture', 'prayer', 'worship', 'church'],
  prayer: ['bible', 'devotional', 'church', 'worship'],
  scripture: ['bible', 'devotional'],
  church: ['worship', 'sermon', 'bible'],
  star: ['stargazing', 'astronomy', 'telescope'],
  astronomy: ['stargazing', 'telescope'],
  puppy: ['dog', 'leia'],
  dog: ['puppy', 'leia', 'snowball', 'pet'],
  cat: ['luke', 'litter', 'pet'],
  pet: ['dog', 'cat', 'leia', 'snowball', 'luke'],
  outage: ['generator', 'freeze', 'storm', 'ups'],
  storm: ['tornado', 'outage', 'weather'],
  freeze: ['winter', 'pipe', 'outage'],
  dental: ['tooth', 'teeth', 'dentist'],
  tooth: ['dental', 'teeth', 'dentist'],
  teeth: ['dental', 'tooth', 'dentist'],
  dentist: ['dental', 'tooth', 'teeth'],
  car: ['ride', 'vehicle', 'truck'],
  ride: ['car', 'transport'],
  internet: ['starlink', 'wifi'],
  wifi: ['internet', 'starlink'],
  garden: ['seed', 'plant', 'grow'],
  recipe: ['meal', 'cook', 'dinner'],
  meal: ['recipe', 'dinner', 'cook'],
  girl: ['tatiyana', 'katana'],
  kid: ['tatiyana', 'katana', 'kai', 'jake'],
  job: ['gig', 'side work', 'earn'],
  gig: ['side work', 'earn', 'job'],
  allowance: ['chore', 'pocket money'],
  tax: ['irs', 'refund', 'w-2', '1099'],
  // Home safety (12/17: "smoke detector" tied free-smoke-alarms.md with the "smoke shack" and
  // smoke-less files, "fire safety" put fire ants and fireworks first, and "carbon monoxide"
  // found the alarms file only in its body).
  'smoke detector': ['smoke alarm', 'co alarm'],
  detector: ['alarm'],
  alarm: ['detector'],
  fire: ['smoke alarm', 'extinguisher', 'alarm'],
  safety: ['smoke alarm', 'extinguisher', 'alarm'],
  'carbon monoxide': ['co alarm', 'smoke alarm'],
  monoxide: ['co alarm'],
  // Moving more (12/17: "exercise", "workout", "fitness" and "weight loss" found no idea file,
  // yet 2026-12-16-move-more-free.md is that topic, written as moving and walking).
  exercise: ['walking', 'walk', 'moving', 'workout', 'gym'],
  workout: ['exercise', 'walking', 'walk', 'gym'],
  fitness: ['exercise', 'walking', 'walk', 'moving', 'gym'],
  weight: ['walking', 'walk', 'moving', 'keto'],
  // Books to listen to (12/17: "audiobooks" found no idea file, yet 2026-12-16-library-card.md
  // covers free audiobooks and e-books through Libby).
  audiobook: ['library', 'libby'],
  ebook: ['library', 'libby'],
  'e-book': ['library', 'libby'],
  // Cold weather (12/17: "dogs cold winter" missed 2026-12-15-freeze-ready.md, which covers
  // the pets in a freeze, and listed the bigger-fridge file for "cold" instead). Whole words,
  // so "freezer" files don't count.
  cold: ['freeze', 'frost', 'winter'],
  winter: ['freeze', 'cold', 'frost'],
  frost: ['freeze', 'cold'],
  // Pet food (12/17: "kibble" found no idea file, yet 2026-12-16-pet-food.md prices it).
  kibble: ['pet food', 'dog food', 'cat food'],
  // Eyes (12/18: "eyeglasses" found no idea file, yet 2026-12-16-eye-care.md is "Eye exams and
  // glasses for less").
  eyeglasses: ['eye', 'glasses'],
  glasses: ['eye'],
  vision: ['eye', 'glasses'],
  // Taylor's energy drinks (12/18: "C4" and "energy drinks" listed 2026-12-16-gas-station-buys.md
  // only in the body list, below the store-brand file).
  c4: ['gas station', 'energy drink'],
  'energy drink': ['c4', 'gas station'],
  // Screen time (12/18: "screen time" and "kid-safe internet" found no idea file, yet
  // 2026-12-16-girls-parental-controls.md is exactly that, so the topic was nearly researched twice).
  screen: ['parental control', 'screen time'],
  'screen time': ['parental control'],
  'kid-safe': ['parental control'],
  'content filter': ['parental control'],
  // Cars (12/18: "vehicle" found no idea file, yet 2026-12-16-car-again.md and
  // 2026-12-16-truck-upkeep.md are about exactly that).
  vehicle: ['car', 'truck'],
  automobile: ['car'],
  // Sky and baking (12/18: "meteor" found no idea file, yet 2026-12-17-stargazing.md plans the
  // Geminids and Quadrantids; "baking" found 2026-12-16-homemade-bread-tortillas.md only in the body).
  meteor: ['stargazing', 'astronomy'],
  'meteor shower': ['stargazing'],
  telescope: ['stargazing', 'astronomy'],
  baking: ['bread', 'tortilla'],
  bake: ['bread', 'tortilla'],
  // Desk comfort (12/18: "ergonomic" and "posture" found no idea file, yet
  // 2026-12-16-desk-setup.md is the work-from-home desk and chair plan).
  ergonomic: ['desk', 'chair'],
  ergonomics: ['desk', 'chair'],
  posture: ['desk', 'chair'],
  'back pain': ['desk', 'chair'],
  'neck pain': ['desk', 'chair'],
  'home office': ['desk', 'chair'],
  // Coupons (12/18: "coupon" and "coupons" found no idea file, yet
  // 2026-12-16-grocery-cashback.md is the Ibotta/Fetch grocery savings plan).
  coupon: ['cashback', 'cash back'],
  coupons: ['cashback', 'cash back'],
  'digital coupons': ['cashback', 'cash back'],
  couponing: ['cashback', 'cash back'],
  // Sleep (12/18: "insomnia" found no idea file, yet
  // 2026-12-16-better-sleep.md is the free better-sleep plan).
  insomnia: ['sleep'],
  "can't sleep": ['sleep'],
  'cant sleep': ['sleep'],
  tired: ['sleep'],
  bedtime: ['sleep'],
};

export function keywordScore(t, k) {
  if (t.includes(k)) return 1;
  const one = singular(k);
  if (one !== k && new RegExp(`\\b${esc(one)}\\b`).test(t)) return 1;
  if (ingHit(t, k)) return 1;
  const parts = k.split(/[\s-]+/).filter((w) => w.length >= 3 && !FILLER.has(w));
  const hit = parts.length >= 2 ? parts.filter((w) => hasWord(t, w)).length : 0;
  if (hit === parts.length && hit) return 1;
  if (hit) return 0.5;
  // A quoted phrase's parts use their own related words too ("tooth replacement" finds a
  // dental file), since a phrase as a whole rarely has a RELATED entry.
  if (parts.length >= 2 && parts.some((w) => relatedHit(t, w) >= 0)) return 0.5;
  return relatedHit(t, k) >= 0 ? 0.5 : 0;
}

// Index of the first related word of k found in the text (-1 for none). The lists put the
// closest word first, so a lower index is a nearer match.
function relatedOf(k) {
  return RELATED[k] || RELATED[singular(k)] || ingStems(k).map((s) => RELATED[s]).find(Boolean) || [];
}
// Related words match whole words only (or their plural): 12/17 "outage" -> "freeze" was
// listing every freezer-meal and chest-freezer file above storm-ready.md.
export function relatedHit(t, k) {
  return relatedOf(k).findIndex((w) => new RegExp(`\\b${esc(w)}(s|es)?\\b`).test(t));
}

// How near the related-word hits are, summed over the keywords: the tie-break among half-point
// related hits (12/17: "devotional" put three church files above bible-plan-2027.md, though
// "bible" is the first related word).
function nearness(text, words) {
  const t = text.toLowerCase();
  let n = 0;
  for (const k of words) {
    if (keywordScore(t, k) !== 0.5) continue;
    for (const w of [k, ...k.split(/[\s-]+/)]) {
      const i = relatedHit(t, w);
      if (i >= 0) n += (relatedOf(w).length - i) / relatedOf(w).length;
    }
  }
  return n;
}

// How many keywords the text holds as a whole word (or its plural): the tie-break after
// "named" (12/17: "freeze" put venison.md and other "freezer" titles above freeze-ready.md).
export function wholeWords(text, words) {
  const t = text.toLowerCase();
  return words.filter((k) => new RegExp(`\\b${esc(singular(k))}(s|es)?\\b`).test(t) || ingHit(t, k)).length;
}

function score(text, words) {
  const t = text.toLowerCase();
  return words.reduce((sum, k) => sum + keywordScore(t, k), 0);
}

// How many times the keywords (or a phrase's words) appear in a text: the tie-break for body hits.
function mentions(t, words) {
  let n = 0;
  for (const k of words) {
    const parts = [k, ...k.split(/[\s-]+/).filter((w) => w.length >= 3 && !FILLER.has(w) && w !== k)];
    for (const w of parts) {
      n += (t.match(new RegExp(`\\b${esc(singular(w))}`, 'g')) || []).length;
      // An -ing keyword's bases as whole words ("smoking" counts "smoke"), never inside the -ing word itself.
      for (const s of ingStems(w)) n += (t.match(new RegExp(`\\b${esc(s)}(s|es|ed|er|ers)?\\b`, 'g')) || []).length;
    }
  }
  return n;
}

function clip(s, n = 160) {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// True when dir holds the Night Shift's files (night-ideas/ or night-queue.md).
export function hasNightData(dir) {
  return fs.existsSync(path.join(dir, 'night-ideas')) || fs.existsSync(path.join(dir, 'night-queue.md'));
}

// A possessive keyword as its plain word ("driver's" -> "driver", "drivers'" -> "drivers"):
// 12/17 "driver's license" tied jake-license.md with venison.md (a hunting license), so Jake's
// license was researched a second time (2026-12-17-jake-drivers-license.md).
export function plainWord(k) {
  return String(k).toLowerCase().replace(/['\u2019]s\b/g, '').replace(/s['\u2019](?=\s|-|$)/g, 's').trim();
}

// Folders under data/ that are not notes worth listing: the night files (searched above)
// and the twice-daily bank reports (61+ files, money). Old backups are skipped by name.
const NOTE_SKIP_DIRS = new Set(['night-ideas', 'night-reports', 'pool-check']);
const NOTE_SKIP_FILES = new Set(['night-queue.md', 'INDEX.md']);

// data/*.md, data/<folder>/*.md (one level) and knowledge/*.md, with the label shown for each.
export function otherNoteDirs(dataDir, knowledgeDir) {
  const dirs = [{ dir: dataDir, label: 'data/' }];
  let subs = [];
  try { subs = fs.readdirSync(dataDir, { withFileTypes: true }); } catch { /* none */ }
  for (const e of subs) {
    if (!e.isDirectory() || NOTE_SKIP_DIRS.has(e.name) || e.name.startsWith('backup') || e.name.startsWith('.')) continue;
    dirs.push({ dir: path.join(dataDir, e.name), label: `data/${e.name}/` });
  }
  if (knowledgeDir) dirs.push({ dir: knowledgeDir, label: 'knowledge/' });
  return dirs;
}

// The first sub-heading (a ## or deeper line, or a bold-only line, after the title) whose words hold
// a keyword, or '' when none does.
export function sectionHit(body, title, words) {
  for (const line of body.split('\n')) {
    const m = line.match(/^#{2,6}\s+(.+)$/) || line.match(/^\*\*([^*]{2,80})\*\*:?\s*$/);
    if (!m || line === title) continue;
    const text = m[1].replace(/[*_`]/g, '').trim();
    if (score(text, words)) return clip(text, 80);
  }
  return '';
}

// The first heading of a file, reading only its start (some data notes are large).
function firstHeading(file) {
  let txt = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(4096);
      txt = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
  return txt.split('\n').find((l) => l.startsWith('#')) || '';
}

// Two keywords typed apart that make a known phrase are searched as that phrase (12/18: "screen time"
// typed as two words put ten files with "time" or "daytime" in them above girls-parental-controls.md).
export function joinPhrases(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const two = i + 1 < words.length ? `${words[i]} ${words[i + 1]}` : '';
    if (two && relatedOf(two).length) { out.push(two); i++; } else out.push(words[i]);
  }
  return out;
}

export function findDupes(dataDir, keywords, { limit = 15, knowledgeDir = path.join(path.dirname(path.resolve(dataDir)), 'knowledge') } = {}) {
  const words = [...new Set(joinPhrases(keywords.map(plainWord).filter(Boolean)))];
  const out = { words, ideas: [], inside: [], queue: [], reports: [], notes: [], totalNotes: 0 };
  if (!words.length) return out;

  // Ideas: the file name, its first heading and its INDEX.md line.
  const ideasDir = path.join(dataDir, 'night-ideas');
  const index = readSafe(path.join(ideasDir, 'INDEX.md')).split('\n');
  let files = [];
  try { files = fs.readdirSync(ideasDir).filter((f) => f.endsWith('.md') && f !== 'INDEX.md'); } catch { /* none yet */ }
  for (const f of files) {
    const body = readSafe(path.join(ideasDir, f));
    const head = body.split('\n').find((l) => l.startsWith('#')) || '';
    const idx = index.find((l) => l.includes(f)) || '';
    const s = score(`${f} ${head} ${idx}`, words);
    // named: how much matched in the file's own name and title, so at the same score a file
    // ABOUT the topic comes before one whose INDEX blurb only mentions it (12/17: tax-return-2026.md
    // sat below rainwater.md and desk-setup.md for "tax" and was missed, so the topic was queued again).
    // body: how many keywords the whole file holds, the next tie-break (12/17: "freeze pipes winter"
    // put venison.md and 7 other one-word name hits above freeze-ready.md, whose text has all three).
    if (s) out.ideas.push({ score: s, named: score(`${f} ${head}`, words), fname: wholeWords(f.replace(/[-_.]/g, ' '), words), whole: wholeWords(`${f} ${head}`, words), near: nearness(`${f} ${head}`, words), body: score(body, words), file: f, title: clip(head.replace(/^#+\s*/, '')) });
    else {
      // Body only (12/17: "power outage" found nothing, yet freeze-ready.md plans for a multi-day
      // outage in its text, so a covered topic was nearly researched again).
      const b = score(body, words);
      // A sub-heading that matches (12/18: "leftovers" is "## Leftovers (the ham pays twice)" in
      // christmas-dinner.md, a covered sub-topic that read like a passing mention) is shown and ranked first.
      if (b) out.inside.push({ score: b, section: sectionHit(body, head, words), mentions: mentions(body.toLowerCase(), words), file: f, title: clip(head.replace(/^#+\s*/, '')) });
    }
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

  // Other notes: markdown outside the night files, by file name and first heading only
  // (12/18: "linkedin" found no idea file, yet data/linkedin/ holds the whole LinkedIn rebuild,
  // the Upwork profile and the side-work list, so a run could have researched it again).
  for (const { dir, label } of otherNoteDirs(dataDir, knowledgeDir)) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && !NOTE_SKIP_FILES.has(f)); } catch { continue; }
    for (const f of names) {
      const head = firstHeading(path.join(dir, f));
      const s = score(`${label}${f} ${head}`.replace(/[\/_]/g, ' '), words);
      if (s) out.notes.push({ score: s, file: `${label}${f}`, title: clip(head.replace(/^#+\s*/, '')) });
    }
  }

  const byScore = (a, b) => b.score - a.score;
  out.notes.sort((a, b) => byScore(a, b) || a.file.localeCompare(b.file));
  out.totalNotes = out.notes.length;
  out.notes = out.notes.slice(0, Math.min(limit, 8));
  out.ideas.sort((a, b) => byScore(a, b) || b.named - a.named || b.fname - a.fname || b.whole - a.whole || b.near - a.near || b.body - a.body || b.file.localeCompare(a.file));
  out.inside.sort((a, b) => (b.section ? 1 : 0) - (a.section ? 1 : 0) || byScore(a, b) || b.mentions - a.mentions || b.file.localeCompare(a.file));
  out.queue.sort(byScore);
  out.reports.sort(byScore); // stable: newest report first within a score
  out.total = { ideas: out.ideas.length, queue: out.queue.length, reports: out.reports.length };
  out.totalInside = out.inside.length;
  out.ideas = out.ideas.slice(0, limit);
  out.inside = out.inside.slice(0, Math.min(limit, 8));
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
  if (r.totalInside) sec('Mentioned inside (body only; open them before calling the topic new)', r.inside, r.totalInside,
    (i) => `${i.file}${i.title ? ' — ' + i.title : ''} (${i.section ? `section "${i.section}", ` : ''}${i.mentions}x)`);
  sec('Queue lines', r.queue, r.total.queue, (q) => q.text);
  sec('Report headings', r.reports, r.total.reports, (h) => `${h.report}: ${h.text}`);
  if (r.totalNotes) sec('Other notes (data/ and knowledge/; open them before calling the topic new)', r.notes, r.totalNotes,
    (n) => `${n.file}${n.title ? ' — ' + n.title : ''}`);
  if (!r.total.ideas && !r.total.queue && !r.total.reports && !r.totalInside && !r.totalNotes) lines.push('\nNothing found: the topic looks new.');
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
