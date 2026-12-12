# System audit and cleanup: running log (12/12/2026)

Horace asked for a full audit of his whole system (space, memory, time, efficiency, redundancy, unfinished projects),
then the notepad ideas, then the Oracle on his phone. Newest at the bottom. The four audit reports are next to this file.

## Audit (11:27 AM to 12:00 PM, read-only)
- Four helpers: disk.md, repos.md, runtime.md, redundancy.md.
- Headlines: C: 89% full (WSL disk file is 348 GB of it and never shrinks on its own); the Night Shift ran 24/7, so the
  6:40 briefing started 1 to 2 hours late; the Oracle's prompt kept only 7 of 88 memory notes; 768 Wolf Hall branches,
  ~190 Night Shift worktrees; 147 night commits waiting on oracle/next with 37 conflicts against main.

## Fixed (Oracle repo, pushed)
- 0e0d7ed: the crew tile on her page shows only jobs a crew member is working on now ("Crew working on").
- 3570385: Cloudflare request alert (75% of 100k/day at 11:30): the D&D narrator woke on any command naming dnd-act.sh;
  now only on a real run. Cook voice checks every 10 s (was 3 s).
- 75587ce: every Claude Code memory reaches her prompt (newest in full, the rest one line each).
- 75d60f8: two stale test fixtures fixed (642/642 pass).
- 1c1b654: Night Shift pace mode runs 10 PM to 6 AM only (Horace's pick).
- 9936266: morning briefing and casino check go ahead of the Night Shift.
- 5fa6f63: watchdog only kills numeric process ids.
- 5edabf2: Persephone is the only casino writer; her casino tool only reads now.
- 3ebce4f: server.log and night-history.jsonl rotate at 5 MB.
- data/construct.json: Prolific, Respondent and the unclaimed-property search are off the briefing again (his 11/23 choice).

## Wolf Hall
- Cause of the Cloudflare alert: the D&D TV page left open in a browser polled every 2 s all night (~70k requests).
  Horace closed it; the request rate dropped at once.
- v787 LIVE ~12:50 PM, pushed (main 4ed6122): the night batch (save errors on ~30 screens), D&D death saves, temp HP,
  level 2, taps kept during a DM turn, D&D screens poll slowly when idle and not at all when hidden, CLAUDE.md Katana 12.
  774/774 tests, Agent Smith PASS. Notice: Taylor 1 phone, Jake 1, Horace 0.
- The main checkout is back on main; the old oracle/dnd leftovers are in a git stash ("stale oracle/dnd leftovers").

## Cleanup (his yes, ~12:05 PM)
- Freed ~59 GB on C: (106 to 163 GB free): Unreal and NVIDIA shader caches, Unreal build caches, ConstructHouse autosaves
  (14.5 GB), old installers in Downloads, Windows temp, pip/uv caches, junk files in both repos.
- Branches: 583 merged Wolf Hall branches deleted, then 131 more after v787; worktrees down to 10; ~/night 18 GB to 1.1 GB.
- Memory: four resolved notes deleted from both memory folders (still in sync).
- Stopped last night's leftover wrangler tail and the local D&D test server (~0.5 GB RAM).
- Phone backup (79 GB, Videos\Phone) uploading to Google Drive "PC Archive/Phone backup", 1 MB/s by day, full speed
  after 11 PM. The PC copy is deleted only after rclone check confirms every file.

## Afternoon (pushed)
- Wolf Hall main 9519c6a: faster deploys. Tests run 10 at a time, slowest first: 12.7 min to 98 s. A deploy skips the
  repeat suite when the same code (or only the version lines) passed in the last 2 hours: 2 s. --full-tests forces it.
- Oracle 30a9151: this log, the audit reports, the 12/5 TV Lab work and recipe pages that were never committed.
- Oracle 68798d8 to 8d8af03: live line (what she's doing, how long, ETA via working_on) with a stuck watchdog; the
  morning briefing as a picture card; a launch page with icon doors; a live ticker along the bottom of her page
  (money/casino reads cached 5 min, at most 3 worker calls per 5 min).
- Pushing: git.exe push died silently after the restart; WSL git with the Windows credential helper works (memory note).
- Phone upload: two rclone copies were running and tripped Drive's rate limit; the extra one is stopped.

## Still to do
- Shrink the WSL disk file (wsl --shutdown, set sparse / compact): takes the Oracle offline ~5 min; at a time Horace picks.
- Old TV renders (11 GB) to Drive after the phone upload.
- His calls left open: Star Trek Online / Zomboid (his), Unreal (kept).
- Then the notepad ideas (6, 8 to 18), then the Oracle on his phone.
