// Horace's exact words, kept by the server (front-door step 3, 12/3/2026; his answer 5A).
// Every message he sends the Oracle is written to data/utterances.jsonl the moment it arrives, before Claude sees it,
// with an HMAC from a key only this server holds (data/utterance.key, never in git). When the Oracle hands work to a
// crew specialist with his OK, she cites one of these by id and code copies the words; the model never types the quote,
// so a summary can't drift into an "approval" and words in an email or web page can't become one.
// A cited record must: verify, come from his PC (his answer 1C), be under 2 hours old, and not have been used before.
// Deploys and pushes are never relayed at all (crew_handoff refuses them). Money asks are relayed only to Keymaster
// (Horace 12/4/2026), and his write still waits for Horace's tap on the PC.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { DATA_DIR } from './config.js';

export const APPROVAL_TTL_MS = 2 * 60 * 60 * 1000;

// 12/16 (Night Shift): under `node --test` the log goes to a throwaway folder unless a test picks one. Before this, every
// npm test run on the PC wrote test lines ("hi", "good morning") into his real, signed log, where for 2 hours they could
// back a handoff as if he had said them.
let dir = process.env.NODE_TEST_CONTEXT ? fs.mkdtempSync(path.join(os.tmpdir(), 'utt-test-')) : DATA_DIR;
/** Tests point this at a temp folder. */
export function setUtteranceDir(d) { dir = d; key = null; }
const file = () => path.join(dir, 'utterances.jsonl');
const usedFile = () => path.join(dir, 'utterances-used.jsonl');
const keyFile = () => path.join(dir, 'utterance.key');

let key = null;
function hmacKey() {
  if (key) return key;
  try { key = Buffer.from(fs.readFileSync(keyFile(), 'utf8').trim(), 'hex'); } catch {}
  if (!key || key.length < 32) {
    key = crypto.randomBytes(32);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(keyFile(), key.toString('hex'), { mode: 0o600 });
  }
  return key;
}
const body = (u) => JSON.stringify([u.id, u.at, u.clientId, u.channel, !!u.fromPc, u.text]);
const sign = (u) => crypto.createHmac('sha256', hmacKey()).update(body(u)).digest('hex');

/** Records one message as it arrives. Returns the stored record (with its id). */
export function recordUtterance({ text, clientId = null, channel = 'oracle', fromPc = false, at = new Date() }) {
  const u = { id: 'u-' + crypto.randomBytes(6).toString('hex'), at: new Date(at).toISOString(), clientId: clientId ? String(clientId).slice(0, 64) : null, channel, fromPc: !!fromPc, text: String(text || '').slice(0, 4000) };
  u.sig = sign(u);
  fs.mkdirSync(dir, { recursive: true });
  try { if (fs.existsSync(file()) && fs.statSync(file()).size > 5_000_000) fs.renameSync(file(), file() + '.1'); } catch {}
  fs.appendFileSync(file(), JSON.stringify(u) + '\n');
  return u;
}

function readAll() {
  const out = [];
  for (const f of [file() + '.1', file()]) {
    let raw = '';
    try { raw = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch {} }
  }
  return out;
}
const verified = (u) => {
  if (!u || typeof u.sig !== 'string' || u.sig.length !== 64) return false;
  const want = Buffer.from(sign(u), 'hex');
  const got = Buffer.from(u.sig, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
};
const usedIds = () => {
  try { return new Set(fs.readFileSync(usedFile(), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l).id; } catch { return null; } })); } catch { return new Set(); }
};

// 12/15 per Horace ("anything you can do, the Oracle on my phone can do"): his signed-in Oracle screen in the app counts
// like the PC. Those are recorded with channel PHONE (signed, so it can't be changed later).
export const PHONE = 'phone';
const fromHorace = (u) => u.fromPc || u.channel === PHONE;
/** 12/16 (Night Shift): one of his Oracle-screen questions, recorded once and dated when he ASKED it, not when the PC got
 *  to it, so a question answered late (a stuck retry, a restart, Claude away) can't start a fresh 2-hour window. */
export function recordPhoneWords(chat, now = Date.now()) {
  const clientId = 'line:' + String(chat?.id || '');
  if (!chat?.id || readAll().some((u) => u.clientId === clientId)) return null;
  const asked = Date.parse(chat.askedAt || '');
  const at = Number.isFinite(asked) && asked <= now ? asked : now;
  return recordUtterance({ text: chat.question, clientId, channel: PHONE, at });
}
/** His last few messages from the PC or his phone that can still back a handoff (newest first): what the Oracle may cite. */
export function recentUtterances(n = 6, now = Date.now()) {
  const used = usedIds();
  return readAll().filter((u) => verified(u) && fromHorace(u) && now - Date.parse(u.at) < APPROVAL_TTL_MS && !used.has(u.id)).slice(-n).reverse()
    .map(({ id, at, text }) => ({ id, at, text }));
}

/**
 * Checks a cited id and, if it holds, marks it used for `scope` (single use). Returns { ok, utterance } or { ok:false, why }.
 */
export function useUtterance(id, scope, now = Date.now()) {
  const u = readAll().find((x) => x.id === String(id || ''));
  if (!u) return { ok: false, why: 'no message of his has that id' };
  if (!verified(u)) return { ok: false, why: 'that record does not match its signature, so it was changed after he said it' };
  if (!fromHorace(u)) return { ok: false, why: 'he said that on another device; approvals count only from the PC or his own Oracle screen' };
  if (now - Date.parse(u.at) >= APPROVAL_TTL_MS) return { ok: false, why: 'his words are more than 2 hours old; ask him again' };
  if (usedIds().has(u.id)) return { ok: false, why: 'those words already backed another handoff; each covers one action' };
  fs.appendFileSync(usedFile(), JSON.stringify({ id: u.id, scope: String(scope || '').slice(0, 200), at: new Date(now).toISOString() }) + '\n');
  return { ok: true, utterance: { id: u.id, at: u.at, text: u.text } };
}
