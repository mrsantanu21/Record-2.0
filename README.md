# Record 2.0

**Adaptive Problem Reporting & Response Coordination Platform**
*"Start with the problem. Not the form."*

Record 2.0 is a full-stack incident reporting and coordinator triage platform built with React, TypeScript, Vite, Tailwind CSS, Express, SQLite (`node:sqlite`), and Google Gemini AI. Reporters can start with a natural-language description, photos, documents, live camera capture, voice input, or GPS location, complete one-at-a-time adaptive follow-up questions (with a manual adaptive fallback when AI is unavailable), track persisted report progress, and manage submitted reports. Authorized coordinators can triage incidents, update statuses, post public updates, and record confidential internal notes.

---

## Core Application Routes

| Route | Screen | Purpose |
|---|---|---|
| `/` | **Homepage** | Problem-first entry point, example prompts, rapid/conversation entry, tracking lookup |
| `/report/rapid` | **Rapid Evidence-First** | Natural-language prompt, inline camera/file/voice/GPS controls, one-at-a-time adaptive follow-up questions, and manual adaptive fallback |
| `/report/conversation` | **Adaptive AI Conversation** | Full conversational follow-up view powered by `AdaptiveRegistry` |
| `/report/preview` | **Report Review** | Inline editing of title, category, urgency, location, answers, and attachments before submission |
| `/report/success/:code` | **Submission Confirmation** | Persisted `REC-YYYY-NNNN` tracking code, clipboard copy, and submission summary |
| `/track/:code` | **Track Report** | Public status timeline (`Submitted → Under Review → In Progress → Resolved → Closed`), public updates, and evidence preview |
| `/my-reports` | **My Reports** | Reporter-side report history, search/filter, and pre-review deletion (`Submitted` only) |
| `/coordinator` | **Coordinator Workspace** | Access-code-protected triage queue, status transitions, public updates, confidential internal notes, and sound preferences |
| `/auth/callback`, `/auth/reset-password` | **Supabase Auth Callbacks** | PKCE email verification and password reset handlers (optional reporter accounts) |

---

## Architecture & Tech Stack

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS, React Router v7 (`react-router-dom`), Google Stitch 2.0 design tokens (`Public Sans`, `Source Code Pro`, Material Symbols Outlined)
- **Shared Contracts:** Zod v4 (`shared/schemas.ts`, `shared/reportDraft.ts`)
- **Backend:** Express 4 (`server/index.ts`, `server/app.ts`)
- **Database:** SQLite via Node.js `node:sqlite` (`server/db.ts`) with `WAL` mode, `foreign_keys = ON`, `busy_timeout = 5000`, and transactional migrations (`schema_migrations`)
- **AI Integration:** `@google/genai` (`server/services/geminiService.ts`) with Zod output validation, timeout, bounded retries, circuit breaker, secret redaction, and grounded observation vs. uncertainty separation
- **Optional Reporter Auth:** `@supabase/supabase-js` (PKCE) + `jose` JWKS (`ES256`/`RS256`) verification middleware (`server/middleware/supabaseAuth.ts`)

---

## Security & Reliability Highlights

- **Fail-Closed Coordinator Auth:** `COORDINATOR_ACCESS_CODE` is verified with SHA-256 + `crypto.timingSafeEqual`; returns `503` when unconfigured and `401` on invalid credentials.
- **Public vs. Confidential Isolation:** `internal_notes` are strictly restricted to coordinator-authenticated endpoints and never returned on `/api/incidents/:idOrCode` or `/track/:code`.
- **Report Deletion Locking:** Reporters can delete only `Submitted` (`review_locked = 0`) reports with a matching tracking code (`409 DELETE_LOCKED` once under coordinator review).
- **Attachment Security:** 9-type MIME allowlist (JPG, PNG, WEBP, GIF, PDF, TXT, CSV, DOC, DOCX), 5 MB per-file limit, 10-attachment limit, magic-byte/null-byte checks, randomized server filenames, path-containment verification, and 24-hour orphaned draft cleanup (`server/services/orphanCleanup.ts`).
- **Per-IP Rate Limiting:** In-memory rate limiters on `/api/coordinator/verify` (`10/15m`), `/api/ai/analyze` (`30/15m`), `/api/ai/structure` (`30/15m`), and `/api/uploads` (`30/15m`) with `Retry-After` headers and configurable `TRUST_PROXY`.

---

## Local Setup

1. **Prerequisites:** Node.js 22+ / 25 LTS (with `node:sqlite` support).
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in local values:
   ```bash
   cp .env.example .env
   ```
   Key variables (see `.env.example`):
   - `PORT` (default `3001`), `NODE_ENV`
   - `DATABASE_PATH` (default `./data/record.db`), `UPLOADS_DIR` (default `./uploads`)
   - `COORDINATOR_ACCESS_CODE` (required for `/coordinator`)
   - `GEMINI_API_KEY`, `GEMINI_MODEL` (optional; manual adaptive fallback works without it)
   - `SUPABASE_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (optional reporter auth; never expose `service_role` keys)
   - `TRUST_PROXY` (`false` by default)
4. **Run in development:**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173` (proxies `/api` and `/uploads` to `http://localhost:3001`)
   - Backend API: `http://localhost:3001`
5. **Production build & serve:**
   ```bash
   npm run build
   npx tsx server/index.ts
   ```
6. **Typecheck & Tests:**
   ```bash
   npm run typecheck
   npm test
   ```

> **Security Note:** Never commit `.env`, SQLite database files (`*.db`, `*.db-wal`, `*.db-shm`), backups, or `uploads/`.

---

## Project Documentation

- [PROJECT_MASTER_SPEC.md](./PROJECT_MASTER_SPEC.md)
- [TECHNICAL_ARCHITECTURE.md](./TECHNICAL_ARCHITECTURE.md)
- [FEATURE_PARITY_MATRIX.md](./FEATURE_PARITY_MATRIX.md)
- [DESIGN_IMPLEMENTATION_MAP.md](./DESIGN_IMPLEMENTATION_MAP.md)
- [DATABASE_AND_API_PLAN.md](./DATABASE_AND_API_PLAN.md)
- [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md)
- [RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md)
- [SUPABASE_AUTH_INTEGRATION_PLAN.md](./SUPABASE_AUTH_INTEGRATION_PLAN.md)
