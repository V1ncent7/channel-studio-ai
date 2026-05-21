# LLM-Planned Image-to-Video Pipeline: Technical Research

## Executive Summary

This document covers the full technical stack for producing commercially usable video from LLM-generated plans and AI-generated images, using **local rendering only**. The pipeline has three stages: (1) LLM storyboard/shot planning, (2) text-to-image generation, and (3) image-to-video assembly via scripting. Every tool recommended below is either open-source with a commercial-friendly license (Apache 2.0 or MIT) or is a standard system utility (FFmpeg, Python).

---

## 1. LLM Storyboard and Shot Planning

The LLM acts as your director. It takes a high-level concept and outputs a structured shot list that drives the rest of the pipeline programmatically.

### What the LLM Should Output

Design a structured JSON or YAML schema for the LLM to fill. Each entry represents one shot/scene:

```json
{
  "scenes": [
    {
      "scene_id": 1,
      "description": "A wide establishing shot of a coastal city at dawn",
      "image_prompt": "Cinematic wide shot, coastal Mediterranean city, golden hour dawn light, calm sea, white buildings on hillside, 8K, photorealistic",
      "negative_prompt": "blurry, low quality, text, watermark",
      "duration_sec": 4,
      "motion": {
        "type": "ken_burns",
        "direction": "slow_zoom_in",
        "start_crop": [0.0, 0.0, 1.0, 1.0],
        "end_crop": [0.2, 0.1, 0.8, 0.7]
      },
      "transition_to_next": "crossfade",
      "transition_duration_sec": 0.5,
      "narration": "The city wakes to the sound of waves...",
      "audio_cue": "ambient_ocean"
    }
  ]
}
```

### Prompting Strategy

Use a system prompt that instructs the LLM to think like a cinematographer:

- **Shot variety**: Alternate between wide, medium, and close-up shots to maintain visual interest.
- **Motion directives**: Specify camera movement type (pan left, zoom in, tilt up, parallax) per shot so downstream scripts know what to apply.
- **Prompt engineering for images**: The LLM should write detailed image prompts that include style, lighting, composition, and camera angle. This is where the quality ceiling is set.
- **Temporal coherence hints**: Include style anchors (e.g., "same Mediterranean palette, warm golden tones") across scenes to keep the visual language consistent.
- **Transitions**: Specify transition type between scenes (cut, crossfade, fade-to-black) and duration.

### Recommended Models for Planning

Any capable LLM works here (Claude, GPT-4, Llama 3, Mistral). The key is the structured output schema, not the model. Use JSON mode or tool-use to guarantee parseable output.

---

## 2. Text-to-Image Generation (Your Existing Capability)

Since you already have text-to-image generation, here are the key considerations for generating images that work well in a video pipeline:

### Resolution and Aspect Ratio

- Generate at **higher resolution than your target video** (e.g., 2560x1440 or 3840x2160 for a 1920x1080 video). This gives headroom for Ken Burns zoom/pan without quality loss.
- Use **consistent aspect ratios** across all scenes (16:9 for standard video).
- If using Ken Burns or parallax, generate even wider/taller images so the crop window can move across the frame.

### Consistency Techniques

- Use the same seed, model, and style parameters across all scenes.
- Include a **style anchor phrase** in every prompt (e.g., "cinematic color grading, warm tones, 35mm film look").
- Consider generating 2-3 variants per scene and picking the most consistent ones.

### Commercially Friendly Image Models

If you need to choose or confirm your image model's license:

| Model | License | Commercial Use |
|-------|---------|----------------|
| SDXL | Open RAIL++ | Yes, with conditions |
| Stable Diffusion 3 | Stability Community | Yes (under 1M revenue free) |
| FLUX.1 [schnell] | Apache 2.0 | Yes, fully open |
| FLUX.1 [dev] | Non-commercial | No (needs separate license) |
| Playground v2.5 | Apache 2.0 | Yes |

**Recommendation**: FLUX.1 [schnell] (Apache 2.0) or SDXL for maximum commercial safety.

---

## 3. Image-to-Video Pipeline (The Core)

This is where scripting does the heavy lifting. There are multiple approaches depending on the quality and complexity you want.

---

### Approach A: FFmpeg Scripting (Simplest, Most Reliable)

FFmpeg is the foundation. It runs everywhere, is battle-tested, and produces commercially clean output with no license concerns.

#### Basic Image Sequence to Video

```bash
# Simple: images named 001.png, 002.png, etc. at 24fps
ffmpeg -framerate 24 -i %03d.png -c:v libx264 -pix_fmt yuv420p -crf 18 output.mp4
```

#### Ken Burns Effect (Zoom and Pan on Still Images)

This is the most impactful technique for making still images cinematic. FFmpeg's `zoompan` filter handles this natively.

```bash
# Slow zoom in over 5 seconds, 60fps for smoothness
ffmpeg -loop 1 -framerate 60 -i image.jpg \
  -vf "scale=8000:-1,zoompan=z='min(zoom+0.0015,1.5)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=300:s=1920x1080:fps=60" \
  -t 5 -c:v libx264 -pix_fmt yuv420p output.mp4
```

Key parameters:
- `z='zoom+0.001'` controls zoom speed per frame
- `x=`, `y=` control the focal point (where the zoom centers)
- `d=` is duration in frames (fps x seconds)
- `s=` is output resolution
- Scale the input image to ~8000px wide first for smooth zooming

#### Pan Directions

```bash
# Pan left to right
-vf "zoompan=z=1.2:x='(iw-iw/zoom)*on/(300)':y='(ih-ih/zoom)/2':d=300:s=1920x1080"

# Pan top to bottom
-vf "zoompan=z=1.2:x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*on/(300)':d=300:s=1920x1080"
```

#### Crossfade Transitions Between Scenes

```bash
# Create individual scene clips first, then crossfade
ffmpeg -i scene1.mp4 -i scene2.mp4 \
  -filter_complex "xfade=transition=fade:duration=0.5:offset=4.5" \
  -c:v libx264 -pix_fmt yuv420p output.mp4
```

Available `xfade` transitions: `fade`, `dissolve`, `wipeleft`, `wiperight`, `slidedown`, `smoothleft`, `circlecrop`, `radial`, `smoothup`, and many more.

#### Chaining Multiple Scenes with Transitions

```bash
ffmpeg -i s1.mp4 -i s2.mp4 -i s3.mp4 \
  -filter_complex \
  "[0][1]xfade=transition=fade:duration=0.5:offset=3.5[v01]; \
   [v01][2]xfade=transition=fade:duration=0.5:offset=7.0[v012]" \
  -map "[v012]" -c:v libx264 -pix_fmt yuv420p final.mp4
```

#### Adding Audio Track

```bash
ffmpeg -i video.mp4 -i narration.mp3 -i background_music.mp3 \
  -filter_complex "[1:a]volume=1.0[narr];[2:a]volume=0.3[music];[narr][music]amix=inputs=2[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -shortest final.mp4
```

#### Dedicated Tool: kburns-slideshow

The **kburns-slideshow** project (GitHub: Trekky12/kburns-slideshow) wraps FFmpeg into a Python CLI that reads a config file and generates a complete slideshow with Ken Burns effects, transitions, and background music automatically. It takes a YAML/JSON config, which maps perfectly to LLM output.

```yaml
# kburns-slideshow config (can be generated by LLM)
slides:
  - file: scene1.png
    duration: 5
    zoom_direction: random
    transition: fade
    transition_duration: 1
  - file: scene2.png
    duration: 4
    zoom_direction: top-left-to-bottom-right
    transition: dissolve
```

---

### Approach B: Python MoviePy (More Control, Still Script-Based)

MoviePy is a Python wrapper around FFmpeg that gives you programmatic control over every frame. It's MIT-licensed.

```bash
pip install moviepy
```

#### Full Pipeline Script

```python
from moviepy import (
    ImageClip, concatenate_videoclips,
    CompositeVideoClip, TextClip, AudioFileClip
)
import json

def create_ken_burns_clip(image_path, duration, start_crop, end_crop, size=(1920, 1080)):
    """Create a clip with Ken Burns zoom/pan effect."""
    clip = ImageClip(image_path)

    def make_frame(t):
        progress = t / duration
        # Interpolate crop region
        x1 = start_crop[0] + (end_crop[0] - start_crop[0]) * progress
        y1 = start_crop[1] + (end_crop[1] - start_crop[1]) * progress
        x2 = start_crop[2] + (end_crop[2] - start_crop[2]) * progress
        y2 = start_crop[3] + (end_crop[3] - start_crop[3]) * progress

        w, h = clip.size
        cropped = clip.image[int(y1*h):int(y2*h), int(x1*w):int(x2*w)]
        # Resize to output resolution
        from PIL import Image
        import numpy as np
        img = Image.fromarray(cropped).resize(size, Image.LANCZOS)
        return np.array(img)

    from moviepy import VideoClip
    return VideoClip(make_frame, duration=duration).with_fps(30)

def build_video_from_plan(plan_json, output_path="final_video.mp4"):
    """Build complete video from LLM-generated plan."""
    with open(plan_json) as f:
        plan = json.load(f)

    clips = []
    for scene in plan["scenes"]:
        clip = create_ken_burns_clip(
            image_path=f"images/scene_{scene['scene_id']}.png",
            duration=scene["duration_sec"],
            start_crop=scene["motion"]["start_crop"],
            end_crop=scene["motion"]["end_crop"]
        )

        # Add crossfade
        td = scene.get("transition_duration_sec", 0.5)
        clip = clip.with_effects([vfx.CrossFadeIn(td)])
        clips.append(clip)

    final = concatenate_videoclips(clips, method="compose")
    final.write_videofile(output_path, codec="libx264", fps=30, bitrate="8000k")

build_video_from_plan("storyboard.json")
```

#### Advantages of MoviePy

- Programmatic text overlays, lower thirds, and titles
- Per-frame manipulation (color grading, effects)
- Easy audio mixing (narration + background music + SFX)
- Compositing (overlay images, watermarks, logos)

---

### Approach C: AI-Powered Image-to-Video (Highest Quality Motion)

If you want actual motion (not just zoom/pan on stills), use an open-source image-to-video diffusion model.

#### Wan 2.1 / Wan 2.2 (Recommended)

**License**: Apache 2.0 (fully commercial)

Wan2.1 is currently the strongest open-source image-to-video model. It takes a single image and a text prompt, then generates a short video clip (typically 2-5 seconds) with realistic motion.

| Variant | VRAM Required | Resolution | Speed (RTX 4090) |
|---------|--------------|------------|-------------------|
| Wan2.1 1.3B (T2V) | ~6 GB | 480p | ~2 min |
| Wan2.1 5B (I2V) | ~8 GB | 480p | ~6 min |
| Wan2.1 14B (I2V) | ~24-40 GB | 720p | ~10-15 min |
| Wan2.2 14B GGUF | ~12 GB | 480-720p | ~10-15 min |

**Setup via ComfyUI** (recommended for workflow management):

1. Install ComfyUI: `git clone https://github.com/comfyanonymous/ComfyUI`
2. Download Wan2.1 models to `ComfyUI/models/`
3. Use the official Wan2.2 workflow from ComfyUI docs
4. **Batch via API**: ComfyUI exposes an HTTP API at `localhost:8188/prompt` -- submit workflows as JSON from a Python script

```python
import requests, json

def generate_video_clip(image_path, prompt, workflow_template):
    """Submit an image-to-video job to ComfyUI API."""
    workflow = json.load(open(workflow_template))
    # Modify nodes for this specific scene
    workflow["6"]["inputs"]["text"] = prompt
    workflow["10"]["inputs"]["image"] = image_path

    response = requests.post("http://127.0.0.1:8188/prompt",
                           json={"prompt": workflow})
    return response.json()
```

#### Other Commercial-Friendly Models

| Model | License | VRAM | Notes |
|-------|---------|------|-------|
| Mochi 1 | Apache 2.0 | ~24 GB | Good motion quality |
| Allegro | Apache 2.0 | ~20 GB | Strong temporal coherence |
| Pyramid Flow | MIT | ~16 GB | Research + commercial OK |
| CogVideoX | Apache 2.0 | ~18 GB | Good prompt following |

---

### Approach D: 3D Ken Burns with Depth Estimation (Best Still-Image Motion)

This technique uses AI depth estimation to create a 3D point cloud from a 2D image, then renders a virtual camera flythrough. The result is parallax motion that looks far more cinematic than simple 2D zoom/pan.

**Repository**: `github.com/sniklaus/3d-ken-burns` (PyTorch)

```bash
git clone https://github.com/sniklaus/3d-ken-burns
cd 3d-ken-burns
pip install -r requirements.txt

# Generate 3D Ken Burns video from a single image
python autozoom.py --in ./images/scene1.png --out ./output/scene1.mp4
```

This can be scripted in a loop over all your generated images and then stitched together with FFmpeg.

---

### Approach E: Frame Interpolation for Smoother Motion

If you generate keyframe images (e.g., start and end of a camera move), use frame interpolation to generate smooth in-between frames.

#### RIFE (Real-Time Intermediate Flow Estimation)

**Repository**: `github.com/hzwer/ECCV2022-RIFE`

- Runs at 30+ FPS for 2x 720p interpolation on an RTX 2080Ti
- Versions 4.22+ are optimized for diffusion model output
- Can do arbitrary timestep interpolation (not just 2x)

```bash
# Install
git clone https://github.com/hzwer/Practical-RIFE
cd Practical-RIFE

# Interpolate between two frames
python inference_img.py --img frame1.png frame2.png --exp 3  # 2^3 = 8x interpolation
```

#### Flowframes (GUI + CLI)

A Windows GUI wrapper for RIFE with NCNN backend (runs on any Vulkan GPU, including AMD):
`github.com/n00mkrad/flowframes`

---

## 4. Recommended Pipeline Architecture

Here is the full end-to-end pipeline, ordered by complexity from simplest to most advanced.

### Tier 1: Script-Only (No GPU Required)

Best for: explainer videos, marketing content, slideshows, social media.

```
LLM (plan) --> Text-to-Image --> FFmpeg zoompan/xfade --> Final Video
```

**Stack**: Python orchestrator + FFmpeg CLI
**Motion**: Ken Burns zoom/pan via FFmpeg `zoompan` filter
**Transitions**: FFmpeg `xfade` filter
**Audio**: FFmpeg `amix` filter
**Commercial safety**: 100% (FFmpeg is LGPL, your images, your audio)

### Tier 2: Python-Orchestrated (No GPU Required)

Best for: videos needing text overlays, complex compositing, branded content.

```
LLM (plan) --> Text-to-Image --> MoviePy assembly --> Final Video
```

**Stack**: Python + MoviePy (MIT license)
**Added capability**: Text overlays, lower thirds, logo watermarks, programmatic titles, per-frame color grading
**Commercial safety**: 100%

### Tier 3: AI-Enhanced Motion (GPU Required)

Best for: cinematic content, product demos, short films.

```
LLM (plan) --> Text-to-Image --> Wan2.1 I2V (per scene) --> FFmpeg stitch --> Final Video
```

**Stack**: Python orchestrator + ComfyUI + Wan2.1 + FFmpeg
**Added capability**: Actual motion (water flowing, hair blowing, camera tracking)
**GPU**: 8-40GB VRAM depending on model variant
**Commercial safety**: 100% (Apache 2.0)

### Tier 4: Full Cinematic (GPU Required)

Best for: high-end content, film-quality shorts.

```
LLM (plan) --> Text-to-Image (high-res)
  --> Depth estimation --> 3D Ken Burns (parallax motion)
  --> Wan2.1 I2V (detail animation)
  --> RIFE (frame interpolation to 60fps)
  --> FFmpeg (final assembly + audio)
  --> Final Video
```

**Stack**: Full Python pipeline with multiple AI models
**Commercial safety**: Verify each model's license individually

---

## 5. Master Orchestration Script (Skeleton)

This Python script ties the entire pipeline together:

```python
#!/usr/bin/env python3
"""
Master orchestrator: LLM plan -> images -> video
"""
import json, subprocess, os, sys

class VideoPipeline:
    def __init__(self, plan_path, output_dir="output", resolution=(1920, 1080)):
        self.plan = json.load(open(plan_path))
        self.output_dir = output_dir
        self.resolution = resolution
        os.makedirs(output_dir, exist_ok=True)
        os.makedirs(f"{output_dir}/scenes", exist_ok=True)

    def generate_scene_clip(self, scene, image_path):
        """Generate a single scene clip with Ken Burns effect via FFmpeg."""
        scene_id = scene["scene_id"]
        duration = scene["duration_sec"]
        fps = 30
        frames = duration * fps
        w, h = self.resolution

        motion = scene.get("motion", {})
        motion_type = motion.get("direction", "slow_zoom_in")

        # Build zoompan filter based on motion type
        zoom_filters = {
            "slow_zoom_in": f"z='min(zoom+0.001,1.5)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'",
            "slow_zoom_out": f"z='if(eq(on,1),1.5,max(zoom-0.001,1.0))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'",
            "pan_left_to_right": f"z='1.2':x='(iw-iw/zoom)*on/({frames})':y='(ih-ih/zoom)/2'",
            "pan_right_to_left": f"z='1.2':x='(iw-iw/zoom)*(1-on/({frames}))':y='(ih-ih/zoom)/2'",
            "pan_top_to_bottom": f"z='1.2':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*on/({frames})'",
        }
        zp = zoom_filters.get(motion_type, zoom_filters["slow_zoom_in"])

        output_path = f"{self.output_dir}/scenes/scene_{scene_id:03d}.mp4"

        cmd = [
            "ffmpeg", "-y", "-loop", "1", "-framerate", str(fps), "-i", image_path,
            "-vf", f"scale=8000:-1,zoompan={zp}:d={frames}:s={w}x{h}:fps={fps}",
            "-t", str(duration),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
            output_path
        ]
        subprocess.run(cmd, check=True, capture_output=True)
        return output_path

    def stitch_with_transitions(self, scene_clips):
        """Concatenate all scene clips with crossfade transitions."""
        if len(scene_clips) == 1:
            return scene_clips[0]

        # Build complex filter for xfade chain
        filter_parts = []
        offset = 0
        for i in range(len(scene_clips) - 1):
            td = self.plan["scenes"][i].get("transition_duration_sec", 0.5)
            scene_dur = self.plan["scenes"][i]["duration_sec"]
            offset += scene_dur - td

            transition = self.plan["scenes"][i].get("transition_to_next", "fade")
            inp = f"[{i}]" if i == 0 else f"[v{i-1}{i}]"
            out = f"[v{i}{i+1}]"
            filter_parts.append(
                f"{inp}[{i+1}]xfade=transition={transition}:duration={td}:offset={offset}{out}"
            )

        inputs = []
        for clip in scene_clips:
            inputs.extend(["-i", clip])

        output_path = f"{self.output_dir}/video_no_audio.mp4"
        cmd = inputs + [
            "-filter_complex", ";".join(filter_parts),
            "-map", f"[v{len(scene_clips)-2}{len(scene_clips)-1}]",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
            "-y", output_path
        ]
        subprocess.run(["ffmpeg"] + cmd, check=True, capture_output=True)
        return output_path

    def add_audio(self, video_path, audio_path, output_path=None):
        """Mix audio track onto video."""
        output_path = output_path or f"{self.output_dir}/final_video.mp4"
        cmd = [
            "ffmpeg", "-y", "-i", video_path, "-i", audio_path,
            "-c:v", "copy", "-c:a", "aac", "-shortest", output_path
        ]
        subprocess.run(cmd, check=True, capture_output=True)
        return output_path

    def run(self, image_dir="images"):
        """Execute the full pipeline."""
        print("Stage 1: Generating scene clips with motion effects...")
        scene_clips = []
        for scene in self.plan["scenes"]:
            img = f"{image_dir}/scene_{scene['scene_id']}.png"
            clip = self.generate_scene_clip(scene, img)
            scene_clips.append(clip)
            print(f"  Scene {scene['scene_id']} done.")

        print("Stage 2: Stitching scenes with transitions...")
        video = self.stitch_with_transitions(scene_clips)

        print(f"Done! Output: {video}")
        return video

if __name__ == "__main__":
    pipeline = VideoPipeline("storyboard.json")
    pipeline.run()
```

---

## 6. Commercial Licensing Summary

| Component | License | Commercial OK? |
|-----------|---------|----------------|
| FFmpeg | LGPL 2.1+ | Yes (link dynamically or use CLI) |
| MoviePy | MIT | Yes |
| Python | PSF License | Yes |
| RIFE | MIT | Yes |
| Wan 2.1 / 2.2 | Apache 2.0 | Yes |
| Mochi 1 | Apache 2.0 | Yes |
| FLUX.1 [schnell] | Apache 2.0 | Yes |
| SDXL | Open RAIL++ | Yes (with conditions) |
| ComfyUI | GPL 3.0 | Yes (it's a tool, not in your output) |
| kburns-slideshow | GPL 3.0 | Yes (used as a tool) |
| 3D Ken Burns | Custom/Research | Check before commercial use |

**Key rule**: The license of the **model** and the **training data** matter. Tools like FFmpeg and ComfyUI are fine because they process your content -- the output isn't derived from the tool's code. Models like Wan 2.1 (Apache 2.0) and FLUX.1 schnell (Apache 2.0) are explicitly commercial-friendly.

---

## 7. Key Sources and Repositories

- **FFmpeg zoompan filter**: https://ffmpeg.org/ffmpeg-filters.html#zoompan
- **kburns-slideshow**: https://github.com/Trekky12/kburns-slideshow
- **MoviePy**: https://github.com/Zulko/moviepy
- **Wan 2.1/2.2 ComfyUI workflow**: https://docs.comfy.org/tutorials/video/wan/wan2_2
- **Wan 2.1 I2V optimized workflow (8GB)**: https://github.com/blongsta/wan2.1-i2v-workflow
- **RIFE frame interpolation**: https://github.com/hzwer/Practical-RIFE
- **Flowframes (RIFE GUI)**: https://github.com/n00mkrad/flowframes
- **3D Ken Burns**: https://github.com/sniklaus/3d-ken-burns
- **ComfyUI API scripting**: https://github.com/rbbrdckybk/comfy-batcher
- **ComfyUI batch processing guide**: https://apatero.com/blog/comfyui-batch-processing-1000-images-automation-2026


## 8. What‘s more

Machine Profile
Spec	Detail
Unified Memory	16GB (shared CPU/GPU)
GPU Cores	19-core (M2 Pro standard)
AI Acceleration	Metal (MPS backend) — no CUDA
Usable VRAM for AI	~10–12GB after system overhead
🏆 Recommended Approach: Tier 2 + Selective Tier 3
Core Stack
Component	Tool	Reason
Video assembly	MoviePy + FFmpeg	Native macOS support, no GPU needed
Ken Burns motion	FFmpeg zoompan	CPU-rendered; M2 Pro is fast enough
Image generation	FLUX.1 [schnell] via ComfyUI	Metal-accelerated, runs well on M2 Pro
Image-to-video AI	Wan2.1 1.3B (primary) / 5B (fallback)	Fits within 16GB unified memory
⚠️ Wan2.1 Memory Reality Check
Copy
M2 Pro 16GB Unified Memory
├── System + apps:       ~4 GB
├── Wan2.1 1.3B model:   ~4 GB  ✅ Comfortable
├── Wan2.1 5B model:     ~8 GB  ⚠️ Tight but workable
└── Wan2.1 14B model:    ~24 GB ❌ Insufficient
Variant	Feasibility	Est. Speed per Clip
Wan2.1 1.3B	✅ Primary choice — runs smoothly	~5–10 min
Wan2.1 5B	⚠️ Fallback — high memory pressure	~15–25 min
Wan2.1 14B	❌ Not feasible	—
Practical tip: Start with 1.3B to validate your full workflow end-to-end. Only upgrade to 5B if the motion quality is insufficient for your use case.

✅ Recommended Full Pipeline
Copy
LLM Planning (any capable model)
        ↓
FLUX.1 [schnell] — Image Generation (Metal-accelerated)
        ↓
        ├── Fast output path
        │     └── FFmpeg zoompan + xfade  (CPU only, most stable)
        │
        └── Cinematic motion path
              └── Wan2.1 1.3B I2V  (Metal/MPS, slow but viable)
                        ↓
              FFmpeg — Final assembly + audio mix
🛠️ macOS Environment Setup
Copy
# 1. Install FFmpeg via Homebrew
brew install ffmpeg

# 2. Install Python dependencies
pip install moviepy pillow

# 3. Clone ComfyUI (Metal/MPS supported)
git clone https://github.com/comfyanonymous/ComfyUI
cd ComfyUI

# 4. Install PyTorch — macOS build uses MPS backend automatically
pip install torch torchvision torchaudio

# 5. Launch ComfyUI with fp16 (recommended for Apple Silicon)
python main.py --force-fp16
📋 Decision Summary
Goal	Recommendation
Fast, stable output	Tier 2 — MoviePy + FFmpeg only; fully sufficient
Realistic motion (primary)	Tier 3 — Wan2.1 1.3B; balance of quality and speed
Realistic motion (higher quality)	Tier 3 — Wan2.1 5B; expect long render times
3D Ken Burns (depth-based parallax)	❌ Avoid — poor macOS/CUDA compatibility
Wan2.1 14B	❌ Avoid — insufficient memory
One-Line Conclusion
FFmpeg + MoviePy handles Ken Burns assembly with zero issues on M2 Pro. For genuine AI motion, use Wan2.1 1.3B as your primary model — it fits comfortably in 16GB and keeps the workflow practical. Escalate to 5B only when motion quality demands it.