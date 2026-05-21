import type {AssetStylePack} from "../types";

export const ANTI_SCAM_ASSET_STYLE: AssetStylePack = {
  colorPaletteHint:
    "警示黄 + 深蓝 + 白字；稳重新闻感，避免恐吓黑红",
  subjectHints: [
    "40-55 岁叙述者沉稳出镜", "手里拿着反诈警示卡片",
    "社区民警 / 反诈志愿者风格（但不冒称身份）",
    "真人讲述，不用深度伪装"
  ],
  sceneHints: [
    "社区公告栏", "反诈讲堂现场", "居家客厅", "小区物业前台",
    "家人饭桌讨论场景"
  ],
  forbiddenVisuals: [
    "具体银行 / 政府机关 / 金融机构的可识别 logo",
    "真实的当事人脸部照片",
    "虚构的国徽、警徽或官方印章",
    "恐怖、血腥、悲剧的强感官画面"
  ],
  fontPresetDefault: "clean",
  visualStyleDefault: "realistic"
};
