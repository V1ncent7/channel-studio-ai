/**
 * Agent Framework — Agent Registry.
 *
 * Provides dynamic agent registration, discovery, and dependency graph
 * construction. Agents register themselves with unique IDs, and the
 * registry validates dependency integrity before execution.
 */

import type {Agent} from "./types";

export class AgentRegistry {
  private readonly agents = new Map<string, Agent>();

  register(agent: Agent): this {
    if (this.agents.has(agent.id)) {
      throw new Error(`Agent already registered: ${agent.id}`);
    }
    this.agents.set(agent.id, agent);
    return this;
  }

  get(id: string): Agent {
    const agent = this.agents.get(id);
    if (!agent) {
      throw new Error(`Agent not found: ${id}`);
    }
    return agent;
  }

  has(id: string): boolean {
    return this.agents.has(id);
  }

  getAll(): Agent[] {
    return [...this.agents.values()];
  }

  getIds(): string[] {
    return [...this.agents.keys()];
  }

  /**
   * Validate that all declared dependencies exist in the registry.
   * Throws if any agent references an unregistered dependency.
   */
  validate(): void {
    for (const agent of this.agents.values()) {
      for (const depId of agent.dependencies) {
        if (!this.agents.has(depId)) {
          throw new Error(
            `Agent "${agent.id}" depends on "${depId}" which is not registered.`
          );
        }
      }
    }
  }

  /**
   * Build the full dependency graph: Map<agentId, dependencyIds[]>.
   */
  getDependencyGraph(): Map<string, string[]> {
    const graph = new Map<string, string[]>();
    for (const agent of this.agents.values()) {
      graph.set(agent.id, [...agent.dependencies]);
    }
    return graph;
  }
}
