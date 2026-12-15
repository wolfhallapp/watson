// The Line, fast (Horace 12/14: phone answers in 3-5 seconds, not 20-60). Wolf Hall's line hub (a Durable Object in
// the worker) holds each of Horace's phone questions and the answer as it is written. This keeps one WebSocket open
// to it (GET /line/connect, master key): a question arrives the moment he asks it ("ask"), Taylor's arrive as a
// "nudge" (look at /line/pending now; his walled-off path is unchanged), and each sentence of the answer goes back as
// it is written ("part"), with its voice clip ("audio", Kokoro, the agent's page voice) right behind it. The hub sleeps
// between messages, so an idle line costs nothing; a "ping" every 30 s is answered by Cloudflare without waking it.
// When the line is down (the worker isn't deployed yet, the PC is offline), the Line falls back to polling Notion as before.
import WebSocket from 'ws';
import { WORKER_URL, workerKey } from './knowledge.js';

export const hubUrl = (base = WORKER_URL) => base.replace(/^http/, 'ws') + '/line/connect';

/** Connects and keeps reconnecting (1 s, doubling to 60 s). Returns { open, send(obj), stop() }. */
export function connectHub({ onAsk, onNudge, onHello, onCancel, onStop, onOpen, onClose, key = workerKey, url = hubUrl(), WS = WebSocket, log = console, pingMs = 30000, now = Date.now } = {}) {
  let ws = null, open = false, stopped = false, backoff = 1000, ping = null, quiet = false, upAt = 0, heard = 0, ponged = false;
  const go = () => {
    if (stopped) return;
    const k = key();
    if (!k) { setTimeout(go, 60000); return; }
    ws = new WS(url, { headers: { 'X-Worker-Key': k } });
    ws.on('open', () => {
      open = true; backoff = 1000; quiet = false; upAt = heard = now(); ponged = false;
      log.log?.('  The Line: the fast line to Wolf Hall is open (questions arrive at once, answers stream).');
      // 12/15: a line that stops answering pings (a dropped Starlink route can leave it half-open, never "closed") is
      // dropped after three silent pings, so it reconnects instead of quietly missing questions. Armed only once a pong
      // has come back, so a hub that never answers pings is left as it was.
      const me = ws;
      ping = setInterval(() => {
        if (ponged && now() - heard > pingMs * 3) { log.warn?.('[line] the fast line went silent; dropping it'); try { me.terminate ? me.terminate() : me.close(); } catch { /* */ } return; }
        try { me.send('ping'); } catch { /* closing */ }
      }, pingMs);
      // 12/15 gap sweep: a phone question asked while the line was down went only to Notion, so look there now.
      try { onOpen?.(); } catch (e) { log.warn?.('[line] on open:', e.message); }
    });
    ws.on('message', (data) => {
      heard = now();
      const s = String(data);
      if (s === 'pong') { ponged = true; return; }
      let m; try { m = JSON.parse(s); } catch { return; }
      try {
        if (m.type === 'ask') onAsk?.(m.chat);
        else if (m.type === 'nudge') onNudge?.(typeof m.for === 'string' ? m.for : null); // 12/15: a kind for the PC's other helpers
        else if (m.type === 'hello') onHello?.(m.nudges); // 12/15: the kinds this worker nudges (server/pc-nudges.js)
        else if (m.type === 'cancel') onCancel?.(m.id);
        else if (m.type === 'stop') onStop?.(m.id); // 12/15: Horace tapped Stop on his phone mid-answer
      } catch (e) { log.warn?.('[line] hub message:', e.message); }
    });
    ws.on('error', (e) => { if (!quiet) { log.warn?.(`[line] fast line: ${e.message} (polling Notion until it's back)`); quiet = true; } });
    ws.on('close', (code, reason) => {
      const was = open; open = false; clearInterval(ping); ping = null;
      onHello?.([]); // until the next hello, every helper polls at its own pace
      // 12/15 sweep: it closed every 10-20 min with no clue why, so say the close code, reason and how long it was up.
      if (was) log.warn?.(`[line] the fast line closed (${closeWhy(code, reason, now() - upAt)}); reconnecting`);
      if (was) { try { onClose?.(); } catch (e) { log.warn?.('[line] on close:', e.message); } } // back to the normal Notion pace
      if (!stopped) setTimeout(go, backoff);
      backoff = Math.min(backoff * 2, 60000);
    });
  };
  go();
  return {
    get open() { return open; },
    send(obj) { if (!open) return false; try { ws.send(JSON.stringify(obj)); return true; } catch { return false; } },
    stop() { stopped = true; clearInterval(ping); try { ws?.close(); } catch { /* */ } },
  };
}

/** One short clue for a closed line: "code 1006, up 14 min" (plus the reason when the other side gave one). */
export function closeWhy(code, reason, upMs) {
  const r = String(reason || '').trim().slice(0, 60);
  const up = upMs >= 120000 ? `${Math.round(upMs / 60000)} min` : `${Math.max(0, Math.round(upMs / 1000))} s`;
  return `code ${code ?? '?'}${r ? `, "${r}"` : ''}, up ${up}`;
}

/** Kokoro's 32-bit float WAV as 16-bit PCM: half the bytes, and every phone plays it. Anything else is returned as is. */
export function wavTo16(wav) {
  const b = Buffer.from(wav);
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.readUInt16LE(20) !== 3 || b.readUInt16LE(34) !== 32) return b;
  const ch = b.readUInt16LE(22), rate = b.readUInt32LE(24);
  let p = 12, data = -1, len = 0; // find the data chunk
  while (p + 8 <= b.length) { const id = b.toString('ascii', p, p + 4), sz = b.readUInt32LE(p + 4); if (id === 'data') { data = p + 8; len = Math.min(sz, b.length - data); break; } p += 8 + sz + (sz & 1); }
  if (data < 0) return b;
  const n = Math.floor(len / 4), out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0, 'ascii'); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii'); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(ch, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * ch * 2, 28); out.writeUInt16LE(ch * 2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii'); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, b.readFloatLE(data + i * 4))); out.writeInt16LE(Math.round(v * 32767), 44 + i * 2); }
  return out;
}

// Each agent's phone voice while streaming: her or his own page's Kokoro voice (public/app.js). The full designed
// voices (Trinity's Qwen clone) stay on the ▶ Listen replay; they take too long for sentence-by-sentence.
// Night Shift 12/15: the warm Qwen clone took 2.9 s for a 5-word line and 4.5-7.7 s for 12-13 words (budget ~1.5 s).
// Against her clip, Heart is the nearest Kokoro voice (speaker match 0.82, pitch 210 Hz vs her 222; Bella 0.77,
// Isabella 0.72, Jessica 0.71, Sarah 0.68; the slowed "~0.86" variants 0.59-0.62 sit too low). Every voice here must
// be in KOKORO_VOICES (server/tts.js) or Kokoro quietly swaps in Heart.
export const LIVE_VOICES = { oracle: 'af_sarah~0.86', trinity: 'af_heart', morpheus: 'am_onyx~0.9' };
export const MAX_CLIP_B64 = 900000; // the hub keeps clips up to 1.5 MB; WebSocket messages stay well under 1 MiB

/** One sentence's clip as base64 16-bit WAV, or null (no voice, too long, or Kokoro failed). */
export async function liveClip(agent, text, { synth } = {}) {
  const voice = LIVE_VOICES[agent];
  if (!voice) return null;
  const say = synth || (await import('./tts.js')).synthesizeKokoro;
  const r = await say(text, voice);
  if (!r?.ok || !r.audio) return null;
  const b64 = wavTo16(r.audio).toString('base64');
  return b64.length <= MAX_CLIP_B64 ? b64 : null;
}
