// The Quality Lab (12/4/2026, Horace's 1D step C): a scorecard for every commercial and skit (timing, voice, motion,
// picture, 1-5, and his notes), the scored cut kept so an old cut and the new one play side by side, and his notes
// going straight into the next render: "Send to Sati" puts them on her card with the spec, and "Open in Studio"
// turns the spec into a Studio draft he can re-time. Kept in data/tv-sandbox/lab/ (scores.json + cuts/<name>/<cut>.mp4).
// Nothing here airs or renders.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { COMMERCIALS_DIR } from './tv.js';
import { crewHandoff } from './crew.js';
import { SATI_STATUS_ASK } from './tv-sati.js';
import { saveDraft } from './tv-sandbox.js';

export const LAB_DIR = path.join(DATA_DIR, 'tv-sandbox', 'lab');
export const MARKS = [
  { id: 'timing', name: 'Timing', hint: 'pauses, the joke landing, nothing rushed' },
  { id: 'voice', name: 'Voice', hint: 'the right voice, inflection that sells it' },
  { id: 'motion', name: 'Motion', hint: 'smooth, no warping faces or melting hands' },
  { id: 'picture', name: 'Picture', hint: 'sharp, the right people, no garbled words' },
];
const KEEP_CUTS = 4; // scored cuts kept per commercial, newest first (scorecards are all kept)
const NAME = /^[a-z0-9-]{1,80}$/, CUT = /^c\d{13}-\d{1,10}$/;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const one = (s, n) => String(s ?? '').replace(/[\r\t]+/g, ' ').trim().slice(0, n);
function writeAtomic(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = `${f}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(v, null, 1) + '\n'); fs.renameSync(tmp, f); }

export function createLab({ dir = LAB_DIR, commercialsDir = COMMERCIALS_DIR, list = () => [], titleOf = (n) => ({ title: n, format: 'commercial' }),
  handoff = crewHandoff, draftsDir, photos = () => [], now = () => new Date() } = {}) {
  const scoresFile = path.join(dir, 'scores.json'), cutsDir = path.join(dir, 'cuts');
  const read = () => { try { const d = JSON.parse(fs.readFileSync(scoresFile, 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; } };
  const mp4 = (name) => path.join(commercialsDir, name, `${name}.mp4`);
  const known = (name) => { if (!NAME.test(String(name || '')) || !list().includes(name)) throw bad('no such commercial', 404); return name; };
  /** A cut is the mp4 as it is now: its last change time and size, so a re-render is a new cut. */
  const cutOf = (name) => { const s = fs.statSync(mp4(name)); return `c${String(Math.round(s.mtimeMs)).padStart(13, '0')}-${s.size}`; };
  const keptCuts = (name) => { try { return fs.readdirSync(path.join(cutsDir, name)).filter((f) => CUT.test(f.slice(0, -4)) && f.endsWith('.mp4')).map((f) => f.slice(0, -4)).sort().reverse(); } catch { return []; } };
  const specOf = (name) => {
    for (const f of [`${name}.json`, `${name.replace(/^ad-/, '')}.json`]) {
      const p = path.join(commercialsDir, 'specs', f);
      try { return { file: p, spec: JSON.parse(fs.readFileSync(p, 'utf8')) }; } catch { /* next */ }
    }
    return null;
  };

  /** A remake made under its own name (so it waits for his OK) names its original in the spec ("remakeOf"):
   * 12/5 Horace, "compare it in the quality lab with the original". The original's kept cuts, with their scores,
   * and whether its own mp4 is still there to play as it is now. */
  function originOf(name, all) {
    const of = specOf(name)?.spec?.remakeOf;
    if (!of || of === name || !NAME.test(String(of))) return null;
    const cards = Array.isArray(all[of]) ? all[of] : [];
    const cuts = keptCuts(of).map((cut) => ({ cut, scores: cards.filter((c) => c.cut === cut).pop()?.scores || null }));
    const live = fs.existsSync(mp4(of));
    if (!cuts.length && !live) return null;
    return { name: of, title: titleOf(of).title, cuts, live };
  }

  function state() {
    const all = read();
    return {
      marks: MARKS,
      items: list().map((name) => {
        let cut = null; try { cut = cutOf(name); } catch { /* gone */ }
        const cards = Array.isArray(all[name]) ? all[name] : [];
        const last = cards[cards.length - 1] || null;
        return { name, ...titleOf(name), cut, cuts: keptCuts(name), cards: cards.slice(-12).reverse(), last,
          scoredThisCut: !!cards.some((c) => c.cut === cut), hasSpec: !!specOf(name), origin: originOf(name, all) };
      }),
    };
  }

  /** body: { name, scores: { timing, voice, motion, picture }, notes }. Keeps a copy of the scored cut. */
  function score(b) {
    const name = known(b?.name);
    const scores = {};
    for (const m of MARKS) {
      const v = Number(b?.scores?.[m.id]);
      if (b?.scores?.[m.id] == null || b.scores[m.id] === '') continue;
      if (!Number.isInteger(v) || v < 1 || v > 5) throw bad(`${m.name}: 1 to 5`);
      scores[m.id] = v;
    }
    const notes = one(b?.notes, 1500);
    if (!Object.keys(scores).length && !notes) throw bad('give it at least one score or a note');
    const cut = cutOf(name), keep = path.join(cutsDir, name, `${cut}.mp4`);
    if (!fs.existsSync(keep)) {
      fs.mkdirSync(path.dirname(keep), { recursive: true });
      fs.copyFileSync(mp4(name), keep);
      for (const old of keptCuts(name).slice(KEEP_CUTS)) { try { fs.unlinkSync(path.join(cutsDir, name, `${old}.mp4`)); } catch { /* */ } }
    }
    const all = read();
    const card = { at: now().toISOString(), cut, scores, notes };
    all[name] = (Array.isArray(all[name]) ? all[name] : []).concat(card).slice(-60);
    writeAtomic(scoresFile, all);
    return card;
  }

  /** A kept cut's file, or null. */
  function cutFile(name, cut) {
    if (!NAME.test(String(name || '')) || !CUT.test(String(cut || ''))) return null;
    const f = path.join(cutsDir, name, `${cut}.mp4`);
    return fs.existsSync(f) ? f : null;
  }

  /** "Send notes to Sati to remake": a crew card (never a render) with his newest scorecard and the spec. */
  async function remake(b) {
    const name = known(b?.name);
    const all = read(), cards = Array.isArray(all[name]) ? all[name] : [];
    const last = cards[cards.length - 1];
    if (!last) throw bad('score it first, so Sati has your notes');
    if (last.sentAt) throw bad('these notes already went to Sati; score the new cut first', 409);
    const sp = specOf(name), { title } = titleOf(name);
    const marks = MARKS.filter((m) => last.scores[m.id]).map((m) => `${m.name} ${last.scores[m.id]}/5`).join(', ');
    const weak = MARKS.filter((m) => last.scores[m.id] && last.scores[m.id] <= 2).map((m) => m.name.toLowerCase());
    const r = await handoff({
      to: 'sati', title: `Remake: ${one(title, 60)}`, needsHorace: false,
      ask: `Horace scored "${one(title, 60)}" in the Quality Lab${marks ? ` (${marks})` : ''}.${last.notes ? ` His notes: "${last.notes}".` : ''}`
        + `${weak.length ? ` Fix the ${weak.join(' and ')} first.` : ''} Remake it from ${sp ? sp.file : 'its spec'} with scripts/commercials/commercial.py`
        + ' (a spec timed in the Studio keeps his timing, camera moves and key shots). The new cut replaces the old one and comes back to "Needs your OK"; he compares them side by side in the Lab. ' + SATI_STATUS_ASK,
      builtOn: 'nothing live: a Quality Lab scorecard from the TV control room',
      sources: [{ label: 'Scorecards', url: scoresFile }, ...(sp ? [{ label: 'Spec', url: sp.file }] : [])],
    });
    if (!r?.ok) throw bad(r?.message || 'the crew card was not written');
    last.sentAt = now().toISOString(); last.card = r.id || null;
    writeAtomic(scoresFile, all);
    return { card: r.id || null, message: r.message };
  }

  /** "Open in Studio": the spec as a Studio draft, his newest notes on the first line's note, ready to re-time. */
  function toStudio(b) {
    const name = known(b?.name);
    const sp = specOf(name);
    if (!sp) throw bad('this one has no spec to open', 404);
    const s = sp.spec, all = read(), last = (all[name] || []).slice(-1)[0];
    const scenesIn = Array.isArray(s.scenes) ? s.scenes.slice(0, 8) : [];
    const lines = Array.isArray(s.lines) ? s.lines : [];
    // Old specs: 5-second scenes and lines placed by time; a Studio spec keeps its own scene numbers and direction.
    // Old scenes open as stills with a camera move (his 2C); he ticks "Key shot" on the ones worth real video.
    const sceneOf = (l) => Math.min(scenesIn.length, Math.max(1, Number(l.scene) || Math.floor((Number(l.at) || 0) / 5) + 1));
    const scenes = scenesIn.map((sc, i) => ({
      prompt: one(sc.prompt, 400) || `Scene ${i + 1}`, motion: one(sc.motion, 200), camera: sc.camera, video: !!sc.video, hold: sc.hold, photo: sc.photo,
      lines: lines.filter((l) => sceneOf(l) === i + 1).map((l) => ({ speaker: l.speaker, text: l.text, delivery: l.delivery, style: l.style, pause: l.pause, speed: l.speed, stress: l.stress, voice: l.voice })),
    }));
    if (last?.notes && scenes[0]?.lines[0]) scenes[0].lines[0].delivery = one(`Lab notes: ${last.notes}`, 120);
    const fmt = s.format === 'skit' || s.group ? 'skit' : 'commercial';
    return saveDraft({ type: 'script', title: one(s.title, 60) || titleOf(name).title, format: fmt, voice: s.voice, mood: s.mood, punch: s.punch,
      photos: (s.photos || []).map((p) => String(p).split('/').pop().replace(/\.jpg$/, '')), scenes }, { ...(draftsDir ? { dir: draftsDir } : {}), now: now(), photos: photos() });
  }

  return { state, score, cutFile, remake, toStudio };
}
