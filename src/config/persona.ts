/**
 * Channel Studio — Unified Persona Registry
 * =========================================
 *
 * 整个公众号的"家庭三角"IP 锁定在这里：
 *   - daughter-anchor （小林 / 林知夏）—— 主出镜 85%+，所有视频都是她的画外音
 *   - mother-anchor   （咱妈 / 林阿姨）—— 偶尔出现在生活情景画面
 *   - father-anchor   （咱爸 / 林叔）—— 偶尔出现在生活情景画面
 *
 * 这套 persona **替代**了原来 character-workshop.ts 里 6 个银龄 ARCHETYPES
 * 自由组合的旧机制——所有跨视频形象漂移的根源就在那里。现在的契约：
 *
 *   1. 所有 5 个 domain 的 presenterConstraint.defaultPersonaId 都指向
 *      "daughter-anchor"
 *   2. character-workshop 不再让 LLM 自由生成 character bible，而是直接
 *      读这份配置，把"外貌固定描述"拼接到每个 scene 的 imagePrompt 头部
 *   3. 小林默认走 text-to-image。若你想用 Seedream image-to-image 锁定脸型，
 *      把一张参考图放到 public/avatars/ 下，并把 DAUGHTER.referenceImagePath
 *      改成对应路径（OSS 默认 null —— 出仓库时不附带任何真人参考图）
 *   4. 父母只在文字层面锁形象，不走 i2i（出镜频率低，文字描述足够）
 *
 * 增删字段要慎重：visualPrompt 是 Seedream 实际看到的字符串，
 * 任何修改都会改变所有视频的人脸长相。
 */

/** Persona 在镜头里的角色分工。 */
export type PersonaRole = "anchor" | "supporting";

/** 公开 ID — domain.presenterConstraint.defaultPersonaId 引用这个字符串。 */
export type PersonaId = "daughter-anchor" | "mother-anchor" | "father-anchor";

export interface Persona {
  /** 程序内 ID（蛇形）。 */
  id: PersonaId;
  /** 大名（视频里偶尔自报家门用）。 */
  fullName: string;
  /** 视频里自称（如"小林"）。 */
  selfAddress: string;
  /** 旁人或粉丝的称呼。 */
  audienceAddress: string;
  /** 角色分工 — anchor 出镜 80%+，supporting 偶尔出现。 */
  role: PersonaRole;
  /** 性别 + 年龄 + 体型短语，用于 imagePrompt 头。 */
  basicLook: string;
  /**
   * 面部 5 个固定特征（强约束，逐条写细）。Seedream 对自然语言响应更好，
   * 所以这里是连贯句子而不是关键词列表。
   */
  facialSignature: string;
  /** 固定服装/配饰（每集都要出现）。 */
  outfitSignature: string;
  /** 常用场景描述（imagePrompt 末尾可选注入）。 */
  sceneSignature: string;
  /** 说话语气（脚本生成阶段注入，影响旁白文本）。 */
  speakingTone: string;
  /** 视频里的口头禅 / 常用句式（脚本阶段注入）。 */
  catchphrases: ReadonlyArray<string>;
  /**
   * Seedream i2i 参考图绝对路径（相对仓库根）。
   * - 为 null：纯 text-to-image 路线，外貌靠下面 visualPrompt 锁定
   * - 为路径：调 Seedream i2i，参考这张图
   */
  referenceImagePath: string | null;
  /**
   * 拼到 imagePrompt 头部的完整外貌固定描述（约 180 字）。
   * 这是 Seedream 看到的最终字符串中关于"这个人长什么样"的全部信息——
   * LLM 不允许再加任何外貌描写。
   */
  visualPrompt: string;
}

// ────────────────────────────────────────────────────────────────────
// 主出镜 · 小林（林知夏，38）
// ────────────────────────────────────────────────────────────────────
const DAUGHTER: Persona = {
  id: "daughter-anchor",
  fullName: "林知夏",
  selfAddress: "小林",
  audienceAddress: "小林姐",
  role: "anchor",
  basicLook: "中国女性，38 岁，中等身材，肩稍窄，坐姿端正",
  facialSignature: [
    "椭圆脸，下巴稍尖；",
    "黑色齐肩直发，自然偏分，发丝细软不蓬松；",
    "单眼皮，眼神温和但有定力；",
    "鼻梁笔挺，鼻翼小巧；",
    "笑起来左嘴角有一个浅浅的梨涡。"
  ].join(""),
  outfitSignature:
    "身穿米白色或浅卡其色软质感针织开衫，内搭白色棉质 T 恤；银色极简细圆耳钉，不戴项链不戴戒指——整体清爽不张扬。",
  sceneSignature:
    "自家暖光客厅或厨房：米色沙发、木质茶几或料理台、一两株绿植；侧窗自然光柔和。",
  speakingTone:
    "像一个有医学常识的女儿在跟爸妈讲清楚一件事——温暖、明白、不啰嗦，不端架子、不打鸡血、不用'专家说'这种距离感的词。",
  catchphrases: [
    "咱爸咱妈最容易踩这个坑",
    "我去年也踩过",
    "上次陪我妈去医院",
    "我家也是这样",
    "其实道理特别简单"
  ],
  referenceImagePath: null,
  visualPrompt: [
    "中国女性主持人，38 岁，椭圆脸，下巴稍尖，",
    "黑色齐肩直发自然偏分，发丝细软不蓬松，",
    "单眼皮，眼神温和但有定力，鼻梁笔挺，",
    "笑起来左嘴角有一个浅浅的梨涡。",
    "身穿米白色软质感针织开衫，内搭白色棉质 T 恤，",
    "银色极简细圆耳钉，不戴项链。",
    "中等身材，肩稍窄，坐姿端正，表情真诚不浮夸。",
    "自然肤质，有真实毛孔与微表情纹理，",
    "无塑料感皮肤、无对称完美脸、无 AI 伪影。"
  ].join("")
};

// ────────────────────────────────────────────────────────────────────
// 辅出镜 · 妈妈（66）
// ────────────────────────────────────────────────────────────────────
const MOTHER: Persona = {
  id: "mother-anchor",
  fullName: "林阿姨",
  selfAddress: "我妈",
  audienceAddress: "林阿姨",
  role: "supporting",
  basicLook: "中国女性，66 岁，略矮、微胖、腰身柔和",
  facialSignature: [
    "圆脸，颧骨柔和，面颊有自然红润；",
    "银灰齐耳短发，自然微卷；",
    "戴细金属框老花镜，不戴时挂在胸前细绳上；",
    "笑起来眼睛眯成缝，鱼尾纹深而柔；",
    "耳垂大而饱满（'有福气'特征）。"
  ].join(""),
  outfitSignature:
    "藏青色或豆沙色棉麻立领衬衫（季节换厚薄），手腕戴一串木珠或玛瑙手串——每次出现都戴。",
  sceneSignature:
    "自家老式厨房（米色瓷砖墙、老式抽油烟机、不锈钢炒锅）；或阳台藤椅边的多肉植物角落。",
  speakingTone:
    "朴实，偶尔'我们以前都这么做'，但不固执；愿意听女儿讲新说法，露出'原来这样啊'的表情。",
  catchphrases: ["哎呀对对对", "我们那时候啊", "你说得在理"],
  referenceImagePath: null,
  visualPrompt: [
    "中国母亲，66 岁，圆脸，颧骨柔和，面颊有自然红润；",
    "银灰齐耳短发自然微卷；戴细金属框老花镜（或挂在胸前细绳上）；",
    "笑起来眼睛眯成缝，鱼尾纹深而柔；耳垂大而饱满。",
    "身穿藏青色或豆沙色棉麻立领衬衫，手腕戴一串木珠手串。",
    "略矮、微胖、腰身柔和，气质朴实和善。",
    "自然肤质，有真实皱纹与微表情纹理，",
    "无塑料感皮肤、无 AI 伪影。"
  ].join("")
};

// ────────────────────────────────────────────────────────────────────
// 辅出镜 · 爸爸（68）
// ────────────────────────────────────────────────────────────────────
const FATHER: Persona = {
  id: "father-anchor",
  fullName: "林叔",
  selfAddress: "我爸",
  audienceAddress: "林叔",
  role: "supporting",
  basicLook: "中国父亲，68 岁，中等身高、略瘦、背还挺得直",
  facialSignature: [
    "方脸，下颌线分明；",
    "花白偏分短发，不光头，保留头发感；",
    "抬头纹和法令纹明显；",
    "眼神温和但有主见——退休老工程师/老干部气质；",
    "下巴右侧有一颗浅色小痣。"
  ].join(""),
  outfitSignature:
    "深灰或藏蓝色拉链夹克，内搭白衬衫；左手腕戴一只黑色机械腕表（保留几十年的老款），每次出现都戴。",
  sceneSignature: "自家阳台读报／小区门口长椅／公园林荫道。",
  speakingTone: "少言寡语，但偶尔一句到位；口头禅式'是这么个理' / '我以前在单位'。",
  catchphrases: ["嗯", "是这么个理", "我以前在单位就是这么干的"],
  referenceImagePath: null,
  visualPrompt: [
    "中国父亲，68 岁，方脸，下颌线分明；",
    "花白偏分短发（不光头，保留头发感）；",
    "抬头纹和法令纹明显；眼神温和但有主见；",
    "下巴右侧有一颗浅色小痣。",
    "身穿深灰或藏蓝色拉链夹克，内搭白衬衫；",
    "左手腕戴一只黑色机械腕表（老款）。",
    "中等身高、略瘦、背挺得直，气质沉稳像退休老工程师。",
    "自然肤质，有真实皱纹与微表情纹理，",
    "无塑料感皮肤、无 AI 伪影。"
  ].join("")
};

// ────────────────────────────────────────────────────────────────────
// 注册表 + 查询 API
// ────────────────────────────────────────────────────────────────────

export const UNIFIED_PERSONAS: Readonly<Record<PersonaId, Persona>> = {
  "daughter-anchor": DAUGHTER,
  "mother-anchor": MOTHER,
  "father-anchor": FATHER
} as const;

/** 主出镜 ID，5 个 domain 全部应该指向这个。 */
export const PRIMARY_ANCHOR_ID: PersonaId = "daughter-anchor";

/** 查询单个 persona。 */
export const getPersona = (id: PersonaId): Persona => {
  const persona = UNIFIED_PERSONAS[id];
  if (!persona) {
    throw new Error(`Unknown persona id: ${id}`);
  }
  return persona;
};

/**
 * 为一个场景构建 imagePrompt 前缀。
 *
 * 调用方传入这个 scene 里出现的 persona id 数组。如果只有主出镜
 * → 只注入小林；如果场景里需要妈妈/爸爸出现 → 把对应 visualPrompt 都拼上。
 *
 * Seedream 看到这一段后，外貌就被锁死——LLM 后面写的 imagePrompt
 * 主体只描述动作 + 场景，不允许再写人脸/服装。
 *
 * 输出末尾会带一段统一的"摄影质感"，所有 persona 共享，避免
 * 风格在不同 scene 之间漂移。
 */
export const buildPersonaPromptPrefix = (
  appearingPersonas: ReadonlyArray<PersonaId>
): string => {
  if (appearingPersonas.length === 0) {
    // 无人物场景（如空镜：菜板特写、菜市场全景）—— 只锁视觉风格。
    return SHARED_VISUAL_TAIL;
  }

  const parts: string[] = ["镜头中出现的人物固定为以下形象，不得自由发挥外貌或服装："];
  for (const id of appearingPersonas) {
    const persona = getPersona(id);
    parts.push(`【${persona.fullName}】${persona.visualPrompt}`);
  }
  parts.push(SHARED_VISUAL_TAIL);
  return parts.join("\n\n");
};

/**
 * 所有视频共享的视觉收尾——锁定摄影质感、灯光、色温、构图基调。
 * 这一段相当于"全频道滤镜"，让画面跨视频读起来是同一档质感。
 */
const SHARED_VISUAL_TAIL = [
  "整体视觉风格：85mm f/1.8 中景或近景，浅景深柔焦外；",
  "侧窗自然光为主，暖白色温（4500K 左右），柔和阴影；",
  "色彩偏暖中性，避免重滤镜与人工色调；",
  "构图稳定，不晃动，不仰拍；",
  "氛围真实、温馨、像普通中国家庭日常。"
].join("");

/** 为脚本生成阶段构建语气注入段（主持人语气）。 */
export const buildSpeakingToneClause = (): string => {
  const a = getPersona(PRIMARY_ANCHOR_ID);
  return [
    `主持人是【${a.fullName}（${a.selfAddress}）】，38 岁女性，`,
    `${a.speakingTone}`,
    `常用句式：${a.catchphrases.map((c) => `"${c}"`).join("、")}。`,
    `不允许说"专家说"、"医生指出"、"研究证明"等距离感词；`,
    `不允许自称"老师"或"医生"；`,
    `不允许用"首先/其次/综上所述/经过研究"等书面语。`
  ].join("\n");
};
