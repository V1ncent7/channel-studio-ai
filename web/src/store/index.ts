/**
 * Store barrel — re-exports every atom / map / computed in one place
 * so callsites can `import {$entries, $jobs, $columns} from
 * "../../store"` without juggling per-file imports.
 *
 * Store classification (PM contract — the `bus factor` rule the team
 * agreed on at S1 review):
 *
 *   1. Server truth — replicates an authoritative server table.
 *      Mutated by the SSE bus, the API client, or a domain-switch
 *      callback. Components READ ONLY.
 *      → entries, jobs, jobLogs, topics, domainCatalog, stats
 *
 *   2. URL state — fully derivable from / writable to the URL.
 *      Mutations go through the router (or a router-aware setter)
 *      so popstate works.
 *      → activeDomain, drawer
 *
 *   3. Ephemeral UI state — exists only because the user is looking
 *      at the page right now. Component-local `this.state` is the
 *      first choice; a store is only justified when MULTIPLE unrelated
 *      components need to subscribe.
 *      → sseState
 *
 * Forbidden in stores:
 *   - "mouse currently hovering over card-X" — that's a single component's
 *     concern, not store-worthy.
 *   - "scroll position of column 3" — same.
 *   - Anything that would force the store to re-emit at frame rate.
 *
 * If you find yourself reaching for a store for one of those, push
 * back: it's a `this.state` / `dataset` mutation in the owning component.
 */

export {
  $activeDomain,
  $domainCatalog,
  $capability,
  ACTIVE_DOMAIN_STORAGE_KEY,
  readPersistedActiveDomain,
  setActiveDomain
} from "./domain";

export {$entries, replaceEntries} from "./entries";
export {$jobs, $jobLogs, JOB_LOG_CAP, replaceJobs, appendJobLog} from "./jobs";
export type {JobLogEntry} from "./jobs";

export {$topics, replaceTopics} from "./topics";
export {
  $columns,
  $columnTotals,
  buildColumns,
  EMPTY_COLUMN_SNAPSHOT
} from "./columns";

export {$sseState} from "./sse";
export {$drawer} from "./drawer";
export {$stats} from "./stats";
