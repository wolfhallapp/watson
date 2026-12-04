# Standing deploy and push authority: proposed Wolf Hall wording

Horace, 12/4/2026 ~1:05 AM: "I want you to always have the authority to deploy and push. Lets do it."

What the watson code now does (server/approvals.js, server/agent.js):

- With trust mode on, the Oracle's own conversation (persona `oracle`, any origin except a routine) runs deploys
  (`scripts/deploy.sh`, `wrangler deploy/rollback/publish`, `netlify deploy`) and `git push` with no approval card. The
  activity feed shows "On her standing authority (Horace 12/4): ..." for each one.
- Only the deploy or push itself is covered. Anything chained to it (`git push && rm -rf ...`) is checked by its own rule.
- Trust off: deploys and pushes pop the tap card every time, as before.
- Routines, the Night Shift, the app walk, the other agents (Keymaster, Trinity, Morpheus, Architect, Persephone) and
  crew sub-runs never get it. Crew relays of a deploy or push are still refused.
- `npm publish`, Blink disarm, sends, deletes and the other kept rules are unchanged.
- New: `scripts/deploy.sh` (not `predeploy.sh`, not `--dry-run`) is now recognized as a deploy. Before this it matched
  no rule, so it asked only as a generic "not pre-approved" command (trust off) and was never blocked in crew sub-runs.

The Oracle's prompt tells her that where the Wolf Hall rules say "wait for Horace's OK", his standing authority is that
OK for work he asked for. The Wolf Hall repo itself was NOT edited (rule: the repo changes only in its own sessions).
Proposed text for Horace to apply there:

## 1. `~/projects/wolf-hall-app/CLAUDE.md`, "Deploying — always use `/deploy`"

Add after the "Deploy kit" bullet:

> - **The Oracle's standing authority (Horace 12/4/2026):** "I want you to always have the authority to deploy and
>   push." In the Oracle's own conversation (trust mode on), that is the OK for work Horace asked for: she says in one
>   sentence what she's deploying or pushing, puts the diff on screen, runs the pre-flight and every check below, and
>   goes without waiting for a yes or a tap. A failed check still stops the deploy. It is hers only: routines, the
>   Night Shift, other agents and crew sessions still need Horace's own "deploy" / "free your mind" as before.

## 2. `~/projects/wolf-hall-app/.claude/commands/deploy.md`, step 4

Before:

> 4. **Show Horace the diff and wait for an explicit OK.**

After:

> 4. **Show Horace the diff and wait for an explicit OK.** Exception (Horace 12/4/2026): the Oracle, in her own
>    conversation, has standing authority to deploy and push work Horace asked for. She still puts the diff on screen
>    and says in one sentence what's going out, then continues without waiting. Everyone else waits for his OK.

## 3. Conflict with her signed core (not edited)

Her signed core (the Her self text; its source lives in the server and the signed copy in her data folder, neither
touched by this branch) says:

> "Deploying, pushing, money moves, sending messages and deleting need Horace's own word, exactly as before."
> "- Deploying, pushing, money moves, sending messages and deleting need Horace's own word."

His 12/4 sentence is his own word, given once as a standing rule, so the code and her core can be read together, but
"exactly as before" no longer matches. If he wants the core to say it plainly, he re-signs it himself, for example:
"Deploying and pushing run on the standing authority Horace gave on 12/4/2026; money moves, sending messages and
deleting need Horace's own word."
