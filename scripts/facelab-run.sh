#!/usr/bin/env bash
# Keeps the Face Lab (server/facelab.js: her Turbo voice, the keeper and the bridge to the OracleFace app) running
# alongside the Oracle from THIS checkout (12/3, so her presence face no longer depends on a hand-started process).
# scripts/run.sh starts it detached; only one runs per checkout (a lock), so a second Oracle window adds nothing.
#
# - If the lab dies it starts again (5 s, longer if it keeps dying within a minute, up to 5 minutes).
# - A lab already answering on its port (one started by hand) is left alone; this takes over when it is gone.
# - It outlives an Oracle restart (restart-when-idle, the watchdog), so her face doesn't close each time. When no
#   Oracle has answered for FACELAB_GRACE_S (120 s), or on TERM (run.sh does that on Ctrl+C or closing the window),
#   it stops the lab (which closes OracleFace itself) and exits.
# - ORACLE_FACE=0 (environment or .env): run.sh doesn't start it. FACELAB_FACE=0 passes through to the lab.
# Log: data/facelab/lab.log.   Stop by hand: bash -c '. scripts/run-lib.sh; facelab_stop'
cd "$(dirname "$0")/.." || exit 1
. scripts/run-lib.sh
mkdir -p data/facelab
LOCK=$(facelab_lock)
exec 9>>"$LOCK" || exit 1 # append: a second copy must not wipe the pid before it finds the lock held
flock -n 9 || exit 0 # one per checkout
: > "$LOCK"; echo $$ >&9

GRACE=${FACELAB_GRACE_S:-120}
EVERY=${FACELAB_CHECK_S:-5}
LOG=data/facelab/lab.log
port=$(oracle_port); labport=$(facelab_port)
say() { echo "$(date '+%F %T') [supervisor] $*" >> "$LOG"; }

lab='' stop=0 gone=0 delay=5 started=0
trap 'stop=1' INT TERM HUP
say "watching the Oracle on $port; the lab on $labport (pid $$)"
while [ "$stop" != 1 ]; do
  if oracle_answers "$port"; then gone=0; else gone=$((gone + EVERY)); fi
  if [ "$gone" -ge "$GRACE" ]; then say "no Oracle on $port for ${GRACE}s; stopping"; break; fi
  if [ -n "$lab" ] && ! kill -0 "$lab" 2>/dev/null; then
    wait "$lab" 2>/dev/null; code=$?; lab=''
    if [ $(( $(date +%s) - started )) -ge 60 ]; then delay=5; else delay=$(( delay * 2 > 300 ? 300 : delay * 2 )); fi
    say "the lab stopped (exit $code); starting it again in ${delay}s"
    for _ in $(seq "$delay"); do [ "$stop" = 1 ] && break; sleep 1; done
    continue
  fi
  if [ -z "$lab" ]; then
    if facelab_answers "$labport"; then
      : # another lab (started by hand) holds the port: leave it alone
    else
      say "starting the Face Lab"
      FACELAB_PORT="$labport" node server/facelab.js >> "$LOG" 2>&1 &
      lab=$!; started=$(date +%s)
    fi
  fi
  sleep "$EVERY" & wait $! # wait returns at once on TERM
done
if [ -n "$lab" ] && kill -0 "$lab" 2>/dev/null; then
  say "stopping the lab (pid $lab); it closes her face app"
  kill -TERM "$lab"
  for _ in $(seq 40); do kill -0 "$lab" 2>/dev/null || break; sleep 0.5; done # the lab gives itself 15 s
fi
say "stopped"
