// Blink cameras for the Oracle (stage 2, Horace 12/1/2026: 1B 2C 3B 4A 5A). Runs scripts/blink/blink_ctl.py in its own
// venv (~/blink-venv, the unofficial blinkpy). It uses the saved sign-in token and never has a password.
//  - Status for every camera; pictures from the outdoor cameras only; arm/disarm covers the whole system at once.
//  - A disarm waits for Horace's yes (server/approvals.js), even in trust mode. Unattended routines get status only.
//  - Pictures stay on this PC (data/blink/snapshots), reach only his Oracle screens, and delete after 7 days. They are
//    never sent to Claude, Wolf Hall, the TV or another person's screen. (Live video on the TV is server/blink-live.js.)
//  - Each kind of request at most once a minute: Blink can suspend accounts for unusual traffic.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ROOT, DATA_DIR } from './config.js';

export const SNAP_DIR = path.join(DATA_DIR, 'blink', 'snapshots');
export const SNAP_DAYS = 7;
export const GAP_MS = 60000;
const PY = path.join(os.homedir(), 'blink-venv', 'bin', 'python');
const CTL = path.join(ROOT, 'scripts', 'blink', 'blink_ctl.py');
const SNAP_NAME = /^[a-z0-9-]{3,80}\.jpg$/;

function runCtl(args) {
  const env = { ...process.env, BLINK_AUTH_FILE: path.join(DATA_DIR, 'blink-auth.json') };
  return new Promise((resolve) => {
    execFile(PY, [CTL, ...args], { timeout: 150000, maxBuffer: 1024 * 1024, env }, (err, stdout) => {
      try { resolve(JSON.parse(String(stdout).trim().split('\n').pop())); } catch {
        resolve({ ok: false, error: err?.killed ? 'Blink took too long. Check the Blink app.' : err?.code === 'ENOENT' ? 'The Blink helper is not installed on this PC.' : 'The Blink helper gave no answer.' });
      }
    });
  });
}

/** Deletes pictures older than 7 days. Returns how many. */
export function pruneSnapshots(now = Date.now(), dir = SNAP_DIR) {
  let n = 0, names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  for (const f of names) {
    if (!SNAP_NAME.test(f)) continue;
    try { const p = path.join(dir, f); if (now - fs.statSync(p).mtimeMs > SNAP_DAYS * 864e5) { fs.unlinkSync(p); n++; } } catch {}
  }
  return n;
}

/** The file behind a picture name, or null (plain names only, inside the folder). */
export function snapshotFile(name, dir = SNAP_DIR) {
  if (!SNAP_NAME.test(String(name))) return null;
  const p = path.join(dir, name);
  try { return fs.statSync(p).isFile() ? p : null; } catch { return null; }
}

/** One Blink helper per Oracle. run, now and dir are swapped in tests. */
export function makeBlink({ run = runCtl, now = Date.now, dir = SNAP_DIR } = {}) {
  let status = null, statusAt = 0, busy = false;
  const last = {};
  const contact = async (kind, args) => {
    if (busy) return { ok: false, error: 'Blink is already busy with another request.' };
    const left = kind in last ? last[kind] + GAP_MS - now() : 0;
    if (left > 0) return { ok: false, error: `Blink was just asked that. Try again in ${Math.ceil(left / 1000)} seconds.` };
    busy = true;
    try { return await run(args); } finally { busy = false; last[kind] = now(); }
  };
  return {
    async status() {
      if (status && now() - statusAt < GAP_MS) return { ...status, cached: true };
      const r = await contact('status', ['status']);
      if (r.ok) { status = r; statusAt = now(); }
      return r;
    },
    async arm(want) {
      const r = await contact('change', [want ? 'arm' : 'disarm']);
      // The kept status is from before the change.
      if (status && typeof r.armed === 'boolean') status = { ...status, systems: status.systems.map((s) => ({ ...s, armed: r.armed })) };
      else if (!/busy|just asked/.test(r.error || '')) status = null;
      return r;
    },
    async snapshot(name) {
      pruneSnapshots(now(), dir);
      const slug = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'camera';
      const file = `${slug}-${now()}.jpg`;
      const r = await contact('snapshot', ['snapshot', String(name || '').slice(0, 80), path.join(dir, file)]);
      return r.ok ? { ...r, file } : r;
    },
  };
}
export const blink = makeBlink();

const onOff = (v, a, b) => (v === true ? a : v === false ? b : 'unknown');
export function statusText(r) {
  if (!r.ok) return r.error;
  const lines = r.systems.map((s) => `System ${s.name}: ${onOff(s.armed, 'armed', 'disarmed')}`);
  for (const h of r.hubs) lines.push(`Hub ${h.name}: ${h.status}`);
  for (const c of r.cameras) lines.push(`${c.where} ${c.name}: ${onOff(c.online, 'online', 'OFFLINE')}, motion ${onOff(c.motion, 'on', 'off')}${c.battery ? `, battery ${c.battery}` : ''}`);
  return lines.join('\n');
}

/** Cleans up on start and once a day, so pictures go even if no new one is taken. */
export function startBlinkPrune() {
  pruneSnapshots();
  const t = setInterval(() => pruneSnapshots(), 864e5);
  t.unref?.();
  return t;
}
