// The Studio's timing (12/4/2026, Horace's 2C 3A): one set of rules for the Control Room's rough cut and the spec
// Sati renders from, so what he times in the preview is what she makes. Pure: no DOM, no files.
//   scene: { camera, video, hold, lines: [{ text, pause, speed, dur? }] }  ->  seconds per scene, `at` per line.

/** Camera moves for a still: a gentle zoom or pan across the shot (the default), or none. */
export const CAMERAS = [
  { id: 'in', name: 'Slow zoom in' }, { id: 'out', name: 'Slow zoom out' },
  { id: 'left', name: 'Pan left' }, { id: 'right', name: 'Pan right' }, { id: 'still', name: 'Hold still' },
];
/** How a line is said. ex/cfg are Chatterbox's drama and pacing (a lower cfg is slower) for the designed voices. */
export const STYLES = [
  { id: 'natural', name: 'Natural', ex: 0.5, cfg: 0.4 },
  { id: 'deadpan', name: 'Deadpan', ex: 0.25, cfg: 0.4 },
  { id: 'warm', name: 'Warm', ex: 0.45, cfg: 0.4 },
  { id: 'excited', name: 'Excited', ex: 0.85, cfg: 0.3 },
  { id: 'booming', name: 'Booming announcer', ex: 0.75, cfg: 0.35 },
  { id: 'sarcastic', name: 'Sarcastic', ex: 0.6, cfg: 0.45 },
  { id: 'hushed', name: 'Hushed', ex: 0.3, cfg: 0.4 },
  { id: 'sad', name: 'Sad and slow', ex: 0.35, cfg: 0.3 },
];
export const LIMITS = { pause: [0, 3], hold: [0, 4], speed: [0.8, 1.25], total: 180, scenes: 24, lines: 8, minScene: 2, gap: 0.15, lead: 0.4 }; // 12/4: deeper skits, up to 3 minutes // lead: a breath before the very first line

const clamp = (v, [lo, hi], d) => { const n = v === null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const r1 = (n) => Math.round(n * 10) / 10;
export const pauseOf = (l) => clamp(l?.pause, LIMITS.pause, 0);
export const holdOf = (sc) => clamp(sc?.hold, LIMITS.hold, 0.8);
export const speedOf = (l) => clamp(l?.speed, LIMITS.speed, 1);

/** A line's length: what the voice really took (dur, measured in the rough cut) or a guess from its words. */
export function lineSeconds(l) {
  const d = Number(l?.dur);
  if (Number.isFinite(d) && d > 0 && d < 30) return d;
  const words = String(l?.text || '').trim().split(/\s+/).filter(Boolean).length;
  return words ? r1(0.3 + words / 2.7 / speedOf(l)) : 0;
}

/** { scenes: [{ start, seconds, lines: [{ at, seconds }] }], total, guessed } for the shots in order. */
export function timeline(scenes) {
  let t = 0, guessed = false;
  const out = (scenes || []).map((sc, i) => {
    const start = t; let c = t + (i === 0 ? LIMITS.lead : 0);
    const lines = (sc.lines || []).filter((l) => String(l?.text || '').trim()).map((l) => {
      if (!(Number(l.dur) > 0)) guessed = true;
      c += pauseOf(l);
      const at = r1(c), seconds = lineSeconds(l);
      c += seconds + LIMITS.gap;
      return { at, seconds: r1(seconds) };
    });
    const seconds = r1(Math.max(LIMITS.minScene, c - start + holdOf(sc)));
    t = start + seconds;
    return { start: r1(start), seconds, lines };
  });
  return { scenes: out, total: r1(t), guessed };
}

/** The word to lean on, written in capitals for the voice (the first match, whole word). */
export function stressed(text, word) {
  const w = String(word || '').trim();
  if (!w) return String(text || '');
  const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return String(text || '').replace(re, (m) => m.toUpperCase());
}
