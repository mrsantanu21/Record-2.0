# Record 2.0 — Implementation Roadmap

Recommended phased execution order for building Record 2.0 cleanly from the verified original architecture and finalized Stitch design (`projects/16715115781815499070`).

## Phase 3: Project Scaffolding & Shared Contracts
1. Initialize `package.json`, `tsconfig.json`, `tsconfig.server.json`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, and `index.html` (with `Public Sans` + `Material Symbols Outlined` + Stitch 2.0 Tailwind theme tokens).
2. Port and verify `shared/schemas.ts` and `shared/reportDraft.ts`.

## Phase 4: Backend & Test Suite
1. Implement `server/db.ts`, `server/services/circuitBreaker.ts`, `server/services/geminiErrors.ts`, `server/services/retry.ts`, `server/services/geminiService.ts`, `server/ai.ts`, `server/app.ts`, and `server/index.ts`.
2. Apply security hardening: production `COORDINATOR_ACCESS_CODE` guard, rate limiting on AI/upload/verify endpoints, and orphaned upload cleanup.
3. Port and run the 5 backend test suites (`api.test.ts`, `geminiService.test.ts`, `reportDraft.test.ts`, `soundManager.test.ts`, `voiceAndUpload.test.ts`) using `tsx --test`.

## Phase 5: Frontend Core & Design System
1. Configure `src/index.css` with Record 2.0 Design System tokens (`#2563eb`, `#dbe1ff`, `#ffeede`, `#d97706`, `#64748b`, `#2a2a2a`, light/dark theme support).
2. Implement `src/lib/*` (`api.ts`, `uploadValidation.ts`, `voiceAndGeo.ts`, `soundManager.ts`) and `src/context/*` (`ThemeContext.tsx`, `NotificationContext.tsx`, `ReportContext.tsx`).
3. Build shared UI components (`ReporterHeader`, `StatusBadge`, `EmptyState`, `ThemeToggle`, `NotificationCenter`, `NotificationSettingsModal`, `AdaptiveRegistry`).

## Phase 6: Stitch 2.0 Screens (8 Screens)
1. **Screen 01 (`/`):** `WelcomeHome` with direct intake + example prompts.
2. **Screen 03 (`/report/rapid`):** `RapidEvidenceReporting` including **new live camera photo capture**.
3. **Screen 04 (`/report/conversation`):** `AdaptiveConversation` with step-by-step adaptive cards and manual fallback.
4. **Screen 05 (`/report/preview`):** `ReportPreview` with editable structured fields.
5. **Screen 06 (`/report/success/:code`):** `SubmissionSuccess` with tracking code copy & next steps.
6. **Screen 07 (`/track/:code`):** `ReportTracking` with timeline, public updates, evidence viewer, and review-locked delete.
7. **Screen 08 (`/my-reports`):** `MyReports` with search/filter and **new inline delete confirmation**.
8. **Screen 09 (`/coordinator`):** `CoordinatorWorkspace` with access-code gate, triage queues, status updates, internal notes, and sound settings.

## Phase 7: End-to-End Verification
1. Run TypeScript typecheck (`tsc --noEmit`), Vite production build (`npm run build`), and full backend test suite (`npm test`).
2. Verify all 8 routes in browser against Stitch 2.0 screens, including Gemini fallback mode, file upload magic-byte rejection, review-lock deletion, and coordinator authorization.
