import type {ComplianceProfile} from "../types";
import {mergeWithWechatPlatform} from "../../lib/compliance/platform-wechat";

/**
 * Family-cooking (家常菜 · 买菜厨房) — WeChat 家常内容 增量合规.
 *
 * The platform layer already hard-blocks the disease / treatment claims
 * creators instinctively reach for when pitching a health-angle recipe
 * ("这道菜降血压 / 抗癌 / 补肾"). This increment adds the softer
 * functional-food language that the platform tolerates in light food
 * content but that still leaks toward medical claims if left unchecked.
 */
const FAMILY_COOKING_DOMAIN_INCREMENT: ComplianceProfile = {
  id: "wechat-food-basic",
  label: "微信视频号 · 家常菜常识合规",
  description:
    "家常菜垂类增量：功能性食品暗示与中医疗效语，软化为风味/体感表达。叠加 WeChat 平台共性层。",
  rules: [
    {
      id: "detox",
      pattern: "排毒",
      severity: "soften",
      reason: "疗效暗示",
      replacement: "吃着轻快"
    },
    {
      id: "nourish-qi",
      pattern: "补气血",
      severity: "soften",
      reason: "中医疗效暗示",
      replacement: "吃完舒服"
    },
    {
      id: "immunity",
      pattern: "增强免疫力",
      severity: "soften",
      reason: "功能性食品声称",
      replacement: "身子更硬朗"
    },
    {
      id: "miracle-food",
      pattern: "神奇食物",
      severity: "soften",
      reason: "夸大宣传",
      replacement: "好东西"
    }
  ],
  softenMap: {
    排毒: "吃着轻快",
    补气血: "吃完舒服",
    增强免疫力: "身子更硬朗",
    神奇食物: "好东西"
  },
  presenterConstraints: [
    "允许厨房、菜市场、餐桌、小超市、阳台种菜"
  ],
  tagBlacklist: [
    "#神奇食物", "#食疗治病"
  ],
  disclaimerRequired: false
};

export const FAMILY_COOKING_COMPLIANCE_PROFILE: ComplianceProfile =
  mergeWithWechatPlatform(FAMILY_COOKING_DOMAIN_INCREMENT);
