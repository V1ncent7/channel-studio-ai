/**
 * Agent Framework — Core type definitions.
 *
 * Defines the universal Agent interface, shared AgentContext, and AgentState
 * that all pipeline agents conform to. Based on the CC_Test Agent Coding
 * framework principles: role-based expertise, artifact passing, and
 * dependency-resolved orchestration.
 */

import type {CharacterBible} from "../character-workshop";
import type {PlanQualityAssessment} from "../iterative-plan-agent";
import type {MotionBrief} from "../motion-brief";
import type {NarrativeContinuityReport} from "../narrative-continuity";
import type {ScriptProvider} from "../openai";
import type {AssetQualityReport} from "../quality-gate";
import type {TraceWriter} from "../trace";
import type {VisualDirective} from "../visual-director";
import type {
  AssetManifest,
  RenderFormat,
  SceneReview,
  VideoDraft,
  VideoPlan,
  VisualStyle,
  PlatformFitReport
} from "../../types";

// ── Shared pipeline state ──────────────────────────────────

export type AgentState = {
  plan?: VideoPlan;
  manifest?: AssetManifest;
  characterBible?: CharacterBible;
  visualDirectives?: VisualDirective[];
  narrativeReport?: NarrativeContinuityReport;
  motionBriefs?: MotionBrief[];
  planIterations?: PlanQualityAssessment[];
  assetQualityReport?: AssetQualityReport;
  sceneReviews?: SceneReview[];
  autoApprovalEligible?: boolean;
  autoApprovalReason?: string;
  platformFit?: PlatformFitReport;
};

// ── Centralized context ────────────────────────────────────

export type AgentContext = {
  readonly idea: string;
  readonly format: RenderFormat;
  readonly provider: ScriptProvider;
  readonly qualityMode: "fast" | "pro";
  readonly contentPresetId: string;
  readonly topicTemplateId: string;
  readonly presenterPresetId: string;
  readonly voicePresetId: string;
  readonly visualStyle?: VisualStyle;
  readonly enableVideo: boolean;
  readonly videoSceneLimit: number;
  readonly generateAssets: boolean;
  readonly assetOutputDir?: string;
  readonly trace: TraceWriter;
  readonly onProgress?: (message: string) => Promise<void>;
  /** Channel Studio — resolved DomainProfile for this run.
   *  ALWAYS set (createAgentContext resolves to senior-life as fallback).
   *  Downstream agents must treat this as the single source of truth for
   *  domain-scoped behaviour (compliance, hook/CTA palette, character
   *  archetype, asset style). No `domain?:` optional paths downstream —
   *  the optional shape was the root cause of multiple production bugs
   *  where domain-specific IDs hit legacy senior-life enums. */
  readonly domain: import("../../domains/types").DomainProfile;
};

// ── Agent interface ────────────────────────────────────────

export interface Agent<TOutput = unknown> {
  /** Unique identifier, used for dependency resolution */
  readonly id: string;
  /** Human-readable name (Chinese) */
  readonly name: string;
  /** Brief description of what this agent does */
  readonly description: string;
  /** IDs of agents that must complete before this one runs */
  readonly dependencies: string[];

  /**
   * Optional guard — return false to skip this agent.
   * Defaults to true if not implemented.
   */
  shouldRun?(ctx: AgentContext, state: AgentState): boolean;

  /** Execute the agent's core logic */
  execute(ctx: AgentContext, state: AgentState): Promise<TOutput>;

  /** Merge the agent's output into the shared pipeline state */
  applyToState(state: AgentState, output: TOutput): AgentState;
}

// ── Execution log ──────────────────────────────────────────

export type AgentExecutionEntry = {
  agentId: string;
  agentName: string;
  layer: number;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  skipped: boolean;
  error?: string;
};

export type AgentExecutionLog = {
  totalLayers: number;
  totalAgents: number;
  totalDurationMs: number;
  entries: AgentExecutionEntry[];
};
