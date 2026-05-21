/**
 * Patches an existing bundle's manifest.json with user-edited publish
 * metadata from the review drawer. Only writes fields that were supplied;
 * unspecified fields stay as they were. Fails fast if the bundle dir or
 * manifest file does not exist.
 *
 * Called from POST /api/schedule/:id/approve after the user confirms.
 */
import {readFile, writeFile} from "node:fs/promises";
import path from "node:path";

export interface ManifestMetadataPatch {
  displayTitle?: string;
  fullTitle?: string;
  hashtags?: string[];
  description?: string;
}

export async function patchBundleManifest(
  bundleDir: string,
  patch: ManifestMetadataPatch
): Promise<void> {
  const manifestPath = path.resolve(bundleDir, "manifest.json");
  const raw = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(raw) as Record<string, unknown>;
  const publish = (manifest.publish ?? {}) as Record<string, unknown>;

  if (typeof patch.displayTitle === "string") publish.displayTitle = patch.displayTitle;
  if (typeof patch.fullTitle === "string") publish.fullTitle = patch.fullTitle;
  if (Array.isArray(patch.hashtags)) publish.hashtags = patch.hashtags;
  if (typeof patch.description === "string") publish.description = patch.description;

  publish.reviewedAt = new Date().toISOString();

  const next = {...manifest, publish};
  await writeFile(manifestPath, JSON.stringify(next, null, 2) + "\n", "utf8");
}
