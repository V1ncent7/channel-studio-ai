import type {SubtitleCue, TimedSubtitleSegment} from "../types";
import {nlpSplitSubtitles} from "./nlp-subtitle-split";
import {correctSubtitles} from "./subtitle-correction";

/**
 * Find a natural CJK break point near the target position.
 * Prefers breaking after particles/connectors and avoids splitting
 * number+unit pairs or leaving single-character orphans.
 */
const findNaturalBreak = (text: string, target: number): number => {
  // Common CJK particles / connectors — safe to break after
  const breakAfterChars = /[的了吗呢吧啊呀哦着过给在从到把被让比跟向对而且但是和或不过虽然已经]/;
  // Number + measure word / unit — must not split
  const numUnit = /\d[个月天年岁次块元分秒克斤杯碗勺度位条只张件套间层%％万亿千百升毫米厘]/;

  // Avoid breaking inside a number+unit pair
  if (target > 0 && target < text.length && numUnit.test(text.slice(target - 1, target + 1))) {
    return target + 1;
  }

  // Search ±3 chars around target for a natural boundary
  for (let offset = 0; offset <= 3; offset++) {
    for (const pos of [target + offset, target - offset]) {
      if (pos > 1 && pos < text.length - 1 && breakAfterChars.test(text[pos - 1])) {
        return pos;
      }
    }
  }

  return target;
};

const splitByPunctuation = (text: string): string[] => {
  const raw = text
    .split(/(?<=[。！？!?；;])/u)
    .flatMap((chunk) => chunk.split(/(?<=[，、,.])/u))
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  if (raw.length === 0) {
    return [text.trim()];
  }

  const merged: string[] = [];
  for (const part of raw) {
    const previous = merged.at(-1);
    if (previous && previous.length < 8) {
      merged[merged.length - 1] = `${previous}${part}`;
    } else {
      merged.push(part);
    }
  }

  // Split long chunks at natural CJK break points — max 14 chars per line for elderly readability
  const split = merged.flatMap((part) => {
    if (part.length <= 14) {
      return [part];
    }

    const chunks: string[] = [];
    let pos = 0;
    while (pos < part.length) {
      if (part.length - pos <= 14) {
        chunks.push(part.slice(pos));
        break;
      }
      const breakAt = findNaturalBreak(part, pos + 11);
      const safeBreak = Math.min(Math.max(breakAt, pos + 5), pos + 14); // 5..14 char range
      chunks.push(part.slice(pos, safeBreak));
      pos = safeBreak;
    }
    return chunks;
  });

  // Orphan prevention: merge trailing single-char chunk into previous
  if (split.length > 1) {
    const last = split[split.length - 1];
    if (last.length === 1) {
      split[split.length - 2] += last;
      split.pop();
    }
  }

  return split;
};

export const buildSubtitleCues = (
  text: string,
  durationInFrames: number
): SubtitleCue[] => {
  const segments = splitByPunctuation(text);
  if (segments.length === 0) {
    return [];
  }

  const totalWeight = segments.reduce((sum, segment) => sum + Math.max(segment.length, 4), 0);
  let cursor = 0;

  return segments.map((segment, index) => {
    const remainingWeight = segments
      .slice(index)
      .reduce((sum, item) => sum + Math.max(item.length, 4), 0);
    const isLast = index === segments.length - 1;
    const allocated = isLast
      ? durationInFrames - cursor
      : Math.max(
          10,
          Math.round((durationInFrames - cursor) * (Math.max(segment.length, 4) / remainingWeight))
        );
    const cue: SubtitleCue = {
      text: segment,
      startFrame: cursor,
      endFrame: Math.min(durationInFrames, cursor + allocated)
    };
    cursor = cue.endFrame;
    return cue;
  }).map((cue, index, cues) => {
    if (index === cues.length - 1) {
      return {
        ...cue,
        endFrame: durationInFrames
      };
    }

    return cue;
  });
};

/**
 * Maximum display chars per subtitle cue. TTS segments longer than this
 * are split at natural break points to prevent awkward line wrapping.
 * Matches the 14-char elderly readability limit from the NLP splitter.
 */
const MAX_DISPLAY_CHARS = 16;
/** Never create a subtitle fragment shorter than this */
const MIN_FRAGMENT_CHARS = 4;

/**
 * Recursively split a text segment into parts that fit within MAX_DISPLAY_CHARS,
 * distributing the time proportionally. Avoids creating orphan fragments.
 */
const splitSegmentIntoCues = (
  text: string,
  startFrame: number,
  endFrame: number
): SubtitleCue[] => {
  if (text.length <= MAX_DISPLAY_CHARS) {
    return [{text, startFrame, endFrame}];
  }

  const breakAt = findNaturalBreak(text, Math.floor(text.length / 2));
  const safeBreak = Math.min(Math.max(breakAt, MIN_FRAGMENT_CHARS), text.length - MIN_FRAGMENT_CHARS);

  // If splitting would create an orphan fragment, don't split
  const part1 = text.slice(0, safeBreak);
  const part2 = text.slice(safeBreak);
  if (part1.length < MIN_FRAGMENT_CHARS || part2.length < MIN_FRAGMENT_CHARS) {
    return [{text, startFrame, endFrame}];
  }

  const midFrame = Math.round(startFrame + (endFrame - startFrame) * (part1.length / text.length));

  return [
    ...splitSegmentIntoCues(part1, startFrame, midFrame),
    ...splitSegmentIntoCues(part2, midFrame, endFrame)
  ];
};

/**
 * Guard against the "ghost subtitle" transition bleed:
 *
 * Previously the last cue's endFrame was pinned to the scene's `durationInFrames`,
 * which means the subtitle was still being rendered while TransitionSeries was
 * cross-fading the NEXT scene in. That produced a faded "avoid走路磨损" overlay
 * sitting on top of the next scene's content — user-visible ghost subtitle.
 *
 * MAX_TRANSITION_FRAMES in TransitionResolver is 20. We back the last cue off
 * by `TRANSITION_GUARD_FRAMES` (slightly larger than the max transition) so the
 * subtitle exits BEFORE any cross-fade can blend it into the next scene.
 */
export const TRANSITION_GUARD_FRAMES = 24;

export const buildSubtitleCuesFromSegments = (
  segments: TimedSubtitleSegment[],
  fps: number,
  durationInFrames: number
): SubtitleCue[] => {
  if (segments.length === 0) {
    return [];
  }

  const cues: SubtitleCue[] = [];
  // Hard ceiling on any cue's endFrame — the last cue must exit before the
  // transition into the next scene starts.
  const lastAllowedFrame = Math.max(1, durationInFrames - TRANSITION_GUARD_FRAMES);

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    // Lead-in offset: show subtitle ~100ms before the word to compensate for
    // TTS timestamp delay and entrance animation, matching professional subtitling practice
    const SUBTITLE_LEAD_IN_MS = 100;
    const startFrame = Math.max(0, Math.floor(((segment.startMs - SUBTITLE_LEAD_IN_MS) / 1000) * fps));
    const isLast = i === segments.length - 1;
    const naturalEndFrame = Math.ceil((segment.endMs / 1000) * fps);
    const endFrame = isLast
      ? Math.min(lastAllowedFrame, Math.max(startFrame + 1, naturalEndFrame))
      : Math.min(durationInFrames, naturalEndFrame);
    const safeEnd = Math.max(startFrame + 1, endFrame);

    const text = segment.text.trim();
    cues.push(...splitSegmentIntoCues(text, startFrame, safeEnd));
  }

  return cues;
};

export const getActiveSubtitleCue = (
  cues: SubtitleCue[],
  frame: number
): SubtitleCue | null => {
  // Ghost-subtitle fix: do NOT fall back to `cues.at(-1)` when no cue is
  // currently active. The old fallback caused the last subtitle to stay
  // pinned on screen past its natural endFrame — visible as a faded banner
  // bleeding into the next scene during cross-fade transitions.
  return cues.find((cue) => frame >= cue.startFrame && frame < cue.endFrame) ?? null;
};

export const getSubtitleProgress = (cue: SubtitleCue, frame: number): number => {
  const duration = Math.max(1, cue.endFrame - cue.startFrame);
  return Math.max(0, Math.min(1, (frame - cue.startFrame) / duration));
};

/**
 * Build subtitle cues using NLP-aware splitting (from VideoLingo).
 * Produces more natural line breaks than simple punctuation splitting.
 */
export const buildNlpSubtitleCues = (
  text: string,
  durationInFrames: number,
  options: {maxCharsPerLine?: number} = {}
): SubtitleCue[] => {
  const segments = nlpSplitSubtitles(text, {
    maxCharsPerLine: options.maxCharsPerLine ?? 14,
  });

  if (segments.length === 0) return [];

  const totalWeight = segments.reduce((sum, s) => sum + Math.max(s.length, 4), 0);
  let cursor = 0;

  return segments.map((segment, index) => {
    const isLast = index === segments.length - 1;
    const weight = Math.max(segment.length, 4);
    const allocated = isLast
      ? durationInFrames - cursor
      : Math.max(10, Math.round((weight / totalWeight) * durationInFrames));

    const cue: SubtitleCue = {
      text: segment,
      startFrame: cursor,
      endFrame: Math.min(durationInFrames, cursor + allocated),
    };
    cursor = cue.endFrame;
    return cue;
  });
};

/**
 * Correct subtitle segments against the original script using Levenshtein
 * distance matching (from MoneyPrinterTurbo). Fixes ASR/TTS transcription
 * errors while preserving timing.
 */
export const correctSubtitleCues = (
  cues: SubtitleCue[],
  originalScript: string,
  fps: number
): SubtitleCue[] => {
  const segments = cues.map((cue) => ({
    text: cue.text,
    startMs: Math.round((cue.startFrame / fps) * 1000),
    endMs: Math.round((cue.endFrame / fps) * 1000),
  }));

  const corrected = correctSubtitles(segments, originalScript);

  return corrected.map((seg, i) => ({
    text: seg.text,
    startFrame: cues[i].startFrame,
    endFrame: cues[i].endFrame,
  }));
};
