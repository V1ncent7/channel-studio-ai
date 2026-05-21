---
name: Bug report
about: Something is broken or not working as expected
title: "[bug] "
labels: bug
assignees: ''
---

## Environment

| Field | Value |
|-------|-------|
| Node.js version | <!-- e.g. 20.15.0 --> |
| OS | <!-- e.g. macOS 14.5, Ubuntu 22.04, Windows 11 --> |
| FFmpeg version | <!-- run: ffmpeg -version | head -1 --> |
| channel-studio-ai version / commit | <!-- run: git rev-parse --short HEAD --> |

## Domain and Providers

- **Domain ID** (`--domain`): <!-- e.g. family-cooking, senior-life, or "default" -->
- **LLM provider configured**: <!-- ARK / OpenAI / both -->
- **TTS provider configured**: <!-- Volcengine / Qwen3 / MiniMax / Edge TTS (free) / none -->
- **Image gen configured**: <!-- Ark Seedream / OpenAI / none -->
- **Seedance video enabled** (`VOLC_VIDEO_ENABLED`): <!-- true / false -->

## Steps to Reproduce

1. <!-- First step -->
2. <!-- Second step -->
3. <!-- ... -->

## Expected Behavior

<!-- What you expected to happen -->

## Actual Behavior

<!-- What actually happened -->

## Logs / Error Output

```
<!-- Paste the full terminal output or error stack trace here -->
```

Telemetry file (if available): `out/telemetry/<runId>.jsonl`

```jsonl
<!-- Paste the last few lines of the telemetry file if relevant -->
```

## Additional Context

<!-- Any other context, plan JSON snippet, or reproduction link -->
