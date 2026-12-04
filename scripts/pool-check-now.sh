#!/usr/bin/env bash
# Start Keymaster's Pool check (the desktop app's scheduled task "pool-check") right now, from WSL.
# Horace 12/4/2026: "I need you to be able to start the scheduled run yourself from here."
# Runs the task's own SKILL.md, word for word, in a headless Claude session with Claude in Chrome.
# Usage: bash scripts/pool-check-now.sh [suffix]   (report name YYYY-MM-DD-<suffix>.md; default am2/pm2 by the clock)
set -euo pipefail
SKILL=/mnt/c/Users/Owner/.claude/scheduled-tasks/pool-check/SKILL.md
OUT=/mnt/c/Users/Owner/Documents/watson/data/pool-check
LOG="$OUT/run-now.log"
[ -f "$SKILL" ] || { echo "pool-check SKILL.md not found at $SKILL" >&2; exit 1; }

hour=$(TZ=America/Chicago date +%H)
suffix=${1:-$([ "$hour" -lt 12 ] && echo am2 || echo pm2)}
today=$(TZ=America/Chicago date +%F)
now=$(TZ=America/Chicago date '+%-I:%M %p')

# The task body without its frontmatter.
body=$(awk 'BEGIN{n=0} /^---$/ && n<2 {n++; next} n>=2' "$SKILL")

prompt="[Started on demand by the Oracle at Horace's request, $today $now Central. This is the scheduled pool-check task, run now.]
Notes for this run (they don't change any rule below):
- You are running inside WSL, not Windows. Paths: C:\\Users\\Owner\\... is /mnt/c/Users/Owner/... . Run the curl commands directly in bash from ~/projects/wolf-hall-app (no 'wsl -e').
- Write the report as $OUT/$today-$suffix.md (Windows: C:\\Users\\Owner\\Documents\\watson\\data\\pool-check\\$today-$suffix.md).
- Horace says he just signed in to Bank of America. If it still shows a sign-in page, follow the sign-in rule as written.
- If the Crew Board db tools are not available in this session, don't write cards: list each card you would have written (path, title, ask, numbers) under a heading 'Cards to write' at the end of the report, and the Oracle will post them.

$body"

cd /mnt/c/Users/Owner/Documents/crew/keymaster
echo "=== $(date -Is) pool-check-now ($suffix) ===" >> "$LOG"
claude -p "$prompt" --chrome \
  --allowedTools "mcp__claude-in-chrome__*" "mcp__Claude_in_Chrome__*" "mcp__claude-artifacts__*" ToolSearch Read Write Edit Glob Grep WebSearch WebFetch \
    "Bash(curl:*)" "Bash(cat:*)" "Bash(cd:*)" "Bash(ls:*)" "Bash(date:*)" "Bash(TZ=*)" \
  --add-dir /mnt/c/Users/Owner/Documents/watson/data/pool-check --add-dir /home/horacehall/projects/wolf-hall-app \
  >> "$LOG" 2>&1
echo "=== $(date -Is) exit $? ===" >> "$LOG"
