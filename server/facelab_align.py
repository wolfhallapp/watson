# Face lab (Oracle front door, step 1, 12/3/2026): word timings for her spoken lines, so the face's lips land on
# the right word at the right moment.
#
# How: we already know WHAT she said (the text we gave the voice), so we only need WHEN. wav2vec2 (Meta,
# Apache-2.0, facebook/wav2vec2-base-960h) scores every 20 ms of audio against every letter, and a forced
# alignment (the CTC "trellis" method WhisperX uses) finds the best path of the text's letters through the
# audio. That gives each word's start and end to about 20 ms.
# First version used Whisper's word timestamps: they put the first word at 0 ms while her voice starts
# 100-265 ms in, so the mouth moved ~0.2 s early (measured 12/3). Whisper stays only to transcribe a clip
# when no text is given (the Qwen clone's reference clip).
#
# Runs with ~/tts/.venv/bin/python; about 0.4 GB of graphics memory.
# Line protocol like cookvoice_serve.py: {"wav", "text"} -> {"ok", "words", "start", "end", "dur", "score"}
import json
import re
import sys
import time

import numpy as np
import soundfile as sf
import torch

proto = sys.stdout
sys.stdout = sys.stderr  # only our JSON goes to the real stdout
from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor  # noqa: E402

dev = "cuda:0" if torch.cuda.is_available() else "cpu"
NAME = "facebook/wav2vec2-base-960h"
proc = Wav2Vec2Processor.from_pretrained(NAME)
model = Wav2Vec2ForCTC.from_pretrained(NAME).to(dev).eval()
vocab = proc.tokenizer.get_vocab()
BLANK = vocab.get("<pad>", 0)
SEP = vocab["|"]
_whisper = None
print(json.dumps({"ready": True, "device": dev}), file=proto, flush=True)


def load16k(path):
    y, sr = sf.read(path, dtype="float32", always_2d=True)
    y = y.mean(axis=1)
    if sr != 16000:
        import librosa
        y = librosa.resample(y, orig_sr=sr, target_sr=16000)
    return y.astype("float32")


def transcribe(y):
    global _whisper
    if _whisper is None:
        from transformers import pipeline
        _whisper = pipeline("automatic-speech-recognition", model="openai/whisper-small.en", device=dev)
    return _whisper({"raw": y, "sampling_rate": 16000})["text"].strip()


def trellis_path(em, tokens):
    """CTC forced alignment (the trellis method from the torchaudio tutorial WhisperX uses).
    em: log-probs T x C; tokens: letter ids. Returns [(token_index, frame)] along the best path."""
    T, N = em.shape[0], len(tokens)
    tok = np.array(tokens)
    tr = np.zeros((T, N), dtype=np.float64)
    tr[1:, 0] = np.cumsum(em[1:, BLANK])
    tr[0, 1:] = -np.inf
    tr[-N + 1:, 0] = np.inf
    for t in range(T - 1):
        tr[t + 1, 1:] = np.maximum(tr[t, 1:] + em[t, BLANK], tr[t, :-1] + em[t, tok[1:]])
    t, j = T - 1, N - 1
    path = [(j, t)]
    while j > 0 and t > 0:
        stayed = tr[t - 1, j] + em[t - 1, BLANK]
        changed = tr[t - 1, j - 1] + em[t - 1, tok[j]]
        t -= 1
        if changed > stayed:
            j -= 1
        path.append((j, t))
    while t > 0:
        t -= 1
        path.append((j, t))
    return path[::-1]


def align(wav, text):
    y = load16k(wav)
    dur = len(y) / 16000.0
    if not text.strip():
        return {"words": [], "start": [], "end": [], "dur": round(dur, 3), "heard": transcribe(y)}
    want = [w for w in re.split(r"\s+", text.strip()) if re.search(r"[A-Za-z0-9]", w)]
    with torch.inference_mode():
        x = proc(y, sampling_rate=16000, return_tensors="pt").input_values.to(dev)
        em = torch.log_softmax(model(x).logits[0].float(), dim=-1).cpu().numpy()
    T = em.shape[0]
    fs = dur / T  # seconds per frame (~0.02)
    # Letters of each word the model knows (A-Z and '); words with none (numbers, "$50") are filled in after.
    letters = [[vocab[c] for c in re.sub(r"[^A-Z']", "", w.upper()) if c in vocab] for w in want]
    tokens, owner = [], []
    for i, L in enumerate(letters):
        if not L:
            continue
        if tokens:
            tokens.append(SEP); owner.append(-1)
        for c in L:
            tokens.append(c); owner.append(i)
    start = [None] * len(want)
    end = [None] * len(want)
    score = 0.0
    if tokens and T > len(tokens):
        path = trellis_path(em, tokens)
        span = {}  # per letter: the frames the path spends on it
        for j, t in path:
            span.setdefault(j, []).append(t)
        for j, ts in span.items():
            i = owner[j]
            if i < 0:
                continue
            # Where the letter is actually heard: its frames that beat blank, else its single most likely frame.
            hit = [t for t in ts if em[t, tokens[j]] >= em[t, BLANK]] or [max(ts, key=lambda t: em[t, tokens[j]])]
            a, b = hit[0] * fs, (hit[-1] + 1) * fs
            start[i] = a if start[i] is None else min(start[i], a)
            end[i] = b if end[i] is None else max(end[i], b)
        # CTC marks letters with short spikes, so a word's sound runs a little past its last spike: let it ring
        # on up to 120 ms, never into the next word, and never shorter than 60 ms.
        nxt = None
        for i in range(len(want) - 1, -1, -1):
            if start[i] is None:
                continue
            cap = nxt if nxt is not None else dur
            end[i] = max(start[i] + 0.06, min(cap, end[i] + 0.12))
            nxt = start[i]
        score = float(np.mean([max(em[t, tokens[j]], em[t, BLANK]) for j, t in path]))
    # Fill words we couldn't align between their neighbours.
    for i in range(len(want)):
        if start[i] is None:
            lo = end[i - 1] if i > 0 and end[i - 1] is not None else 0.0
            k = i + 1
            while k < len(want) and start[k] is None:
                k += 1
            hi = start[k] if k < len(want) else dur
            n = k - i
            step = max(0.08, (hi - lo) / max(1, n))
            for m in range(n):
                start[i + m] = lo + m * step
                end[i + m] = min(dur, lo + (m + 1) * step)
    return {"words": want, "start": [round(s, 3) for s in start], "end": [round(e, 3) for e in end],
            "dur": round(dur, 3), "score": round(score, 3)}


for line in sys.stdin:
    try:
        req = json.loads(line)
        t0 = time.time()
        r = align(req["wav"], req.get("text", ""))
        r.update(ok=True, ms=round((time.time() - t0) * 1000), matched=sum(1 for s in r.get("start", []) if s is not None))
        print(json.dumps(r), file=proto, flush=True)
    except Exception as e:  # one bad line never stops the aligner
        print(json.dumps({"ok": False, "error": str(e)[:300]}), file=proto, flush=True)
