# Record 2.0 — Technical Architecture

## 1. High-Level Stack (Verified from Original Record `main` @ `1c828ac`)
- **Frontend:** React 18 (`^18.3.1`), TypeScript (`^5.7.2`), Vite (`^6.0.5`), React Router DOM v6 (`^6.28.0`), Tailwind CSS (`^3.4.16`).
- **Backend:** Node.js + Express (`^4.21.2`), TypeScript (`tsx` for dev/test), Multer (`^1.4.5-lts.1`) for multipart file uploads.
- **Database:** Built-in Node.js SQLite (`node:sqlite` `DatabaseSync`) with WAL mode (`PRAGMA journal_mode = WAL;`) and foreign keys enabled (`PRAGMA foreign_keys = ON;`).
- **Validation & Shared Contracts:** Zod (`^3.24.1`) in `shared/schemas.ts` and shared draft logic in `shared/reportDraft.ts`.
- **AI Integration:** `@google/genai` (`^1.0.0`), default model `gemini-3.5-flash-lite` (configurable via `GEMINI_MODEL`).
- **Testing:** Node.js native test runner via `tsx --test server/tests/*.test.ts`.

---

## 2. Frontend Architecture
### Routing (`src/App.tsx` -> Record 2.0 Stitch Mapping)
- `/` — `WelcomeHome` (Direct problem intake + examples + categories + trust section)
- `/report/rapid` — `RapidEvidenceReporting` (Evidence-first photo/camera upload + location + quick submit)
- `/report/conversation` — `AdaptiveConversation` (AI-generated contextual follow-up components)
- `/report/preview` — `ReportPreview` (Editable structured review before final submission)
- `/report/success/:code?` — `SubmissionSuccess` (Tracking code confirmation & next steps)
- `/track/:code?` — `ReportTracking` (Status timeline, public updates, evidence viewer, review-locked delete)
- `/my-reports` — `MyReports` (Local device `localStorage` report history + search/filter + delete)
- `/coordinator` — `CoordinatorWorkspace` (Access-code gated triage queue, status transitions, internal notes, sound settings)
- `*` — Redirect to `/` (Note: `/report` from v1 may optionally redirect to `/` or `/report/conversation` for backwards compatibility).

### State Management & Contexts
- `ThemeContext`: Light/dark theme toggle.
- `ReportContext`: Manages `ReportDraftState` in `sessionStorage` (`record_active_draft_v1`) and submitted tracking codes in `localStorage` (`record_my_report_codes_v1`). Uses `shared/reportDraft.ts` helpers (`applyAnalysisToDraft`, `applyAnswerToDraft`).
- `NotificationContext`: Toast queue (max 4, deduplicated within 4s) + Web Audio/sound feedback via `soundManager.ts`, synced with `/api/settings/sound`.

### Client Utilities
- `src/lib/api.ts`: Typed `fetch` wrapper with `ApiError` (`status`, `code`, `manualFallbackAvailable`) and Zod validation on AI responses.
- `src/lib/uploadValidation.ts`: Client-side pre-validation (max 10 files, 5 MB/file, MIME whitelist, duplicate detection).
- `src/lib/voiceAndGeo.ts`: Browser `SpeechRecognition` / `webkitSpeechRecognition` wrapper (`createVoiceCapture`) + `navigator.geolocation.getCurrentPosition` (`detectBrowserLocation`) + date formatters.

---

## 3. Backend Architecture
### Server Entry & Static Serving (`server/index.ts`)
- Loads `.env` via `dotenv/config`.
- Initializes SQLite database (`DATABASE_PATH`, default `./data/record.db`) and uploads directory (`UPLOADS_DIR`, default `./uploads`).
- Serves built Vite `dist/` in production with SPA fallback to `dist/index.html`.

### Security & Middleware (`server/app.ts`)
- CORS enabled (`cors()`).
- Security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- JSON body limit: `2mb`.
- **Upload Security:** Multer disk storage with randomized filenames (`${Date.now()}-${uuid8}${ext}`), 5 MB limit, MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `application/pdf`, `text/plain`, `text/csv`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`), and **magic-byte verification** (`validateImageContent`) for JPEG, PNG, WEBP, GIF.
- **Attachment Access Control:** `GET /api/attachments/:id` requires either `incident_id IS NULL` (unattached draft), valid `X-Coordinator-Code`, or matching `?code=REC-...` tracking code. Uses `path.resolve` + `startsWith` path-traversal guard.

### Resilient Gemini AI Service (`server/services/geminiService.ts`)
- **Retry Policy (`retry.ts`):** Configurable via `GEMINI_MAX_RETRIES` (default 3), exponential backoff (`500ms` to `8000ms`), request timeout (`15000ms`).
- **Circuit Breaker (`circuitBreaker.ts`):** `CLOSED` -> `OPEN` after `GEMINI_CIRCUIT_THRESHOLD` (default 5) transient failures -> `HALF_OPEN` after `GEMINI_CIRCUIT_RECOVERY_MS` (default 30s) with single probe.
- **Error Classification & Secret Redaction (`geminiErrors.ts`):** Maps provider errors to typed `GeminiServiceError` codes (`GEMINI_NOT_CONFIGURED`, `GEMINI_AUTHENTICATION_FAILED`, `GEMINI_RATE_LIMITED`, `GEMINI_QUOTA_EXCEEDED`, `GEMINI_NETWORK_ERROR`, `GEMINI_TIMEOUT`, `GEMINI_PROVIDER_UNAVAILABLE`, `GEMINI_INVALID_RESPONSE`, `GEMINI_INTERNAL_ERROR`) and redacts `AIza...`, `Bearer ...`, `GEMINI_API_KEY=...`, and `?key=...` from logs/causes.
- **Strict Grounding:** Prompts enforce separating observed visual facts from user claims, never diagnosing medically, never identifying individuals, and flagging uncertainties.
