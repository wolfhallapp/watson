# Makes a still with Z-Image Turbo (Apache-2.0) plus a family face model (LoRA) through the local ComfyUI
# (http://127.0.0.1:8188). Free, local, private: nothing leaves this PC.
#   python3 zimg.py --out NAME --prompt "photo of ohwhorace, a bearded man, ..." [--lora family/horace-zimage.safetensors]
#                   [--strength 1.0] [--w 1344 --h 768] [--steps 8] [--seed N] [--n 1]
# Face models live in ~/comfy/models/loras/family/ (trained by ~/.oracle-private/likeness/train-face.sh).
# Stills land in watson data/commercials/slides/NAME[-k].png (git-ignored, never posted).
import argparse, json, os, random, shutil, time, urllib.request

COMFY = 'http://127.0.0.1:8188'
OUTPUT = os.path.expanduser('~/comfy/output')
SLIDES = '/mnt/c/Users/Owner/Documents/watson/data/commercials/slides'


def workflow(prompt, loras, w, h, steps, seed, prefix):
    g = {
        'unet': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'z_image_turbo_bf16.safetensors', 'weight_dtype': 'default'}},
        'clip': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'qwen_3_4b.safetensors', 'type': 'lumina2', 'device': 'default'}},
        'vae': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ae.safetensors'}},
    }
    model = ['unet', 0]
    for k, (name, strength) in enumerate(loras):
        g[f'lora{k}'] = {'class_type': 'LoraLoaderModelOnly', 'inputs': {'model': model, 'lora_name': name, 'strength_model': strength}}
        model = [f'lora{k}', 0]
    g.update({
        'shift': {'class_type': 'ModelSamplingAuraFlow', 'inputs': {'model': model, 'shift': 3.0}},
        'pos': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['clip', 0], 'text': prompt}},
        'neg': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['pos', 0]}},
        'latent': {'class_type': 'EmptySD3LatentImage', 'inputs': {'width': w, 'height': h, 'batch_size': 1}},
        'ks': {'class_type': 'KSampler', 'inputs': {'model': ['shift', 0], 'positive': ['pos', 0], 'negative': ['neg', 0], 'latent_image': ['latent', 0],
                                                    'seed': seed, 'steps': steps, 'cfg': 1.0, 'sampler_name': 'res_multistep', 'scheduler': 'simple', 'denoise': 1.0}},
        'dec': {'class_type': 'VAEDecode', 'inputs': {'samples': ['ks', 0], 'vae': ['vae', 0]}},
        'save': {'class_type': 'SaveImage', 'inputs': {'images': ['dec', 0], 'filename_prefix': prefix}},
    })
    return g


def post(path, body):
    req = urllib.request.Request(COMFY + path, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(req))


def run(prompt, loras, w, h, steps, seed, out):
    prefix = f'zimg_{out}_{seed}'
    pid = post('/prompt', {'prompt': workflow(prompt, loras, w, h, steps, seed, prefix)})['prompt_id']
    while True:
        hist = json.load(urllib.request.urlopen(f'{COMFY}/history/{pid}'))
        if pid in hist:
            st = hist[pid].get('status', {})
            if st.get('status_str') == 'error':
                raise SystemExit(f'ComfyUI error: {json.dumps(st)[:800]}')
            imgs = [i for n in hist[pid]['outputs'].values() for i in n.get('images', [])]
            if imgs:
                src = os.path.join(OUTPUT, imgs[0].get('subfolder', ''), imgs[0]['filename'])
                os.makedirs(SLIDES, exist_ok=True)
                dst = os.path.join(SLIDES, out + '.png'); shutil.copy(src, dst)
                return dst
        time.sleep(1)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True); ap.add_argument('--prompt', required=True)
    ap.add_argument('--lora', action='append', default=[], help='name[:strength], repeatable')
    ap.add_argument('--w', type=int, default=1344); ap.add_argument('--h', type=int, default=768)
    ap.add_argument('--steps', type=int, default=8); ap.add_argument('--seed', type=int, default=None)
    ap.add_argument('--n', type=int, default=1)
    a = ap.parse_args()
    loras = [(s.split(':')[0], float(s.split(':')[1]) if ':' in s else 1.0) for s in a.lora]
    seed = a.seed if a.seed is not None else random.randint(1, 2**31)
    for k in range(a.n):
        out = a.out if a.n == 1 else f'{a.out}-{k + 1}'
        t = time.time(); p = run(a.prompt, loras, a.w, a.h, a.steps, seed + k, out)
        print(json.dumps({'ok': True, 'out': p, 'seed': seed + k, 'seconds': round(time.time() - t)}), flush=True)
