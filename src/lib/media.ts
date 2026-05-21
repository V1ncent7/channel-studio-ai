import {spawnSync} from "node:child_process";

export const getMediaDurationInSeconds = (filePath: string): number => {
  const probe = spawnSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath
    ],
    {
      encoding: "utf8"
    }
  );

  if (probe.status !== 0) {
    throw new Error(`ffprobe failed for ${filePath}: ${probe.stderr}`);
  }

  const raw = probe.stdout.trim();
  const duration = Number(raw || "0");
  if (Number.isNaN(duration) || duration < 0) {
    throw new Error(`ffprobe returned invalid duration for ${filePath}: "${raw}"`);
  }

  return duration;
};
