# Squadpost

Local-first, human-in-the-loop content studio for one founder running several brands on **X (Twitter)**, **Instagram carousels (1080×1350)** and **Instagram Reels (1080×1920, 20–30 s)** from a single workspace. Gemini writes the drafts; nothing is published until you edit and approve it.

## Prerequisites

- **Node.js 24+** (built-in `node:sqlite` with WAL mode)
- **Google Chrome or Chromium** (Playwright renders carousel JPEGs, X cards and Reels frames)
- **FFmpeg** (system binary, `FFMPEG_PATH`, or the bundled `ffmpeg-static`)

## Quick start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy the environment template and add your keys:
   ```bash
   cp .env.example .env.local
   ```
   Every key stays on the server. Never prefix one with `VITE_`.
   - `GEMINI_API_KEY` *(required)*: content packs, voice notes, sharpening, hooks and slide images.
   - `FAL_KEY` *(optional, pay-per-use)*: Reels voiceover and B-roll clips. Without it, Reels render as a local preview with no voice. Media is cached by content hash in `renders/.cache/`.
   - `ZERNIO_API_KEY` *(optional, not connected yet)*: auto-posting to X and Instagram through Zernio's API v2. Without it, scheduling stays local.
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_ID` *(optional, not in use)*: the Telegram bridge code is kept but not connected.
3. Start the studio (binds to `127.0.0.1:3000`):
   ```bash
   npm run dev
   ```
   Open `http://127.0.0.1:3000`. Use `localhost` or an IP address: other host names and cross-origin writes are refused.

## Publishing

Publishing is manual. Scheduling an approved pack marks it `scheduled` in the local database (`local-schedule-only`). Post it yourself with the copy buttons, the rendered JPEGs/MP4 and the `alt-text.md` written next to each carousel render. Then mark the pack as posted and paste the link of each post; the calendar keeps it on its day. A pre-publish check flags duplicate copy, posting cadence, hashtags and prompt leaks before scheduling.

Auto-posting is ready but off. To switch it on: connect the brand accounts in Zernio (the first 2 are free; X posts need a small prepaid balance there), add `ZERNIO_API_KEY` to `.env.local`, restart, pick the accounts in Brand Manager, and use "Preview what will be sent" before the first real post. Only approved packs can be scheduled; Squadpost uploads the rendered files, creates one Zernio post per X post, carousel and Reel, cancels them if the pack leaves the schedule, and marks the pack posted with its links once Zernio has published them.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Express API + Vite dev server on `http://127.0.0.1:3000` |
| `npm run build` | Frontend production bundle in `dist/` |
| `npm start` | Serves the production build (`NODE_ENV=production`) |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`) |
| `npm test` | Unit and integration tests in `src/` and `server/` |
| `npm run clean` | Removes `dist/` |

## Local data and output

- `data/queue.db`: SQLite database with brands, content packs, render artifacts and publish logs.
- `data/backups/`: a daily copy of the database (last 14 kept) and a copy taken before every demo reset.
- `renders/<brandId>/<brand-and-title>-<packId>/`: carousel JPEGs and Reels MP4s, one folder per pack; `renders/<packId>/`: X card JPEGs; `renders/uploads/`: your uploaded media.
- `public/render-fonts/`: the fonts used in renders (OFL), so renders look the same with or without internet.

`AGENTS.md` holds the architecture, rules and roadmap.
