// Horace's "time to sleep" (12/2): asks the dimmer on Windows (scripts/monitor-sleep.ps1) to black out the two desk
// monitors. The kitchen TV is never touched. The dimmer deletes the command file when it takes it, which is our proof.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const GO_FILE = process.env.WATSON_MONITOR_GO || '/mnt/c/Users/Owner/AppData/Local/monitor-dim.go';

/** "Time to sleep" also rests the TV's live cameras (batteries, Horace 12/2): while the monitors are dark, and when it was
 *  said from 8 PM to 6 AM, until 6 AM even if something wakes the monitors. The dimmer writes both files. */
export function sleeping({ dir = path.dirname(GO_FILE), now = Date.now } = {}) {
  if (fs.existsSync(path.join(dir, 'monitor-dim.json'))) return true;
  let at; try { at = fs.statSync(path.join(dir, 'monitor-sleep.at')).mtimeMs; } catch { return false; }
  const six = new Date(at); six.setHours(6, 0, 0, 0);
  if (six.getTime() <= at) six.setDate(six.getDate() + 1);
  return six.getTime() - at <= 10 * 3600000 && now() < six.getTime();
}

export async function dimMonitors({ file = GO_FILE, waitMs = 5000, stepMs = 200 } = {}) {
  fs.writeFileSync(file, 'sleep\n');
  for (let t = 0; t < waitMs; t += stepMs) {
    await sleep(stepMs);
    if (!fs.existsSync(file)) return true;
  }
  fs.rmSync(file, { force: true }); // never left behind to black the screens out later
  return false;
}
