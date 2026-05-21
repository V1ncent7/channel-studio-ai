import {randomUUID} from "node:crypto";
import type {TimedSubtitleSegment} from "../types";
import type {TraceWriter} from "./trace";
import {resolveVoiceProfile, type VoiceProfile} from "./voice-presets";

type VolcTtsResponse = {
  reqid?: string;
  code?: number;
  message?: string;
  data?: string;
  addition?: {
    duration?: string;
    frontend?: string;
  };
};

type VolcFrontendWord = {
  word?: string;
  start_time?: number;
  end_time?: number;
  confidence?: number;
};

// ── SSML enhancement for natural prosody ────────────────────

/**
 * Convert plain text to SSML with natural sentence-level pauses.
 *
 * Engineering approach: instead of relying on TTS to guess inter-sentence
 * timing, we explicitly insert <break> tags at Chinese sentence boundaries.
 * This produces more natural, human-like pacing — especially important for
 * elderly-targeted content where breathing room aids comprehension.
 *
 * @param pauseMs Inter-sentence pause in milliseconds (0 = no SSML wrapping)
 */
export const textToSsml = (text: string, pauseMs: number): string => {
  if (pauseMs <= 0) return text;

  // Split at Chinese sentence-ending punctuation (。！？；) while preserving the punctuation
  const sentences = text.split(/(?<=[。！？；!?])/g).filter((s) => s.trim());
  if (sentences.length <= 1) return text;

  const breakTag = `<break time="${pauseMs}ms"/>`;
  const body = sentences
    .map((s) => s.trim())
    .filter(Boolean)
    .join(breakTag);

  return `<speak>${body}</speak>`;
};

/**
 * Determine the optimal inter-sentence pause for a voice profile.
 * Elderly presets use their configured pauseBetweenSentencesMs.
 * Standard presets get a subtle 250ms pause for natural breathing.
 */
const getSsmlPauseMs = (profile: VoiceProfile): number => {
  if (profile.pauseBetweenSentencesMs && profile.pauseBetweenSentencesMs > 0) {
    return profile.pauseBetweenSentencesMs;
  }
  // Standard presets: add a subtle breathing pause (250ms)
  // This is the single biggest engineering lever for naturalness —
  // TTS engines tend to rush through sentence boundaries without explicit breaks.
  return 250;
};

const getEnv = (name: string, fallback?: string): string => {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing ${name}.`);
  }

  return value;
};

export const isVolcTtsConfigured = (): boolean => {
  return Boolean(process.env.VOLC_TTS_APP_ID && process.env.VOLC_TTS_ACCESS_TOKEN);
};

const parseFrontendWords = (frontend?: string): VolcFrontendWord[] => {
  if (!frontend) {
    return [];
  }

  try {
    const payload = JSON.parse(frontend) as {
      words?: VolcFrontendWord[];
    };
    return Array.isArray(payload.words) ? payload.words : [];
  } catch {
    return [];
  }
};

const buildSubtitleSegments = (words: VolcFrontendWord[], voiceProfile?: VoiceProfile): TimedSubtitleSegment[] => {
  if (words.length === 0) {
    return [];
  }

  const normalized = words
    .filter(
      (word): word is Required<Pick<VolcFrontendWord, "word" | "start_time" | "end_time">> & VolcFrontendWord =>
        typeof word.word === "string" &&
        typeof word.start_time === "number" &&
        typeof word.end_time === "number"
    )
    .map((word) => ({
      text: word.word.trim(),
      startMs: word.start_time,
      endMs: word.end_time
    }))
    .filter((word) => word.text);

  const segments: TimedSubtitleSegment[] = [];
  let bucket: typeof normalized = [];

  const flush = () => {
    if (bucket.length === 0) {
      return;
    }

    segments.push({
      text: bucket.map((item) => item.text).join(""),
      startMs: bucket[0].startMs,
      endMs: bucket[bucket.length - 1].endMs
    });
    bucket = [];
  };

  // Use voice profile pause threshold if available, otherwise default 320ms
  const pauseThresholdMs = voiceProfile?.pauseBetweenSentencesMs
    ? Math.min(voiceProfile.pauseBetweenSentencesMs, 500)
    : 320;

  for (const word of normalized) {
    bucket.push(word);
    const currentText = bucket.map((item) => item.text).join("");
    const previous = bucket[bucket.length - 2];
    const hasPause = previous ? word.startMs - previous.endMs > pauseThresholdMs : false;
    const hitPunctuation = /[。！？!?；;,，、]$/.test(word.text);
    const tooLong = currentText.length >= 14;

    if (hitPunctuation || hasPause || tooLong) {
      flush();
    }
  }

  flush();

  return segments.filter((segment) => segment.text.trim() && segment.endMs > segment.startMs);
};

export const synthesizeSpeechWithVolcTts = async (
  text: string,
  options: {
    voiceProfile?: VoiceProfile;
    trace?: TraceWriter;
  } = {}
): Promise<{audioBuffer: Buffer; durationInSeconds: number; subtitleSegments: TimedSubtitleSegment[]}> => {
  const appId = getEnv("VOLC_TTS_APP_ID");
  const accessToken = getEnv("VOLC_TTS_ACCESS_TOKEN");
  const cluster = getEnv("VOLC_TTS_CLUSTER", "volcano_tts");
  const profile = options.voiceProfile ?? resolveVoiceProfile();
  const uid = process.env.VOLC_TTS_UID ?? "codex-video-user";
  const speedRatio = profile.speedRatio;
  const pitchRatio = profile.pitchRatio;
  const volumeRatio = profile.volumeRatio;

  // Apply SSML sentence pauses for more natural prosody
  const ssmlPauseMs = getSsmlPauseMs(profile);
  const ssmlText = textToSsml(text, ssmlPauseMs);
  const useSsml = ssmlText !== text;

  await options.trace?.log("tts.request", "Submitting Volc TTS request.", {
    voiceType: profile.voiceType,
    speedRatio,
    pitchRatio,
    volumeRatio,
    textLength: text.length,
    ssml: useSsml,
    ssmlPauseMs: useSsml ? ssmlPauseMs : 0
  });

  // ICL voices require the v3 unidirectional API with x-api-key auth
  const isIclVoice = profile.voiceType.startsWith("ICL_");

  if (isIclVoice) {
    const resourceId = process.env.VOLC_TTS_RESOURCE_ID ?? "volc.service_type.10029";
    const response = await fetch("https://openspeech.bytedance.com/api/v3/tts/unidirectional", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": accessToken,
        "X-Api-Resource-Id": resourceId,
        "Connection": "keep-alive"
      },
      body: JSON.stringify({
        req_params: {
          text: useSsml ? ssmlText : text,
          speaker: profile.voiceType,
          additions: JSON.stringify({
            disable_markdown_filter: true,
            enable_language_detector: true,
            enable_latex_tn: true,
            disable_default_bit_rate: true,
            max_length_to_filter_parenthesis: 0,
            speed_ratio: speedRatio,
            pitch_ratio: pitchRatio,
            volume_ratio: volumeRatio
          }),
          audio_params: {
            format: "mp3",
            sample_rate: 24000
          }
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Volc TTS v3 request failed (${response.status}): ${errorText}`);
    }

    // v3 returns raw binary audio (not base64 JSON)
    const audioBuffer = Buffer.from(await response.arrayBuffer());

    // Estimate duration from buffer size: mp3 at 24kHz ~128kbps ≈ 16000 bytes/sec
    const durationInSeconds = audioBuffer.length / 16000;

    await options.trace?.log("tts.response", "Received Volc TTS v3 response.", {
      durationInSeconds,
      audioBytes: audioBuffer.length,
      voiceType: profile.voiceType
    });

    return {audioBuffer, durationInSeconds, subtitleSegments: []};
  }

  const response = await fetch("https://openspeech.bytedance.com/api/v1/tts", {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer;${accessToken}`
    },
    body: JSON.stringify({
      app: {
        appid: appId,
        token: accessToken,
        cluster
      },
      user: {
        uid
      },
      audio: {
        voice_type: profile.voiceType,
        encoding: "mp3",
        speed_ratio: speedRatio,
        pitch_ratio: pitchRatio,
        volume_ratio: volumeRatio
      },
      request: {
        reqid: randomUUID(),
        text: useSsml ? ssmlText : text,
        text_type: useSsml ? "ssml" : "plain",
        operation: "query",
        with_timestamp: 1
      }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Volc TTS request failed (${response.status}): ${errorText}`);
  }

  const payload = (await response.json()) as VolcTtsResponse;
  if (payload.code !== 3000 || !payload.data) {
    throw new Error(`Volc TTS synthesis failed: ${payload.message ?? "Unknown error"}`);
  }

  const frontendWords = parseFrontendWords(payload.addition?.frontend);
  const subtitleSegments = buildSubtitleSegments(frontendWords, profile);
  const durationFromFrontend = frontendWords.length > 0
    ? frontendWords[frontendWords.length - 1]?.end_time ?? 0
    : 0;
  const durationFromPayload = Number(payload.addition?.duration ?? "0");
  const durationInSeconds = Math.max(durationFromPayload, durationFromFrontend) / 1000;

  await options.trace?.log("tts.response", "Received Volc TTS response.", {
    durationInSeconds,
    subtitleSegments: subtitleSegments.length,
    wordCount: frontendWords.length,
    voiceType: profile.voiceType
  });

  return {
    audioBuffer: Buffer.from(payload.data, "base64"),
    durationInSeconds,
    subtitleSegments
  };
};
