/**
 * The Red Pill board (Wolf Hall v310). Every 15 minutes, in code (no AI call):
 *  1. List every night branch still waiting (not merged into main) in both repos, with its version, its summary
 *     from the night reports (or its last commit), its screenshots, and the open questions from the report's
 *     "Waiting on you" part plus data/night-board-questions.json (questions written by hand, with the day
 *     session's picks). Upload it to the app (PUT /night-board, master key) only when it changed.
 *  2. Read Horace's taps (GET /night-board) and append any new or changed answer to data/night-answers.md, which
 *     the next Night Shift run reads.
 *  3. (Wolf Hall v346) Copy Taylor's answers to Horace's new questions (GET /night-board's taylorMore) into the
 *     same file when they change, so tasks waiting on Taylor's facts can use them.
 * It never merges, deploys or pushes anything, and the app keeps the answers as saved-only.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, config } from './config.js';
import { WORKER_URL, workerKey } from './knowledge.js';

export const BOARD_EVERY = 15 * 60000;
const DATA = path.join(ROOT, 'data');
export const PATHS = {
  reports: path.join(DATA, 'night-reports'),
  extra: path.join(DATA, 'night-board-questions.json'),
  state: path.join(DATA, 'night-board-state.json'),
  answers: path.join(DATA, 'night-answers.md'),
};
export const REPOS = () => [{ repo: 'wolf-hall', dir: config.projectDir }, { repo: 'oracle', dir: ROOT }];

const clean = (s) => String(s || '').replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();

/** Pure: a night report split into its "## " sections, each with the branch it names and its screenshots. */
export function reportSections(md, date) {
  const out = [];
  for (const part of String(md || '').split(/^## /m).slice(1)) {
    const nl = part.indexOf('\n'), heading = clean(nl < 0 ? part : part.slice(0, nl)), body = nl < 0 ? '' : part.slice(nl + 1);
    // Only a section's own "**Branch...**" line (or the few lines under "**Branches:**") names its branch; a
    // report that merely mentions other branches (a cleanup report) is not about any of them.
    const ls = body.split('\n'), bi = ls.findIndex((l) => /^\s*(-\s*)?\*\*Branch/i.test(l));
    const near = bi < 0 ? '' : ls.slice(bi, bi + 4).join('\n');
    // "**Branch:** oracle/next (task branch oracle/night-...)" (the rolling release, 11/23): the task branch is the one.
    const task = near.match(/task branch\s+`?(oracle\/[\w./-]*\w)/i);
    const branch = bi < 0 ? null : task ? task[1] : ((ls[bi].match(/oracle\/[\w./-]*\w/) || near.match(/oracle\/[\w./-]*\w/) || [null])[0]);
    const shots = [...new Set(body.match(/[\w.-]+\.png/g) || [])];
    out.push({ heading, title: sectionTitle(heading), date, branch, shots, body });
  }
  return out;
}
/** "Queue #37 (11/23 add): Away mode for the Thanksgiving trip (done; ...)" -> "Away mode for the Thanksgiving trip" */
export function sectionTitle(h) {
  let t = clean(h).replace(/^(Task|Queue|Push task|11\/\d+ (push|queue|add)|Night-branch)[^:]*:\s*/i, '');
  t = t.replace(/\s*\((done|blocked)[^)]*\)\s*$/i, '').replace(/^\(self-chosen\)\s*/i, '');
  return t.slice(0, 200);
}

/**
 * Pure: the lettered questions in a section's "Waiting on you" part. Two shapes the Night Shift writes:
 *   "1. **Title.** text" followed by indented "- A) option" lines, and
 *   "2. Question? A: option (my guess). B: option. C: Other."
 * "(my guess)" marks the guess; an "Other" option is dropped (the app always offers Other with a text box).
 */
export function parseQuestions(body, prefix) {
  const lines = String(body || '').split('\n');
  const start = lines.findIndex((l) => /Waiting on you/i.test(l));
  if (start < 0) return [];
  const block = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\*\*[^*]+\*\*/.test(lines[i]) && !/^\*\*(Questions|Red pill)/i.test(lines[i])) break; // the next labelled part
    block.push(lines[i]);
  }
  const qs = []; let cur = null;
  const finish = () => {
    if (!cur) return;
    let text = cur.text;
    const inl = text.match(/^(.*?[?.:])\s+A[:)]\s+(.*)$/);
    if (!cur.opts.length && inl) {
      text = inl[1];
      const parts = ('A: ' + inl[2]).split(/\s(?=[B-H][:)]\s)/);
      for (const p of parts) { const m = p.match(/^([A-H])[:)]\s+(.*)$/); if (m) cur.opts.push({ k: m[1], t: m[2] }); }
    }
    const options = []; let guess = '';
    for (const o of cur.opts) {
      let t = clean(o.t).replace(/[.;,]\s*$/, '');
      if (/\(my guess\)/i.test(t)) { guess = o.k; t = t.replace(/\s*\(my guess\)/i, '').trim(); }
      if (/^other\b/i.test(t) || !t) continue;
      options.push({ k: o.k, t: t.slice(0, 240) });
    }
    if (options.length >= 2) qs.push({ id: `${prefix}#${cur.n}`, text: clean(text).slice(0, 500), options, guess: options.some((o) => o.k === guess) ? guess : '' });
    cur = null;
  };
  for (const l of block) {
    const q = l.match(/^\s*(?:-\s+)?(\d+)\.\s+(.*)$/);
    const o = l.match(/^\s*-\s+([A-H])\)\s+(.*)$/);
    if (q) { finish(); cur = { n: q[1], text: q[2], opts: [] }; } else if (o && cur) cur.opts.push({ k: o[1], t: o[2] });
  }
  finish();
  return qs;
}

/** Pure: "oracle/night-2026-11-23-away" in the Wolf Hall repo -> "wh:2026-11-23-away". */
export function branchPrefix(repo, branch) {
  return (repo === 'oracle' ? 'or:' : 'wh:') + branch.replace(/^oracle\/(night-)?/, '').replace(/[^\w.\/-]/g, '-').slice(0, 60);
}

/**
 * Pure: the board from the waiting branches, the report sections (oldest report first) and the hand-written
 * questions. The newest section naming a branch gives its summary and its questions.
 */
export function buildBoard(branches, sections, extra = []) {
  const out = [];
  for (const b of branches) {
    const secs = sections.filter((s) => s.branch === b.branch);
    const sec = secs[secs.length - 1];
    const prefix = branchPrefix(b.repo, b.branch);
    // A branch name used in both repos: the report's questions go on the Wolf Hall one only (asked once).
    const twin = b.repo === 'oracle' && branches.some((x) => x.repo === 'wolf-hall' && x.branch === b.branch);
    const questions = sec && !twin ? parseQuestions(sec.body, prefix) : [];
    for (const e of extra.filter((x) => x.branch === b.branch && (!x.repo || x.repo === b.repo))) {
      for (const q of e.questions || []) {
        const i = questions.findIndex((x) => x.id === q.id);
        if (i >= 0) questions[i] = { ...questions[i], ...q }; else questions.push(q);
      }
    }
    out.push({ repo: b.repo, branch: b.branch, version: b.version || '', date: b.date || '', commits: b.commits || 0,
      summary: (sec?.title || b.subject || b.branch).slice(0, 400), shots: (sec?.shots || []).slice(0, 10), link: '', questions,
      ...(b.stackTip ? { stackTip: b.stackTip } : {}) });
  }
  const folded = foldStacks(out);
  for (const c of folded) { c.questions = c.questions.slice(0, 12); delete c.stackTip; }
  folded.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.branch.localeCompare(b.branch));
  return { branches: folded.slice(0, 80) };
}

/**
 * Pure (12/11, ported 12/16 by the Night Shift): a branch already inside a newer waiting branch (stackTip, set by
 * markStackTips) ships with it, so its card folds into the tip's card: the tip's summary says how many it includes
 * and which versions, and the stacked branches' questions and pictures follow the tip's own (newest first; the app
 * takes 12 questions and 10 pictures a card). Question ids keep their own branch prefix, so taps still match. On
 * 12/15 one Oracle candidate was a straight stack of 12 branches, each its own card, and the 80-card cap hid the rest.
 */
export function foldStacks(cards) {
  const kidsOf = new Map();
  for (const c of cards) {
    if (!c.stackTip) continue;
    if (!cards.some((t) => t.repo === c.repo && t.branch === c.stackTip)) continue; // tip not listed: keep its own card
    const k = `${c.repo}\t${c.stackTip}`;
    if (!kidsOf.has(k)) kidsOf.set(k, []);
    kidsOf.get(k).push(c);
  }
  const gone = new Set();
  for (const tip of cards) {
    const kids = kidsOf.get(`${tip.repo}\t${tip.branch}`);
    if (!kids?.length) continue;
    kids.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.branch.localeCompare(a.branch)); // newest first
    const ids = new Set(tip.questions.map((q) => q.id)), texts = new Set(tip.questions.map((q) => q.text));
    for (const k of kids) {
      gone.add(k);
      for (const q of k.questions) if (!ids.has(q.id) && !texts.has(q.text)) { tip.questions.push(q); ids.add(q.id); texts.add(q.text); }
      for (const s of k.shots) if (tip.shots.length < 10 && !tip.shots.includes(s)) tip.shots.push(s);
      tip.commits = Math.max(tip.commits || 0, k.commits || 0);
    }
    // Night branches keep live's version lines since 12/3 (Niobe numbers the release), so one number may repeat.
    const vs = [...new Set(kids.map((k) => k.version).filter(Boolean))].sort((a, b) => verNum(a) - verNum(b));
    const range = vs.length && !(vs.length === 1 && vs[0] === tip.version) ? `, ${vs[0]}${vs.length > 1 ? `-${vs[vs.length - 1]}` : ''}` : '';
    tip.summary = `${tip.summary} (includes ${kids.length} stacked night branch${kids.length === 1 ? '' : 'es'}${range})`.slice(0, 400);
  }
  return cards.filter((c) => !gone.has(c));
}
const verNum = (v) => Number(String(v || '').replace(/^v/, '')) || 0;

/** Pure: new or changed answers as lines for night-answers.md, and the updated "already copied" map. */
export function answerLines(board, answers, synced = {}) {
  const qs = {};
  for (const b of board?.branches || []) for (const q of b.questions || []) qs[q.id] = { q, b };
  const lines = [], next = {};
  for (const [id, a] of Object.entries(answers || {})) {
    next[id] = a.at || '';
    if (synced[id] === next[id]) continue;
    const hit = qs[id], opt = hit?.q.options.find((o) => o.k === a.pick);
    const what = a.pick === 'Other' ? `Other: ${a.other}` : `${a.pick}${opt ? ` (${opt.t})` : ''}${a.other ? `; note: ${a.other}` : ''}`;
    lines.push(`- ${id}${hit ? ` [${hit.b.branch}${hit.b.version ? ' ' + hit.b.version : ''}] "${hit.q.text}"` : ''}: ${what} (tapped ${a.at || '?'})`);
  }
  for (const id of Object.keys(synced)) if (!(id in next)) lines.push(`- ${id}: Horace took back his answer (undo on the board).`);
  return { lines, synced: next };
}

/** Pure (v346): Taylor's round-2 answers as lines for night-answers.md when they changed since the last copy. */
export function taylorLines(more, lastSig = '') {
  if (!more || more.error || !Array.isArray(more.items) || !more.items.length) return { lines: [], sig: lastSig };
  const sig = crypto.createHash('sha1').update(JSON.stringify([more.done, more.items])).digest('hex');
  if (sig === lastSig) return { lines: [], sig };
  const lines = more.items.map((i) => `- ${i.id} "${clean(i.q)}": ${clean(i.a)}`);
  return { lines, sig };
}

// ── IO ──
// 12/15: async on purpose. The old version made 2-3 blocking git calls per branch (76 Oracle branches on /mnt/c took
// ~11 s), which froze the whole Oracle server (voice, phone line, uptime checks) every 15 minutes.
const execFileP = promisify(execFile);
async function git(dir, args) { return (await execFileP('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 << 20 })).stdout.trim(); }

/** The FORMAT lines of `git for-each-ref` -> [{branch, sha, date, commits, subject}]. Pure. */
export const REF_FORMAT = '%(refname:short)%09%(objectname)%09%(committerdate:short)%09%(ahead-behind:main)%09%(subject)';
export function parseRefs(txt) {
  return String(txt || '').split('\n').filter(Boolean).map((l) => {
    const [branch, sha, date, ab = '', ...rest] = l.split('\t');
    return { branch, sha, date, commits: Number(ab.split(' ')[0]) || 0, subject: rest.join('\t') };
  });
}

/** Night branches not merged into main, in one repo: one git call, plus one per new Wolf Hall commit (versions cached per commit). */
export async function waitingBranches(repo, dir, cache = {}) {
  let refs;
  try { refs = parseRefs(await git(dir, ['for-each-ref', '--no-merged=main', `--format=${REF_FORMAT}`, 'refs/heads/oracle/'])); } catch { return []; }
  const out = [];
  for (const { branch, sha, date, commits, subject } of refs) {
    let version = cache[sha];
    if (version === undefined) {
      version = '';
      if (repo === 'wolf-hall') {
        try { version = ((await git(dir, ['show', `${branch}:sw.js`])).match(/CACHE = 'wolfhall-(v[\w]+)'/) || [])[1] || ''; } catch { /* no sw.js */ }
      }
      cache[sha] = version;
    }
    out.push({ repo, branch, sha, date, subject, version, commits });
  }
  await markStackTips(dir, out);
  return out;
}

/**
 * 12/11, ported 12/16 (Night Shift): marks each waiting branch already inside a newer waiting branch with stackTip
 * (that branch's name), so buildBoard folds its card into the tip's. Two git calls whatever the count: the tips are
 * the commits no other waiting branch contains (`merge-base --independent`), and one `rev-list --parents` of the
 * graph above main finds what each tip holds (a waiting branch's commit is never in main, so the walk stays inside
 * it). oracle/next claims first (one merge of it ships everything inside), then the newest tip; a second name for
 * the same commit folds into the first. A git failure leaves every card on its own, as before.
 */
export async function markStackTips(dir, rows, run = git) {
  const cand = rows.filter((r) => r.sha);
  if (cand.length < 2) return rows;
  let tips, parents = new Map();
  try {
    tips = new Set((await run(dir, ['merge-base', '--independent', ...new Set(cand.map((r) => r.sha))])).split('\n').filter(Boolean));
    if (!tips.size) return rows;
    for (const l of (await run(dir, ['rev-list', '--parents', ...tips, '--not', 'main'])).split('\n')) {
      const [c, ...ps] = l.trim().split(' '); if (c) parents.set(c, ps);
    }
  } catch { return rows; }
  const tipRows = cand.filter((r) => tips.has(r.sha))
    .sort((a, b) => (b.branch === 'oracle/next') - (a.branch === 'oracle/next') || (b.date || '').localeCompare(a.date || '') || a.branch.localeCompare(b.branch));
  for (const t of tipRows) {
    if (t.stackTip) continue; // a second name for a commit another tip already claimed
    const seen = new Set(), todo = [t.sha];
    while (todo.length) { const c = todo.pop(); if (seen.has(c) || !parents.has(c)) continue; seen.add(c); todo.push(...parents.get(c)); }
    for (const r of cand) if (r !== t && !r.stackTip && seen.has(r.sha)) r.stackTip = t.branch;
  }
  return rows;
}

function readJson(p, dflt) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return dflt; } }

export function allSections(dir = PATHS.reports) {
  let files = []; try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort(); } catch { return []; }
  return files.flatMap((f) => reportSections(fs.readFileSync(path.join(dir, f), 'utf8'), f.slice(0, 10)));
}

async function worker(method, p, body) {
  if (!/^\/night-board$/.test(p)) throw new Error('Only /night-board is allowed here');
  const r = await fetch(WORKER_URL + p, { method, headers: { 'X-Worker-Key': workerKey(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
  const json = await r.json().catch(() => null);
  if (!r.ok || !json?.ok) throw new Error(json?.error || `HTTP ${r.status}`);
  return json;
}

/** One pass: upload the board if it changed, then copy new answers. `io` swaps the outside world in tests. */
export async function syncOnce(io = {}) {
  const call = io.worker || worker, paths = { ...PATHS, ...(io.paths || {}) };
  const state = readJson(paths.state, { versions: {}, hash: '', synced: {} });
  const branches = await (io.branches || (async () => (await Promise.all(REPOS().map((r) => waitingBranches(r.repo, r.dir, state.versions)))).flat()))();
  const board = buildBoard(branches, io.sections || allSections(paths.reports), readJson(paths.extra, []));
  const hash = crypto.createHash('sha1').update(JSON.stringify(board)).digest('hex');
  let uploaded = false;
  if (hash !== state.hash) { await call('PUT', '/night-board', board); state.hash = hash; uploaded = true; }
  const live = await call('GET', '/night-board');
  const { lines, synced } = answerLines(live.board || board, live.answers, state.synced);
  if (lines.length) {
    const now = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' });
    fs.appendFileSync(paths.answers, `\n## From the Red Pill board (copied ${now})\nHorace tapped these himself in the app. They override the day session's picks for the same question.\n${lines.join('\n')}\n`);
  }
  const tl = taylorLines(live.taylorMore, state.taylorSig || '');
  if (tl.lines.length) {
    const now = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' });
    fs.appendFileSync(paths.answers, `\n## From Taylor's new questions in his app (copied ${now}${live.taylorMore.done ? ', he tapped Finish' : ', still in progress'})\nTaylor answered these himself (Wolf Hall v346 survey, round 2). The newest copy of this section replaces older ones.\n${tl.lines.join('\n')}\n`);
  }
  state.taylorSig = tl.sig;
  state.synced = synced;
  fs.writeFileSync(paths.state, JSON.stringify(state, null, 1));
  return { branches: board.branches.length, uploaded, copied: lines.length + tl.lines.length };
}

/** 12/09, ported 12/16 (Night Shift): a pass that fails on a blip (Starlink "fetch failed", a timeout, a 5xx) is tried
 *  once more BOARD_RETRY_MS later instead of waiting the full 15 minutes, so a red pill Horace taps in the app isn't
 *  left unread for a quarter hour. No retry on a rate limit (429) or another 4xx (it won't fix itself in 90 s). The
 *  log speaks only if the retry fails too, so a blip the retry covers stays quiet. */
export const BOARD_RETRY_MS = 90 * 1000;
export function retryableBoardError(e) {
  const m = String(e?.message || e || '');
  return !/rate.?limit|\b429\b|^HTTP 4\d\d$|Only \/night-board/i.test(m);
}

export function startNightBoard({ every = BOARD_EVERY, firstAfter = 60000, retryAfter = BOARD_RETRY_MS, sync = syncOnce, log = console.log } = {}) {
  let running = false, lastErr = '', retry = null, stopped = false;
  const clearRetry = () => { if (retry) { clearTimeout(retry); retry = null; } };
  const tick = async ({ isRetry = false } = {}) => {
    if (stopped) return 'stopped';
    if (running) return 'busy';
    clearRetry();
    running = true;
    try { const r = await sync(); lastErr = ''; if (r.uploaded || r.copied) log(`  Red Pill board: ${r.branches} branches${r.uploaded ? ', uploaded' : ''}${r.copied ? `, ${r.copied} answer(s) copied` : ''}`); }
    catch (e) {
      const msg = String(e?.message || e || 'unknown error');
      if (!isRetry && retryAfter > 0 && !stopped && retryableBoardError(e)) {
        retry = setTimeout(() => { retry = null; tick({ isRetry: true }); }, retryAfter);
        return 'retrying';
      }
      if (msg !== lastErr) log(`  Red Pill board failed: ${msg}`);
      lastErr = msg;
    }
    finally { running = false; }
    return 'ran';
  };
  // setTimeout/setInterval pass no argument, so a scheduled tick is never mistaken for a retry.
  const first = setTimeout(() => tick(), firstAfter);
  const timer = setInterval(() => tick(), every);
  return { tick, retryPending: () => !!retry, stop() { stopped = true; clearRetry(); clearTimeout(first); clearInterval(timer); } };
}
