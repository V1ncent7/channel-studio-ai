import type {ContentPresetSpec} from "../types";
import {ELDER_CONTENT_PRESETS} from "../../lib/elder-content";

/**
 * Re-shape legacy ELDER_CONTENT_PRESETS into the generic
 * ContentPresetSpec type. Values are identical — only the type-level
 * coupling changes. Phase 2 will flip the dependency so
 * src/lib/elder-content.ts reads from this file instead.
 */
export const SENIOR_LIFE_CONTENT_PRESETS: ContentPresetSpec[] =
  ELDER_CONTENT_PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
    description: p.description,
    planningGuide: p.planningGuide,
    visualGuide: p.visualGuide,
    recommendedTopics: [...p.recommendedTopics]
  }));

export const SENIOR_LIFE_DEFAULT_CONTENT_PRESET_ID = "health_habit_explainer";
