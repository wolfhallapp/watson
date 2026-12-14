#!/bin/bash
# Horace 12/13: while he's at Riki's (Tue 12/15 after work until at least Fri 12/18) the Night Shift works day and night.
# start: write data/night-now (runs in the daytime too) and let pace mode use the daytime 5-hour window like the night.
# stop: put the daytime cap back. night-now ends on its own at Sat 12/19 6 AM Central.
[ "$(date +%Y)" = 2026 ] || exit 0
D=/mnt/c/Users/Owner/Documents/watson/data
case "$1" in
  start)
    echo "2026-12-19T12:00:00.000Z" > "$D/night-now"
    python3 - "$D/night-pace.json" <<'PY'
import json,sys
p=sys.argv[1]; j=json.load(open(p)); j.setdefault('pace',{})['dayCap']=0.95
j['awayWhy']='Horace 12/13: away at Riki\'s Tue 12/15-Fri 12/18, work in the daytime too (dayCap 0.95 until Sat 12/19 6 AM)'
json.dump(j,open(p,'w'))
PY
    ;;
  stop)
    python3 - "$D/night-pace.json" <<'PY'
import json,sys
p=sys.argv[1]; j=json.load(open(p)); j.get('pace',{}).pop('dayCap',None); j.pop('awayWhy',None)
if not j.get('pace'): j.pop('pace',None)
json.dump(j,open(p,'w'))
PY
    ;;
esac
echo "$(date -Is) away-riki $1" >> "$D/night-tidy.log"
