import type {ComplianceProfile} from "../types";
import {mergeWithWechatPlatform} from "../../lib/compliance/platform-wechat";

/**
 * Mobile-tutor (手机教学 · 教爸妈用) — WeChat 金融安全 增量合规.
 *
 * The platform layer blocks the cross-domain absolute-phrasing staples
 * ("100%安全 / 绝对不会被骗"). This file adds the finance-specific
 * dramatizations that only matter when teaching elderly users to bind
 * payment cards / scan QR codes / follow tutorials that brush up
 * against scammer-adjacent flows.
 */
const MOBILE_TUTOR_DOMAIN_INCREMENT: ComplianceProfile = {
  id: "wechat-tutor-safety",
  label: "微信视频号 · 手机教学 安全合规",
  description:
    "手机教学垂类增量：金融承诺、过度概括、身份代入风险。叠加 WeChat 平台共性层。",
  rules: [
    {
      id: "all-banks",
      pattern: "所有银行",
      severity: "soften",
      reason: "过度概括，易引发合规风险",
      replacement: "主流银行"
    },
    {
      id: "forever-free",
      pattern: "永久免费",
      severity: "soften",
      reason: "不可验证承诺",
      replacement: "目前免费"
    },
    {
      id: "government-cert",
      pattern: "官方认证",
      severity: "soften",
      reason: "可能暗示政府背书",
      replacement: "平台认证"
    },
    {
      id: "get-rich",
      pattern: "躺着赚钱",
      severity: "block",
      reason: "虚假收益诱导"
    },
    {
      id: "bind-card",
      pattern: "绑定你的银行卡",
      severity: "soften",
      reason: "步骤叙述要指向自己的卡",
      replacement: "绑定自己的银行卡"
    }
  ],
  softenMap: {
    所有银行: "主流银行",
    永久免费: "目前免费",
    官方认证: "平台认证",
    "绑定你的银行卡": "绑定自己的银行卡"
  },
  presenterConstraints: [
    "手机屏幕特写要清晰，不要虚化",
    "禁止以\"客服\"/\"银行工作人员\"身份出镜",
    "禁止展示真实的账号、手机号、验证码"
  ],
  tagBlacklist: ["#躺赚"],
  disclaimerRequired: false
};

export const MOBILE_TUTOR_COMPLIANCE_PROFILE: ComplianceProfile =
  mergeWithWechatPlatform(MOBILE_TUTOR_DOMAIN_INCREMENT);
