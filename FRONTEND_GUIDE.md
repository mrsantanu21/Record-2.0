# Record 2.0 — Frontend Architecture & Hosting Guide

This guide explains how the Record 2.0 frontend is structured and how to build, configure, and host it.

---

## 1. Frontend File Map

### Entry, Routing & Shared Contracts
| File | Responsibility |
|---|---|
| [index.html](./index.html) | HTML shell loading `Public Sans`, `Source Code Pro`, and `Material Symbols Outlined` |
| [src/main.tsx](./src/main.tsx) | React 18 root mount |
| [src/App.tsx](./src/App.tsx) | Wraps app in `ThemeProvider`, `AuthProvider`, `NotificationProvider`, `ReportProvider`, and registers all routes |
| [src/index.css](./src/index.css) & [tailwind.config.js](./tailwind.config.js) | Google Stitch 2.0 design tokens, light/dark theme variables, typography |
| [shared/schemas.ts](./shared/schemas.ts) & [shared/reportDraft.ts](./shared/reportDraft.ts) | Shared TypeScript types, Zod v4 response validation, and draft state helpers |

### Utilities & Contexts
| File | Responsibility |
|---|---|
| [src/lib/api.ts](./src/lib/api.ts) | Typed `fetch` client for all `/api/*` endpoints, `ApiError` (`429` + `Retry-After`), Zod parsing, and `fetchProtectedAttachmentBlobUrl` |
| [src/lib/uploadValidation.ts](./src/lib/uploadValidation.ts) | Client-side validation matching backend rules (9 MIME types, 5 MB max, 10 files max, duplicate & empty checks) |
| [src/lib/voiceAndGeo.ts](./src/lib/voiceAndGeo.ts) | Web Speech API (`createVoiceCapture`), Geolocation (`detectBrowserLocation`), and date formatting helpers |
| [src/lib/soundManager.ts](./src/lib/soundManager.ts) | Web Audio notification sound synthesis and server preference sync |
| [src/lib/supabase.ts](./src/lib/supabase.ts) | Optional `@supabase/supabase-js` PKCE client (enabled when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set) |
| [src/context/ReportContext.tsx](./src/context/ReportContext.tsx) | Persists active report draft in `sessionStorage` (`record_active_draft_v1`) and submitted tracking codes in `localStorage` (`record_my_report_codes_v1`) |
| [src/context/ThemeContext.tsx](./src/context/ThemeContext.tsx) | Light / Dark / System theme state |
| [src/context/NotificationContext.tsx](./src/context/NotificationContext.tsx) | Toast notifications with deduplication |
| [src/context/AuthContext.tsx](./src/context/AuthContext.tsx) | Optional Supabase Auth session, sign-up, sign-in, password reset, and sign-out state |

### Reusable Components (`src/components/`)
- [ReporterHeader.tsx](./src/components/ReporterHeader.tsx): Top navigation, mobile menu, Coordinator link, Theme toggle, and optional Sign In pill
- [AdaptiveRegistry.tsx](./src/components/AdaptiveRegistry.tsx): Renders all 10 validated AI/fallback question controls (`location_confirmation`, `single_choice_chips`, `multiple_choice_chips`, `safety_risk_cards`, `short_text`, `multiline_text`, `datetime`, `image_upload`, `attachment_upload`, `voice_input`)
- [AttachmentPreviewModal.tsx](./src/components/AttachmentPreviewModal.tsx): Protected `Blob` URL modal preview for images/documents
- [AuthModal.tsx](./src/components/AuthModal.tsx): Stitch 2.0 Sign In / Create Account / Password Reset dialog
- [NotificationCenter.tsx](./src/components/NotificationCenter.tsx), [NotificationSettingsModal.tsx](./src/components/NotificationSettingsModal.tsx), [StatusBadge.tsx](./src/components/StatusBadge.tsx), [ThemeToggle.tsx](./src/components/ThemeToggle.tsx), [EmptyState.tsx](./src/components/EmptyState.tsx), [LoadingState.tsx](./src/components/LoadingState.tsx)

### Application Screens (`src/pages/`)
| Route | Component | Flow |
|---|---|---|
| `/` | [WelcomeHome.tsx](./src/pages/WelcomeHome.tsx) | Problem-first entry, example prompts, tracking lookup |
| `/report/rapid` | [RapidEvidenceReporting.tsx](./src/pages/RapidEvidenceReporting.tsx) | Natural description, camera/file/voice/GPS bar, one-at-a-time adaptive questions, and manual adaptive fallback |
| `/report/conversation` | [AdaptiveConversation.tsx](./src/pages/AdaptiveConversation.tsx) | Full adaptive conversation view with category override |
| `/report/preview` | [ReportPreview.tsx](./src/pages/ReportPreview.tsx) | Review & inline editing before `POST /api/incidents` |
| `/report/success/:code` | [SubmissionSuccess.tsx](./src/pages/SubmissionSuccess.tsx) | Tracking code confirmation + clipboard copy |
| `/track/:code` | [ReportTracking.tsx](./src/pages/ReportTracking.tsx) | Public status timeline, public updates, evidence preview |
| `/my-reports` | [MyReports.tsx](./src/pages/MyReports.tsx) | Saved tracking-code list, filtering, and pre-review deletion |
| `/coordinator` | [CoordinatorWorkspace.tsx](./src/pages/CoordinatorWorkspace.tsx) | Coordinator sign-in (`sessionStorage`), triage queue, status updates, public/internal notes |
| `/auth/callback`, `/auth/reset-password` | [AuthCallback.tsx](./src/pages/AuthCallback.tsx) | Supabase PKCE verification & password reset callbacks |

---

## 2. Local Development vs. Production Build

- **Development ([vite.config.ts](./vite.config.ts)):**
  - `npm run dev` runs Vite on `http://localhost:5173` and Express on `http://localhost:3001`.
  - Vite proxies `/api` and `/uploads` to `http://localhost:3001`.
- **Production Build:**
  ```bash
  npm run build
  ```
  Outputs static assets to `dist/` (`dist/index.html`, `dist/assets/*.js`, `dist/assets/*.css`).

---

## 3. Hosting Options

### Option A — Same-Origin Hosting via Express (Recommended)
Run `npm run build` and start `npx tsx server/index.ts`. Express serves `dist/` directly alongside `/api/*` on the same origin:
- Zero CORS configuration issues.
- SPA fallback (`app.get('*', ...)` in [server/index.ts](./server/index.ts)) handles direct navigation and refreshes on `/track/:code`, `/coordinator`, etc.

### Option B — Separate Static CDN Hosting (e.g., Cloudflare Pages / Vercel / Nginx)
If hosting `dist/` separately from the Express API:
1. Configure your CDN/proxy to rewrite all non-file routes to `/index.html` (for React Router `BrowserRouter`).
2. Proxy `/api/*` requests to your Express backend origin (or configure explicit `cors({ origin: ... })` in `server/app.ts` and update fetch URLs).
3. Serve over **HTTPS** — required by browsers for `getUserMedia` (camera), `SpeechRecognition` (microphone), `navigator.geolocation` (GPS), and `navigator.clipboard`.

---

## 4. Build-Time Environment Variables

Only `VITE_*` variables are embedded into the frontend bundle at `npm run build` time:
- `VITE_SUPABASE_URL` (optional; Supabase project URL)
- `VITE_SUPABASE_ANON_KEY` (optional; Supabase `sb_publishable_...` key — **never** put `GEMINI_API_KEY`, `COORDINATOR_ACCESS_CODE`, or Supabase `service_role` keys in `VITE_*` variables).
