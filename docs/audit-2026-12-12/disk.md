# Disk space audit, 2026-12-12 (read-only, nothing deleted or moved)

**C: drive:** 931G total, 825 GiB used (886 GB), 106 GiB free (89% full).
**WSL root (/):** 1007G virtual, 341 GiB used inside.

## The big point: the WSL disk lives on C:

`C:\Users\Owner\AppData\Local\wsl\{18147d67-...}\ext4.vhdx` is **348 GiB (374 GB)**. That's 42% of everything on C:.
Inside WSL 341 GiB is in use, so there's only about 7 GiB of slack right now. But **deleting files inside WSL does
not shrink the vhdx file on its own.** C: only gets the space back after you either:
- turn on sparse mode once: `wsl --shutdown`, then `wsl --manage Ubuntu --set-sparse true`. After that the
  disk shrinks by itself as files are deleted (the mount already has `discard`), or
- compact it by hand after a cleanup: `wsl --shutdown`, then `diskpart` > `select vdisk file="...ext4.vhdx"` >
  `compact vdisk` (or `Optimize-VHD` if Hyper-V tools are installed).

So every WSL item below needs one of those steps before C: shows the gain.

## Top space users

| # | Path | Size | What it is |
|---|---|---|---|
| 1 | `AppData\Local\wsl\...\ext4.vhdx` | 348 GiB | The WSL Ubuntu disk (everything under ~ is inside this) |
| 2 | `~/comfy` (WSL) | 145G | ComfyUI: models 133G (unet 58G, diffusion_models 23G, checkpoints 16G, loras 10G, model_patches 9.6G, text_encoders 7.5G), .venv 9.1G |
| 3 | `C:\Users\Owner\Videos\Phone` | 79G | Phone backup: 3,644 jpg + 1,227 mp4, from 2021 on |
| 4 | `~/.cache` (WSL) | 83G | huggingface 72G, uv 8.8G, pip 1.4G, playwright 0.7G, headless chrome 0.5G |
| 5 | `C:\Program Files (x86)\Steam` | 50G | Star Trek Online 24G, Project Zomboid 9.7G, workshop 6.3G, Once Human 1G, Steam client |
| 6 | `C:\Users\Owner\Documents\Unreal Projects` | 48G | ConstructHouse 35G (Saved\Autosaves **15G**, Content 11G, DDC 1.8G), OracleFace 13G (Intermediate 5.2G, Saved 3.1G, Packaged 2.4G) |
| 7 | `C:\pagefile.sys` | 39G | Windows page file (system-managed) |
| 8 | `C:\Program Files\Epic Games\UE_5.8` | 37G | Unreal Engine 5.8 install |
| 9 | `~/applio` (WSL) | 26G | RVC voice training; logs 16G, mostly G_/D_ training checkpoints (11 voices x 1.3G) |
| 10 | `~/.oracle-private` (WSL) | 24G | likeness 19G (photos plus LoRAs per person/pet; old-models 2G), photos 4.2G (one 4.3G Google Takeout zip in photos/tmp) |
| 11 | `AppData\Local\UnrealEngine\Common` | 24G | Engine-wide shader cache: DerivedDataCache 14G + Zen 9.2G |
| 12 | `~/night` (WSL) | 18G | 192 Night Shift worktrees, about 138M each (videos/assets; node_modules is a symlink) |
| 13 | `C:\Users\Owner\Documents\watson\data` | 14G | tv-sandbox 11G (craft/tests 6.7G, of which T4 is 5.3G; lh-design 4.1G), commercials 2.0G |
| 14 | `~/mmaudio` (WSL) | 14G | MMAudio: .venv 8.1G, weights 6G |
| 15 | `C:\hiberfil.sys` | 12.5G | Hibernation / Fast Startup file |
| 16 | `~/splat-venv` (WSL) | 12G | Gaussian-splat Python env (with CUDA targets) |
| 17 | `AppData\Local\NVIDIA\DXCache` | 11G | NVIDIA DirectX shader cache |
| 18 | `AppData\Local\Claude-Data` | 11G | Claude desktop app; vm_bundles 9.5G (cowork VM rootfs.vhdx 8.2G) |
| 19 | `AppData\Local\Temp` | 8.4G | 7.5G is WSL's live `swap.vhdx`; the rest is about 0.9G of temp files |
| 20 | `~/musubi-tuner` (WSL) | 7.4G | LoRA trainer .venv |
| 21 | `C:\ProgramData\Salad` | 6.3G | Salad (GPU-sharing app) data |
| 22 | `AppData\Local\Roblox` | 5.8G | Roblox |
| 23 | `C:\ProgramData\NVIDIA Corporation` | 4.6G | NVIDIA driver/app installer cache |
| 24 | `AppData\Local\Google` | 4.4G | Chrome profile 4.3G |
| 25 | `C:\Users\Owner\Downloads` | 3.4G | Old installers (Salad, SteelSeries, Blender, Epic x2, OCCT, Pokemon TCG, NVIDIA app...) |

Smaller: `~/tts` 3.3G, `~/projects` 3.5G (wolf-hall-app 2.5G incl. node_modules 563M and `wolf-hall-deploy.zip` 114M), `~/.micromamba` 2.1G,
`~/wt` 1G (4 worktrees), Zomboid saves 2.2G, Desktop 1.8G. The Recycle Bin is **empty**. `C:\Windows\Temp` shows 0 (or couldn't be read from WSL).
`C:\Windows` itself timed out from WSL and wasn't measured.

## Duplicate model check (name + size)

- **No real duplicates between ComfyUI and the Hugging Face cache.** The 6 shared files (Wan 2.2 VAE/5B/umt5, Qwen VAE/text encoder,
  Qwen-Image-Edit GGUF) are symlinks from `comfy/models` into `~/.cache/huggingface`, so they're stored once. Deleting the HF cache would break ComfyUI.
- Same-size pairs in `comfy/models` are real pairs (high/low noise, multi/single), not copies. The exceptions worth a look:
  - `clip_vision/clip-vision_vit-h.safetensors` (2.53G) and `clip_vision/clip_vision_h.safetensors` (1.26G) are most likely the same ViT-H, fp32 and fp16.
  - `diffusion_models/z_image_bf16` and `z_image_turbo_bf16`, 12.3G each: two variants of the same model.
  - `unet/wan2.1-i2v-14b-480p-Q4_K_M.gguf` (11.3G) next to the Wan 2.2 I2V pair. InfiniteTalk (model_patches) is a Wan 2.1 add-on, so 2.1 may still be in use.
- `.oracle-private/likeness/tati/lora` and `lora-v1` both hold `tati-000004/000008.safetensors` (0.28G each, about 0.6G).
- Python venvs (comfy, applio, mmaudio, musubi, tts, qwentts, splat) each carry their own torch/CUDA libraries, about 4-5G apiece. Some are
  hardlinked through the uv cache (so they're stored once). mmaudio and musubi-tuner are full copies.
- HF cache: Qwen3-TTS Base and VoiceDesign share one 0.68G blob that's stored twice.

## Reclaim suggestions

C: is the drive that's full. **Windows-side items free space right away. WSL-side items need the sparse/compact step above.**

### Safe (caches that rebuild themselves; the only cost is a slower first run)
| Item | Est. saved | Notes |
|---|---|---|
| `AppData\Local\UnrealEngine\Common\DerivedDataCache` + `Zen` | ~23G | UE rebuilds shaders on the next open (slow first load) |
| `AppData\Local\NVIDIA\DXCache` | ~11G | Disk Cleanup > "DirectX Shader Cache"; games stutter once |
| Unreal project `Intermediate` + `DerivedDataCache` (OracleFace 5.3G, ConstructHouse 1.9G) | ~7G | Regenerated on build. Close UE first |
| Old installers in `C:\Users\Owner\Downloads` | ~3G | All re-downloadable |
| `AppData\Local\Temp` (everything except the live `swap.vhdx`) | ~0.9G | Disk Cleanup handles it |
| Windows Disk Cleanup "Clean up system files" / `DISM /Online /Cleanup-Image /StartComponentCleanup` | unknown, often 5-15G | C:\Windows wasn't measured |
| WSL `~/.cache/pip`, `~/.cache/uv` | ~1.4G + ~4G | uv is 8.8G, but part of it is hardlinked into venvs, so the real gain is smaller |
| `~/projects/wolf-hall-app/wolf-hall-deploy.zip`, `~/.cache/google-chrome-headless`, `ms-playwright` | ~1.3G | Re-creatable |

### Check first (probably not needed, but confirm before removing)
| Item | Est. saved | What to confirm |
|---|---|---|
| `ConstructHouse\Saved\Autosaves` | ~15G | The project is saved properly and the autosaves aren't needed |
| `~/night` worktrees that are already merged | up to ~15G | Night tidy only removes them at 14 days or once merged. 175 of the 192 are from 12/7-12/12 |
| `applio/logs/*/G_*.pth` and `D_*.pth` | ~14G | These are only for resuming training. The finished voices (`*_250e_*.pth` + `.index`) stay |
| `.oracle-private/photos/tmp/takeout-...-018.zip` (10/29) | 4.3G | Already extracted / no longer needed |
| `.oracle-private/likeness/old-models` + duplicate tati lora/lora-v1 | ~2.6G | No longer in use |
| `Claude-Data\...\vm_bundles` | ~9.5G | Claude desktop's cowork VM. It downloads again if needed |
| `C:\ProgramData\NVIDIA Corporation` (installer cache) | ~4G | Usually safe via the NVIDIA app / Disk Cleanup |
| OracleFace `Packaged` (2.4G) + `Saved` (3.1G) | ~5G | Old packaged build/logs are no longer needed |
| `tv-sandbox/craft/tests/T4` (5.3G), `lh-design` (4.1G), `commercials` (2G) | up to ~11G | Test renders. Keep the approved ones |
| `comfy/models/clip_vision/clip-vision_vit-h.safetensors` | ~2.5G | Workflows can use the 1.26G `clip_vision_h` instead |
| HF models that look idle: sdxl-turbo 6.9G, apple DFN5B-CLIP 7.9G, chatterbox (non-turbo) 3.2G, bigvgan 4G (discriminator/optimizer files are training-only) | up to ~22G | Grep the Oracle/TV/tts code for these names before removing |

### Horace decides (real data, games, or system settings)
| Item | Est. saved | Notes |
|---|---|---|
| `Videos\Phone` (2021-on phone backup) | 79G | Biggest single Windows item. Move to an external drive / confirm it's in Google Photos first |
| Star Trek Online (Steam) | 24G | Reinstallable |
| Project Zomboid + workshop | ~16G | Workshop mods 6.3G |
| `UE_5.8` engine + Unreal Projects | 37G + 48G | Only if Unreal work is finished |
| Page file: system-managed 39G -> fixed ~16G | ~23G | Settings > Advanced system > Performance > Virtual memory |
| `powercfg /h off` (removes hiberfil.sys, turns off Fast Startup) | 12.5G | |
| One of `z_image_bf16` / `z_image_turbo_bf16` | 12.3G | Keep whichever the pipeline uses |
| `wan2.1-i2v-14b-480p` GGUF | 11.3G | Only if InfiniteTalk/Wan 2.1 isn't in use |
| `ace_step_1.5_turbo_aio` (music model) | 10G | If music generation isn't used |
| Salad (`ProgramData\Salad` + app) | ~7G | If you're not running Salad any more |
| Roblox | 5.8G | |
| Merge Python venvs (mmaudio/musubi to uv hardlinks) | ~8G | Engineering work, not a quick delete |

**Rough totals:** Safe is about 45-50G (most of it on the Windows side, so it frees straight away). Check first adds about 80-100G (mostly
in WSL, so it needs the compact step). Horace decides covers the rest, led by the 79G phone backup and about 35G from the page file and hibernation.
