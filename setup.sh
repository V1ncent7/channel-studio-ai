#!/usr/bin/env bash
set -euo pipefail

# channel-studio-ai — First-time setup
# Usage: ./setup.sh

echo "=== channel-studio-ai Setup ==="
echo ""

# ── Check Node.js ────────────────────────────────────────────────────────────
if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required but was not found."
  echo "Install Node.js 20+ from https://nodejs.org/ or via your version manager."
  exit 1
fi

NODE_MAJOR=$(node -e "process.stdout.write(String(process.versions.node.split('.')[0]))")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js 20 or newer is required. Found: $(node --version)"
  echo "Upgrade via https://nodejs.org/ or nvm: nvm install 20"
  exit 1
fi

echo "Node.js $(node --version) ... OK"

# ── Check npm ────────────────────────────────────────────────────────────────
if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required but was not found."
  exit 1
fi

echo "npm $(npm --version) ... OK"

# ── Check FFmpeg (required by Remotion for rendering) ────────────────────────
if command -v ffmpeg >/dev/null 2>&1; then
  echo "FFmpeg $(ffmpeg -version 2>&1 | head -1 | awk '{print $3}') ... OK"
else
  echo ""
  echo "WARNING: FFmpeg was not found. Remotion requires FFmpeg to render video."
  echo "  macOS:   brew install ffmpeg"
  echo "  Ubuntu:  sudo apt install ffmpeg"
  echo "  Windows: https://ffmpeg.org/download.html"
  echo ""
  echo "You can still generate plans and assets without FFmpeg; rendering will fail."
fi

# ── Check edge-tts Python package (optional, free TTS fallback) ──────────────
if command -v edge-tts >/dev/null 2>&1 || python3 -c "import edge_tts" >/dev/null 2>&1; then
  echo "edge-tts (free TTS fallback) ... OK"
else
  echo "INFO: edge-tts Python package not found. It is optional — install it for a free TTS fallback:"
  echo "  pip install edge-tts"
fi

# ── Environment file ─────────────────────────────────────────────────────────
echo ""
if [ ! -f .env ]; then
  if [ ! -f .env.example ]; then
    echo "Error: .env.example not found. Are you in the project root?"
    exit 1
  fi
  cp .env.example .env
  echo "Created .env from .env.example"
  echo ""
  echo "  IMPORTANT: Open .env and set your API keys before running the pipeline."
  echo "  Required (at least one LLM):"
  echo "    ARK_API_KEY          — Volcengine Ark (Doubao) — primary LLM + image gen"
  echo "    OPENAI_API_KEY       — OpenAI — fallback LLM, image gen, TTS"
  echo "  Optional (Chinese TTS — falls back to free Edge TTS if unset):"
  echo "    VOLC_TTS_APP_ID"
  echo "    VOLC_TTS_ACCESS_TOKEN"
else
  echo ".env already exists — skipping copy"
fi

# ── Install dependencies ──────────────────────────────────────────────────────
echo ""
echo "Installing npm dependencies..."
npm install

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo "=== Setup complete ==="
echo ""
echo "Next steps:"
echo "  1. Edit .env with your API keys (ARK_API_KEY or OPENAI_API_KEY at minimum)"
echo "  2. Start the web studio:    npm run ui"
echo "  3. Open:                    http://localhost:3210"
echo "  4. Or run the CLI directly: npm run produce -- 'your topic' --domain family-cooking --format portrait"
echo ""
echo "Using Claude Code? Run 'claude' in this directory — CLAUDE.md has full context."
