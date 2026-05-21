import type {ComplianceProfile} from "../types";
import {mergeWithWechatPlatform} from "../../lib/compliance/platform-wechat";

/**
 * Anti-scam (反诈防骗) — WeChat 反诈 增量合规.
 *
 * Platform layer already blocks the absolute-phrasing staples
 * ("100%安全 / 绝对不会被骗"). This file guards the three failure
 * modes specific to reverse-scam content:
 *   1. Naming real brands / platforms as scammers (defamation risk)
 *   2. Teaching scam techniques step-by-step
 *   3. Age-discriminatory framing of victims ("老糊涂" / "傻子才信")
 */
const ANTI_SCAM_DOMAIN_INCREMENT: ComplianceProfile = {
  id: "wechat-antiscam-safety",
  label: "微信视频号 · 反诈防骗 合规",
  description:
    "反诈防骗垂类增量：贬低受害者、作案教学、指名品牌。叠加 WeChat 平台共性层。",
  rules: [
    {
      id: "call-elder-stupid",
      pattern: "老糊涂",
      severity: "block",
      reason: "贬低老年群体"
    },
    {
      id: "call-victim-dumb",
      pattern: "傻子才信",
      severity: "block",
      reason: "贬低受害者"
    },
    {
      id: "step-by-step-scam",
      pattern: "手把手教你怎么骗",
      severity: "block",
      reason: "作案教学禁令"
    },
    {
      id: "bank-of-X-scam",
      pattern: /某银行|某某银行|XX银行/.source,
      severity: "soften",
      reason: "具体指名容易构成名誉指控",
      replacement: "正规金融机构"
    }
  ],
  softenMap: {
    某银行: "正规金融机构",
    某某银行: "正规金融机构",
    XX银行: "正规金融机构"
  },
  presenterConstraints: [
    "禁止以'公安局/反诈中心官方'身份出镜",
    "推荐以'做过相关工作'/'见过家人被骗'的第一人称"
  ],
  tagBlacklist: ["#100%防骗", "#绝对识别", "#一眼识破"],
  disclaimerRequired: true,
  disclaimerText: "本视频基于公开信息整理分享，遇实际情况请拨打 96110 反诈专线。"
};

export const ANTI_SCAM_COMPLIANCE_PROFILE: ComplianceProfile =
  mergeWithWechatPlatform(ANTI_SCAM_DOMAIN_INCREMENT);
