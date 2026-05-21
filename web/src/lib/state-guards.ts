/**
 * Enum-whitelist guards for state ids and domain ids (AMENDMENTS R3).
 *
 * Why this exists:
 *   The SPA writes `state` and `domain` straight into `data-*` attributes
 *   (`<article data-state="${state}" data-domain="${domain}">`). Even with
 *   `escapeAttr`, an attacker-controlled string can still BE a valid CSS
 *   selector target — e.g. injecting an unexpected `data-state="*"` could
 *   match unintended `[data-state="..."] { ... }` rules and break visual
 *   semantics. R3 mandates that any value going into a structurally-meaningful
 *   attribute first passes through an enum whitelist.
 *
 * Public API:
 *   - `isValidState(v)` / `isValidDomain(v)` — pure type guards. Use when
 *     the caller wants to reject invalid inputs explicitly (e.g. early in
 *     a parser).
 *   - `safeState(v)` / `safeDomain(v)` — coercing variants. Return the
 *     value unchanged if valid, or a hardcoded safe default otherwise.
 *     Use these in render-path code where the alternative is throwing
 *     and breaking the whole page over one bad row.
 *
 * Trade-offs:
 *   `safeDomain` falls back to `senior-life` (the legacy default) rather
 *   than `__all__` (which would visually flatten domain pills to grey).
 *   This matches the backend's compatibility behaviour for legacy rows
 *   without an explicit `metadata.domainId`.
 */

import type {DomainId, StateId} from "../types/index";

const VALID_STATES: ReadonlySet<StateId> = new Set<StateId>([
  "pending",
  "queued",
  "running",
  "plan_ready",
  "review_ready",
  "succeeded",
  "failed",
  "cancelled",
  "generating",
  "ready",
  "scheduled",
  "publishing",
  "published"
]);

const VALID_DOMAINS: ReadonlySet<DomainId> = new Set<DomainId>([
  "senior-life",
  "family-cooking",
  "retirement-life",
  "mobile-tutor",
  "anti-scam",
  "__all__"
]);

/** Type guard: does this unknown value match the StateId enum? */
export const isValidState = (v: unknown): v is StateId =>
  typeof v === "string" && VALID_STATES.has(v as StateId);

/** Type guard: does this unknown value match the DomainId enum? */
export const isValidDomain = (v: unknown): v is DomainId =>
  typeof v === "string" && VALID_DOMAINS.has(v as DomainId);

/**
 * Coerce-or-fallback. Returns the value when valid, or the legacy default
 * `"pending"` otherwise. Use in render code paths where we'd rather show
 * the canonical "in queue" state than crash over a malformed row.
 */
export const safeState = (v: unknown): StateId => (isValidState(v) ? v : "pending");

/**
 * Coerce-or-fallback. Returns the value when valid, or the legacy default
 * `"senior-life"` otherwise. See module docstring for the rationale on
 * choosing senior-life over __all__.
 */
export const safeDomain = (v: unknown): DomainId => (isValidDomain(v) ? v : "senior-life");
