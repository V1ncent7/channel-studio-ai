/**
 * Agent Framework — Dependency-Resolved Parallel Orchestrator.
 *
 * Uses Kahn's algorithm for topological sort to determine execution layers.
 * Agents within the same layer (no mutual dependencies) execute in parallel
 * via Promise.allSettled(). Each agent's output is applied to the shared
 * AgentState before the next layer begins.
 */

import type {AgentRegistry} from "./registry";
import type {
  Agent,
  AgentContext,
  AgentExecutionEntry,
  AgentExecutionLog,
  AgentState
} from "./types";

// ── Topological sort ───────────────────────────────────────

type ExecutionLayer = {
  layerIndex: number;
  agentIds: string[];
};

/**
 * Kahn's algorithm: produce execution layers where each layer's agents
 * have all dependencies satisfied by previous layers.
 */
const buildExecutionLayers = (registry: AgentRegistry): ExecutionLayer[] => {
  registry.validate();

  const graph = registry.getDependencyGraph();
  const allIds = registry.getIds();

  const remaining = new Map<string, Set<string>>();
  for (const id of allIds) {
    remaining.set(id, new Set(graph.get(id) ?? []));
  }

  const layers: ExecutionLayer[] = [];
  const processed = new Set<string>();

  while (processed.size < allIds.length) {
    // Find all agents whose remaining dependencies are all processed
    const ready: string[] = [];
    for (const id of allIds) {
      if (processed.has(id)) continue;
      const deps = remaining.get(id)!;
      if ([...deps].every((d) => processed.has(d))) {
        ready.push(id);
      }
    }

    if (ready.length === 0) {
      const unresolved = allIds.filter((id) => !processed.has(id));
      throw new Error(
        `Circular dependency detected among agents: ${unresolved.join(", ")}`
      );
    }

    layers.push({layerIndex: layers.length, agentIds: ready});
    for (const id of ready) {
      processed.add(id);
    }
  }

  return layers;
};

// ── Orchestrator ───────────────────────────────────────────

export class AgentOrchestrator {
  private readonly registry: AgentRegistry;

  constructor(registry: AgentRegistry) {
    this.registry = registry;
  }

  async run(
    ctx: AgentContext,
    initialState: AgentState = {}
  ): Promise<{state: AgentState; executionLog: AgentExecutionLog}> {
    const layers = buildExecutionLayers(this.registry);
    const entries: AgentExecutionEntry[] = [];
    let state = {...initialState};
    const orchestratorStart = Date.now();

    await ctx.trace.log("orchestrator.start", "Starting agent orchestration.", {
      layers: layers.map((l) => ({layer: l.layerIndex, agents: l.agentIds})),
      totalAgents: this.registry.getAll().length
    });

    for (const layer of layers) {
      const layerAgents = layer.agentIds
        .map((id) => this.registry.get(id))
        .filter((agent) => {
          const shouldRun = agent.shouldRun?.(ctx, state) ?? true;
          if (!shouldRun) {
            entries.push({
              agentId: agent.id,
              agentName: agent.name,
              layer: layer.layerIndex,
              startedAt: new Date().toISOString(),
              completedAt: new Date().toISOString(),
              durationMs: 0,
              skipped: true
            });
            ctx.trace.log("orchestrator.skip", `Skipping agent: ${agent.name}`, {
              agentId: agent.id,
              layer: layer.layerIndex
            });
          }
          return shouldRun;
        });

      if (layerAgents.length === 0) continue;

      await ctx.trace.log("orchestrator.layer", `Executing layer ${layer.layerIndex}.`, {
        layer: layer.layerIndex,
        agents: layerAgents.map((a) => a.id),
        parallel: layerAgents.length > 1
      });

      // Execute all agents in this layer in parallel
      const stateSnapshot = state; // Frozen snapshot for parallel reads
      const results = await Promise.allSettled(
        layerAgents.map(async (agent) => {
          const start = Date.now();
          const startedAt = new Date().toISOString();

          try {
            const output = await agent.execute(ctx, stateSnapshot);
            const durationMs = Date.now() - start;
            const completedAt = new Date().toISOString();

            entries.push({
              agentId: agent.id,
              agentName: agent.name,
              layer: layer.layerIndex,
              startedAt,
              completedAt,
              durationMs,
              skipped: false
            });

            await ctx.trace.log("orchestrator.agent.done", `Agent completed: ${agent.name}`, {
              agentId: agent.id,
              durationMs
            });

            return {agent, output};
          } catch (error) {
            const durationMs = Date.now() - start;
            const completedAt = new Date().toISOString();
            const errorMessage = error instanceof Error ? error.message : String(error);

            entries.push({
              agentId: agent.id,
              agentName: agent.name,
              layer: layer.layerIndex,
              startedAt,
              completedAt,
              durationMs,
              skipped: false,
              error: errorMessage
            });

            await ctx.trace.log("orchestrator.agent.error", `Agent failed: ${agent.name}`, {
              agentId: agent.id,
              error: errorMessage
            });

            throw error;
          }
        })
      );

      // Apply successful outputs to state (sequential to avoid races)
      for (const result of results) {
        if (result.status === "fulfilled") {
          const {agent, output} = result.value;
          state = agent.applyToState(state, output);
        }
      }

      // If any agent in the layer failed, log but continue
      // (individual agents handle their own fallbacks)
      const failures = results.filter(
        (r): r is PromiseRejectedResult => r.status === "rejected"
      );
      if (failures.length > 0) {
        await ctx.trace.log("orchestrator.layer.partial", `Layer ${layer.layerIndex} had ${failures.length} failure(s).`, {
          layer: layer.layerIndex,
          failedCount: failures.length
        });
      }
    }

    const totalDurationMs = Date.now() - orchestratorStart;

    const executionLog: AgentExecutionLog = {
      totalLayers: layers.length,
      totalAgents: entries.length,
      totalDurationMs,
      entries
    };

    await ctx.trace.log("orchestrator.done", "Agent orchestration complete.", {
      totalDurationMs,
      layersExecuted: layers.length,
      agentsRun: entries.filter((e) => !e.skipped).length,
      agentsSkipped: entries.filter((e) => e.skipped).length
    });

    return {state, executionLog};
  }
}
