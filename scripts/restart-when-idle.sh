#!/usr/bin/env bash
# Waits until nothing is busy (up to 30 minutes), then restarts Watson so code changes take effect.
# Usage (in WSL): bash scripts/restart-when-idle.sh
# 12/15 (Night Shift): "nothing is busy" is the same check as restart-when-all-idle.sh (all_idle: every live agent, the
# Line and its hub, the Workshop Helper), twice in a row, not only the Oracle: on 12/14 at 10:50 a restart cut Morpheus
# off mid-answer on Horace's phone. And PowerShell by its full Windows path: WSL's PATH may not have powershell.exe.
cd "$(dirname "$0")/.." || exit 1
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
. scripts/restart-when-all-idle.sh # sourced: all_idle and server_pid only (this folder's server, never another checkout's)
PS_EXE=${PS_EXE:-/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe}
idle=0
for _ in $(seq 120); do
  if all_idle; then idle=$((idle + 1)); else idle=0; fi
  [ "$idle" -ge 2 ] && break
  sleep 15
done
if [ "$idle" -lt 2 ]; then echo "Still busy after 30 minutes; not restarting."; node scripts/busy-all.mjs 2>/dev/null | grep -v ': idle$'; exit 1; fi
pid=$(server_pid)
[ -n "$pid" ] || { echo "No Oracle is running from $(pwd -P); not restarting."; exit 1; }
echo "$(date '+%H:%M:%S') all idle; restarting the Oracle (pid $pid)"
kill "$pid"
for _ in $(seq 20); do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
if [ -x "$PS_EXE" ]; then
  "$PS_EXE" -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w scripts/start-watson.ps1)" -NoBrowser
elif command -v powershell.exe >/dev/null 2>&1; then
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w scripts/start-watson.ps1)" -NoBrowser
else
  echo "No PowerShell found from WSL; start the Oracle with scripts/start-watson.ps1 on Windows."
fi
sleep 3
node scripts/status.mjs | head -1
