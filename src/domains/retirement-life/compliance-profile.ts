import type {ComplianceProfile} from "../types";
import {mergeWithWechatPlatform} from "../../lib/compliance/platform-wechat";

/**
 * Retirement-life (退休生活 · 代际温情) — WeChat 情感/生活 增量合规.
 *
 * Platform layer handles medical leakage (治病 / 根治 etc). The domain
 * adds two things the platform doesn't cover:
 *   • 养肝 — an elderly-specific wellness claim that doesn't appear in
 *     non-senior verticals, so it stays in the domain layer rather
 *     than bloat the platform rules.
 *   • 贬低老年群体 framings WeChat explicitly flags for this vertical
 *     ("没用的老人 / 拖累 / 被抛弃") that would be out of scope for,
 *     say, family-cooking.
 */
const RETIREMENT_LIFE_DOMAIN_INCREMENT: ComplianceProfile = {
  id: "wechat-retirement-lite",
  label: "微信视频号 · 退休生活 轻合规",
  description:
    "退休生活垂类增量：银龄养生漂移 + 贬低老年群体的框架。叠加 WeChat 平台共性层。",
  rules: [
    {
      id: "nourish-liver",
      pattern: "养肝",
      severity: "block",
      reason: "疗效暗示（退休生活场景仍视作医疗漂移）"
    },
    {
      id: "useless-elder",
      pattern: "没用的老人",
      severity: "block",
      reason: "歧视老年群体"
    },
    {
      id: "burden-elder",
      pattern: "拖累",
      severity: "soften",
      reason: "负面框架，可能引发不适",
      replacement: "操心"
    },
    {
      id: "abandoned-elder",
      pattern: "被抛弃",
      severity: "soften",
      reason: "负面框架",
      replacement: "有点冷清"
    }
  ],
  softenMap: {
    拖累: "操心",
    被抛弃: "有点冷清"
  },
  presenterConstraints: [
    "禁止药店、诊疗场景",
    "推荐广场、公园、社区活动中心、家中客厅"
  ],
  tagBlacklist: ["#治病", "#养生"],
  disclaimerRequired: false
};

export const RETIREMENT_LIFE_COMPLIANCE_PROFILE: ComplianceProfile =
  mergeWithWechatPlatform(RETIREMENT_LIFE_DOMAIN_INCREMENT);
