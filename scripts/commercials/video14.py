# One realistic video clip from a picture with Wan 2.2 I2V-A14B (Apache-2.0), quantized (GGUF Q4_K_M) with the
# lightx2v 4-step LoRAs, through the local ComfyUI (Horace 12/5: "motion, but as realistic as possible"; the 5B model
# in video.py melts faces). Free, local, private. Needs ComfyUI-GGUF and a Tank turn.
#   python3 video14.py picture.png --out NAME --prompt "what happens" [--w 832 --h 480 --frames 81 --seed N]
# Wan 14B runs at 16 fps; the clip is written at 24 fps (each frame shown 1.5x on average) so its speed stays real.
# Clips land in data/commercials/clips/NAME.mp4 (git-ignored, never posted).
import argparse, glob, json, os, random, shutil, time, urllib.request
import video  # to_mp4, post, paths

HIGH, LOW = 'Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf', 'Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf'
LORA_HIGH = 'wan/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors'
LORA_LOW = 'wan/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors'
NEG = ('blurry, distorted face, changing face, deformed, extra fingers, extra limbs, melting, morphing, warping, flicker, '
       'jitter, text, watermark, low quality, cartoon')


def workflow(image, prompt, w, h, frames, seed, prefix, steps=4, split=2):
    g = {
        'hi': {'class_type': 'UnetLoaderGGUF', 'inputs': {'unet_name': HIGH}},
        'lo': {'class_type': 'UnetLoaderGGUF', 'inputs': {'unet_name': LOW}},
        'hil': {'class_type': 'LoraLoaderModelOnly', 'inputs': {'model': ['hi', 0], 'lora_name': LORA_HIGH, 'strength_model': 1.0}},
        'lol': {'class_type': 'LoraLoaderModelOnly', 'inputs': {'model': ['lo', 0], 'lora_name': LORA_LOW, 'strength_model': 1.0}},
        'his': {'class_type': 'ModelSamplingSD3', 'inputs': {'model': ['hil', 0], 'shift': 5.0}},
        'los': {'class_type': 'ModelSamplingSD3', 'inputs': {'model': ['lol', 0], 'shift': 5.0}},
        'clip': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', 'type': 'wan', 'device': 'default'}},
        'vae': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'wan_2.1_vae.safetensors'}},
        'pos': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['clip', 0], 'text': prompt}},
        'neg': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['clip', 0], 'text': NEG}},
        'load': {'class_type': 'LoadImage', 'inputs': {'image': image}},
        'fit': {'class_type': 'ImageScale', 'inputs': {'image': ['load', 0], 'upscale_method': 'lanczos', 'width': w, 'height': h, 'crop': 'center'}},
        'i2v': {'class_type': 'WanImageToVideo', 'inputs': {'positive': ['pos', 0], 'negative': ['neg', 0], 'vae': ['vae', 0],
                                                            'width': w, 'height': h, 'length': frames, 'batch_size': 1, 'start_image': ['fit', 0]}},
        'k1': {'class_type': 'KSamplerAdvanced', 'inputs': {'model': ['his', 0], 'add_noise': 'enable', 'noise_seed': seed, 'steps': steps, 'cfg': 1.0,
                                                            'sampler_name': 'euler', 'scheduler': 'simple', 'positive': ['i2v', 0], 'negative': ['i2v', 1],
                                                            'latent_image': ['i2v', 2], 'start_at_step': 0, 'end_at_step': split, 'return_with_leftover_noise': 'enable'}},
        'k2': {'class_type': 'KSamplerAdvanced', 'inputs': {'model': ['los', 0], 'add_noise': 'disable', 'noise_seed': seed, 'steps': steps, 'cfg': 1.0,
                                                            'sampler_name': 'euler', 'scheduler': 'simple', 'positive': ['i2v', 0], 'negative': ['i2v', 1],
                                                            'latent_image': ['k1', 0], 'start_at_step': split, 'end_at_step': 10000, 'return_with_leftover_noise': 'disable'}},
        'dec': {'class_type': 'VAEDecode', 'inputs': {'samples': ['k2', 0], 'vae': ['vae', 0]}},
        'save': {'class_type': 'SaveImage', 'inputs': {'images': ['dec', 0], 'filename_prefix': prefix}},
    }
    return g


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('picture'); ap.add_argument('--out', required=True); ap.add_argument('--prompt', required=True)
    ap.add_argument('--w', type=int, default=832); ap.add_argument('--h', type=int, default=480)
    ap.add_argument('--frames', type=int, default=81); ap.add_argument('--seed', type=int, default=None)
    a = ap.parse_args()
    os.makedirs(video.INPUT, exist_ok=True); os.makedirs(video.CLIPS, exist_ok=True)
    name = 'v14-' + os.path.basename(a.picture); shutil.copy(a.picture, os.path.join(video.INPUT, name))
    seed = a.seed if a.seed is not None else random.randint(1, 2**31)
    prefix = f'clip14-{a.out}-{seed}'
    pid = video.post('/prompt', {'prompt': workflow(name, a.prompt, a.w, a.h, a.frames, seed, prefix)})['prompt_id']
    t0 = time.time()
    while True:
        time.sleep(10)
        h = video.post('/history/' + pid)
        if pid in h:
            st = h[pid].get('status', {})
            if st.get('status_str') == 'error': raise SystemExit('ComfyUI error: ' + json.dumps(st)[:1200])
            if h[pid].get('outputs'): break
        if time.time() - t0 > 7200: raise SystemExit('timed out')
    frames = sorted(glob.glob(os.path.join(video.OUTPUT, prefix + '_*.png')))
    if not frames: raise SystemExit('no frames saved')
    n24 = round(len(frames) * 24 / 16)
    timed = [frames[min(len(frames) - 1, int(i * 16 / 24))] for i in range(n24)]  # 16 fps shown at 24 fps, real speed
    dst = os.path.join(video.CLIPS, a.out + '.mp4')
    video.to_mp4(timed, dst)
    for f in frames: os.remove(f)
    print(json.dumps({'ok': True, 'out': dst, 'frames': len(frames), 'seed': seed, 'seconds': round(time.time() - t0)}))


if __name__ == '__main__':
    main()
