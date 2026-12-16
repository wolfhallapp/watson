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

// 12/16: during a hang every check logged the same "WSL did not answer cleanly" line. Now it is logged once when
// the hang starts and once when WSL answers again, with how long it lasted.
test('watchdog: a WSL hang is logged once at the start and once at the end', { skip: !ps && 'no powershell.exe' }, () => {
  const dir = fs.mkdtempSync('/tmp/wslhang-');
  const marker = winPath(dir) + '\\watchdog-wsl-hang';
  const out = execFileSync(ps, ['-NoProfile', '-Command', `. '${winPath(lib)}'
    $t0 = [datetime]'2026-12-10T08:50:00'
    $a = Start-WslHang '${marker}' 'Error code: Wsl/Service/0x8007274c' $t0
    $b = Start-WslHang '${marker}' 'Error code: Wsl/Service/0x8007274c' $t0.AddMinutes(5)
    $c = Stop-WslHang '${marker}' $t0.AddMinutes(12)
    $d = Stop-WslHang '${marker}' $t0.AddMinutes(17)
    ConvertTo-Json -Compress @{ a = "$a"; b = ($null -eq $b); c = "$c"; d = ($null -eq $d); left = (Test-Path '${marker}') }`],
  { encoding: 'utf8', timeout: 60000 });
  const r = JSON.parse(out.trim());
  fs.rmSync(dir, { recursive: true, force: true });
  assert.match(r.a, /WSL did not answer cleanly .*0x8007274c.*once per hang/, 'first check of a hang is logged');
  assert.equal(r.b, true, 'later checks in the same hang log nothing');
  assert.equal(r.c, 'WSL is answering again (the hang lasted about 12 min).');
  assert.equal(r.d, true, 'nothing more once it is over');
  assert.equal(r.left, false, 'the marker is cleared');
});

test('watchdog.ps1 uses the once-per-hang log and clears it when WSL or the Oracle answers', () => {
  assert.equal((dog.match(/Start-WslHang \$hang/g) || []).length, 2, 'both garbled checks go through Start-WslHang');
  assert.doesNotMatch(dog, /Write-Log "WSL did not answer cleanly/, 'no raw per-check hang line left');
  assert.match(dog, /if \(Test-Watson\) \{ Close-Hang; exit 0 \}/);
  assert.ok(dog.indexOf('Close-Hang\nif') > dog.indexOf('$running.Garbled'), 'cleared after pgrep answers cleanly');
});
