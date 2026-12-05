# A skit still with the family's own faces (Horace 12/5, "Renderer"): the faces from the 12/5 fixes, used for real.
# Finds who is named in the scene's words, gives Z-Image each one's face model (trigger + the v2 description),
# then redraws each person's face with only their own model (small faces in wide shots come out mushy, and two
# models stacked blend into one face). Pets get their model but no redraw.
#   ~/facevenv/bin/python castshot.py --out NAME --prompt "..." [--seed N] [--w 1344 --h 768] [--cast jake,taylor]
# Needs ComfyUI up (127.0.0.1:8188) and a Tank turn. Stills land in data/commercials/slides/NAME.png (git-ignored).
import argparse, glob, json, os, re, sys, time
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import zimg
import facesheet as fsh

# Names a scene may use for each face model.
ALIASES = {
    'horace': ['horace'], 'taylor': ['taylor'], 'tati': ['tatiyana', 'tati'], 'katana': ['katana'],
    'jake': ['jake'], 'kai': ['kai'], 'leia': ['leia'], 'luke': ['luke'], 'snowball': ['snowball'],
}


def lora_file(n):
    return f'family/{n}-zimage.safetensors'


def has_model(n):
    return os.path.exists(os.path.expanduser(f'~/comfy/models/loras/{lora_file(n)}'))


def cast_in(text):
    """Face models named in the words, in the order they first appear."""
    found = []
    for n, names in ALIASES.items():
        hits = [m.start() for a in names for m in re.finditer(rf'\b{a}\b', text, re.I)]
        if hits and has_model(n):
            found.append((min(hits), n))
    return [n for _, n in sorted(found)]


def describe(n):
    trig, cls, _ = fsh.WHO[n]
    return trig, fsh.WHO_V2.get(n, cls)


def dress(text, cast):
    """Each person's first mention gets their trigger and description: 'Jake (ohwjake, a young man ...)'."""
    for n in cast:
        trig, desc = describe(n)
        pat = re.compile(r'\b(' + '|'.join(ALIASES[n]) + r')\b', re.I)
        text, k = pat.subn(lambda m: f'{m.group(1)} ({trig}, {desc})', text, count=1)
        if not k:
            text = f'{trig}, {desc}. ' + text
    return text


def ref_embedding(n):
    td = fsh.train_dir(n)
    embs = [e for e in (fsh.embed(p) for p in sorted(glob.glob(td + '/*.jpg')) if 'contact' not in p) if e is not None] if td else []
    if not embs:
        return None
    r = np.mean(embs, 0); return r / np.linalg.norm(r)


def assign(path, people):
    """Which detected face is whose: one person, the largest face; more, best likeness first, one face each."""
    import cv2
    faces = fsh.face_app().get(cv2.imread(path))
    if not faces or not people:
        return {}
    if len(people) == 1:
        return {people[0]: max(faces, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1])).bbox}
    refs = {n: ref_embedding(n) for n in people}
    pairs = sorted(((float(np.dot(f.normed_embedding, r)), i, n) for i, f in enumerate(faces) for n, r in refs.items() if r is not None), reverse=True)
    out, used = {}, set()
    for sim, i, n in pairs:
        if n not in out and i not in used and sim > 0.1:
            out[n] = faces[i].bbox; used.add(i)
    return out


def shoot(out, prompt, seed, w, h, cast):
    people = [n for n in cast if fsh.WHO[n][2]]
    strength = 1.0 if len(cast) == 1 else 0.75
    t = time.time()
    p = zimg.run(dress(prompt, cast), [(lora_file(n), strength) for n in cast], w, h, 8, seed, out)
    redrawn = []
    for k, (n, bbox) in enumerate(assign(p, people).items()):
        trig, desc = describe(n)
        if fsh.detail(p, f'close-up photo of the face of {trig}, {desc}', lora_file(n), 1.0, seed + 100 + k, bbox=bbox):
            redrawn.append(n)
    return {'ok': True, 'out': p, 'seed': seed, 'cast': cast, 'redrawn': redrawn, 'seconds': round(time.time() - t)}


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True); ap.add_argument('--prompt', required=True)
    ap.add_argument('--seed', type=int, default=1000); ap.add_argument('--w', type=int, default=1344); ap.add_argument('--h', type=int, default=768)
    ap.add_argument('--cast', default=None, help='comma list; default: whoever the words name')
    a = ap.parse_args()
    cast = [n for n in a.cast.split(',') if n in fsh.WHO and has_model(n)] if a.cast else cast_in(a.prompt)
    print(json.dumps(shoot(a.out, a.prompt, a.seed, a.w, a.h, cast)), flush=True)
