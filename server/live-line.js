// Her live line and stuck watchdog (12/12, Horace's notepad items 10 and 14). The wide "The Oracle is" tile on her
// desk says, in plain words, WHAT she is doing (from the latest activity event, or her own words through the
// working_on tool) and HOW LONG (time since the turn started, plus her ETA when she gave one). If she has been busy
// with no new step for 4 minutes, or runs 50% past her ETA, the tile turns amber ("Might be stuck") and she gets
// one internal nudge note per stall so she tells Horace.
// Cheap by design: every function here is a few string checks, run as events go by; nothing waits on it.

const BASE = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const SECRETISH = /(^\.env|\.env$|secret|token|credential|password|passwd|\.pem$|\.key$|worker-key|private|\.oracle-private)/i;

/** Strip anything that could carry a secret or a full path out of free text the model wrote (descriptions, titles). */
export function cleanWords(text, max = 90) {
  let t = String(text || '')
    .replace(/https?:\/\/\S+/gi, 'a web page')
    // a path keeps its file name ("1/2" or "and/or" are left alone)
    .replace(/\S*[\\/]\S*/g, (tok) => (/^(?:[A-Za-z]:|~|\.{0,2}[\\/])|[\\/].*[\\/]/.test(tok) ? BASE(tok) : tok))
    .replace(/\b(?:key|token|secret|password|pin|auth|bearer)\b\s*[:=]?\s*\S+/gi, (m) => m.split(/[\s:=]/)[0] + ' [hidden]')
    .replace(/\b[A-Za-z0-9_\-]{28,}\b/g, '[hidden]') // long key-like runs
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

function fileWords(verb, file) {
  const name = BASE(file);
  if (!name) return `${verb} a file`;
  if (SECRETISH.test(name)) return `${verb} a private settings file`;
  return `${verb} ${cleanWords(name, 50)}`;
}

/** A Bash command in plain words. Never echoes the command itself, only what kind of job it is. */
export function commandWords(command) {
  const c = String(command || '');
  if (/\bscripts\/predeploy\.sh\b/.test(c)) return 'Running the deploy pre-flight';
  if (/\bscripts\/deploy\.sh\b|\bwrangler\s+deploy\b|\bnetlify\s+deploy\b/.test(c)) return 'Deploying Wolf Hall';
  if (/\bnotify-update\.sh\b/.test(c)) return 'Telling everyone to refresh the app';
  if (/\bclaim-version\.sh\b/.test(c)) return 'Claiming a version number';
  if (/\bbuild-site\.sh\b/.test(c)) return 'Building the Wolf Hall site';
  if (/\bwrangler\s+(versions|deployments|tail)\b/.test(c)) return 'Checking the live worker';
  if (/\bwrangler\s+secret\b/.test(c)) return 'Changing a worker secret';
  if (/\b(npm\s+(run\s+)?test|node\s+--test|npx\s+(jest|vitest|playwright))\b/.test(c)) {
    if (/watson/i.test(c)) return 'Running my checks';
    if (/wolf-hall/i.test(c)) return 'Running the Wolf Hall tests';
    return 'Running the tests';
  }
  if (/\bnpm\s+run\s+check\b|\bnode\s+--check\b/.test(c)) return 'Checking the code for typos';
  if (/\bgit\b[^|;&]*\bpush\b/.test(c)) return 'Pushing the code to GitHub';
  if (/\bgit\b[^|;&]*\bcommit\b/.test(c)) return 'Saving the changes in git';
  if (/\bgit\b[^|;&]*\b(pull|fetch)\b/.test(c)) return 'Pulling the latest code';
  if (/\bgit\b[^|;&]*\b(merge|rebase|cherry-pick)\b/.test(c)) return 'Merging code';
  if (/\bgit\b[^|;&]*\b(status|diff|log|show|branch)\b/.test(c)) return 'Looking at the code changes';
  if (/\bcurl\b[^|;]*workers\.dev/.test(c)) return 'Checking the live Wolf Hall app';
  if (/\bcurl\b|\bwget\b/.test(c)) return 'Talking to a web service';
  if (/\bnpm\s+(install|ci)\b/.test(c)) return 'Installing packages';
  if (/\bpython3?\b/.test(c)) return 'Running a script';
  if (/^\s*sleep\b/.test(c)) return 'Waiting a moment';
  if (/^\s*(ls|cat|head|tail|grep|rg|find|wc|sed\s+-n)\b/.test(c)) return 'Looking through files';
  return 'Running a command';
}

const MCP_WORDS = {
  show_on_screen: 'Putting something on your screen', desk_handled: 'Tidying the desk', tasks: 'Updating the task board',
  search_log: 'Searching our log', now: 'Checking the time', remember: 'Saving a note about you', forget: 'Forgetting a note',
  list_memories: 'Reading my notes', her_self: 'Checking in with myself', search_past_conversations: 'Searching past conversations',
  list_claude_memories: 'Reading the Claude memory notes', wolf_hall: 'Reading the Wolf Hall app', jake_inbox: "Checking Jake's messages",
  provisions: 'Checking Provisions', morning: 'Working on your morning', system_state: 'Checking the whole system',
  network_check: 'Checking the internet', sleep_monitors: 'Dimming the monitors', blink: 'Checking the cameras',
  weather: 'Checking the weather', set_reminder: 'Setting a reminder', list_reminders: 'Reading the reminders',
  cancel_reminder: 'Cancelling a reminder', casino: 'Reading the Bonus Run', notepad: 'Jotting on the notepad', ideas: 'Updating the ideas board',
  dnd_table: 'Setting up the D&D table', school_attendance: 'Checking school attendance', workshop_chats: "Reading Jake's workshop chats",
  his_words: 'Looking up what you said', set_my_look: 'Changing my look',
};

/** One tool call in plain words for the status wall. Never shows secrets, keys or full paths. */
export function plainWords(toolName, input = {}) {
  const t = String(toolName || '');
  const i = input || {};
  switch (t) {
    case 'Bash': return commandWords(i.command);
    case 'Read': return fileWords('Reading', i.file_path);
    case 'Write': return fileWords('Writing', i.file_path);
    case 'Edit': case 'MultiEdit': return fileWords('Editing', i.file_path);
    case 'NotebookEdit': return fileWords('Editing', i.notebook_path);
    case 'Glob': return 'Finding files';
    case 'Grep': return 'Searching the code';
    case 'WebSearch': return i.query ? `Searching the web for ${cleanWords(i.query, 60)}` : 'Searching the web';
    case 'WebFetch': { let host = ''; try { host = new URL(i.url).hostname.replace(/^www\./, ''); } catch {} return host ? `Reading a page on ${host}` : 'Reading a web page'; }
    case 'Agent': case 'Task': return i.description ? `A helper is working on ${cleanWords(i.description, 70)}` : 'A helper is working';
    case 'Skill': {
      const s = String(i.skill || i.command || '');
      if (/deploy/.test(s)) return 'Deploying Wolf Hall';
      if (/wrap-up/.test(s)) return 'Writing up the session';
      return s ? `Using the ${cleanWords(s, 30)} skill` : 'Using a skill';
    }
    case 'TodoWrite': return 'Updating my to-do list';
    case 'ToolSearch': return 'Getting a tool ready';
    case 'BashOutput': case 'Monitor': return 'Checking on a running job';
    case 'KillShell': case 'TaskStop': return 'Stopping a job';
  }
  const watson = t.match(/^mcp__watson__(\w+)$/);
  if (watson) {
    const name = watson[1];
    if (name === 'crew_handoff') return `Handing ${cleanWords(i.to || 'the crew', 20)} a job${i.title ? `: ${cleanWords(i.title, 60)}` : ''}`;
    if (name === 'working_on') return i.text ? cleanWords(i.text) : 'Working on it';
    return MCP_WORDS[name] || 'Using one of my tools';
  }
  if (/^mcp__claude_ai_Gmail__/.test(t)) return 'Checking Gmail';
  if (/^mcp__claude_ai_Google_Calendar__/.test(t)) return 'Checking the calendar';
  if (/^mcp__claude_ai_Google_Drive__/.test(t)) return 'Looking in Google Drive';
  if (/^mcp__claude_ai_Notion__/.test(t)) return 'Looking in Notion';
  if (/^mcp__claude-in-chrome__/.test(t)) return 'Using the browser';
  if (/^mcp__/.test(t)) return 'Using a connected tool';
  return 'Working on it';
}

export const QUIET_MS = 4 * 60 * 1000; // busy with no new step this long = might be stuck
export const ETA_OVER = 1.5; // past her ETA by 50%

/** Pure stall test. Returns { stalled, reason: 'quiet'|'eta'|null, minutes }. Waiting on Horace's tap is never a stall. */
export function stallCheck({ busy, since, lastAt, etaMinutes, etaAt, now, waiting = false, quietMs = QUIET_MS }) {
  const no = { stalled: false, reason: null, minutes: 0 };
  if (!busy || waiting || since == null) return no;
  const quiet = now - (lastAt || since);
  if (quiet >= quietMs) return { stalled: true, reason: 'quiet', minutes: Math.floor(quiet / 60000) };
  if (etaMinutes > 0) {
    const from = etaAt || since;
    const ran = now - from;
    if (ran >= etaMinutes * 60000 * ETA_OVER) return { stalled: true, reason: 'eta', minutes: Math.round((ran - etaMinutes * 60000) / 60000) };
  }
  return no;
}

/** The note she gets once per stall (not from Horace). */
export function nudgeText(stall) {
  const why = stall.reason === 'eta'
    ? `you are about ${stall.minutes} min past the estimate you gave`
    : `there has been no new step for ${stall.minutes} min`;
  return `[Oracle system note, not from Horace: your status wall now says you might be stuck (${why}). `
    + 'In one short sentence, tell Neo what you are waiting on and whether it is still going; if something is hung, say so and offer to stop it. '
    + 'If you have already finished, say nothing more.]';
}

const HELPER_WINDOW_MS = 2 * 60 * 1000;

/** Live state for one agent, fed by its broadcast events. */
export class LiveLine {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.reset();
  }
  reset() {
    this.busy = false; this.since = 0; this.lastAt = 0; this.doing = '';
    this.own = null; // { text, etaMinutes, at } from working_on
    this.helpers = new Map(); // parent tool id -> last seen
    this.nudgedQuiet = false; this.nudgedEta = false;
  }
  /** Feed one broadcast event. Returns true when what the tile shows changed. */
  event(e) {
    if (!e || typeof e !== 'object') return false;
    const t = this.now();
    if (e.type === 'busy') {
      if (e.busy && !this.busy) { this.reset(); this.busy = true; this.since = t; this.lastAt = t; return true; }
      if (!e.busy && this.busy) { this.reset(); return true; }
      return false;
    }
    if (e.type === 'activity') {
      if (!this.busy) return false;
      this.lastAt = t; this.nudgedQuiet = false;
      if (e.sub) { if (e.parent) this.helpers.set(e.parent, t); return false; }
      if (e.plain) this.doing = e.plain;
      return true;
    }
    if (e.type === 'say' || e.type === 'say_part') { // her words count as progress too
      if (this.busy) { this.lastAt = t; this.nudgedQuiet = false; }
      return false;
    }
    if (e.type === 'working_on') {
      const text = cleanWords(e.text, 120);
      this.lastAt = t; this.nudgedQuiet = false; this.nudgedEta = false;
      this.own = text ? { text, etaMinutes: e.etaMinutes > 0 ? Math.round(e.etaMinutes) : null, at: t } : null;
      if (!this.busy) { this.busy = true; this.since = t; } // her tool runs inside a turn; be safe if busy came late
      return true;
    }
    return false;
  }
  helperCount(t = this.now()) {
    for (const [id, at] of this.helpers) if (t - at > HELPER_WINDOW_MS) this.helpers.delete(id);
    return this.helpers.size;
  }
  stall({ waiting = false } = {}) {
    const t = this.now();
    return stallCheck({ busy: this.busy, since: this.since, lastAt: this.lastAt, etaMinutes: this.own?.etaMinutes, etaAt: this.own?.at, now: t, waiting });
  }
  /** What the wall needs. Times are "ago" numbers so a phone with a different clock still counts right. */
  snapshot({ waiting = false } = {}) {
    const t = this.now();
    if (!this.busy) return { busy: false };
    return {
      busy: true,
      doing: this.own?.text || this.doing || 'Working on it',
      own: !!this.own,
      etaMinutes: this.own?.etaMinutes || null,
      elapsedMs: t - this.since,
      etaElapsedMs: this.own ? t - this.own.at : null,
      quietMs: t - (this.lastAt || this.since),
      helpers: this.helperCount(t),
      stall: this.stall({ waiting }),
    };
  }
  /** Timer tick: returns { changed, nudge } where nudge is the note to send her (once per stall), or null. */
  tick({ waiting = false } = {}) {
    const s = this.stall({ waiting });
    if (!s.stalled) return { changed: false, nudge: null, stall: s };
    if (s.reason === 'quiet' && !this.nudgedQuiet) { this.nudgedQuiet = true; return { changed: true, nudge: nudgeText(s), stall: s }; }
    if (s.reason === 'eta' && !this.nudgedEta) { this.nudgedEta = true; return { changed: true, nudge: nudgeText(s), stall: s }; }
    return { changed: false, nudge: null, stall: s };
  }
}

/** "12 min in", "about 30 min", "1 h 5 min": short and spoken-friendly. */
export function minutesText(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 1) return 'just started';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}
