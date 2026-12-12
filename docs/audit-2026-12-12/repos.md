# Repo and half-finished-project audit, 2026-12-12 (read-only)

Nothing was committed, merged, deleted, checked out or changed. Remote state comes from local tracking refs:
WSL git cannot sign in to GitHub, so no fetch was possible. Wolf Hall `main` = `origin/main` = 4f26004 (v786),
and the Oracle `main` = `origin/main` = 0e0d7ed (12/12 11:29). Both were pushed as of their last local fetch.

How "merged" was judged: releases are cherry-picked or replayed onto main, so commit hashes differ. Each branch was
checked three ways: (a) `merge-base --is-ancestor` into main, (b) `git cherry` patch-id, (c) commit subject found in
main or in oracle/next. Then night reports, PROGRESS and memory were read to decide.

---

## 1. Safe to remove (fully merged, or work already in main by another route)

### Wolf Hall, ~/projects/wolf-hall-app (768 local branches)
- **591 branches are strict ancestors of main.** They are safe to delete as branches (`git branch --merged main`).
- **These non-night worktrees all sit on merged branches:**
  - ~/wt/wh-dnd (oracle/dnd-game), ~/wt/wh-dnd-quiz (oracle/dnd-quiz), ~/wt/wh-radar (oracle/radar-overhaul), ~/wt/wh-voice (oracle/voice-lines). ~/wt is 1.0 GB in all.
  - ~/projects/wh-boys-gifts, wh-release2, wh-version-counter, and wh-release3 (dirty only with `.wrangler/`). About 800 MB.
  - ~/projects/wolf-hall-overhaul (ui-overhaul, 11/21).
  - 7 agent worktrees under wolf-hall-app/.claude/worktrees/: taylor-copy, xmas-matrix, neo/taylor-more-questions, boss-guide-link, girls-xmas, lh-lines, neo/taylor-home.
  - **Caution:** wh-release2, wt/wh-radar and wt/wh-voice each hold an old hand copy of `.worker-key`. The 12/12 night report asks to remove those copies after the next ship.
- **Unmerged by hash, but already shipped or superseded (delete after Horace's OK):**
  - November night branches (11/10-11/24: 11-11, 11-12*, 11-13*, 11-18*, 11-19*, 11-22* incl. bills/kids/pets/vehicles/health/wishlist/today/bundle, 11-23* incl. security/birthdays/dayahead/jakemoney/taylormore/pinlock/girlsurvey/tests, oracle/night-polish-v286). The Night Shift's 12/8 audit (memory `unshipped-1123-branches`) confirmed each one is in main or rebuilt there.
  - oracle/night-2026-11-24-dkfast: carried into main ("Release chain: carry the deploy-kit speedup (dkfast 3e3be81)").
  - oracle/release-v613: release scaffolding; the stack shipped in v641/v650/v700.
  - oracle/night-2026-12-02-hlkeep: shipped as v741 ("Health history keeps its last good list").
  - oracle/casino-deck and oracle/netlify-site-pin: shipped in v768 under their night/* copies.
  - oracle/night-2026-12-08-casinogate, -girlsbold, -xclights: folded into oracle/next as commit 310f26a.
  - oracle/night-2026-12-08-pcarelost: a sibling of petlost. Its fix is in oracle/next under petlost.
  - oracle/night-2026-11-01 (10/31, v219 DST cron/toast icons/receipt lines): probably superseded. main has a different DST-proof cron (11/19) and later receipt work. It is the oldest; spot-check before deleting.
- **~/night: 132 Wolf Hall worktrees.** 130 are on unmerged branches, but nearly all are steps of the oracle/next stack, so they ship or fall with it. ~/night totals 18 GB with the Oracle's. The 7:15 AM nightTidy removes them once merged or 14+ days old.

### The Oracle, /mnt/c/Users/Owner/Documents/watson (109 branches)
- **61 are merged into main**, including oracle/crew-board, money-relay, radar-overhaul, tv-control and virtual-tv.
- **Worktrees on merged branches (safe):**
  - /mnt/c/Users/Owner/Documents/watson-crew-board and watson-money-relay.
  - watson/.claude/worktrees/agent-ab39eb615076a349e (tv-control) and virtual-tv.
  - watson/.claude/worktrees/radar-overhaul: merged, but has 1 dirty file. Look before removing.
- **The 11/26 single-commit branches** (acctlight, boardstack, crashguard, limitwait, logrotate, netreason, ratepause, rokuwake, ttretry) and 11-27-inmain/kitchen/oraclestack/tvalerts/wxalerts are probably folded into later stacks. The 12/12 report's own count says "23 Oracle stacks". Confirm with the Red Pill board's "already in main" check (`oracle/night-2026-11-27-inmain` logic) before deleting.

### Other
- ~/projects/daily-bonus-tracker: standalone repo with no remote, last commit 11/21. Its job was replaced by the app's casino Bonus Run and Persephone. It has a worktree at ~/night/dbt-sc-value on an unmerged branch, oracle/night-2026-11-24-sc-value (SC-per-minute ranking, 7-site shortlist). **Archive the repo** and fold the shortlist into Persephone if still useful.

---

## 2. Unmerged work that is real and needs a decision

### A. Wolf Hall `oracle/next`: the big one (12/08 to 12/12, about 147 unique commits, ~18,900 added lines, 262 files)
- **Contents:** every Night Shift branch from 12/08 on, stacked on each other. That covers the "keep/lost/retry" network-error fixes for about 30 screens, the "*words" plain-error-text pass, the "*race" shared-record save fixes, yearturn/dstaudit/xmasdup, the deploy-kit keyfind fix, and D&D night work (XP, merge-on-save, dying rules, temp HP, level 2, chat cap, new-game race).
- **Tests and review:** 758/758 tests passed and Agent Smith passed on 12/12. The 12/12 night report asks: "Ship oracle/next? A) red pill as v782".
- **PROBLEM, the report is stale:** v782-v786 (the D&D game) shipped straight to main from oracle/dnd-quiz and oracle/dnd-game *after* oracle/next last merged main (merge base 52eb00f, v783).
  - A dry `git merge-tree` shows **37 conflict hunks** in cloudflare-worker.js, index.html, dnd-tv.html, scripts/dnd-act.sh, sw.js, tests/dnd-engine-2026-12-11.mjs and tests/v245-house-projects.mjs.
  - **XP is built twice.** main v786 has "heroes keep XP; DM award_xp tool". oracle/next has "D&D: the game keeps XP itself".
- **Decision:** red pill only after main (v786) is merged into oracle/next with the D&D duplicates reconciled, then the full suite and Agent Smith again. The next number is v787, not v782.
- **Age:** 4 days for the oldest commit. Every one of the ~130 ~/night/wolf-hall-* worktrees from 12/08-12/12 rides on this decision.

### B. Oracle night stack, tip `oracle/night-2026-12-12-redpillcount` (12/08 to 12/12, 24 commits)
- **Contents:** crew-lint ids, beat/board/prep/school retries, camback, psnotify, radarpause, showpull, holidayclock, quiettick, skipwarn, boardfold, cudaheal, push/tv/walk/wsl watches, and the red-pill stack count.
- **Status:** Oracle suite 794/794, waiting for a red pill.
- **Decision:** red pill or hold.

### C. Oracle `oracle/night-1202-uptodate` (12/04, 27 commits; worktree /mnt/c/Users/Owner/Documents/watson-night-1202)
- **Contents:** the 12/2 night (Claude sign-in watch, Notion rate-limit pause, kitchen mic off by default, and more).
- **Status:** it was blocked until the TV session committed public/tv-app.js, tv.css and server/tv.js. Those three are now tracked in main, so the block is gone. It is NOT contained in the 12/08+ Oracle stack, and older pieces (11-29, 11-30-oraclestack 21 commits, 12-01-archived 22 commits, 12-02 26 commits) also sit outside it.
- **Decision:** merge night-1202-uptodate (it carries 12-02 and earlier) or retire it. It is now 8 days old.

### D. Smaller items
- **Wolf Hall `construct-v203` (10/25, 1 commit, pushed to origin):** a /construct/ money-tree UI inside the app. Horace later said "not in the Wolf Hall app"; the Construct lives in the Oracle (/architect.html, data/construct.json, updated 12/3). **Archive** by deleting the branch.
- **Wolf Hall `oracle/night-2026-11-24-homemock`:** three NEO Home mockups (queue #116, sample data). Taylor's Home was reworked in v767 instead. **Archive.**
- **Oracle `oracle/night-2026-11-05` (11/4):** the briefing reads Taylor's Notes to Neo. 1 commit, not found in main. Small; **decide or drop**.

---

## 3. Uncommitted and stray files

### ~/projects/wolf-hall-app (main checkout, branch oracle/dnd at v781, 5 releases behind main)
- **Tracked but changed:** cloudflare-worker.js (+18 lines vs HEAD), scripts/build-site.sh, sw.js (still says wolfhall-v781).
  - These are the 12/11 D&D helper agents' dead partial edits. The memory note says "the worktree supersedes them."
  - Against main they are older and smaller: the worker diff vs main is 874 lines *missing*.
  - **Discard them**, then check out main in this folder, so the folder deploys and tools see shows live code.
- **Untracked D&D duplicates:**
  - dnd-kit.mjs is identical to main.
  - dnd-quiz.html, dnd-tv.html and scripts/dnd-act.sh are older versions than main's (dnd-tv.html differs by 848 lines). **Delete** after the checkout.
- **docs/handoffs/2026-12-11-dnd/** (README.md, dnd-kit.js, midnight-bell-reference.html): Horace's D&D spec. It is untracked here, not in main, and archived by oracle/next commit 42c222f. **Keep it** until oracle/next ships.
- **Junk:**
  - `v266`: an empty file.
  - `wolf-hall-deploy.zip`: 114 MB, the pre-v245 zip deploy.
  - `deno.lock`.
  - `Screenshot 2026-08-08 151602.png`.
  - `.scratch-poolpush.sh` and `.scratch-poolread.sh`: Pool check helpers. Check whether anything still calls them; Keymaster now owns the Pool check.
  - `.wrangler/`: a cache.
  - **Delete** all of these (all show mtime 12/7 08:28, which is a copy date, not their origin).

### Other Wolf Hall worktrees with uncommitted changes
- **~/night/wolf-hall-app** (oracle/night-2026-10-31, 11 modified files plus tests/v216-central-today.mjs): the very first Night Shift folder, 6 weeks old. nightTidy keeps it because it has changes. **Delete** it; the work is superseded.
- **~/night/wolf-hall-savewords** (12 modified tests and index.html, plus tests/savewords-2026-12-09.mjs): the uncommitted tail of a 12/09 night task. The branch's committed part is in oracle/next. Check whether the 12/09 report lists savewords as done; if so, delete it.
- **~/night/wolf-hall-clockflake:** 1 modified test (tests/clock-ahead.mjs). It is an old fix; drop it or commit it into oracle/next.
- **~/projects/wh-release3:** only `.wrangler/`.

### The Oracle, /mnt/c/Users/Owner/Documents/watson (main, 57 status lines)
- **Real uncommitted code:** public/tvroom.js, server/tv-lab.js, scripts/commercials/commercial.py and plan-slides.py (+40/-17 lines). Untracked: tests/tv-lab.test.js, scripts/commercials/video14.py and zimg.py (12/5).
  - This is TV Quality Lab work left from 12/5. **Commit it on a branch or drop it.** The TV work was parked 12/6 pending the anime plan.
- **Untracked pages:** public/tonight.html/.css/.js (12/6), public/smoothie.html/.css/smoothie-pb.png (12/7), and knowledge/recipes/*.html/.png. The server serves public/, so they probably work today but are not in git. **Commit them** if they are meant to stay.
- **Junk:**
  - Files named `=`, `nul`, and `C:UsersOwnerAppDataLocalTemp...scratchpadc.out`.
  - 19 voice-test .wav files in the repo root (oracle-test*, uncle-*, roof-story-*, cook-voice-*, belle-test).
  - `__pycache__` folders, Screenshots/, and Taylor-Thanksgiving-Van.pdf.
  - Move the PDF and the WAVs to ~/.oracle-private or Documents, add `__pycache__` to .gitignore, and delete the rest.
- **.claude/ and .mcp.json are untracked.** That is fine; consider ignoring them in .gitignore.

### Other repos
- ~/mmaudio: pyproject.toml changed (local install tweak; leave it).
- ~/applio, ~/comfy (+5 custom nodes), ~/musubi-tuner and ~/.nvm are clean third-party clones.
- /mnt/c/Users/Owner/Documents/Unreal Projects/ConstructHouse: git-lfs is not installed in WSL, so status can't be read. Last commit 11/12 (the Oracle's 3D body); files changed 12/5-12/6. Check it from Windows git.

---

## 4. Unfinished or duplicated projects

| Project | Where the pieces live | Recommendation |
|---|---|---|
| Night Shift Wolf Hall stack (12/08-12/12) | WH `oracle/next` plus ~130 ~/night/wolf-hall-* worktrees; reports data/night-reports/2026-12-08..12.md | **Finish:** merge main v786 into it, reconcile the D&D duplicates, re-test, ship as v787 |
| D&D game (built twice) | Live in main v782-786 (~/wt/wh-dnd); a parallel night version in oracle/next (XP, dying, temp HP, level 2, chat cap); spec untracked in docs/handoffs/2026-12-11-dnd; game state in watson data/dnd/; stale copies in the main checkout | **Merge into main:** keep main's XP, port the night-only rules (dying, temp HP, level 2, chat cap, merge-on-save), delete the stale copies |
| Oracle night stacks | watson oracle/night-2026-12-12-redpillcount (24), oracle/night-1202-uptodate (27, no longer blocked), Nov 26-30 one-offs, 26 ~/night/watson-* worktrees | **Finish:** red pill both stacks, then delete the rest |
| The Construct | Oracle: /architect.html, data/construct.json (12/3), knowledge/the-construct.md; Documents\construct (3 notes, last 11/4); WH branch construct-v203 (in-app UI, rejected); data/construct-house-plan.md plus Unreal ConstructHouse (a 3D house, 11/12-12/6); Notion "The Tree" snapshot | **Archive** construct-v203. Keep the Oracle version as the only home. Decide whether "ConstructHouse" (Unreal) is the same project or a separate 3D one |
| Wolf Hall TV / Studio / Quality Lab / Merovingian | watson server/tv-lab.js etc. (uncommitted edits), data/tv-sandbox/lab, faces, commercials (1,550 files, last 12/7); Sati crew inbox has 2 remakes never started (DANCE MACHINE, CHESS QUEEN) and a 12/6 "park until the anime plan" card | **Parked** by Horace 12/6. Commit or drop the uncommitted edits now; resume after the anime plan |
| LIBERTY HELL (R-rated show) | data/tv-sandbox/bibles (ep1 script, animation plan), lh-design (6,047 files, last 12/10), screenplay (12/8); WH v778 voice recorder lines; Jake's 15 takes in ~/.oracle-private/voices/lh/app-takes/jake (WebM, not converted); Sati card o-20261208-jaketakes open; Taylor 0/22 lines | **Finish or decide:** active until 12/10. The open step is converting Jake's takes and Taylor recording his. Folds into the anime plan decision |
| Craft school (animation curriculum) | data/tv-sandbox/craft (CURRICULUM.md, RUBRIC.md, 8,137 files, tests T1-T4; last 12/10 Tank turns "craft school T4 v2") | **Finish:** mid-curriculum. Same anime-plan dependency |
| Voice lines (Taylor/Jake) | Live v772; pull script in watson; takes in ~/.oracle-private/voices | **Finish:** next step is cloning the voices. Remove Jake's daily item at 40/40 |
| Radar (Jake's free-stuff deck) | Live v771; watson server/radar.js; data/workshop/radar*.json | **Finish:** live e2e test, Trash Nothing API key and the iPhone Shortcut are still open (memory `handoff-radar-v771`) |
| Casino: daily-bonus-tracker repo vs Bonus Run | ~/projects/daily-bonus-tracker (11/21, no remote, plus a night branch); WH Bonus Run (live); Persephone (crew); data/casino-deals.md | **Archive** the repo; Persephone owns it. Phase 2 ledger (purchases/redemptions) is still unbuilt; decide whether it's wanted |
| Keto fresh start Jan 1 | Night queue #98 (open, starts on or after 12/15); old Keto Plans DB | Queued; runs itself after 12/15 |
| Jan 1 money plans (snowball, credit check-in, car tracker, emergency fund) | Night queue #73 (open, starts on or after 12/20); Documents\Horace credit and car plan.md | Queued; runs itself after 12/20 |
| UI polish (night queue line 230) | Night queue: every screen marked done 11/25 but the line is still unchecked ("repeats") | **Close it:** tick it or reword it as "self-chosen polish" so it stops looking open |
| Crew inbox cards never closed | crew/ghost (rulebook v769 wording, 12/4); crew/neo (Taylor's Home rework, already shipped v767); crew/keymaster (o-...140514 Pool $490.13, superseded; o-...da8b24 card tidy, 12/6); crew/sati (DANCE MACHINE, CHESS QUEEN remakes, park card, Jake takes) | **Close the cards:** Neo's and Keymaster's are done or superseded. Ghost's card is 8 days old with no reply; check whether the crew CLAUDE.md edit of 12/7 already covered it. Sati's wait for the anime plan |
| Crew inbox protocol | Inbox JSON files are never moved or deleted after handling (only Sati writes status/ files) | The real state lives in handoffs.md and the Board. Consider a done/ folder so "never picked up" shows at a glance |
| Morning routine, Trinity, Morpheus, Merovingian, Architect agents | Oracle server + data/*-history.jsonl | Live; nothing half-done found in git |
| Deep dive 10/24 open items | memory `handoff-deep-dive-2026-10-24` (Allstate $183 vs $208, Possible Finance/InDebted not tracked, Current Build card) | **Decide:** money facts for Keymaster; may already be settled (the 12/11 December audit matched the Pool). Retire the memory once confirmed |
| Windows drop folder | Documents\wolf-hall-app: PORT-TO-V195.md (already in docs/handoffs), DEALS-LIST-SPEC.md (in docs/handoffs as 2026-11-12-deals-list.md), old progress.md/CLAUDE.md (10/23), 60-day budget PDF, boys-gifts-card.png | **Archive:** move the loose files to docs/archive or delete the duplicates |
| watson data/ leftovers | 5 backup-20261024-* folders, 25 night-queue.backup-2026-11-23[a-y].md, restart-*.log, v779.diff, line/ (empty) | **Archive or delete:** pure clutter |

---

## Counts at a glance
- **Wolf Hall:** 768 branches: 591 merged, ~50 shipped or superseded by another route, ~125 inside the unshipped oracle/next stack, and 2 to archive (construct-v203, homemock). 149 worktrees, 5 dirty.
- **Oracle:** 109 branches: 61 merged, 48 unmerged across about 3 live stacks. 34 worktrees, 1 dirty (radar-overhaul) plus main (57 status lines).
- **Night queue:** 3 open tasks (keto, waits for 12/15; Jan 1 money, waits for 12/20; the polish line, which is really done).
