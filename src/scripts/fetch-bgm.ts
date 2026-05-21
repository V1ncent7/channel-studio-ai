/**
 * Fetch curated BGM tracks from Pixabay Music API.
 *
 * Downloads gentle, calm Chinese/Asian instrumental tracks to public/bgm/.
 * These are automatically preferred over procedural BGM by getOrGenerateBackgroundMusic().
 *
 * Usage:
 *   PIXABAY_MUSIC_API_KEY=your_key npx tsx src/scripts/fetch-bgm.ts
 *
 * Or set PIXABAY_MUSIC_API_KEY in .env, then:
 *   npm run fetch-bgm
 */

import "dotenv/config";
import {existsSync, createWriteStream} from "node:fs";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import {pipeline} from "node:stream/promises";
import {Readable} from "node:stream";

const BGM_DIR = path.resolve("public", "bgm");
const API_KEY = process.env.PIXABAY_MUSIC_API_KEY;

type PixabayMusicHit = {
  id: number;
  title: string;
  duration: number;
  audio_url?: string;
  user: string;
  tags: string;
};

type PixabayMusicResponse = {
  total: number;
  totalHits: number;
  hits: PixabayMusicHit[];
};

const SEARCH_QUERIES = [
  "chinese gentle calm",
  "asian meditation relaxing",
  "chinese instrumental warm",
  "guzheng calm peaceful",
];

const MAX_TRACKS = 5;

const fetchTracks = async (query: string): Promise<PixabayMusicHit[]> => {
  const params = new URLSearchParams({
    key: API_KEY!,
    q: query,
    per_page: "5",
    safesearch: "true",
  });

  const response = await fetch(`https://pixabay.com/api/music/?${params}`, {
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    console.warn(`Pixabay API error for "${query}": ${response.status}`);
    return [];
  }

  const data = (await response.json()) as PixabayMusicResponse;
  return data.hits ?? [];
};

const downloadTrack = async (hit: PixabayMusicHit): Promise<boolean> => {
  if (!hit.audio_url) {
    console.warn(`  No audio URL for "${hit.title}"`);
    return false;
  }

  const filename = `pixabay-${hit.id}-${hit.title.replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, "-").slice(0, 40)}.mp3`;
  const outputPath = path.join(BGM_DIR, filename);

  if (existsSync(outputPath)) {
    console.log(`  Already exists: ${filename}`);
    return false;
  }

  const response = await fetch(hit.audio_url, {
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok || !response.body) {
    console.warn(`  Download failed for "${hit.title}": ${response.status}`);
    return false;
  }

  const readableStream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
  await pipeline(readableStream, createWriteStream(outputPath));
  console.log(`  Downloaded: ${filename} (${hit.duration}s)`);
  return true;
};

const main = async () => {
  if (!API_KEY) {
    console.error("PIXABAY_MUSIC_API_KEY not set. Get one at https://pixabay.com/api/docs/");
    process.exit(1);
  }

  await mkdir(BGM_DIR, {recursive: true});
  console.log(`Fetching BGM tracks to ${BGM_DIR}\n`);

  const allHits = new Map<number, PixabayMusicHit>();

  for (const query of SEARCH_QUERIES) {
    console.log(`Searching: "${query}"`);
    const hits = await fetchTracks(query);
    // Filter: 60-300 seconds duration, instrumental
    for (const hit of hits) {
      if (hit.duration >= 60 && hit.duration <= 300 && !allHits.has(hit.id)) {
        allHits.set(hit.id, hit);
      }
    }
  }

  const sorted = [...allHits.values()]
    .sort((a, b) => a.duration - b.duration)
    .slice(0, MAX_TRACKS);

  console.log(`\nFound ${allHits.size} unique tracks, downloading top ${sorted.length}:\n`);

  let downloaded = 0;
  for (const hit of sorted) {
    console.log(`[${hit.id}] "${hit.title}" by ${hit.user} — ${hit.duration}s`);
    const ok = await downloadTrack(hit);
    if (ok) downloaded++;
  }

  console.log(`\nDone: ${downloaded} new tracks downloaded to public/bgm/`);
  console.log("These will be automatically used as BGM in the next video generation.");
};

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
