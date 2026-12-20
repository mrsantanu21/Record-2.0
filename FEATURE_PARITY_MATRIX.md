# Record 2.0 — Feature Parity Matrix

Audit of original Record (`main` @ `1c828ac`) mapped against Record 2.0 requirements.

## Legend
- **Fully Implemented:** Verified end-to-end (UI + API + DB + Tests where present).
- **Partially Implemented:** Core works, but has known limitations or missing edge cases.
- **UI-Only:** Present in UI/design without backend persistence or real logic.
- **Missing / Broken:** Not implemented in v1 or broken under current constraints.

| Feature | Status in v1 | Source Files (v1) | API / DB Dependency | Current Limitations & Notes |
|---|---|---|---|---|
| **Health & AI Status Endpoint** | Fully Implemented | `server/app.ts` | `GET /api/health` | Reports `geminiConfigured` and `geminiCircuitState`. |
| **Multimodal AI Problem Analysis** | Fully Implemented | `server/ai.ts`, `server/services/geminiService.ts`, `shared/schemas.ts` | `POST /api/ai/analyze`, `attachments` | Requires `GEMINI_API_KEY`; falls back gracefully to manual mode on failure. |
| **AI Report Structuring** | Fully Implemented | `server/services/geminiService.ts`, `src/pages/AdaptiveConversation.tsx` | `POST /api/ai/structure` | Synthesizes title, summary, observedFacts, userClaims, severityLabel. |
| **Adaptive Component Registry (10 types)** | Fully Implemented | `src/components/AdaptiveRegistry.tsx`, `shared/schemas.ts` | N/A (driven by AI JSON) | Supports `location_confirmation`, `single_choice_chips`, `multiple_choice_chips`, `safety_risk_cards`, `short_text`, `multiline_text`, `datetime`, `image_upload`, `attachment_upload`, `voice_input`. |
| **Circuit Breaker, Retry & Secret Redaction** | Fully Implemented | `server/services/circuitBreaker.ts`, `retry.ts`, `geminiErrors.ts` | Env config | Unit tested in `server/tests/geminiService.test.ts`. |
| **File Upload & Magic-Byte Validation** | Fully Implemented | `server/app.ts`, `src/lib/uploadValidation.ts` | `POST /api/uploads`, `attachments` table | Max 5 MB/file, 10 files/report. Orphaned draft uploads (`incident_id IS NULL`) are not auto-purged by a background cron. |
| **Authorized Attachment Serving** | Fully Implemented | `server/app.ts`, `server/db.ts` | `GET /api/attachments/:id` | Enforces draft/tracking-code/coordinator authorization + path traversal check. |
| **Voice Dictation (Web Speech API)** | Partially Implemented | `src/lib/voiceAndGeo.ts` | Browser `SpeechRecognition` | Requires HTTPS or `localhost` (`isSecureContext`); not supported in all browsers (e.g., Firefox). |
| **GPS Location Detection** | Partially Implemented | `src/lib/voiceAndGeo.ts` | Browser `navigator.geolocation` | Returns raw `lat, lng (GPS)` string only; **no reverse geocoding** to street address. |
| **Live Camera Photo Capture** | Missing / Broken (v1) | N/A in v1 (`RapidEvidenceReporting.tsx` uses `<input type="file">`) | `POST /api/uploads` | **New in Record 2.0 Stitch Screen 03** (`Take a photo` / camera modal). |
| **Report Submission & Tracking Code** | Fully Implemented | `server/db.ts`, `src/pages/ReportPreview.tsx`, `SubmissionSuccess.tsx` | `POST /api/incidents`, `incidents`, `status_history` | Generates `REC-YYYY-XXXX` in `BEGIN IMMEDIATE` transaction. |
| **Public Report Tracking** | Fully Implemented | `src/pages/ReportTracking.tsx`, `server/app.ts` | `GET /api/incidents/:idOrCode` | Excludes `internal_notes`. Manual refresh; no live WebSocket push. |
| **My Reports (Device History)** | Fully Implemented | `src/pages/MyReports.tsx`, `src/context/ReportContext.tsx` | `GET /api/incidents?codes=...` | Relies on `localStorage` (`record_my_report_codes_v1`); clearing browser data loses list (though tracking code still works). **Stitch Screen 08 adds inline delete.** |
| **Review-Locked Reporter Deletion** | Fully Implemented | `server/db.ts` (`deleteIncidentByReporter`), `src/pages/ReportTracking.tsx` | `DELETE /api/incidents/:id` | Allowed only when `status === 'Submitted'` and `review_locked === 0`. Removes DB rows + physical upload files. |
| **Coordinator Auth (Access Code)** | Partially Implemented | `server/app.ts`, `src/pages/CoordinatorWorkspace.tsx` | `POST /api/coordinator/verify` | Single shared access code (`COORDINATOR_ACCESS_CODE`), with an unsafe hardcoded development fallback in v1 if unset. **Record 2.0 requirement:** Must fail safely (reject auth / fail closed) when production coordinator credentials are missing. No per-user accounts or RBAC. |
| **Coordinator Queue, Status & Internal Notes** | Fully Implemented | `src/pages/CoordinatorWorkspace.tsx`, `server/db.ts` | `GET /api/incidents?scope=coordinator`, `PATCH .../status`, `POST .../notes` | Updating status away from `Submitted` permanently sets `review_locked = 1`. |
| **Global Sound Notification Preferences** | Fully Implemented | `src/context/NotificationContext.tsx`, `src/lib/soundManager.ts`, `NotificationSettingsModal.tsx` | `GET/PUT /api/settings/sound`, `app_settings` | Coordinator-editable global settings; Web Audio API requires first user gesture to unlock. |
| **Theme Toggle (Light / Dark)** | Fully Implemented | `src/context/ThemeContext.tsx`, `src/components/ThemeToggle.tsx` | `localStorage` | Verify color tokens against Record 2.0 Design System. |
| **Two-Way Reporter-Coordinator Chat** | Missing / Broken | N/A | N/A | Coordinators can post `publicNote` on status change; reporters cannot reply back on `/track/:code`. |
| **Real-Time Push Updates** | Missing / Broken | N/A | N/A | Coordinator workspace detects new reports only on fetch/refresh; no SSE/WebSockets. |
