// Helper watch (12/14 Night Shift, Horace 12/13): she never says "still working" about a helper that died.
// On 12/11 the D&D builder helpers died at a context reset and she kept telling Horace they were building for ~45 min.
// Every helper she starts (a builder subagent, a workflow, a crew sub-run) is tracked here with a heartbeat: its last
// step, the files it touched and the commits it made. A helper is flagged when
//   - its process is gone: her conversation was reset, rolled over or crashed, or the Oracle restarted (the list is
//     saved in data/helpers.json, so after a restart every helper that was still running is marked stopped), or
//   - the SDK says it ended (failed or stopped), or
//   - it goes quiet past its ETA (or 10 min with no step when it has none).
// Each flag becomes one note into her running turn (or the front of her next one): "X stopped, here's what it
// finished", and a row on her status wall. Cheap: plain bookkeeping on events that already go by.
import fs from 'node:fs';
import path from 'node:path';
import { cleanWords, plainWords } from './live-line.js';

export const QUIET_MS = 10 * 60 * 1000; // no step this long (and past any ETA) = gone quiet
export const KEEP_MS = 60 * 60 * 1000; // ended helpers stay on the wall this long
const MAX_KEEP = 20;
const HELPER_TOOLS = new Set(['Agent', 'Task', 'Workflow']);

const BASE = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';

/** Is this top-level tool call a helper? Returns { kind, what, background } or null. */
export function helperFromToolUse(name, input = {}) {
  const i = input || {};
  if (HELPER_TOOLS.has(name)) {
    const kind = name === 'Workflow' ? 'workflow' : 'agent';
    const what = cleanWords(i.description || i.name || (kind === 'workflow' ? 'a workflow' : 'a helper'), 70);
    // Workflows always run in the background; subagents do by default unless run_in_background is false.
    const background = kind === 'workflow' ? true : i.run_in_background !== false;
    return { kind, what, background };
  }
  if (name === 'mcp__watson__crew_handoff' && i.run === true) {
    const who = cleanWords(i.to || 'the crew', 20);
    return { kind: 'crew', what: `${who}${i.title ? `: ${cleanWords(i.title, 60)}` : ''}`, background: false };
  }
  return null;
}

/** "3 min", "1 h 5 min". */
function mins(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** What a helper got done, in plain words, from what it was seen doing. */
export function finishedWords(h) {
  const bits = [];
  if (h.summary) bits.push(`its own summary: ${cleanWords(h.summary, 200)}`);
  if (h.commits?.length) bits.push(`${h.commits.length} commit${h.commits.length > 1 ? 's' : ''}`);
  if (h.files?.length) bits.push(`changed ${h.files.slice(0, 6).join(', ')}${h.files.length > 6 ? ` and ${h.files.length - 6} more` : ''}`);
  if (!bits.length && h.steps?.length) bits.push(`last steps: ${h.steps.join('; ')}`);
  if (!bits.length) bits.push(h.stepCount ? `${h.stepCount} steps, nothing saved that I could see` : 'nothing I could see');
  return bits.join('; ');
}

const WHY = {
  gone: 'my conversation restarted, which ends every helper it started',
  restart: 'the Oracle restarted, which ends every helper that was running',
  failed: 'it failed',
  stopped: 'it was stopped',
};

/** The note for one flagged helper (not from Horace). */
export function alertLine(h, now) {
  const ran = mins((h.endedAt || now) - h.startedAt);
  if (h.state === 'quiet') {
    const eta = h.etaMinutes ? `, past its ${h.etaMinutes} min estimate` : '';
    return `"${h.what}" has gone quiet: no step for ${mins(now - h.lastAt)}${eta}. So far: ${finishedWords(h)}.`;
  }
  return `"${h.what}" STOPPED after ${ran} (${h.reasonText || WHY[h.reason] || h.reason || 'it ended'}). What it finished: ${finishedWords(h)}.`;
}

export function noteText(lines) {
  return '[Oracle system note, not from Horace: helper watch. '
    + lines.join(' ')
    + ' Never tell Neo a stopped helper is still working. In a sentence or two, tell him plainly what stopped and what it finished, and offer to restart the rest (a quiet one: check its files or commits before you say anything about it).]';
}

export class HelperWatch {
  constructor({ file = null, now = () => Date.now(), quietMs = QUIET_MS } = {}) {
    this.file = file; this.now = now; this.quietMs = quietMs;
    this.list = new Map(); // tool_use id -> helper
    this.byTask = new Map(); // SDK task_id -> tool_use id
    this.savedAt = 0;
  }

  /** On startup: helpers saved as running died with the old process. */
  load() {
    if (!this.file) return 0;
    let saved = [];
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')).helpers || []; } catch { return 0; }
    const t = this.now();
    let lost = 0;
    for (const h of saved) {
      if (!h?.id) continue;
      if (h.state === 'running' || h.state === 'quiet') { Object.assign(h, { state: 'stopped', reason: 'restart', endedAt: t, told: false }); lost++; }
      this.list.set(h.id, h);
    }
    this.#prune(); this.save(true);
    return lost;
  }

  save(force = false) {
    if (!this.file) return;
    const t = this.now();
    if (!force && t - this.savedAt < 15000) { this.dirty = true; return; }
    this.savedAt = t; this.dirty = false;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ at: new Date(t).toISOString(), helpers: [...this.list.values()] }, null, 1));
    } catch (e) { console.warn('  Helper watch could not save:', e.message); }
  }

  /** A top-level tool call went by. Returns the helper when it is one. */
  toolUse(id, name, input) {
    const h0 = helperFromToolUse(name, input);
    if (!h0 || !id || this.list.has(id)) return null;
    const t = this.now();
    const h = { id, ...h0, state: 'running', startedAt: t, lastAt: t, etaMinutes: null, steps: [], stepCount: 0, files: [], commits: [], summary: '', told: true };
    this.list.set(id, h);
    this.save(true);
    return h;
  }

  /** Her ETA from working_on applies to helpers that started in the last 2 minutes without one. */
  eta(minutes) {
    if (!(minutes > 0)) return;
    const t = this.now();
    for (const h of this.list.values()) if (h.state === 'running' && !h.etaMinutes && t - h.startedAt < 120000) h.etaMinutes = Math.round(minutes);
  }

  /** A step inside a helper (an SDK message with parent_tool_use_id). */
  step(parentId, name, input = {}) {
    const h = this.list.get(parentId);
    if (!h) return;
    const t = this.now();
    h.lastAt = t; h.stepCount++;
    if (h.state === 'quiet') { h.state = 'running'; h.told = true; }
    const words = plainWords(name, input);
    h.steps = [...h.steps, words].slice(-3);
    const file = (name === 'Write' || name === 'Edit' || name === 'MultiEdit') ? BASE(input.file_path) : '';
    if (file && !h.files.includes(file)) h.files.push(file);
    if (name === 'Bash' && /\bgit\b[^|;&]*\bcommit\b/.test(String(input.command || ''))) h.commits.push(t);
    this.save();
  }

  /** The SDK's own task bookends (task_started / task_progress / task_notification). */
  system(m) {
    if (!m || m.type !== 'system') return;
    const id = m.tool_use_id || this.byTask.get(m.task_id);
    if (m.task_id && m.tool_use_id) this.byTask.set(m.task_id, m.tool_use_id);
    const h = id && this.list.get(id);
    if (!h) return;
    if (m.subtype === 'task_progress') {
      h.lastAt = this.now();
      if (h.state === 'quiet') { h.state = 'running'; h.told = true; }
      if (m.summary) h.summary = String(m.summary).slice(0, 300);
      this.save();
    } else if (m.subtype === 'task_notification') {
      if (m.summary) h.summary = String(m.summary).slice(0, 300);
      if (m.status === 'completed') this.#end(h, 'done', 'done');
      else this.#end(h, 'stopped', m.reason === 'worker_restart' ? 'gone' : (m.status === 'failed' ? 'failed' : 'stopped'));
    }
  }

  /** The helper's tool call returned. A background helper only just launched, so it keeps running. */
  toolResult(id, isError = false) {
    const h = this.list.get(id);
    if (!h || h.state === 'done' || h.state === 'stopped') return;
    if (isError) return this.#end(h, 'stopped', 'failed');
    if (!h.background) this.#end(h, 'done', 'done');
  }

  /** Her session ended (reset, rollover, crash): every helper still running is gone with it. */
  sessionGone(reasonText = '') {
    let n = 0;
    for (const h of this.list.values()) {
      if (h.state !== 'running' && h.state !== 'quiet') continue;
      this.#end(h, 'stopped', 'gone', reasonText); n++;
    }
    return n;
  }

  #end(h, state, reason, reasonText = '') {
    h.state = state; h.reason = reason; h.endedAt = this.now();
    if (reasonText) h.reasonText = reasonText;
    h.told = state === 'done'; // a clean finish she already sees in its result; a stop needs telling
    this.#prune(); this.save(true);
  }

  #prune() {
    const t = this.now();
    for (const [id, h] of this.list) if (h.endedAt && h.told && t - h.endedAt > KEEP_MS) this.list.delete(id);
    const ended = [...this.list.values()].filter((h) => h.endedAt).sort((a, b) => a.endedAt - b.endedAt);
    while (this.list.size > MAX_KEEP && ended.length) this.list.delete(ended.shift().id);
  }

  /** Timer tick: flags helpers gone quiet. Returns the number of new flags. */
  check() {
    const t = this.now();
    let n = 0;
    for (const h of this.list.values()) {
      if (h.state !== 'running') continue;
      const quiet = t - h.lastAt;
      const pastEta = h.etaMinutes ? t - h.startedAt > h.etaMinutes * 60000 : true;
      if (quiet >= this.quietMs && pastEta) { h.state = 'quiet'; h.told = false; n++; }
    }
    if (n || this.dirty) this.save(true);
    return n;
  }

  /** The note for every flag she hasn't been told yet (marks them told), or ''. */
  takeNote() {
    const t = this.now();
    const lines = [];
    for (const h of this.list.values()) {
      if (h.told) continue;
      lines.push(alertLine(h, t));
      h.told = true;
    }
    if (!lines.length) return '';
    this.save(true);
    return noteText(lines);
  }

  hasNote() { for (const h of this.list.values()) if (!h.told) return true; return false; }

  /** Rows for her status wall: running and quiet helpers, plus ones that stopped in the last hour. */
  snapshot() {
    const t = this.now();
    const rows = [];
    for (const h of this.list.values()) {
      if (h.state === 'done') continue;
      if (h.endedAt && t - h.endedAt > KEEP_MS) continue;
      const text = h.state === 'running' ? `${h.what} (${mins(t - h.startedAt)} in)`
        : h.state === 'quiet' ? `${h.what}: quiet for ${mins(t - h.lastAt)}`
          : `${h.what}: stopped. Finished: ${finishedWords(h)}`;
      rows.push({ kind: h.kind, what: h.what, state: h.state, text: cleanWords(text, 200) });
    }
    return rows;
  }
}
