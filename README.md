# channel-studio-ai

**AI-powered short video generation for WeChat Video Channels (微信视频号)**

End-to-end pipeline: topic idea → LLM plan → AI images + TTS audio → Remotion render → domain-aware compliance review → publish-ready MP4. Ships with 5 content verticals, pluggable AI provider backends, and a web studio UI.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node-20%2B-green)](https://nodejs.org/)
[![Remotion](https://img.shields.io/badge/Remotion-4.0-purple)](https://remotion.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow)](LICENSE)

<!-- Demo screenshot placeholder — add a real screenshot once you have one:
![Channel Studio UI](docs/screenshot-placeholder.png)
-->

---

## Quick Start

```bash
git clone https://github.com/V1ncent7/channel-studio-ai.git
cd channel-studio-ai
cp .env.example .env          # fill in your API keys
npm install
npm run ui                    # opens http://localhost:3210
```

Or from the CLI:

```bash
npm run produce -- "番茄牛腩面做法" --domain family-cooking --format portrait --output out/final.mp4
```

For a guided first-time setup:

```bash
./setup.sh
```

See [CLAUDE.md](CLAUDE.md) for complete architecture notes and API quirks.

---

## Features

- **5 built-in content verticals** — each with its own topic templates, hook dictionary, CTA palette, compliance profile, audience tuning, and visual style pack
- **Pluggable AI providers** — primary: Volcengine Ark (Doubao) + Volcengine TTS; fallbacks: OpenAI, Qwen3-TTS, MiniMax, Edge TTS (free, no key needed)
- **WeChat Video Channels optimized** — vertical 9:16, share/bookmark CTA emphasis, platform-native content rhythm
- **Domain-aware compliance engine** — `senior-life` applies a strict WeChat medical-content profile; other verticals apply lighter rules; never cross-applies
- **Web Studio UI** at `localhost:3210` — topic picker, script editor, per-scene regeneration, preview, publish queue
- **Remotion Studio** for template development and layout inspection
- **Pipeline telemetry** — every run writes JSONL events to `out/telemetry/` for debugging and analysis
- **Optional video shots** — Seedance 1.5 / Kling image-to-video for cinematic scene inserts

---

## Built-in Domains (Content Verticals)

| Domain ID | Label | Primary Audience | Platform Risk | Topics |
|-----------|-------|-----------------|---------------|--------|
| `senior-life` | 银龄生活 | 55-80 + adult-child forwarders | medium-high (medical gated) | 16 |
| `family-cooking` | 家常菜 · 买菜厨房 | 30-65 home cook | low | 6 |
| `retirement-life` | 退休生活 · 代际温情 | 55-68 new retiree + caring child | very low | 6 |
| `mobile-tutor` | 手机教学 · 教爸妈用 | 55-78 learner + 25-55 helper | low (financial guard) | 6 |
| `anti-scam` | 反诈防骗 | 25-55 vigilant child + 55-80 target | low (platform-boosted) | 6 |

Each vertical lives under `src/domains/<id>/` — see [Adding a new domain](#adding-a-new-domain) to create your own.

---

## Architecture

```
channel-studio-ai/
  src/
    domains/          # Pluggable vertical profiles (5 built-in)
      <id>/           # Each domain: 7 config files + index.ts
      types.ts        # DomainProfile, ComplianceProfile, HookDictionary types
      index.ts        # Domain registry + resolveDomainProfile()
      bootstrap.ts    # Imports all domains to populate registry
    lib/
      producer.ts     # Pipeline orchestrator
      assets.ts       # Image + audio generation
      tts-engine.ts   # Multi-engine TTS abstraction
      compliance/     # Domain-agnostic compliance engine
      iterative-plan-agent.ts  # LLM plan loop
      render.ts       # Remotion rendering wrapper
    scripts/          # CLI entrypoints (produce, plan, assets, render-video, ui-server)
    config/           # Branding + environment config
    Root.tsx          # Remotion composition entry
    Video.tsx         # Adaptive 9:16 / 16:9 template
  web/                # Vite SPA — Channel Studio UI (localhost:3210)
  public/
    avatars/          # Presenter PNG assets (supply your own or use defaults)
    fonts/            # Bundled fonts for Remotion
    outro/            # Outro card assets
  out/                # Generated plans, assets, telemetry, MP4 videos (git-ignored)
```

**Data flow:** `produce.ts` calls `iterative-plan-agent.ts` (LLM) to produce a structured `VideoPlan`, then `assets.ts` to generate per-scene images and TTS audio, then `render.ts` to compile the Remotion composition into an MP4. The compliance engine runs after planning and flags or rewrites content before asset generation begins.

---

## Prerequisites

- **Node.js 20+** and **npm**
- **FFmpeg** — required by Remotion for rendering. Install via your system package manager (`brew install ffmpeg` / `apt install ffmpeg`)
- At least one LLM API key (see Configuration below)

Optional:
- **Python 3 + edge-tts** (`pip install edge-tts`) — free TTS fallback, no API key needed
- FFmpeg with `tremolo` filter support (standard builds include it)

---

## Configuration

```bash
cp .env.example .env
```

`.env.example` contains 87 variables across 18 functional groups. The key ones:

### Required (at least one LLM)

| Variable | Description |
|----------|-------------|
| `ARK_API_KEY` | Volcengine Ark (Doubao) API key — primary LLM + image gen |
| `ARK_BASE_URL` | Must be `https://ark.cn-beijing.volces.com/api/v3` (no trailing slash) |
| `OPENAI_API_KEY` | OpenAI API key — fallback LLM, image gen, and TTS |

### TTS (at least one, or use free Edge TTS)

| Variable | Description |
|----------|-------------|
| `VOLC_TTS_APP_ID` | Volcengine TTS app ID — primary Chinese TTS |
| `VOLC_TTS_ACCESS_TOKEN` | Volcengine TTS access token |
| *(none)* | Edge TTS is the free fallback — runs if no TTS keys are set |

### Optional enhancements

| Variable | Description |
|----------|-------------|
| `VOLC_VIDEO_ENABLED` | Set `true` to enable Seedance video shots |
| `PEXELS_API_KEY` | Stock photo search (English keywords work best) |
| `PIXABAY_API_KEY` | Stock photo search fallback |
| `MINIMAX_API_KEY` | MiniMax TTS fallback |

> See `.env.example` for the full list with inline comments.

---

## Edit narration without replacing an approved shot

For a synced scene, send the following JSON to `PATCH /api/jobs/:jobId/scenes/:sceneId` and render the draft, or send it directly to `POST /api/jobs/:jobId/scenes/:sceneId/regenerate`.

```json
{"voiceover": "先查看字体预览，再确认字号。", "preserveVisuals": true}
```

The edit reuses the scene image and optional video, writes a new speech file and updates captions and duration. The lock applies to this edit through retries. It clears on success or when you undo the edit. Missing or mismatched visuals stop regeneration. Send `preserveVisuals: false` to cancel a pending lock. Omit the flag on a new edit for normal scene regeneration, including visual changes.

## Common Commands

```bash
# Full pipeline — default domain is senior-life
npm run produce -- "主题描述" --format portrait --output out/final.mp4

# Pick a specific domain
npm run produce -- "番茄牛腩面做法" --domain family-cooking --format portrait
npm run produce -- "退休第一天" --domain retirement-life --format portrait
npm run produce -- "教爸妈用视频通话" --domain mobile-tutor --format portrait
npm run produce -- "扫码送鸡蛋套路" --domain anti-scam --format portrait

# With Seedance video shots (requires VOLC_VIDEO_ENABLED=true)
npm run produce -- "主题描述" --domain family-cooking --with-seedance --video-scenes 2

# Step-by-step pipeline
npm run plan -- "主题描述" --domain family-cooking
npm run assets -- --plan out/portrait-plan.json --format portrait
npm run render:video -- --plan out/portrait-plan.json --assets out/portrait-assets.json --format portrait --output out/video.mp4

# Web Studio UI (localhost:3210)
npm run ui

# Remotion template studio
npm run studio

# Type-check (no emit)
npx tsc --noEmit

# Tests
npm test
```

---

## Adding a New Domain

Full instructions are in [CLAUDE.md](CLAUDE.md#adding-a-new-domain). Short version:

1. Create `src/domains/<new-id>/` with 7 config files: `audience-signal.ts`, `hook-dictionary.ts`, `content-presets.ts`, `topic-templates.ts`, `cta-palette.ts`, `compliance-profile.ts`, `asset-style.ts`, plus an `index.ts` that calls `registerDomain()`.
2. Add `import "./<new-id>";` to `src/domains/bootstrap.ts`.
3. Add a regression entry to `src/domains/__tests__/cross-domain.test.ts`.
4. Run `npx vitest run src/domains/__tests__` to verify.

**Do not** hardcode domain-specific vocabulary into core modules — all domain logic must flow through the `DomainProfile` interface.

---

## Compliance Notice

WeChat Video Channels (微信视频号) enforces strict platform rules on medical, health, and financial content. The `senior-life` domain applies a strict gating profile; other domains apply lighter profiles appropriate to their content category.

**Downstream users are solely responsible for their own platform policy compliance.** This project provides a compliance-assist engine — it does not guarantee that generated content will pass WeChat's review. Always review generated content before publishing.

---

## Public Assets Note

`public/avatars/`, `public/fonts/`, and `public/outro/` contain placeholder or default assets. Background music (BGM) files are **not included** in this repository. Supply your own audio files or leave BGM unset — the pipeline will render without it.

---

## Project Layout Reference

See [CLAUDE.md](CLAUDE.md) for the full annotated directory tree, API quirks (Volcengine TTS auth, Ark base URL, FFmpeg filter constraints), and known issues.

---

## Using with Claude Code

This project includes a `CLAUDE.md` that gives Claude Code full context about the architecture, domain system, API quirks, and conventions.

```bash
claude    # Claude Code reads CLAUDE.md automatically
```

---

## 简体中文快速入门

```bash
# 1. 克隆并安装
git clone https://github.com/V1ncent7/channel-studio-ai.git
cd channel-studio-ai
cp .env.example .env     # 填写 API 密钥（至少需要 ARK_API_KEY 或 OPENAI_API_KEY）
npm install

# 2. 启动 Web 工作台（推荐）
npm run ui               # 打开 http://localhost:3210

# 3. 或直接命令行生成视频
npm run produce -- "番茄牛腩面做法" --domain family-cooking --format portrait

# 4. 查看生成结果
ls out/                  # 计划 JSON、素材 JSON、MP4 成片
```

**环境配置说明：**
- 脚本生成：优先走 `ARK_API_KEY`（Volcengine Ark 豆包），次选 `OPENAI_API_KEY`
- 中文配音：优先走 `VOLC_TTS_APP_ID + VOLC_TTS_ACCESS_TOKEN`，无配置时自动回退到免费 Edge TTS
- 图片生成：优先走 Ark Seedream，次选 OpenAI gpt-image-1
- 视频镜头：`VOLC_VIDEO_ENABLED=true` 后加 `--with-seedance` 参数开启

---

**只修改旁白**　已有画面且素材同步时，可在场景接口中随新旁白传入 `preserveVisuals: true`，保留图片和视频片段。锁定仅持续到本次修改成功或撤销。画面也要变动时请用普通重生成。接口示例见上方英文说明。

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT — see [LICENSE](LICENSE)

Copyright (c) 2026 V1ncent7
