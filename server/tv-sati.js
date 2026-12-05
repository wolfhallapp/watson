// Sati's queue (12/5/2026, Horace: "yes with a progress bar, suggestions and her feedback"): the Control Room's view of
// what Sati has been asked to make and how far along it is. Read-only: it never writes her cards or starts a render.
//   Cards:     crew\sati\inbox\<id>.json            written by the crew bridge ("Send to Sati", Lab remakes, handoffs)
//   Her word:  crew\sati\status\<card id>.json      written by Sati's own session: {status, note, suggestions[], render, updated}
//   Progress:  data/commercials/work/<name>/progress.json   written by scripts/commercials/commercial.py as it renders
//   Card turn: crew\tank\turn.json                  who holds the graphics card
// Sati only works when her own session is open, so the suggestions say when it's time to open it.
import fs from 'node:fs';
import path from 'node:path';

export const SATI_SESSION = 'Kitchen TV';
export const CHECK_PHRASE = 'Check your inbox and make what\'s waiting.';
/** Added to every TV card for Sati, so the queue can show where she is and what she thinks. */
export const SATI_STATUS_ASK = 'For the Control Room\'s queue: when you start, write crew\\sati\\status\\<this card\'s id>.json'
  + ' {"status":"working","note":"what you\'re doing","render":"<spec name>","updated":"<ISO time>"}; keep "draft"/"card" in the spec;'
  + ' when you finish (or get stuck) set "status" to "done" (or "stuck"), with a short "note" for Horace (what you made, what didn\'t work)'
  + ' and "suggestions": [one-line ideas for next time]. commercial.py writes the progress bar itself.';

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const ms = (t) => { const n = new Date(t).getTime(); return Number.isFinite(n) ? n : 0; };
const slug = (s) => String(s || '').toLowerCase().replace(/^(remake|tv (commercial|skit|slide)):\s*/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const one = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function list(dir, filter = () => true) { try { return fs.readdirSync(dir).filter(filter); } catch { return []; } }

/** Every render's progress file, newest first. */
export function readProgress(workDir) {
  return list(workDir).map((n) => {
    const p = readJson(path.join(workDir, n, 'progress.json'));
    return p && { ...p, name: p.name || n };
  }).filter(Boolean).sort((a, b) => ms(b.at) - ms(a.at));
}

function cardKind(c) {
  const t = String(c.title || '');
  if (/^remake:/i.test(t)) return 'remake';
  if (/slide/i.test(t)) return 'slide';
  if (/commercial|skit/i.test(t)) return 'make';
  return 'other';
}

/** The draft or spec a card points at (its sources), for matching a render to it. */
function cardLinks(c) {
  const urls = (c.sources || []).map((s) => String(s.url || ''));
  const draft = urls.map((u) => (u.match(/(tvd-\d{8}-[0-9a-f]{6})\.json$/) || [])[1]).find(Boolean) || null;
  const spec = urls.map((u) => (u.match(/specs\/([a-z0-9-]+)\.json$/) || [])[1]).find(Boolean) || null;
  return { draft, spec };
}

/**
 * The queue. library: the Control Room's commercials ({name, title, on, pending}).
 * Returns { cards[], suggestions[], gpu, session, phrase }.
 */
export function satiQueue({ crewDir, workDir, draftsDir, library = [], now = new Date() } = {}) {
  const inbox = path.join(crewDir, 'sati', 'inbox'), statusDir = path.join(crewDir, 'sati', 'status');
  const progress = readProgress(workDir);
  const t = readJson(path.join(crewDir, 'tank', 'turn.json'));
  const gpu = t && t.who && ms(t.expires) > now.getTime() ? { free: false, who: t.who, job: one(t.job, 140), until: t.expires } : { free: true };
  const lib = new Map(library.map((x) => [x.name, x]));
  const used = new Set();

  const cards = list(inbox, (f) => f.endsWith('.json')).map((f) => {
    const c = readJson(path.join(inbox, f)); if (!c) return null;
    const id = c.id || f.replace(/\.json$/, '');
    const her = readJson(path.join(statusDir, `${id}.json`));
    const { draft, spec } = cardLinks(c);
    const d = draft && draftsDir ? readJson(path.join(draftsDir, `${draft}.json`)) : null;
    const title = one(c.title, 90);
    const want = [her?.render, spec, slug(d?.title || title)].filter(Boolean);
    // The render that belongs to this card: named by her, carrying the card or draft id, or the same name/title, started after the card.
    const sent = ms(c.at);
    const pr = progress.find((p) => !used.has(p.name) && ms(p.at) >= sent - 60000 && (p.card === id || (draft && p.draft === draft) || want.includes(p.name) || want.includes(slug(p.title))));
    if (pr) used.add(pr.name);
    const name = pr?.name || her?.render || spec || null;
    const item = name ? lib.get(name) : null;
    const herStatus = ['working', 'done', 'stuck', 'held', 'waiting'].includes(her?.status) ? her.status : null;

    // Stage and the bar: sent 5%, picked up 12%, rendering 12-95%, made 96%, ready for his OK / decided 100%.
    let stage = 'waiting', pct = 5, label = 'Waiting for Sati to pick it up';
    if (herStatus === 'working' || herStatus === 'held' || pr) { stage = 'working'; pct = 12; label = herStatus === 'held' ? 'Sati is holding it' : 'Sati picked it up'; }
    if (pr && !pr.finished && !pr.error) {
      pct = Math.round(12 + 0.83 * (Number(pr.pct) || 0)); label = pr.label || 'Rendering';
      if (now.getTime() - ms(pr.at) > 25 * 60000) { stage = 'stalled'; label = `No progress since ${pr.label || 'the last step'}`; }
    }
    if (pr?.error) { stage = 'stuck'; label = `The render stopped: ${one(pr.error, 160)}`; }
    if (herStatus === 'stuck') { stage = 'stuck'; label = one(her.note, 160) || 'Sati is stuck'; }
    if (pr?.finished) { stage = 'made'; pct = 96; label = 'Made'; }
    if (item?.pending) { stage = 'ready'; pct = 100; label = 'Ready for your OK'; }
    else if (item && pr?.finished) { stage = 'done'; pct = 100; label = item.on ? 'On the TV' : 'Made (kept off)'; }
    if (herStatus === 'done' && stage !== 'ready') { stage = 'done'; pct = 100; label = item?.pending ? 'Ready for your OK' : 'Done'; }

    // Time left, from the render's own pace.
    let eta = null;
    if (pr && !pr.finished && !pr.error && pr.done > 0 && pr.total > pr.done && stage === 'working') {
      const spent = ms(pr.at) - ms(pr.started);
      if (spent > 0) eta = new Date(ms(pr.at) + spent / pr.done * (pr.total - pr.done)).toISOString();
    }
    return {
      id, title, kind: cardKind(c), sent: c.at, ask: one(c.ask, 600), stage, pct, label, eta,
      render: name, draft, mature: /R-RATED/.test(c.ask || ''),
      progress: pr ? { label: pr.label, done: pr.done, total: pr.total, at: pr.at, started: pr.started } : null,
      her: her ? { status: herStatus, note: one(her.note, 800), suggestions: (Array.isArray(her.suggestions) ? her.suggestions : []).map((s) => one(s, 200)).filter(Boolean).slice(0, 6), updated: her.updated || null } : null,
      result: one(c.card?.result, 400),
    };
  }).filter(Boolean).sort((a, b) => ms(b.sent) - ms(a.sent));

  return { cards, suggestions: suggest({ cards, gpu, now }), gpu, session: SATI_SESSION, phrase: CHECK_PHRASE };
}

/** Plain-spoken next steps, from the queue itself. Each: {icon, text, act?} (act: 'copy' | 'onair' | 'lab'). */
export function suggest({ cards, gpu, now = new Date() }) {
  const out = [];
  const open = cards.filter((c) => !['done', 'ready', 'made'].includes(c.stage));
  const waiting = open.filter((c) => c.stage === 'waiting');
  if (waiting.length) {
    const oldest = waiting.reduce((a, c) => (ms(c.sent) < ms(a.sent) ? c : a));
    const hrs = (now.getTime() - ms(oldest.sent)) / 3600000;
    out.push({ icon: '▶', act: 'copy', text: `${waiting.length} card${waiting.length === 1 ? '' : 's'} waiting${hrs >= 1 ? `, the oldest for ${hrs < 24 ? Math.round(hrs) + ' h' : Math.round(hrs / 24) + ' days'}` : ''}. Sati works only while her session is open: open the "${SATI_SESSION}" session in Claude and paste "${CHECK_PHRASE}"` });
  }
  const byTitle = new Map();
  for (const c of open) { const k = slug(c.title); byTitle.set(k, [...(byTitle.get(k) || []), c]); }
  for (const [, cs] of byTitle) if (cs.length > 1 && cs.some((c) => c.kind === 'remake')) {
    out.push({ icon: '🔁', text: `"${cs[0].title.replace(/^(Remake|TV \w+):\s*/i, '')}" has ${cs.length} cards (a make and a remake). Ask Sati to do them in one pass, with your Lab notes applied to the new cut.` });
  }
  if (!gpu.free) out.push({ icon: '⏳', text: `The graphics card is busy (${gpu.who}: ${gpu.job}) until ${new Date(gpu.until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' })}. Sati waits for it before rendering.` });
  else if (open.length) out.push({ icon: '✓', text: 'The graphics card is free right now, a good time for Sati to render.' });
  const stuck = open.filter((c) => c.stage === 'stuck' || c.stage === 'stalled');
  for (const c of stuck) out.push({ icon: '⚠', act: 'copy', text: `"${c.title}" ${c.stage === 'stalled' ? 'hasn\'t moved in a while' : 'stopped'}. Open her session and ask her to check it.` });
  const ready = cards.filter((c) => c.stage === 'ready');
  if (ready.length) out.push({ icon: '★', act: 'onair', text: `${ready.length} cut${ready.length === 1 ? ' is' : 's are'} ready. Watch ${ready.length === 1 ? 'it' : 'them'} with ▶ TV and OK ${ready.length === 1 ? 'it' : 'them'} in On Air, or score ${ready.length === 1 ? 'it' : 'them'} in the Quality Lab.` });
  // Lab scores on the cards' own asks: weak motion means stills with camera moves beat today's video model.
  for (const c of open) {
    const m = c.ask.match(/Motion (\d)\/5/);
    if (m && Number(m[1]) <= 2) { out.push({ icon: '🎥', text: `"${c.title.replace(/^Remake:\s*/i, '')}" scored Motion ${m[1]}/5. Until a better video model is approved, ask for fewer key shots: sharp stills with a camera move look better than melting video.` }); break; }
  }
  if (!out.length) out.push({ icon: '☕', text: 'Nothing waiting on Sati. Make something in the Director or the Studio and send it to her.' });
  return out;
}
