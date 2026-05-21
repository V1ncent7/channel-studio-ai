/**
 * Shared types for the schedule/distribution layer.
 */

export type TopicSource = "manual" | "ai-suggested" | "redo-from-data";
export type TopicTier = "S" | "A" | "B" | "C";

export type ScheduleStatus =
  | "pending"
  | "generating"
  | "ready"
  | "scheduled"   // approved in review, awaiting publish window
  | "publishing"
  | "published"
  | "failed";

export type TimeSlot = "morning" | "noon" | "evening" | "custom";

export interface Topic {
  id: string;
  idea: string;
  source: TopicSource;
  tier: TopicTier | null;
  priority: number;
  metadata: Record<string, unknown> | null;
  consumedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleEntry {
  id: string;
  topicId: string;
  idea: string;
  scheduledAt: string;
  timeslot: TimeSlot | null;
  status: ScheduleStatus;
  runId: string | null;
  bundleDir: string | null;
  feedId: string | null;
  wechatTitle: string | null;
  publishedAt: string | null;
  failureReason: string | null;
  /** A2: how many times this entry has been retried after failure (0 on first try). */
  retryCount: number;
  /** A2: ISO timestamp of the next allowed retry attempt (null when not scheduled for retry). */
  nextRetryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StateLogEntry {
  id: number;
  entryId: string;
  fromStatus: ScheduleStatus | null;
  toStatus: ScheduleStatus;
  reason: string | null;
  at: string;
}

export interface CreateTopicInput {
  idea: string;
  source: TopicSource;
  tier?: TopicTier | null;
  priority?: number;
  metadata?: Record<string, unknown> | null;
}

export interface CreateScheduleEntryInput {
  topicId: string;
  idea: string;
  scheduledAt: string;
  timeslot?: TimeSlot | null;
}
