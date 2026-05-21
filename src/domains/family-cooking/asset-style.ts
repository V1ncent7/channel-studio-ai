import type {AssetStylePack} from "../types";

export const FAMILY_COOKING_ASSET_STYLE: AssetStylePack = {
  colorPaletteHint:
    "暖黄灯下的厨房、木质案板、白瓷盘、深绿蔬菜的鲜度感；避免网红滤镜和冷色调",
  subjectHints: [
    "30-60 岁中国人物在灶台前", "擦干净的手在切菜或端盘",
    "家里厨房的细节（抽油烟机、挂勺子）", "菜市场摊位与摊主互动"
  ],
  sceneHints: [
    "自家厨房灶台", "木质餐桌上的家常菜合集", "菜市场清晨摊位",
    "冰箱里整齐摆好的蔬菜", "阳台小菜地"
  ],
  forbiddenVisuals: [
    "米其林风格精致摆盘", "专业西餐厨房", "试管/实验室/营养师办公室",
    "药品 / 保健品包装 / 药店场景",
    "过度滤镜、人工色素感强的成品照"
  ],
  fontPresetDefault: "clean",
  visualStyleDefault: "realistic"
};
