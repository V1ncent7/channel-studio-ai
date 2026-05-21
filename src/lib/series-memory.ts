/**
 * Series Memory — cross-video character and topic continuity.
 *
 * Stores a persistent record of characters, topics, visual choices,
 * and narrative arcs across videos in a series. This allows the LLM
 * to maintain consistency when generating sequential episodes.
 *
 * Storage: `out/series-memory/{seriesSlug}.json`
 */

import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import type {VideoPlan, VisualStyle} from "../types";
import type {CharacterBible} from "./character-workshop";

// ── Types ───────────────────────────────────────────────────

export type SeriesCharacter = {
  name: string;
  description: string;
  consistencyAnchor: string;
  firstAppearance: number;
};

export type SeriesEpisode = {
  episodeNumber: number;
  title: string;
  topic: string;
  createdAt: string;
  planSummary: string;
};

export type SeriesMemory = {
  seriesId: string;
  seriesName: string;
  visualStyle: VisualStyle;
  characters: SeriesCharacter[];
  episodes: SeriesEpisode[];
  recurringThemes: string[];
  voicePresetId: string;
  contentPresetId: string;
  topicTemplateId: string;
  lastUpdated: string;
};

// ── Storage ─────────────────────────────────────────────────

const MEMORY_DIR = path.resolve("out", "series-memory");

const slugify = (name: string): string =>
  name.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "_").replace(/_+/g, "_").slice(0, 60);

const getMemoryPath = (seriesId: string): string =>
  path.join(MEMORY_DIR, `${slugify(seriesId)}.json`);

// ── Public API ──────────────────────────────────────────────

export const loadSeriesMemory = (seriesId: string): SeriesMemory | null => {
  const filePath = getMemoryPath(seriesId);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as SeriesMemory;
  } catch {
    return null;
  }
};

export const saveSeriesMemory = (memory: SeriesMemory): void => {
  mkdirSync(MEMORY_DIR, {recursive: true});
  memory.lastUpdated = new Date().toISOString();
  writeFileSync(getMemoryPath(memory.seriesId), JSON.stringify(memory, null, 2), "utf-8");
};

export const createSeriesMemory = (opts: {
  seriesId: string;
  seriesName: string;
  visualStyle: VisualStyle;
  voicePresetId: string;
  contentPresetId: string;
  topicTemplateId: string;
}): SeriesMemory => ({
  ...opts,
  characters: [],
  episodes: [],
  recurringThemes: [],
  lastUpdated: new Date().toISOString()
});

/**
 * Record a new episode into series memory after video generation.
 */
export const recordEpisode = (
  memory: SeriesMemory,
  plan: VideoPlan,
  characterBible?: CharacterBible
): SeriesMemory => {
  const episodeNumber = memory.episodes.length + 1;

  const episode: SeriesEpisode = {
    episodeNumber,
    title: plan.title,
    topic: plan.scenes.map((s) => s.title).join(" → "),
    createdAt: new Date().toISOString(),
    planSummary: `${plan.hook} | ${plan.callToAction}`
  };

  const updatedEpisodes = [...memory.episodes, episode];

  // Extract new characters from character bible
  const updatedCharacters = [...memory.characters];
  if (characterBible && !updatedCharacters.some((c) => c.consistencyAnchor === characterBible.consistencyAnchor)) {
    const pc = characterBible.primaryCharacter;
    updatedCharacters.push({
      name: `${pc.gender}${pc.ageRange}`,
      description: `${pc.appearance}，${pc.clothing}`,
      consistencyAnchor: characterBible.consistencyAnchor,
      firstAppearance: episodeNumber
    });
  }

  // Extract recurring themes from scene titles
  const newThemes = plan.scenes
    .map((s) => s.title)
    .filter((t) => !memory.recurringThemes.includes(t));
  const updatedThemes = [...new Set([...memory.recurringThemes, ...newThemes])].slice(0, 20);

  return {
    ...memory,
    characters: updatedCharacters,
    episodes: updatedEpisodes,
    recurringThemes: updatedThemes,
    lastUpdated: new Date().toISOString()
  };
};

/**
 * Build a continuity brief for the LLM prompt so it can
 * maintain consistency with previous episodes.
 */
export const buildSeriesContinuityBrief = (memory: SeriesMemory): string => {
  if (memory.episodes.length === 0) {
    return `This is Episode 1 of the series "${memory.seriesName}". Establish the series tone and characters.`;
  }

  const parts = [
    `SERIES CONTINUITY — "${memory.seriesName}" (Episode ${memory.episodes.length + 1})`,
    ""
  ];

  if (memory.characters.length > 0) {
    parts.push("Recurring characters (MUST maintain visual consistency):");
    for (const char of memory.characters) {
      parts.push(`- ${char.name}: ${char.consistencyAnchor}`);
    }
    parts.push("");
  }

  const recentEpisodes = memory.episodes.slice(-3);
  parts.push("Recent episodes (for topic continuity — avoid repetition):");
  for (const ep of recentEpisodes) {
    parts.push(`- Ep${ep.episodeNumber}: ${ep.title}`);
  }
  parts.push("");

  if (memory.recurringThemes.length > 0) {
    parts.push(`Series themes: ${memory.recurringThemes.slice(-8).join("、")}`);
  }

  parts.push("", "Build on the series arc — reference previous episodes where natural, but each episode must stand alone.");

  return parts.join("\n");
};

/**
 * List all series stored in memory.
 */
export const listAllSeries = (): Array<{seriesId: string; seriesName: string; episodeCount: number; lastUpdated: string}> => {
  if (!existsSync(MEMORY_DIR)) return [];
  try {
    const {readdirSync} = require("node:fs") as typeof import("node:fs");
    return readdirSync(MEMORY_DIR)
      .filter((f: string) => f.endsWith(".json"))
      .map((f: string) => {
        const raw = readFileSync(path.join(MEMORY_DIR, f), "utf-8");
        const mem = JSON.parse(raw) as SeriesMemory;
        return {
          seriesId: mem.seriesId,
          seriesName: mem.seriesName,
          episodeCount: mem.episodes.length,
          lastUpdated: mem.lastUpdated
        };
      })
      .sort((a: {lastUpdated: string}, b: {lastUpdated: string}) => b.lastUpdated.localeCompare(a.lastUpdated));
  } catch {
    return [];
  }
};
