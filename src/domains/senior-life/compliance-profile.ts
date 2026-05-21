import type {ComplianceProfile} from "../types";
import {mergeWithWechatPlatform} from "../../lib/compliance/platform-wechat";

/**
 * Senior-life (银龄生活) — WeChat 医疗资质 增量合规. The platform layer
 * in `src/lib/compliance/platform-wechat.ts` already blocks cross-vertical
 * staples: "100%安全", "绝对不会被骗", "治愈 / 根治 / 治病", "神医 / 偏方 /
 * 药方 / 作为医生", "防癌 / 抗癌 / 降血压 / 降血糖 / 补肾", plus the
 * standard white-coat / hospital-background presenter constraints.
 *
 * This file only declares the ORGAN-SPECIFIC and ROUTINE-SPECIFIC
 * patterns the April 2026 analytics brief found in senior-life output
 * (3 of 19 videos flagged for 器官损伤 / 疗效承诺 variants that are too
 * specific to this vertical to sit in the platform layer).
 */
const SENIOR_LIFE_DOMAIN_INCREMENT: ComplianceProfile = {
  id: "wechat-medical-strict",
  label: "微信视频号 · 医疗资质 严管",
  description:
    "银龄生活垂类增量合规：器官损伤 / 日常养生疗效 / 身体部位预警。叠加 WeChat 平台共性层。",
  rules: [
    // ── 器官损伤声称（命中'疾病原理/诊断'禁区） ──
    {
      id: "organ-damage-liver",
      pattern: "伤肝",
      severity: "block",
      reason: "疾病因果表述",
      replacement: "吃着不舒服"
    },
    {
      id: "organ-damage-kidney",
      pattern: "伤肾",
      severity: "block",
      reason: "疾病因果表述",
      replacement: "身子吃不消"
    },
    {
      id: "organ-damage-stomach",
      pattern: "伤胃",
      severity: "block",
      reason: "疾病因果表述",
      replacement: "胃里不痛快"
    },
    // ── 日常养生疗效暗示 ──
    {
      id: "prevent-dementia",
      pattern: "防痴呆",
      severity: "block",
      reason: "疾病预防承诺",
      replacement: "脑子灵光"
    },
    {
      id: "protect-brain",
      pattern: "护脑",
      severity: "block",
      reason: "疗效暗示",
      replacement: "脑子清醒"
    },
    {
      id: "nourish-liver",
      pattern: "养肝",
      severity: "block",
      reason: "治疗效果承诺",
      replacement: "春天吃得舒坦"
    },
    {
      id: "protect-stomach",
      pattern: "护肠胃",
      severity: "block",
      reason: "疗效承诺",
      replacement: "吃得舒服"
    },
    {
      id: "aid-sleep",
      pattern: "助睡眠",
      severity: "block",
      reason: "疗效承诺",
      replacement: "晚上踏实"
    },
    {
      id: "calcium-absorb",
      pattern: "补钙",
      severity: "soften",
      reason: "保健品功效暗示",
      replacement: "腿脚有劲"
    },
    // ── 疾病治疗（短写变体，不进平台层是因其他 domain 不会用） ──
    {
      id: "lower-pressure-short",
      pattern: "降压",
      severity: "block",
      reason: "疾病治疗 — 不得发布"
    },
    {
      id: "control-glucose-short",
      pattern: "控糖",
      severity: "block",
      reason: "疾病治疗 — 不得发布"
    },
    // ── 急救情形（banner-level 风险） ──
    {
      id: "vascular-warning",
      pattern: "血管危险",
      severity: "block",
      reason: "紧急救治情形",
      replacement: "早起别着急"
    },
    {
      id: "cardiovascular-alert",
      pattern: "心血管警报",
      severity: "block",
      reason: "紧急救治情形",
      replacement: "起床那几分钟要慢"
    },
    {
      id: "treat-allergy",
      pattern: "防过敏",
      severity: "soften",
      reason: "疾病预防暗示",
      replacement: "花粉季少遭罪"
    },
    // ── 医嘱身份弱暗示（软化而非封禁） ──
    {
      id: "per-medical-order",
      pattern: "按医嘱",
      severity: "soften",
      reason: "医疗身份暗示",
      replacement: "按说明书"
    }
  ],
  softenMap: {
    "伤肝": "吃着不舒服",
    "伤肾": "身子吃不消",
    "伤胃": "胃里不痛快",
    "养肝": "春天吃得舒坦",
    "养胃": "胃里暖和",
    "护肠胃": "吃得舒服",
    "助睡眠": "晚上踏实",
    "防痴呆": "脑子灵光",
    "护脑": "脑子清醒",
    "补钙": "腿脚有劲",
    "防过敏": "花粉季少遭罪",
    "血管危险": "早起别着急",
    "心血管警报": "起床那几分钟要慢",
    "按医嘱": "按说明书"
  },
  presenterConstraints: [
    "推荐厨房/客厅/公园/社区等生活场景"
  ],
  tagBlacklist: [
    "#健康养生", "#养生", "#脑梗预防", "#心血管健康", "#高血压",
    "#糖尿病", "#降压", "#控糖", "#护肝", "#防痴呆", "#补钙",
    "#医生提醒", "#医学科普"
  ],
  disclaimerRequired: true,
  disclaimerText: "本视频仅为生活经验分享，不构成医疗建议，具体情况请遵医嘱。"
};

export const SENIOR_LIFE_COMPLIANCE_PROFILE: ComplianceProfile =
  mergeWithWechatPlatform(SENIOR_LIFE_DOMAIN_INCREMENT);
