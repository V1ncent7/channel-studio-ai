/**
 * Agent Framework — Barrel export.
 */

// Core framework
export {AgentRegistry} from "./registry";
export {AgentOrchestrator} from "./orchestrator";
export {createAgentContext, type CreateAgentContextOptions} from "./context";
export {createDefaultPipeline} from "./pipeline";

// Types
export type {
  Agent,
  AgentContext,
  AgentState,
  AgentExecutionEntry,
  AgentExecutionLog
} from "./types";

// Adapters (for custom pipeline construction)
export {characterWorkshopAgent} from "./adapters/character-workshop.adapter";
export {iterativePlanAgent} from "./adapters/iterative-plan.adapter";
export {visualDirectorAgent} from "./adapters/visual-director.adapter";
export {motionBriefAgent} from "./adapters/motion-brief.adapter";
export {assetGenerationAgent} from "./adapters/asset-generation.adapter";
export {qualityGateAgent} from "./adapters/quality-gate.adapter";
export {autonomousResolverAgent} from "./adapters/autonomous-resolver.adapter";
