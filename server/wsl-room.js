// Room in WSL's memory (Night Shift 12/11, after the 12/10 freeze): an idle ComfyUI held 18.9 GB of WSL's 24 GB, a
// Chatterbox load on top of it ran WSL out of memory, and WSL hung for about 4 minutes with the Oracle in it. The Oracle,
// her voice and every Claude session share that one memory, so a model server left running starves them all.
// Two uses, both read-only (nothing here stops or starts anything):
//  - before a GPU or model job loads anything: `node scripts/wsl-room.mjs --need 8` says yes (exit 0) or no (exit 1)
//    and names who holds the memory;
//  - the system check (system-state.js) adds one "needs you" line when free memory is low and a model server holds it.
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const NEED_MB = 8192;        // the 12/10 rule: at least 8 GB free before any WSL model job
export const LOW_MB = 6144;         // the system check speaks up below this
export const BIG_MB = 1024;         // a process holding less than this is never named

/** {totalMB, availMB} from /proc/meminfo text, or null when it can't be read. */
export function parseMeminfo(text) {
  const kb = (k) => Number((String(text || '').match(new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, 'm')) || [])[1]);
  const total = kb('MemTotal'), avail = kb('MemAvailable');
  if (!Number.isFinite(total) || !Number.isFinite(avail)) return null;
  return { totalMB: Math.round(total / 1024), availMB: Math.round(avail / 1024) };
}

/** What a process is, in Horace's words; `model` marks a model server that is safe to stop between jobs. */
export function labelProcess(args) {
  const a = String(args || '');
  if (/cookvoice_serve\.py/i.test(a)) return { name: "the Oracle's voice", model: false };
  if (/comfy-mcp/i.test(a)) return { name: 'the ComfyUI helper', model: false };
  if (/comfyui/i.test(a) || /\bmain\.py\b.*--(listen|port)\b/.test(a)) return { name: 'ComfyUI', model: true };
  if (/chatterbox/i.test(a)) return { name: 'Chatterbox', model: true };
  if (/\bwan\b|wan2|wan_/i.test(a)) return { name: 'a Wan video job', model: true };
  if (/claude-agent-sdk|\/claude\b.*stream-json/.test(a)) return { name: 'a Claude session', model: false };
  if (/node\s+server\/index\.js/.test(a)) return { name: 'the Oracle', model: false };
  if (/python/i.test(a)) return { name: 'a Python job', model: true };
  return { name: (a.split(/\s+/)[0] || '?').split('/').pop().slice(0, 40), model: false };
}

/** Processes holding at least BIG_MB, biggest first, from `ps -eo pid=,rss=,etimes=,args=` text. */
export function bigHolders(psText, minMB = BIG_MB) {
  const out = [];
  for (const line of String(psText || '').split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/);
    if (!m) continue;
    const mb = Math.round(Number(m[2]) / 1024);
    if (mb < minMB) continue;
    out.push({ pid: Number(m[1]), mb, upMin: Math.round(Number(m[3]) / 60), ...labelProcess(m[4]) });
  }
  return out.sort((a, b) => b.mb - a.mb);
}

const gb = (mb) => `${(mb / 1024).toFixed(1)} GB`;
const upFor = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);

/** The answer: { ok, needMB, availMB, totalMB, holders, words }. Plain words, no paths. */
export function judgeRoom({ mem, holders = [], needMB = NEED_MB }) {
  if (!mem) return { ok: false, needMB, availMB: null, totalMB: null, holders, words: "Couldn't read WSL's memory, so don't load a model yet." };
  const ok = mem.availMB >= needMB;
  const models = holders.filter((h) => h.model);
  let words = `WSL has ${gb(mem.availMB)} free of ${gb(mem.totalMB)}; this job needs ${gb(needMB)}.`;
  if (ok) words = `Room to go: ${words}`;
  else {
    words = `Not enough room: ${words}`;
    if (models.length) words += ` ${models.map((h) => `${h.name} (pid ${h.pid}, up ${upFor(h.upMin)}) holds ${gb(h.mb)}`).join('; ')}. Stop your own model server first, then check again.`;
    else words += ' No model server is holding it, so wait and check again rather than load on top.';
  }
  return { ok, needMB, availMB: mem.availMB, totalMB: mem.totalMB, holders, words };
}

/** For the system check: one plain sentence when free memory is low and a model server holds it, else null. */
export function roomAttention(r, lowMB = LOW_MB) {
  if (!r || r.availMB == null || r.availMB >= lowMB) return null;
  const models = (r.holders || []).filter((h) => h.model);
  if (!models.length) return `WSL is down to ${gb(r.availMB)} free memory.`;
  const top = models[0];
  return `WSL is down to ${gb(r.availMB)} free memory and ${top.name} has held ${gb(top.mb)} for ${upFor(top.upMin)}; stop it when its job is done, or WSL and the Oracle can freeze (12/10).`;
}

/** Reads the live numbers. Test hooks: WSL_ROOM_MEMINFO and WSL_ROOM_PS name files to read instead. */
export async function checkRoom({ needMB = NEED_MB } = {}) {
  let mem = null, holders = [];
  try { mem = parseMeminfo(fs.readFileSync(process.env.WSL_ROOM_MEMINFO || '/proc/meminfo', 'utf8')); } catch {}
  try {
    const ps = process.env.WSL_ROOM_PS ? fs.readFileSync(process.env.WSL_ROOM_PS, 'utf8')
      : (await run('ps', ['-eo', 'pid=,rss=,etimes=,args='], { encoding: 'utf8', timeout: 10000, maxBuffer: 4 * 1024 * 1024 })).stdout;
    holders = bigHolders(ps);
  } catch {}
  return judgeRoom({ mem, holders, needMB });
}
