// Is there room in WSL's memory to load a model? Run it before any GPU or model job (ComfyUI, Chatterbox, Wan...).
// Usage (in WSL):  node scripts/wsl-room.mjs [--need 8] [--json]
// --need is in GB (default 8, the 12/10 rule). Exit 0 = room to go, 1 = not enough (it names who holds the memory).
// Read-only: it never stops anything. See server/wsl-room.js.
import { checkRoom, NEED_MB } from '../server/wsl-room.js';

const argv = process.argv.slice(2);
const i = argv.indexOf('--need');
const needGB = i >= 0 ? Number(argv[i + 1]) : NEED_MB / 1024;
if (!Number.isFinite(needGB) || needGB <= 0 || needGB > 64) { console.error('--need takes a number of GB between 0 and 64, like --need 8'); process.exit(2); }
const r = await checkRoom({ needMB: Math.round(needGB * 1024) });
if (argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
else {
  console.log(r.words);
  for (const h of r.holders.slice(0, 6)) console.log(`  ${(h.mb / 1024).toFixed(1).padStart(5)} GB  pid ${h.pid}  ${h.name}`);
}
process.exit(r.ok ? 0 : 1);
