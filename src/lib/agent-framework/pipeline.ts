/**
 * Agent Framework — Default Pipeline Configuration.
 *
 * Registers all 7 agent adapters into a registry, producing the
 * standard video generation pipeline with dependency graph:
 *
 *   Layer 0: character-workshop
 *   Layer 1: iterative-plan        (depends on character-workshop)
 *   Layer 2: visual-director        (depends on iterative-plan)  ← parallel
 *            motion-brief           (depends on iterative-plan)  ← parallel
 *   Layer 3: asset-generation       (depends on visual-director, motion-brief)
 *   Layer 4: quality-gate           (depends on asset-generation)
 *   Layer 5: autonomous-resolver    (depends on quality-gate)
 */

import {AgentRegistry} from "./registry";
import {characterWorkshopAgent} from "./adapters/character-workshop.adapter";
import {iterativePlanAgent} from "./adapters/iterative-plan.adapter";
import {visualDirectorAgent} from "./adapters/visual-director.adapter";
import {motionBriefAgent} from "./adapters/motion-brief.adapter";
import {assetGenerationAgent} from "./adapters/asset-generation.adapter";
import {qualityGateAgent} from "./adapters/quality-gate.adapter";
import {autonomousResolverAgent} from "./adapters/autonomous-resolver.adapter";

/**
 * Create a registry pre-loaded with all default pipeline agents.
 */
export const createDefaultPipeline = (): AgentRegistry => {
  const registry = new AgentRegistry();

  registry
    .register(characterWorkshopAgent)
    .register(iterativePlanAgent)
    .register(visualDirectorAgent)
    .register(motionBriefAgent)
    .register(assetGenerationAgent)
    .register(qualityGateAgent)
    .register(autonomousResolverAgent);

  registry.validate();
  return registry;
};
