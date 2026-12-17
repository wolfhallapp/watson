// State of the system (12/3, Horace 3A: "a daily state of the system check"): one read-only look across every agent and
// both repos, worked out in code with no AI. Who spoke last and when, any agent whose last word is a question waiting
// on Horace, the Night Shift (queue, newest report, branches waiting for his red pill), Wolf Hall (live vs repo
// version, uncommitted work, failing tests) and the Oracle's own repo. Saved to data/system-state.json and .md every
// morning before the briefing (routine systemState), refreshed on demand by the system_state tool, and summed up in
// one "🧭 System" line of the briefing. Nothing here writes anywhere except those two files.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR, ROOT, config } from './config.js';
import { workerGet } from './knowledge.js';
import { waitingBranches, centralDay, branchCounts, stacksPhrase } from './briefing-extras.js';
import { checkTvWake } from './tv-wake.js';
import { checkPushHealth } from './push-health.js';
import { checkRoom, roomAttention } from './wsl-room.js';
import { checkAppWalk } from './appwalk.js';
import { checkBackups, BACKUP_DIR } from './notion-backup.js';

const run = promisify(execFile);
export const STATE_JSON = path.join(DATA_DIR, 'system-state.json');
export const STATE_MD = path.join(DATA_DIR, 'system-state.md');

/** Each agent's conversation file, and the name Horace knows it by. */
export const AGENTS = [
  ['history.jsonl', 'the Oracle'],
  ['architect-history.jsonl', 'the Architect'],
  ['persephone-history.jsonl', 'Persephone'],
  ['persephone-routine-history.jsonl', "Persephone's email checks"],
  ['keymaster-history.jsonl', 'the Keymaster'],
  ['morpheus-history.jsonl', 'Morpheus'],
  ['trinity-history.jsonl', 'Trinity'],
  ['night-history.jsonl', 'the Night Shift'],
  ['routine-history.jsonl', 'the morning routines'],
  ['appwalk-history.jsonl', 'the app walk'],
];

/** The two Claude memory folders that must stay identical (Horace 12/13): the Wolf Hall sessions' and the Windows ones'. */
export const MEMORY_DIRS = [
  path.join(os.homedir(), '.claude/projects/-home-horacehall-projects-wolf-hall-app/memory'),
  path.join(os.homedir(), '.claude/projects/-mnt-c-Windows/memory'),
];

/** Compare the two memory folders (top-level .md files): files only in one, and files whose text differs. Read-only. */
export function memoryDrift([a, b] = MEMORY_DIRS) {
  const list = (d) => fs.readdirSync(d).filter((f) => f.endsWith('.md')).sort();
  const fa = list(a), fb = list(b), sb = new Set(fb), sa = new Set(fa);
  const differ = fa.filter((f) => sb.has(f) && fs.readFileSync(path.join(a, f), 'utf8') !== fs.readFileSync(path.join(b, f), 'utf8'));
  return { files: fa.length, onlyA: fa.filter((f) => !sb.has(f)), onlyB: fb.filter((f) => !sa.has(f)), differ };
}

/** The last lines of a jsonl file, parsed (bad lines skipped). Reads only the tail, so big files stay cheap. */
export function tailJsonl(file, n = 40, bytes = 64 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n').filter(Boolean);
    if (start > 0) lines.shift(); // the first line is probably cut in half
    return lines.slice(-n).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** One agent from its history: when it last spoke, when Horace last spoke to it, and a question left waiting. */
export function agentSummary(entries, now = new Date()) {
  const talk = entries.filter((e) => e.role !== 'system');
  const last = talk.at(-1), lastYou = [...talk].reverse().find((e) => e.role === 'you');
  const days = (at) => (at ? Math.floor((now - Date.parse(at)) / 86400000) : null);
  // A question is waiting when the agent spoke after Horace and its last message ends by asking him something.
  const ask = last && last.role !== 'you' && /\?\s*["')\]]*\s*$/.test(String(last.text || '').trim()) ? String(last.text).trim() : null;
  return {
    lastAt: last?.at || null, lastRole: last?.role || null, idleDays: days(last?.at),
    horaceAt: lastYou?.at || null, horaceDays: days(lastYou?.at),
    question: ask ? ask.split(/(?<=[.!])\s+/).slice(-1)[0].slice(0, 200) : null,
  };
}

/** Open "- [ ]" items in the night queue, full text, top to bottom (the order the Night Shift takes them). */
export function openQueueItems(text) {
  return String(text || '').split(/\r?\n/).filter((l) => /^\s*- \[ \]/.test(l)).map((l) => l.replace(/^\s*- \[ \]\s*/, ''));
}
/** Open "- [ ]" items in the night queue (each cut to 140 characters). */
export function openQueue(text) {
  return openQueueItems(text).map((l) => l.slice(0, 140));
}

async function git(dir, args) { return (await run('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30000 })).stdout; }
/** Branch, how far ahead/behind origin, and how many files are uncommitted (untracked junk counted separately). */
export async function repoState(dir) {
  try {
    const sb = (await git(dir, ['status', '-sb', '--porcelain'])).split('\n').filter(Boolean);
    const head = sb[0] || '', files = sb.slice(1);
    return {
      branch: (head.match(/^## ([^.\s]+)/) || [])[1] || '?',
      ahead: Number((head.match(/ahead (\d+)/) || [])[1] || 0),
      behind: Number((head.match(/behind (\d+)/) || [])[1] || 0),
      changed: files.filter((l) => !l.startsWith('??')).length,
      untracked: files.filter((l) => l.startsWith('??')).length,
      lastCommit: (await git(dir, ['log', '-1', '--format=%cs %s'])).trim().slice(0, 120),
    };
  } catch (e) { return { error: e.message.split('\n')[0] }; }
}

/** Runs each Wolf Hall tests/*.mjs (mocked, no network) one at a time. Returns { ran, failed: [names] }. */
export async function wolfHallTests(dir = config.projectDir, { perTest = 90000 } = {}) {
  let files = [];
  try { files = fs.readdirSync(path.join(dir, 'tests')).filter((f) => f.endsWith('.mjs')).sort(); } catch { return null; }
  const failed = [];
  for (const f of files) {
    try { await run(process.execPath, [path.join('tests', f)], { cwd: dir, timeout: perTest, maxBuffer: 8 * 1024 * 1024 }); } catch { failed.push(f); }
  }
  return { ran: files.length, failed };
}

/** Everything, gathered. A source that fails is noted, never fatal. `tests` false skips the slow test run. */
export async function gatherSystemState({ now = new Date(), tests = true, get = workerGet, branches = waitingBranches, dataDir = DATA_DIR, memoryDirs = MEMORY_DIRS, room = checkRoom, backupDir = dataDir === DATA_DIR ? BACKUP_DIR : null } = {}) {
  const out = { at: now.toISOString(), day: centralDay(now), agents: [], problems: [] };
  for (const [file, name] of AGENTS) {
    const p = path.join(dataDir, file);
    if (!fs.existsSync(p)) continue;
    out.agents.push({ name, ...agentSummary(tailJsonl(p), now) });
  }
  // Night Shift
  let queue = ''; try { queue = fs.readFileSync(path.join(dataDir, 'night-queue.md'), 'utf8'); } catch {}
  const reports = (() => { try { return fs.readdirSync(path.join(dataDir, 'night-reports')).filter((f) => f.endsWith('.md')).map((f) => ({ f, t: fs.statSync(path.join(dataDir, 'night-reports', f)).mtimeMs })).sort((a, b) => b.t - a.t); } catch { return []; } })();
  let br = []; try { br = await branches(); } catch (e) { out.problems.push(`night branches: ${e.message}`); }
  const oldest = [...br].sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  out.night = {
    queue: openQueue(queue),
    lastReport: reports[0] ? { file: reports[0].f, at: new Date(reports[0].t).toISOString() } : null,
    branches: { ...branchCounts(br), oldest: oldest || null },
  };
  // Wolf Hall: live worker version vs the repo's
  const wh = { repo: await repoState(config.projectDir) };
  try { wh.repoVersion = (fs.readFileSync(path.join(config.projectDir, 'cloudflare-worker.js'), 'utf8').match(/WORKER_VERSION\s*=\s*'([^']+)'/) || [])[1] || null; } catch {}
  try {
    const r = await get('/health');
    wh.liveVersion = r.status === 200 ? JSON.parse(r.body).version : null;
    if (r.status !== 200) out.problems.push(`Wolf Hall /health answered ${r.status}`);
  } catch (e) { out.problems.push(`Wolf Hall /health: ${e.message}`); }
  if (tests) { try { wh.tests = await wolfHallTests(); } catch (e) { out.problems.push(`tests: ${e.message}`); } }
  out.wolfHall = wh;
  out.oracle = { repo: await repoState(ROOT) };
  try { out.memory = memoryDrift(memoryDirs); } catch (e) { out.problems.push(`memory folders: ${e.message}`); }
  // The morning TV wake-up (12/11: cut off silently almost every morning since 11/06)
  out.tvWake = checkTvWake(path.join(dataDir, 'roku-wake.log'), now);
  out.phonePush = checkPushHealth(path.join(dataDir, 'push-horace.jsonl'));
  // WSL's memory (12/10 freeze): free memory and the model servers holding it
  try { const r = await room(); out.wslMemory = { availMB: r.availMB, totalMB: r.totalMB, holders: r.holders.slice(0, 6) }; } catch (e) { out.problems.push(`WSL memory: ${e.message}`); }
  // The weekly app walk (12/11: it walked 0 screens since it began; signed out of Wolf Hall in Chrome, then skipped)
  out.appWalk = checkAppWalk({ dir: path.join(dataDir, 'app-walk'), now });
  // The nightly Notion backup (12/17: checked by hand until now). Reads only the folders' _summary.json files.
  out.backup = backupDir ? checkBackups({ dir: backupDir, now }) : { status: 'none' };
  return out;
}

const ago = (d) => (d == null ? 'never' : d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`);
const verNum = (v) => Number((String(v || '').match(/v(\d+)/) || [])[1] || NaN);

/** The things that need Horace, most important first: plain sentences, no markdown. */
export function attention(s) {
  const out = [];
  for (const a of s.agents || []) if (a.question) out.push(`${a.name} asked you something ${ago(a.idleDays)}: "${a.question}"`);
  const wh = s.wolfHall || {};
  if (wh.liveVersion && wh.repoVersion && wh.liveVersion !== wh.repoVersion) {
    const live = verNum(wh.liveVersion), repo = verNum(wh.repoVersion);
    out.push(live > repo ? `Live Wolf Hall (${wh.liveVersion}) is NEWER than the repo (${wh.repoVersion}): something was deployed that main doesn't have.` : `The repo has ${wh.repoVersion} but live is still ${wh.liveVersion}: built work not deployed yet.`);
  }
  if (wh.tests?.failed?.length) out.push(`${wh.tests.failed.length} of ${wh.tests.ran} Wolf Hall tests fail: ${wh.tests.failed.slice(0, 5).join(', ')}${wh.tests.failed.length > 5 ? ' …' : ''}.`);
  const b = s.night?.branches;
  if (b?.total) {
    const stacks = stacksPhrase(b); // 12/12: a stack's steps ship with its tip
    out.push(stacks ? `${b.total} night branches wait for your red pill${stacks}; the oldest is from ${b.oldest?.date}.`
      : `${b.total} night branches wait for your red pill (${b.wolfHall} Wolf Hall, ${b.oracle} Oracle); the oldest is from ${b.oldest?.date}.`);
  }
  for (const [label, r] of [['Wolf Hall', wh.repo], ['Oracle', s.oracle?.repo]]) {
    if (!r || r.error) continue;
    if (r.changed) out.push(`The ${label} repo has ${r.changed} uncommitted file${r.changed === 1 ? '' : 's'} on ${r.branch}.`);
    if (r.ahead) out.push(`The ${label} repo is ${r.ahead} commit${r.ahead === 1 ? '' : 's'} ahead of GitHub (waiting for "free your mind").`);
  }
  const m = s.memory;
  if (m) {
    const n = m.onlyA.length + m.onlyB.length + m.differ.length;
    if (n) out.push(`The two Claude memory folders have drifted (${n} file${n === 1 ? '' : 's'}: ${[...m.differ, ...m.onlyA, ...m.onlyB].slice(0, 5).join(', ')}${n > 5 ? ' …' : ''}); every session should see the same notes.`);
  }
  if (s.tvWake?.words) out.push(s.tvWake.words);
  if (s.phonePush?.status === 'nophone' && s.phonePush.words) out.push(s.phonePush.words);
  const mem = roomAttention(s.wslMemory);
  if (mem) out.push(mem);
  if (s.appWalk?.words) out.push(s.appWalk.words);
  if (s.backup?.words) out.push(s.backup.words);
  for (const p of s.problems || []) out.push(`Couldn't check: ${p}.`);
  return out;
}

/** One line for the morning briefing. */
export function systemLine(s) {
  const n = attention(s).length;
  const quiet = (s.agents || []).filter((a) => a.horaceDays != null && a.horaceDays >= 14 && !/routine|email checks|walk|Night/.test(a.name)).map((a) => a.name);
  const bits = [n ? `${n} thing${n === 1 ? '' : 's'} need you (say "system check" to see them)` : 'all quiet, nothing waiting on you'];
  if (s.wolfHall?.liveVersion) bits.push(`Wolf Hall live ${String(s.wolfHall.liveVersion).split('-')[0]}`);
  if (quiet.length) bits.push(`you haven't talked to ${quiet.join(' or ')} in two weeks or more`);
  return `🧭 System: ${bits.join('; ')}.`;
}

/** The full report, markdown, for the screen. */
export function renderSystemState(s) {
  const L = [`# State of the system`, `Checked ${new Date(s.at).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })}`, ''];
  const att = attention(s);
  L.push('## Needs you', ...(att.length ? att.map((x) => `- ${x}`) : ['- Nothing right now.']), '');
  L.push('## Agents', '| Agent | Last active | You last spoke | Waiting on you |', '|---|---|---|---|');
  for (const a of s.agents) L.push(`| ${a.name} | ${ago(a.idleDays)} | ${ago(a.horaceDays)} | ${a.question ? 'a question' : '-'} |`);
  const n = s.night || {};
  L.push('', '## Night Shift', `- Queue: ${n.queue?.length || 0} open${n.queue?.length ? ': ' + n.queue.slice(0, 3).join('; ') + (n.queue.length > 3 ? ' …' : '') : ''}`,
    `- Newest report: ${n.lastReport ? n.lastReport.file : 'none'}`,
    `- Branches waiting: ${n.branches?.total || 0} (${n.branches?.wolfHall || 0} Wolf Hall, ${n.branches?.oracle || 0} Oracle)${stacksPhrase(n.branches)}`);
  const wh = s.wolfHall || {}, rr = (r) => (!r ? '?' : r.error ? `error: ${r.error}` : `${r.branch}, ${r.ahead} ahead / ${r.behind} behind GitHub, ${r.changed} uncommitted, last: ${r.lastCommit}`);
  L.push('', '## Wolf Hall', `- Live ${wh.liveVersion || '?'} · repo ${wh.repoVersion || '?'}`, `- Repo: ${rr(wh.repo)}`,
    `- Tests: ${wh.tests ? `${wh.tests.ran - wh.tests.failed.length} of ${wh.tests.ran} pass` : 'not run this time'}`);
  L.push('', '## The Oracle', `- Repo: ${rr(s.oracle?.repo)}`);
  const m = s.memory;
  if (m) L.push(`- Memory folders: ${m.onlyA.length + m.onlyB.length + m.differ.length ? `drifted (differ: ${m.differ.join(', ') || 'none'}; only Wolf Hall side: ${m.onlyA.join(', ') || 'none'}; only Windows side: ${m.onlyB.join(', ') || 'none'})` : `in sync (${m.files} files)`}`);
  const tv = s.tvWake;
  const pp = s.phonePush;
  if (pp && pp.status !== 'none') L.push(`- Your phone's notifications: ${pp.status === 'ok' ? `working (last taken ${String(pp.lastOkAt).slice(0, 10)})` : `no working phone since ${String(pp.lastOkAt || pp.since).slice(0, 10)}`}`);
  const aw = s.appWalk;
  if (aw && aw.status !== 'none') L.push(`- App walk: ${aw.status === 'ok' ? `walked ${aw.lastGood || '?'}` : `nothing walked since ${aw.lastGood || 'it began'}`}`);
  const bk = s.backup;
  if (bk && bk.status !== 'none') L.push(`- Notion backup: ${bk.lastGood ? `newest good copy ${bk.lastGood} (${bk.tables} tables, ${Number(bk.rows).toLocaleString('en-US')} rows)` : 'no good copy yet'}${bk.status === 'ok' ? '' : `; ${bk.status}`}`);
  if (tv && tv.status !== 'none') L.push(`- TV wake-up: ${tv.status === 'ok' ? `worked ${tv.day}` : tv.status === 'running' ? 'running now' : tv.words}`);
  const wm = s.wslMemory;
  if (wm?.availMB != null) L.push(`- WSL memory: ${(wm.availMB / 1024).toFixed(1)} GB free of ${(wm.totalMB / 1024).toFixed(1)} GB${wm.holders?.length ? '; biggest: ' + wm.holders.slice(0, 3).map((h) => `${h.name} ${(h.mb / 1024).toFixed(1)} GB`).join(', ') : ''}`);
  return L.join('\n');
}

/** Gather, save both files, return { state, md, line }. */
export async function refreshSystemState(opts = {}) {
  const state = await gatherSystemState(opts);
  const md = renderSystemState(state);
  fs.writeFileSync(STATE_JSON, JSON.stringify(state, null, 2));
  fs.writeFileSync(STATE_MD, md);
  return { state, md, line: systemLine(state) };
}
/** The saved state from this morning (or the last run), or null. */
export function savedSystemState() { try { return JSON.parse(fs.readFileSync(STATE_JSON, 'utf8')); } catch { return null; } }
