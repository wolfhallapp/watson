// Live outdoor video on the house TV (Horace 12/2/2026): 20 seconds at a time, mixed in with the slides and commercials,
// Driveway and Backyard only, taking turns, no sound. scripts/blink/blink_live.py gets it from Blink and this passes it
// straight to the TV page. Nothing is saved.
//  - Each start wakes a battery camera, so there is at most one every EVERY_MS for the whole house, even after a failure,
//    and none once Horace says it's time to sleep (server/monitors.js).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, DATA_DIR } from './config.js';
import { sleeping } from './monitors.js';

export const LIVE_CAMERAS = ['Driveway', 'Backyard'];
export const EVERY_MS = 30 * 60000;
const MAX_MS = 90000; // the helper stops itself long before this
const PY = path.join(os.homedir(), 'blink-venv', 'bin', 'python');
const SCRIPT = path.join(ROOT, 'scripts', 'blink', 'blink_live.py');
const AUTH_FILE = path.join(DATA_DIR, 'blink-auth.json');

function startHelper(camera) {
  return spawn(PY, [SCRIPT, camera], { env: { ...process.env, BLINK_AUTH_FILE: AUTH_FILE }, stdio: ['ignore', 'pipe', 'ignore'] });
}

/** run, now and ready are swapped in tests. */
export function makeLive({ run = startHelper, now = Date.now, ready = () => fs.existsSync(AUTH_FILE), asleep = sleeping, every = EVERY_MS, cameras = LIVE_CAMERAS } = {}) {
  let last = -Infinity, turn = 0, child = null;
  const due = () => (!child && ready() && !asleep() && now() - last >= every ? cameras[turn % cameras.length] : null);
  return {
    /** The camera whose turn it is, or null when it's too soon. */
    due,
    /** Streams the next camera to res, or answers 409 when it's too soon. */
    stream(res, headers = {}) {
      const camera = due();
      if (!camera) { res.writeHead(409, headers).end('not now'); return; }
      last = now(); turn++;
      const c = child = run(camera);
      let sent = false, over = false;
      const timer = setTimeout(() => c.kill('SIGKILL'), MAX_MS); timer.unref?.();
      const finish = () => {
        if (over) return; over = true;
        clearTimeout(timer); if (child === c) child = null;
        if (!sent) { if (!res.headersSent) res.writeHead(502, headers); }
        res.end();
      };
      c.stdout.on('data', (d) => {
        if (!sent) { sent = true; res.writeHead(200, { ...headers, 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' }); }
        res.write(d);
      });
      c.on('error', finish);
      c.on('close', finish);
      res.on('close', () => { if (!over) c.kill('SIGTERM'); }); // the TV page went away: tell Blink it's over
    },
  };
}
export const blinkLive = makeLive();
