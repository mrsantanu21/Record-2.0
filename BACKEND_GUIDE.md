# Record 2.0 — Backend Architecture & Hosting Guide

This guide explains how the Record 2.0 backend works and how to run, configure, and host it safely.

---

## 1. Backend File Map

| File | Responsibility |
|---|---|
| [server/index.ts](./server/index.ts) | Entry point: loads `.env`, initializes SQLite DB, creates Express app, starts 6-hour orphan upload cleanup scheduler, serves `dist/` in production, and handles `SIGINT`/`SIGTERM` graceful shutdown |
| [server/app.ts](./server/app.ts) | Express router, security headers, CORS, Multer file upload & magic-byte validation, coordinator auth (`crypto.timingSafeEqual`), rate limiters, and all `/api/*` endpoints |
| [server/db.ts](./server/db.ts) | SQLite (`node:sqlite`) connection, `WAL` mode, foreign keys, `busy_timeout = 5000`, transactional schema migrations (`schema_migrations`), and parameterized CRUD queries |
| [server/ai.ts](./server/ai.ts) | Thin facade delegating incident analysis and report structuring to `defaultGeminiService` |
| [server/services/geminiService.ts](./server/services/geminiService.ts) | `@google/genai` client with Zod output validation, timeout, bounded retries, circuit breaker, and image `inlineData` loading |
| [server/services/geminiErrors.ts](./server/services/geminiErrors.ts) | Error classification (`GEMINI_NOT_CONFIGURED`, `GEMINI_AUTHENTICATION_FAILED`, `GEMINI_TIMEOUT`, `GEMINI_INVALID_RESPONSE`, etc.) and secret redaction |
| [server/services/circuitBreaker.ts](./server/services/circuitBreaker.ts) | `CLOSED` / `OPEN` / `HALF_OPEN` circuit breaker protecting Gemini API calls |
| [server/services/retry.ts](./server/services/retry.ts) | Exponential backoff retry helper for transient AI failures |
| [server/services/orphanCleanup.ts](./server/services/orphanCleanup.ts) | Startup + 6-hour `.unref()` cleanup deleting unattached drafts (`incident_id IS NULL`) older than 24 hours safely using `BEGIN IMMEDIATE` + `SAVEPOINT` |
| [server/middleware/rateLimiter.ts](./server/middleware/rateLimiter.ts) | Bounded in-memory per-IP rate limiter (`429` + `Retry-After` header) |
| [server/middleware/supabaseAuth.ts](./server/middleware/supabaseAuth.ts) | Optional reporter JWT verifier using `jose` JWKS (`ES256`/`RS256`) |
| [shared/schemas.ts](./shared/schemas.ts) | Shared Zod v4 request/response validation schemas |

---

## 2. Database Schema (`node:sqlite`)

SQLite tables initialized by `createDatabase(DB_PATH)` in [server/db.ts](./server/db.ts):

- `schema_migrations`: Tracks applied migration versions.
- `incidents`: Stores `id`, unique `tracking_code` (`REC-YYYY-NNNN`), `title`, `category`, `original_description`, `ai_summary`, `location`, `occurred_at`, `urgency`, `severity_label`, `additional_details`, `answers_json`, `status`, `ai_source`, `review_locked`, `created_at`, `updated_at`.
- `attachments`: Stores metadata (`id`, nullable `incident_id` FK `ON DELETE CASCADE`, `original_name`, `stored_filename`, `mime_type`, `size_bytes`, `is_image`, `created_at`). Physical files live in `UPLOADS_DIR`.
- `status_history`: Publicly visible status transitions and reporter-facing updates (`incident_id` FK).
- `internal_notes`: Coordinator-only confidential notes (`incident_id` FK). Never returned on public endpoints.
- `app_settings`: JSON key-value store (used for sound notification preferences).

---

## 3. API Endpoints & Authorization

| Method & Path | Auth / Rate Limit | Purpose |
|---|---|---|
| `GET /api/health` | Public | Health check returning `ok`, `geminiConfigured`, `geminiCircuitState`, `coordinatorAuthConfigured` |
| `POST /api/coordinator/verify` | Public, `10 req / 15m` | Verifies `COORDINATOR_ACCESS_CODE` (`503` if unconfigured, `401` if invalid) |
| `GET /api/settings/sound` | Public | Reads sound notification preferences |
| `PUT /api/settings/sound` | Coordinator (`X-Coordinator-Code`) | Updates sound preferences |
| `POST /api/ai/analyze` | Public, `30 req / 15m` | Multimodal Gemini analysis of description + optional attachments; returns `manualFallbackAvailable: true` on failure |
| `POST /api/ai/structure` | Public, `30 req / 15m` | Structures description + follow-up answers into review-ready title/summary |
| `POST /api/uploads` | Public, `30 req / 15m` | Multipart upload (max 5 MB; JPG, PNG, WEBP, GIF, PDF, TXT, CSV, DOC, DOCX) with signature checks |
| `GET /api/attachments/:id` | Draft (`incident_id IS NULL`), Coordinator, or `?code=<trackingCode>` | Streams attachment file with path-containment check (`403` if unauthorized) |
| `POST /api/incidents` | Public | Creates incident + links up to 10 uploaded `attachmentIds` atomically |
| `GET /api/incidents` | `?scope=coordinator` (Coordinator) or `?codes=...` (Public) | Lists incidents; omits `internalNotes` for public queries |
| `GET /api/incidents/:idOrCode` | Public or `?scope=coordinator` (Coordinator) | Fetches single incident by ID or tracking code (`internalNotes` only when coordinator-scoped) |
| `PATCH /api/incidents/:id/status` | Coordinator | Transitions status (`Submitted → Under Review → In Progress → Resolved → Closed`) and optionally posts a public note |
| `POST /api/incidents/:id/notes` | Coordinator | Adds a confidential internal note |
| `DELETE /api/incidents/:id` | Coordinator OR matching tracking code (`Submitted` & unlocked only) | Deletes incident and cleans up its attachment files (`409 DELETE_LOCKED` if under review) |

---

## 4. Environment Variables

Configure on your host (see [.env.example](./.env.example); never commit `.env`):

- **Required for production:**
  - `NODE_ENV=production`
  - `PORT=3001` (or host-assigned port)
  - `DATABASE_PATH=./data/record.db` (must be on persistent disk)
  - `UPLOADS_DIR=./uploads` (must be on persistent disk)
  - `COORDINATOR_ACCESS_CODE` (strong secret; coordinator endpoints fail closed with `503` if unset)
- **Optional AI & Proxy:**
  - `GEMINI_API_KEY` (if omitted, manual adaptive fallback remains active)
  - `GEMINI_MODEL` (e.g., `gemini-3.5-flash-lite`)
  - `TRUST_PROXY` (`false` by default; set to `1` only behind a trusted reverse proxy so rate limiting reads client IP safely)
- **Optional Reporter Auth (Supabase JWKS):**
  - `SUPABASE_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`

---

## 5. Hosting & Operations Checklist

1. **Runtime:** Node.js 22+ / 25 LTS (tested on `v25.6.1` with built-in `node:sqlite`).
2. **Build & Start:**
   ```bash
   npm install
   npm run build
   npx tsx server/index.ts
   ```
   When `dist/` exists, `server/index.ts` serves both the API (`/api/*`) and the compiled frontend SPA on the same origin.
3. **Single-Instance Architecture:** Because SQLite and the in-memory rate limiter are per-process, host Record 2.0 as a single Node.js instance with persistent disk mounted for `DATABASE_PATH` and `UPLOADS_DIR`.
4. **HTTPS:** Terminate TLS at your reverse proxy (e.g., Nginx, Caddy, Cloudflare, or PaaS load balancer) so browser camera, microphone, geolocation, and clipboard APIs work in a secure context.
5. **Healthcheck & Shutdown:** Point health probes to `GET /api/health` and send `SIGTERM` for graceful HTTP + SQLite + cleanup-scheduler shutdown.
6. **Backups:** Back up the SQLite database (using `.backup` / `VACUUM INTO`) together with `UPLOADS_DIR` so database records and files stay consistent.
