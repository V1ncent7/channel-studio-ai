/**
 * Visual Style System
 *
 * Defines the visual rendering style for videos. Each style controls:
 * - Image prompt anchor phrases and visual rules
 * - Color palette defaults
 * - Typography preferences
 * - Component rendering (persistent title, borders, disclaimers)
 * - BGM and voice recommendations
 *
 * Styles:
 *   "realistic"          — warm cinematic photography (default, existing style)
 *   "ink-painting"       — traditional Chinese ink wash painting (水墨画/国画)
 *   "warm-illustration"  — warm-toned soft illustration (暖色插画)
 */

import type {VisualStyle, ScenePalette} from "../types";
import {getVisualStyleOverride} from "./strategy-overrides";

// ── Style anchor phrases (injected into every imagePrompt) ───────────

export type VisualStyleConfig = {
  id: VisualStyle;
  label: string;
  /** Appended to every imagePrompt for visual consistency */
  imagePromptAnchor: string;
  /** Image prompt format instructions (replaces default FORMAT block) */
  imagePromptFormat: string;
  /** Visual rules for the LLM system prompt */
  visualRules: string;
  /** Default scene palette */
  defaultPalette: ScenePalette;
  /** Recommended font preset */
  fontPreset: "clean" | "warm" | "classical";
  /** Recommended voice preset ID */
  recommendedVoicePresetId: string;
  /** Whether to show persistent title overlay */
  persistentTitle: boolean;
  /** Whether to show health disclaimer */
  healthDisclaimer: boolean;
  /** Copywriting style directives */
  copywritingDirectives: string;
};

export const VISUAL_STYLES: Record<VisualStyle, VisualStyleConfig> = {
  realistic: {
    id: "realistic",
    label: "写实风格",
    imagePromptAnchor:
      "Shot on 85mm f/1.4 lens, shallow depth of field with creamy bokeh. Kodak Portra 400 color science — warm mid-tones, lifted shadows, subtle film grain. Natural skin with visible pores and micro-texture. Directional golden hour lighting with soft shadows. No digital smoothing, no plastic skin, no AI artifacts",
    imagePromptFormat: [
      "IMAGE PROMPT FORMAT (follow this structure for every imagePrompt — write as natural sentences, NOT keyword tags):",
      "1. Subject — age, gender, specific facial features, hair style, clothing with fabric texture (MUST be specific: 'A 62-year-old Chinese woman with silver-gray cropped hair and smile wrinkles around her eyes, wearing a camel cashmere cardigan with visible knit texture' NOT '一位老人')",
      "2. Action — specific gesture or interaction with a concrete object, hands clearly described (NOT standing idle)",
      "3. Setting — specific location with ambient details: time of day, furniture materials, wall textures, background objects",
      "4. Lighting — MUST specify: light source direction (left/right/behind), quality (soft diffused / hard directional / dappled), color temperature (warm golden / cool daylight). Mention specific shadow patterns (Rembrandt, butterfly, rim light)",
      "5. Camera & Lens — shot type + specific lens: '85mm f/1.4 medium shot' or '50mm f/1.8 close-up'. VARY across scenes: wide → medium → close-up → medium. Describe depth of field: 'subject tack-sharp, background dissolves into circular bokeh'",
      "6. Film & Texture — specify film stock color science (Kodak Portra 400 / Fuji Pro 400H / Kodak Ektar 100). Mention skin micro-details: visible pores, natural skin tone variation, flyaway hair strands, fabric weave texture",
      "7. Anti-AI — end with: 'Natural skin texture with subtle imperfections. No digital smoothing, no plastic skin, no symmetrical perfection.'",
      'Example: "A 62-year-old Chinese woman with silver-gray cropped hair and gentle laugh lines, wearing a camel cashmere cardigan, smiling warmly as she taps her phone WeChat screen. Bright Chinese-style living room with wooden furniture and potted orchid on the windowsill. Warm afternoon sidelight filtering through sheer curtains from the left, creating soft directional shadows on her face. Shot on 85mm f/1.4, medium shot, subject sharp against soft creamy bokeh background. Kodak Portra 400 warm tones with subtle film grain. Natural skin with visible pores and age spots. No digital smoothing, no plastic skin."',
      "CRITICAL: Write imagePrompt as natural descriptive sentences that read like a photographer's shot brief. Never use vague terms like '高质量', '电影感', '温馨画面', 'masterpiece', 'best quality'. Every sentence must describe something visually concrete."
    ].join("\n"),
    visualRules: [
      "CINEMATOGRAPHY:",
      "- Alternate shot types for visual variety: wide establishing -> medium -> close-up -> medium -> wide.",
      "- CAMERA ANGLE: Default to eye-level or slightly-low angles for emotional connection. NEVER use overhead/top-down/bird's-eye views — they disorient elderly viewers and feel clinical.",
      "- Scene 1 (hook): close-up or medium shot for intimacy and urgency.",
      "- Middle scenes: alternate medium shots (person doing action) and close-ups (hands, food, objects, props).",
      "- Last scene: warm medium shot — person smiling or family scene for emotional close.",
      "- VARY lens focal lengths across scenes: 50mm for environmental, 85mm for portraits, 35mm for wide shots.",
      "",
      "PHOTOGRAPHIC REALISM (critical — images must look like real photographs, NOT AI-generated):",
      "- Write prompts as natural descriptive sentences, NOT keyword lists. Seedream responds better to photographer's language.",
      "- LIGHTING: Every scene MUST specify directional light source and shadow pattern. Use: golden hour sidelight, window diffused light, Rembrandt lighting, rim/backlight for hair separation. NEVER use flat/even lighting.",
      "- SKIN TEXTURE: Always request natural skin with visible micro-texture: pores, subtle wrinkles, age spots, uneven skin tone, natural perspiration. NEVER request smooth/flawless/perfect skin.",
      "- IMPERFECTIONS: Include 1-2 natural imperfections per person: flyaway hair strands, a beauty mark, slightly asymmetric features, fabric wrinkles, natural nail texture. These break the AI-perfect look.",
      "- LENS OPTICS: Specify real camera behavior: shallow depth of field with bokeh shape, focus falloff on ears/shoulders, slight vignetting. Reference specific lenses (85mm f/1.4, 50mm f/1.8).",
      "- FILM COLOR: Reference real film stocks for color science: Kodak Portra 400 (warm), Fuji Pro 400H (pastel), Kodak Ektar 100 (vibrant). This anchors color grading to real photography.",
      "- MATERIALS: Describe fabric textures (cashmere knit, linen weave, cotton jersey), furniture materials (weathered wood grain, ceramic glaze), and environmental textures (brick, plaster, plant leaves).",
      "- BANNED TERMS in imagePrompt: '高质量', '电影感', '温馨画面', 'masterpiece', 'best quality', 'ultra HD', '8K', 'photorealistic' — these generic tags degrade Seedream output quality.",
      "- Feature real Chinese faces — relatable 55-75 year old people in familiar domestic settings.",
      "- Generate at highest resolution for Ken Burns zoom/pan headroom.",
      "",
      "ANTI-AI ARTIFACTS (append to every imagePrompt):",
      "- 'Natural skin texture with subtle imperfections. No digital smoothing, no plastic skin, no symmetrical perfection, no airbrushed look, no illustration style.'",
      "",
      "AUDIO-VISUAL CONSISTENCY (enforced programmatically — mismatches trigger costly regeneration):",
      "- KEYWORD MATCH: imagePrompt must include the primary concrete nouns from the voiceover. If voiceover says '血压计', show one. At least 60% of key nouns must appear visually.",
      "- AGE MATCH: If voiceover mentions elderly people, parents, or grandparents — imagePrompt MUST specify a clearly elderly (55+) Chinese person. Never show a young person when voiceover references elders.",
      "- DEVICE MATCH: If voiceover mentions phone, WeChat, video call — imagePrompt MUST show the device/screen.",
      "- ACTION MATCH: If voiceover describes an action (喝水, 做操, 量血压) — show that action happening, NOT a static portrait.",
      "- PROP GROUNDING: For health/home content — include at least one daily-life prop (水杯, 药盒, 血压计, 厨房食材, etc.)."
    ].join("\n"),
    defaultPalette: {
      backgroundFrom: "#FFF8E1",
      backgroundTo: "#FFECB3",
      text: "#3E2723",
      accent: "#FF8F00"
    },
    fontPreset: "clean",
    recommendedVoicePresetId: "professional_female",
    persistentTitle: false,
    healthDisclaimer: false,
    copywritingDirectives: [
      "REALISTIC STYLE COPYWRITING:",
      "- Conversational, warm, direct — like a knowledgeable family member giving practical advice.",
      "- Use numbered structure when presenting multiple tips: '第一…第二…第三…'",
      "- Each content point MUST include: (a) a specific recommendation, (b) a concrete example or scenario, (c) a surprising fact or practical detail.",
      "- Include 1-2 colloquial filler expressions per script for authenticity: '说实话', '你别说', '这个啊', '嘿你还别不信'.",
      "- Use rhetorical questions to engage: '你说是不是这个理儿？', '你猜怎么着？'",
      "- FAMILY CONNECTION: At least once per script, frame content through family bonds: '为了能多陪孙子几年……', '家里人最怕你……'",
      "- For health topics, use the 'OLD WISDOM, NEW SCIENCE' bridge: acknowledge traditional knowledge ('老一辈常说……'), then connect to modern understanding.",
      "- Color palette direction: warm reds, oranges, ambers; background: light beige/cream tones."
    ].join("\n")
  },
  "ink-painting": {
    id: "ink-painting",
    label: "水墨国画风格",
    imagePromptAnchor:
      "traditional Chinese ink wash painting (水墨画), rice paper texture, ink brush strokes with visible texture, generous negative space (留白), monochrome ink with muted earth tones, classical Chinese painting aesthetic",
    imagePromptFormat: [
      "IMAGE PROMPT FORMAT — INK PAINTING (水墨画):",
      "1. Figure -- elderly wise figure or ancient scholar in traditional Chinese robes (长袍/汉服), specific posture and expression (NOT modern clothing)",
      "2. Activity -- the activity matching voiceover content, rendered as an ink painting scene (e.g. brewing tea, reading scrolls, walking mountain path, practicing tai chi)",
      "3. Setting -- classical Chinese environment: study room (书房) with scrolls and inkstone, courtyard (庭院) with plum blossom, mountain landscape (山水) with mist, bamboo grove (竹林), tea pavilion (茶亭), garden pond with lotus",
      "4. Ink technique -- specify rendering: thick ink (浓墨重彩) for foreground subject, light wash (淡墨渲染) for background atmosphere, dry brush (枯笔飞白) for texture, splash ink (泼墨) for dramatic elements",
      "5. Color treatment -- primarily monochrome ink black/gray on rice paper. Allowed accent colors: muted moss green (竹/松/草), cinnabar red (衣/印/花), blue-gray (山/水/天). NO saturated or modern colors.",
      'Example: "白须长者身穿灰蓝长袍，端坐书房条案前，右手执笔沉思，案上摊开古籍与药材，一盏青瓷茶杯冒着热气，窗外竹影摇曳，浓墨勾勒人物与家具轮廓，淡墨渲染竹林背景，宣纸质感底色，右侧大面积留白，传统工笔兼写意水墨画风格"',
      "CRITICAL: Every imagePrompt must read like a Chinese painting composition description. Specify ink density, negative space placement, and which elements are foreground vs background."
    ].join("\n"),
    visualRules: [
      "COMPOSITION (think like a Chinese painting master):",
      "- Follow traditional Chinese painting composition principles: asymmetric balance, depth through ink density layers, generous negative space (留白) on at least one side.",
      "- Vary compositions across scenes: some scenes dominated by landscape (山水为主), others by figure close-up (人物特写), others by still life arrangement (案头清供).",
      "- Scene 1 (hook): figure close-up with dramatic ink contrast — draw the viewer in.",
      "- Middle scenes: alternate between landscape-dominated scenes and intimate figure/object scenes.",
      "- Last scene: serene wide landscape or figure in peaceful contemplation — emotional resolution.",
      "",
      "VISUAL RULES:",
      "- This is a PAINTING, NOT a photograph. imagePrompt must describe a traditional Chinese ink wash painting (水墨画/国画).",
      "- Characters are ancient scholars, literati, or wise elderly figures in traditional robes — NEVER modern people in modern clothes.",
      "- Settings are classical Chinese: study rooms with scrolls, courtyards with ancient trees, mountain paths with mist, bamboo groves, tea houses, moonlit gardens.",
      "- Palette: monochrome ink on rice paper (宣纸). Only subtle accent colors allowed (muted green, cinnabar red, blue-gray). NO bright, saturated, or modern colors.",
      "- NO text, watermarks, modern objects, or contemporary elements in the painting.",
      "- Night scenes: deep blue-gray ink wash with moon or candlelight as sole light source.",
      "- Each scene should feel like a unique page from a classical painting album — vary subject, setting, and ink technique.",
      "- Generate at highest resolution for Ken Burns zoom/pan headroom.",
      "",
      "AUDIO-VISUAL CONSISTENCY (adapted for ink painting — enforced programmatically):",
      "- CONCEPT MATCH: Map modern voiceover concepts to classical visual equivalents. '喝水养生' -> scholar drinking tea from a ceramic cup; '按时吃药' -> elder examining herbal medicine on a wooden table; '散步锻炼' -> figure walking a mountain path.",
      "- FIGURE PRESENCE: If voiceover discusses a person's experience, the painting MUST include a human figure — not just empty landscape.",
      "- OBJECT GROUNDING: Key objects from voiceover must appear as classical equivalents: 药盒 -> 药柜/药罐, 手机 -> 书信/古卷, 厨房 -> 灶台/药炉, 水杯 -> 茶盏/瓷碗.",
      "- EMOTIONAL MATCH: The painting's mood must match voiceover emotion: concern -> stormy ink wash; wisdom -> calm misty landscape; warmth -> soft golden-ink sunset; urgency -> bold dark brushstrokes.",
      "- ACTION MATCH: If voiceover describes activity, the figure must be doing a classical equivalent — NOT standing idle."
    ].join("\n"),
    defaultPalette: {
      backgroundFrom: "#F5F0E8",
      backgroundTo: "#E8E0D0",
      text: "#3E2723",
      accent: "#8D6E63"
    },
    fontPreset: "classical",
    recommendedVoicePresetId: "ink_painting_narrator",
    persistentTitle: true,
    healthDisclaimer: true,
    copywritingDirectives: [
      "INK PAINTING NARRATIVE STYLE (OVERRIDES default copywriting — this is storytelling, NOT a checklist):",
      "- DO NOT use numbered lists, bullet-point structure, or '第一…第二…第三…' format.",
      "- Write as continuous narrative storytelling — each scene flows into the next like chapters of a story.",
      "- Open with a classical Chinese proverb or ancient wisdom as the hook: '养情绪就是养命', '夜饭饱，损一日之寿', '心平能愈三千疾'.",
      "- Frame ALL advice through traditional Chinese wisdom (中医/养生/古人智慧) first, then bridge to modern understanding.",
      "- The voice is a wise elder at a tea table sharing ancient knowledge, NOT a medical explainer reading tips.",
      "- Use literary Chinese phrases sparingly for flavor: '此言不虚', '古人诚不欺我', '确有其理', '养生之道，在于顺应天时'.",
      "- Vary between: proverb explanation, historical anecdote, and practical modern application.",
      "- Scene titles MUST use classical 4-character phrases (四字成语/雅句) when possible: '养心安神', '食补有道', '静心养性', '顺时养生'.",
      "- The persistentTitle field should be the core classical proverb or wisdom statement of the video.",
      "- FAMILY CONNECTION in classical style: '古人云：家和万事兴', '老祖宗说，养生先养心', use filial piety framing rather than modern family bonds.",
      "- Color palette direction: ink-on-paper tones — warm beige/cream background, ink black text, muted earth accents."
    ].join("\n")
  },
  "warm-illustration": {
    id: "warm-illustration",
    label: "暖色插画风格",
    imagePromptAnchor:
      "warm-toned soft digital illustration, rounded gentle shapes, pastel warm palette, cozy and friendly atmosphere, children's book illustration quality, soft shadows",
    imagePromptFormat: [
      "IMAGE PROMPT FORMAT — WARM ILLUSTRATION (暖色插画):",
      "1. Character -- friendly elderly Chinese character with warm expression, simplified but expressive features, round soft body proportions (NOT realistic anatomy), wearing comfortable daily clothing in warm colors",
      "2. Activity -- clearly depicted daily life activity matching voiceover, with slightly exaggerated warm gestures (e.g., happily holding a tea cup, gently stretching, smiling at a grandchild)",
      "3. Setting -- cozy illustrated environment: warm kitchen with steam rising, sunny living room with plants, blooming garden, neighborhood park bench, comfortable bedroom with warm lamplight. Use rounded furniture and organic shapes.",
      "4. Style -- flat or semi-flat digital illustration with soft warm lighting, minimal hard edges, subtle texture (grain or paper texture). Think Pixar-warmth meets Chinese daily life.",
      "5. Color treatment -- warm pastel dominant: peach, cream, soft orange, gentle pink, warm yellow. Cool accents allowed sparingly: sage green, light blue. NO harsh contrasts, NO dark shadows, NO cold tones.",
      'Example: "圆润的银发奶奶穿着橘色毛衣，开心地在暖色调的厨房里搅拌一碗热汤，窗外透进柔和的阳光，桌上摆着新鲜蔬菜和调料罐，整体色调温暖柔和，扁平风插画风格，圆角家具和有机形状"',
      "CRITICAL: This is a WARM ILLUSTRATION, not a photograph or painting. Characters should be slightly stylized (rounded, friendly) but still clearly elderly Chinese people. Every scene should feel cozy, safe, and inviting."
    ].join("\n"),
    visualRules: [
      "ILLUSTRATION COMPOSITION:",
      "- Use rounded, organic shapes throughout — no sharp angles or harsh geometry.",
      "- Characters should be center-stage with warm environment wrapping around them.",
      "- Scene 1 (hook): close-up of character with expressive face and warm gesture.",
      "- Middle scenes: alternate between character-focused and environment-rich scenes.",
      "- Last scene: warm wide shot — character in a cozy setting, radiating contentment.",
      "",
      "VISUAL RULES:",
      "- This is a SOFT ILLUSTRATION style — NOT a photograph, NOT realistic, NOT painterly.",
      "- Characters are stylized elderly Chinese people: round faces, warm expressions, simplified but recognizable features. Think 'friendly grandparent' energy.",
      "- Color temperature must ALWAYS be warm. Dominant palette: peach, cream, soft orange, gentle pink, warm yellow. Cool accents (sage green, powder blue) only as small touches.",
      "- Lighting: soft diffused warm light, as if the scene is lit by afternoon sun or a cozy lamp. NO harsh shadows.",
      "- Every scene should radiate comfort, safety, and warmth — like a hug in visual form.",
      "- Props and objects should also be soft and rounded: round tea cups, plump cushions, rounded vegetables, soft-edged furniture.",
      "- NO text, watermarks, or UI elements in the illustration.",
      "- Generate at highest resolution for Ken Burns zoom/pan headroom.",
      "",
      "AUDIO-VISUAL CONSISTENCY (adapted for illustration style):",
      "- KEYWORD MATCH: Key objects from voiceover must appear in the illustration. If voiceover says '喝水', show a character with a cup.",
      "- CHARACTER PRESENCE: Voiceover about people's experiences MUST include a warm character figure.",
      "- EMOTION MATCH: The illustration's mood must match voiceover: happiness -> bright warm colors; concern -> slightly muted but still warm; excitement -> more vivid warm tones.",
      "- ACTION MATCH: Characters must be doing the activity described in voiceover, not standing idle.",
      "- PROP GROUNDING: Include at least one daily-life prop per scene, rendered in the warm illustration style."
    ].join("\n"),
    defaultPalette: {
      backgroundFrom: "#FFF0E0",
      backgroundTo: "#FFE0C0",
      text: "#5D4037",
      accent: "#FF7043"
    },
    fontPreset: "warm",
    recommendedVoicePresetId: "elderly_female",
    persistentTitle: false,
    healthDisclaimer: false,
    copywritingDirectives: [
      "WARM ILLUSTRATION COPYWRITING:",
      "- The voice is a warm, friendly neighbor sharing life tips — approachable and comforting.",
      "- Use conversational language with gentle humor: '嘿，今天教你一个小妙招', '你猜怎么着，特别简单'.",
      "- Structure content as a friendly chat, mixing numbered tips with personal anecdotes.",
      "- Include warm emotional phrases: '你值得好好照顾自己', '简简单单就能让日子更舒心'.",
      "- FAMILY CONNECTION: Frame through warm daily scenarios: '做好了端给老伴尝尝', '孙子都说好吃', '全家都能跟着做'.",
      "- Scene titles should be warm and inviting: '暖心小妙招', '贴心好习惯', '轻松好方法'.",
      "- Avoid medical jargon — translate everything into daily life language.",
      "- Color palette direction: warm peach, cream, soft orange, gentle pink; background: warm cream/peach tones."
    ].join("\n")
  }
};

export const resolveVisualStyle = (style?: VisualStyle): VisualStyleConfig => {
  const base = (style && style in VISUAL_STYLES) ? VISUAL_STYLES[style] : VISUAL_STYLES.realistic;
  const override = getVisualStyleOverride(base.id);
  if (!override) return base;
  return {
    ...base,
    ...(override.imagePromptAnchor !== undefined && {imagePromptAnchor: override.imagePromptAnchor}),
    ...(override.imagePromptFormat !== undefined && {imagePromptFormat: override.imagePromptFormat}),
    ...(override.visualRules !== undefined && {visualRules: override.visualRules}),
    ...(override.copywritingDirectives !== undefined && {copywritingDirectives: override.copywritingDirectives})
  };
};

/**
 * Build the visual style clause for injection into the LLM prompt.
 * Always returns content for every style — visual directives are no longer
 * hardcoded in the system prompt.
 */
export const buildVisualStyleClause = (style?: VisualStyle): string => {
  const config = resolveVisualStyle(style);

  const parts = [
    `\nVISUAL STYLE: ${config.label}`,
    config.visualRules,
    "",
    config.imagePromptFormat,
    "",
    `Style anchor (include in EVERY imagePrompt): "${config.imagePromptAnchor}"`
  ];

  if (config.copywritingDirectives) {
    parts.push("", config.copywritingDirectives);
  }

  return parts.join("\n");
};
