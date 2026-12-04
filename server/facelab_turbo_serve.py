# Face lab (Oracle front door, step 1): Chatterbox Turbo (Resemble AI, MIT), the faster Chatterbox with
# [laugh] [sigh] [chuckle] tags, for Horace's ear test against today's Chatterbox and the Qwen3 clone.
# Same line protocol and same sample cleaning as cookvoice_serve.py. Runs with ~/tts/.venv/bin/python.
import json
import os
import sys

import numpy as np
import soundfile as sf
import torch

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cookvoice_serve import clean_sample  # noqa: E402
from chatterbox.tts_turbo import ChatterboxTurboTTS  # noqa: E402


def main():
    proto = sys.stdout
    sys.stdout = sys.stderr
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model = ChatterboxTurboTTS.from_pretrained(device=device)
    primed = None
    print(json.dumps({'ready': True, 'device': device}), file=proto, flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            voice = clean_sample(req['voice'])
            if primed != voice:  # the voice's conditioning is made once and reused
                model.prepare_conditionals(voice)
                primed = voice
            wav = model.generate(str(req['text'])[:1000], temperature=float(req.get('temperature', 0.8)))
            audio = wav.squeeze(0).cpu().numpy().astype('float32')
            audio = audio / (np.max(np.abs(audio)) + 1e-6) * 0.89
            sf.write(req['out'], audio, model.sr, subtype='PCM_16')
            print(json.dumps({'ok': True, 'out': req['out']}), file=proto, flush=True)
        except Exception as e:
            print(json.dumps({'ok': False, 'error': str(e)[:300]}), file=proto, flush=True)


if __name__ == '__main__':
    main()
