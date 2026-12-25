# Squadpost — Project Context & Engineering Guide

## 0. Communication Rule
- All explanations, reports, status updates, and questions to the user MUST be written in **Turkish**.
- Keep code identifiers, file paths, technical terms, and schema/JSON field names intact as needed.

---

## 1. Project Overview
Squadpost is a **local-first**, **human-in-the-loop** multi-brand content production studio built for a single solo founder managing several distinct projects (SaaS, developer tools, B2C brands) across **X (Twitter)** and **Instagram (Carousels & 20–30s Reels)** from one central workspace.

- **End User**: Single user (project owner) running locally on one machine.
- **Brands**: The founder's local database (`data/queue.db`) holds 6 brands (EmlakSunum, Vitrin Homes, Fırlat, Toolmark, Zodyaq, Evliyo) and 3 `ai_influencer` character profiles (Mocha & Donny, Lara · Zodyaq, moti.loop). `src/data/seedData.ts` holds 3 generic demo brands that are only inserted into an empty database or by `POST /api/workspace/reset-demo`.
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
     - `GEMINI_LITE_MODEL` = `gemini-3.5-flash-lite`: pack critique, post ideas (`/api/gemini/ideas`), cliché sharpening (`/api/gemini/sharpen`), 3-hook generation (`/api/gemini/hooks`, platforms `x`, `reels` and `carousel` cover; per-platform rules in `buildHookPlatformRules`), and prompt helpers inside `/api/render/x-card` and `/api/gemini/generate-image`.
     - `GEMINI_IMAGE_MODEL` = `gemini-3.1-flash-image`: slide images and visual world plates.
     - Fallbacks (`server/modelFallback.ts`, installed in `getAiClient()`): on a 429/503-style error a text call is retried once on `GEMINI_FALLBACK_MODEL` = `gemini-3.8-flash` or `GEMINI_LITE_FALLBACK_MODEL` = `gemini-3.1-flash-lite`. The image model has no fallback. Setting a fallback equal to its primary disables it.
     - Every Gemini call times out after 180 s (`GEMINI_TIMEOUT_MS` in `server/modelFallback.ts`); routes answer 504.
     - Every successful call logs its model and token counts (`[gemini] … tokens in= out= thinking= total=`) to the server console; prompts and responses are never logged.
   - **`fal.ai` (single `FAL_KEY`, zero fixed subscriptions, optional)**: Reels voiceover (`fal-ai/elevenlabs/tts/eleven-v3`) and 3–5s 9:16 B-roll clips (`fal-ai/wan/v3/text-to-video`) exclusively for `ai_broll_hook` scenes. Without `FAL_KEY` the worker renders a local preview without voiceover/B-roll.
   - **Zernio API v2** (`https://api.zernio.com/v2`, override with `ZERNIO_API_BASE_URL`; v1 ends 2027-03-07): X + Instagram posting without our own Meta/X developer apps. Client in `server/zernioService.ts` (accounts, presigned media upload, create/get/delete post, 30 s timeout, v2 error codes). Not connected yet: the founder has no paid plan, so everything is tested against fake clients and a local fake server.
   - **Auto-post path** (`POST /api/publish/schedule`, `server/publishService.ts`, `src/utils/publishPlan.ts`): pack and brand come from SQLite (a sent pack is saved first as a content save); only `approved` or `scheduled` packs can be scheduled; the founder picks targets. Each target (`x`, `carousel`, `reels`) becomes its own Zernio post in `remote_posts` (pack + target key) with an `Idempotency-Key` hashed from the body; uploaded media URLs are remembered by content hash in `uploaded_media`, so a retry sends the same body. Live dispatch refuses missing renders and stale X card or carousel renders (Reels: missing only, no staleness check yet), skips unconnected accounts and already-published targets, and cancels the pack's pending Zernio posts before a live reschedule (not yet when no target is left to send live). `dryRun: true` returns the exact bodies, problems, notes and risks without calling Zernio. X threads go in `platformOptions.threadItems` (v2 placement not confirmed in Zernio's docs); `bioOrReplyNote` is never auto-posted. Instagram posts send `isAiGenerated` when the pack's `aiImagery` flag is set.
   - **Status sync**: `syncRemotePosts` runs on start, hourly and via `POST /api/publish/sync`; a pack becomes `posted` once every post sent to Zernio is published, and post URLs fill empty `postedLinks` only. Moving a pack out of `scheduled`, deleting it, deleting its brand or a demo reset first cancels its pending Zernio posts and is refused (`remote_cancel_failed`) if a cancel fails.

4. **Cost & Quality Rules**
   - **X (Twitter)**: NEVER place external URLs inside `xPost.mainPost` (link-free posts are ~$0.015; posts with links cost ~$0.20 and suffer lower reach). Place links only in `bioOrReplyNote`. Keep `mainPost` strictly under 270 characters.
   - **Instagram Carousel**: Render `1080×1350` HTML locally via `playwright-core` (local Chrome/Chromium) into JPEGs at $0 cost, using the brand's `visualKit` and slide role (`cover` | `body` | `cta`).
   - **Instagram Reels (20–30s, ~55–75 spoken words, ~140 WPM)**: Do NOT generate the entire video with AI video models. Scene cards and captions (`captionPosition: 'bottom' | 'center'`) are rendered with Playwright and composited with screen captures and optional `fal.ai` TTS/B-roll by FFmpeg (`ffmpeg-static` or `FFMPEG_PATH`) at `1080×1920`, 30fps. Carousel and Reels output go to `renders/<brandId>/<brand-and-title slug>-<pack id slug>/` (`buildWorkerRenderPayload`), one folder per pack (a new title or brand name starts a new folder). Render writes outside `renders/` are refused, since the render routes accept pack and brand from the request body. One Reels render per work folder at a time: a second request gets 409 (`RenderBusyError`). (The payload field is still named `remotionReelsJob` / engine `remotion-ffmpeg`; Remotion itself is not used.)
   - **Render audit**: every carousel slide and X card render is checked for low contrast, text overflow and text inside the top/bottom 6% safe margin (`server/renderAudit.ts`). Findings show on the pack's Overview tab and never block approval.
   - **Carousel alt text**: derived from each slide as the render draws it (`src/utils/altText.ts` on `resolveSlideVisual`: headline, body and only the proof items of the slide's own template, clipped the same way), never generated by Gemini; `CarouselSlide.altText` holds only a founder-written override, which guardrails also scan. Carousel renders write `alt-text.md` next to the JPEGs (not part of the media files sent to Zernio).
   - **Cover A/B**: the carousel editor's "Cover variants" button generates 3 cover headlines and previews them in-browser with the brand's real cover design; choosing one replaces only the cover headline (`src/utils/coverHooks.ts`). Variants are not render-audited until the chosen cover is rendered.
   - **Pre-publish risk gate** (`src/utils/publishRisk.ts`, pure, $0): duplicate copy vs the same brand's scheduled/approved/posted packs (word overlap ≥80% red, ≥60% yellow), cadence per brand within ±24h of scheduled and posted packs (at `scheduledFor`, else `postedAt`) (X > 3 or Instagram > 2 posts red; carousel and reels count separately), hashtags on X (red) or > 2 in an IG caption (yellow), engagement bait (yellow), prompt leaks (red). The schedule gate weighs only the targets being scheduled. `POST /api/publish/schedule` returns 409 with `risks` on any red risk unless the request has `acceptRisks: true`; the UI shows content risks in the pack's Checks panel and a "schedule anyway" confirmation on 409. Thresholds are our conservative defaults, not platform-published limits. The hard guardrails (X link, 270 chars, forbidden words) still apply after confirmation.
   - **Render fonts**: DM Sans, Plus Jakarta Sans, Fraunces and JetBrains Mono ship as woff2 (latin + latin-ext, OFL licenses alongside) in `public/render-fonts/`. Render templates embed `RENDER_FONT_STYLE` (`src/utils/renderFonts.ts`): the browser preview loads the files from the app origin, and `setPageHtml` (`server/renderWorker.ts`) inlines them as data URIs before every `page.setContent`, then waits up to 5 s for them and logs a warning if they are not ready. Render HTML never links Google Fonts.
   - **Pack edits**: `App.tsx` saves edits with a 500 ms debounce through `src/utils/pendingSaves.ts`. On `pagehide` or when the tab turns hidden, pending edits go out with `fetch` `keepalive` (64 KB shared body budget, then a normal fetch). Only one save per pack is in flight, so saves land in edit order (except on `pagehide`/hidden, when queued edits go out at once). A failed save retries after 5 s unless a newer edit of that pack exists; a 404 drops every queued edit of that pack. New packs are created with `POST /api/packs`; `PUT /api/packs/:id` answers 404 for an unknown pack, so a late save cannot recreate a deleted one. Content saves never change `status` or `scheduledFor`; only `PATCH /api/packs/:id/status` and the publish route do. `scheduledFor` is cleared when a pack moves to any status but `scheduled` or `posted`. The PATCH route never sets `scheduled` (only the publish route does, through the risk gate and guardrails) and takes no date (409 `invalid_status_change`).
   - **Posted status**: an approved or scheduled pack can be marked `posted` after the founder posts it by hand (the server refuses other states with 409 `invalid_status_change`). The server sets `postedAt` through `PATCH /api/packs/:id/status` (cleared when the pack leaves `posted`). `postedLinks` (`x`, `carousel`, `reels`) are saved with content saves; only `http(s)` URLs are stored or rendered (`src/utils/posting.ts`). The calendar shows posted packs on their day.
   - **Trend ideas (drafts only)**: `POST /api/gemini/trend-ideas` (`server/trendService.ts`) runs for a brand only when `customMetadata.trendKeywords` is filled (Brand Manager "Trend topics", up to 8). Call 1 is a Google Search grounded call on `GEMINI_MODEL` whose prompt asks for the last 30 days (`TREND_WINDOW_DAYS`; returned dates are not filtered in code) (needs a paid-tier key, else 400 `grounding_unavailable`); each news line keeps only a source the grounding metadata names for it, and news a trend pack of any brand used in the same window is dropped (word overlap ≥ 0.6). Call 2 on the lite model is asked for 3-5 ideas tied to item numbers; the server keeps up to 5 valid ones and answers 502 only when none is left. Create Studio shows each idea's source link and Google's search suggestions in a sandboxed iframe (required by the grounding terms). A pack made from a trend idea keeps `trendSource` (`packs.trend_source_json`, http(s) only), shown on Overview; `buildPublishPlan` never plans its X post (`trend_manual`, warning `trend_manual:x`) because X's automation rules forbid automatic posts about trending topics. No automatic run: the founder presses the button about once a month; Zodyaq is meant to stay without trend topics.
   - **Episode Studio (Trend Radar slice 1a)**: a profile keeps a character set `BrandProfile.cast` (max 4 members, each with an English `look` copied word for word into every video prompt, a Flow `@name` and max 4 reference images; both limits are enforced in `CastEditor` only, not by `PUT /api/brands/:id`) and a `productionPath` (`flow` | `blender`). `projectType === 'ai_influencer'` profiles are listed under Brand Manager's Characters tab. Create Studio's Episode mode calls `POST /api/episodes/plan`: Gemini writes a renderer-agnostic `ShotPlan` (≤20 s; hook, escalation, cliffhanger or payoff; length by dramatic turns; 140 wpm word budget; validated by `validateShotPlan` with one retry, else 502 `plan_invalid`), stored on the pack as `production` (`packs.production_json`). Squadpost never renders the animation: the Production panel follows the founder's Flow method (decided 2026-12-24): one scene start image prompt (Nano Banana 3, 0 credits) from the character references, then one clip per shot that starts from the scene image or the previous clip's last frame, at most 4 clips (prompts from templates in `src/utils/flowClips.ts`; Veo 3.1 Lite shots are exactly 4 s at 10 credits each, Omni Flash 1.2 only when characters must speak, shots 3-5 s at 3 credits/s; credit constants from Flow's credits page, checked 2026-12-23; Lite accepting a start frame on 4 s clips is not yet verified). Per-character reference image prompts remain for characters without a reference or a Blender export (`shot-plan.json` + `brief.md`). The founder uploads the finished MP4 (`POST /api/episodes/:packId/video`), which becomes the pack's `reels` render artifact, so approval, the risk gate and publishing are unchanged. Before export or upload the client flushes the pack's pending save (`flushPackSave` in `App.tsx`). Cockpit shows this month's estimated Flow credits for clips marked produced.
   - **Trend-based episode suggestions (slice 1b, button only)**: `POST /api/episodes/suggestions` needs `YOUTUBE_API_KEY` (free YouTube Data API v3 key, server-side), the profile's trend topics and a cast. Per topic (max 8) it searches Shorts from the last 14 days (`server/youtubeTrends.ts`, ~102 quota units per topic of the free 10,000/day), ranks them by views per subscriber with one video per channel (`src/utils/trendScore.ts`), sends the top 3 YouTube URLs to Gemini (`analyzeShort`, `fileData`, no download) and has the lite model adapt their structure to the profile's own characters (`suggestEpisodes`; never the source's characters, names or lines). Evidence links come from the YouTube data, never from Gemini. Results are cached per profile for the day in `episode_suggestions` ("Refresh" bypasses it), an empty result too. A pack made from a suggestion keeps the evidence in `production.evidence`, shown on Overview.
   - **Bilingual Separation Rule**: Top-bar `TR | EN` toggle controls ONLY the app UI language; it must never overwrite a brand's own `outputLanguage` (`"EN"` | `"TR"`).

---

## 3. Codebase Structure
Stack: **Node 24 (`engines`) + React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Express 4 (`server.ts`) + SQLite (`node:sqlite`) + `@google/genai` + `playwright-core` + `ffmpeg-static`**. Tests: `node:test` via `tsx --test`.

- `server.ts`: Express + Vite dev middleware server on port `3000` (override with `PORT`). Loads `.env.local` then `.env`. Keeps every API key strictly server-side. `createApp({ db, rootDir, backupDir, telegramBridge })` builds the Express app with every path passed in; `startServer()` adds listening, Vite, Telegram, the daily backup and SIGINT/SIGTERM, and runs only when `server.ts` is the entry script. Route tests live in `server/app.test.ts` (temp folder and DB, API keys blanked before `.env.local` loads). `/renders` serves SVG files with a sandboxing `Content-Security-Policy`. Route groups:
  - `GET /api/health`
  - Gemini: `POST /api/gemini/{generate-pack, ideas, trend-ideas, sharpen, review, hooks, generate-image}`
  - Storage: `/api/brands` (GET, POST, PUT/DELETE `/:id`), `/api/packs` (GET, POST, PUT/DELETE `/:id`, PATCH `/:id/status`), `/api/workspace/{active-brand, reset-demo, backup}`
  - Render: `GET /api/render/{capabilities, artifacts, artifacts/:packId}`, `POST /api/render/{carousel, reels, x-card, open-folder, upload-scene-media}`
  - Visual world: `POST /api/visual-world/{draft, samples, approve, plates/complete, scene}`
  - Publish: `GET /api/publish/{status, accounts, logs/:packId, remote/:packId}`, `POST /api/publish/{schedule, sync}`
  - Telegram: `GET /api/telegram/status`
  - Episodes: `POST /api/episodes/{plan, look, suggestions}`, `POST /api/episodes/:packId/{export-blender, video}`
- `server/`: `db.ts` (SQLite WAL, tables `brands`, `packs`, `workspace_meta`, `render_artifacts`, `publish_logs`, `remote_posts`, `uploaded_media`, `episode_suggestions`), `publishService.ts` (hard guardrails, dispatch, cancel, status sync), `renderWorker.ts` (Chrome keeps its sandbox except on Linux, `chromeLaunchArgs`), `renderAudit.ts`, `zernioService.ts`, `telegramBridge.ts`, `visualWorldService.ts`, `worldReels.ts`, `packCritic.ts`, `promptRules.ts`, `modelFallback.ts`, `trendService.ts`, `episodeService.ts` (episode plan, character look, short analysis and suggestion prompts), `youtubeTrends.ts`, each with a `*.test.ts`. Also:
  - `localGuard.ts`: `Host` must be `localhost` or an IP literal, and a write (not GET/HEAD/OPTIONS) whose `Origin` differs from `Host` gets 403. Clients without `Origin` (curl, node fetch) pass.
  - `backup.ts`: daily `VACUUM INTO` copy to `data/backups/queue-YYYY-MM-DD.db` (checked on start and hourly by `startDailyBackups`, last 14 kept) and a copy before `reset-demo`; if that copy fails, the reset is cancelled with 500.
- `src/types/content.ts`: Core types (`BrandProfile`, `VisualWorld`, `ContentPack`, `XPost`, `CarouselSlide` + `CarouselSlideRole`, `ReelsBlueprint` + `captionPosition`, `PostAngle`, `FormatSelection`, `HookVariation`, `PackCostEstimate`, `QueueStatus`, `GuardrailReport`, `RenderAuditFinding`).
- `src/services/` (client bridges to the local server):
  - `geminiService.ts`: Gemini routes.
  - `storageService.ts`: `StorageAdapter` backed by the SQLite REST API.
  - `renderAdapter.ts`: `WorkerRenderPayload` builder and render calls (`local-worker` mode; `mock-preview` remains as a mode value).
  - `publishAdapter.ts`: client for `/api/publish/*` (schedule, dry-run preview, remote posts, accounts, sync); errors keep the server's `code`, translated by `src/utils/publishErrors.ts`.
- `src/utils/`: `contentGuardrails.ts`, `studioHelpers.ts` (Playwright HTML generators, cost estimator, reordering, JSON import/export validation), `formatRouter.ts` (suggests X/carousel/reels per post angle, capped by brand `defaultFormats`, never overrides boxes the founder touched), `altText.ts`, `coverHooks.ts`, `publishRisk.ts`, `postAngles.ts`, `packOverview.ts`, `publishReview.ts`, `slideVisuals.ts`, `visualWorld.ts`, `worldSlides.ts`, `reelsWorld.ts`, `renderFonts.ts`, `pendingSaves.ts`, `posting.ts`, `publishPlan.ts`, `publishErrors.ts`, `trendScore.ts`, `castMigration.ts` (legacy persona character → `cast[0]`, run on DB open and brand save), `episodeRules.ts`, `flowClips.ts`, each with a `*.test.ts` (`renderFonts` is tested in `server/renderFonts.test.ts`).
- `src/i18n/`: `LanguageContext.tsx`, `translations.ts` (EN/TR parity, `formatMessage` for `{placeholder}` strings) + `translations.test.ts`.
- `src/components/`: `Sidebar`, `TopContextBar`, `MissionCockpit`, `CreateStudio`, `ApprovalQueue`, `PackOverview`, `PublishReview`, `PublishRiskList`, `ScheduleCalendar`, `CarouselRenderer`, `ReelsStoryboard`, `BrandManager`, `CastEditor`, `ProductionPanel`, `VisualWorldPanel`, `SystemHandoff`.
- Local-only, gitignored: `data/` (SQLite DB and `data/backups/`), `renders/` (render output), `docs/superpowers/` (specs and plans), `.env.local`.

### Environment variables
`GEMINI_API_KEY` (required), `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GEMINI_IMAGE_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_LITE_FALLBACK_MODEL`, `FAL_KEY`, `ZERNIO_API_KEY`, `ZERNIO_API_BASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_ID`, `YOUTUBE_API_KEY`, `CHROME_EXECUTABLE_PATH`, `FFMPEG_PATH`, `PORT`, `HOST`, `DISABLE_HMR`. See `.env.example`.

---

## 4. Red Lines (Do Not Break)
- Preserve the Full Dark Mission-Control Cockpit aesthetic (CSS variables in `src/index.css`: `#0B0E14`, `#121722`, `#181F2E`, `#232C3F`, `#F1F5F9`, `#22C55E` live pipeline glow, `#3B82F6` primary action), typography (`DM Sans`, `Plus Jakarta Sans`, `Fraunces`, `JetBrains Mono`), and clean spacing while keeping each brand's `visualKit` Carousel preview true to its own colors.
- Every new UI label, button, tooltip, or error message MUST be added to **both** `EN` and `TR` in `src/i18n/translations.ts`, keeping `translations.test.ts` passing.
- NEVER expose `GEMINI_API_KEY`, `FAL_KEY`, `ZERNIO_API_KEY`, `TELEGRAM_BOT_TOKEN`, or `YOUTUBE_API_KEY` with a `VITE_` prefix to the client; all external API calls must originate from the server/worker layer.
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
- **D — Alt text + cover A/B** (Done): `src/utils/altText.ts` + `alt-text.md` render output; `src/utils/coverHooks.ts` + in-browser cover variant previews.
- **E — Pre-publish risk gate** (Done): `src/utils/publishRisk.ts` + 409 gate on `/api/publish/schedule` + `PublishRiskList`.
- **F — Zernio auto-post + performance loop**: auto-post readiness done 2026-12-23 at the founder's request (`docs/superpowers/plans/2026-12-23-auto-post-ready.md`); Zernio is still not connected. Publishing stays manual until the founder sets `ZERNIO_API_KEY`: `/api/publish/schedule` only marks the pack scheduled in SQLite (`local-schedule-only`) and the founder posts using the copy buttons, rendered JPEGs/MP4 and `alt-text.md`, then marks the pack `posted` and pastes the post links. To switch on: connect accounts in Zernio (2 free), add X prepaid balance, set the key, pick accounts in Brand Manager, run one dry-run preview and one real test. The performance loop is not started; do not start it unasked.

### Trend Radar (`docs/superpowers/specs/2026-12-23-trend-radar-skeleton-design.md`, `docs/superpowers/plans/2026-12-23-episode-studio.md`, local only)
- **Slice 1a — Episode Studio** (Done, merged 2026-12-24): character sets, episode plans, Flow/Blender production steps, MP4 upload, credit estimate.
- **Slice 1b — trend-based episode suggestions** (Done, merged 2026-12-24; first live run with a real `YOUTUBE_API_KEY` pending).
- Later slices (popular video breakdown, trend panel, weekly suggestions, Blender automation, feedback loop) start only when the founder asks.

The founder does not use the Telegram bridge: it stays inactive (no `TELEGRAM_*` env); do not propose setting it up or build Telegram-specific features.

Pending founder decisions (do not start unasked): EmlakSunum has 2 of 11 world images disabled by QA (faces); regenerating them is optional (~$0.2). fal.ai Reels voiceover (needs `FAL_KEY` and a voice choice; the founder will do this later).
