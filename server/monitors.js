// Horace's "time to sleep" (12/2): asks the dimmer on Windows (scripts/monitor-sleep.ps1) to black out the two desk
// monitors. The kitchen TV is never touched. The dimmer deletes the command file when it takes it, which is our proof.
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

export const GO_FILE = process.env.WATSON_MONITOR_GO || '/mnt/c/Users/Owner/AppData/Local/monitor-dim.go';

export async function dimMonitors({ file = GO_FILE, waitMs = 5000, stepMs = 200 } = {}) {
  fs.writeFileSync(file, 'sleep\n');
  for (let t = 0; t < waitMs; t += stepMs) {
    await sleep(stepMs);
    if (!fs.existsSync(file)) return true;
  }
  fs.rmSync(file, { force: true }); // never left behind to black the screens out later
  return false;
}
