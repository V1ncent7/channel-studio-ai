import type {AssetStylePack} from "../types";

export const MOBILE_TUTOR_ASSET_STYLE: AssetStylePack = {
  colorPaletteHint:
    "浅灰界面为主、强调指针箭头和高亮圈；避免深色酷炫科技感",
  subjectHints: [
    "手机屏幕特写", "长辈的手拿着手机", "手指缓慢精准地点击",
    "45 度俯拍", "适度放大的按钮文字"
  ],
  sceneHints: [
    "居家沙发或茶几", "社区活动室", "医院挂号厅背景虚化",
    "菜市场付款场景", "银行网点门口"
  ],
  forbiddenVisuals: [
    "商场/展台式 3C 产品广告风格",
    "炫目光效、未来感 HUD 界面",
    "真实的完整账号、手机号、验证码",
    "未经授权的 APP 后台界面"
  ],
  fontPresetDefault: "clean",
  visualStyleDefault: "realistic"
};
