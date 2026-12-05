# Face test sheets (Horace 12/4, pick 4C): one sheet per family face model, so he can see which faces are off.
# Top row: real training photos. Below: six test shots with FIXED seeds (so a fixed model can be compared
# shot for shot later). People get a likeness score per shot (insightface, cosine vs. the real photos; ~0.5+
# reads as "that's him/her", under ~0.35 is a stranger). Pets get no score.
#   ~/facevenv/bin/python facesheet.py [--who horace,taylor] [--tag base] [--strength 1.0]
# Needs ComfyUI up (127.0.0.1:8188) and a Tank turn. Private: sheets land in data/tv-sandbox/faces/ (git-ignored).
import argparse, glob, json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

sys.path.insert(0, os.path.dirname(__file__))
import zimg

LIKE = os.path.expanduser('~/.oracle-private/likeness')
OUT = '/mnt/c/Users/Owner/Documents/watson/data/tv-sandbox/faces'

# name: (trigger, class words, person?)
WHO = {
    'horace': ('ohwhorace', 'a bearded man', True),
    'taylor': ('ohwtaylor', 'a bearded man with short dark hair', True),
    'tati': ('ohwtati', 'a teenage girl with long dark hair', True),
    'katana': ('ohwkatana', 'a young girl about twelve years old', True),
    'jake': ('ohwjake', 'a young man in his late teens with dark hair and a thin mustache', True),
    'kai': ('ohwkai', 'a five year old boy', True),
    'leia': ('ohwleia', 'a young black and tan german shepherd mix dog with big ears', False),
    'luke': ('ohwluke', 'a fluffy gray and white tabby cat', False),
    'snowball': ('ohwsnowball', 'a small white fluffy curly-haired dog', False),
}
PEOPLE_SHOTS = [
    ('front close-up', 'photo of {t}, {c}, close-up portrait looking at the camera, soft window light, neutral expression'),
    ('three-quarter, smiling', 'photo of {t}, {c}, three-quarter view, smiling, sitting on a couch in a cozy living room'),
    ('side profile', 'photo of {t}, {c}, side profile, standing outdoors on a Texas country road, late afternoon sun'),
    ('laughing', 'candid photo of {t}, {c}, laughing hard, in a small kitchen, warm light'),
    ('full body', 'full body photo of {t}, {c}, standing in a grassy yard, casual clothes, whole figure visible'),
    ('sitcom surprise', 'photo of {t}, {c}, wide-eyed surprised expression, mouth open, bright sitcom lighting, medium shot'),
]
PET_SHOTS = [
    ('face close-up', 'photo of {t}, {c}, close-up of the face, looking at the camera'),
    ('on the couch', 'photo of {t}, {c}, sitting on a couch in a cozy living room'),
    ('running', 'photo of {t}, {c}, running across a grassy yard, action shot'),
    ('lying down', 'photo of {t}, {c}, lying down on a rug, relaxed'),
    ('side view', 'photo of {t}, {c}, full body side view, standing outdoors'),
    ('funny', 'photo of {t}, {c}, head tilted, funny curious expression, bright sitcom lighting'),
]
SEEDS = [1101, 2202, 3303, 4404, 5505, 6606]
TILE = 320


def train_dir(n):
    for d in ('train2', 'train'):
        p = os.path.join(LIKE, n, d)
        if glob.glob(p + '/*.jpg'):
            return p
    return None


_app = None
def face_app():
    global _app
    if _app is None:
        from insightface.app import FaceAnalysis
        _app = FaceAnalysis(name='buffalo_l', providers=['CPUExecutionProvider'])
        _app.prepare(ctx_id=-1, det_size=(640, 640))
    return _app


def embed(path):
    import cv2
    im = cv2.imread(path)
    if im is None:
        return None
    fs = face_app().get(im)
    if not fs:
        return None
    f = max(fs, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]))
    return f.normed_embedding


def tile(path, label, score=None):
    im = ImageOps.fit(Image.open(path).convert('RGB'), (TILE, TILE))
    d = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 17)
    except OSError:
        font = ImageFont.load_default()
    text = label + ('' if score is None else f'  {score:.2f}')
    d.rectangle((0, TILE - 26, TILE, TILE), fill=(0, 0, 0))
    color = (255, 255, 255) if score is None else ((140, 255, 170) if score >= 0.5 else (255, 220, 120) if score >= 0.35 else (255, 120, 120))
    d.text((6, TILE - 23), text, fill=color, font=font)
    return im


def sheet(n, tag, strength):
    trig, cls, person = WHO[n]
    lora = f'family/{n}-zimage.safetensors'
    if not os.path.exists(os.path.expanduser(f'~/comfy/models/loras/{lora}')):
        print(json.dumps({'who': n, 'skipped': 'no face model yet'}), flush=True); return None
    td = train_dir(n)
    reals = sorted(p for p in glob.glob(td + '/*.jpg') if 'contact' not in p)
    ref = None
    if person:
        embs = [e for e in (embed(p) for p in reals) if e is not None]
        if embs:
            ref = np.mean(embs, 0); ref /= np.linalg.norm(ref)
    shots = PEOPLE_SHOTS if person else PET_SHOTS
    os.makedirs(os.path.join(OUT, tag, 'shots'), exist_ok=True)
    gen = []
    for (label, tmpl), seed in zip(shots, SEEDS):
        out = f'face-{tag}-{n}-{seed}'
        p = zimg.run(tmpl.format(t=trig, c=cls), [(lora, strength)], 1024, 1024, 8, seed, out)
        dst = os.path.join(OUT, tag, 'shots', os.path.basename(p)); os.replace(p, dst)
        score = None
        if ref is not None:
            e = embed(dst)
            score = float(np.dot(e, ref)) if e is not None else 0.0
        gen.append((dst, label, score))
        print(json.dumps({'who': n, 'shot': label, 'score': score}), flush=True)
    picks = [reals[int(i)] for i in np.linspace(0, len(reals) - 1, 3)] if reals else []
    W = TILE * 3
    canvas = Image.new('RGB', (W, 40 + TILE * 3 + 50), (10, 10, 10))
    d = ImageDraw.Draw(canvas)
    try:
        big = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 24)
    except OSError:
        big = ImageFont.load_default()
    scores = [s for _, _, s in gen if s is not None]
    avg = f'   likeness avg {np.mean(scores):.2f}' if scores else ''
    d.text((10, 8), f'{n.upper()}  ({tag}, strength {strength}){avg}', fill=(140, 255, 170), font=big)
    for i, p in enumerate(picks):
        canvas.paste(tile(p, 'REAL'), (i * TILE, 40))
    for i, (p, label, s) in enumerate(gen):
        canvas.paste(tile(p, label, s), ((i % 3) * TILE, 40 + TILE * (1 + i // 3)))
    d.text((10, 40 + TILE * 3 + 12), 'green 0.50+ = looks like them   yellow 0.35-0.50 = so-so   red = stranger', fill=(200, 200, 200), font=big)
    path = os.path.join(OUT, tag, f'{n}.jpg'); canvas.save(path, quality=90)
    return {'who': n, 'sheet': path, 'avg': float(np.mean(scores)) if scores else None, 'scores': scores, 'real_photos': len(reals)}


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--who', default=','.join(WHO)); ap.add_argument('--tag', default='base')
    ap.add_argument('--strength', type=float, default=1.0)
    a = ap.parse_args()
    results = [r for r in (sheet(n.strip(), a.tag, a.strength) for n in a.who.split(',')) if r]
    os.makedirs(os.path.join(OUT, a.tag), exist_ok=True)
    with open(os.path.join(OUT, a.tag, 'summary.json'), 'w') as f:
        json.dump(results, f, indent=1)
    print(json.dumps({'done': True, 'sheets': len(results)}), flush=True)
