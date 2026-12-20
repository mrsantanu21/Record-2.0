# Record 2.0 — Design Implementation Map

Maps the finalized **Google Stitch Project: Record 2.0 Incident Reporting System (`projects/16715115781815499070`)** — the **sole design source** for Record 2.0 — to the original Record codebase. (The previous Stitch project `8390632275273878420` is excluded.)

## 1. Design System Alignment
- **Stitch Design System Node:** `RECORD 2.0 — Design System` (`node_17441223054565821790`)
- **Typography:** `Public Sans` (`400`, `500`, `600`, `700`) + `Material Symbols Outlined` icons.
- **Core Palette Observed in Stitch Screens:**
  - Primary Accent: `#2563eb` (Royal Blue), Soft Primary Surface: `#dbe1ff`
  - Surface / Background: `#ffffff`
  - Secondary / Muted Text: `#64748b`, Ink: `#2a2a2a`
  - Warning / Amber Accent: `#d97706`, Soft Amber: `#ffeede`

---

## 2. Screen-by-Screen Mapping (8 Finalized Screens)

| Stitch Screen | Route | Original Component(s) | Classification | Functional Gaps & Implementation Notes |
|---|---|---|---|---|
| **01 · Homepage** (`node_14476415503709971443`) | `/` | `WelcomeHome.tsx`, `HeroDemoCard.tsx` | **Redesign** | Stitch 2.0 integrates direct problem intake ("What would you like to report today?") and example prompts directly on `/`, eliminating the intermediate `/report` (`ReportingWorkspace.tsx`) hub. Redirect `/report` -> `/` or `/report/rapid` for backwards compatibility. |
| **03 · Rapid Evidence-First** (`node_6785856675670341628`) | `/report/rapid` | `RapidEvidenceReporting.tsx`, `uploadValidation.ts` | **Redesign + New Feature** | **New:** Stitch Screen 03 includes `Add photo or camera evidence`, `Photo preview`, and `Take a photo` (live camera capture via `getUserMedia`/capture). Original v1 only had file-picker upload. |
| **04 · Adaptive AI Conversation** (`node_2035710294963936912`) | `/report/conversation` | `AdaptiveConversation.tsx`, `AdaptiveRegistry.tsx` | **Redesign (Reuse Logic)** | Reuse `AdaptiveRegistry.tsx` (10 component types), `shared/reportDraft.ts`, and `/api/ai/analyze` + `/api/ai/structure` integration; restyle into Stitch 2.0 step-by-step adaptive cards. |
| **05 · Report Review** (`node_9367638684804644211`) | `/report/preview` | `ReportPreview.tsx` | **Redesign (Reuse Logic)** | Reuse `createIncidentApi`, editable title/category/urgency/summary/location/additionalDetails, and manual fallback support; apply Stitch 2.0 layout. |
| **06 · Confirmation** (`node_7994243832727345740`) | `/report/success/:code` | `SubmissionSuccess.tsx` | **Redesign (Reuse Logic)** | Reuse tracking code display, copy-to-clipboard, "What happens next" timeline, and links to `/track/:code` and `/my-reports`. |
| **07 · Track Report** (`node_18242335363469529741`) | `/track/:code` | `ReportTracking.tsx`, `StatusBadge.tsx` | **Redesign (Reuse Logic)** | Reuse `getIncidentApi`, status timeline, public updates, attached evidence preview/lightbox, and review-locked `deleteIncidentApi`. |
| **08 · My Reports** (`node_2537053888800339706`) | `/my-reports` | `MyReports.tsx` | **Redesign + New UI Action** | **New:** Stitch Screen 08 includes an inline `Delete submitted report?` confirmation dialog directly on `/my-reports` (v1 only had delete on `/track/:code`). |
| **09 · Coordinator Workspace** (`node_7459551523982081323`) | `/coordinator` | `CoordinatorWorkspace.tsx`, `NotificationSettingsModal.tsx` | **Redesign (Reuse Logic)** | Reuse access-code sign-in, queue tabs, status updates, internal notes, sound preferences modal, attachment preview modal, and coordinator delete. |

---

## 3. Component Reuse Summary
- **Directly Reusable (Backend & Shared):** `shared/schemas.ts`, `shared/reportDraft.ts`, `server/db.ts`, `server/app.ts`, `server/ai.ts`, `server/services/*`, `server/tests/*`.
- **Reusable Client Logic (Restyle UI):** `src/lib/api.ts`, `src/lib/uploadValidation.ts`, `src/lib/voiceAndGeo.ts`, `src/lib/soundManager.ts`, `src/context/ReportContext.tsx`, `src/context/NotificationContext.tsx`, `src/context/ThemeContext.tsx`.
- **Needs Redesign:** All 8 page components + `ReporterHeader.tsx`, `StatusBadge.tsx`, `EmptyState.tsx`, `NotificationCenter.tsx`, `NotificationSettingsModal.tsx`, `AdaptiveRegistry.tsx`.
- **New Implementation Required:** Live camera capture (`Take a photo`) on `/report/rapid`; inline delete confirmation modal on `/my-reports`.
