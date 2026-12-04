// The crew bridge (front-door step 3, 12/3/2026): the Oracle is Horace's only door, and she hands work to the 14 crew
// specialists through this code, not through chat. Horace's answers 12/3: 2A sub-runs as needed (Sonnet, capped,
// none past 80% of the week), 3A only read-or-own-record specialists run as sub-runs, 4A Ghost copies the outboxes
// when his session is opened, 5A his exact words travel by id, 1C approvals only from the PC.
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
export const WEEK_STOP_PCT = 80; // 2A: no sub-runs once the week passes 80%
export const SUBRUN_MODEL = 'claude-sonnet-5-5';

let crewDir = process.env.WATSON_CREW_DIR || '/mnt/c/Users/Owner/Documents/crew';
/** Tests point this at a temp folder. */
export function setCrewDir(d) { crewDir = d; }
export function getCrewDir() { return crewDir; }

// Never relayed and never a sub-run: deploys, pushes and money moves need his word in the session that does it.
const HARD_GATED = [
  [/\b(deploy|deploying|redeploy|ship (it )?live|release|roll ?back)\b/i, 'a deploy or release'],
  [/\bfree your mind\b|\bgit push\b|\bpush\b[^.]{0,30}\b(github|main|origin|remote)\b/i, 'a push to GitHub'],
  [/\b(pay|paying|payment|transfer|send money|move money|refund|charge|withdraw|deposit)\b/i, 'a money move'],
];
// A Pool, bills or budget change: his words for it are never relayed either. It doesn't stop a sub-run, because a
// sub-run can't write money records anyway (Keymaster runs read-only from her), so his what-ifs still run.
const MONEY_WRITE = /\b(pool|bills?|budget|forecast)\b[^.]{0,40}\b(add|set|change|update|apply|write|edit|remove|delete|log)\b|\b(add|set|change|update|apply|write|edit|remove|delete|log)\b[^.]{0,40}\b(pool|bills?|budget|forecast)\b/i;
/** Deploys, pushes and money moves: always a waiting card for his own session, never relayed, never a sub-run. */
export function hardGate(text) {
  for (const [re, what] of HARD_GATED) if (re.test(String(text || ''))) return what;
  return null;
}
/** What his relayed words may never cover: everything hardGate covers, plus Pool, bills or budget changes. */
export function neverRelayed(text) {
  return hardGate(text) || (MONEY_WRITE.test(String(text || '')) ? 'a change to the Pool, bills or budget' : null);
}

// Things that never go into a handoff, a card or the Ledger (crew rulebook and the crew-handoff skill).
const NEVER_WRITE = [
  [/botanical/i, 'Botanical is private and is never written anywhere'],
  [/\b(password|passcode|pin code|\bPIN\b|one-time code|otp)\b/i, 'passwords, PINs and codes never go in a handoff'],
  [/\b\d(?:[ -]?\d){11,18}\b/, 'full account or card numbers never go in a handoff'],
];
export function lint(fields) {
  const all = JSON.stringify(fields);
  for (const [re, why] of NEVER_WRITE) if (re.test(all)) return why;
  return null;
}

const one = (s, n) => String(s ?? '').replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Checks the rulebook's handoff fields. Returns a list of problems (empty when it's fine). */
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
  const gated = hardGate(`${fields.ask} ${fields.title}`);
  let needsHorace = !!h.needsHorace || !!gated;

  // 5A: his exact words, by id, copied by code. Never for deploys, pushes or money moves.
  let approval = null;
  if (h.approvalRef) {
    const never = neverRelayed(`${fields.ask} ${fields.title}`);
    if (never) return { ok: false, message: `Not handed off: this is ${never}, and approvals for that are never relayed. Make the card with needsHorace true and no approvalRef; he answers in ${toName}'s own session.` };
    const r = useUtterance(h.approvalRef, `${toName}: ${fields.title}`, now.getTime());
    if (!r.ok) return { ok: false, message: `Not handed off: his words can't back this (${r.why}).` };
    approval = r.utterance;
    needsHorace = false;
  }

  const id = 'o-' + now.toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex');
  const wantsRun = !!h.run;
  let runNote = null;
  if (wantsRun) {
    if (!SUBRUN_OK.has(to)) runNote = `${toName} doesn't run as a sub-run (builds, releases, GPU jobs and the Construct stay in desktop sessions), so this is a card only`;
    else if (gated) runNote = `this is ${gated}, which never runs as a sub-run, so this is a card only`;
    else if (needsHorace) runNote = 'it needs Horace first, so this is a card only';
    else {
      const wk = deps.weekPct ? deps.weekPct() : null;
      if (wk != null && wk >= WEEK_STOP_PCT) runNote = `the week is ${Math.round(wk)}% used (sub-runs stop at ${WEEK_STOP_PCT}%), so this is a card only`;
    }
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
      result = one(await runner({ to, name: toName, id, ...fields, approval }), 4000) || '(no answer)';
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

/** Why a sub-run may not make this call (null when the normal approval gate decides). */
export function subRunBlock(to, toolName, input = {}, dir = crewDir) {
  const name = CREW[to]?.name || to;
  let s = ''; try { s = JSON.stringify(input); } catch {}
  if (/oracle-self/i.test(s)) return "Her self's files are reached only through the Oracle's her_self tool";
  if (SUBRUN_DENY.has(toolName)) return `A sub-run doesn't use ${toolName}`;
  // Mifune's one connector: the Storehouse list and its counts (storehouse-tool.js, 12/3).
  if (toolName.startsWith('mcp__storehouse__') && to === 'mifune') return null;
  if (toolName.startsWith('mcp__')) return 'A sub-run has no connectors';
  if (toolName === 'Bash') {
    const cmd = String(input.command || '');
    if (alwaysAsks('Bash', input) || /\bgit\b[^|;&]*\s(push|merge|rebase|reset|checkout|switch|stash)\b/.test(cmd)) return 'Deploys, pushes and branch changes stay in desktop sessions (Niobe and Neo), never in a sub-run';
    if (WRITE_REQUEST.test(cmd) && !MAY_WRITE_APP.has(to)) return `${name} runs read-only from the Oracle: no write requests`;
    if (/\b(rm|mv|cp|tee|dd|chmod|chown|truncate|sed\s+-i)\b|(^|[^>&0-9])>>?\s*(?!\/dev\/null\b|&)\S/.test(cmd)) return 'A sub-run changes files only with Write or Edit, inside its own crew folder';
  }
  if (toolName === 'Write' || toolName === 'Edit' || toolName === 'MultiEdit') {
    const own = path.posix.join(String(dir).replace(/\\/g, '/'), to);
    if (!inside(input.file_path, own)) return `${name} may write only inside its own crew folder (${own})`;
  }
  return null;
}

/** The text a sub-run starts with. */
export function subRunPrompt({ name, id, ask, builtOn, numbers, sources, approval }) {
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
    'Work only on your own records, and only what this ask needs. You can\'t deploy, push, pay, or change the Pool, bills or budget here, and you can\'t write outside your own crew folder.',
    'Your answer goes back to the Oracle, who tells Horace. End with a plain answer of at most 150 words: what you found or did, the numbers pasted from their source, and anything left for Horace.',
  ].filter((x) => x != null).join('\n');
}

/** Runs one specialist in its crew folder (its CLAUDE.md and the rulebook load from there) and returns its answer. */
export async function runSpecialist({ to, name, id, ask, builtOn, numbers, sources, approval }, { queryImpl, signal } = {}) {
  const query = queryImpl || (await import('@anthropic-ai/claude-agent-sdk')).query;
  const cwd = path.posix.join(crewDir.replace(/\\/g, '/'), to);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 8 * 60 * 1000);
  signal?.addEventListener('abort', () => ac.abort(), { once: true });
  const gateCall = async (toolName, toolInput, sig) => {
    const why = subRunBlock(to, toolName, toolInput);
    if (why) return { allow: false, why };
    const risk = classify(toolName, toolInput, { trust: false }); // trust mode is always off in a sub-run
    if (!risk) return { allow: true };
    const d = await requestApproval({ toolName, input: toolInput, ...risk, canAlways: false, signal: sig, who: name });
    return d.approved ? { allow: true } : { allow: false, why: d.timedOut ? 'Horace did not answer in time' : 'Horace said no' };
  };
  const env = { ...process.env, CLAUDE_CODE_MAX_RETRIES: config.claudeMaxRetries, API_TIMEOUT_MS: config.apiTimeoutMs };
  for (const k of Object.keys(env)) if (/WATSON_TOKEN|HELPER_KEY|NOTION|SECRET|PASSWORD|ELEVEN|FMP|GMAIL|TOMTOM|BLINK/i.test(k) && !/^ANTHROPIC|^CLAUDE/.test(k)) delete env[k];
  const q = query({
    prompt: subRunPrompt({ name, id, ask, builtOn, numbers, sources, approval }),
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
      hooks: { PreToolUse: [{ hooks: [async (input, _id, { signal: sig }) => {
        if (input.hook_event_name !== 'PreToolUse') return {};
        const g = await gateCall(input.tool_name, input.tool_input, sig);
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: g.allow ? 'allow' : 'deny', permissionDecisionReason: g.allow ? 'Allowed for this sub-run.' : g.why } };
      }], timeout: Math.ceil(config.approvalTimeoutMs / 1000) + 60 }] },
      canUseTool: async (toolName, toolInput, { signal: sig }) => {
        const g = await gateCall(toolName, toolInput, sig);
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
