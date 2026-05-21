/**
 * Status transition rules for the schedule state machine.
 *
 *   pending → generating → ready → publishing → published
 *                    ↓          ↓          ↓
 *                  failed     failed     failed
 *
 * `failed` is a terminal-ish state but can be retried back to pending.
 * Transitions enforce this graph; anything else throws.
 */
import type {ScheduleStatus} from "./types";

const TRANSITIONS: Record<ScheduleStatus, ReadonlySet<ScheduleStatus>> = {
  pending: new Set<ScheduleStatus>(["generating", "failed"]),
  generating: new Set<ScheduleStatus>(["ready", "failed"]),
  ready: new Set<ScheduleStatus>(["scheduled", "publishing", "failed", "pending"]),
  scheduled: new Set<ScheduleStatus>(["publishing", "pending", "failed"]),
  publishing: new Set<ScheduleStatus>(["published", "failed"]),
  published: new Set<ScheduleStatus>([]), // terminal
  failed: new Set<ScheduleStatus>(["pending"]),
};

export const canTransition = (from: ScheduleStatus, to: ScheduleStatus): boolean => {
  if (from === to) return false;
  return TRANSITIONS[from].has(to);
};

export const assertTransition = (from: ScheduleStatus, to: ScheduleStatus): void => {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid status transition: ${from} → ${to}`);
  }
};

/** Status values that count as "in flight" and should block re-scheduling. */
export const IN_FLIGHT_STATUSES: ReadonlySet<ScheduleStatus> = new Set([
  "generating",
  "ready",
  "scheduled",
  "publishing",
]);

export const isTerminal = (s: ScheduleStatus): boolean => s === "published";
