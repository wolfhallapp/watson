# Runtime audit, 2026-12-12 (about 11:30 AM CST), read-only

Nothing was stopped, killed, disabled or changed. This file is the only thing written.

## 1. Memory right now

**Windows (31.2 GB):** 8.6 GB free. 37.7 GB committed, so the page file is in use.

| Process group | MB | Notes |
|---|---|---|
| Memory Compression | 9,013 | Windows compresses pages when memory runs short. It holds the most memory of anything on the PC. Much of it is probably squeezed-out vmmemWSL and Chrome pages. |
| vmmemWSL | 3,739 | WSL working set |
| chrome (16 procs) | 1,874 | |
| claude desktop (12 procs) | 1,671 | 10 app processes from 12/10 10:38 PM and 12/11, plus 2 claude-code 2.1.345 sessions from 12/11 8:57 AM |
| msedgewebview2 (24) | 1,110 | belongs to other apps (Slack, Widgets, etc.) |
| svchost (87) | 913 | Windows |
| Slack (7) | 788 | started 12/11 8:03 PM |
| steam + steamwebhelper (8) | ~215 | **started at boot (12/10 1:00 AM)** |
| EpicGamesLauncher + EOS overlay (6) | ~165+ | **started 12/10 1:31 AM** |
| RobloxPlayerBeta | 163 | started 12/12 8:07 AM |
| SignalRgb | 166 | started at boot |
| NVIDIA Overlay (5) | 113 | |

**WSL (24 GB):** 4.4 GB used by programs, **12.8 GB buff/cache**, 9.4 GB free, 156 MB of swap used. The file cache has grown back to the 12 GB it was before the 12/6 cleanup. `autoMemoryReclaim=dropCache` only clears it once WSL goes idle, and the Oracle keeps WSL busy all the time. GPU: 1.5 of 12.2 GB VRAM in use, so no ComfyUI or voice server is holding the GPU.

| WSL process | RSS | Age | Status |
|---|---|---|---|
| `node server/index.js` (the Oracle) | 818 MB | 4 min (restarted 11:22, "fresh conversation, old one was 252K tokens") | needed. 818 MB only 4 minutes after starting is a lot, so watch whether it keeps growing. |
| Oracle's claude SDK session | 292 MB | 1 min | needed |
| `wrangler tail wolf-hall --search dnd` (bash, npm, sh, node x2, esbuild) | ~460 MB total | **14.5 h** (since Dec 11 ~9 PM) | **left over.** Its output, /tmp/dndtail.log, is 236 bytes and was last written at 01:49. It was started from the wh-dnd worktree. |
| `python3 -m http.server 8793` (cwd ~/wt/wh-dnd) | 25 MB | 15 h | probably left over from D&D night (it serves dnd-tv.html). Check before stopping it. |
| `comfy-mcp` x2 (pts/2, pts/3) | 71 MB each | 26 h | launched from Windows (Claude desktop MCP), one per desktop session. A duplicate, but small. |
| systemd, journald, rsyslog, etc. | small | | normal |

- **Claude processes:** 1 in WSL (the Oracle's SDK session, 1 min old) and 12 claude.exe on Windows (desktop app plus 2 Code sessions). There are no stale WSL claude processes, no zombies, and no duplicate Oracle servers.
- **cookvoice_serve.py and ComfyUI are not running.**
- **Listening ports:** 8787 (Oracle) and 8793 (http.server). DNS listeners are normal.
- **Startup files:** no crontab, and nothing starts from ~/.bashrc or ~/.profile.
- **systemd timers:** stock Ubuntu ones (apt-daily, apt-daily-upgrade, motd-news, man-db, logrotate, ubuntu-insights collect/upload, dpkg backup). All are light.
- **.wslconfig:** `memory=24700MB`, `maxCrashDumpCount=-1`, `[experimental] autoMemoryReclaim=dropCache`. There is no `swap=` line, so swap uses the default, which is 7 GB.

## 2. Windows startup and scheduled tasks

**Startup (HKCU Run):** OneDrive (disabled in StartupApproved), SignalRgb, **Steam, Roblox, Epic**, and GoogleDriveFS (listed 3 times in Win32_StartupCommand). There are also Startup-folder shortcuts for "Watson" and "Monitor dimmer", plus SteelSeries GG.

**Finding:** the 12/6 memory note says Steam, Epic and Roblox were set "off" in StartupApproved. **Those flags are gone:** StartupApproved\Run now holds only OneDrive (disabled) and an Edge auto-launch entry. At the 12/10 1:00 AM boot, Steam and Epic started on their own. The apps probably re-registered themselves when they updated.

**Non-Microsoft scheduled tasks:**

| Task | When | Notes |
|---|---|---|
| Watson watchdog | every 3 min | Health-checks :8787. Last run OK. **Bug:** on 12/10 08:50, a `wsl.exe` error message ("connection attempt failed... 0x8007274c") was read in as the "pid" and passed to `kill -9`. It was harmless that time, but the script does not check that the pid is numeric. |
| Watson Roku wake-up | daily **6:00 AM** (not 7 AM) | Logs "Waking Big Daddy's TV" every day. Last result is 0x41306 (task was terminated), so the script probably hangs and Task Scheduler kills it. Not urgent. |
| OneDrive Reporting / Standalone Update / Startup | daily, at logon | OneDrive's own startup is disabled, but its tasks still run |
| NVIDIA App SelfUpdate | on an event | |
| SoftLanding x3 | Windows tips | |

## 3. The Oracle's own schedule (server/routines.js, plus timers in index.js)

The tick runs every 60 s. AI routines run **one at a time** and wait while *any* agent is busy.

| Time (Central) | Routine | Kind |
|---|---|---|
| every 3 min, **all day and night** | nightShift (Night Shift) | AI, fresh session, with a usage guard |
| 6:00 (Tue 2:45) | systemState (daily system check) | code |
| 6:00, 18:30 | churchFeed | code |
| 6:00 | Roku wake (Windows task) | script |
| 6:40 (Tue 3:15) | morningBriefing | AI (routine agent) |
| 7:00 (Tue 3:30), 20:00 | casinoOfferScan (Persephone) | AI, retries up to 8 times |
| 7:15 | nightTidy | code |
| Mon 8:00 | classPrep (Trinity) | AI |
| 16:10 | schoolAttendance | AI, with a guard |
| 18:00 | signinWatch | code |
| 20:00 | eveningNote | code |
| 20:00 | sermonNotes (Trinity) | AI |
| 20:30 | churchDigest (Trinity) | AI |
| 21:00 | readingPlan (Trinity) | AI |
| 21:00 | eveningJournal | code |
| 4:00, 22:30 | readingPlanUpload | code |
| Fri 0:20 | weeklyLedger | AI |
| Sat 23:00 | weeklyTrends | code |
| Sun 1:00 | appWalk | AI |

**Background pollers:**

| Poller | Interval | Calls per day |
|---|---|---|
| cookVoice | **every 3 s** (polls the worker for TTS jobs) | ~28,800 |
| Workshop helper | every 30 s, with 4 sub-tasks (pending, radar, accountant, Taylor-Trinity) | ~11,500 worker/Notion calls |
| reminder loop | every 15 s | local only |
| face bridge | every 4 s | local |
| heartbeat | every 5 min | |
| notion-backup check | every 10 min | |
| uptime watch | every 15 min | |
| nightboard | every 15 min | |
| Morpheus photo watcher | every 30 min (guard every 5 min) | |
| Persephone books | every 6 h | |
| Blink prune | daily | |

### Overlaps and problems
1. **Pace mode makes the Night Shift run 24/7, and it delays the morning briefing.** `data/night-pace.json` has been `on` since 11/23, so `forceUntil` is always "now plus 1 hour". `data/night-now` and `night-push.json` both expired on 11/24 but are still on disk. Because the shift runs back to back, the 6:40 briefing waits until no agent is busy:
   - 12/12: the briefing started right after the 7:43 AM night task, about 1 h late.
   - 12/11: it started after the 8:30 AM night task, about **1 h 50 min late**.
   - The 7 AM casino scan then queues behind the briefing.
   - Daytime run counts (from the log): 47 on 12/8, 72 on 12/9 and 27 on 12/11. Each run is a fresh Opus session, so the shift spends daytime CPU and usage and competes with Horace.
2. **6:00 AM pile-up:** systemState, churchFeed and the Roku wake all start at 6:00. They are code-only and light, so this is fine.
3. **cookVoice polls every 3 s all day**, even though the cook voice is rarely used. That is about 29k worker requests a day just for it, roughly 40k a day when Workshop is included. The Workers free plan allows 100k a day.
4. **No real duplicate jobs.** churchFeed runs twice a day and readingPlanUpload twice, but both are on purpose and code-only.

## 4. Logs and data that grow without limit

| File | Size | Notes |
|---|---|---|
| `watson/data/server.log` | **40 MB, 1.19 M lines** | `run.sh` appends with `tee -a` and there is no rotation. About 79k "stopped unexpectedly", 23k "node: command not found" and 108k EADDRINUSE lines come from the restart loop around 11/29–12/2 (exit 139/127). That is about 48k lines in one burst. |
| `data/night-history.jsonl` | 6.5 MB, 12.4k lines | no rotation |
| `data/voice-log.jsonl` | 1.6 MB, plus `.1` at 2.0 MB | already rotates at about 2 MB |
| `data/history.jsonl`, `usage-log.jsonl` | ~1.1 MB each | grow slowly |
| `data/night-reports/` | 205 MB, 563 entries | mostly screenshots, e.g. 2026-12-08-girls is 14 MB |
| `data/tv-sandbox/` | **11 GB** (craft 6.7 GB, lh-design 4.1 GB) | disk only, not memory |
| `data/commercials/` | 2.0 GB | disk |
| `watchdog.log` | 12 KB | fine |

**Transcripts:**
- `~/.claude` is 2.1 GB, almost all in projects/. There are 2,144 jsonl files: 1,273 top-level transcripts totalling **1.6 GB**, and the rest are subagent files. 9 files are over 10 MB, the biggest 16–18 MB. The wolf-hall-app project alone is 1.9 GB with 1,774 files. The oldest are from 11/2026, so the default 30-day cleanup is working (`cleanupPeriodDays` is not set).
- `/mnt/c/Users/Owner/.claude/projects` is **3.0 GB** with 197 transcripts.
- `search_past_conversations` (server/knowledge.js `searchSessions`) streams **every top-level transcript in both folders**, newest first, and stops once it has `limit` hits. A query with few or no hits reads about 4.6 GB, much of it across the slow /mnt/c 9P bridge. It also runs a second full pass with tool output when the first finds nothing. That is why rare searches are slow.

**Git clutter:** 192 folders in ~/night, 149 worktrees and 742 `oracle/*` branches. Every `git` call in the repo pays for this a little. One branch ref is broken (`oracle/night-2026-11-29-wslatest`), and the log repeats a warning about it.

## 5. Suggestions

| # | Suggestion | Saves | Risk |
|---|---|---|---|
| 1 | Stop the leftover `wrangler tail ... --search dnd` group (pids 2364996, 2365132, 2365144, 2365145, 2365152, 2400114) | ~460 MB of WSL memory | **safe** (a debug tail; output idle since 01:49) |
| 2 | Stop `python3 -m http.server 8793` in ~/wt/wh-dnd once D&D night is over | 25 MB | **check first** (the D&D TV page may still use it) |
| 3 | Drop the WSL page cache now (`wsl.exe -u root -e sh -c "sync; echo 3 > /proc/sys/vm/drop_caches"`), the same thing as on 12/6 | Lets Windows reclaim up to 12 GB and shrinks Memory Compression | **safe** |
| 4 | Turn Steam, Epic and Roblox off again in Task Manager > Startup. The 12/6 flags are gone. Consider SignalRgb and SteelSeries GG too. | ~500 MB at boot, faster boot | **Horace decides** (the kids use Roblox) |
| 5 | End pace mode, or limit it to night hours: delete or set `on:false` in `data/night-pace.json`, or make morningBriefing and casinoOfferScan run ahead of nightShift. Also delete the expired `night-now` and `night-push.json`. | Briefing back on time at 6:40, less daytime CPU and usage | **Horace decides** (he asked for pace mode on 11/23) |
| 6 | Slow cookVoice polling to 15–30 s, or only poll while Cook mode is open | ~25k worker calls a day, small CPU | **check first** (Cook-mode lines would arrive a few seconds later) |
| 7 | Rotate `server.log` (e.g. keep 5 MB plus one old file in run.sh, like voice-log does) and archive the current 40 MB file | disk, and faster log greps | **safe** |
| 8 | Rotate `night-history.jsonl` the same way | small | **safe** |
| 9 | Make `searchSessions` skip transcripts older than N days, or read the WSL folder before /mnt/c, or keep a small index. Optionally set `cleanupPeriodDays` lower (e.g. 21). | Much faster rare searches | **check first** (older history would no longer be searchable) |
| 10 | Prune merged `oracle/night-*` branches and old worktrees, and fix or delete the broken ref `oracle/night-2026-11-29-wslatest` | faster git, cleaner log | **Horace decides** (branch deletion waits on him, per memory) |
| 11 | Watchdog: check that the pgrep output is numeric before `kill -9` | prevents a bad kill | **safe** (code fix) |
| 12 | Roku wake: find out why the task ends "terminated" (0x41306), e.g. add a timeout or exit. Also note it runs at 6:00, not 7:00. | tidiness | **check first** |
| 13 | Move `data/tv-sandbox` (11 GB) and `commercials` (2 GB) renders that are no longer needed to archive or delete | 13 GB of disk | **Horace decides** |
| 14 | Claude desktop: 12 processes and 1.7 GB, two Code sessions open since 12/11. Close unused sessions when done. | ~250 MB+ | **Horace decides** (never close them for him) |
| 15 | Watch the Oracle's RSS (818 MB at 4 min). If it climbs past ~1.5 GB, look for a leak. | | **check first** |
