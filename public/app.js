import { Voice, speechSupported, parseYesNo, setWakeWord, ARCHITECT_WAKE, TRINITY_WAKE, MORPHEUS_WAKE, KEYMASTER_WAKE, PERSEPHONE_WAKE, MEROVINGIAN_WAKE } from './voice.js';

// One script for both agents' pages: the Oracle (index.html) and the Architect (architect.html, <body data-agent="architect">).
const AGENT = ['architect', 'trinity', 'morpheus', 'keymaster', 'persephone', 'merovingian'].includes(document.body.dataset.agent) ? document.body.dataset.agent : 'oracle';
const P = AGENT === 'merovingian' ? {
  name: 'The Merovingian', short: 'Merovingian', settingsKey: 'merovingian.settings', ws: '/ws?agent=merovingian', pronoun: 'he',
  automatic: 'Automatic (free browser voice, a theatrical man, a touch of French)',
  test: 'Ah, Neo. Causality. There is no escape from it. Now: what story shall we tell?',
  newChat: 'Start a new conversation? The Merovingian will forget this chat (your drafts and what he has learned of your taste stay).',
  voicePrefs: [/Henri.*Natural/i, /Remy.*Natural/i, /Google français/i, /Microsoft (Paul|Claude)/i, /Ryan.*Natural/i, /Google UK English Male/i, /\bmale/i],
  pitch: 0.85, rateFactor: 0.92, kokoroDefault: 'kk:bm_fable',
} : AGENT === 'persephone' ? {
  name: 'Persephone', short: 'Persephone', settingsKey: 'persephone.settings', ws: '/ws?agent=persephone', pronoun: 'she',
  automatic: 'Automatic (free browser voice, an elegant woman, a touch of French)',
  test: 'Bonsoir, Horace. Welcome to my house. Every table is accounted for, and I keep the books myself.',
  newChat: 'Start a new conversation? Persephone will forget this chat (your sites, balances and her ledger stay).',
  voicePrefs: [/Denise.*Natural/i, /Vivienne.*Natural/i, /Sonia.*Natural/i, /Libby.*Natural/i, /Google français/i, /Google UK English Female/i, /Microsoft (Hortense|Julie|Hazel)/i, /female/i],
  pitch: 1.0, rateFactor: 0.9, kokoroDefault: 'kk:bf_emma',
} : AGENT === 'keymaster' ? {
  name: 'The Keymaster', short: 'Keymaster', settingsKey: 'keymaster.settings', ws: '/ws?agent=keymaster', pronoun: 'he',
  automatic: 'Automatic (free browser voice, a calm, precise man\'s voice)',
  test: 'I am the Keymaster. Every door has its key. Which one shall we look at, Horace?',
  newChat: 'Start a new conversation? The Keymaster will forget this chat (your profile, strategy and watchlist stay).',
  voicePrefs: [/Ryan.*Natural/i, /Thomas.*Natural/i, /Google UK English Male/i, /Christopher.*Natural/i, /Microsoft (George|David|Mark)/i, /\bmale/i],
  pitch: 0.9, rateFactor: 0.92, kokoroDefault: 'kk:bm_lewis',
} : AGENT === 'morpheus' ? {
  name: 'Morpheus', short: 'Morpheus', settingsKey: 'morpheus.settings', ws: '/ws?agent=morpheus', pronoun: 'he',
  automatic: 'Automatic (free browser voice, a deep, calm man\'s voice)',
  test: 'I can only show you the door, Horace. You are the one who has to walk through it. Talk to me.',
  newChat: 'Start a new conversation? Morpheus will forget this chat (the journal stays).',
  voicePrefs: [/Guy.*Natural/i, /Davis.*Natural/i, /Christopher.*Natural/i, /Microsoft (David|Mark)/i, /Google US English/i, /\bmale/i],
  pitch: 0.7, rateFactor: 0.85, kokoroDefault: 'kk:am_onyx~0.9',
} : AGENT === 'trinity' ? {
  name: 'Trinity', short: 'Trinity', settingsKey: 'trinity.settings', ws: '/ws?agent=trinity', pronoun: 'she',
  automatic: 'Automatic (free browser voice, a warm woman\'s voice)',
  test: 'Grace and peace to you, Horace. I am here whenever you want to open the Word together.',
  newChat: 'Start a new conversation? Trinity will forget this chat (your study notes stay).',
  // Horace (10/28): the first voice sounded harsh. Prefer Edge's free natural voices (soft, warm: Ava, Emma, Jenny);
  // in Chrome fall back to the gentle UK voice, slowed down. ElevenLabs 'Grace' can be picked in Settings.
  voicePrefs: [/Ava.*Natural/i, /Emma.*Natural/i, /Jenny.*Natural/i, /Aria.*Natural/i, /Sonia.*Natural/i, /Libby.*Natural/i, /Google UK English Female/i, /Microsoft Hazel/i, /female/i],
  pitch: 0.95, rateFactor: 0.82, kokoroDefault: 'kk:af_heart',
} : AGENT === 'architect' ? {
  name: 'The Architect', short: 'Architect', settingsKey: 'architect.settings', ws: '/ws?agent=architect', pronoun: 'he',
  automatic: 'Automatic (free browser voice, a deep man\'s voice)',
  test: 'I am the Architect. I created the Construct. Concordantly, we begin.',
  newChat: 'Start a new conversation? The Architect will forget this chat (the tree stays).',
  voicePrefs: [/Google UK English Male/i, /Ryan.*Natural/i, /Thomas.*Natural/i, /Guy.*Natural/i, /Microsoft (George|David|Mark)/i, /Daniel/i, /\bmale/i],
  pitch: 0.7, rateFactor: 0.9, kokoroDefault: 'kk:bm_george',
} : {
  name: 'The Oracle', short: 'Oracle', settingsKey: 'settings', ws: '/ws', pronoun: 'she',
  automatic: 'Automatic (free browser voice, an older woman)',
  test: "I've been expecting you, Horace. Have a cookie. The Oracle is here whenever you need her.",
  newChat: 'Start a new conversation? The Oracle will forget this chat (but keep what she remembered about you).',
};
if (AGENT === 'architect') setWakeWord(ARCHITECT_WAKE);
if (AGENT === 'trinity') setWakeWord(TRINITY_WAKE);
if (AGENT === 'morpheus') setWakeWord(MORPHEUS_WAKE);
if (AGENT === 'keymaster') setWakeWord(KEYMASTER_WAKE);
if (AGENT === 'persephone') setWakeWord(PERSEPHONE_WAKE);
if (AGENT === 'merovingian') setWakeWord(MEROVINGIAN_WAKE);
// The other agent, so this page can say when they're working or have something for Horace.
const PEERS = { oracle: { name: 'The Oracle', href: '/', her: 'her' }, architect: { name: 'The Architect', href: 'architect.html', her: 'him' } };

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('watson.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('watson.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('watson.' + k); } catch {} },
};

// ── Session hourglass (the Oracle's page only): the 5-hour usage window as falling sand ──
let usage = null;
function renderUsage(u) {
  if (u) usage = u;
  if (!$('hourglass')) return;
  const w = usage?.five_hour;
  if (typeof w?.utilization !== 'number') return;
  // Claude only reports usage when one of us answers; once the reset time passes, the old reading is stale,
  // so show the glass full again until the next reading arrives.
  const resetMs = w.resetsAt ? (w.resetsAt > 1e12 ? w.resetsAt : w.resetsAt * 1000) : 0;
  const refilled = resetMs && resetMs <= Date.now();
  const used = refilled ? 0 : Math.min(1, Math.max(0, w.utilization)); // Claude reports 0 to 1
  // Heights by area: the top bulb drains toward its neck, the bottom fills from its base.
  const H = 41, top = H * Math.sqrt(1 - used), bot = H * (1 - Math.sqrt(1 - used));
  $('hg-sand-top').setAttribute('y', 49 - top); $('hg-sand-top').setAttribute('height', top);
  $('hg-sand-bot').setAttribute('y', 92 - bot); $('hg-sand-bot').setAttribute('height', bot);
  $('hg-stream').toggleAttribute('hidden', used <= 0 || used >= 1); // an SVG element has no .hidden property
  $('hourglass').dataset.level = used >= 0.9 ? 'low' : used >= 0.7 ? 'mid' : 'ok';
  $('hg-left').textContent = `${Math.round((1 - used) * 100)}% of this session left`;
  const parts = [];
  if (refilled) parts.push('Refilled (new reading on your next message)');
  else if (w.resetsAt) {
    const ms = (w.resetsAt > 1e12 ? w.resetsAt : w.resetsAt * 1000) - Date.now();
    const mins = Math.max(0, Math.round(ms / 60000));
    parts.push(mins ? `Refills in ${mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`}` : 'Refilling now');
  }
  if (typeof usage.seven_day?.utilization === 'number') parts.push(`week ${Math.round(usage.seven_day.utilization * 100)}% used`);
  $('hg-detail').textContent = parts.join(' · ');
}
setInterval(() => renderUsage(), 60000);

// ── Identity ──
const clientId = store.get('clientId') || (() => { const id = crypto.randomUUID(); store.set('clientId', id); return id; })();
let token = store.get('token', '');
const hashParams = new URLSearchParams(location.hash.slice(1));
const hashToken = hashParams.get('token');
if (hashToken) { token = hashToken; store.set('token', token); }
if (location.hash) history.replaceState(null, '', location.pathname);

const settings = Object.assign({ mode: 'handsfree', speak: true, barge: false, voice: '', rate: 1.05, follow: 7, settle: 1.5, endPause: 3, headset: true, micOn: false }, store.get(P.settingsKey, AGENT === 'architect' ? { oracleVoice: 2 } : {}));
const saveSettings = () => store.set(P.settingsKey, settings);
if (settings.endPause === 1.8) { settings.endPause = 3; saveSettings(); }
// Kokoro defaults (2026-10-28): Trinity gets the warm Heart voice, the Architect a deep British man; the Oracle keeps hers.
// Horace (10/28) picked 'Nicole, older and deeper' for the Oracle: an older, warm, wise woman.
if (AGENT === 'oracle' && settings.oracleKk !== 3) { settings.voice = 'kk:af_sarah~0.86'; settings.oracleKk = 3; saveSettings(); } // 10/28 final: Sarah, older and deeper (Nicole was too sultry) // 10/28: then 'a little more gravelly'
if (AGENT === 'oracle' && settings.oracleRate !== 1) { settings.rate = Math.max(settings.rate, 1.25); settings.oracleRate = 1; saveSettings(); } // 12/9 Horace: "speed up the speed of which you talk"
// 11/23: Horace picked her designed voice ("B2 is perfect"): deep, smoky, mysterious. Falls back to Sarah if the PC voice is off.
if (AGENT === 'oracle' && settings.oracleDv !== 1) { settings.voice = 'dv:oracle'; settings.oracleDv = 1; saveSettings(); }
// 12/12 Horace: "I don't care whose voice it is, I just want it to answer as fast as possible and talk fast": the fast Kokoro
// Sarah voice (~0.5 s a line; the designed voice is ~1.4 s on the GPU and its backup didn't match), a bit quicker.
if (AGENT === 'oracle' && settings.oracleFast !== 1) { settings.voice = 'kk:af_sarah~0.86'; settings.rate = Math.max(settings.rate, 1.3); settings.oracleFast = 1; saveSettings(); }
// 11/23: Trinity's designed voice (Horace picked 'B, soft and low'). Falls back to Kokoro if the PC voice is off.
if (AGENT === 'trinity' && settings.trinityDv !== 1) { settings.voice = 'dv:trinity'; settings.trinityDv = 1; saveSettings(); }
if (P.kokoroDefault && settings.kokoro1 !== true) { if (!settings.voice) settings.voice = P.kokoroDefault; settings.kokoro1 = true; saveSettings(); }
if (settings.oracleVoice !== 2) { if (/^el:/.test(settings.voice || '')) settings.voice = ''; settings.oracleVoice = 2; saveSettings(); } // the Oracle (2026-10-25): ElevenLabs ran out, so everyone moves to the free browser voice once // 1.8 s cut Horace off mid-thought; move the old default up
// The PC launcher opens the Oracle with #listen=1: always listening for "Oracle".
if (hashParams.get('listen') === '1') { settings.mode = 'handsfree'; settings.micOn = true; saveSettings(); }

// ── State ──
let ws = null;
let connected = false;
let busy = false;
let voiceState = 'off';
let approvals = []; // pending approval requests, oldest first
let tapToggle = false;
let reconnectDelay = 1000;

// ── Helpers ──
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const timeStr = (iso) => { const d = iso ? new Date(iso) : new Date(); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
}

function renderDiff(code) {
  return '<pre class="block">' + code.split('\n').map((l) => {
    const cls = /^(diff --git|\+\+\+ |--- |index )/.test(l) ? 'diff-file' : l.startsWith('@@') ? 'diff-hunk' : l.startsWith('+') ? 'diff-add' : l.startsWith('-') ? 'diff-del' : '';
    return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
  }).join('\n') + '</pre>';
}

function renderText(src) {
  const lines = src.split('\n');
  let html = '';
  let list = null; // 'ul' | 'ol'
  let para = [];
  const flushPara = () => { if (para.length) { html += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      flushPara(); closeList();
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      html += '<table><thead><tr>' + cells(line).map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>';
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { html += '<tr>' + cells(lines[i]).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>'; i++; }
      i--; html += '</tbody></table>';
      continue;
    }
    let m;
    if ((m = line.match(/^(#{1,6})\s+(.*)/))) { flushPara(); closeList(); html += `<h4>${inline(m[2])}</h4>`; }
    else if ((m = line.match(/^\s*[-*+]\s+(.*)/))) { flushPara(); if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)/))) { flushPara(); if (list !== 'ol') { closeList(); html += m[1] === '1' ? '<ol>' : `<ol start="${Number(m[1])}">`; list = 'ol'; } html += `<li>${inline(m[2])}</li>`; }
    else if (!line.trim()) { flushPara(); closeList(); }
    else { closeList(); para.push(line.trim()); }
  }
  flushPara(); closeList();
  return html;
}

function renderMarkdown(src) {
  let html = '';
  let last = 0;
  const re = /```([\w-]*)\n?([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(src))) {
    html += renderText(src.slice(last, m.index));
    html += m[1] === 'diff' ? renderDiff(m[2].replace(/\n$/, '')) : `<pre class="block"><code>${esc(m[2].replace(/\n$/, ''))}</code></pre>`;
    last = re.lastIndex;
  }
  return html + renderText(src.slice(last));
}

// ── Sound cues ──
let audioCtx = null;
function beep(freq = 880, ms = 90, vol = 0.05) {
  try {
    audioCtx = audioCtx || new AudioContext();
    const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
    o.frequency.value = freq; g.gain.value = vol;
    o.connect(g).connect(audioCtx.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + ms / 1000); o.stop(audioCtx.currentTime + ms / 1000 + 0.02);
  } catch {}
}

// ── The live notepad (12/12): she jots what you two decide; it's numbered so he can say "scratch number 2" ──
let notepadIds = new Set();
function renderNotepad(items = [], live = false) {
  const box = $('notepad'), list = $('notepad-list');
  if (!box || !list) return;
  // Oracle page (12/12): the pad is always shown, with an empty line when nothing is jotted.
  if (AGENT === 'oracle') box.hidden = false; else box.hidden = !items.length;
  list.innerHTML = items.length ? '' : '<li class="empty">Nothing jotted yet</li>';
  for (const it of items) {
    const li = document.createElement('li');
    li.textContent = it.text;
    if (it.done) li.classList.add('done');
    if (live && !notepadIds.has(it.id)) li.classList.add('fresh'); // a new note glows for a moment
    list.append(li);
  }
  notepadIds = new Set(items.map((i) => i.id));
}

// ── Conversation UI ──
function addMsg(role, text, at) {
  const li = document.createElement('li');
  li.className = 'msg ' + role;
  li.textContent = text;
  if (role === 'you' || role === 'watson') { const t = document.createElement('time'); t.textContent = timeStr(at); li.append(t); }
  $('convo').append(li);
  const panel = $('tab-convo');
  panel.scrollTop = panel.scrollHeight;
}

function addActivity(text, { sub = false, done = false } = {}) {
  const list = $('activity');
  list.querySelector('.empty')?.remove();
  const li = document.createElement('li');
  if (sub) li.className = 'sub';
  if (done) li.className = 'done';
  const t = document.createElement('time'); t.textContent = timeStr();
  li.append(t, document.createTextNode(text));
  list.prepend(li);
  while (list.children.length > 200) list.lastChild.remove();
}

function addScreen(item, { quiet = false } = {}) {
  const box = $('screen');
  if (!box) return; // the Oracle's page draws its own desk (oracle-desk.js hears the same events)
  box.querySelector('.empty')?.remove();
  const card = document.createElement('article');
  card.className = 'screen-item';
  const body = item.format === 'diff' ? renderDiff(item.content)
    : item.format === 'code' ? `<pre class="block"><code>${esc(item.content)}</code></pre>`
    : item.format === 'text' ? `<p>${esc(item.content).replace(/\n/g, '<br>')}</p>`
    : renderMarkdown(item.content);
  card.innerHTML = `<h3><span>${esc(item.title)}</span><time>${timeStr(item.at)}</time></h3><div class="md">${body}</div>`;
  if (/^\/blink\/snap\/[a-z0-9-]+\.jpg$/.test(item.image || '')) {
    const img = document.createElement('img');
    img.alt = item.title; img.className = 'screen-img';
    img.addEventListener('error', () => img.replaceWith(document.createTextNode('This picture has been deleted.')));
    img.src = `${item.image}?t=${encodeURIComponent(token)}`;
    card.querySelector('.md').append(img);
  }
  box.prepend(card);
  while (box.children.length > 8) box.lastChild.remove();
  if (!quiet) {
    if (!$('tab-screen').classList.contains('active')) $('screen-dot').hidden = false;
    if (window.matchMedia('(min-width: 861px)').matches) showTab('screen');
  }
}

function renderReminders(list) {
  const ul = $('reminders');
  if (!ul) return;
  ul.innerHTML = '';
  if (!list.length) { ul.innerHTML = `<li class="empty">No reminders. Try "${P.short}, remind me in 20 minutes to check the oven."</li>`; return; }
  for (const r of list.sort((a, b) => a.due.localeCompare(b.due))) {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = new Date(r.due).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    li.append(b, document.createTextNode(r.text));
    ul.append(li);
  }
}

function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  // (On desktop the conversation panel stays visible whatever tab is active; see style.css.)
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
  if (name === 'screen' && $('screen-dot')) $('screen-dot').hidden = true;
  window.dispatchEvent(new CustomEvent('agent:tab', { detail: name }));
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ── Status display ──
const LABELS = {
  off: 'Mic is off', listening: `Listening for "${P.short}"`, awake: "I'm listening", capturing: 'Listening…',
  speaking: 'Speaking', 'ptt-idle': 'Hold to talk', thinking: 'Working on it…',
};
function hintFor(state) {
  if (!speechSupported.listen) return 'This browser has no speech recognition. Use Chrome or Edge on a computer, Chrome on Android, or Safari on iPhone. You can still type.';
  switch (state) {
    case 'off': return `Turn the mic on, then say "${P.short}" and your request. Or hold the orb (or Space) to talk.`;
    case 'listening': return busy ? `${P.name} is working. Say "${P.short}, cancel" to stop it.` : `Say "${P.short}, …" anytime, or hold the orb.`;
    case 'awake': return approvals.length ? 'Say "yes" or "no".' : 'Go ahead.';
    case 'capturing': return tapToggle ? 'Listening… tap the orb again to send.' : 'Listening… let go to send.';
    case 'speaking': return 'Press Stop or Esc to cut me off.';
    case 'ptt-idle': return 'Hold the orb or Space while you talk. Or tap once to start and again to send.';
    default: return '';
  }
}
function renderState() {
  let s = voiceState;
  if (busy && (s === 'listening' || s === 'off' || s === 'ptt-idle')) s = 'thinking';
  $('orb').dataset.state = s;
  if (AGENT === 'oracle') document.body.classList.toggle('is-speaking', s === 'speaking'); // her gold glow (12/12), CSS only while on
  $('state-label').textContent = LABELS[s] || '';
  $('hint').textContent = hintFor(voiceState);
  $('btn-stop').disabled = !busy && voiceState !== 'speaking';
  $('btn-mic').hidden = settings.mode !== 'handsfree' || !speechSupported.listen;
  $('btn-mic').textContent = voice.enabled ? 'Turn mic off' : 'Turn mic on';
  $('working').hidden = !busy;
}

// ── Voice ──
const voice = new Voice({
  onCommand: (text, meta) => handleSpoken(text, meta),
  onInterim: (text) => { $('caption').textContent = text; },
  onWake: () => { beep(988, 80); $('caption').textContent = ''; },
  onIgnored: () => { setTimeout(() => { $('caption').textContent = ''; }, 1500); },
  onState: (s) => { voiceState = s; renderState(); },
  onError: (msg) => { addMsg('error', msg); renderState(); },
  onVoices: () => fillVoices(),
  onCloudOff: (msg) => addMsg('system', msg),
  onDiag: (e) => logDiag(e),
});
voice.mode = settings.mode;
voice.speakEnabled = settings.speak;
voice.bargeIn = settings.barge;
voice.voiceName = settings.voice;
voice.rate = settings.rate;
voice.followUpMs = settings.follow * 1000;
voice.settleMs = settings.settle * 1000;
voice.endPauseMs = settings.endPause * 1000;
if (P.voicePrefs) { voice.voicePrefs = P.voicePrefs; voice.browserPitch = P.pitch; voice.browserRateFactor = P.rateFactor; }

// ElevenLabs voices, spoken through the Oracle's server (which holds the API key).
let cloudVoices = [], kokoroVoices = [], designedVoices = [];
async function loadCloudVoices() {
  try {
    const auth = { Authorization: 'Bearer ' + token };
    const res = await fetch('tts/voices', { headers: auth, cache: 'no-store' });
    const info = res.ok ? await res.json() : { enabled: false };
    if (!info.enabled) { voice.cloud = null; cloudVoices = []; kokoroVoices = []; return; }
    cloudVoices = info.voices || [];
    kokoroVoices = info.kokoro || [];
    designedVoices = info.designed || [];
    voice.cloud = {
      defaultVoice: info.defaultVoice,
      async fetch(text, voiceId, speed) {
        const r = await fetch('tts', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice: voiceId, speed }) });
        if (!r.ok) { const e = new Error('Speech failed (' + r.status + ')'); e.status = r.status; throw e; }
        return r.blob();
      },
    };
  } catch { voice.cloud = null; cloudVoices = []; }
  if ($('settings').open) fillVoices();
}

function handleSpoken(text, { via = '' } = {}) {
  $('caption').textContent = '“' + text + '”';
  setTimeout(() => { if ($('caption').textContent === '“' + text + '”') $('caption').textContent = ''; }, 4000);
  if (approvals.length) {
    const yn = parseYesNo(text);
    if (yn) { answerApproval(approvals[0].id, yn.answer, yn.always); if (yn.rest) send({ type: 'ask', text: yn.rest }); return; }
    voice.speak('Sorry, I need a yes or a no.', { afterMs: 20000 });
    return;
  }
  if (busy && /^(cancel|stop working|stop that|abort|never ?mind|forget it)\b/i.test(text)) { interrupt(); voice.speak('Okay, stopped.', { wakeAfter: false }); return; }
  if (/^(new conversation|start over|new chat|clear (the )?conversation)\b/i.test(text)) { send({ type: 'reset' }); return; }
  // "I heard you" (12/12, Horace wants it to feel instant): a soft two-note rise the moment his words go, louder than
  // the old single 0.03 tick he never noticed.
  beep(523, 70, 0.07); setTimeout(() => beep(784, 110, 0.07), 80);
  send({ type: 'ask', text, ...(via ? { via } : {}) });
}

// ── D&D table mode and the Dungeon Master's voice (12/12, the Oracle's page only) ──
// The server's narrator sends each new DM line once (dnd_say kind dm, with his voice); rolls and her own table lines
// come in her voice. All of it goes through the one speech queue, so nobody talks over anybody.
function renderTable(d) {
  const bar = $('dnd-table');
  const on = !!d?.on && AGENT === 'oracle';
  voice.tableHeroes = on && d.heroes?.length ? d.heroes.map((short) => ({ short })) : null;
  if (!bar) return;
  bar.hidden = !on;
  $('dnd-heroes').textContent = on && d.heroes?.length ? d.heroes.join(' · ') : '';
  $('dnd-busy').hidden = !d?.busy;
}
function onDndSay(ev) {
  if (AGENT !== 'oracle' || !ev.text) return;
  addMsg(ev.kind === 'dm' ? 'dm' : 'system', ev.kind === 'dm' ? ev.text : ev.kind === 'roll' ? '🎲 ' + ev.text : ev.text);
  if (!settings.speak || document.visibilityState !== 'visible') return;
  if (ev.kind === 'dm') voice.speak(ev.text, { voice: ev.voice, rate: ev.speed, full: true });
  else voice.speak(ev.text, { wakeAfter: ev.kind !== 'roll' });
}
$('dnd-leave')?.addEventListener('click', () => send({ type: 'dnd_table', on: false }));

function shouldSpeakFor(origin) {
  return settings.speak && (origin === clientId || (!origin && document.visibilityState === 'visible'));
}

// ── Approvals ──
let canApprove = true; // the server says so in its welcome (true only on Horace's PC)
function showApproval() {
  const a = approvals[0];
  if (!a) { $('approval').hidden = true; renderState(); return; }
  $('approval').hidden = false;
  $('approval').querySelector('.approval').classList.toggle('high', a.level === 'high');
  $('approval-level').textContent = a.level === 'high' ? 'High risk: needs your OK' : 'Needs your OK';
  $('approval-title').textContent = a.title;
  $('approval-detail').textContent = a.detail;
  // Approvals come only from Horace's PC (front-door step 3, his answer 1C on 12/3). Other devices see the card but can only hide it.
  $('ap-always').hidden = !a.canAlways || !canApprove;
  $('ap-yes').hidden = !canApprove;
  $('ap-no').textContent = canApprove ? 'No' : 'Hide';
  $('approval-say').innerHTML = canApprove ? 'Say <b>"yes"</b> or <b>"no"</b>, or tap.' : 'Approve this on the PC. Only the PC can approve.';
  $('approval-more').textContent = approvals.length > 1 ? `${approvals.length - 1} more waiting after this one.` : '';
  renderState();
}
function answerApproval(id, approved, always = false) {
  if (!canApprove) { // a phone or another device: hide it here; the PC still has it
    approvals = approvals.filter((a) => a.id !== id);
    if (approved) addMsg('system', 'Approvals only count from the PC. It is still waiting there.');
    showApproval();
    return;
  }
  send({ type: 'approve', id, approved, always });
  approvals = approvals.filter((a) => a.id !== id);
  voice.speak(approved ? 'Okay.' : 'Okay, I won\'t.', { wakeAfter: false });
  showApproval();
}
$('ap-yes').onclick = () => approvals[0] && answerApproval(approvals[0].id, true);
$('ap-no').onclick = () => approvals[0] && answerApproval(approvals[0].id, false);
$('ap-always').onclick = () => approvals[0] && answerApproval(approvals[0].id, true, true);

// ── The other agent ──
// Each page hears when the other agent is working and when it has replied. A banner and a chime (plus a
// short spoken line from this page's agent) tell Horace to switch over; the link replays the reply there.
const peer = { from: AGENT === 'oracle' ? 'architect' : 'oracle', busy: false, last: null };
const seenKey = (k) => 'seen.' + k;
const unread = () => !!peer.last && peer.last.at > (store.get(seenKey(peer.from), '') || '');
// One door (front-door step 3, 12/3): the Oracle's page shows only her, never the Architect's banner.
const showPeer = AGENT !== 'oracle';
// The small "More" menu (Oracle page only) closes on a tap outside it or Esc.
const doorMenu = $('door-menu');
if (doorMenu) {
  document.addEventListener('click', (e) => { if (doorMenu.open && !doorMenu.contains(e.target)) doorMenu.open = false; });
  // Capture phase, so closing the menu doesn't also stop the Oracle (Esc's usual job).
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && doorMenu.open) { e.stopImmediatePropagation(); doorMenu.open = false; doorMenu.querySelector('summary').focus(); } }, true);
}
function renderPeer() {
  if (!showPeer) return;
  let bar = $('peer-banner');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'peer-banner';
    bar.className = 'peer-banner';
    bar.setAttribute('role', 'status');
    document.querySelector('.top').after(bar);
  }
  const P2 = PEERS[peer.from];
  const link = document.querySelector('.navlink');
  link?.classList.toggle('has-news', unread());
  if (unread()) {
    const q = /\?\s*$/.test(peer.last.text);
    bar.className = 'peer-banner news';
    bar.innerHTML = `<span class="peer-dot"></span><span class="peer-text"><b>${esc(P2.name)} has ${q ? 'a question' : 'an answer'} for you.</b> <span class="peer-preview">“${esc(peer.last.text.length > 140 ? peer.last.text.slice(0, 140) + '…' : peer.last.text)}”</span></span><a class="peer-go" href="${P2.href}#replay=1">Go to ${P2.her}</a><button class="peer-x" type="button" aria-label="Dismiss">✕</button>`;
    bar.querySelector('.peer-x').onclick = () => { store.set(seenKey(peer.from), peer.last.at); renderPeer(); };
    bar.hidden = false;
  } else if (peer.busy) {
    bar.className = 'peer-banner busy';
    bar.innerHTML = `<span class="spinner"></span><span class="peer-text">${esc(P2.name)} is working on something for you. You'll hear when it's ready.</span><a class="peer-go" href="${P2.href}">Go to ${P2.her}</a>`;
    bar.hidden = false;
  } else bar.hidden = true;
}
function onPeer(ev) {
  if (!showPeer) return;
  if (ev.kind === 'busy') { peer.busy = !!ev.busy; renderPeer(); return; }
  if (ev.kind !== 'say') return;
  peer.last = { at: ev.at, text: ev.text };
  renderPeer();
  const name = PEERS[peer.from].name;
  const q = /\?\s*$/.test(ev.text);
  beep(659, 110, 0.06); setTimeout(() => beep(880, 160, 0.06), 140);
  if (document.visibilityState === 'visible') {
    if (settings.speak && voiceState !== 'speaking' && !busy) voice.speak(`${name} has ${q ? 'a question' : 'an answer'} for you.`, { wakeAfter: false });
  } else if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(`${name} has ${q ? 'a question' : 'an answer'}`, { body: ev.text.slice(0, 180), icon: 'icon.svg' });
  }
}
const replayOnOpen = hashParams.get('replay') === '1';

// ── Server connection ──
// Listening log: speech-recognition events go to the server in small batches (data/voice-log.jsonl),
// so a cut-off sentence can be explained afterwards.
const diagQueue = [];
function logDiag(e) {
  diagQueue.push(e);
  if (diagQueue.length >= 25) flushDiag();
}
function flushDiag() {
  if (!diagQueue.length || !ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ type: 'voicelog', events: diagQueue.splice(0, 200) }));
}
setInterval(flushDiag, 10000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDiag(); });

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(msg)); return true; }
  addMsg('error', `Not connected to ${P.name}. Is it running?`);
  return false;
}
function interrupt() { const f = faceTalking; faceDone(false); voice.stopSpeaking(); if (busy || f) send({ type: 'interrupt' }); }

// ── Her presence face (front door step 4): status pill, Wake her, Full/Lite; PC only ──
let faceTalking = false, faceTimer = null, faceSt = null;
function faceSpeaking(text) {
  faceTalking = true;
  voice.externalStart();
  clearTimeout(faceTimer); // a safety net in case the "spoken" event never comes
  faceTimer = setTimeout(() => faceDone(), 15000 + String(text || '').length * 90);
}
function faceDone(wake = true) {
  clearTimeout(faceTimer);
  if (!faceTalking) return;
  faceTalking = false;
  if (wake) voice.externalEnd(); else voice.stopSpeaking();
}
function renderFace(st) {
  faceSt = st;
  const bar = $('face-bar');
  if (!bar) return;
  bar.hidden = AGENT !== 'oracle' || !canApprove || !st;
  if (bar.hidden) return;
  const pill = $('face-pill');
  const lite = st.mode === 'lite';
  pill.textContent = !st.lab ? 'Face: lab off' : lite ? 'Face: lite' : st.up ? (st.asleep ? 'Face: asleep' : 'Face: awake') : st.launching ? 'Face: starting' : 'Face: away';
  pill.className = 'pill ' + (st.up && !lite ? 'pill-on' : 'pill-off');
  pill.title = st.blockers?.length ? 'Held back by: ' + st.blockers.join('; ') : '';
  $('face-wake').hidden = !(st.up && st.asleep);
  $('face-mode').textContent = lite ? 'Go full' : 'Go lite';
  $('face-mode').disabled = !st.lab;
}
$('face-wake')?.addEventListener('click', () => send({ type: 'face', op: 'wake' }));
$('face-mode')?.addEventListener('click', () => send({ type: 'face', op: 'mode', mode: faceSt?.mode === 'lite' ? 'full' : 'lite' }));

function setConn(on, text) {
  connected = on;
  $('conn').textContent = text;
  $('conn').title = text; // on small phones the pill is only a dot
  $('conn').className = 'pill ' + (on ? 'pill-on' : 'pill-off');
}

let pairCode = ''; // a one-time 6-digit code from "Pair a phone", used instead of the token
let authError = '';
function connect() {
  if (!token && !pairCode) { $('login').hidden = false; setConn(false, 'Signed out'); return; }
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + P.ws;
  ws = new WebSocket(url);
  authError = '';
  ws.onopen = () => ws.send(JSON.stringify({
    type: 'hello', ...(pairCode ? { pairCode } : { token }), clientId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));
  ws.onmessage = (e) => { try { onEvent(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = (e) => {
    setConn(false, 'Reconnecting…');
    if (e.code === 4003) {
      const usedCode = !!pairCode;
      store.del('token'); token = ''; pairCode = '';
      setConn(false, 'Signed out');
      $('login').hidden = false;
      $('login-error').textContent = (usedCode ? 'That code was not accepted' : 'That token was not accepted') + (authError ? `: ${authError}.` : '.');
      return;
    }
    setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 1.6, 15000);
  };
}

function onEvent(ev) {
  switch (ev.type) {
    case 'auth_failed': authError = ev.reason || ''; break;
    case 'paired': token = ev.token; pairCode = ''; store.set('token', token); break;
    case 'pairing': {
      const mins = Math.max(1, Math.round((new Date(ev.expires) - Date.now()) / 60000));
      $('pair-out').hidden = false;
      $('pair-code').textContent = ev.code.replace(/(\d{3})(\d{3})/, '$1 $2');
      $('pair-url').textContent = ev.phoneUrl || 'No phone tunnel is running. Start one with: npm run phone';
      $('pair-note').textContent = `On the phone, open the address above and type this code instead of the token. It works once, for the next ${mins} minutes.`;
      break;
    }
    case 'welcome': {
      reconnectDelay = 1000;
      setConn(true, 'Connected');
      $('login').hidden = true;
      $('convo').innerHTML = '';
      for (const h of ev.history || []) addMsg(h.role, h.text, h.at);
      if ($('screen')) $('screen').innerHTML = ev.screens?.length ? '' : `<p class="empty">Diffs, code and lists ${P.name} shows you will appear here.</p>`;
      for (const s of ev.screens || []) addScreen(s, { quiet: true });
      canApprove = ev.canApprove !== false;
      if (ev.notepad) renderNotepad(ev.notepad);
      if (ev.face) renderFace(ev.face);
      approvals = ev.approvals || [];
      showApproval();
      renderReminders(ev.reminders || []);
      renderUsage(ev.usage);
      renderTable(ev.dnd);
      if (ev.lastSay?.at) {
        // Came over from the other page's banner: say what was missed.
        const missed = ev.lastSay.at > (store.get(seenKey(AGENT), '') || '');
        if (replayOnOpen && missed && settings.speak) voice.speak(ev.lastSay.text);
        store.set(seenKey(AGENT), ev.lastSay.at);
      }
      if (ev.peer) {
        peer.from = ev.peer.from; peer.busy = !!ev.peer.busy; peer.last = ev.peer.last || null;
        // First visit: what the other agent said before doesn't count as news.
        if (peer.last && store.get(seenKey(peer.from), null) == null) store.set(seenKey(peer.from), peer.last.at);
        renderPeer();
      }
      busy = !!ev.status?.busy;
      setStatusLine(ev.status);
      renderState();
      loadCloudVoices();
      break;
    }
    case 'status': setStatusLine(ev); break;
    case 'heard': addMsg('you', ev.text); break;
    case 'say':
      if (ev.at) store.set(seenKey(AGENT), ev.at);
      addMsg('watson', ev.text);
      if (ev.face) faceSpeaking(ev.text); // her presence face app voices it; the page stays silent
      else if (shouldSpeakFor(ev.origin)) voice.speak(ev.spoken ? ev.rest || '' : ev.text);
      break;
    case 'say_part': // a finished sentence of a reply still being written (12/12): speak it now; the 'say' brings the rest
      if (!ev.face && shouldSpeakFor(ev.origin)) voice.speak(ev.text);
      break;
    case 'notepad': renderNotepad(ev.items, true); break;
    case 'face_status': renderFace(ev); break;
    case 'face_spoken': faceDone(); break;
    case 'face_fallback': // her face left mid-reply (Tank turn, a guard, lite): the page says the rest
      faceDone(false); // end the page's quiet hold first, or the words would wait behind it
      if (ev.text && settings.speak) voice.speak(ev.text);
      break;
    case 'busy': busy = ev.busy; if (!busy) $('working-text').textContent = `${P.name} is working…`; renderState(); break;
    case 'activity':
      addActivity(ev.text, { sub: ev.sub });
      { const w = (!ev.sub && ev.plain) || ev.text; $('working-text').textContent = w.length > 90 ? w.slice(0, 90) + '…' : w; } // plain words (12/12)
      break;
    case 'done': {
      const secs = Math.round((ev.ms || 0) / 1000);
      addActivity(`Done in ${secs}s${ev.costUsd ? ` · $${ev.costUsd.toFixed(3)}` : ''}`, { done: true });
      break;
    }
    case 'error':
      addMsg('error', ev.message);
      if (shouldSpeakFor(ev.origin)) voice.speak(ev.message);
      break;
    case 'screen': addScreen(ev); break;
    case 'usage': renderUsage(ev.usage); break;
    case 'peer': onPeer(ev); break;
    case 'approval':
      if (!approvals.some((a) => a.id === ev.id)) approvals.push(ev);
      showApproval();
      beep(523, 120, 0.06); setTimeout(() => beep(784, 160, 0.06), 140);
      if (settings.speak && document.visibilityState === 'visible') voice.speak(`${ev.title}. Should I go ahead?`, { afterMs: 30000 });
      else voice.wake(30000);
      break;
    case 'approval_closed':
      approvals = approvals.filter((a) => a.id !== ev.id);
      showApproval();
      break;
    case 'reminder':
      addMsg('system', '⏰ Reminder: ' + ev.text);
      beep(784, 150, 0.07); setTimeout(() => beep(988, 200, 0.07), 180);
      voice.speak('Reminder. ' + ev.text);
      if ('Notification' in window && Notification.permission === 'granted') new Notification(`${P.name}: reminder`, { body: ev.text, icon: 'icon.svg' });
      send({ type: 'reminders' });
      break;
    case 'reminders_changed': send({ type: 'reminders' }); break;
    case 'reminders': renderReminders(ev.reminders || []); break;
    case 'reset':
      $('convo').innerHTML = '';
      addMsg('system', 'New conversation started.');
      break;
    case 'notice': addMsg('system', ev.text); break; // e.g. an automatic fresh conversation
    case 'dnd_table': renderTable(ev); break;
    case 'dnd_say': onDndSay(ev); break;
  }
  // The Architect's tree (construct.js) listens for its own events, and for welcome.
  window.dispatchEvent(new CustomEvent('agent:event', { detail: ev }));
}
// For page add-ons (construct.js): talk to the agent and send it events.
window.agentApp = { send, ask: (text) => send({ type: 'ask', text }), agent: AGENT, connected: () => !!ws && ws.readyState === WebSocket.OPEN,
  render: { markdown: renderMarkdown, diff: renderDiff, esc, time: timeStr }, token: () => token };

function setStatusLine(s) {
  if (!s) return;
  const parts = [`Model: ${s.model}`];
  if (s.cwd) parts.push(`Project: ${s.cwd}`);
  if (s.servers?.length) parts.push(`Connectors: ${s.servers.join(', ')}`);
  $('status-line').textContent = parts.join(' · ');
}

// ── Controls ──
let speechUnlocked = false;
function unlockAudio() {
  // iOS/Safari only allow speech and sound after a tap; prime both on the first one.
  if (speechUnlocked) return;
  speechUnlocked = true;
  try { if (speechSupported.speak) speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch {}
  try { audioCtx = audioCtx || new AudioContext(); audioCtx.resume(); } catch {}
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  if (settings.headset) setHeadsetButton(true);
}
document.addEventListener('pointerdown', unlockAudio, { once: true, capture: true });
document.addEventListener('keydown', unlockAudio, { once: true, capture: true });

$('btn-mic').onclick = () => {
  voice.setEnabled(!voice.enabled);
  settings.micOn = voice.enabled; saveSettings();
  renderState();
};
$('btn-stop').onclick = interrupt;
$('btn-new').onclick = () => { if (confirm(P.newChat)) send({ type: 'reset' }); };

// Orb: hold to talk, or tap once to start and tap again to send.
let downAt = 0;
let ignoreUp = false;
const orb = $('orb');
orb.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  orb.setPointerCapture?.(e.pointerId);
  if (tapToggle) { tapToggle = false; ignoreUp = true; voice.pttEnd(); return; }
  downAt = Date.now();
  voice.pttStart();
});
orb.addEventListener('pointerup', () => {
  if (ignoreUp) { ignoreUp = false; return; }
  if (Date.now() - downAt < 350) { tapToggle = true; renderState(); } else voice.pttEnd();
});
orb.addEventListener('pointercancel', () => { tapToggle = false; voice.pttEnd(); });
orb.addEventListener('contextmenu', (e) => e.preventDefault());

// Headset button: play/pause on Bluetooth headphones works like tapping the orb (press to
// start talking, press again to send). Browsers only pass media keys to a page that is
// playing audio, so a silent loop keeps the Oracle's media session alive. If another app (say,
// music) played something more recently, that app gets the button instead.
let keepAlive = null;
function silentWavUrl(seconds = 2, rate = 8000) {
  const n = seconds * rate, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function headsetPress(action) {
  logDiag({ ev: 'headset', action });
  keepAlive?.play().catch(() => {}); // stay the active media session
  if (tapToggle) { tapToggle = false; voice.pttEnd(); beep(523, 90, 0.06); }
  else { voice.pttStart(); tapToggle = voice.ptt; if (tapToggle) beep(988, 90, 0.06); }
  renderState();
}
function setHeadsetButton(on) {
  if (!('mediaSession' in navigator)) return;
  const actions = ['play', 'pause', 'togglemicrophone'];
  if (!on) {
    keepAlive?.pause();
    for (const a of actions) { try { navigator.mediaSession.setActionHandler(a, null); } catch {} }
    return;
  }
  if (!keepAlive) { keepAlive = new Audio(silentWavUrl()); keepAlive.loop = true; }
  keepAlive.play().catch(() => {}); // needs a tap or key press first; unlockAudio retries
  for (const a of actions) { try { navigator.mediaSession.setActionHandler(a, () => headsetPress(a)); } catch {} }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: P.name, artist: 'Press play/pause on your headset to talk' });
    navigator.mediaSession.playbackState = 'playing';
  } catch {}
}

// Keyboard: hold Space to talk, Esc to stop.
const typingTarget = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
document.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { interrupt(); return; }
  if (e.code === 'Space' && !e.repeat && !typingTarget(document.activeElement) && !$('settings').open) { e.preventDefault(); voice.pttStart(); }
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !typingTarget(document.activeElement) && !$('settings').open) { e.preventDefault(); voice.pttEnd(); }
});

$('type-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('type-input').value.trim();
  if (!text) return;
  if (approvals.length) { const yn = parseYesNo(text); if (yn) { answerApproval(approvals[0].id, yn.answer, yn.always); $('type-input').value = ''; return; } }
  if (send({ type: 'ask', text })) $('type-input').value = '';
};

$('login-form').onsubmit = (e) => {
  e.preventDefault();
  const value = $('login-token').value.replace(/\s+/g, '');
  if (/^\d{6}$/.test(value)) { pairCode = value; token = ''; } else { token = value; pairCode = ''; store.set('token', token); }
  $('login-error').textContent = '';
  ws?.close();
  connect();
};

// ── Settings dialog ──
function fillVoices() {
  const sel = $('set-voice');
  const voices = voice.voices();
  const opts = (list) => list.map((v) => `<option value="${esc(v.value)}">${esc(v.label)}</option>`).join('');
  sel.innerHTML = `<option value="">${P.automatic}</option>`
    + (designedVoices.length ? `<optgroup label="Designed voices (free, runs on this PC)">${opts(designedVoices.map((v) => ({ value: 'dv:' + v.id, label: v.name })))}</optgroup>` : '')
    + (kokoroVoices.length ? `<optgroup label="Kokoro (free, natural, runs on this PC)">${opts(kokoroVoices.map((v) => ({ value: 'kk:' + v.id, label: v.name })))}</optgroup>` : '')
    + (cloudVoices.length ? `<optgroup label="ElevenLabs">${opts(cloudVoices.map((v) => ({ value: 'el:' + v.id, label: v.name })))}</optgroup>` : '')
    + (voices.length ? `<optgroup label="Browser">${opts(voices.map((v) => ({ value: v.name, label: v.name })))}</optgroup>` : '');
  sel.value = settings.voice;
}
$('btn-settings').onclick = () => {
  $('set-mode').value = settings.mode;
  $('set-speak').checked = settings.speak;
  $('set-barge').checked = settings.barge;
  $('set-rate').value = settings.rate;
  $('rate-out').textContent = settings.rate.toFixed(2) + '×';
  $('set-follow').value = settings.follow;
  $('set-settle').value = settings.settle;
  $('set-endpause').value = settings.endPause;
  $('set-headset').checked = settings.headset;
  fillVoices();
  $('settings').showModal();
};
$('set-mode').onchange = (e) => { settings.mode = e.target.value; voice.setMode(settings.mode); saveSettings(); renderState(); };
$('set-speak').onchange = (e) => { settings.speak = voice.speakEnabled = e.target.checked; if (!settings.speak) voice.stopSpeaking(); saveSettings(); };
$('set-barge').onchange = (e) => { settings.barge = voice.bargeIn = e.target.checked; saveSettings(); };
$('set-voice').onchange = (e) => { settings.voice = voice.voiceName = e.target.value; saveSettings(); };
$('set-rate').oninput = (e) => { settings.rate = voice.rate = Number(e.target.value); $('rate-out').textContent = settings.rate.toFixed(2) + '×'; saveSettings(); };
$('set-follow').onchange = (e) => { settings.follow = Math.max(0, Math.min(30, Number(e.target.value) || 0)); voice.followUpMs = settings.follow * 1000; saveSettings(); };
$('set-settle').onchange = (e) => { settings.settle = Math.max(0, Math.min(4, Number(e.target.value) || 0)); voice.settleMs = settings.settle * 1000; saveSettings(); };
$('set-endpause').onchange = (e) => { settings.endPause = Math.max(0.5, Math.min(5, Number(e.target.value) || 3)); voice.endPauseMs = settings.endPause * 1000; saveSettings(); };
$('set-headset').onchange = (e) => { settings.headset = e.target.checked; setHeadsetButton(settings.headset); saveSettings(); };
$('test-voice').onclick = () => voice.speak(P.test, { wakeAfter: false });
$('btn-pair').onclick = () => send({ type: 'pair_start' });
$('btn-logout').onclick =() => { store.del('token'); token = ''; ws?.close(); location.reload(); };

// ── Start ──
renderState();
connect();
if (settings.micOn && settings.mode === 'handsfree') voice.setEnabled(true);
if (settings.headset) setHeadsetButton(true); // may wait for the first tap if the browser blocks autoplay

// The Activity panel lives in the "More" menu now (front-door step 3, his answer 7A on 12/3).
$('menu-activity')?.addEventListener('click', () => { showTab('activity'); const m = $('door-menu'); if (m) m.open = false; });
