#!/usr/bin/env node
// Radar end-to-end check for go-live (Horace 12/4). Uses the PC's helper key, the same way the Oracle does, and prints
// every step's result:
//   1. GET /radar/queue            -> the Worker answers, its rules (cheap cap) and any Scan now / shared links waiting
//   2. a real sweep (kind "test")  -> each source tried and its count, the AI pass, how many finds kept and why
//   3. POST /radar/finds           -> created / updated / skipped (with reasons), and EVERY push with its per-phone result
//   4. GET /radar/finds            -> the posted finds are really in the deck
// Usage (from the watson folder):  node scripts/radar-e2e.mjs            (posts for real: finds go on Jake's deck, he gets pushes)
//                                  node scripts/radar-e2e.mjs --dry      (steps 1-2 only: nothing is posted, nobody is pushed)
// Exit code 0 only if every step passed. Nothing here touches money; it only calls the radar's own routes.
import { radarFetch, runSweep, logRun, DEFAULT_RULES } from '../server/radar.js';

const dry = process.argv.includes('--dry');
let ok = true;
const step = (n, label, good, detail) => { console.log(`${good ? 'OK  ' : 'FAIL'} ${n}. ${label}${detail ? `\n       ${detail}` : ''}`); if (!good) ok = false; };

const q = await radarFetch('GET', '/radar/queue').catch((e) => ({ status: 0, body: e.message, json: null }));
step(1, 'GET /radar/queue (helper key)', q.status === 200 && q.json?.ok, q.status === 200
  ? `cheap cap $${q.json.rules?.cheap?.cap}/$${q.json.rules?.cheap?.bigCap}; Scan now waiting: ${q.json.scan ? `yes (${q.json.scan.by})` : 'no'}; shared links waiting: ${(q.json.links || []).length}`
  : `HTTP ${q.status} ${String(q.body).slice(0, 200)}`);
if (!ok) process.exit(1);

let entry;
try {
  entry = await runSweep({ kind: 'test', rules: { ...DEFAULT_RULES, ...(q.json.rules || {}) }, dryRun: dry });
  step(2, `sweep (${dry ? 'dry run' : 'for real'})`, true, `sources: ${JSON.stringify(entry.sources)}; candidates ${entry.candidates}; kept ${entry.kept}${entry.widened ? ` (${entry.widened})` : ''}`);
} catch (e) {
  step(2, 'sweep', false, `${e.message}${e.report ? ` | sources ${JSON.stringify(e.report)}` : ''}`);
  process.exit(1);
}
if (dry) { for (const f of (entry.finds || []).slice(0, 15)) console.log(`       - ${f.free ? 'FREE' : '$' + f.price} ${f.title} (${f.town || '?'}) ${f.url}`); process.exit(ok ? 0 : 1); }

logRun(entry);
step(3, 'POST /radar/finds', !!entry.posted, `created ${entry.posted?.created}, updated ${entry.posted?.updated}, skipped ${entry.posted?.skipped}${(entry.skippedWhy || []).length ? ` (${entry.skippedWhy.map((s) => s.why).join('; ')})` : ''}`);
for (const p of entry.pushes || []) {
  const phones = (p.results || []).map((r) => `${r.person} ${r.status}`).join(', ') || 'no phone on file';
  step('3p', `push "${p.what}"`, !p.error && p.delivered > 0, p.error ? p.error : `delivered to ${p.delivered} of ${p.tried} phone(s): ${phones}`);
}
if (!(entry.pushes || []).length) step('3p', 'a push went out', false, 'no push was sent (the Worker sends one per best find plus a summary on every sweep)');

const f = await radarFetch('GET', '/radar/finds?all=1').catch((e) => ({ status: 0, body: e.message, json: null }));
const have = new Set((f.json?.finds || []).map((x) => x.url));
const missing = (entry.urls || []).filter((u) => !have.has(u));
step(4, 'GET /radar/finds shows them', f.status === 200 && !missing.length, f.status === 200 ? `${(f.json.finds || []).length} cards on the deck; ${missing.length ? `missing: ${missing.join(', ')}` : 'every new find is there'}; last sweep: ${JSON.stringify(f.json.last?.run || null)}` : `HTTP ${f.status}`);
console.log(ok ? '\nALL STEPS PASSED' : '\nSOME STEPS FAILED');
process.exit(ok ? 0 : 1);
