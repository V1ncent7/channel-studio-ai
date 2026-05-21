# Followup — Embed ProgressSkeleton in SplitDrawer header

> Owner: S3 sprint (SplitDrawer agent)
> Produced by: S5 sprint (ProgressSkeleton agent), 2026-05-14
> Status: pending — SplitDrawer.ts had landed at S5 time but its
> `SplitDrawerHeader` does not yet expose `runId`. S5 did NOT modify
> SplitDrawer.ts to avoid clashing with the in-flight S3 work.

## Context

S5 delivered `ProgressSkeleton` under
`web/src/components/progress-skeleton/`. It is already wired into
`KanCard` for cards in `running` / `generating` / `queued` /
`plan_ready` states (dot-only horizontal strip, `showLabels: false`).

The component is also intended to live in the SplitDrawer header so
the user can see live AI-generation progress while the drawer is
open. Because SplitDrawer was a parallel S3 deliverable, S5 did NOT
modify `web/src/components/drawer/SplitDrawer.ts`. This file
captures the integration instructions for whoever finishes S3.

## Integration snippet

In `SplitDrawer.render()`, AFTER the header element is created and
BEFORE the body, mount a full-label horizontal skeleton bound to the
drawer's current entry's `runId`:

```ts
import {ProgressSkeleton} from "../progress-skeleton/ProgressSkeleton";

// inside render(), after the header markup is laid down …
const runId = this.resolveRunIdForEntry(this.props.entryId);
// runId may be null for unrun topics — render nothing in that case.
if (runId) {
  const skeletonHost = this.el.querySelector<HTMLElement>(
    "[data-slot='drawer-skeleton']"
  );
  if (skeletonHost) {
    new ProgressSkeleton(skeletonHost, {
      runId,
      layout: "horizontal",
      showLabels: true
    });
  }
}
```

And in the header HTML, reserve a slot:

```html
<header class="split-drawer__header">
  <!-- title / close button / tabs … -->
  <div class="split-drawer__skeleton" data-slot="drawer-skeleton"></div>
</header>
```

## Props recap

```ts
interface ProgressSkeletonProps {
  runId: string;                          // mandatory; binds to $jobs/$jobLogs
  layout?: "horizontal" | "vertical";     // default "horizontal"
  showLabels?: boolean;                   // default true
}
```

- For SplitDrawer header use `showLabels: true` (full label + lastEventText).
- For dense KanCard inline use (already done in S5) use `showLabels: false`.
- For audit / drawer compliance tab use `layout: "vertical"` if you want
  per-node error hint stacking.

## Lifecycle notes

- ProgressSkeleton subscribes to `$jobs` and `$jobLogs` via nanostores
  `listen`, so it auto-repaints on every SSE patch.
- `destroy()` drains the store subscriptions before delegating to the
  base class — SplitDrawer must call `skeleton.destroy()` when the
  drawer closes or the entryId switches.

## Test coverage

`ProgressSkeleton.test.ts` covers all 5 node-state combinations,
listener cleanup, vertical layout, and XSS defence. No additional
tests are needed for the SplitDrawer integration beyond what S3
already provides for the drawer container itself.

## Why this was deferred

S5 was instructed to NOT modify SplitDrawer because S3 is the owner
of that file and parallel edits would race. When S3 lands, simply
follow the snippet above. The total integration is ~10 lines and
should not require any changes to ProgressSkeleton itself.
