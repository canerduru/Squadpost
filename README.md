# Squadpost

Local-first, human-in-the-loop multi-brand content production studio for managing 4–5 isolated projects across **X (Twitter)**, **Instagram Carousels (1080×1350)**, and **Instagram Reels (1080×1920, 20–30s)** from a single workspace.

## Prerequisites

- **Node.js 22+** (uses built-in `node:sqlite` with WAL mode)
- **Google Chrome / Chromium** (for local Playwright Carousel JPEG & Reels frame rendering)
- **FFmpeg** (auto-detected from system path or bundled via `ffmpeg-static`)

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy the environment template and add your keys:
   ```bash
   cp .env.example .env.local
   ```
   Fill in `.env.local` (all keys remain strictly server-side — never prefix with `VITE_`):
   - `GEMINI_API_KEY` *(required)*: Content pack generation, multimodal voice notes, sharpening & 3-hook variations (`gemini-3.5-flash` / `gemini-3.5-flash-lite`).
   - `FAL_KEY` *(optional, pay-per-use)*: Reels ElevenLabs TTS voiceover + 3–5s Wan 3.0 B-roll hooks. Media is content-hash cached in `renders/.cache/` so re-renders after copy tweaks cost $0.
   - `ZERNIO_API_KEY` *(optional)*: Live X + Creator Instagram scheduling via `POST /v1/posts`.
   - `TELEGRAM_BOT_TOKEN` & `TELEGRAM_ALLOWED_CHAT_ID` *(optional, fail-closed)*: Local long-polling bridge for remote voice notes and draft approvals.
3. Start the local studio (binds to `127.0.0.1:3000` by default):
   ```bash
   npm run dev
   ```
   Open `http://127.0.0.1:3000` in your browser.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts Express API + Vite dev server on `http://127.0.0.1:3000` |
| `npm run build` | Builds frontend production bundle into `dist/` |
| `npm start` | Serves production build (`NODE_ENV=production`) |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`) |
| `npm test` | Runs unit & integration tests across `src/` and `server/` |

## Local Storage & Outputs

- `data/queue.db`: SQLite WAL database storing brands, content packs, render artifacts, and publish logs.
- `renders/<brandId>/<slug>/`: Local 1080×1350 Carousel JPEGs and 1080×1920 30fps Reels MP4s.
- `renders/.cache/`: Content-hash cache for `fal.ai` TTS and B-roll assets.
