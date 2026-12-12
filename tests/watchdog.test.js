// The watchdog (12/12): on 12/5 and 12/10 wsl.exe printed an error instead of pgrep's pids, and the watchdog
// passed the error's words to kill -9. Get-WslPids (scripts/watchdog-lib.ps1) keeps only whole-number pids and
// flags anything else, so the watchdog kills and starts nothing when WSL itself did not answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const lib = new URL('../scripts/watchdog-lib.ps1', import.meta.url).pathname;
const dog = fs.readFileSync(new URL('../scripts/watchdog.ps1', import.meta.url), 'utf8');
let ps = null;
try { execFileSync('powershell.exe', ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore', timeout: 30000 }); ps = 'powershell.exe'; } catch { /* not on Windows/WSL */ }
const winPath = (p) => execFileSync('wslpath', ['-w', p], { encoding: 'utf8' }).trim();

function pidsOf(lines) {
  const arr = lines.map((l) => `'${l.replace(/'/g, "''")}'`).join(',');
  const out = execFileSync(ps, ['-NoProfile', '-Command',
    `. '${winPath(lib)}'; $r = Get-WslPids @(${arr}); ConvertTo-Json -Compress @{ p = @($r.Pids); g = $r.Garbled }`],
  { encoding: 'utf8', timeout: 60000 });
  return JSON.parse(out.trim());
}

test('watchdog: only numeric pids reach kill -9; a wsl.exe error message is not a pid', { skip: !ps && 'no powershell.exe' }, () => {
  assert.deepEqual(pidsOf(['1234']), { p: ['1234'], g: false });
  assert.deepEqual(pidsOf(['1234', '5678']), { p: ['1234', '5678'], g: false });
  assert.deepEqual(pidsOf([]), { p: [], g: false }, 'nothing running');
  // the real 12/10 08:50 output
  const err = pidsOf(['A connection attempt failed because the connected party did not properly respond after a period of time, or established connection failed because connected host has failed to respond.', 'Error code: Wsl/Service/0x8007274c']);
  assert.deepEqual(err, { p: [], g: true });
  assert.deepEqual(pidsOf(['Catastrophic failure', 'Error code: Wsl/Service/E_UNEXPECTED']), { p: [], g: true });
  assert.equal(pidsOf(['1234', 'Error 5678']).g, true, 'a pid mixed with an error: still garbled, kill nothing');
  assert.equal(pidsOf(['1']).g, true, 'pid 1 (init) is never killed');
});

test('watchdog.ps1 kills only Get-WslPids pids and backs off when WSL is garbled', () => {
  assert.match(dog, /\. \(Join-Path \$PSScriptRoot 'watchdog-lib\.ps1'\)/);
  assert.match(dog, /\$running = Get-WslPids \(wsl\.exe -e pgrep -f '\^node server\/index\.js'\)/);
  assert.match(dog, /if \(\$running\.Garbled\) \{[\s\S]*?exit 0/);
  assert.match(dog, /wsl\.exe -e kill -9 @\(\$running\.Pids\)/);
  assert.doesNotMatch(dog, /kill -9 \$running\.Trim\(\)/, 'the old raw-text kill is gone');
  assert.ok(dog.indexOf('$running.Garbled') < dog.indexOf('kill -9'), 'the check comes before the kill');
});
