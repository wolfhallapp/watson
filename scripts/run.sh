#!/usr/bin/env bash
# Runs Watson in the foreground (inside WSL). The Windows launcher calls this.
# If Watson crashes it starts again; Ctrl+C or closing the window stops it.
cd "$(dirname "$0")/.." || exit 1
# Load nvm so `node` is the version Claude Code uses.
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
mkdir -p data
# Pick up anything added on GitHub (knowledge files, fixes). Never blocks startup.
if git remote get-url origin >/dev/null 2>&1; then
  timeout 20 git pull --ff-only --quiet 2>&1 | tee -a data/server.log || echo "  (git pull skipped)" | tee -a data/server.log
fi
. scripts/run-lib.sh
# Her Face Lab starts with the Oracle and stays up across Oracle restarts; ORACLE_FACE=0 stops it (scripts/facelab-run.sh).
if [ "$(env_value ORACLE_FACE 1)" = 0 ]; then facelab_stop; else facelab_start; fi
stopping=0
trap 'stopping=1' INT TERM HUP
while true; do
  node server/index.js 2>&1 | tee -a data/server.log
  code=${PIPESTATUS[0]}
  [ "$stopping" = 1 ] && break
  if ! oracle_should_restart "$code"; then
    if [ "$code" = 78 ]; then echo "  Her core changed without Horace's re-sign, so the Oracle stays stopped. Re-sign it: node scripts/oracle-self-sign.mjs" | tee -a data/server.log; break; fi
    [ "$code" = 0 ] || [ "$code" = 130 ] || echo "  Another Oracle is already running on port $(oracle_port), so this window stops instead of restarting." | tee -a data/server.log
    break
  fi
  echo "  The Oracle stopped unexpectedly (exit $code). Restarting in 5 seconds..." | tee -a data/server.log
  sleep 5
done
# Ctrl+C or closing the window stops her Face Lab too (a restart's clean stop leaves it for the next window).
[ "$stopping" = 1 ] && facelab_stop
echo
read -r -t 600 -p "Watson stopped. Press Enter to close this window."
