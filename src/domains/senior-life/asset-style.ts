import type {AssetStylePack} from "../types";

export const SENIOR_LIFE_ASSET_STYLE: AssetStylePack = {
  colorPaletteHint:
    "温暖自然光、米色/浅卡其/嫩绿/豆沙粉；避免冷蓝、荧光色和高对比黑白",
  subjectHints: [
    "55-75 岁中国人物", "慈祥温和的表情", "干净整齐的居家打扮",
    "一手自然比划讲解", "放松的邻里感"
  ],
  sceneHints: [
    "明亮的居家厨房", "有阳光的客厅", "社区公园", "菜市场摊位",
    "阳台种着小花", "餐桌上热气腾腾的家常菜"
  ],
  forbiddenVisuals: [
    "白大褂 / 听诊器 / 医院走廊 / 手术室",
    "药品特写 / 保健品包装 / 输液瓶",
    "血压计/血糖仪 放大特写（生活场景里出现是 OK 的，但不能作为主体）",
    "恐吓/痛苦/虚弱的表情",
    "冰冷实验室 / 诊疗室 / 体检机构"
  ],
  fontPresetDefault: "warm",
  visualStyleDefault: "realistic"
};
