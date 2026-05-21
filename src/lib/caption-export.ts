import {serializeSrt} from "@remotion/captions";
import type {SubtitleCue} from "../types";

/**
 * Convert internal SubtitleCue array to @remotion/captions Caption format.
 */
const cuesToCaptions = (cues: SubtitleCue[], fps: number) => {
  return cues.map((cue) => ({
    text: cue.text,
    startMs: Math.round((cue.startFrame / fps) * 1000),
    endMs: Math.round((cue.endFrame / fps) * 1000),
    confidence: null,
    timestampMs: Math.round((cue.startFrame / fps) * 1000)
  }));
};

/**
 * Convert internal SubtitleCue array to SRT format string.
 * Preserves the 14-char line limit and NLP-aware breaks from our pipeline.
 */
export const exportToSrt = (cues: SubtitleCue[], fps: number): string => {
  const captions = cuesToCaptions(cues, fps);
  // serializeSrt expects lines: Caption[][] — each inner array is one SRT block
  const lines = captions.map((c) => [c]);
  return serializeSrt({lines});
};

/**
 * Convert internal SubtitleCue array to WebVTT format string.
 */
export const exportToVtt = (cues: SubtitleCue[], fps: number): string => {
  const lines = ["WEBVTT", ""];
  cues.forEach((cue, i) => {
    const startSec = cue.startFrame / fps;
    const endSec = cue.endFrame / fps;
    lines.push(String(i + 1));
    lines.push(`${formatVttTime(startSec)} --> ${formatVttTime(endSec)}`);
    lines.push(cue.text);
    lines.push("");
  });
  return lines.join("\n");
};

const formatVttTime = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad3(ms)}`;
};

const pad = (n: number): string => String(n).padStart(2, "0");
const pad3 = (n: number): string => String(n).padStart(3, "0");
