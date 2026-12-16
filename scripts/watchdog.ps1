# Watson watchdog (2026-10-30): run every few minutes by a Windows scheduled task (scripts\install-watchdog.ps1).
# - Oracle answering: does nothing.
# - Oracle not answering and not running (its window was closed): starts it, the same way Watson.cmd does.
# - Oracle running but not answering for a minute (frozen): kills the frozen server so run.sh restarts it.
# Pause it by creating data\watchdog-off (delete the file to resume). Actions are logged to data\watchdog.log.
$root = Split-Path -Parent $PSScriptRoot
$data = Join-Path $root 'data'
$log = Join-Path $data 'watchdog.log'
if (Test-Path (Join-Path $data 'watchdog-off')) { exit 0 }

$port = 8787
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) {
  $p = Select-String -Path $envFile -Pattern '^WATSON_PORT=(\d+)' | Select-Object -First 1
  if ($p) { $port = [int]$p.Matches[0].Groups[1].Value }
}
function Test-Watson {
  try { (Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$port/" -TimeoutSec 8).StatusCode -eq 200 } catch { $false }
}
function Write-Log($msg) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg) }
. (Join-Path $PSScriptRoot 'watchdog-lib.ps1') # Get-WslPids: only numeric pids, never a wsl.exe error message (12/12)
$hang = Join-Path $data 'watchdog-wsl-hang' # when the current WSL hang began; logged once per hang (12/16)
function Close-Hang { $m = Stop-WslHang $hang; if ($m) { Write-Log $m } }

if (Test-Watson) { Close-Hang; exit 0 }
# Give a crash restart (run.sh waits 5 s) or a slow start a chance before acting.
Start-Sleep -Seconds 30
if (Test-Watson) { exit 0 }

$running = Get-WslPids (wsl.exe -e pgrep -f '^node server/index.js')
if ($running.Garbled) {
  # WSL answered with an error, not pids (12/5, 12/10): kill nothing, start nothing; the next check tries again.
  $m = Start-WslHang $hang $running.Text; if ($m) { Write-Log $m }
  exit 0
}
Close-Hang
if ($running.Pids.Count) {
  Start-Sleep -Seconds 30
  if (Test-Watson) { exit 0 }
  Write-Log "Oracle running (pid $($running.Pids -join ' ')) but not answering for a minute; killing it so it restarts."
  wsl.exe -e kill -9 @($running.Pids) | Out-Null
  exit 0
}
$runSh = Get-WslPids (wsl.exe -e pgrep -f 'scripts/run.sh')
if ($runSh.Garbled) { $m = Start-WslHang $hang $runSh.Text; if ($m) { Write-Log $m }; exit 0 }
if ($runSh.Pids.Count -and -not (Get-WslPids (wsl.exe -e pgrep -f '^node server/index.js')).Pids.Count) {
  # run.sh is between restarts (it waits 5 s after a crash); leave it to restart on its own next check.
  Start-Sleep -Seconds 10
  if (Test-Watson) { exit 0 }
}
Write-Log 'Oracle was down (no server running); starting it.'
& (Join-Path $PSScriptRoot 'start-watson.ps1') -NoBrowser -AtLogin | Out-Null
if (Test-Watson) { Write-Log 'Oracle is back up.' } else { Write-Log 'Start attempted, but the Oracle is still not answering.' }
