# AI Video Starter

一个最小但完整的 AI 视频生成项目，现在已经支持：

1. 根据想法调用 LLM 生成结构化脚本
2. 为每个场景自动生成配图
3. 为每个场景自动生成中文配音
4. 先人工复核每个场景，再决定是否输出成片
5. 输出横版或竖版 MP4 视频
6. 自动筛选关键节点，只让你审核最值得看的场景
7. 默认叠加固定的银龄讲解员数字人图层
8. 内置更适合微信视频号传播的高胜率选题模板和 Prompt 模板
9. 支持 3 套固定数字讲解员人设切换

## 为什么现在是 Ark / 火山语音 / Remotion

这类项目最核心的不是“剪辑”，而是“把想法稳定地变成程序可执行的视频结构”。

我调研后，推荐把能力拆成两层：

- `火山 Ark / 豆包`：适合做脚本生成，尤其是你现在已经有现成的 Ark key 和模型调用方式
- `火山豆包语音`：适合直接把中文旁白转成更接近中文内容场景的音频
- `Ark 图像生成`：适合把每个场景的视觉 prompt 直接生成为静帧主视觉
- `OpenAI Structured Outputs`：仍然保留为另一种脚本生成提供方
- `OpenAI Images`：当前仅作为图片生成回退方案
- `Remotion`：适合用代码描述视频模板、动画、横竖版布局和自动渲染

没有作为第一版主流程的方案：

- `MoviePy`：适合 Python 批处理，但做复杂模板化视频时，组件化和前端协作体验不如 Remotion
- 传统剪辑软件：适合人工剪辑，不适合自动化流水线
- 纯 FFmpeg 滤镜脚本：能力很强，但维护复杂模板的成本更高

参考：

- 火山 Ark SDK 安装与升级: [volcengine.com/docs/82379/1541595](https://www.volcengine.com/docs/82379/1541595)
- 豆包语音 HTTP 一次性合成接口: [volcengine.com/docs/6561/79820](https://www.volcengine.com/docs/6561/79820?lang=zh)
- 豆包语音 V3 / V1 API 列表: [volcengine.com/docs/6561/1257584](https://www.volcengine.com/docs/6561/1257584?lang=zh)
- 即梦AI 视频生成 3.0 1080P 接口文档: [volcengine.com/docs/85621/1792711](https://www.volcengine.com/docs/85621/1792711?lang=zh)
- 图像生成大模型视频生成步骤: [volcengine.com/docs/86081/1804515](https://www.volcengine.com/docs/86081/1804515)
- OpenAI Structured Outputs: [platform.openai.com/docs/guides/structured-outputs](https://platform.openai.com/docs/guides/structured-outputs?api-mode=responses&lang=python)
- OpenAI Image Generation: [platform.openai.com/docs/guides/image-generation](https://platform.openai.com/docs/guides/image-generation?lang=curl)
- OpenAI Models: [platform.openai.com/docs/models](https://platform.openai.com/docs/models/model-endpoint-)
- Remotion Composition: [remotion.dev/docs/composition](https://www.remotion.dev/docs/composition)
- Remotion Render CLI: [remotion.dev/docs/cli/render](https://www.remotion.dev/docs/cli/render)
- MoviePy Docs: [zulko.github.io/moviepy](https://zulko.github.io/moviepy/v1.0.3/getting_started/efficient_moviepy.html)

## 当前能力

当前项目已经包含三层流水线：

- 脚本层：LLM 输出 `title / scenes / bullets / voiceover / imagePrompt / palette`
- 素材层：按 scene 自动生成图片和语音
- 复核层：按 scene 查看风险、修改旁白和提示词、单独重生成
- 自动审核层：自动放行低风险场景，只保留关键节点给人工确认
- 平台适配层：额外评估微信视频号适配度，帮助优化标题、CTA 和分享动作
- 渲染层：将复核后的素材与脚本组合成横版或竖版视频

当前 provider 状态：

- 脚本生成：优先走 `Ark`
- 中文配音：优先走 `火山豆包语音`
- 图片生成：优先走 `Ark / Doubao-Seedream-5.0-lite`
- 视频模型配置：已预留 `Doubao-Seedance-1.5-pro`
- 最终成片：本地 `Remotion` 渲染
- 开启 `Seedance` 时：先生成场景图，再用该图做图生视频主镜头

## 项目结构

```text
src/
  data/example-video.json     # 示例脚本
  lib/openai.ts               # Ark / OpenAI 脚本生成入口
  lib/assets.ts               # 图片 + TTS 素材生成
  lib/render.ts               # Remotion 渲染封装
  scripts/generate-plan.ts    # 只生成脚本
  scripts/generate-assets.ts  # 生成配图和配音
  scripts/render-video.ts     # 根据脚本/素材渲染视频
  scripts/produce.ts          # 一条命令完成全流程
  Root.tsx                    # 横版 + 竖版组合入口
  Video.tsx                   # 自适应视频模板
public/
  avatars/                    # 固定数字讲解员 PNG 资产
  generated/                  # 自动生成的图片和音频
out/                          # 输出的视频和中间 JSON
```

## 安装

```bash
npm install
cp .env.example .env
```

在 `.env` 里填写：

```bash
VIDEO_SCRIPT_PROVIDER=ark
VIDEO_SCRIPT_QUALITY=pro
ARK_API_KEY=your_ark_api_key
ARK_MODEL=doubao-seed-2-0-pro-260215
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
ARK_IMAGE_MODEL=doubao-seedream-5-0-260128
ARK_IMAGE_SIZE=2K
ARK_IMAGE_OUTPUT_FORMAT=png
ARK_IMAGE_WATERMARK=false
ARK_VIDEO_MODEL=doubao-seedance-1-5-pro-250528
VOLC_CONTENT_BASE_URL=https://operator.las.cn-beijing.volces.com/api/v1
VOLC_CONTENT_API_KEY=
VOLC_VIDEO_ENABLED=false
VOLC_VIDEO_SCENE_LIMIT=2
OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-5-mini
OPENAI_IMAGE_MODEL=gpt-image-1
OPENAI_TTS_MODEL=gpt-4o-mini-tts
OPENAI_TTS_VOICE=ash
VOLC_TTS_APP_ID=your_volc_tts_app_id
VOLC_TTS_ACCESS_TOKEN=your_volc_tts_access_token
VOLC_TTS_SECRET_KEY=your_volc_tts_secret_key
VOLC_TTS_CLUSTER=volcano_tts
VOLC_TTS_VOICE_TYPE=zh_female_zhixingnvsheng_mars_bigtts
VOLC_TTS_UID=codex-video-user
VOLC_TTS_SPEED_RATIO=0.9
VOLC_TTS_PITCH_RATIO=1.0
VOLC_TTS_VOLUME_RATIO=1.08
```

说明：

- `VIDEO_SCRIPT_PROVIDER=ark` 时，脚本由火山 Ark 生成
- `VIDEO_SCRIPT_PROVIDER=openai` 时，脚本由 OpenAI 生成
- `VIDEO_SCRIPT_QUALITY=pro` 时，会启用“创意简报 -> 初稿 -> 本地质检 -> 模型复审 -> 必要时二次修订”的多阶段推理 harness
- `VIDEO_SCRIPT_QUALITY=fast` 时，只走较省 token 的单次成稿流程
- `老年向内容模板` 会把选题、节奏和视觉建议注入脚本与素材提示词
- `高胜率选题模板` 会进一步给脚本注入固定问题框架、场景节奏和更适合微信视频号的 CTA 模式
- 如果配置了 `VOLC_TTS_APP_ID + VOLC_TTS_ACCESS_TOKEN`，中文配音会优先走火山豆包语音
- 默认推荐音色已切到更适合中老年向内容的 `知性女声`
- 如果配置了 `ARK_API_KEY + ARK_IMAGE_MODEL`，图片会优先走 Ark 图像生成接口
- `ARK_VIDEO_MODEL` 已写入环境，供下一步接入火山视频生成任务
- `VOLC_VIDEO_ENABLED=true` 或命令行 `--with-seedance` 时，会为前几个场景申请 Seedance 视频主镜头
- 素材提示词会自动叠加统一品牌氛围、老年用户友好的构图保护、镜头语言和图生视频连贯性约束
- 复核页会按 scene 给出音画一致性风险分、缺失关键词和修改建议
- 系统会额外给出一份“微信视频号适配度”评分，用来检查标题、首屏收益和转发/收藏动作
- 系统会自动判断是否可以直接出片；如果不能，就只展示关键节点给你审核
- 默认会给视频叠加一个适合长辈内容的固定讲解员图层，放在右下角；现在可切换为 `知性阿姨 / 邻家叔叔 / 社区老师`
- 每次生成都会落一份 trace 到 `out/traces/`，方便排查脚本、素材和渲染全过程

## 最常用命令

一条命令直接生成竖版短视频：

```bash
npm run produce -- 做一个介绍 AI 自动生成短视频工作流的中文短视频，受众是独立开发者 --format portrait --output out/final.mp4
```

显式开启 `Seedance` 场景视频镜头：

```bash
npm run produce -- 做一个介绍 AI 自动生成短视频工作流的中文短视频，受众是独立开发者 --format portrait --output out/final.mp4 --with-seedance --video-scenes 2
```

如果你现在只有 Ark key，没有 OpenAI key，也可以先跑一个“无素材版”的完整视频：

```bash
npm run produce -- 做一个介绍 AI 自动生成短视频工作流的中文短视频，受众是独立开发者 --format portrait --output out/final-no-assets.mp4 --no-assets
```

生成横版视频：

```bash
npm run produce -- 做一个介绍 AI 自动生成短视频工作流的中文短视频，受众是独立开发者 --format landscape --output out/final-landscape.mp4
```

只生成脚本 JSON：

```bash
npm run plan -- 做一个介绍 AI 自动生成短视频工作流的中文短视频
```

基于脚本生成素材：

```bash
npm run assets -- --plan out/portrait-plan.json --format portrait --output out/portrait-assets.json
```

基于脚本 + 素材渲染：

```bash
npm run render:video -- --plan out/portrait-plan.json --assets out/portrait-assets.json --format portrait --output out/from-assets.mp4
```

打开 Remotion Studio 看模板：

```bash
npm run studio
```

启动浏览器可视化工作台：

```bash
npm run ui
```

默认会自动打开 `http://localhost:3210`，你可以在页面里直接：

- 输入视频主题或 prompt
- 点选高胜率选题模板，一键填充更稳的 Prompt
- 选择老年向内容模板
- 选择固定数字讲解员人设
- 选择 `Pro` 或 `Fast` 脚本质量模式
- 选择横版或竖版
- 选择更适合的讲解音色
- 选择是否生成素材和是否开启 Seedance 场景镜头
- 查看任务日志、trace、脚本 JSON 和最终成片预览
- 在渲染前逐场景修改标题、摘要、旁白和 `imagePrompt`
- 对单个场景单独重生成，避免整条视频重复消耗
- 查看音画一致性风险、高风险场景数量和素材是否过期
- 查看微信视频号适配度评分和推荐优化项
- 默认只显示关键节点场景，也可以手动展开全部 scene

如果你想重做数字讲解员素材，也可以手动运行：

```bash
npm run avatars:generate
```

## 生成结果说明

`npm run produce` 会输出这些文件：

- `out/portrait-plan.json` 或 `out/landscape-plan.json`
- `out/portrait-assets.json` 或 `out/landscape-assets.json`
- `out/portrait-plan-with-assets.json` 或 `out/landscape-plan-with-assets.json`
- `out/<stem>-draft.json`
- 你指定的最终 `mp4`

自动生成的图片和音频会放在：

- `public/generated/<video-slug>/<format>/`

## 当前模板长什么样

当前模板已经重做成更适合老年用户观看的商业化信息视频风格：

- 大字号标题和高对比信息层
- 更温暖、可信、偏金棕色的视觉氛围
- 更稳的节奏和更清晰的利益点展示
- 场景图片作为主视觉，旁白和要点独立承载
- 横版和竖版共用一套脚本，但布局会自适应
- 脚本层默认启用多阶段推理 harness，素材层会自动做风格锚定和镜头提示增强

这很适合作为第一版工程化骨架。

## 本地验证状态

我已经在本地验证：

- `npm install` 成功
- `npx tsc --noEmit` 通过
- 示例横版渲染成功：`out/example.mp4`
- 示例竖版渲染成功：`out/portrait-example.mp4`

我没有在当前环境里直接跑真实的 Ark / OpenAI 线上请求，因为这取决于你的实际密钥配置。

## 推荐的下一步扩展

- 给视频加字幕层
- 给不同账号配置品牌主题和字体
- 给每个 scene 增加转场类型
- 让脚本支持口播型、教程型、产品宣传型多模板
- 接入封面图生成
- 接入 B-roll 或 stock footage 检索
