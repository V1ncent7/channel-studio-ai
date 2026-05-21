/**
 * Character Workshop Skill — generates a structured character bible via LLM
 * BEFORE plan generation. Replaces the fragile extractCharacterAnchor() approach
 * (which takes 180 chars from scene 0's imagePrompt post-hoc) with a dedicated
 * pre-plan character design step.
 *
 * The character bible ensures visual consistency across all generated scene images
 * by providing specific, detailed character descriptions that the image model can
 * follow reliably.
 */

import {resolveElderContentPreset, buildElderContentBrief} from "./elder-content";
import {resolveTopicTemplate, buildTopicTemplateBrief} from "./topic-templates";
import type {ScriptProvider} from "./openai";
import type {TraceWriter} from "./trace";

// ── Types ───────────────────────────────────────────────────

export type CharacterBible = {
  primaryCharacter: {
    ageRange: string;
    gender: string;
    appearance: string;
    clothing: string;
    accessories: string;
    physique: string;
  };
  setting: {
    primaryLocation: string;
    lightingMood: string;
    keyProps: string[];
    colorPalette: string;
  };
  consistencyAnchor: string;
};

// ── JSON Schema for structured LLM output ───────────────────

const CHARACTER_BIBLE_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    primaryCharacter: {
      type: "object",
      properties: {
        ageRange: {type: "string", description: "Specific age range, e.g. '58-62岁'"},
        gender: {type: "string", description: "Gender: '男性' or '女性'"},
        appearance: {type: "string", description: "Detailed face and hair: shape, color, style, wrinkles, expression"},
        clothing: {type: "string", description: "Specific clothing: fabric, color, pattern, style"},
        accessories: {type: "string", description: "Optional accessories: bracelet, watch, scarf, phone, fan, etc. Do NOT default to eyeglasses — only include glasses if the topic specifically involves reading or vision."},
        physique: {type: "string", description: "Body type, height, posture"}
      },
      required: ["ageRange", "gender", "appearance", "clothing", "accessories", "physique"],
      additionalProperties: false
    },
    setting: {
      type: "object",
      properties: {
        primaryLocation: {type: "string", description: "Main location: e.g. '温馨的中式客厅'"},
        lightingMood: {type: "string", description: "Lighting direction and mood: e.g. '下午温暖侧光，微微金色'"},
        keyProps: {
          type: "array",
          items: {type: "string"},
          minItems: 2,
          maxItems: 5,
          description: "2-5 key props that appear across scenes"
        },
        colorPalette: {type: "string", description: "Visual palette: warm/cool tones description"}
      },
      required: ["primaryLocation", "lightingMood", "keyProps", "colorPalette"],
      additionalProperties: false
    },
    consistencyAnchor: {
      type: "string",
      description: "A single paragraph (100-200 chars) describing the character and setting, formatted for injection into image prompts. Must be concrete and visual."
    }
  },
  required: ["primaryCharacter", "setting", "consistencyAnchor"],
  additionalProperties: false
};

// ── Character archetype library ─────────────────────────────
//
// Problem: previously every generated bible tended toward "58-65岁慈祥女性"
// because the default fallback + the schema example were both female-coded,
// giving the LLM no reason to diversify. Elderly audiences contain both
// men and women; an endless parade of 阿姨 is monotonous and unbalanced.
//
// Solution: deterministic archetype rotation by topic hash + keyword
// overrides. Each archetype is a soft steer — the LLM still fills in
// specifics via the bible schema, but gender/age range/setting tone are
// anchored so consecutive videos on different topics feel visually varied.

export type CharacterArchetypeId =
  | "caring_elder_woman"
  | "vibrant_elder_woman"
  | "robust_elder_man"
  | "scholarly_elder_man"
  | "active_middle_aged_man"
  | "seasoned_elder_woman";

interface CharacterArchetype {
  id: CharacterArchetypeId;
  label: string;
  gender: "女性" | "男性";
  ageRangeHint: string;
  appearanceHint: string;
  clothingHint: string;
  settingHint: string;
  voiceFit: string;
}

export const CHARACTER_ARCHETYPES: Record<CharacterArchetypeId, CharacterArchetype> = {
  caring_elder_woman: {
    id: "caring_elder_woman",
    label: "慈祥阿姨",
    gender: "女性",
    ageRangeHint: "58-65岁",
    appearanceHint: "银灰齐耳短发或微卷发，圆润面庞，温和微笑，眼角细纹自然",
    clothingHint: "素雅针织开衫或棉麻衬衫，色调米白/浅驼/豆沙",
    settingHint: "温馨的中式家庭客厅或厨房",
    voiceFit: "日常居家类话题（饮食/睡眠/养生）"
  },
  vibrant_elder_woman: {
    id: "vibrant_elder_woman",
    label: "利落大姐",
    gender: "女性",
    ageRangeHint: "55-62岁",
    appearanceHint: "染色利落短发或扎马尾，干练五官，爱笑有神，肤色健康",
    clothingHint: "素色丝巾搭衬衫/立领外套，色调鲜亮但不花哨",
    settingHint: "社区活动中心、公园长椅、广场边",
    voiceFit: "社交类话题（广场舞/老姐妹/社区）"
  },
  robust_elder_man: {
    id: "robust_elder_man",
    label: "硬朗老大爷",
    gender: "男性",
    ageRangeHint: "62-70岁",
    appearanceHint: "花白板寸或偏分短发，清瘦面庞带自然皱纹，神采奕奕，皮肤略古铜",
    clothingHint: "休闲夹克或抓绒背心搭衬衫，深灰/深蓝/军绿",
    settingHint: "社区步道、公园林荫道、院子里或小区广场",
    voiceFit: "运动类话题（散步/护膝/拉伸/太极）+ 硬核避坑类"
  },
  scholarly_elder_man: {
    id: "scholarly_elder_man",
    label: "儒雅老先生",
    gender: "男性",
    ageRangeHint: "60-68岁",
    appearanceHint: "银发梳理整齐，方正面庞带淡淡笑意，目光温和",
    clothingHint: "中式立领羊毛衫或亚麻衬衫，藏青/石灰/深茶",
    settingHint: "书房、茶桌边、朝南窗边",
    voiceFit: "知识类话题（书法/记忆/智慧/老经验/家训）"
  },
  active_middle_aged_man: {
    id: "active_middle_aged_man",
    label: "中年大叔",
    gender: "男性",
    ageRangeHint: "52-58岁",
    appearanceHint: "黑白夹杂短发，健康肤色，精神饱满",
    clothingHint: "深色 polo 衫或休闲衬衫加外套，色调稳重",
    settingHint: "现代化住宅客厅或阳台、办公桌边",
    voiceFit: "中年自照类（50+ 预防/子女代入）"
  },
  seasoned_elder_woman: {
    id: "seasoned_elder_woman",
    label: "经验阿姨",
    gender: "女性",
    ageRangeHint: "60-68岁",
    appearanceHint: "盘发或半扎银发，端庄面容，温和而有主见",
    clothingHint: "中式立领上衣或素色真丝衬衫，搭配浅色开衫",
    settingHint: "老式客厅、桌边、茶几前",
    voiceFit: "传统经验类（节气/老偏方/老一辈说）"
  }
};

interface ArchetypeRule {
  keywords: string[];
  archetypeId: CharacterArchetypeId;
}

const ARCHETYPE_TOPIC_RULES: ArchetypeRule[] = [
  {
    keywords: ["散步", "护膝", "膝盖", "走路", "跌倒", "防跌", "步行", "太极", "气功", "锻炼", "健身", "拉伸"],
    archetypeId: "robust_elder_man"
  },
  {
    keywords: ["书法", "读书", "记性", "脑力", "智慧", "家训", "老祖宗", "古人", "老经验", "传承"],
    archetypeId: "scholarly_elder_man"
  },
  {
    keywords: ["广场舞", "老姐妹", "姐妹", "社区活动", "邻居", "跳舞", "聚会"],
    archetypeId: "vibrant_elder_woman"
  },
  {
    keywords: ["中年", "50岁", "50+", "52岁", "55岁", "父母", "子女"],
    archetypeId: "active_middle_aged_man"
  },
  {
    keywords: ["节气", "老偏方", "老法子", "老一辈", "传统", "清明", "谷雨", "夏至", "冬至"],
    archetypeId: "seasoned_elder_woman"
  },
  {
    keywords: ["厨房", "煮", "汤", "饭", "菜", "买菜", "饮食", "伤胃", "伤肾", "补钙", "维生素"],
    archetypeId: "caring_elder_woman"
  }
];

const hashString = (s: string): number => {
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
};

/**
 * Deterministic archetype selection. Same topic + preset → same archetype so
 * regeneration is reproducible; different topics cycle through archetypes by
 * hash when no keyword rule matches. Recorded in lineage for future A/B.
 */
export const pickCharacterArchetype = (
  topic: string,
  contentPreset: string
): CharacterArchetypeId => {
  const bag = `${topic} ${contentPreset}`.toLowerCase();
  for (const rule of ARCHETYPE_TOPIC_RULES) {
    if (rule.keywords.some((kw) => bag.includes(kw.toLowerCase()))) {
      return rule.archetypeId;
    }
  }
  const ids = Object.keys(CHARACTER_ARCHETYPES) as CharacterArchetypeId[];
  return ids[hashString(bag) % ids.length];
};

// ── Default fallback ────────────────────────────────────────

export const DEFAULT_CHARACTER_BIBLE: CharacterBible = {
  primaryCharacter: {
    ageRange: "58-65岁",
    gender: "女性",
    appearance: "银灰色齐耳短发，圆润面庞，慈祥微笑，眼角有细纹",
    clothing: "浅驼色针织开衫搭配米白色衬衫",
    accessories: "左手腕戴一只银色手镯，衣领别一枚小巧梅花胸针",
    physique: "中等身材，体态端正"
  },
  setting: {
    primaryLocation: "明亮整洁的中式家庭客厅",
    lightingMood: "温暖的下午侧光，柔和金色调",
    keyProps: ["木质餐桌", "白瓷茶杯", "智能手机"],
    colorPalette: "暖色调：米白、驼色、浅金、木色"
  },
  consistencyAnchor:
    "58-65岁中国女性，银灰齐耳短发，圆润面庞，慈祥微笑，穿浅驼色针织开衫搭米白衬衫，左腕银手镯，在明亮温馨的中式客厅内，暖色调午后侧光，桌上有白瓷茶杯和手机。"
};

// ── Anchor formatting ───────────────────────────────────────

export const formatCharacterAnchor = (bible: CharacterBible): string => {
  return bible.consistencyAnchor;
};

/**
 * Build a full character consistency clause for injection into image prompts.
 * This is more detailed than the consistencyAnchor — it includes explicit instructions
 * for the image model to maintain character identity.
 */
export const buildCharacterConsistencyClause = (bible: CharacterBible): string => {
  const c = bible.primaryCharacter;
  const s = bible.setting;
  return [
    `CHARACTER CONSISTENCY (must match across ALL scenes):`,
    `Person: ${c.gender}, ${c.ageRange}, ${c.appearance}, ${c.clothing}, ${c.accessories}, ${c.physique}.`,
    `Setting: ${s.primaryLocation}, ${s.lightingMood}.`,
    `Props: ${s.keyProps.join("、")}.`,
    `Keep the same person identity, approximate age, clothing style, and environment throughout.`
  ].join(" ");
};

/**
 * Build a setting consistency clause for injection into image prompts.
 * Ensures the same environment, lighting, and props appear across all scenes
 * unless the voiceover explicitly requires a different location.
 */
export const buildSettingConsistencyClause = (bible: CharacterBible): string => {
  const s = bible.setting;
  return [
    `SETTING CONSISTENCY (maintain across ALL scenes):`,
    `Primary location: ${s.primaryLocation}.`,
    `Lighting: ${s.lightingMood}.`,
    `Key props visible: ${s.keyProps.join("、")}.`,
    `Color palette: ${s.colorPalette}.`,
    `Keep the same environment, lighting direction, and visible props throughout unless the scene explicitly requires a different location.`
  ].join(" ");
};

// ── LLM-based generation ────────────────────────────────────

/**
 * Generate a character bible via LLM. Uses the same requestJson pattern as
 * creative brief generation in openai.ts.
 *
 * This is imported dynamically to avoid circular dependencies with openai.ts.
 */
// ── Presenter → archetype hint map (domain-aware path) ───────
//
// When a Channel Studio domain is active, the legacy topic-keyword
// `pickCharacterArchetype` is bypassed — the character constraints come
// from the chosen presenter persona instead. This ensures e.g. the
// retirement-life "wise_aunt" preset always produces a female elder and
// not a middle-aged man pulled from a senior-life keyword rule.
const PRESENTER_ARCHETYPE_HINTS: Record<string, {
  gender: "女性" | "男性" | "任意";
  ageRangeHint: string;
  appearanceHint: string;
  clothingHint: string;
  settingHint: string;
}> = {
  wise_aunt: {
    gender: "女性",
    ageRangeHint: "55-65岁",
    appearanceHint: "温和面容，齐耳短发或微卷发，带少许银丝，眼神亲切",
    clothingHint: "素雅开衫或针织衫搭衬衫，米白/浅驼/豆沙色调",
    settingHint: "温馨的中式家庭客厅、厨房或阳台"
  },
  neighbor_uncle: {
    gender: "男性",
    ageRangeHint: "58-68岁",
    appearanceHint: "精神饱满，花白短发或偏分短发，皮肤略古铜",
    clothingHint: "休闲夹克或抓绒背心搭衬衫，深灰/深蓝/军绿",
    settingHint: "社区步道、公园、小区门口或自家阳台"
  },
  community_teacher: {
    gender: "任意",
    ageRangeHint: "55-65岁",
    appearanceHint: "端庄面容，整洁发型，目光温和，笑容自然",
    clothingHint: "立领衬衫或素色针织开衫，淡雅中性色",
    settingHint: "社区活动室、老年大学、公园长椅或家中书桌"
  },
  wellness_professional: {
    gender: "任意",
    ageRangeHint: "45-58岁",
    appearanceHint: "干练职业面容，整洁短发，神情专注温和",
    clothingHint: "素色衬衫或浅色职业针织衫",
    settingHint: "明亮的现代中式客厅、社区讲座台或家访场景"
  }
};

export const generateCharacterBible = async ({
  idea,
  provider,
  contentPresetId,
  topicTemplateId,
  presenterPresetId,
  domain,
  trace
}: {
  idea: string;
  provider: ScriptProvider;
  contentPresetId?: string;
  topicTemplateId?: string;
  presenterPresetId?: string;
  /** Channel Studio domain profile active for this run (required).
   *  Content preset / topic template / character archetype / visual style
   *  all resolve from the domain's own catalogs. */
  domain: import("../domains/types").DomainProfile;
  trace?: TraceWriter;
}): Promise<CharacterBible> => {
  // Dynamic import to avoid circular dependency with openai.ts
  const {requestJson} = await import("./openai");

  // Resolve preset / topic template strictly from the domain's catalog.
  // Falls back to the domain's declared defaults if the provided ID is
  // not in-catalog — no legacy senior-life enum fallback.
  const preset =
    domain.contentPresets.find((p) => p.id === contentPresetId) ??
    domain.contentPresets.find((p) => p.id === domain.defaultContentPresetId) ??
    domain.contentPresets[0];
  const topicTemplate =
    domain.topicTemplates.find((t) => t.id === topicTemplateId) ??
    domain.topicTemplates.find((t) => t.id === domain.defaultTopicTemplateId) ??
    domain.topicTemplates[0];

  // Archetype selection: steer off the chosen presenter persona. This
  // replaces the legacy keyword picker where "子女" in a retirement-life
  // grandma topic was wrongly matching `active_middle_aged_man`.
  const resolvedPresenterId = presenterPresetId ?? domain.presenterConstraint.defaultPersonaId;
  const presenterHint = PRESENTER_ARCHETYPE_HINTS[resolvedPresenterId];
  const archetypeBlock = presenterHint
    ? {
        id: resolvedPresenterId,
        label: resolvedPresenterId,
        gender: presenterHint.gender,
        ageRangeHint: presenterHint.ageRangeHint,
        appearanceHint: presenterHint.appearanceHint,
        clothingHint: presenterHint.clothingHint,
        settingHint: presenterHint.settingHint
      }
    : (() => {
        // Unknown presenter id — last-resort legacy archetype picker.
        const archetypeId = pickCharacterArchetype(idea, contentPresetId ?? "");
        const a = CHARACTER_ARCHETYPES[archetypeId];
        return {
          id: a.id,
          label: a.label,
          gender: a.gender as "女性" | "男性" | "任意",
          ageRangeHint: a.ageRangeHint,
          appearanceHint: a.appearanceHint,
          clothingHint: a.clothingHint,
          settingHint: a.settingHint
        };
      })();

  const archetypeSource: "domain-presenter" | "legacy" = presenterHint ? "domain-presenter" : "legacy";

  // Domain-specific visual constraints (palette / subject / forbidden props).
  const stylePack = domain.assetStylePack;

  const cohortLine = `You are a casting director for a Chinese short video in the vertical "${domain.label}" — ${domain.description}`;

  const promptChecklist = Array.isArray((topicTemplate as {promptChecklist?: string[]}).promptChecklist)
    ? (topicTemplate as {promptChecklist: string[]}).promptChecklist.join(", ")
    : "";

  try {
    await trace?.log("character.start", "Generating character bible.", {
      idea,
      domainId: domain.id,
      preset: preset.id,
      archetypeSource,
      archetypeId: archetypeBlock.id,
      archetypeGender: archetypeBlock.gender
    });

    const genderClause = archetypeBlock.gender === "任意"
      ? "gender:      female or male (pick whichever fits the topic naturally)"
      : `gender:      ${archetypeBlock.gender}  ← use this gender`;

    const bible = await requestJson<CharacterBible>({
      provider,
      schemaName: "character_bible",
      schema: CHARACTER_BIBLE_SCHEMA,
      userPrompt: [
        cohortLine,
        "Design ONE primary character who will appear in ALL scenes of this video.",
        "Be extremely specific about visual details — the image generation model needs concrete descriptions.",
        "",
        "CHARACTER ARCHETYPE (steer the bible toward this archetype):",
        `  archetypeId: ${archetypeBlock.id}`,
        `  label:       ${archetypeBlock.label}`,
        `  ${genderClause}`,
        `  age range:   ${archetypeBlock.ageRangeHint}  ← stay within this range`,
        `  appearance hint: ${archetypeBlock.appearanceHint}`,
        `  clothing hint:   ${archetypeBlock.clothingHint}`,
        `  setting hint:    ${archetypeBlock.settingHint}`,
        "",
        "You may refine the hints into more specific details, but DO NOT swap",
        "the gender or drift outside the hinted age range.",
        "",
        "General requirements:",
        "- Clothing must feel natural for this character and topic — realistic everyday Chinese wear, not formal suits.",
        "- Setting must match the topic (living room / kitchen / community / outdoors / etc.).",
        "- Key props must match the video topic — DO NOT insert medical props (pill boxes, elderly phones, blood-pressure monitors) unless the topic is explicitly medical.",
        "- ACCESSORIES VARIETY: Do NOT default to eyeglasses/reading glasses — most scenes don't need them. Choose varied accessories: bracelet, watch, scarf, fan, brooch, jade pendant. Only include glasses if the topic specifically involves reading or vision.",
        "- The consistencyAnchor must be a dense 100-200 character paragraph describing the character and setting for image prompt injection.",
        "",
        `DOMAIN ASSET STYLE (honour these — the video ships in vertical "${domain.label}"):`,
        `  color palette hint: ${stylePack.colorPaletteHint}`,
        `  allowed subject hints: ${stylePack.subjectHints.join("、")}`,
        `  allowed scene hints: ${stylePack.sceneHints.join("、")}`,
        `  forbidden visuals (NEVER include these props or settings): ${stylePack.forbiddenVisuals.join("、")}`,
        `  visual style: ${stylePack.visualStyleDefault}`,
        "",
        `Content preset: ${preset.label} — ${preset.description}`,
        `Topic: ${topicTemplate.label} — ${(topicTemplate as {headline?: string}).headline ?? topicTemplate.label}`,
        `Visual guide: ${preset.visualGuide}`,
        ...(promptChecklist ? [`Prompt checklist: ${promptChecklist}`] : []),
        "",
        `Video idea: ${idea}`
      ].join("\n"),
      trace
    });

    await trace?.log("character.done", "Character bible generated.", {
      anchor: bible.consistencyAnchor
    });

    return bible;
  } catch (error) {
    await trace?.log("character.fallback", "Character bible generation failed, using default.", {
      error: error instanceof Error ? error.message : String(error)
    });
    return DEFAULT_CHARACTER_BIBLE;
  }
};
