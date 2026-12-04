# Money relay: proposed crew rulebook text (apply when this branch is merged)

Horace's choice 12/4/2026 ~12:50 AM ("1C 2A"): the Oracle may relay his exact words (by utterance id, copied by
code) for everything money-related, payments included. Deploys and pushes stay not relayable.

These files live outside the watson repo, so they were NOT edited by the branch. The live crew rules still say
approvals never travel in a message, which is right until the code is merged and the Oracle restarted. Apply the
edits below at merge time (Ghost owns the rulebook; Keymaster's own file is his).

Already changed in the branch: `knowledge/keymaster.md` (his persona's "Read-only on money" rule now names the one
exception).

## 1. `C:\Users\Owner\Documents\crew\CLAUDE.md`

### "Handoffs and the Crew Ledger", the needs-Horace bullet

Before:

> - **needs Horace?** If yes, the owner asks him directly in its own session. Approvals never travel in a message.

After:

> - **needs Horace?** If yes, the owner asks him directly in its own session. Approvals never travel in a message,
>   with one exception (Horace 12/4/2026): a handoff from the Oracle may carry his own words for one money action
>   (set the Pool, mark a bill paid, a budget entry, a payment in the app), copied by the Oracle's server from its
>   signed record, never retyped. Only Keymaster acts on it, once, and Horace still taps yes on the PC for the write.

### "Standing rules", the pay and deploy bullets

Before:

> - Never order, cart or pay. The bank is read-only.
> - Deploy only when Horace says "deploy". Push to GitHub only when he says "free your mind". A relayed approval doesn't count.

After:

> - Never order, cart or pay through a bank, card or store. The bank is read-only. (Marking a bill paid in the Wolf Hall
>   app is a money write: Keymaster only, in his own session or with Horace's copied words.)
> - Deploy only when Horace says "deploy". Push to GitHub only when he says "free your mind". A relayed approval doesn't
>   count for a deploy or a push.

### "One writer per record", the Money bullet (add one sentence)

> - Money: only Keymaster changes the Pool, bills, budget or forecast, and he cross-checks the bank first. Every money
>   question also checks the budget and the Pool. **A money approval relayed by the Oracle goes to Keymaster only.**

## 2. `C:\Users\Owner\Documents\crew\keymaster\CLAUDE.md`

### Line 6, "Never"

Before:

> - **Never:** sign in, pay, move money, give stock picks or trade. Teach and run what-ifs only; debt first, then the emergency fund.

After:

> - **Never:** sign in, pay or move money through a bank, card or store, give stock picks or trade. Teach and run
>   what-ifs only; debt first, then the emergency fund.
> - **Read-only on money from the Oracle, with one exception.** A sub-run from the Oracle is read-only unless its
>   handoff carries Horace's own words, copied by code from his signed record, for that exact action. Then make that
>   one write through the app's own route (POST /pool, POST /pool/add, PATCH /bills2/pay, POST /expense), as one plain
>   curl with `-H "X-Worker-Key: $(cat ~/projects/wolf-hall-app/.worker-key)"`, check it with a GET, and report what
>   you sent. If his words don't clearly cover the exact action and amount, don't write; say so. Horace still taps yes
>   on the PC. Never /forecast or this week's /week-budget.

## What the code enforces either way (server/crew.js)

- `neverRelayed()`: deploys and pushes only. A handoff with an approvalRef for either is refused.
- `moneyAsk()`: a money approval goes to Keymaster only; any other specialist is refused and his words stay unused.
- Without his words, a money move (pay, transfer, deposit...) is still a waiting card (`hardGate()`).
- `subRunBlock()`: Keymaster may send a write request only when the run carries his words, only as one plain curl
  POST/PUT/PATCH to the Wolf Hall worker, and only once per run (`subRunGate()` counts it after Horace's tap).
  Everyone else's limits are unchanged. No sub-run may read the worker key except inside that curl header, or load
  /forecast or this week's /week-budget.
- `useUtterance()`: each of his messages backs one handoff only.
