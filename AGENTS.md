# Squadpost — Project Context & Engineering Guide

## 0. Communication Rule
- All explanations, reports, status updates, and questions to the user MUST be written in **Turkish**.
- Keep code identifiers, file paths, technical terms, and schema/JSON field names intact as needed.

---

## 1. Project Overview
Squadpost is a **local-first**, **human-in-the-loop** multi-brand content production studio built for a single solo founder managing 4–5 distinct projects (SaaS, developer tools, B2C brands) across **X (Twitter)** and **Instagram (Carousels & 20–30s Reels)** from one central workspace.

- **End User**: Single user (project owner) running locally on one machine.
- **Strictly Out of Scope**: Multi-user auth/login, subscriptions/billing, cloud databases, Docker Swarm/Kubernetes, Redis, or external customer panels.
- **Current Stage**: Prototype UI, minimalist Scandinavian/Linear design system, synchronous TR/EN UI translation layer, and Gemini multimodal routes are complete. Now transitioning into a real local production and distribution engine.

---

## 2. Core Architectural & Economic Decisions

1. **Brand Isolation (Brand-as-Code)**
   - Voice and visuals of 4–5 distinct projects must never mix.
   - Each project keeps its own `voice.md` (`voiceMarkdown`), `forbiddenWords`, `examplePosts`, and `visualKit` isolated; only the active `BrandProfile` is sent to Gemini per call.

2. **Human-in-the-Loop & Anti-AI-Slop**
   - No fully autonomous bot posting.
   - Flow: Founder enters raw text or voice note → Gemini generates a draft pack → Guardrail checks scan for forbidden AI clichés and X link rules → Nothing is rendered or published until the founder edits and approves it.

3. **External Platform Consolidation (Max 3 Services, Pay-Per-Use)**
   - **Gemini API (`gemini-2.5-flash`)**: Text generation, direct multimodal audio transcription/processing of founder voice notes (`inlineData`, no external Whisper), cliché sharpening (`/api/gemini/sharpen`), and 3-hook generation (`/api/gemini/hooks`).
   - **`fal.ai` (Single `FAL_KEY`, zero fixed subscriptions)**: Reels voiceover (`fal-ai/elevenlabs/tts/eleven-v3`) and 3–5s 9:16 B-roll clips (`fal-ai/wan/v3/text-to-video`) exclusively for `ai_broll_hook` scenes.
   - **Zernio API (`POST /v1/posts`)**: Publishing to X + Creator Instagram accounts without Meta Developer App setup, OAuth/token refresh management, or IG media container polling. Starts with 1 test project (1 Creator IG + 1 X, free tier for first 2 accounts).

4. **Cost & Quality Rules**
   - **X (Twitter)**: NEVER place external URLs inside `xPost.mainPost` (link-free posts are ~$0.015; posts with links cost ~$0.20 and suffer lower reach). Place links only in `bioOrReplyNote`. Keep `mainPost` strictly under 270 characters.
   - **Instagram Carousel**: Render `1080×1350` HTML locally via `Playwright` (Chromium) into JPEGs at $0 cost using the brand's `visualKit` and slide role (`cover` | `body` | `cta`).
   - **Instagram Reels (20–30s, ~55–75 spoken words, ~140 WPM)**: Do NOT generate the entire video with AI video models. Compose kinetic typography, screen captures, captions (`captionPosition: 'bottom' | 'center'`), and `fal.ai` TTS/B-roll locally via `Remotion + FFmpeg` (`1080×1920`, 30fps).
   - **Bilingual Separation Rule**: Top-bar `TR | EN` toggle controls ONLY the app UI language; it must never overwrite a project's own `outputLanguage` (`"EN"` | `"TR"`).

---

## 3. Codebase Structure
Stack: **React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Express (`server.ts`) + `@google/genai`**.

- `server.ts`: Express + Vite dev middleware server. Loads `.env.local` then `.env`. Keeps `GEMINI_API_KEY` (and future `FAL_KEY`, `ZERNIO_API_KEY`) strictly server-side.
  - Routes: `GET /api/health`, `POST /api/gemini/generate-pack`, `POST /api/gemini/sharpen`, `POST /api/gemini/hooks`.
- `src/types/content.ts`: Core types (`BrandProfile`, `ContentPack`, `CarouselSlide` + `CarouselSlideRole`, `ReelsBlueprint` + `captionPosition`, `HookVariation`, `PackCostEstimate`, `QueueStatus`, `GuardrailReport`).
- `src/services/` (Isolated handoff adapters):
  - `geminiService.ts`: Client bridge to server routes.
  - `storageService.ts`: Async `StorageAdapter` (currently `localStorage`; Phase 1 swaps to local SQLite API in one file).
  - `renderAdapter.ts`: `WorkerRenderPayload` builder for `Playwright` + `Remotion/FFmpeg` + `fal.ai` (`falTasks`) (currently `mock-preview`).
  - `publishAdapter.ts`: `ZernioPostRequest` and `CompleteWorkerBundle` builder for `Zernio` (currently `mock-schedule`).
- `src/utils/`: `contentGuardrails.ts`, `studioHelpers.ts` (Playwright 1080×1350 HTML generator, cost estimator, slide/scene reordering, JSON import/export validation) + unit tests (`*.test.ts`).
- `src/i18n/`: `LanguageContext.tsx`, `translations.ts` (EN/TR parity) + `translations.test.ts`.
- `src/components/`: `Sidebar`, `TopContextBar`, `CreateStudio`, `ApprovalQueue`, `ScheduleCalendar`, `CarouselRenderer`, `ReelsStoryboard`, `BrandManager`, `SystemHandoff`.

---

## 4. Red Lines (Do Not Break)
- Preserve the Full Dark Mission-Control Cockpit aesthetic (`#0B0E14`, `#121722`, `#181F2E`, `#232C3F`, `#F1F5F9`, `#22C55E` live pipeline glow, `#3B82F6` primary action), typography (`DM Sans`, `Plus Jakarta Sans`, `Fraunces`, `JetBrains Mono`), and clean spacing while keeping each brand's `visualKit` Carousel preview true to its own colors.
- Every new UI label, button, tooltip, or error message MUST be added to **both** `EN` and `TR` in `src/i18n/translations.ts`, keeping `translations.test.ts` passing.
- NEVER expose `GEMINI_API_KEY`, `FAL_KEY`, or `ZERNIO_API_KEY` with a `VITE_` prefix to the client; all external API calls must originate from the server/worker layer.
- Avoid over-engineering; the system must run fast and quietly on a single local machine with one command (`npm run dev`).

---

## 5. Implementation Roadmap
- **PHASE 0** (Done): Local setup, `.env.local` loading fix, `package.json` scripts, `.aistudio/` cleanup, `AGENTS.md`/`CLAUDE.md`, lint & unit test verification.
- **PHASE 1** (Done): `data/queue.db` (SQLite WAL via `node:sqlite`, `server/db.ts`) + `/api/brands`, `/api/packs` & `/api/workspace/*` REST endpoints + `storageService.ts` swap.
- **PHASE 2** (Done): Local Render Worker (`server/renderWorker.ts`: `playwright-core` 1080×1350 JPEG + `fal.ai` TTS/B-roll + Playwright/FFmpeg 1080×1920 30fps MP4) + `/api/render/*` + SQLite `render_artifacts` + `renderAdapter.ts` & UI wiring.
- **PHASE 3** (Done): Live Zernio `POST /v1/posts` integration (`server/zernioService.ts`, `/api/publish/*`, SQLite `publish_logs`, guardrails pre-flight, `publishAdapter.ts` & UI wiring).
- **PHASE 4** (Done): Lightweight Telegram Bot bridge (`server/telegramBridge.ts`, fail-closed single-founder `TELEGRAM_ALLOWED_CHAT_ID`, voice/text draft generation & inline Approve/Reject).
