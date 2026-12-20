<div align="center">

# Record 2.0

### Adaptive Problem Reporting & Response Coordination Platform

**"Start with the problem. Not the form."**

[![Live App](https://img.shields.io/badge/Live%20App-record--2.vercel.app-2563eb?style=for-the-badge)](https://record-2.vercel.app/)
[![GitHub](https://img.shields.io/badge/GitHub-mrsantanu21%2FRecord--2.0-18181b?style=for-the-badge&logo=github)](https://github.com/mrsantanu21/Record-2.0)
[![React](https://img.shields.io/badge/React-18.3-087ea4?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.0-646cff?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003b57?style=flat-square&logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)
[![Zod](https://img.shields.io/badge/Zod-4.6-3e67b1?style=flat-square)](https://zod.dev/)
[![Gemini](https://img.shields.io/badge/Google%20Gemini-AI%20Triage-4285f4?style=flat-square&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20PKCE-3ecf8e?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)

</div>

---

## Overview

**Record 2.0** is a full-stack incident reporting and response coordination platform built to make reporting unexpected situations simple, fast, and evidence-driven. Instead of forcing people through rigid multi-page administrative forms, Record lets anyone begin with natural language, a photograph, or a document—and adapts its follow-up questions to the situation.

It supports reporting across real-world scenarios including accidents and emergencies, health-related incidents, theft and security issues, infrastructure and utility failures, workplace hazards, and other unexpected events requiring coordinated attention.

---

## Problem and Solution

| Traditional Reporting Friction | How Record 2.0 Solves It |
|---|---|
| **Too many upfront fields** overwhelm stressed reporters | **Problem-first entry:** start with a short sentence, photo, or file |
| **Unclear category dropdowns** force users to guess taxonomy | **AI-assisted triage:** Gemini suggests category, urgency, and title with user confirmation |
| **Repetitive data entry** across steps | **Single adaptive draft:** `ReportContext` preserves descriptions, answers, location, and uploads |
| **Disconnected evidence and context** | **Multimodal grounding:** uploaded images are analyzed alongside user text while keeping AI observations separate from confirmed facts |
| **All-or-nothing AI dependency** | **Manual adaptive fallback:** if Gemini is unavailable (`503`), simple one-at-a-time fallback questions keep reporting moving without traditional forms |

---

## Product Experience

1. **Choose how to start (`/`):** Enter a problem description, pick an example prompt, jump into Rapid Evidence-First mode, or look up an existing tracking code.
2. **Describe or attach evidence (`/report/rapid`):** Write what happened naturally, use voice input, capture a photo with the device camera, upload files, or attach a location.
3. **Answer adaptive follow-ups:** Gemini generates context-aware follow-up questions rendered one at a time via `AdaptiveRegistry` (or use the full conversation view at `/report/conversation`). Previous answers remain editable at any time.
4. **Review & edit (`/report/preview`):** Inspect and edit the title, category, urgency, location, follow-up answers, and attachments before submitting.
5. **Receive a tracking code (`/report/success/:code`):** Every submission generates a unique `REC-YYYY-NNNN` tracking code stored in SQLite.
6. **Track progress (`/track/:code`):** View the real-time status timeline (`Submitted → Under Review → In Progress → Resolved → Closed`), public coordinator updates, and evidence previews.
7. **Manage local reports (`/my-reports`):** View reports saved on the device, filter by status, and delete eligible reports before coordinator review begins.

> **Anonymous vs. Authenticated Experience:** Anyone can submit and track reports anonymously using tracking codes stored locally in `localStorage`. Optional reporter sign-in/registration via Supabase Auth (`PKCE`) is integrated in the header and `/auth/*` routes; full server-side account-owned incident filtering (`reporter_user_id`) is designed in [SUPABASE_AUTH_INTEGRATION_PLAN.md](./SUPABASE_AUTH_INTEGRATION_PLAN.md) as a planned next step.

---

## Feature Set

- **Adaptive Incident Reporting:** Dynamically renders 10 validated input types (`location_confirmation`, `single_choice_chips`, `multiple_choice_chips`, `safety_risk_cards`, `short_text`, `multiline_text`, `datetime`, `image_upload`, `attachment_upload`, `voice_input`) through `AdaptiveRegistry`.
- **Evidence-First Workflow:** Supports camera capture (`getUserMedia`) and multi-file uploads directly alongside natural-language descriptions without auto-generating fake descriptions from photos.
- **Grounded Gemini Analysis:** Separates `observedFromImage`, `visibleHazards`, and `uncertainties` from user-confirmed facts, backed by timeouts, bounded retries, a circuit breaker, and secret redaction.
- **Voice & Location Support:** Web Speech API voice capture (`createVoiceCapture`) and browser Geolocation (`detectBrowserLocation`) with explicit pending-location confirmation/rejection so manual locations are never silently overwritten.
- **Secure Evidence Uploads:** Validates MIME types, file sizes (5 MB max, 10 attachments max), empty files, and binary file signatures (JPEG, PNG, WebP, GIF, PDF, DOCX, TXT/CSV null-byte check) with randomized server filenames.
- **Report Tracking & Deletion Locking:** Public tracking timeline with status history; reporters can delete only `Submitted` (`review_locked = 0`) reports using their tracking code (`409 DELETE_LOCKED` once under review).
- **Coordinator Workspace:** Access-code-protected triage queue with status transitions, public reporter updates, confidential internal notes (never exposed on public endpoints), attachment previews, and sound preferences.
- **Optional Reporter Auth:** Supabase Auth (`@supabase/supabase-js` PKCE client + `jose` JWKS JWT verification middleware).

---

## Screens and Routes

| Screen | Route | Purpose |
|---|---|---|
| **Homepage** | `/` | Problem-first entry, example prompts, tracking-code lookup |
| **Rapid Evidence-First** | `/report/rapid` | Conversational prompt, inline camera/upload/voice/GPS bar, one-at-a-time adaptive questions, manual fallback |
| **Adaptive AI Conversation** | `/report/conversation` | Full adaptive conversation view with category override |
| **Report Preview** | `/report/preview` | Pre-submission review, inline editing, and `POST /api/incidents` |
| **Submission Confirmation** | `/report/success/:code?` | Persisted `REC-YYYY-NNNN` tracking code, clipboard copy, summary |
| **Track Report** | `/track/:code?` | Public status timeline, public updates, evidence preview |
| **My Reports** | `/my-reports` | Device-saved tracking codes, search/filter, pre-review deletion |
| **Coordinator Workspace** | `/coordinator` | Protected triage queue, status updates, public & confidential notes, sound settings |
| **Auth Callbacks** | `/auth/callback`, `/auth/reset-password` | Supabase PKCE email verification and password recovery routes |

*(Legacy `/report` and unknown routes `*` redirect cleanly to `/`.)*

---

## System Architecture

```mermaid
flowchart LR
  Reporter["Reporter Browser"] -->|HTTPS / REST + Bearer JWT| Frontend["React 18 + Vite Frontend"]
  Coordinator["Coordinator Browser"] -->|X-Coordinator-Code| Frontend
  Frontend -->|VITE_API_BASE_URL /api/*| Backend["Express 4 API Server"]
  Frontend <-->|PKCE Auth| Supabase["Supabase Auth"]
  Backend -->|JWKS Verify| Supabase
  Backend <-->|Zod Schemas| Shared["shared/ Contracts"]
  Frontend <-->|Zod Schemas| Shared
  Backend -->|Multimodal Prompts| Gemini["Google Gemini API"]
  Backend <-->|node:sqlite WAL| SQLite[("SQLite Database")]
  Backend <-->|Multer + Path Check| Disk[("Attachment Storage")]
```

- **Frontend (`frontend/`):** Renders the Google Stitch 2.0 UI, manages draft state in `sessionStorage` and saved tracking codes in `localStorage`, validates uploads client-side, and handles `429 Retry-After` and AI fallback states.
- **Shared (`shared/`):** Single source of truth for Zod v4 validation schemas (`schemas.ts`) and draft state reducers (`reportDraft.ts`).
- **Backend (`backend/`):** Enforces input validation, rate limiting, coordinator authentication, protected attachment streaming, Gemini resilience, SQLite persistence, and 24-hour orphan upload cleanup.

---

## Technology Stack

| Layer | Technologies & Versions |
|---|---|
| **Frontend** | React `18.3.1`, TypeScript `5.7.2`, Vite `6.0.5`, Tailwind CSS `3.4.16`, React Router DOM `7.18.8` |
| **Backend** | Node.js `>=22.13.0`, Express `4.21.2`, Multer `2.5.0`, CORS `2.8.5`, dotenv `16.4.7`, `tsx` `4.19.2` |
| **Database** | SQLite via built-in `node:sqlite` (`WAL` mode, `foreign_keys = ON`, `schema_migrations`) |
| **AI Integration** | `@google/genai` `3.12.0` (`gemini-3.5-flash-lite` default) |
| **Authentication** | `@supabase/supabase-js` `2.103.3` (PKCE), `jose` `6.2.2` (JWKS `ES256`/`RS256`), `crypto.timingSafeEqual` (Coordinator) |
| **Validation** | Zod `4.6.7` |
| **Testing** | Node.js built-in test runner (`node:test`) via `tsx --test` |
| **Deployment** | Vercel (Frontend static SPA) + Render (Backend Node.js Web Service + Persistent Disk) |

---

## Project Structure

```text
Record-V2.0/
├── frontend/
│   ├── src/
│   │   ├── components/       # Header, AdaptiveRegistry, AuthModal, Modals, Badges
│   │   ├── context/          # AuthContext, ReportContext, NotificationContext, ThemeContext
│   │   ├── lib/              # api.ts, supabase.ts, uploadValidation.ts, voiceAndGeo.ts, soundManager.ts
│   │   ├── pages/            # All 8 Stitch 2.0 screens + AuthCallback
│   │   ├── App.tsx           # Router & provider tree
│   │   └── index.css         # Stitch 2.0 CSS variables & Tailwind entry
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── tsconfig.json
│   ├── vercel.json           # Vite build & SPA rewrite configuration
│   ├── vite.config.ts
│   └── .env.example
├── backend/
│   ├── src/
│   │   ├── middleware/       # rateLimiter.ts, supabaseAuth.ts
│   │   ├── services/         # geminiService.ts, geminiErrors.ts, circuitBreaker.ts, retry.ts, orphanCleanup.ts
│   │   ├── tests/            # 8 automated test suites (39 tests)
│   │   ├── ai.ts             # AI service facade
│   │   ├── app.ts            # Express app, middleware, API routes
│   │   ├── db.ts             # node:sqlite initialization, migrations, queries
│   │   └── index.ts          # Server startup, static fallback, graceful shutdown
│   ├── storage/
│   │   └── .gitkeep          # Local SQLite & upload storage directory
│   ├── package.json
│   ├── tsconfig.json
│   └── .env.example
├── shared/
│   ├── schemas.ts            # Shared Zod v4 schemas & TypeScript types
│   └── reportDraft.ts        # Shared draft & location-sync helpers
├── package.json              # Root npm workspaces & unified scripts
├── DEPLOYMENT_GUIDE.md
├── BACKEND_GUIDE.md
├── FRONTEND_GUIDE.md
└── RELEASE_READINESS_REPORT.md
```

---

## Installation and Local Development

### Prerequisites
- **Node.js `>=22.13.0`** (tested on Node.js `v25.6.1` with built-in `node:sqlite`)
- **npm**

### Setup & Run
```bash
# 1. Clone the repository
git clone https://github.com/mrsantanu21/Record-2.0.git
cd Record-2.0

# 2. Install workspace dependencies
npm install

# 3. Create local environment file (Windows PowerShell or Bash)
cp .env.example .env
# Edit .env with your local COORDINATOR_ACCESS_CODE and optional GEMINI_API_KEY / Supabase keys
```

### Root Commands
```bash
npm run dev            # Start backend (3001) and frontend (5173) concurrently
npm run dev:frontend   # Start Vite dev server only
npm run dev:backend    # Start Express API with tsx watch only
npm run typecheck      # Typecheck both frontend and backend
npm run build          # Build frontend/dist and backend/dist
npm test               # Run all 40 backend & shared contract tests
```

---

## Environment Configuration

Never commit `.env`, database files, or real keys. Do **not** place `GEMINI_API_KEY`, `COORDINATOR_ACCESS_CODE`, or Supabase `service_role` keys in `VITE_*` variables.

### Frontend (`frontend/.env.example` — Public / Build-Time Only)
| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Empty in local dev (uses Vite proxy); set to Render backend URL in production |
| `VITE_SUPABASE_URL` | Supabase project URL (optional) |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable key `sb_publishable_...` (optional) |

### Backend (`backend/.env.example` — Server-Only)
| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` or `production` |
| `PORT` | Server port (default `3001`; injected by Render in production) |
| `DATABASE_PATH` | SQLite file path (default `./storage/record.db`; e.g. `/var/data/record.db` on Render) |
| `UPLOADS_DIR` | Attachment storage directory (default `./storage/uploads`; e.g. `/var/data/uploads` on Render) |
| `CORS_ORIGIN` | Comma-separated allowed frontend origins (e.g. `https://record-2.vercel.app`) |
| `TRUST_PROXY` | `false` locally; `1` behind Render/reverse proxy for accurate rate-limit IPs |
| `COORDINATOR_ACCESS_CODE` | Required secret for `/coordinator` APIs (server fails closed `503` if unset) |
| `GEMINI_API_KEY` | Server-side Google Gemini API key (optional; manual fallback active if unset) |
| `GEMINI_MODEL` | Gemini model name (default `gemini-3.5-flash-lite`) |
| `SUPABASE_URL` | Supabase project URL for backend JWKS verification (optional) |
| `SUPABASE_JWT_ISSUER` | Expected JWT `iss` (`https://<ref>.supabase.co/auth/v1`) |
| `SUPABASE_JWT_AUDIENCE` | Expected JWT `aud` (`authenticated`) |

---

## API Documentation

| Method | Endpoint | Purpose | Auth / Rate Limit |
|---|---|---|---|
| `GET` | `/api/health` | Service health, Gemini & auth config flags | Public |
| `POST` | `/api/coordinator/verify` | Validate coordinator access code | Public (`10 req / 15m`) |
| `GET` | `/api/settings/sound` | Fetch sound notification preferences | Public |
| `PUT` | `/api/settings/sound` | Update sound notification preferences | Coordinator (`X-Coordinator-Code`) |
| `POST` | `/api/ai/analyze` | Multimodal Gemini incident analysis | Public (`30 req / 15m`) |
| `POST` | `/api/ai/structure` | Structure description & answers for review | Public (`30 req / 15m`) |
| `POST` | `/api/uploads` | Upload photo or document (max 5 MB) | Public (`30 req / 15m`) |
| `GET` | `/api/attachments/:id` | Stream attachment file | Draft (`incident_id IS NULL`), Coordinator, or `?code=<trackingCode>` |
| `POST` | `/api/incidents` | Submit incident & link up to 10 attachments | Public |
| `GET` | `/api/incidents` | List incidents (`?codes=...` or `?scope=coordinator`) | Public (`codes`) or Coordinator (`scope=coordinator`) |
| `GET` | `/api/incidents/:idOrCode` | Fetch incident details & status history | Public or Coordinator (`?scope=coordinator` for internal notes) |
| `PATCH` | `/api/incidents/:id/status` | Transition status & post optional public update | Coordinator |
| `POST` | `/api/incidents/:id/notes` | Add confidential internal coordinator note | Coordinator |
| `DELETE` | `/api/incidents/:id` | Delete incident & attachment files | Coordinator OR matching tracking code (`Submitted` & unlocked only) |

---

## Security and Data Protection

- **Input & Schema Validation:** All API payloads and Gemini responses are validated against Zod v4 schemas in [shared/schemas.ts](./shared/schemas.ts).
- **Coordinator Auth Separation:** Verified with SHA-256 + `crypto.timingSafeEqual`; fails closed (`503`) if `COORDINATOR_ACCESS_CODE` is unconfigured; stored only in browser `sessionStorage`.
- **Internal-Note Privacy:** `internal_notes` are stored in a dedicated table and excluded from all public `GET /api/incidents` and `/track/:code` responses.
- **Upload & Retrieval Controls:** Enforces 9 allowed MIME types, 5 MB file limit, 10-attachment limit, empty-file rejection, binary magic-byte checks (JPEG, PNG, WebP, GIF, PDF, DOCX), null-byte checks (TXT/CSV), randomized filenames, directory containment checks, and 24-hour orphan draft cleanup.
- **Rate Limiting:** Bounded in-memory per-IP limiters return `429` with `Retry-After` headers and ignore spoofed `X-Forwarded-For` unless `TRUST_PROXY` is enabled.
- **Known Limitations:** In-memory rate limiting is per-process (single-instance SQLite design); `.doc` files do not currently enforce OLE2 magic bytes; coordinator auth uses a shared access code rather than individual accounts; top-level React `ErrorBoundary` is not yet added.

---

## Deployment

- **Frontend (Vercel):** Deploy with **Root Directory** set to `frontend`, **Build Command** `npm run build`, **Output Directory** `dist`, and [frontend/vercel.json](./frontend/vercel.json) for SPA route rewrites.
- **Backend (Render):** Deploy as a Node.js Web Service with **Root Directory** set to `backend`, **Build Command** `npm install && npm run build`, **Start Command** `npm start`, **Health Check Path** `/api/health`, and a **Persistent Disk** mounted at `/var/data` (`DATABASE_PATH=/var/data/record.db`, `UPLOADS_DIR=/var/data/uploads`).
- **Cross-Origin & Auth:** Set `CORS_ORIGIN` on Render to the Vercel origin and register the Vercel URL + `/auth/callback` + `/auth/reset-password` in Supabase **Authentication -> URL Configuration**.

See [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) for the complete step-by-step checklist. *(Note: Backend persistent-disk deployment on Render must be verified against live Render logs before treating production storage as persistent.)*

---

## Screenshots

No static screenshot assets are committed to this repository. You can explore the live Stitch 2.0 interface directly at [https://record-2.vercel.app/](https://record-2.vercel.app/).

---

## Testing and Verification

| Verification Layer | Command / Scope | Observed Result |
|---|---|---|
| **TypeScript Typecheck** | `npm run typecheck` | Pass (`frontend` and `backend`) |
| **Production Builds** | `npm run build` | Pass (`frontend/dist` and `backend/dist`) |
| **Automated Suite** | `npm test` | **40/40 tests pass** across 9 test files (SQLite, API auth, ownership, reverse geocode, Gemini reliability, rate limiter, orphan cleanup, Zod schemas, draft helpers, Supabase JWKS verifier) |
| **Browser E2E (Local Isolated)** | Reporter, Coordinator, Live Gemini, `409 DELETE_LOCKED`, 5 responsive viewports | Pass (headless Chromium against isolated `:3002` test server) |
| **Physical Device Hardware** | Live physical camera stream, spoken microphone transcription, live GPS coordinates | Pending manual real-device verification over HTTPS (see [RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md)) |

---

## Roadmap and Known Limitations

- **Implemented:** Full 8-screen Stitch 2.0 UI, adaptive one-at-a-time Rapid Mode, Gemini multimodal analysis + manual fallback, SQLite persistence + migrations, protected uploads & orphan cleanup, Coordinator workspace, rate limiting, and Supabase Auth PKCE + JWKS verification + `reporter_user_id` account ownership.
- **In Progress:** Production Render persistent-disk (`DATABASE_PATH=/var/data/record.db`) and Vercel deployment verification.
- **Planned:** Top-level React `ErrorBoundary`, `.doc` OLE2 header validation, and route-level bundle code splitting.

---

## Contributing

1. Fork the repository and create a feature branch from `main`.
2. Install dependencies with `npm install`.
3. Make focused changes without committing `.env`, SQLite databases, or uploads.
4. Run `npm run typecheck`, `npm run build`, and `npm test` to verify all checks pass.
5. Open a pull request describing the change and verification steps.

---

## License

No `LICENSE` file is currently present in this repository; licensing terms have not yet been specified.

---

## Acknowledgements

Built with [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [Express](https://expressjs.com/), [Node.js SQLite](https://nodejs.org/api/sqlite.html), [Zod](https://zod.dev/), [Google Gemini](https://ai.google.dev/), [Supabase](https://supabase.com/), and [jose](https://github.com/panva/jose).

---

<div align="center">

**Record 2.0** — *Start with the problem. Not the form.*

[Open Live Application](https://record-2.vercel.app/)

</div>
