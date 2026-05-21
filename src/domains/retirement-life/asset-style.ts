import type {AssetStylePack} from "../types";

export const RETIREMENT_LIFE_ASSET_STYLE: AssetStylePack = {
  colorPaletteHint:
    "黄昏暖光、阳光穿过纱帘、老物件的米色 / 红木 / 青砖；避免高饱和明度",
  subjectHints: [
    "55-75 岁中国人物", "老两口并排坐着或一起散步",
    "和孙辈的日常互动", "手里拿着老照片 / 老钢笔 / 搪瓷缸"
  ],
  sceneHints: [
    "社区广场 / 公园湖边", "老房子的客厅",
    "阳台小菜园", "茶馆或棋牌室一角",
    "老年大学教室", "家里饭桌上的家常便饭"
  ],
  forbiddenVisuals: [
    "豪华疗养院 / 高端养老机构的营销感画面",
    "时尚杂志式退休理财广告",
    "病床 / 医院 / 药品 / 轮椅（除非是主题本身）",
    "夸张悲伤或哭泣的正面特写"
  ],
  fontPresetDefault: "warm",
  visualStyleDefault: "realistic",
  // retirement-life stories are first-person narratives ("我退休后..." /
  // "老两口"); the character bible itself is the on-screen subject, so
  // stamping a second presenter avatar breaks the "this is my story" frame.
  presenterOverlayMode: "none"
};
