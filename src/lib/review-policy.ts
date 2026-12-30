import {buildPresenterOverlay} from "./presenter-presets";
import {assessWechatVideoChannelFit} from "./wechat-video-channel";
import {assessHealthCompliance} from "./health-content-compliance";
import {validateGoldenScriptFormula} from "./golden-script-formula";
import {inferContentType} from "./content-type-classifier";
import type {VideoDraft, VideoPlan} from "../types";
import type {DomainProfile} from "../domains/types";
import {hasDomain, listDomains, resolveDomainProfile} from "../domains";
import {validatePlan} from "./compliance/engine";
import {scanDomainDrift} from "./compliance/domain-drift";
import {aggregateComplianceDeltas} from "./compliance/delta-aggregator";

/** Resolve the domain profile from a draft's stamped `domainId`. Returns
 *  undefined when the draft pre-dates Channel Studio or the id is stale. */
const lookupDomainFromDraft = (draft: VideoDraft): DomainProfile | undefined => {
  const id = (draft as VideoDraft & {domainId?: string}).domainId;
  if (!id || !hasDomain(id)) return undefined;
  return resolveDomainProfile(id);
};

const clampUniqueOrdered = (sceneIds: string[], orderedSceneIds: string[], maxCount = 4): string[] => {
  const selected = new Set(sceneIds);
  return orderedSceneIds.filter((sceneId) => selected.has(sceneId)).slice(0, maxCount);
};

export const withDefaultPresenterOverlay = (plan: VideoPlan, domain?: DomainProfile): VideoPlan => {
  // Domain can opt out of the presenter overlay entirely (e.g.
  // retirement-life first-person narratives).
  if (domain?.assetStylePack.presenterOverlayMode === "none") {
    const {presenterOverlay: _drop, ...rest} = plan as VideoPlan & {presenterOverlay?: unknown};
    return rest as VideoPlan;
  }
  if (plan.presenterOverlay?.enabled) {
    return plan;
  }

  return {
    ...plan,
    presenterOverlay: buildPresenterOverlay()
  };
};

export const withPresenterPresetOverlay = (draft: VideoDraft, domain?: DomainProfile): VideoDraft => {
  if (domain?.assetStylePack.presenterOverlayMode === "none") {
    const {presenterOverlay: _drop, ...planRest} = draft.plan as VideoPlan & {presenterOverlay?: unknown};
    return {
      ...draft,
      plan: planRest as VideoPlan
    };
  }
  return {
    ...draft,
    plan: {
      ...draft.plan,
      presenterOverlay: buildPresenterOverlay(draft.presenterPresetId)
    }
  };
};

export const getKeyNodeSceneIds = (draft: VideoDraft): string[] => {
  const orderedSceneIds = draft.plan.scenes.map((scene) => scene.id);
  const firstSceneId = orderedSceneIds[0];
  const lastSceneId = orderedSceneIds.at(-1);
  const highRiskIds = draft.sceneReviews
    .filter((review) => review.consistency.riskLevel === "high" || review.assetSyncState === "stale")
    .map((review) => review.sceneId);
  const lowestScoreSceneId = [...draft.sceneReviews].sort(
    (left, right) => left.consistency.score - right.consistency.score
  )[0]?.sceneId;
  const firstVideoSceneId = draft.plan.scenes.find((scene) => scene.videoSrc)?.id;
  const mediumRiskSceneId = draft.sceneReviews.find((review) => review.consistency.riskLevel === "medium")?.sceneId;

  return clampUniqueOrdered(
    [firstSceneId, firstVideoSceneId, ...highRiskIds, lowestScoreSceneId, mediumRiskSceneId, lastSceneId].filter(
      Boolean
    ) as string[],
    orderedSceneIds
  );
};

/** Failed bulk generation can leave a placeholder with an ID but empty media paths. */
export const hasMissingSceneAssets = (draft: VideoDraft): boolean => {
  if (!draft.generateAssets) return false;
  const assets = new Map(draft.manifest?.assets.map(asset => [asset.sceneId, asset]));
  const reviews = new Map(draft.sceneReviews.map(review => [review.sceneId, review]));
  return draft.plan.scenes.some(scene => {
    const asset = assets.get(scene.id);
    const review = reviews.get(scene.id);
    return !asset?.audioSrc || !asset.imageSrc || !review || review.assetSyncState === "missing";
  });
};

export const getAutoApprovalDecision = (draft: VideoDraft): {eligible: boolean; reason: string} => {
  if (draft.domainCompliance?.passed === false) {
    return {eligible: false, reason: "当前文案未通过领域合规检查，请修改后重试。"};
  }
  if (hasMissingSceneAssets(draft)) {
    return {eligible: false, reason: "有场景缺少素材生成记录，请先核对素材。"};
  }
  const staleCount = draft.sceneReviews.filter((review) => review.assetSyncState === "stale").length;
  const highRiskCount = draft.sceneReviews.filter((review) => review.consistency.riskLevel === "high").length;
  const mediumRiskCount = draft.sceneReviews.filter((review) => review.consistency.riskLevel === "medium").length;
  const averageScore =
    draft.sceneReviews.reduce((total, review) => total + review.consistency.score, 0) /
    Math.max(draft.sceneReviews.length, 1);

  if (staleCount > 0) {
    return {
      eligible: false,
      reason: "有场景已修改但素材还没同步。"
    };
  }

  if (highRiskCount > 0) {
    return {
      eligible: false,
      reason: "存在高风险场景，需要人工看一下关键节点。"
    };
  }

  if (mediumRiskCount > 1) {
    return {
      eligible: false,
      reason: "中风险场景较多，建议只看系统挑出的关键节点。"
    };
  }

  if (averageScore < 82) {
    return {
      eligible: false,
      reason: "整体一致性分还不够稳，建议人工复核关键节点。"
    };
  }

  if (draft.platformFit.score < 84) {
    return {
      eligible: false,
      reason: "微信视频号适配度还不够高，建议先看关键节点和 CTA。"
    };
  }

  if (draft.healthCompliance?.autoPublishBlocked) {
    return {
      eligible: false,
      reason: "健康内容合规检查未通过，存在违规风险，请人工复核。"
    };
  }

  if (draft.goldenScriptReport && !draft.goldenScriptReport.passed) {
    return {
      eligible: false,
      reason: `黄金脚本公式检查未全部通过：${draft.goldenScriptReport.summary}`
    };
  }

  return {
    eligible: true,
    reason: "当前场景风险较低，系统可以自动渲染成片。"
  };
};

/** Recheck the current revision without silently rewriting an operator's edits. */
export const reviewDomainText = (draft: VideoDraft, domain = lookupDomainFromDraft(draft)) => {
  if (!domain) return draft.domainCompliance;
  return validatePlan(draft.plan, domain.complianceProfile, domain.id);
};

const refreshDomainReports = (draft: VideoDraft, domain?: DomainProfile): VideoDraft => {
  if (!domain) return draft;
  const domainCompliance = validatePlan(draft.plan, domain.complianceProfile, domain.id);
  const domainDrift = scanDomainDrift(draft.plan, domain, listDomains());
  return {
    ...draft,
    domainCompliance,
    domainDrift,
    complianceDeltas: aggregateComplianceDeltas(domainCompliance, domainDrift, draft.plan)
  };
};

export const applyDraftReviewPolicy = (draft: VideoDraft, domain?: DomainProfile): VideoDraft => {
  // Domain can be passed explicitly or looked up from the draft's own
  // `domainId`. This lets downstream mutators (scene edit / autonomous
  // resolver) preserve the domain's presenter-overlay policy without
  // every caller remembering to thread `domain` through.
  const effectiveDomain = domain ?? lookupDomainFromDraft(draft);
  const withPresenter = withPresenterPresetOverlay({
    ...draft,
    plan: withDefaultPresenterOverlay(draft.plan, effectiveDomain)
  }, effectiveDomain);
  const platformFit = assessWechatVideoChannelFit(withPresenter);
  const healthCompliance = assessHealthCompliance(withPresenter.plan, withPresenter.contentPresetId);
  const contentType = draft.contentType ?? inferContentType(draft.idea);
  const goldenScriptReport = validateGoldenScriptFormula(withPresenter.plan, contentType);

  const withReports = {
    ...refreshDomainReports(withPresenter, effectiveDomain),
    platformFit,
    healthCompliance,
    goldenScriptReport,
    contentType
  };
  const autoApproval = getAutoApprovalDecision(withReports);

  return {
    ...withReports,
    keyNodeSceneIds: getKeyNodeSceneIds(withReports),
    autoApprovalEligible: autoApproval.eligible,
    autoApprovalReason: autoApproval.reason
  };
};
