// The crew bridge (front-door step 3, 12/3/2026): the Oracle is Horace's only door, and she hands work to the 14 crew
// specialists through this code, not through chat. Horace's answers 12/3: 2A sub-runs as needed (Sonnet, capped;
// the 80%-of-the-week stop was removed 12/7), 3A only read-or-own-record specialists run as sub-runs, 4A Ghost copies the outboxes
// when his session is opened, 5A his exact words travel by id, 1C approvals only from the PC.
// Money relay (Horace 12/4/2026, "1C 2A"): his copied words may back money asks too (setting the Pool, marking bills
// paid, budget entries, payments), handed to Keymaster only; a Keymaster sub-run carrying them may make that one write
// to the Wolf Hall worker, still behind his tap on the PC. Deploys and pushes are still never relayed.
//
// One crew_handoff call, all in plain code (no model tokens on bookkeeping, and the format can't drift):
//   crew\<to>\inbox\<id>.json       the full handoff, for the specialist's own session
//   crew\handoffs.md                one add-only line in the rulebook's format
//   crew\board-outbox.jsonl         the Crew Board card (the Oracle can't reach the board itself; Ghost copies it)
//   crew\ledger-outbox.jsonl        Crew Ledger entries (a Handoff, plus an Approval quoting his stored words)
// and, when asked and allowed, a short specialist sub-run whose answer closes the card.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, ROOT } from './config.js';
import { classify, alwaysAsks, requestApproval } from './approvals.js';
import { useUtterance } from './utterances.js';
import { createStorehouseServer } from './storehouse-tool.js';

// The crew (crew\CLAUDE.md). folder = lowercase name.
export const CREW = {
  keymaster: { name: 'Keymaster', field: 'Money: Pool, bills, budget, forecast, the money ledger, the Pool check' },
  mifune: { name: 'Mifune', field: 'Storehouse and pantry: grocery list, pantry stock, wishlists, building-supply lists, purchases from Gmail' },
  persephone: { name: 'Persephone', field: 'Casino: casino deck, Casino Offers, the Daily Bonus Tracker' },
  trinity: { name: 'Trinity', field: 'Church: Trinity cards, class Zoom, study plans' },
  morpheus: { name: 'Morpheus', field: "Guide and journal: Horace's journal" },
  architect: { name: 'Architect', field: 'The Construct: the 1,000-ways earning tree' },
  neo: { name: 'Neo', field: 'Wolf Hall app builder: feature branches; never ships its own work' },
  niobe: { name: 'Niobe', field: 'Deploy: version numbers, the release queue, live deploys, the "ready, refresh" notice' },
  sati: { name: 'Sati', field: 'Kitchen TV media: slides, commercials, skits, face models, voices' },
  kid: { name: 'Kid', field: "Family and kids: kids' lists, Jake's daily list, the girls' app, the Arcade Cup, gift plans" },
  dozer: { name: 'Dozer', field: 'House, land, cameras: Blink, house restoration, kitchen remodel, the 2027 shack' },
  tank: { name: 'Tank', field: 'PC: hardware, WSL memory, heavy-job turns, WSL restarts' },
  ghost: { name: 'Ghost', field: 'Librarian: the rulebook, memory, the Crew Ledger, important mail, reminders' },
  oracle: { name: 'Oracle', field: 'Front door, planner, mediator' },
};

// 3A: who may run as a short sub-run from her. Neo, Niobe, Sati, Architect and Tank only ever get a card (their work is
// builds, releases, GPU jobs or the Construct, which stay in desktop sessions).
export const SUBRUN_OK = new Set(['keymaster', 'mifune', 'trinity', 'persephone', 'kid', 'morpheus', 'dozer', 'ghost']);
// Only Mifune's list adds may send a write request to Wolf Hall, and only after Horace's tap on the PC.
const MAY_WRITE_APP = new Set(['mifune']);
export const SUBRUN_MODEL = 'claude-sonnet-5-5';

let crewDir = process.env.WATSON_CREW_DIR || '/mnt/c/Users/Owner/Documents/crew';
/** Tests point this at a temp folder. */
export function setCrewDir(d) { crewDir = d; }
export function getCrewDir() { return crewDir; }

// Never relayed and never a sub-run: deploys and pushes need his own tap in the session that does it.
const NEVER_RELAYED = [
  [/\b(deploy|deploying|redeploy|ship (it )?live|release|roll ?back)\b/i, 'a deploy or release'],
  [/\bfree your mind\b|\bgit push\b|\bpush\b[^.]{0,30}\b(github|main|origin|remote)\b/i, 'a push to GitHub'],
];
// Money (Horace 12/4/2026, "1C 2A"): his copied words MAY be relayed for everything money-related, payments
// included, but only to Keymaster (the one money writer). Without his words a money move is still a waiting card.
const MONEY_MOVE = /\b(pay|paying|payment|transfer|send money|move money|refund|charge|withdraw|deposit)\b/i;
// A Pool, bills or budget change. Without his words it doesn't force a card or stop a sub-run (his what-ifs still
// run), because a sub-run without his words can't write money records (Keymaster runs read-only then).
const MONEY_WRITE = /\b(pool|bills?|budget|forecast)\b[^.]{0,40}\b(add|set|change|update|apply|write|edit|remove|delete|log)\b|\b(add|set|change|update|apply|write|edit|remove|delete|log)\b[^.]{0,40}\b(pool|bills?|budget|forecast)\b/i;
/** Deploys and pushes: never relayed, never a sub-run, always a waiting card for his own session. */
export function neverRelayed(text) {
  for (const [re, what] of NEVER_RELAYED) if (re.test(String(text || ''))) return what;
  return null;
}
/** Money-related asks (moves, payments, Pool/bills/budget changes): his relayed words for them go only to Keymaster. */
export function moneyAsk(text) {
  const t = String(text || '');
  return MONEY_MOVE.test(t) ? 'a money move' : MONEY_WRITE.test(t) ? 'a change to the Pool, bills or budget' : null;
}
/** What makes a waiting card when his words don't come with it: deploys, pushes and money moves. */
export function hardGate(text) {
  return neverRelayed(text) || (MONEY_MOVE.test(String(text || '')) ? 'a money move' : null);
}

// Things that never go into a handoff, a card or the Ledger (crew rulebook and the crew-handoff skill).
const NEVER_WRITE = [
  [/botanical/i, 'Botanical is private and is never written anywhere'],
  [/\b(password|passcode|pin code|\bPIN\b|one-time code|otp)\b/i, 'passwords, PINs and codes never go in a handoff'],
  [/\b\d(?:[ -]?\d){11,18}\b/, 'full account or card numbers never go in a handoff'],
];
// Our own ids (a card o-20261204-123456, a TV draft tvd-...) are a date plus 6 random hex, all digits about 1 time in
// 17, and then read as a 14-digit account number: about 1 Send to Sati in 17 was refused (Night Shift 12/15, a flaky test).
const OWN_ID = /\b[a-z]{1,8}-\d{8}-[0-9a-f]{6}\b/g;
export function lint(fields) {
  const all = JSON.stringify(fields).replace(OWN_ID, (id) => id.replace(/\d/g, '#'));
  for (const [re, why] of NEVER_WRITE) if (re.test(all)) return why;
  return null;
}

const one = (s, n) => String(s ?? '').replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Checks the rulebook's handoff fields. Returns a list of problems (empty when it's fine). */
// Horace 12/7/2026 ("he's your employee"): one money job from the Oracle may hold several writes (a bill paid, a few
// bucket entries), each listed in her ask and each still behind his tap on the PC. The cap keeps a run from wandering.
export const MAX_MONEY_WRITES = 10;

export function validateHandoff(h) {
  const errs = [];
  const to = String(h.to || '').toLowerCase();
  if (!CREW[to]) errs.push(`"${h.to}" isn't on the crew (${Object.values(CREW).map((c) => c.name).join(', ')})`);
  else if (to === 'oracle') errs.push('she can\'t hand work to herself');
  if (one(h.ask, 2000).length < 8) errs.push('ask: say what you want done, in a sentence');
  if (one(h.builtOn, 400).length < 3) errs.push('builtOn: the live version, or the balance and the time you read it, or "nothing live" for a plain question');
  if (!Array.isArray(h.sources) || !h.sources.length) errs.push('sources: at least one link or path (a Notion row, commit, file or session)');
  else for (const s of h.sources) if (!s || one(s.label, 200).length < 2 || one(s.url, 600).length < 2) errs.push('sources: each needs a label and a url or path');
  if (typeof h.needsHorace !== 'boolean') errs.push('needsHorace: true or false');
  if (h.writes != null && !(Number.isInteger(h.writes) && h.writes >= 1 && h.writes <= MAX_MONEY_WRITES)) errs.push(`writes: a whole number from 1 to ${MAX_MONEY_WRITES}`);
  return errs;
}

const centralStamp = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.dayPeriod}`;
};
const appendLine = (file, line) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, line.endsWith('\n') ? line : line + '\n'); };

/** The line for crew\handoffs.md, in the rulebook's format. */
export function handoffLine({ at, from = 'Oracle', toName, id, status, ask, builtOn, sources, numbers, needsHorace, result }) {
  const src = sources.map((s) => `${one(s.label, 80)} ${one(s.url, 300)}`).join('; ');
  return `- ${centralStamp(at)} | ${from} -> ${toName} (card ${id}, ${status}) | ${one(ask, 300)} | built on ${one(builtOn, 200)} | ${src}${numbers ? ` | ${one(numbers, 200)}` : ''} | needs Horace: ${needsHorace ? 'yes' : 'no'} | ${one(result || status, 300)}`;
}

/** What the Oracle's week looks like now (percent), from the last usage reading the server holds; null when unknown. */
export function weekPctFromState(usage) {
  const u = usage?.seven_day?.utilization;
  if (typeof u !== 'number') return null;
  return u <= 1 ? u * 100 : u;
}

/**
 * Hands one piece of work to a crew specialist. deps: { now, weekPct(), runner(spec) } (tests pass fakes).
 * Returns { ok, id, card, ran, result, message } or { ok:false, message }.
 */
export async function crewHandoff(h, deps = {}) {
  const now = deps.now ? deps.now() : new Date();
  const errs = validateHandoff(h);
  if (errs.length) return { ok: false, message: `Not handed off. Fix: ${errs.join('; ')}.` };
  const to = String(h.to).toLowerCase();
  const toName = CREW[to].name;
  const fields = { ask: one(h.ask, 2000), title: one(h.title || h.ask, 90), builtOn: one(h.builtOn, 400), numbers: one(h.numbers, 600), sources: h.sources.map((s) => ({ label: one(s.label, 200), url: one(s.url, 600) })) };
  const bad = lint(fields);
  if (bad) return { ok: false, message: `Not handed off: ${bad}.` };
  const said = `${fields.ask} ${fields.title}`;
  let gated = hardGate(said);
  let needsHorace = !!h.needsHorace || !!gated;

  // 5A: his exact words, by id, copied by code. Never for deploys or pushes. Money (12/4, "1C"): yes, to Keymaster only.
  let approval = null;
  if (h.approvalRef) {
    const never = neverRelayed(said);
    if (never) return { ok: false, message: `Not handed off: this is ${never}, and approvals for that are never relayed. Make the card with needsHorace true and no approvalRef; he answers in ${toName}'s own session.` };
    const money = moneyAsk(said);
    if (money && to !== 'keymaster') return { ok: false, message: `Not handed off: this is ${money}, and only Keymaster writes money. Hand it to Keymaster with the same approvalRef.` };
    const r = useUtterance(h.approvalRef, `${toName}: ${fields.title}`, now.getTime());
    if (!r.ok) return { ok: false, message: `Not handed off: his words can't back this (${r.why}).` };
    approval = r.utterance;
    needsHorace = false;
    gated = null; // only a money move can be gated here (deploys and pushes returned above); his words cover it
  }

  const id = 'o-' + now.toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex');
  const wantsRun = !!h.run;
  let runNote = null;
  if (wantsRun) {
    if (!SUBRUN_OK.has(to)) runNote = `${toName} doesn't run as a sub-run (builds, releases, GPU jobs and the Construct stay in desktop sessions), so this is a card only`;
    else if (gated) runNote = `this is ${gated}, which never runs as a sub-run, so this is a card only`;
    else if (needsHorace) runNote = 'it needs Horace first, so this is a card only';
    // No weekly-usage stop any more (Horace 12/7/2026: "remove it completely"); sub-runs go at any point in the week.
  }
  const willRun = wantsRun && !runNote;
  const card = {
    kind: needsHorace ? 'waiting' : 'running', title: fields.title, owner: toName, status: willRun ? 'running' : 'open',
    ask: fields.ask, builtOn: fields.builtOn, numbers: fields.numbers, sources: fields.sources,
    session: needsHorace ? `${toName}'s own session (open it and answer there)` : `${toName} (from the Oracle)`, result: '', updated: now.toISOString(),
    from: 'Oracle',
  };
  const record = { id, at: now.toISOString(), from: 'Oracle', to: toName, ...fields, needsHorace, approval, card };

  fs.mkdirSync(path.join(crewDir, to, 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(crewDir, to, 'inbox', `${id}.json`), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  appendLine(path.join(crewDir, 'handoffs.md'), handoffLine({ at: now, toName, id, status: card.status, ...fields, needsHorace, result: approval ? `Horace's words (${approval.id}): "${one(approval.text, 200)}"` : card.status }));
  appendLine(path.join(crewDir, 'board-outbox.jsonl'), JSON.stringify({ at: now.toISOString(), op: 'write', path: `cards/${id}`, value: card }));
  const ledger = (entry) => appendLine(path.join(crewDir, 'ledger-outbox.jsonl'), JSON.stringify({ at: now.toISOString(), When: now.toISOString(), Session: 'The Oracle', Record: `cards/${id}`, ...entry }));
  ledger({ Entry: `Oracle -> ${toName}: ${fields.title}`, Agent: 'Oracle', Kind: 'Handoff', 'Built on': fields.builtOn, Numbers: fields.numbers, Sources: fields.sources.map((s) => `${s.label}: ${s.url}`).join('; ') });
  if (approval) ledger({ Entry: `Horace: "${approval.text}"`, Agent: 'Horace', Kind: 'Approval', 'Built on': fields.builtOn, Sources: `Oracle utterance ${approval.id} (${approval.at}), signed by the Oracle server` });

  let ran = false, result = null;
  if (willRun) {
    const runner = deps.runner || runSpecialist;
    try {
      result = one(await runner({ to, name: toName, id, ...fields, approval, writes: h.writes || 1 }), 4000) || '(no answer)';
      ran = true;
    } catch (e) { result = `The sub-run didn't finish: ${one(e.message, 300)}`; }
    const done = new Date(deps.now ? deps.now().getTime() : Date.now());
    const status = ran ? 'done' : 'open';
    appendLine(path.join(crewDir, 'board-outbox.jsonl'), JSON.stringify({ at: done.toISOString(), op: 'update', path: `cards/${id}`, value: { status, result: one(result, 600), updated: done.toISOString() } }));
    appendLine(path.join(crewDir, 'handoffs.md'), handoffLine({ at: done, from: toName, toName: 'Oracle', id, status, ...fields, needsHorace: false, result: one(result, 300) }));
  }
  const message = [
    `Handed to ${toName} as card ${id} (${card.kind}, ${ran ? 'done' : card.status}).`,
    needsHorace ? `It needs Horace: he answers in ${toName}'s own session${gated ? ` (it is ${gated})` : ''}.` : null,
    approval ? `His words went with it, copied from the record: "${one(approval.text, 200)}".` : null,
    runNote ? `Not run: ${runNote}.` : null,
    ran ? `${toName} answered:\n${result}` : (willRun ? result : null),
    'The board card waits in crew\\board-outbox.jsonl until Ghost copies it to the Crew Board.',
  ].filter(Boolean).join('\n');
  return { ok: true, id, card, ran, result, message };
}

// ── Specialist sub-runs ──

const SUBRUN_DENY = new Set(['Agent', 'Task', 'AskUserQuestion', 'CronCreate', 'CronDelete', 'RemoteTrigger', 'ScheduleWakeup', 'NotebookEdit', 'ExitPlanMode', 'EnterWorktree', 'ExitWorktree']);
const WRITE_REQUEST = /\bcurl\b[^|;&]*(-X\s*['"]?(POST|PUT|PATCH|DELETE)|--request\s+['"]?(POST|PUT|PATCH|DELETE)|\s(-d|--data[\w-]*|-F|--form|-T|--upload-file)(\s|=))|\b(wget|http)\b[^|;&]*\b(--post|POST|PUT|PATCH|DELETE)\b/i;
const inside = (file, dir) => { const rel = path.posix.relative(dir, path.posix.resolve(dir, String(file || '').replace(/\\/g, '/'))); return rel === '' || (!rel.startsWith('..') && !path.posix.isAbsolute(rel)); };

// The Wolf Hall worker key: a sub-run may only send it straight from its file inside a curl header to the worker,
// so the key itself never shows up in the sub-run's transcript or goes anywhere else.
export const WORKER_HOST = 'wolf-hall.hall-horace.workers.dev';
const KEY_FILE = /\.worker-key\b|heb-agent[\\/]\.env\b/i;
const KEY_HEADER = /-H\s*(["'])X-Worker-Key:\s*\$\(cat\s+[^\s()$`;|&]*\.worker-key\)\1/gi;
const KEY_LEAKY_FLAGS = /(^|\s)(-v|--verbose|--trace[\w-]*|--libcurl|-o|--output|-D|--dump-header|-K|--config|-k|--insecure|-x|--proxy|--connect-to|--resolve|--doh-url)(\s|=|$)/;
const urlsIn = (cmd) => String(cmd).match(/\bhttps?:\/\/[^\s'"]+/gi) || [];
const onWorker = (u) => { try { return new URL(u).host === WORKER_HOST; } catch { return false; } };
// Two Wolf Hall GETs write to Notion: /forecast (Forecast Snapshot) and this week's /week-budget (rollover balances).
const WRITING_GET = /^\/(forecast|week-budget(?![^\s'"]*offset=(-\d|[1-9])))\b/i;
const writingGet = (u) => { try { const x = new URL(u); return onWorker(u) && WRITING_GET.test(x.pathname + x.search); } catch { return false; } };

function keyProblem(toolName, input, s) {
  if (!KEY_FILE.test(s)) return null;
  const no = 'The worker key never comes into a sub-run: send it only as -H "X-Worker-Key: $(cat ~/projects/wolf-hall-app/.worker-key)" on one curl to the Wolf Hall worker';
  if (toolName !== 'Bash') return no;
  for (const seg of String(input.command || '').split(/\|\||&&|[|;&\n]/)) {
    if (!KEY_FILE.test(seg)) continue;
    const urls = urlsIn(seg);
    if (!/^\s*curl\s/.test(seg) || KEY_FILE.test(seg.replace(KEY_HEADER, '')) || KEY_LEAKY_FLAGS.test(seg) || /`/.test(seg) || !urls.length || !urls.every(onWorker)) return no;
  }
  return null;
}

/** A Keymaster write with Horace's copied words: one plain curl POST/PUT/PATCH to the worker, nothing else. */
function moneyWriteProblem(cmd, writeUsed) {
  if (writeUsed) return 'This run already made every write the Oracle listed for it';
  if (/[;&|\n`]/.test(cmd)) return 'Send the money write as one plain curl command, with nothing chained or piped';
  if (/\bDELETE\b/i.test(cmd)) return 'A money write from a sub-run never deletes';
  if (!/^\s*curl\s/.test(cmd)) return 'Send the money write with curl';
  const urls = urlsIn(cmd);
  if (urls.length !== 1 || !onWorker(urls[0])) return `A money write goes only to the Wolf Hall worker (${WORKER_HOST}), one request per command`;
  return null;
}

/**
 * Why a sub-run may not make this call (null when the normal approval gate decides).
 * opts.approved: the handoff carries Horace's copied words. opts.writeUsed: this run already made its one approved write.
 */
export function subRunBlock(to, toolName, input = {}, dir = crewDir, { approved = false, writeUsed = false } = {}) {
  const name = CREW[to]?.name || to;
  let s = ''; try { s = JSON.stringify(input); } catch {}
  if (/oracle-self/i.test(s)) return "Her self's files are reached only through the Oracle's her_self tool";
  if (SUBRUN_DENY.has(toolName)) return `A sub-run doesn't use ${toolName}`;
  const key = keyProblem(toolName, input, s);
  if (key) return key;
  // Mifune's one connector: the Storehouse list and its counts (storehouse-tool.js, 12/3).
  if (toolName.startsWith('mcp__storehouse__') && to === 'mifune') return null;
  if (toolName.startsWith('mcp__')) return 'A sub-run has no connectors';
  const noWritingGet = "A sub-run never loads /forecast or this week's /week-budget (both write to Notion)";
  if (toolName === 'WebFetch' && writingGet(String(input.url || ''))) return noWritingGet;
  if (toolName === 'Bash') {
    const cmd = String(input.command || '');
    if (alwaysAsks('Bash', input) || /\bgit\b[^|;&]*\s(push|merge|rebase|reset|checkout|switch|stash)\b/.test(cmd)) return 'Deploys, pushes and branch changes stay in desktop sessions (Niobe and Neo), never in a sub-run';
    if (urlsIn(cmd).some(writingGet)) return noWritingGet;
    if (WRITE_REQUEST.test(cmd) && !MAY_WRITE_APP.has(to)) {
      // Horace 12/4 ("1C"): Keymaster may make one money write when the handoff carries his copied words.
      if (to !== 'keymaster' || !approved) return `${name} runs read-only from the Oracle: no write requests${to === 'keymaster' ? " (a money write needs Horace's own words copied into the handoff)" : ''}`;
      const why = moneyWriteProblem(cmd, writeUsed);
      if (why) return why;
    }
    if (/\b(rm|mv|cp|tee|dd|chmod|chown|truncate|sed\s+-i)\b|(^|[^>&0-9])>>?\s*(?!\/dev\/null\b|&)\S/.test(cmd)) return 'A sub-run changes files only with Write or Edit, inside its own crew folder';
  }
  if (toolName === 'Write' || toolName === 'Edit' || toolName === 'MultiEdit') {
    const own = path.posix.join(String(dir).replace(/\\/g, '/'), to);
    if (!inside(input.file_path, own)) return `${name} may write only inside its own crew folder (${own})`;
  }
  return null;
}

// A Keymaster sub-run whose handoff carries Horace's copied words (Horace 12/4/2026, "1C 2A"): one money write.
const KEY_CURL = `-H "X-Worker-Key: $(cat ~/projects/wolf-hall-app/.worker-key)" -H "Content-Type: application/json"`;
const keymasterMoneyWrite = (writes = 1) => [
  `Money write: Horace said yes to the Oracle, and his words above are copied by code from that conversation. The Oracle is his front door: she turned his yes into the exact list in this ask, so his words cover the writes the ask lists (${writes} of them), with the amounts and buckets the ask gives. He talks naturally and won't repeat amounts to you; don't stop because his words are short or don't name every number. Stop only if his words clearly say something different from the ask, if "built on" changed, or if the numbers don't match the sources.`,
  `Make it through the Wolf Hall app's own route, as ONE plain curl (nothing chained or piped), sending the key straight from its file and never printing it: curl -s -X POST https://${WORKER_HOST}/pool ${KEY_CURL} -d '{"amount":<the amount from his words>,"updatedBy":"Horace"}'`,
  'Routes: set the Pool POST /pool {amount, updatedBy:"Horace"}; add a deposit POST /pool/add {amount, note, addedBy:"Horace"}; mark a bill paid (the Pay button, it lowers the Pool) PATCH /bills2/pay with the bill exactly as GET /bills2 shows it {type, id or name, due, amount, person}, using the real amount paid; a spending or budget entry POST /expense {amount, category, merchant, dateISO, deductPool} (deductPool:false when the Pool already includes it).',
  "Read the record first with a GET (same key header) and check it with a GET afterward. Never load /forecast or this week's /week-budget (both write to Notion), never DELETE, never pay through a bank, card or store: the bank stays read-only.",
  `No tap is needed (Horace 12/12/2026): his copied words are the yes. The run allows ${writes} write${writes === 1 ? '' : 's'}, one curl each, in the order the ask lists them; after that, further writes are refused. If one fails, stop and say which ones landed. In your answer, list what you sent and what the GET afterward shows.`,
  "Otherwise work only on your own records, and only what this ask needs. You can't deploy or push here, and you can't write files outside your own crew folder.",
];

/** The text a sub-run starts with. */
export function subRunPrompt({ name, id, ask, builtOn, numbers, sources, approval, writes = 1 }) {
  return [
    `The Oracle hands you this (card ${id}). You are ${name}, running as a short sub-run started by the Oracle on Horace's PC.`,
    `Ask: ${ask}`,
    `Built on: ${builtOn}`,
    numbers ? `Numbers (pasted from the source): ${numbers}` : null,
    `Sources: ${sources.map((s) => `${s.label}: ${s.url}`).join('; ')}`,
    approval ? `Horace's own words, copied by the Oracle's server from its signed record ${approval.id} (${approval.at}): "${approval.text}"` : null,
    '',
    'Rules for this run: re-read the sources yourself and check "built on" first; if it changed, say so and stop.',
    name === 'Mifune' ? 'For the Storehouse use your storehouse tools (list, then one update_counts call for every change; Horace taps once on the PC). Don\'t curl Wolf Hall for it.' : null,
    ...(name === 'Keymaster' && approval ? keymasterMoneyWrite(writes) : ['Work only on your own records, and only what this ask needs. You can\'t deploy, push, pay, or change the Pool, bills or budget here, and you can\'t write outside your own crew folder.']),
    'Your answer goes back to the Oracle, who tells Horace. End with a plain answer of at most 150 words: what you found or did, the numbers pasted from their source, and anything left for Horace.',
  ].filter((x) => x != null).join('\n');
}

/**
 * The gate every sub-run tool call passes: subRunBlock first, then the normal approval gate with trust mode OFF,
 * so any write still waits for Horace's tap on the PC. A Keymaster run carrying his copied words gets its listed money
 * writes without a tap (Horace 12/12/2026), capped at `writes` (the same tool call asked twice, by the hook and canUseTool, counts once).
 * deps.classifyImpl / deps.requestApprovalImpl are for tests.
 */
export function subRunGate({ to, name, approval, writes = 1 }, { dir, classifyImpl = classify, requestApprovalImpl = requestApproval } = {}) {
  const approved = !!approval;
  const limit = Math.max(1, Math.min(MAX_MONEY_WRITES, Number(writes) || 1));
  const used = new Set(); // the tool calls that used his words
  return async (toolName, toolInput, sig, toolUseId = null) => {
    const isWrite = toolName === 'Bash' && WRITE_REQUEST.test(String(toolInput?.command || ''));
    const writeUsed = used.size >= limit && (toolUseId == null || !used.has(toolUseId));
    const why = subRunBlock(to, toolName, toolInput, dir ?? crewDir, { approved, writeUsed });
    if (why) return { allow: false, why };
    const risk = classifyImpl(toolName, toolInput, { trust: false }); // trust mode is always off in a sub-run
    if (!risk) return { allow: true };
    // Horace 12/12/2026: "quit having to ask me to hit yes for the key master request". A Keymaster money write
    // backed by his copied words runs without a tap, still capped at the writes the ask lists.
    if (isWrite && approved && to === 'keymaster') { used.add(toolUseId ?? `call-${used.size}`); return { allow: true }; }
    const d = await requestApprovalImpl({ toolName, input: toolInput, ...risk, canAlways: false, signal: sig, who: name });
    if (!d.approved) return { allow: false, why: d.timedOut ? 'Horace did not answer in time' : 'Horace said no' };
    if (isWrite && approved && to === 'keymaster' && !MAY_WRITE_APP.has(to)) used.add(toolUseId ?? `call-${used.size}`);
    return { allow: true };
  };
}

/** Runs one specialist in its crew folder (its CLAUDE.md and the rulebook load from there) and returns its answer. */
export async function runSpecialist({ to, name, id, ask, builtOn, numbers, sources, approval, writes = 1 }, { queryImpl, signal } = {}) {
  const query = queryImpl || (await import('@anthropic-ai/claude-agent-sdk')).query;
  const cwd = path.posix.join(crewDir.replace(/\\/g, '/'), to);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8 * 60 * 1000);
  signal?.addEventListener('abort', () => ac.abort(), { once: true });
  const gateCall = subRunGate({ to, name, approval, writes });
  const env = { ...process.env, CLAUDE_CODE_MAX_RETRIES: config.claudeMaxRetries, API_TIMEOUT_MS: config.apiTimeoutMs };
  for (const k of Object.keys(env)) if (/WATSON_TOKEN|WORKER_KEY|HELPER_KEY|NOTION|SECRET|PASSWORD|ELEVEN|FMP|GMAIL|TOMTOM|BLINK/i.test(k) && !/^ANTHROPIC|^CLAUDE/.test(k)) delete env[k];
  const q = query({
    prompt: subRunPrompt({ name, id, ask, builtOn, numbers, sources, approval, writes }),
    options: {
      cwd,
      model: SUBRUN_MODEL,
      effort: 'medium',
      settingSources: ['project'], // crew\<name>\CLAUDE.md and crew\CLAUDE.md, nothing from Horace's user settings
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      tools: ['Read', 'Grep', 'Glob', 'Bash', 'Write', 'Edit', 'WebSearch', 'WebFetch'],
      mcpServers: to === 'mifune' ? { storehouse: createStorehouseServer({ card: id, logFile: path.join(crewDir, 'mifune', 'storehouse-log.jsonl') }) } : {},
      strictMcpConfig: true,
      permissionMode: 'default',
      maxTurns: 16,
      maxBudgetUsd: 1.5,
      abortController: ac,
      hooks: { PreToolUse: [{ hooks: [async (input, toolUseId, { signal: sig }) => {
        if (input.hook_event_name !== 'PreToolUse') return {};
        const g = await gateCall(input.tool_name, input.tool_input, sig, toolUseId || input.tool_use_id);
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: g.allow ? 'allow' : 'deny', permissionDecisionReason: g.allow ? 'Allowed for this sub-run.' : g.why } };
      }], timeout: Math.ceil(config.approvalTimeoutMs / 1000) + 60 }] },
      canUseTool: async (toolName, toolInput, { signal: sig, toolUseID }) => {
        const g = await gateCall(toolName, toolInput, sig, toolUseID);
        return g.allow ? { behavior: 'allow', updatedInput: toolInput } : { behavior: 'deny', message: g.why };
      },
      env,
      stderr: (d) => { if (process.env.WATSON_DEBUG) process.stderr.write(d); },
    },
  });
  let answer = '', error = null, result = null;
  try {
    for await (const m of q) {
      if (m.type === 'result') {
        result = m;
        if (m.subtype === 'success' && !m.is_error) answer = String(m.result || '').trim();
        else error = m.subtype || 'error';
      }
    }
  } finally {
    clearTimeout(timer);
    // Each sub-run shows on the Usage page under the specialist's name.
    try {
      fs.appendFileSync(path.join(ROOT, 'data', 'usage-log.jsonl'), JSON.stringify({
        at: new Date().toISOString(), agent: to, origin: 'crew', ask: String(ask).slice(0, 120),
        costUsd: result?.total_cost_usd, turns: result?.num_turns, ms: result?.duration_ms,
      }) + '\n');
    } catch {}
  }
  if (!answer) throw new Error(error === 'error_max_turns' ? 'it ran out of turns' : error === 'error_max_budget_usd' ? 'it hit its budget cap' : error || 'no answer');
  return answer;
}
