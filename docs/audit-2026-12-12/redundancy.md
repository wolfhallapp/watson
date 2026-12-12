# Redundancy audit, 2026-12-12 (read-only)

Scope: the Oracle (`Documents/watson`), the crew (`Documents/crew`), the Wolf Hall app (`~/projects/wolf-hall-app`), and every Claude Code memory folder in WSL and on Windows. Nothing was changed. The only file written is this report.

Each line ends with **recommendation / risk**. Risk levels: *safe* means it can be done any time. *check first* means read the file or test before acting. *Horace decides* means it depends on what he wants.

---

## 1. Memory

### 1a. The memory folders
| Folder | Files | Notes |
|---|---|---|
| WSL `-home-horacehall-projects-wolf-hall-app/memory` | 41 | The one the Oracle loads (cwd = the repo). |
| WSL `-mnt-c-Windows/memory` | 41 | `diff -rq` against the one above finds **no differences**. The sync rule is being kept. |
| Windows `C--Users-Owner-Documents-watson/memory` | 42 | **A third, separate set.** It shares only `taylor-money-todos.md` (and an index file that differs) with the WSL pair. The other 40 files exist only here. |
| WSL `-mnt-c-Users-Owner-Documents-construct/memory` | 6 | Architect: conserve-usage, guided walkthroughs, browser, Xbox, pace |
| Windows `C--Users-Owner-Documents-crew-niobe/memory` | 3 | one-version-counter, alpha-mode-after-v999 |
| Windows `C--Users-Owner-Documents-wolf-hall-app/memory` | 2 | One note from 2026-08-08 (Matrix redesign scope). It is stale and links to `[[video-assets-workflow]]`, which no longer exists anywhere. |
| All other `*/memory` folders | 0 | (tmp, night worktrees, crew dozer/keymaster/mifune/persephone, scratch workspaces) |

- **The "two identical folders" rule covers only half the memory.** The Windows watson folder holds things like household-facts, taylor-is-a-man, batch-questions, report-usage-every-turn and notify-after-deploy. WSL sessions don't load these natively, and the Windows sessions don't load the WSL set. **Merge the watson set into the WSL pair and keep one Windows folder as a mirror (or symlink it). Horace decides.**
- **The Oracle's prompt drops most memory.** `server/knowledge.js memoriesForPrompt()` caps memory at 20,000 characters, newest first. Measured today: 88 unique memories, and **only 7 fit** (the oldest one included is from 12/09). These are dropped from the injected block: user-code-words, wolf-hall-deploy-rules, taylor-is-a-man, household-facts, batch-questions, research-before-asking, feedback-no-long-silences, check-costs-first, decide-from-precedent and others. The WSL set still reaches her through Claude Code's own MEMORY.md index. The 40 watson-only files do not. **Raise the cap, or inject the index lines instead of the bodies. Check first.**
- `Windows .../C--Users-Owner-Documents-wolf-hall-app/memory/project_matrix_redesign_and_data_expansion.md`: **delete / safe.**
- Index health: every MEMORY.md link resolves and no file is missing from its index. Five WSL notes link with `[[...]]` to notes that exist only in the Windows watson or niobe folders: girls-app-plan, liberty-hell-plan-first, one-version-counter, skit-narrator-belle, deploy-schedule-1123. These links work only after the folders are merged. *keep / safe.*

### 1b. Duplicate notes that say the same thing
- **"Don't go silent / give status" lives in 7 places:** `feedback-no-long-silences.md` (WSL), `status-bar.md` (watson), and in `data/memory.md`: two nearly identical "status every 3 minutes" bullets (12/4), the ETA-on-handoff bullet (12/3), "what annoys Horace most: taking too long" (12/7) and "answer out loud first" (12/12). **Merge into one memory note plus one memory.md bullet, and delete the duplicate 3-minute bullet. Safe.**
- **Usage lives in 6 places:** `report-usage-every-turn.md` (watson), `feedback-usage-written-not-spoken.md` (WSL), `conserve-usage.md` (construct), the two "watch usage" and "don't read usage aloud" bullets in `data/memory.md`, and a copy in crew/CLAUDE.md "Shared memory". **Merge into one note. Safe.**
- **How to ask Horace lives in 6 places:** `batch-questions.md`, `research-before-asking.md`, `no-technical-questions.md` (watson), `feedback-decide-from-precedent.md`, `feedback-check-household-data-first.md` (WSL), and the "learn his likes instead of asking" bullet in `data/memory.md`. Batch-questions ("ask everything as a lettered list") pulls against decide-from-precedent and no-technical-questions ("don't ask, decide"). **Merge into one note that sets the order: decide, then research, then ask in a batch. Horace decides the wording.**
- **Code words:** `user-code-words.md` (WSL), `data/memory.md`, the crew/CLAUDE.md standing rules (with "deploy"/"free your mind" wording), and the Oracle prompt and `parseYesNo` in agent.js. *keep the memory note as the source; the others should point to it / safe.*
- **Check costs first:** `feedback-check-costs-first.md` (WSL) and a word-for-word copy in `data/memory.md`. **Delete one. Safe.**
- **Kitchen appliances:** `data/memory.md`, crew/mifune/CLAUDE.md and `knowledge/kitchen.md`. **Keep knowledge/kitchen.md as the source. Safe.**
- **Taylor he/him:** wolf-hall CLAUDE.md (Household), `taylor-is-a-man.md`, the crew/CLAUDE.md copy, crew/oracle/CLAUDE.md, and the watson MEMORY.md line. *keep CLAUDE.md as the source / safe.*
- **Notify after deploy:** wolf-hall CLAUDE.md, `/deploy` step 8, `notify-after-deploy.md` (watson) and crew/niobe/CLAUDE.md. *keep CLAUDE.md and /deploy; the memory note is redundant / safe.*
- **One version counter:** wolf-hall CLAUDE.md (Versioning + checklist #6), niobe memory (2 files) and crew/niobe/CLAUDE.md. *keep / safe* (the CLAUDE.md copy is enough).

### 1c. Stale or contradicting notes
- `handoff-crew-night-1204.md` (WSL pair) says the 5 night branches are "not shipped" and the Pool is "$490.13 pending". All 5 are merged into main (checked with git; PROGRESS line 84). **Delete or rewrite. Safe.**
- `unshipped-1123-branches.md`: resolved by the 12/8 audit (the MEMORY.md line says so). **Delete. Safe.**
- `tracking-gap-rollover-hazard.md`: RESOLVED 10/28. **Delete. Safe.**
- `pool-balance-2026-10-24.md`: a running log of the 10/24-10/25 Pool math. A 7-week-old balance is risky if a session reads it as current. **Delete (the BofA-alerts point could move to household facts). Check first.**
- `handoff-deep-dive-2026-10-24.md`: open items from 10/24 (Allstate amount, Current $2.32, Possible Finance). **Ask Horace which are still open, then delete. Horace decides.**
- `handoff-gambling-bonus-tracker.md` vs reality: gambling budget $0 since v250, casino lines removed from the briefing 11/19, but the casino deck is still being built (v781). **Update. Check first.**
- watson MEMORY.md line "Taylor's money to-dos: put on the Pool check card" contradicts the file body and the WSL index (moved to /taylor/todos on 12/4; the worker returns 410 for the old route). The crew/oracle/CLAUDE.md copy has the same stale line. **Fix the index line. Safe.**
- watson `deploy-schedule-1123.md`, `night-shift-push.md` (window ended 11/24), `agent-ideas-picks.md` (11/22), `casino-email-spring-cleaning.md` (reminder for 11/7) and `workshop-oracle-voice.md` (ON HOLD) are past events. **Delete or archive. Safe** (spring-cleaning: Horace decides whether it still matters).
- watson `blink-cameras-on-hold.md`: the name says "on hold" but the body says LIVE. **Rename/trim. Safe.**
- watson `liberty-hell-series.md` (15.6 KB, the biggest memory) plus `liberty-hell-plan-first.md`: the series is paused per `craft-school.md` (12/9). **Move details to data/tv-sandbox notes and keep a 3-line pointer. Horace decides.**
- wolf-hall CLAUDE.md says "Katana Hall (11, b. 8/24/2014)". She turned 12 on 8/24/2026, and crew/CLAUDE.md says 12. **Fix CLAUDE.md. Safe.**
- wolf-hall CLAUDE.md "Known issues": the overdue-bills item is marked FIXED (v224) but its full original write-up is still there. **Move it to REFERENCE.md. Safe.**
- watson-voice-assistant.md (WSL) explains the two-folder sync but doesn't mention the Windows watson memory folder. **Update once 1a is decided. Safe.**

### 1d. Memory facts copied into rule files (drift risk)
- crew/CLAUDE.md "Shared memory" copies 7 watson memory files (12/3). Line check today: 6 are word-for-word; `research-before-asking` has drifted one line. crew/mifune and crew/persephone copy 3 more. **Replace the copies with pointers once the memory merge is done. Check first** (crew sub-runs use `settingSources: ['project']` and can't see memory, which is why the copies exist).
- crew/oracle/CLAUDE.md copies the **whole watson MEMORY.md index from 12/3**. It has already drifted: the horace-shapes-characters line, the taylor-money-todos line, and every note added after 12/3 is missing. **Delete the copy and point to the source. Safe.**

---

## 2. Rules written in many places (where each big rule lives)

| Rule | Lives in |
|---|---|
| Only Keymaster writes money (Pool, bills, budget) | crew/CLAUDE.md, crew/keymaster/CLAUDE.md, watson server/crew.js, agent.js prompt (line 78) |
| Debt Consolidation never moves | wolf-hall CLAUDE.md #20, knowledge/keymaster.md, crew/keymaster/CLAUDE.md, server/keymaster.js, server/sandbox.js (locked), memory household-facts + december plan + watson-voice-assistant |
| Deploy/push only on his word; code words | wolf-hall CLAUDE.md + /deploy, crew/CLAUDE.md, crew/neo, crew/niobe, user-code-words.md, data/memory.md, agent.js, appwalk/architect/briefing-extras/evening-note/nightboard/routines/system-state/tools.js (all mention red pill) |
| Girls never see money/gambling/private | crew/CLAUDE.md, crew/kid, crew/persephone, girls-app-plan.md, arcade-cup-race.md, worker role checks |
| Never enter passwords; never cart/order/pay | crew/CLAUDE.md, crew/dozer, crew/keymaster, data/memory.md, about 9 watson server prompts (accountant, blink, crew, line, radar, radar-mine, taylor-trinity, workshop…) |
| Free tools only | crew/CLAUDE.md, crew/ghost, crew/oracle, free-assets-only.md |
| Botanical is private | crew/CLAUDE.md, crew/ghost, crew/keymaster, crew/kid, crew-board.js, crew.js, tv.js, memory (december plan, pool-balance, girls-app-plan, household-facts) |
| The crew roster | crew/CLAUDE.md table, agent.js line 78 (prose copy), server/crew.js line 23 (code list) |
| Household facts (people, ages, pets, church) | wolf-hall CLAUDE.md, crew/CLAUDE.md "People and house", household-facts.md, user-horace.md |

- **Recommendation:** make crew/CLAUDE.md the single source for cross-agent rules and wolf-hall CLAUDE.md the source for app and money facts. Server prompts and the other files should cite them, not restate them. The roster should be generated from one list (crew.js) into agent.js. **Merge / check first.** The highest drift risk is the crew roster and household facts (the Katana age drift has already happened).

---

## 3. Overlapping features and agents

- **Casino has three writers.** The crew rulebook and the Oracle's own prompt (agent.js line 78) say Persephone alone owns the casino. Yet the Oracle has a `casino` write tool (tools.js line 349: add_offers and more), the Persephone page agent (server/persephone.js: set_balance, mark_collected, add_offers…) also writes, and so does the crew Persephone session. **Remove the Oracle's write actions and have it hand off to Persephone. Horace decides.**
- **Each persona runs twice: a page agent in watson and a crew session.** Keymaster (keymaster.js + keymaster.html + Keymaster.cmd vs crew/keymaster, 20 KB), Persephone, Morpheus, Trinity and Architect each exist as both. They share the persona files in knowledge/*.md (good), but tools and approval paths differ. For example, the page Keymaster has `books`/`what_if`, and it isn't clear which Keymaster counts as "the only money writer". **Pick one runtime per persona (the crew session) and keep the page as a UI over it. Horace decides.**
- **Keymaster vs Oracle money reads:** the Oracle has the read-only `wolf_hall` GET tool, but the crew rule says every money question goes to Keymaster first. *keep (reads are fine) / safe*. Make the rule say reads are allowed.
- **Provisions is written by three tools:** the Oracle `provisions` tool (tools.js ~282, full write: use/update/add_item/need/got/order placed), Mifune's `storehouse-tool.js` (counts only), and workshop.js `provisions` (Jake's helper). Mifune "owns" provisions. **Narrow the Oracle tool to read plus hand-off. Horace decides.**
- **Pantry vs Provisions vs Keto (worker):** `/pantry/*` (11 routes, a Pantry screen still in index.html), `/provisions/*` (29 routes, the Storehouse) and `/keto/*` (4 routes, no frontend caller; only `heb-agent/agent.py` calls them, and that is "never deployed" per CLAUDE.md). Pantry inventory and the Storehouse read the same Notion DB_PANTRY_INVENTORY. **Delete /keto + heb-agent (157 MB) → check first; fold the Pantry screen into the Storehouse → Horace decides.**
- **There are about 12 to-do / notepad / ideas / task systems:** Oracle notepad (notepad.json), Ideas board (ideas.json), task board (desk.js tasks.json), reminders (reminders.json), desk items (desk-log), the Crew Board artifact, crew/handoffs.md, the Crew Ledger (Notion), night-queue.md (+ 26 backups), the Red Pill board (`/night-board`, nightboard.js), and in Wolf Hall `/todo` (family), `/taylor/todos`, `/jake-list`, `/inbox`, `/chores`, `/habits`, plus `knowledge/jake-app-ideas-backlog.md`. The ones Horace sees on the Oracle page (notepad, ideas, tasks, desk) were all added 12/3-12/12 and overlap. **Merge notepad + tasks + ideas into one board with lanes. Horace decides.** `/pool-check/todo` now returns 410: **delete the route stub after a while / safe.**
- **Two habit trackers:** the watson Hub (`hub.js`, a habit game, log in the Morpheus folder) and Wolf Hall `/habits` + `/workouts` (Notion DB_HABITS). **Pick one. Horace decides.**
- **Two Taylor-Trinity pipelines:** `taylor-trinity.js` (v368, the `/trinity` + `/trinity/pending` queue, polled from workshop.js line 511) and `line.js` (v376, "the Oracle & Trinity deck" via `/line`, agent 'trinity'). Both answer Taylor as Trinity. **Merge into the Line. Check first.**
- **Release tracking has four views:** the Red Pill board (nightboard.js → app `/night-board`, built around the old `oracle/next` branch), evening-note.js + data/release-summary.md, Niobe's release queue (`claim-version.sh --list`, Crew Board `state/live`), and PROGRESS.md. **Retire the Red Pill board and evening note in favor of Niobe's queue, if nightly branches now flow through Niobe. Horace decides.**
- **Many briefing builders:** Oracle morningBriefing 6:40 (routines.js) + briefing-extras.js, Wolf Hall `/morning` (Wake up Neo) and `/dayahead`, the worker's Taylor 4 AM briefing (`buildTaylorBriefing`), Taylor's morning rundown in line.js, the evening note (8 PM), the Keymaster pool-check (6:30 AM/PM scheduled task), the weekly ledger, church digest, and the system-state daily check. Each has a different audience. *keep*, but share one data-gathering module (weather is already shared via weather.js). **Check first.**
- **TV/media pipelines:** tv.js, tv-extra, tv-room (control room), tv-studio, tv-lab, tv-sandbox, tv-sati, merovingian (Director), facelab, scripts/commercials, and crew/sati. They are layered rather than duplicated, but data/tv-sandbox is **11 GB** and data/commercials is **2 GB**, with LIBERTY HELL paused. *keep code; prune renders → Horace decides.* Wolf Hall's `dnd-tv.html` is a separate kitchen-TV page outside the watson TV stack. *keep / safe.*
- **Remember/forget is split four ways:** `data/memory.md` (Oracle `remember`), the Claude memory folders (`list_claude_memories`), `knowledge/`, and taylor-trinity's own remember/forget. *keep, but document which goes where* (connecting-with-claude-code.md is the place) / safe.
- **Stale scheduled tasks** in `C:\Users\Owner\.claude\scheduled-tasks`: construct-house-phase2-agents (off), keymaster-build-phase-1 (11/4), taylor-apple-answer-watch + -2 (12/3), wolf-hall-trip-releases (11/26), wolf-hall-w6-deploy (one-time 11/25). netlify-cycle-reminder duplicates the netlify-pro-reminder memory. **Delete the finished ones. Check first** (confirm they're disabled in the app).

---

## 4. Dead code, unused pages, big files

### Oracle (watson)
- `public/tonight.html/.css/.js` (one night's recipe card, 12/1-12/6) and `public/smoothie.html/.css` + `smoothie-pb.png`: no links or routes reference them (they were probably shown once via show_on_screen). **Delete or move to knowledge/recipes. Safe.**
- `public/booth.html` is linked only from index.html, and `hub.html` only from budget.html. *keep / safe.*
- Server paths with no literal caller: `/tts/voices`, `/tv/live.ts`, `/tv/space.img`, `/tvroom/director/self|undo`, `/tvroom/lab[/remake|/score|/studio]`, `/tvroom/sandbox/delete`, `/tvroom/sati`, `/tvroom/studio/music|say`. Most are probably built dynamically by tvroom.js or mpegts. **Check first, then delete any that are truly unused.**
- Root clutter: 19 test `.wav` files (23 MB), the stray files `=`, `nul` and `C:UsersOwner...scratchpadc.out` (100 KB, a bad Windows path), and `Taylor-Thanksgiving-Van.pdf`. **Delete. Safe** (the PDF: Horace decides).
- data/: `backup-20261024-*` (5 pre-git backups, git exists now), `night-queue.backup-*` (26 files), `server.log` 40 MB, `night-reports` 205 MB, `night-history.jsonl` 6.6 MB. **Prune old backups and rotate logs. Safe.**
- `scripts/clock-ahead.mjs` and `clock-shift.mjs` also exist in wolf-hall-app/scripts, but the two versions differ (each is tuned to its own repo). *keep / safe.*

### Wolf Hall app
- `scripts/dead-code-scan.mjs` (read-only) run today: 0 dead functions or screens. Uncalled routes: `/pool-check/label|owed|rules` (prefix-built, fine), `/gambling/reminder/run-now`, `/commute`, `/rides/take|release|cancel` (prefix-built), `/provisions/list/`, `/provisions/people/`, `/dnd/roll|sheet|chat` (D&D, new 12/11, uncommitted on this branch). Also uncalled: `/keto/*` (heb-agent only), `/leftover` + `/leftover/move` (no fetch in index.html, only an unused card div), `/house/heartbeat`, `/house/hourly-run-now`. **Delete /keto and /leftover after confirming. Check first.**
- No unreferenced scripts in `scripts/` (all 21 are referenced). `setup/*.mjs` are one-time Notion schema scripts. *keep as history / safe.*
- Big files: `cloudflare-worker.js` **1.78 MB** and `index.html` **2.5 MB**, both single files. Splitting them is a big project. *keep for now / Horace decides.*
- Repo clutter: `wolf-hall-deploy.zip` (110 MB, from the pre-v245 zip deploys, untracked), `v266` (0 bytes), `Screenshot 2026-08-08 151602.png`, `.scratch-poolpush.sh` / `.scratch-poolread.sh`, `deno.lock`. **Delete. Safe** (the scratch scripts may be in use by a live session: check first).
- `.claude/worktrees` = **1.1 GB** (7 worktrees). `~/night` has 157 worktrees, and there are **768 local branches** (591 already merged into main). **Prune the merged branches and old worktrees. Horace decides** (memory says branch deletion waits on him).
- `heb-agent/` 157 MB, never deployed; Pantry restock replaced its job (REFERENCE.md). **Delete or archive. Horace decides.**
- `vehicle-horaces-ecosport.mp4` (7.2 MB) still ships, but the EcoSport was repossessed 10/16. **Horace decides.**
