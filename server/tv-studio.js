// The Studio's rough cut (12/4/2026, Horace's 2C 3A): a line read in its real designed voice with his direction, and
// a stand-in music bed, for the Control Room's preview. Lines are cached in data/tv-sandbox/voice-cache so a replay is
// instant; one read at a time, so the Studio never crowds the Oracle's own voice. Nothing here renders or airs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.js';
import { synthesizeDesigned } from './tts.js';
import { voices } from './tv-sandbox.js';
import { STYLES, speedOf, stressed } from '../public/studio-timing.js';
import { jingle, wavBuffer } from '../scripts/commercials/music.mjs';

export const VOICE_CACHE = path.join(DATA_DIR, 'tv-sandbox', 'voice-cache');
const KEEP = 400; // cached lines kept, newest first
const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const fail = (status, error) => ({ ok: false, status, error });

let chain = Promise.resolve();
const oneAtATime = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

function prune(dir) {
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.wav')).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const x of files.slice(KEEP)) fs.unlinkSync(path.join(dir, x.f));
  } catch { /* a cache, nothing more */ }
}

/** body: { voice, text, style, speed, stress } -> { ok, audio, cached } or { ok: false, status, error }. */
export async function studioSay(body, { dir = VOICE_CACHE, synth = synthesizeDesigned } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const voice = String(b.voice || '');
  if (!voices().some((v) => v.id === voice)) return fail(400, 'pick one of the TV voices');
  const text = one(b.text, 300);
  if (!text) return fail(400, 'nothing to say');
  const style = STYLES.find((s) => s.id === b.style) || STYLES[0];
  const speed = speedOf(b), said = stressed(text, one(b.stress, 40));
  const key = crypto.createHash('sha256').update(JSON.stringify([voice, said, style.ex, style.cfg, speed])).digest('hex').slice(0, 32);
  const file = path.join(dir, `${key}.wav`);
  if (fs.existsSync(file)) { const now = new Date(); try { fs.utimesSync(file, now, now); } catch { /* */ } return { ok: true, audio: fs.readFileSync(file), cached: true }; }
  const r = await oneAtATime(() => synth(said, voice, speed, { say: { exaggeration: style.ex, cfg: style.cfg } }));
  if (!r?.ok) return fail(r?.status || 502, r?.error || 'the voice did not answer');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, r.audio);
  prune(dir);
  return { ok: true, audio: r.audio, cached: false };
}

/** A stand-in music bed for the rough cut: our own synth jingle (the chosen mood is made at Sati's final render). */
export function studioMusic(seconds) {
  const s = Math.min(65, Math.max(2, Number(seconds) || 20));
  const sr = 22050;
  return wavBuffer(jingle(s, sr), sr);
}
