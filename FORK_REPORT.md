# Fork Report: channel-studio-ai

**Source:** /Users/pvince/Desktop/AITest/Elder_Gen_Video
**Target:** /Users/pvince/Desktop/AITest/channel-studio-ai
**Date:** 2026-05-21
**License applied:** MIT

---

## Summary

| Metric | Count |
|--------|-------|
| Files copied into target | 499 |
| Files / directories excluded | 9 categories (see below) |
| Secrets found in source files | 0 (all secrets were in .env only) |
| .env.example variables | 87 |
| Internal references replaced | 1 (package.json name + private flag) |
| Warnings for manual review | 4 (see below) |

---

## Files / Directories Excluded

| Excluded | Reason |
|----------|--------|
| `.git/` | History stripped; fresh repo initialized |
| `node_modules/` | Dependency artifact |
| `out/` | 8GB+ of generated video output, local-only |
| `.auth/wechat/` | WeChat browser session data (authentication state) |
| `public/generated/` | Auto-generated per-run images/audio |
| `data/` | SQLite schedule DB and scraped channel analytics |
| `:Users:pvince:Desktop:AITest:Elder_Gen_Video:data_analysis/` | Stray path-as-filename directory containing scraped WeChat stats |
| `session-summaries/` | Internal session logs |
| `.claude/skills/`, `.claude/checkpoints/`, `.claude/settings.local.json` | AI assistant local state (not project source) |
| `.venv*/`, `__pycache__/`, `*.pyc` | Python virtual env and bytecode |
| `.env` | Real secrets — never copied |
| `*.mp4` | Generated video files |
| `.DS_Store` | macOS metadata |
| `web/dist/*.map`, `web/dist/assets/*.map` | Source maps (expose internal file paths) |

---

## Secret Scan Results

**Scope:** All `.ts`, `.tsx`, `.js`, `.json`, `.md`, `.html`, `.yml`, `.py`, `.txt` files in target.

**Patterns scanned:**
- AWS credentials (`AKIA...`)
- JWT tokens (`eyJ...`)
- Private keys (`-----BEGIN ... PRIVATE KEY-----`)
- GitHub tokens (`gh[pousr]_...`, `github_pat_...`)
- Slack webhooks
- SendGrid / Mailgun keys
- Generic high-entropy env values

**Result: 0 secret patterns matched in source files.**

All secrets in this project were stored exclusively in `.env` (which is gitignored). No secrets were hardcoded in any TypeScript, JavaScript, JSON, or documentation file. The source `.env` file was confirmed not copied.

**Known API keys that existed only in `.env` (variable names listed, never values):**
- `ARK_API_KEY` — Volcengine Ark LLM
- `OPENAI_API_KEY` — OpenAI
- `VOLC_TTS_APP_ID` — Volcengine TTS
- `VOLC_TTS_ACCESS_TOKEN` — Volcengine TTS
- `VOLC_TTS_SECRET_KEY` — Volcengine TTS
- `VOLC_CONTENT_API_KEY` — Volcengine operator endpoint
- `QWEN3_TTS_API_KEY` — Alibaba DashScope Qwen3-TTS
- `MINIMAX_API_KEY` — MiniMax TTS/Video
- `MINIMAX_GROUP_ID` — MiniMax Group
- `KLING_API_KEY` — Kling (Kuaishou) video gen
- `PEXELS_API_KEY` / `PEXELS_API_KEYS` — Pexels stock media
- `PIXABAY_API_KEY` / `PIXABAY_API_KEYS` / `PIXABAY_MUSIC_API_KEY` — Pixabay

---

## Internal References Replaced

| Location | Change | Reason |
|----------|--------|--------|
| `package.json` line 2 | `"name": "channel-studio"` → `"channel-studio-ai"` | Match intended public repo name |
| `package.json` line 5 | `"private": true` removed; `"license": "MIT"` added | OSS release |

No personal email addresses, absolute home paths (`/Users/pvince/`), private IP addresses, internal domain names, or private GitHub org names were found in any source file, documentation file, or configuration file. The source project was already well-sanitized in this regard.

---

## .env.example

Generated at `/Users/pvince/Desktop/AITest/channel-studio-ai/.env.example`.

**87 variables** across these groups:

| Group | Variables |
|-------|-----------|
| Volcengine Ark LLM | `ARK_API_KEY`, `ARK_MODEL`, `ARK_BASE_URL`, `ARK_VISION_MODEL`, `ARK_EMBEDDING_MODEL`, `VIDEO_SCRIPT_PROVIDER`, `VIDEO_SCRIPT_QUALITY` |
| OpenAI LLM | `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_VISION_MODEL` |
| Image generation (Ark) | `ARK_IMAGE_MODEL`, `ARK_IMAGE_SIZE`, `ARK_IMAGE_OUTPUT_FORMAT`, `ARK_IMAGE_WATERMARK`, `VIDEO_IMAGE_MODEL` |
| Image generation (OpenAI) | `OPENAI_IMAGE_MODEL` |
| Volcengine TTS | `VOLC_TTS_APP_ID`, `VOLC_TTS_ACCESS_TOKEN`, `VOLC_TTS_SECRET_KEY`, `VOLC_TTS_RESOURCE_ID`, `VOLC_TTS_CLUSTER`, `VOLC_TTS_VOICE_TYPE`, `VOLC_TTS_UID`, `VOLC_TTS_SPEED_RATIO`, `VOLC_TTS_PITCH_RATIO`, `VOLC_TTS_VOLUME_RATIO` |
| Multi-engine TTS | `TTS_ENGINE`, `QWEN3_TTS_API_KEY`, `QWEN3_TTS_BASE_URL`, `QWEN3_TTS_MODEL`, `QWEN3_TTS_VOICE`, `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE`, `MINIMAX_API_KEY`, `MINIMAX_GROUP_ID`, `MINIMAX_TTS_BASE_URL`, `MINIMAX_VOICE_ID`, `VIDEO_TTS_ENGINE` |
| Volcengine Video (Seedance) | `VOLC_VIDEO_ENABLED`, `VOLC_VIDEO_SCENE_LIMIT`, `ARK_VIDEO_MODEL`, `VOLC_CONTENT_BASE_URL`, `VOLC_CONTENT_API_KEY` |
| Alternative video providers | `VIDEO_ENGINE`, `KLING_API_KEY`, `KLING_BASE_URL`, `KLING_MODEL`, `MINIMAX_VIDEO_BASE_URL`, `MINIMAX_VIDEO_MODEL` |
| Stock media | `PEXELS_API_KEY`, `PEXELS_API_KEYS`, `PIXABAY_API_KEY`, `PIXABAY_API_KEYS`, `PIXABAY_MUSIC_API_KEY` |
| WeChat upload | `WECHAT_USER_DATA_DIR`, `WECHAT_AUTO_UPLOAD`, `WECHAT_AUTO_SUBMIT` |
| Server & concurrency | `VIDEO_UI_PORT`, `PORT`, `MAX_CONCURRENT_JOBS`, `ASSET_CONCURRENCY`, `ASSET_MAX_RETRIES` |
| Caching | `IMAGE_CACHE_ENABLED`, `IMAGE_CACHE_MAX_AGE_HOURS`, `IMAGE_CACHE_SIMILARITY_THRESHOLD`, `TTS_CACHE_ENABLED`, `TTS_CACHE_MAX_AGE_HOURS` |
| Quality gate | `QUALITY_GATE_ENABLED`, `QUALITY_GATE_THRESHOLD`, `QUALITY_GATE_MAX_FIXES` |
| Strategy flags | `HOOK_AB_ENABLED`, `COVER_READABILITY_CHECK`, `SEASONAL_BOOST_ENABLED`, `WECHAT_FIT_REVISION` |
| Schedule | `SCHEDULE_DB_PATH` |
| Branding | `CS_PLATFORM_NAME`, `CS_PLATFORM_NAME_ZH`, `CS_TAGLINE`, `CS_DESCRIPTION`, `CS_EXAMPLE_HASHTAGS` |
| Runtime defaults | `DOMAIN_ID`, `PRESENTER_PRESET_ID`, `VOICE_PRESET_ID`, `CONTENT_PRESET_ID`, `TOPIC_TEMPLATE_ID`, `VIDEO_HTTP_TIMEOUT_MS`, `NO_OPEN_BROWSER` |

---

## Git History

The source project had 5+ commits of internal development history. The target was initialized with `git init` and a single initial commit containing all 499 files. No original history was carried over.

**Initial commit:** `551365e — Initial open-source release`

---

## Warnings — Items Requiring Manual Review

- [ ] **`src/config/persona.ts`** — Contains a fictional WeChat channel persona ("林知夏" / Xiaolin, 38) with detailed visual descriptions used for AI image generation. This is not a real person and was intentionally designed as a generic presenter archetype, but reviewers should confirm no connection to any real individual exists before publishing. The `referenceImagePath: "public/avatars/xiaolin-reference.png"` points to a file that does not exist in the repository; OSS users will need to supply their own reference image or set this field to `null`.

- [ ] **`public/bgm/` and `public/brand/`** — BGM audio files (`.mp3`) and brand audio assets were copied. Verify these audio files are either original compositions, properly licensed, or free-to-use before publishing to a public repository. OSS users will need their own BGM and brand audio.

- [ ] **`elderly_video_generation/` Python package** — This legacy Python module (`audio_generation.py`, `offline_video.py`, etc.) is the original v0.1 prototype. It is not called by the TypeScript pipeline and appears to be kept for reference. Consider whether it should be included in the public release or removed to reduce surface area.

- [ ] **`web/dist/` directory** — Pre-built Vite output for the Channel Studio SPA is included in the commit. This is intentional (serves the UI without requiring a build step) but means the distribution artifacts are tracked in git. Consider adding `web/dist/` to `.gitignore` and documenting `npm run build:ui` in the README if the standard practice for this project type is to build from source.

---

## Next Step

Run **opensource-sanitizer** against `/Users/pvince/Desktop/AITest/channel-studio-ai` to verify:
- No secrets remain in any file
- No internal references remain
- .gitignore is complete
- .env.example covers all process.env.X references
