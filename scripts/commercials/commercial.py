# One family commercial (Horace 11/24): wide text-free scene stills from the person's own photos (Qwen-Image-Edit),
# each animated into a 5-second clip (Wan 2.2), a voice-over in a designed voice, optional music (ACE-Step 1.5),
# and clean title / punchline text drawn on afterward so words never garble. Free, local, private.
#   python3 commercial.py spec.json      (run with ~/comfy/.venv/bin/python; ComfyUI must be up for the picture steps)
# spec: {name, voice, photos:[...], keep, scenes:[{prompt, motion}], lines:[{at, text}], title, punch, music?:{tags, lyrics}}
# Studio specs (12/4, the Control Room's Studio; scenes carry "seconds"): each scene lasts its own seconds; only scenes
# with "video": true are animated by Wan, the rest are sharp stills with their "camera" move; a scene's "photo" (a TV
# photo) is its source picture, else Z-Image paints it from the words; each line is read in its own "voice" with its
# "style", "speed" and "stress" through the Studio's reader (the take he heard in the rough cut, from its cache).
import json, os, subprocess, sys, glob, random, time
import numpy as np
from PIL import Image, ImageOps, ImageFilter, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import castshot  # who a scene names (12/5)

ROOT = '/mnt/c/Users/Owner/Documents/watson'
OUT = os.path.join(ROOT, 'data/commercials')
PY = sys.executable
FACEPY = os.path.expanduser('~/facevenv/bin/python')  # insightface lives here (castshot.py)
W, H, FPS, FRAMES = 832, 480, 24, 121  # 16:9-ish for the TV, ~5 s per clip
SR = 44100

def run(*cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode: raise SystemExit(f'{cmd[1] if len(cmd) > 1 else cmd[0]} failed: {(r.stderr or r.stdout)[-600:]}')
    return r.stdout

def upright(photo, dst):
    """The photo the right way up, as it is. 11/24: padding it to 16:9 with a blurred copy of itself put the person
    in the scene twice; now slide.py paints a fresh 16:9 canvas (--size) from the photo instead."""
    im = ImageOps.exif_transpose(Image.open(photo)).convert('RGB')
    im.thumbnail((1600, 1600)); im.save(dst, quality=92)

def font(size):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return ImageFont.load_default(size=size)

def caption(im, text, where, size):
    d = ImageDraw.Draw(im); f = font(size)
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=f) > im.width * 0.9 and cur: lines.append(cur); cur = w
        else: cur = t
    lines.append(cur)
    lh = size + 8; y = int(im.height * 0.06) if where == 'top' else im.height - lh * len(lines) - int(im.height * 0.07)
    for ln in lines:
        x = (im.width - d.textlength(ln, font=f)) / 2
        d.text((x, y), ln, font=f, fill=(255, 230, 90), stroke_width=max(3, size // 12), stroke_fill=(20, 10, 40))
        y += lh
    return im

STUDIO_W, STUDIO_H = 1280, 720
# The Studio's camera moves (public/tvroom.js MOVES): (scale, x shift as a share of the width) at the start and end.
MOVES = {'in': ((1, 0), (1.14, 0)), 'out': ((1.14, 0), (1, 0)), 'left': ((1.12, 0.04), (1.12, -0.04)),
         'right': ((1.12, -0.04), (1.12, 0.04)), 'still': ((1, 0), (1, 0))}

def cover(im, w, h):
    """The picture cropped to the w:h shape (centred), at least w x h."""
    r = max(w / im.width, h / im.height)
    im = im.resize((max(w, round(im.width * r)), max(h, round(im.height * r))), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))

def camera_frames(im, move, n, w, h):
    """n frames of a gentle zoom or pan across a still, eased in and out, like the Studio's rough cut."""
    base = cover(im.convert('RGB'), w * 2, h * 2)  # twice the size, so a 1.14x zoom stays sharp
    (s0, x0), (s1, x1) = MOVES.get(move, MOVES['in'])
    for k in range(n):
        t = k / max(1, n - 1); t = t * t * (3 - 2 * t)
        sc, tx = s0 + (s1 - s0) * t, x0 + (x1 - x0) * t
        bw, bh = base.width / sc, base.height / sc
        cx = min(max(base.width / 2 - tx * base.width, bw / 2), base.width - bw / 2)
        cy = base.height / 2
        yield base.resize((w, h), Image.BICUBIC, box=(cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2))

def say(spec, ln, wav):
    """One voice-over line: the Studio's reader with his direction, or the spec's one voice for older specs."""
    if 'style' in ln or 'voice' in ln:
        run('node', os.path.join(ROOT, 'scripts/commercials/say.mjs'), '--line', wav, json.dumps({
            'voice': ln.get('voice') or spec['voice'], 'text': ln['text'], 'style': ln.get('style'), 'speed': ln.get('speed'), 'stress': ln.get('stress')}), cwd=ROOT)
    else: run('node', os.path.join(ROOT, 'scripts/commercials/say.mjs'), spec['voice'], wav, ln['text'], cwd=ROOT)

def load_audio(path):
    import av
    c = av.open(path); rs = av.AudioResampler(format='fltp', layout='stereo', rate=SR); chunks = []
    for fr in c.decode(audio=0):
        for o in rs.resample(fr): chunks.append(o.to_ndarray())
    for o in rs.resample(None): chunks.append(o.to_ndarray())
    return np.concatenate(chunks, axis=1) if chunks else np.zeros((2, 0), np.float32)

class Progress:
    """Sati's queue (12/5): the Control Room's progress bar reads work/<name>/progress.json. Weights are rough
    minutes on the 5070: a voice line 1, a still 3, a key-shot video 10, music 2, the final encode 3."""
    def __init__(self, spec, work):
        sc = spec['scenes']; studio = any('seconds' in x for x in sc)
        self.total = len(spec['lines']) + 3 * len(sc) + 10 * sum(1 for x in sc if x.get('video') or not studio) + (2 if spec.get('music') else 0) + 3
        self.done, self.file = 0, os.path.join(work, 'progress.json')
        self.info = {'name': spec['name'], 'title': spec.get('title', ''), 'draft': spec.get('draft'), 'card': spec.get('card'),
                     'started': time.strftime('%Y-%m-%dT%H:%M:%S%z')}
    def step(self, label, units=0, **extra):
        self.done = min(self.total, self.done + units)
        d = {**self.info, 'label': label, 'done': self.done, 'total': self.total, 'pct': round(100 * self.done / self.total),
             'at': time.strftime('%Y-%m-%dT%H:%M:%S%z'), **extra}
        tmp = self.file + '.tmp'
        with open(tmp, 'w') as f: json.dump(d, f)
        os.replace(tmp, self.file)

PROG = None

def main():
    global PROG
    spec = json.load(open(sys.argv[1])); name = spec['name']
    work = os.path.join(OUT, 'work', name); os.makedirs(work, exist_ok=True)
    prog = PROG = Progress(spec, work); prog.step('Starting', len(spec['lines']) - sum(1 for j, _ in enumerate(spec['lines']) if not os.path.exists(os.path.join(work, f'line{j}.wav'))))
    # 0. Voice-over first, with ComfyUI's models out of the graphics card; the voice readers are closed after.
    todo = [(j, ln) for j, ln in enumerate(spec['lines']) if not os.path.exists(os.path.join(work, f'line{j}.wav'))]
    if todo:
        try:
            import urllib.request
            urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8188/free', data=b'{"unload_models": true, "free_memory": true}', headers={'Content-Type': 'application/json'}), timeout=30)
        except Exception: pass
        for j, ln in todo: prog.step(f'Reading line {j + 1} of {len(spec["lines"])}'); say(spec, ln, os.path.join(work, f'line{j}.wav')); prog.step(f'Read line {j + 1}', 1)
        subprocess.run(['pkill', '-f', 'cookvoice_serve.py|qwenclone_serve.py'])
    # 1. Wide, text-free scene stills from the person's own photos.
    # 11/30 "group": up to 3 photos, one per person (Qwen-Image-Edit takes up to 3), full-quality stills and 720p clips.
    group = bool(spec.get('group'))
    studio = any('seconds' in sc for sc in spec['scenes'])
    vw, vh = (STUDIO_W, STUDIO_H) if studio else (1280, 704) if group else (W, H)
    srcs = []
    for i, p in enumerate(spec['photos'][:3 if group else 1]):  # 11/24 tests: a second photo of the SAME person adds a second person
        d = os.path.join(work, f'src{i}.jpg'); upright(p if os.path.isabs(p) else os.path.join(ROOT, p), d); srcs.append(d)
    clips = []
    for i, sc in enumerate(spec['scenes']):  # 12/5: a scene may carry its own file key (LIBERTY HELL cuts)
        still = os.path.join(OUT, 'slides', f'{name}-{sc.get("key", f"scene{i + 1}")}.png')
        prog.step(f"Painting shot {i + 1} of {len(spec['scenes'])}")
        src = [os.path.join(ROOT, 'data/commercials/tv-photos', sc['photo'] + '.jpg')] if studio and sc.get('photo') else srcs
        if studio and src is not srcs and not os.path.exists(src[0]): raise SystemExit(f"scene {i + 1}: the photo {sc['photo']} is gone")
        if studio and src is not srcs:
            d = os.path.join(work, f'scene{i + 1}-src.jpg'); upright(src[0], d); src = [d]
        if not os.path.exists(still) and studio and not src:
            # No photo to start from: Z-Image paints the scene from his words. 12/5: when the words name family,
            # castshot.py adds their face models and redraws each face with its own model (needs insightface).
            words = f"{sc['prompt']} {spec.get('keep', '')} Wide 16:9 TV commercial shot, warm, bright, family friendly. Absolutely no text, no letters, no words, no signs anywhere in the image."
            cast = sc.get('cast') or castshot.cast_in(sc['prompt'])
            if cast and os.path.exists(FACEPY):
                run(FACEPY, os.path.join(ROOT, 'scripts/commercials/castshot.py'), '--out', f'{name}-{sc.get("key", f"scene{i + 1}")}', '--seed', str(spec.get('seed', 1000) + i),
                    '--cast', ','.join(cast), '--prompt', words)
            else:
                run(PY, os.path.join(ROOT, 'scripts/commercials/zimg.py'), '--out', f'{name}-{sc.get("key", f"scene{i + 1}")}', '--seed', str(spec.get('seed', 1000) + i),
                    '--prompt', words)
        if not os.path.exists(still):
            who = (f'Exactly {len(srcs)} people in the picture, one from each photo, all large and clearly visible, every face showing with nothing in front of it. '
                   if group else f"Exactly ONE {spec.get('kind', 'person')} in the picture, large and clearly visible, the whole face showing with nothing in front of it. ")
            prompt = (f"{sc['prompt']} {spec.get('keep', '')} Wide 16:9 TV commercial shot. " + who +
                      'Absolutely no text, no letters, no words, no signs anywhere in the image.')
            run(PY, os.path.join(ROOT, 'scripts/commercials/slide.py'), '--out', f'{name}-{sc.get("key", f"scene{i + 1}")}', '--prompt', prompt,
                *([] if group else ['--fast']), '--size', '1344x768', '--seed', str(spec.get('seed', 1000) + i), *src)
        prog.step(f'Painted shot {i + 1}', 3)
        clip = os.path.join(OUT, 'clips', f'{name}-{sc.get("key", f"scene{i + 1}")}.mp4')
        if studio and not sc.get('video'): clips.append(still); continue  # a still with its camera move, drawn in step 2
        prog.step(f'Animating key shot {i + 1} (the slow part)')
        if not os.path.exists(clip):
            run(PY, os.path.join(ROOT, 'scripts/commercials/video.py'), '--out', f'{name}-{sc.get("key", f"scene{i + 1}")}', '--w', str(vw), '--h', str(vh), '--frames', str(FRAMES),
                '--prompt', (sc.get('motion') or 'gentle natural movement') + ', the face stays exactly the same, smooth natural motion, steady camera', still)
        prog.step(f'Animated shot {i + 1}', 10)
        clips.append(clip)
    # 2. Frames, with the title on the first clip and the punchline on the last.
    import av
    frames, last_clean = [], None
    if studio:
        # Each scene lasts exactly its seconds; streamed, so a minute at 720p never sits in memory at once.
        counts = [max(1, round(float(sc['seconds']) * FPS)) for sc in spec['scenes']]
        end_frame = {}
        def studio_frames():
            for ci, (c, sc, n) in enumerate(zip(clips, spec['scenes'], counts)):
                if c.endswith('.mp4'):  # a key shot: Wan's clip, holding its last frame if the scene runs longer
                    got = [fr.to_image().convert('RGB') for fr in av.open(c).decode(video=0)][:n]
                    if spec.get('episode') and len(got) < n:  # 12/5 LIBERTY HELL: a show never freezes; play on, then back, then on
                        loop = got + got[-2:0:-1]; got = [loop[k % len(loop)] for k in range(n)]
                    seq = (cover(im, vw, vh) for im in got + [got[-1]] * (n - len(got)))
                else: seq = camera_frames(Image.open(c), sc.get('camera', 'in'), n, vw, vh)
                for k, im in enumerate(seq):
                    end_frame['im'] = im
                    if ci == 0 and k >= 6 and spec.get('title') and not spec.get('episode'): im = caption(im.copy(), spec['title'], 'bottom', 72)
                    if ci == len(clips) - 1 and k >= n // 3 and spec.get('punch'): im = caption(im.copy(), spec['punch'], 'bottom', 56)
                    yield im
            if spec.get('episode'): return  # 12/5 LIBERTY HELL: an episode segment has no title or end card; the episode joins them
            end = end_frame['im'].filter(ImageFilter.GaussianBlur(8))
            caption(end, spec['title'], 'top', 72); caption(end, 'A WOLF HALL PRODUCTION', 'bottom', 42)
            for _ in range(FPS * 2): yield end
        frames = studio_frames()
        secs = (sum(counts) + (0 if spec.get('episode') else FPS * 2)) / FPS
    for ci, c in enumerate([] if studio else clips):
        for k, fr in enumerate(av.open(c).decode(video=0)):
            im = fr.to_image().convert('RGB'); last_clean = im.copy()
            if ci == 0 and k >= 6: caption(im, spec['title'], 'bottom', 52)  # 11/24: at the top it sat on the face
            if ci == len(clips) - 1 and k >= FRAMES // 3: caption(im, spec['punch'], 'bottom', 40)
            frames.append(im)
    if not studio:
        end = last_clean.filter(ImageFilter.GaussianBlur(6))  # the end card starts from a frame with no words on it
        caption(end, spec['title'], 'top', 52); caption(end, 'A WOLF HALL PRODUCTION', 'bottom', 30)
        frames += [end] * (FPS * 2)
        secs = len(frames) / FPS
    # 3. Voice-over lines (generated before the picture steps by the caller, or here if missing) and music.
    mix = np.zeros((2, int(secs * SR)), np.float32); talk = np.zeros(mix.shape[1], np.float32)
    for j, ln in enumerate(spec['lines']):
        wav = os.path.join(work, f'line{j}.wav')
        if not os.path.exists(wav): say(spec, ln, wav)
        a = load_audio(wav); s = int(ln['at'] * SR); e = min(mix.shape[1], s + a.shape[1])
        mix[:, s:e] += a[:, :e - s]; talk[s:e] = 1
    music = os.path.join(work, 'music.flac')
    if spec.get('music'): prog.step('Making the music')
    if spec.get('music') and not os.path.exists(music) and os.path.exists(os.path.expanduser('~/comfy/models/checkpoints/ace_step_1.5_turbo_aio.safetensors')):
        mu = spec['music']
        run(PY, os.path.join(ROOT, 'scripts/commercials/music.py'), '--out', music, '--tags', mu['tags'], '--lyrics', mu.get('lyrics', '[instrumental]'),
            '--seconds', str(round(secs + 1)), '--bpm', str(mu.get('bpm', 120)), '--key', mu.get('key', 'C major'))
    if os.path.exists(music):
        m = load_audio(music)
        if m.shape[1] < mix.shape[1]: m = np.tile(m, (1, mix.shape[1] // max(1, m.shape[1]) + 1))
        m = m[:, :mix.shape[1]]
        duck = np.convolve(talk, np.ones(SR // 4) / (SR // 4), mode='same')  # soften the dip in and out
        gain = 0.32 - 0.2 * np.clip(duck, 0, 1)
        fade = np.minimum(1, np.minimum(np.arange(m.shape[1]) / (SR * 0.5), (m.shape[1] - np.arange(m.shape[1])) / (SR * 1.5)))
        mix += m * gain * fade
    if spec.get('music'): prog.step('Music done', 2)
    prog.step('Putting the final cut together')
    peak = np.abs(mix).max() or 1; mix = (mix / max(1, peak / 0.95)).astype(np.float32)
    # 4. One MP4 with picture and sound.
    dst = os.path.join(OUT, name, name + '.mp4'); os.makedirs(os.path.dirname(dst), exist_ok=True)
    with av.open(dst, 'w') as o:
        vs = o.add_stream('libx264', rate=FPS); vs.width, vs.height, vs.pix_fmt = vw, vh, 'yuv420p'; vs.options = {'crf': '18'}
        as_ = o.add_stream('aac', rate=SR); as_.layout = 'stereo'
        for im in frames:
            for p in vs.encode(av.VideoFrame.from_image(im.resize((vw, vh)))): o.mux(p)
        for p in vs.encode(): o.mux(p)
        step = 1024
        for s in range(0, mix.shape[1], step):
            fr = av.AudioFrame.from_ndarray(np.ascontiguousarray(mix[:, s:s + step]), format='fltp', layout='stereo'); fr.sample_rate = SR; fr.pts = s
            for p in as_.encode(fr): o.mux(p)
        for p in as_.encode(): o.mux(p)
    prog.step('Ready for your OK', prog.total, finished=True, out=dst)
    print(json.dumps({'ok': True, 'out': dst, 'seconds': round(secs, 1), 'music': os.path.exists(music)}))

if __name__ == '__main__':
    try:
        main()
    except BaseException as e:  # the queue shows a stopped render instead of a bar that never moves
        if PROG and not (isinstance(e, SystemExit) and e.code in (0, None)):
            PROG.step('Stopped', 0, error=(str(e) or type(e).__name__)[:300])
        raise
