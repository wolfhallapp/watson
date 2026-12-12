# Helpers for scripts/run.sh (sourced; kept apart so tests/run-sh.test.js can run them).

# Keeps a log under $2 bytes (default 5 MB): a bigger one becomes <log>.1, replacing the old .1, so one old copy is
# kept (as data/voice-log.jsonl does). Called at each start, before anything opens the log (12/12: server.log had
# grown to 40 MB, never rotated).
rotate_log() {
  local f="$1" max="${2:-5000000}" size
  [ -f "$f" ] || return 0
  size=$(stat -c %s "$f" 2>/dev/null || echo 0)
  if [ "$size" -gt "$max" ]; then mv -f "$f" "$f.1"; fi
  return 0
}

# The port the server listens on: WATSON_PORT from the environment, then .env, then 8787 (as server/config.js).
oracle_port() {
  local p="${WATSON_PORT:-}"
  [ -z "$p" ] && [ -f .env ] && p=$(sed -n 's/^WATSON_PORT=\([0-9][0-9]*\).*/\1/p' .env | head -n 1)
  echo "${p:-8787}"
}

# True when an Oracle already answers on the port (the same check as scripts/watchdog.ps1).
oracle_answers() {
  [ "$(curl -s -o /dev/null --max-time 5 -w '%{http_code}' "http://127.0.0.1:$1/" 2>/dev/null)" = 200 ]
}

# After the server exits with $1: restart it? Not after a clean stop or Ctrl+C, and not when another
# Oracle already holds the port (this window is a duplicate: before 2026-11-26 it crashed with
# EADDRINUSE and restarted every 5 seconds forever, 54,165 times in data/server.log).
# Exit 78: her core (data/oracle-self/core.md) changed without Horace's re-sign; restarting can't fix that (12/3).
oracle_should_restart() {
  [ "$1" = 0 ] || [ "$1" = 130 ] || [ "$1" = 78 ] && return 1
  oracle_answers "$(oracle_port)" && return 1
  return 0
}

# ── Her Face Lab (12/3): scripts/facelab-run.sh keeps server/facelab.js running beside the Oracle ──

# A setting from the environment, then .env, then the default ($2).
env_value() {
  local v
  v=$(printenv "$1")
  [ -z "$v" ] && [ -f .env ] && v=$(sed -n "s/^$1=\([^#[:space:]]*\).*/\1/p" .env | head -n 1)
  echo "${v:-$2}"
}
facelab_port() { env_value FACELAB_PORT 8790; }

# True when anything answers HTTP on the lab's port (it says 404 to a bare GET; 000 means nothing is there).
facelab_answers() {
  local c
  c=$(curl -s -o /dev/null --max-time 3 -w '%{http_code}' "http://127.0.0.1:$1/" 2>/dev/null)
  [ -n "$c" ] && [ "$c" != 000 ]
}

# The supervisor's lock (and pid) file, one per checkout folder; kept off /mnt/c, where flock isn't reliable.
facelab_lock() {
  echo "${XDG_RUNTIME_DIR:-/tmp}/oracle-facelab-$(pwd -P | cksum | cut -d' ' -f1).lock"
}

# Starts the supervisor detached (it outlives this window across an Oracle restart). ORACLE_FACE=0: not at all.
facelab_start() {
  [ "$(env_value ORACLE_FACE 1)" = 0 ] && return 0
  [ -f server/facelab.js ] && [ -f scripts/facelab-run.sh ] || return 0
  setsid bash scripts/facelab-run.sh </dev/null >/dev/null 2>&1 &
}

# Stops this checkout's supervisor, which stops the lab (and so her face app). Waits up to 25 s.
facelab_stop() {
  local f p
  f=$(facelab_lock)
  p=$(cat "$f" 2>/dev/null | head -n 1)
  [ -n "$p" ] && grep -q facelab-run.sh "/proc/$p/cmdline" 2>/dev/null || return 0
  kill -TERM "$p" 2>/dev/null
  for _ in $(seq 50); do kill -0 "$p" 2>/dev/null || return 0; sleep 0.5; done
}
