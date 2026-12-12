// D&D table mode (12/12): who is talking, and the table-mode phrases. Pure functions, shared by the Oracle's server
// (server/dnd-table.js) and her page (voice.js uses heroWake so a hero's name works like a wake word at the table).

/** Lowercase letters and spaces only. "Rumble's" -> "rumbles". */
export const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Optimal string alignment distance (edits, with a swap of two neighbours counting as one). */
export function editDistance(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

// Speech-to-text swaps these first letters ("Cerena", "Kai"/"Chi"); anything else must start the same.
const SAME_START = [['c', 's'], ['c', 'k'], ['k', 'q'], ['b', 'v']];
const startsAlike = (a, b) => a[0] === b[0] || SAME_START.some(([x, y]) => (a[0] === x && b[0] === y) || (a[0] === y && b[0] === x));

/** Does one spoken word mean this name? Exact, plural or possessive, a near miss, or a short form of a long name. */
export function wordMatches(word, name) {
  const w = norm(word), nm = norm(name);
  if (!w || !nm || w.length < 3) return false;
  if (w === nm || w === nm + 's' || w === nm + 'es') return true;
  if (nm.length >= 7 && w.length >= 3 && nm.startsWith(w)) return true; // "Ben", "Benji" for Benjamin
  if (!startsAlike(w, nm)) return false;
  const base = w.endsWith('s') && w.length > nm.length ? w.slice(0, -1) : w; // "Serinas" -> "serina"
  const allowed = nm.length >= 8 ? 2 : nm.length >= 5 ? 1 : 0;
  return Math.min(editDistance(w, nm), editDistance(base, nm)) <= allowed;
}

/**
 * Heroes from GET /dnd/state's `state`: [{ short, name, player }] for each seated hero.
 * `player` is the seat (horace, taylor, jake), so "Taylor says..." finds Taylor's hero too.
 */
export function heroesOf(state) {
  const S = state || {}, seats = S.seats || {}, chars = S.chars || {};
  const out = [];
  for (const [player, id] of Object.entries(seats)) {
    const c = id && chars[id];
    if (!c) continue;
    const name = String(c.name || ''), short = String(c.short || name.split(/\s+/)[0] || '');
    if (short) out.push({ short, name, player });
  }
  return out;
}

/**
 * The first seated hero named in what was said, as its short name, or `fallback` (Rumble, Horace's hero).
 * Hero first names, full names and the player's own first name all count.
 */
export function detectWho(text, heroes, fallback = 'Rumble') {
  const words = norm(text).split(' ').filter(Boolean);
  for (const w of words) {
    for (const h of heroes || []) {
      const names = [h.short, ...String(h.name || '').split(/\s+/).slice(0, 1), h.player].filter(Boolean);
      if (names.some((n) => wordMatches(w, n))) return h.short;
    }
  }
  const fb = (heroes || []).find((h) => norm(h.short) === norm(fallback));
  return fb ? fb.short : (heroes && heroes.length ? heroes.find((h) => h.player === 'horace')?.short || heroes[0].short : fallback);
}

/**
 * True when a hero is named anywhere in the words, for the page's table wake. Hero names only: "Taylor, pass the
 * chips" is table talk, not a move (detectWho still knows the players' names once something is sent).
 */
export function heroWake(text, heroes) {
  const words = norm(text).split(' ').filter(Boolean);
  return words.some((w) => (heroes || []).some((h) => h.short && wordMatches(w, h.short)));
}

// Table-mode phrases. Whole-utterance matches only, so everyday talk ("go to the table saw") never trips them.
const LEAD = String.raw`^(?:(?:hey\s+|ok(?:ay)?\s+)?(?:the\s+)?oracle\s+)?(?:ok(?:ay)?\s+|alright\s+|all right\s+)?(?:please\s+)?`;
const TAIL = String.raw`(?:\s+(?:please|now|tonight|oracle))*$`;
const ON = [
  String.raw`(?:take|bring)\s+us\s+(?:back\s+)?to\s+the\s+(?:game\s+|d\s?(?:and|n|&)\s?d\s+)?table`,
  String.raw`(?:let'?s\s+)?(?:go|head)\s+(?:back\s+)?to\s+the\s+(?:game\s+|d\s?(?:and|n|&)\s?d\s+)?table`,
  String.raw`(?:turn\s+)?table\s+mode(?:\s+on)?`,
  String.raw`(?:start|begin|enter)\s+table\s+mode`,
  String.raw`(?:turn|switch)\s+on\s+table\s+mode`,
  String.raw`let'?s\s+play\s+(?:some\s+)?(?:d\s?(?:and|n|&)\s?d|dungeons\s+(?:and|n)\s+dragons)`,
].map((s) => new RegExp(LEAD + '(?:' + s + ')' + TAIL, 'i'));
const OFF = [
  String.raw`(?:let'?s\s+)?(?:leave|exit|quit|close)\s+(?:the\s+)?table(?:\s+mode)?`,
  String.raw`(?:get|stand)\s+up\s+from\s+the\s+table`,
  String.raw`(?:turn\s+)?table\s+mode\s+off`,
  String.raw`(?:turn\s+off|end|stop|exit|quit)\s+table\s+mode`,
  String.raw`(?:end|stop|quit|pause)\s+(?:the\s+)?(?:game|session)(?:\s+for\s+(?:tonight|now))?`,
  String.raw`(?:we'?re|we\s+are)\s+done(?:\s+playing)?(?:\s+for\s+(?:tonight|now|the\s+night))?`,
  String.raw`back\s+to\s+normal(?:\s+mode)?`,
].map((s) => new RegExp(LEAD + '(?:' + s + ')' + TAIL, 'i'));

const clean = (t) => String(t || '').trim().replace(/[.!?,]+$/g, '').replace(/[,]/g, '').replace(/\s+/g, ' ');
/** 'on', 'off' or null. */
export function tablePhrase(text) {
  const t = clean(text);
  if (!t) return null;
  if (OFF.some((r) => r.test(t))) return 'off';
  if (ON.some((r) => r.test(t))) return 'on';
  return null;
}

// Asked of the Oracle, not the game: at the table these leave table mode and go to her.
const NON_GAME = [
  /^(?:what(?:'s|\s+is)\s+the\s+(?:time|date|weather|temperature|forecast|pool|balance|budget))\b/i,
  /^what\s+time\s+is\s+it\b/i,
  /^how\s+much\s+(?:money\s+)?is\s+in\s+the\s+pool\b/i,
  /^(?:remind\s+me|set\s+(?:a|an)\s+(?:reminder|timer|alarm))\b/i,
  /^(?:check|read|open)\s+(?:my|the)\s+(?:email|e-mail|mail|inbox|calendar|budget|bills|texts?|messages)\b/i,
  /^(?:text|email|e-mail|call|message)\s+(?:taylor|jake|mom|dad|someone)\b/i,
  /^(?:turn|switch)\s+(?:on|off)\s+the\s+(?:lights?|tv|monitors?|cameras?)\b/i,
  /^(?:sleep|black\s*out)\s+the\s+monitors\b/i,
  /^(?:add|put)\s+.{1,60}\s+(?:to|on)\s+(?:the|my)\s+(?:list|shopping\s+list|grocery\s+list|to-?do(?:\s+list)?|calendar)\b/i,
  /^(?:deploy|push|commit|run\s+the\s+tests)\b/i,
  /^(?:how(?:'s|\s+is)\s+(?:my|the)\s+(?:internet|wifi|starlink|budget|money))\b/i,
];
export const isNonGame = (text) => {
  const t = clean(String(text || '').replace(/^(?:(?:hey\s+)?(?:the\s+)?oracle[\s,]+)/i, ''));
  return NON_GAME.some((r) => r.test(t));
};

/**
 * What to do with an utterance at the table:
 *   { action: 'off' }                                 leave table mode
 *   { action: 'oracle', text }                        not for the game: leave table mode and give it to the Oracle
 *   { action: 'act', who, text, kind }                send to the DM (kind: undefined for a hero's action, or recap / monsters / continue / ooc)
 *   { action: 'ignore' }                              nothing usable (a cough, "um")
 * via: 'table' when a hero's name woke the page (always a game line).
 */
export function routeTable(text, heroes, { via = '' } = {}) {
  const raw = String(text || '').trim();
  const t = raw.replace(/^(?:(?:hey\s+)?(?:the\s+)?oracle[\s,.!-]*)/i, '').trim();
  if (tablePhrase(raw) === 'off') return { action: 'off' };
  if (norm(t).replace(/\b(?:um+|uh+|hmm+|ah+|er+)\b/g, '').trim().length < 2) return { action: 'ignore' };
  if (via !== 'table' && isNonGame(t)) return { action: 'oracle', text: t };
  const c = clean(t).toLowerCase();
  if (/^(?:dm\s+|dungeon\s+master\s+)?(?:give\s+(?:us\s+)?a\s+|do\s+a\s+)?recap(?:\s+please)?$|^(?:where\s+were\s+we|what\s+happened\s+last\s+time)$/.test(c)) return { action: 'act', kind: 'recap', text: '', who: '' };
  if (/^(?:(?:it'?s\s+)?(?:the\s+)?monsters?(?:'?s?)?\s+turn|monsters?\s+go|run\s+the\s+monsters?)$/.test(c)) return { action: 'act', kind: 'monsters', text: '', who: '' };
  if (/^(?:dm\s+)?(?:continue|go\s+on|keep\s+going|what\s+happens\s+next)$/.test(c)) return { action: 'act', kind: 'continue', text: '', who: '' };
  const ooc = t.match(/^(?:out\s+of\s+character|o\s?o\s?c)[\s,:.-]+(.+)$/i);
  if (ooc) return { action: 'act', kind: 'ooc', text: ooc[1].trim(), who: '' };
  return { action: 'act', who: detectWho(t, heroes), text: t };
}
