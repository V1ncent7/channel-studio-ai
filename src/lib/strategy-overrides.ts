import {readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync} from "node:fs";
import path from "node:path";

const OVERRIDES_PATH = path.resolve("strategy-overrides.json");
const HISTORY_DIR = path.resolve("out", "strategy-history");

export type VisualStyleOverride = {
  imagePromptAnchor?: string;
  imagePromptFormat?: string;
  visualRules?: string;
  copywritingDirectives?: string;
};

export type StrategyOverrides = {
  systemPrompt?: string;
  visualStyles?: Partial<Record<string, VisualStyleOverride>>;
};

/**
 * Loads strategy-overrides.json from the project root at call time (not cached).
 * Returns empty object if the file doesn't exist or is malformed.
 */
export const loadStrategyOverrides = (): StrategyOverrides => {
  if (!existsSync(OVERRIDES_PATH)) return {};
  try {
    return JSON.parse(readFileSync(OVERRIDES_PATH, "utf-8")) as StrategyOverrides;
  } catch {
    return {};
  }
};

/**
 * Returns the overridden system prompt, or undefined if not set.
 */
export const getSystemPromptOverride = (): string | undefined =>
  loadStrategyOverrides().systemPrompt;

/**
 * Returns the visual style overrides for a given style ID, or undefined.
 */
export const getVisualStyleOverride = (styleId: string): VisualStyleOverride | undefined =>
  loadStrategyOverrides().visualStyles?.[styleId];

/**
 * Saves the full overrides object to strategy-overrides.json,
 * and archives the previous version to out/strategy-history/.
 */
export const saveStrategyOverrides = (overrides: StrategyOverrides): void => {
  // Archive previous version before overwriting
  if (existsSync(OVERRIDES_PATH)) {
    try {
      mkdirSync(HISTORY_DIR, {recursive: true});
      const previous = readFileSync(OVERRIDES_PATH, "utf-8");
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      writeFileSync(path.join(HISTORY_DIR, `overrides-${timestamp}.json`), previous, "utf-8");
    } catch {
      // Non-fatal — continue with save
    }
  }
  writeFileSync(OVERRIDES_PATH, JSON.stringify(overrides, null, 2), "utf-8");
};

export type StrategyHistoryEntry = {
  filename: string;
  savedAt: string;
};

/**
 * List strategy override history, newest first.
 */
export const listStrategyHistory = (): StrategyHistoryEntry[] => {
  if (!existsSync(HISTORY_DIR)) return [];

  try {
    return readdirSync(HISTORY_DIR)
      .filter((f) => f.startsWith("overrides-") && f.endsWith(".json"))
      .sort()
      .reverse()
      .map((filename) => {
        const match = filename.match(/overrides-(.+)\.json$/);
        const savedAt = match ? match[1].replace(/-/g, (m, offset: number) => {
          // Restore ISO format: first 2 dashes are date separators, rest are time
          if (offset <= 7) return "-";
          if (offset === 13) return "T";
          if (offset === 16 || offset === 19) return ":";
          return ".";
        }) : filename;
        return {filename, savedAt};
      });
  } catch {
    return [];
  }
};

/**
 * Load a specific historical strategy override by filename.
 */
export const loadStrategyHistoryEntry = (filename: string): StrategyOverrides | null => {
  const safeName = path.basename(filename);
  const filePath = path.join(HISTORY_DIR, safeName);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as StrategyOverrides;
  } catch {
    return null;
  }
};
