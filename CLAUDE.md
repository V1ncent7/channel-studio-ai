# Channel Studio — Multi-Vertical Short Video Platform

## Project Overview

AI-powered short video generation platform for **WeChat Video Channels (微信视频号)**. End-to-end pipeline: idea → domain-aware plan → images → TTS → render → compliance review → publish.

**The "Channel Studio" repositioning (v0.2.0)** replaced the single-vertical "Silver-Age Health Video" project with a pluggable **domain profile** architecture. The core generation engine is now domain-agnostic; each editorial vertical lives under `src/domains/<id>/` and configures its own topic templates, hook dictionary, CTA palette, compliance profile, audience signal, and asset style pack.

### Installed domains

| ID | Chinese label | Primary audience | Platform risk | Notes |
|---|---|---|---|---|
| `senior-life` | 银龄生活 | 55-80 + adult-child forwarders | **medium-high** (medical gated) | Default fallback. 16 templates. |
| `family-cooking` | 家常菜 · 买菜厨房 | 30-65 home cook | low | Data-validated winner (25-31% completion). |
| `retirement-life` | 退休生活 · 代际温情 | 55-68 new retiree + caring child | very low | Emotional / story-driven. |
| `mobile-tutor` | 手机教学 · 教爸妈用 | 55-78 learner + 25-55 helper | low (financial guard) | Adult-child forwarding. |
| `anti-scam` | 反诈防骗 | 25-55 vigilant child + 55-80 target | low (platform-boosted) | Cite 96110. |

- **Language**: TypeScript (Node.js 20+)
- **Video Engine**: Remotion 4.0 + React 18
- **Primary LLM**: Volcengine Ark (Doubao) — `ARK_API_KEY`
- **Fallback LLM**: OpenAI — `OPENAI_API_KEY`
- **Primary TTS**: Volcengine TTS — `VOLC_TTS_APP_ID` + `VOLC_TTS_ACCESS_TOKEN`
- **Fallback TTS**: Qwen3-TTS, MiniMax, Edge TTS (free, no key needed)
- **Image Gen**: Ark Seedream (primary) / OpenAI gpt-image-1 (fallback)
- **Video Gen**: Seedance 1.5 (opt-in via `VOLC_VIDEO_ENABLED=true`)

## General Principles

- **Prioritize functional/behavioral improvements over structural refactoring.** Do not refactor code architecture unless explicitly asked — focus on the actual problem (e.g., quality, performance, correctness).
- **Audience & pacing are domain-parameterised.** Each domain declares its own `AudienceSignal` (speech pace, max subtitle chars, font size, pause duration). Do NOT hardcode "elderly" values in core modules.
- **WeChat Video Channels is the target platform.** Vertical 9:16 is the primary format. Optimize for share/bookmark CTAs, not likes.
- **Compliance is a pluggable profile, not a global switch.** `senior-life` uses the strict WeChat medical profile; `family-cooking` uses a light food profile; etc. Never apply one domain's compliance rules to another.
- Another agent may be working on this project concurrently. Avoid destructive changes to existing files; prefer additive modules.

## Code Style / Conventions

- **Always use straight quotes** (`'` and `"`) in generated code, HTML, and config files — **never curly/smart quotes** (`'` `'` `"` `"`). Verify after editing HTML files that no smart quotes were introduced.
- All user-facing text must be in **Simplified Chinese (简体中文)**.
- Use TypeScript strict mode. All source files are in `src/`.
- Enums and config use kebab-case IDs (e.g., `"professional_female"`, `"health_habit_explainer"`).
- Provider abstractions follow the strategy pattern — add new providers without modifying callers.

## Key Architecture

```
src/
  domains/                    # CHANNEL STUDIO — pluggable vertical profiles
    types.ts                  #   DomainProfile, ComplianceProfile, HookDictionary…
    index.ts                  #   registry + resolveDomainProfile(id)
    bootstrap.ts              #   imports every domain so registry is populated
    senior-life/              #   primary domain — 银龄生活（legacy default）
      index.ts                #     assembles & registers DomainProfile
      topic-templates.ts      #     risk-labelled templates (safe/medium/blocked)
      content-presets.ts      #     AudienceContentPreset list
      hook-dictionary.ts      #     time/object/subject vocabulary + skeletons
      cta-palette.ts          #     CTA strategies keyed on cohort
      compliance-profile.ts   #     WeChat 医疗 strict profile
      audience-signal.ts      #     speech pace / font / pause defaults
      asset-style.ts          #     colour palette / subject / forbidden visuals
    family-cooking/           #   家常菜 · 买菜厨房 vertical
    retirement-life/          #   退休生活 · 代际温情 vertical
    mobile-tutor/             #   手机教学 · 教爸妈用 vertical
    anti-scam/                #   反诈防骗 vertical
  config/branding.ts          # Platform branding strings (env-overridable)
  scripts/produce.ts          # Full pipeline (accepts --domain <id>)
  scripts/generate-plan.ts    # LLM script generation only
  scripts/generate-assets.ts  # Image + TTS asset generation
  scripts/render-video.ts     # Remotion rendering
  scripts/ui-server.ts        # Web UI (localhost:3210) — exposes /api/domains
  lib/
    openai.ts                 # Ark / OpenAI LLM client
    assets.ts                 # Image + audio asset generation orchestrator
    tts-engine.ts             # Multi-engine TTS abstraction
    volcengine.ts / edge-tts.ts / seedance.ts / video-engine.ts
    captions.ts               # Subtitle cue building + NLP splitting
    compliance/               # DOMAIN-AGNOSTIC compliance engine
      engine.ts               #   sanitizeText / validatePlan / applyRewrites
    hook-variants.ts          # domain-neutral scorer + scoreHookForDomain()
    cta-strategies.ts         # legacy CTAs + pickCtaStrategyForDomain()
    character-workshop.ts     # Character bible generator
    iterative-plan-agent.ts   # Plan loop (accepts optional domain: DomainProfile)
    producer.ts               # Pipeline orchestrator (accepts domainId?)
    prompt-harness/ / agent-framework/
    topic-asset-library.ts    # Per-topic BGM/color/transition libraries
    voice-presets.ts          # Voice profiles (domain-referenced by id)
    presenter-presets.ts      # Presenter personas (domain-referenced by id)
    elder-content.ts          # Legacy content presets — kept for backcompat;
                              # senior-life domain re-exports from here.
    sfx.ts / bgm.ts / quality-gate.ts
  Root.tsx                    # Remotion composition entry
  Video.tsx                   # Adaptive video template (landscape + portrait)
  types.ts                    # Core types: VideoPlan, VideoScene, AssetManifest
public/
  avatars/                    # Presenter PNG assets
  generated/                  # Auto-generated images and audio per video
out/                          # Output: plans, assets, traces, MP4 videos
```

### Adding a new domain

1. Create `src/domains/<new-id>/` with the same 7-file pattern used by every
   existing domain (audience-signal / hook-dictionary / content-presets /
   topic-templates / cta-palette / compliance-profile / asset-style), plus an
   `index.ts` that calls `registerDomain()`.
2. Add `import "./<new-id>";` to `src/domains/bootstrap.ts`.
3. Add a regression entry in `src/domains/__tests__/cross-domain.test.ts` so
   the new domain is exercised by the parameterised smoke tests.
4. Run `npx vitest run src/domains/__tests__` to verify.

**Do NOT** hardcode domain-specific vocabulary into core modules (hook
scorer, CTA picker, compliance engine). They must accept their inputs
through the domain profile.

## Environment & API Quirks

### Volcengine TTS Authentication
```
Authorization: Bearer ${accessToken}
```
**NOT** `Bearer;${token}` — the space after "Bearer" is mandatory. This was a past bug.

### Volcengine Ark Base URL
Always use: `https://ark.cn-beijing.volces.com/api/v3`
Do not add trailing slash. Image endpoint: `${baseUrl}/images/generations`

### FFmpeg Filters
- `tremolo` filter: depth parameter must be in range `0 < d ≤ 1.0`. Values like `1.15` will cause FFmpeg to error.
- Always validate filter parameter ranges before generating FFmpeg commands.
- Use `spawnSync` for short operations, but prefer async `spawn` for rendering (see PROJECT-REVIEW-REPORT.md issue #1).

### Edge TTS (free fallback)
- Requires `edge-tts` Python package installed globally: `pip install edge-tts`
- No API key needed — rate limited but sufficient for development/testing
- Provides word-level VTT subtitles for precise sync

### Stock Material APIs (optional)
- `PEXELS_API_KEY` or `PEXELS_API_KEYS` (comma-separated for rotation)
- `PIXABAY_API_KEY` or `PIXABAY_API_KEYS` (comma-separated for rotation)
- Search works best with English keywords, even for Chinese content scenes

### Pipeline Telemetry
- Every run writes JSONL events to `out/telemetry/<runId>.jsonl`, plus a one-line run summary in `out/telemetry/_index.jsonl` on completion.
- `plan.json` now carries `generationLineage.runId` so plans cross-reference their telemetry file.
- Key steps emit events: `plan.generating`, `plan.completed`, `agent.hook-variant`, `agent.cta-strategy`, `agent.bridge-missing`, `agent.cta-banned`, `llm.json.repair.attempted/succeeded/failed`, `character.start/done/fallback`, `producer.progress`.
- See [docs/telemetry.md](docs/telemetry.md) for query examples (jq / duckdb).

## Testing / Verification

After implementing changes to the video pipeline or backend services:

1. Run `npx tsc --noEmit` — must pass with zero errors
2. For FFmpeg changes: validate filter parameters are within documented ranges
3. For TTS changes: verify auth header format with a dry-run if possible
4. For HTML/template changes: check for curly quote contamination
5. For new modules: verify imports resolve correctly

## Common Commands

```bash
# Full pipeline (default domain = senior-life)
npm run produce -- "主题描述" --format portrait --output out/final.mp4

# Pick a specific domain
npm run produce -- "番茄牛腩面做法" --domain family-cooking --format portrait
npm run produce -- "退休第一天" --domain retirement-life --format portrait
npm run produce -- "教爸妈用视频通话" --domain mobile-tutor --format portrait
npm run produce -- "扫码送鸡蛋套路" --domain anti-scam --format portrait

# With Seedance video shots
npm run produce -- "主题描述" --domain family-cooking --with-seedance --video-scenes 2

# Script only / assets only / render only
npm run plan -- "主题描述" --domain <id>
npm run assets -- --plan out/portrait-plan.json --format portrait
npm run render:video -- --plan out/portrait-plan.json --assets out/portrait-assets.json --format portrait --output out/video.mp4

# Web UI — Channel Studio (localhost:3210), exposes /api/domains
npm run ui

# Remotion Studio
npm run studio
```

## Known Issues (from PROJECT-REVIEW-REPORT.md)

- `render.ts` uses `spawnSync` — blocks event loop during rendering
- UI Server job map has no cleanup — memory leak on long runs
- `subtitleSegments` lacks structure validation in `consistency.ts`
- Some magic numbers remain (0.2, 1.2, 4.2 sec thresholds)
- Front-end `app.js` is plain JavaScript (no TypeScript)

## Content Verticals (Domain Profiles)

Each vertical is a `DomainProfile` under `src/domains/<id>/`. The list below is a summary; inspect the domain's `index.ts` for the canonical configuration.

| Domain ID | Label | Risk | Topics | Notable presets |
|---|---|---|---|---|
| `senior-life` | 银龄生活 | medical-gated | 16 | `seasonal_health`, `fall_prevention`, `dietary_taboo`, `medicine_reminder` (medium), `chronic_hypertension` (blocked) |
| `family-cooking` | 家常菜 · 买菜厨房 | low | 6 | `daily_home_dish`, `market_guide`, `seasonal_menu`, `leftover_makeover` |
| `retirement-life` | 退休生活 · 代际温情 | very low | 6 | `first_year_retiree`, `couple_daily`, `grandparenting`, `memory_keepsake` |
| `mobile-tutor` | 手机教学 · 教爸妈用 | low (financial guard) | 6 | `wechat_basics`, `payment_guide`, `health_code_practical` |
| `anti-scam` | 反诈防骗 | low (platform-boosted) | 6 | `case_breakdown`, `insider_confession`, `hotline_and_actions` |

**Domain selection guidance**: when receiving a new video request without an
explicit `--domain`, infer from keywords (`买菜/做饭` → family-cooking,
`退休/老两口` → retirement-life, `教爸妈/视频通话` → mobile-tutor,
`被骗/反诈` → anti-scam). Default to `senior-life` only when no keyword
matches and the topic reads as health/lifestyle.

<!-- superpowers-zh:begin (do not edit between these markers) -->
# Superpowers-ZH 中文增强版

本项目已安装 superpowers-zh 技能框架（20 个 skills）。

## 核心规则

1. **收到任务时，先检查是否有匹配的 skill** — 哪怕只有 1% 的可能性也要检查
2. **设计先于编码** — 收到功能需求时，先用 brainstorming skill 做需求分析
3. **测试先于实现** — 写代码前先写测试（TDD）
4. **验证先于完成** — 声称完成前必须运行验证命令

## 可用 Skills

Skills 位于 `.claude/skills/` 目录，每个 skill 有独立的 `SKILL.md` 文件。

- **brainstorming**: 在任何创造性工作之前必须使用此技能——创建功能、构建组件、添加功能或修改行为。在实现之前先探索用户意图、需求和设计。
- **chinese-code-review**: 中文 review 沟通参考——话术模板、分级标注（必须修复/建议修改/仅供参考）、国内团队常见反模式应对。仅在用户显式 /chinese-code-review 时调用，不要根据上下文自动触发。
- **chinese-commit-conventions**: 中文 commit 与 changelog 配置参考——Conventional Commits 中文适配、commitlint/husky/commitizen 中文模板、conventional-changelog 中文配置。仅在用户显式 /chinese-commit-conventions 时调用，不要根据上下文自动触发。
- **chinese-documentation**: 中文文档排版参考——中英文空格、全半角标点、术语保留、链接格式、中文文案排版指北约定。仅在用户显式 /chinese-documentation 时调用，不要根据上下文自动触发。
- **chinese-git-workflow**: 国内 Git 平台配置参考——Gitee、Coding.net、极狐 GitLab、CNB 的 SSH/HTTPS/凭据/CI 接入差异与镜像同步配置。仅在用户显式 /chinese-git-workflow 时调用，不要根据上下文自动触发。
- **dispatching-parallel-agents**: 当面对 2 个以上可以独立进行、无共享状态或顺序依赖的任务时使用
- **executing-plans**: 当你有一份书面实现计划需要在单独的会话中执行，并设有审查检查点时使用
- **finishing-a-development-branch**: 当实现完成、所有测试通过、需要决定如何集成工作时使用——通过提供合并、PR 或清理等结构化选项来引导开发工作的收尾
- **mcp-builder**: MCP 服务器构建方法论 — 系统化构建生产级 MCP 工具，让 AI 助手连接外部能力
- **receiving-code-review**: 收到代码审查反馈后、实施建议之前使用，尤其当反馈不明确或技术上有疑问时——需要技术严谨性和验证，而非敷衍附和或盲目执行
- **requesting-code-review**: 完成任务、实现重要功能或合并前使用，用于验证工作成果是否符合要求
- **subagent-driven-development**: 当在当前会话中执行包含独立任务的实现计划时使用
- **systematic-debugging**: 遇到任何 bug、测试失败或异常行为时使用，在提出修复方案之前执行
- **test-driven-development**: 在实现任何功能或修复 bug 时使用，在编写实现代码之前
- **using-git-worktrees**: 当需要开始与当前工作区隔离的功能开发或执行实现计划之前使用——创建具有智能目录选择和安全验证的隔离 git 工作树
- **using-superpowers**: 在开始任何对话时使用——确立如何查找和使用技能，要求在任何响应（包括澄清性问题）之前调用 Skill 工具
- **verification-before-completion**: 在宣称工作完成、已修复或测试通过之前使用，在提交或创建 PR 之前——必须运行验证命令并确认输出后才能声称成功；始终用证据支撑断言
- **workflow-runner**: 在 Claude Code / OpenClaw / Cursor 中直接运行 agency-orchestrator YAML 工作流——无需 API key，使用当前会话的 LLM 作为执行引擎。当用户提供 .yaml 工作流文件或要求多角色协作完成任务时触发。
- **writing-plans**: 当你有规格说明或需求用于多步骤任务时使用，在动手写代码之前
- **writing-skills**: 当创建新技能、编辑现有技能或在部署前验证技能是否有效时使用

## 如何使用

当任务匹配某个 skill 时，使用 `Skill` 工具加载对应 skill 并严格遵循其流程。绝不要用 Read 工具读取 SKILL.md 文件。

如果你认为哪怕只有 1% 的可能性某个 skill 适用于你正在做的事情，你必须调用该 skill 检查。
<!-- superpowers-zh:end -->
