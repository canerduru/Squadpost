# Squadpost — Project Context & Engineering Guide

## 0. Communication Rule
- All explanations, reports, status updates, and questions to the user MUST be written in **Turkish**.
- Keep code identifiers, file paths, technical terms, and schema/JSON field names intact as needed.

---

## 1. Project Overview
Squadpost is a **local-first**, **human-in-the-loop** multi-brand content production studio built for a single solo founder managing several distinct projects (SaaS, developer tools, B2C brands) across **X (Twitter)** and **Instagram (Carousels & 20–30s Reels)** from one central workspace.

- **End User**: Single user (project owner) running locally on one machine.
- **Brands**: The founder's local database (`data/queue.db`) holds 6 brands: EmlakSunum, Vitrin Homes, Fırlat, Toolmark, Zodyaq, Evliyo. `src/data/seedData.ts` holds 3 generic demo brands that are only inserted into an empty database or by `POST /api/workspace/reset-demo`.
- **Strictly Out of Scope**: Multi-user auth/login, subscriptions/billing, cloud databases, Docker Swarm/Kubernetes, Redis, or external customer panels.
- **Current Stage**: Phases 0–4 of the original roadmap are done (local SQLite storage, render worker, Zernio publishing, Telegram bridge). Work now follows the quality roadmap (see §5).

---

## 2. Core Architectural & Economic Decisions

1. **Brand Isolation (Brand-as-Code)**
   - Voice and visuals of different brands must never mix.
   - Each brand keeps its own `voice.md` (`voiceMarkdown`), `forbiddenWords`, `examplePosts`, `visualKit` and optional `visualWorld` isolated; only the active `BrandProfile` is sent to Gemini per call.

2. **Human-in-the-Loop & Anti-AI-Slop**
   - No fully autonomous bot posting.
   - Flow: Founder enters raw text or a voice note (optionally picks a post angle) → Gemini generates a draft pack → guardrail checks scan for forbidden AI clichés and X link rules → nothing is published until the founder edits and approves it.

3. **External Platform Consolidation (Max 3 Services, Pay-Per-Use)**
   - **Gemini API (`@google/genai`)**, models configurable via env (defaults in `server.ts`):
     - `GEMINI_MODEL` = `gemini-3.5-flash`: content pack generation (`/api/gemini/generate-pack`, incl. voice notes sent as `inlineData`, no external Whisper), pack review (`/api/gemini/review`), visual world drafting.
     - `GEMINI_LITE_MODEL` = `gemini-3.5-flash-lite`: pack critique, post ideas (`/api/gemini/ideas`), cliché sharpening (`/api/gemini/sharpen`), 3-hook generation (`/api/gemini/hooks`), and prompt helpers inside `/api/render/x-card` and `/api/gemini/generate-image`.
     - `GEMINI_IMAGE_MODEL` = `gemini-3.1-flash-image`: slide images and visual world plates.
     - Fallbacks (`server/modelFallback.ts`, installed in `getAiClient()`): on a 429/503-style error a text call is retried once on `GEMINI_FALLBACK_MODEL` = `gemini-3.8-flash` or `GEMINI_LITE_FALLBACK_MODEL` = `gemini-3.1-flash-lite`. The image model has no fallback. Setting a fallback equal to its primary disables it.
   - **`fal.ai` (single `FAL_KEY`, zero fixed subscriptions, optional)**: Reels voiceover (`fal-ai/elevenlabs/tts/eleven-v3`) and 3–5s 9:16 B-roll clips (`fal-ai/wan/v3/text-to-video`) exclusively for `ai_broll_hook` scenes. Without `FAL_KEY` the worker renders a local preview without voiceover/B-roll.
   - **Zernio API**: `POST /v1/posts` to publish and `/v1/accounts` to list connected accounts, for X + Creator Instagram without a Meta Developer App, OAuth/token refresh management, or IG media container polling.

4. **Cost & Quality Rules**
   - **X (Twitter)**: NEVER place external URLs inside `xPost.mainPost` (link-free posts are ~$0.015; posts with links cost ~$0.20 and suffer lower reach). Place links only in `bioOrReplyNote`. Keep `mainPost` strictly under 270 characters.
   - **Instagram Carousel**: Render `1080×1350` HTML locally via `playwright-core` (local Chrome/Chromium) into JPEGs at $0 cost, using the brand's `visualKit` and slide role (`cover` | `body` | `cta`).
   - **Instagram Reels (20–30s, ~55–75 spoken words, ~140 WPM)**: Do NOT generate the entire video with AI video models. Scene cards and captions (`captionPosition: 'bottom' | 'center'`) are rendered with Playwright and composited with screen captures and optional `fal.ai` TTS/B-roll by FFmpeg (`ffmpeg-static` or `FFMPEG_PATH`) at `1080×1920`, 30fps. (The payload field is still named `remotionReelsJob` / engine `remotion-ffmpeg`; Remotion itself is not used.)
   - **Render audit**: every carousel slide and X card render is checked for low contrast, text overflow and text inside the top/bottom 6% safe margin (`server/renderAudit.ts`). Findings show on the pack's Overview tab and never block approval.
   - **Bilingual Separation Rule**: Top-bar `TR | EN` toggle controls ONLY the app UI language; it must never overwrite a brand's own `outputLanguage` (`"EN"` | `"TR"`).

---

## 3. Codebase Structure
Stack: **React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Express 4 (`server.ts`) + SQLite (`node:sqlite`) + `@google/genai` + `playwright-core` + `ffmpeg-static`**. Tests: `node:test` via `tsx --test`.

- `server.ts`: Express + Vite dev middleware server on port `3000` (override with `PORT`). Loads `.env.local` then `.env`. Keeps every API key strictly server-side. Route groups:
  - `GET /api/health`
  - Gemini: `POST /api/gemini/{generate-pack, ideas, sharpen, review, hooks, generate-image}`
  - Storage: `/api/brands` (GET, POST, PUT/DELETE `/:id`), `/api/packs` (GET, POST, PUT/DELETE `/:id`, PATCH `/:id/status`), `/api/workspace/{active-brand, reset-demo, backup}`
  - Render: `GET /api/render/{capabilities, artifacts, artifacts/:packId}`, `POST /api/render/{carousel, reels, x-card, open-folder, upload-scene-media}`
  - Visual world: `POST /api/visual-world/{draft, samples, approve, plates/complete, scene}`
  - Publish: `GET /api/publish/{status, accounts, logs/:packId}`, `POST /api/publish/schedule`
  - Telegram: `GET /api/telegram/status`
- `server/`: `db.ts` (SQLite WAL, tables `brands`, `packs`, `workspace_meta`, `render_artifacts`, `publish_logs`), `renderWorker.ts`, `renderAudit.ts`, `zernioService.ts`, `telegramBridge.ts`, `visualWorldService.ts`, `worldReels.ts`, `packCritic.ts`, `promptRules.ts`, `modelFallback.ts`, each with a `*.test.ts`.
- `src/types/content.ts`: Core types (`BrandProfile`, `VisualWorld`, `ContentPack`, `XPost`, `CarouselSlide` + `CarouselSlideRole`, `ReelsBlueprint` + `captionPosition`, `PostAngle`, `FormatSelection`, `HookVariation`, `PackCostEstimate`, `QueueStatus`, `GuardrailReport`, `RenderAuditFinding`).
- `src/services/` (client bridges to the local server):
  - `geminiService.ts`: Gemini routes.
  - `storageService.ts`: `StorageAdapter` backed by the SQLite REST API.
  - `renderAdapter.ts`: `WorkerRenderPayload` builder and render calls (`local-worker` mode; `mock-preview` remains as a mode value).
  - `publishAdapter.ts`: Zernio publish bridge via `/api/publish/*` (`zernio-live` mode; `mock-schedule` remains as a mode value).
- `src/utils/`: `contentGuardrails.ts`, `studioHelpers.ts` (Playwright HTML generators, cost estimator, reordering, JSON import/export validation), `formatRouter.ts` (suggests X/carousel/reels per post angle, capped by brand `defaultFormats`, never overrides boxes the founder touched), `postAngles.ts`, `packOverview.ts`, `publishReview.ts`, `slideVisuals.ts`, `visualWorld.ts`, `worldSlides.ts`, `reelsWorld.ts`, each with a `*.test.ts`.
- `src/i18n/`: `LanguageContext.tsx`, `translations.ts` (EN/TR parity, `formatMessage` for `{placeholder}` strings) + `translations.test.ts`.
- `src/components/`: `Sidebar`, `TopContextBar`, `MissionCockpit`, `CreateStudio`, `ApprovalQueue`, `PackOverview`, `PublishReview`, `ScheduleCalendar`, `CarouselRenderer`, `ReelsStoryboard`, `BrandManager`, `VisualWorldPanel`, `SystemHandoff`.
- Local-only, gitignored: `data/` (SQLite DB), `renders/` (render output), `docs/superpowers/` (specs and plans), `.env.local`.

### Environment variables
`GEMINI_API_KEY` (required), `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GEMINI_IMAGE_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_LITE_FALLBACK_MODEL`, `FAL_KEY`, `ZERNIO_API_KEY`, `ZERNIO_API_BASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_ID`, `CHROME_EXECUTABLE_PATH`, `FFMPEG_PATH`, `PORT`, `HOST`, `DISABLE_HMR`. See `.env.example`.

---

## 4. Red Lines (Do Not Break)
- Preserve the Full Dark Mission-Control Cockpit aesthetic (CSS variables in `src/index.css`: `#0B0E14`, `#121722`, `#181F2E`, `#232C3F`, `#F1F5F9`, `#22C55E` live pipeline glow, `#3B82F6` primary action), typography (`DM Sans`, `Plus Jakarta Sans`, `Fraunces`, `JetBrains Mono`), and clean spacing while keeping each brand's `visualKit` Carousel preview true to its own colors.
- Every new UI label, button, tooltip, or error message MUST be added to **both** `EN` and `TR` in `src/i18n/translations.ts`, keeping `translations.test.ts` passing.
- NEVER expose `GEMINI_API_KEY`, `FAL_KEY`, `ZERNIO_API_KEY`, or `TELEGRAM_BOT_TOKEN` with a `VITE_` prefix to the client; all external API calls must originate from the server/worker layer.
- NEVER call `POST /api/workspace/reset-demo` against the founder's database: it deletes all brands, packs, render artifacts and publish logs and re-inserts the 3 demo brands.
- Avoid over-engineering; the system must run fast and quietly on a single local machine with one command (`npm run dev`).

---

## 5. Workflow & Roadmap

### Workflow
- Commands: `npm run dev` (server + Vite), `npm test`, `npm run lint` (`tsc --noEmit`), `npm run build`.
- Server code (`server.ts`, `server/*.ts`) does not hot-reload; restart `npm run dev` after editing it. Client code has Vite HMR.
- Feature process: brainstorm → spec in `docs/superpowers/specs/` → plan in `docs/superpowers/plans/` → TDD on a feature branch → `npm test` / `npm run lint` / `npm run build` → merge to `main` and push only when the founder explicitly says so.
- Conventional commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`). Never commit `.claude/`.

### Original roadmap (all done)
- **PHASE 0**: Local setup, `.env.local` loading, `package.json` scripts, `.aistudio/` cleanup, `AGENTS.md`/`CLAUDE.md`, lint & unit tests.
- **PHASE 1**: `data/queue.db` (SQLite WAL via `node:sqlite`, `server/db.ts`) + `/api/brands`, `/api/packs` & `/api/workspace/*` + `storageService.ts` swap.
- **PHASE 2**: Local render worker (`server/renderWorker.ts`: `playwright-core` 1080×1350 JPEG + `fal.ai` TTS/B-roll + Playwright/FFmpeg 1080×1920 30fps MP4) + `/api/render/*` + SQLite `render_artifacts` + `renderAdapter.ts` & UI wiring.
- **PHASE 3**: Live Zernio integration (`server/zernioService.ts`, `/api/publish/*`, SQLite `publish_logs`, guardrails pre-flight, `publishAdapter.ts` & UI wiring).
- **PHASE 4**: Telegram bot bridge (`server/telegramBridge.ts`, fail-closed single-founder `TELEGRAM_ALLOWED_CHAT_ID`, voice/text draft generation & inline Approve/Reject).

### Quality roadmap (`docs/superpowers/plans/2026-12-11-quality-roadmap.md`, local only)
- **A — Render audit** (Done): contrast/overflow/safe-margin findings on the Overview tab.
- **B — Format router** (Done): `src/utils/formatRouter.ts` + `CreateStudio.tsx`.
- **C — Model fallback** (Done): `server/modelFallback.ts`.
- **D — Alt text + cover A/B** (Next): per-slide `altText` in the carousel schema; 3 rendered cover hook variants side by side.
- **E — Pre-publish risk gate**: `src/utils/publishRisk.ts` (duplicates, cadence caps, engagement bait, hashtag stuffing, prompt leaks). Must land before F.
- **F — Zernio auto-post + performance loop**: last; check whether Zernio's analytics API is paid before starting.

Pending founder decisions (do not start unasked): regenerating EmlakSunum / Vitrin Homes sample images and plates (~$2.2), fal.ai Reels voiceover (needs `FAL_KEY` and a voice choice).
