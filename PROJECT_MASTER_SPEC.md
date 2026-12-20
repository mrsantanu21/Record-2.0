# Record 2.0 — Project Master Specification

## 1. Executive Summary & Repository Lineage
**Record 2.0** (`https://github.com/mrsantanu21/Record-2.0.git`) is a clean, independent rebuild of the **Record** adaptive incident reporting and response coordination platform, aligned with the finalized Google Stitch design (**Record 2.0 Incident Reporting System**, Project ID `16715115781815499070`).

### Authoritative Original Source Audit
- **Repositories Investigated:**
  - `https://github.com/mrsantanu21/Record`
  - `https://github.com/mrsantanu21/Devs`
- **Finding:** Both repositories are identical mirrors on all branches (`HEAD` / `main` at `1c828acc641ddb12351769237577b8254e90648a`, PR #1 merge `Merge pull request #1 from mrsantanu21/feature/stitch-design-migration`; `feature/ai-processing`, `feature/incident-tracking`, and `feature/reporting-ui` at initial commit `e1ef4ce`).
- **Authoritative Branch:** `main` (`1c828ac`).

---

## 2. Product Vision & Core Principles
Record 2.0 is a **Universal Problem Reporting & Response Coordination Platform** built around:
1. **Start with the problem, not a rigid form:** Reporters describe issues in natural language, voice, or photographs.
2. **Multimodal AI-assisted intake with strict grounding:** Google Gemini analyzes text + images to suggest category, urgency, title, summary, and 3–5 contextual follow-up components—while strictly separating observed visual facts from user claims and flagging uncertainties.
3. **Resilient manual fallback:** If Gemini is unconfigured, rate-limited, timed out, or circuit-broken, reporters can seamlessly continue with manual reporting without losing their draft.
4. **Transparent tracking & review-lock deletion:** Every submission receives a unique `REC-YYYY-XXXX` tracking code. Reporters can track status history and delete their report **only** while it remains in `Submitted` status and `review_locked = 0`.
5. **Coordinator triage workspace:** Protected by a server-verified coordinator access code, coordinators can inspect reporter-provided evidence, update public status + notes, record private internal notes, configure global sound notification preferences, and delete reports.

---

## 3. Target User Roles & Capabilities

### Guest Reporter (Unauthenticated / Local-Code Tracked)
- Submit incident via **Homepage (`/`)**, **Rapid Evidence-First (`/report/rapid`)**, or **Adaptive AI Conversation (`/report/conversation`)**.
- Attach up to 10 files (images or documents, max 5 MB each), capture live camera photos (new in 2.0), use browser voice dictation, and detect GPS coordinates.
- Review and edit structured report details on **Report Review (`/report/preview`)** before submission.
- Receive tracking reference (`REC-YYYY-XXXX`) on **Confirmation (`/report/success/:code`)**.
- Track status timeline, public coordinator updates, and attachments on **Track Report (`/track/:code`)**.
- View and manage locally saved submissions on **My Reports (`/my-reports`)** (tracked via `localStorage` key `record_my_report_codes_v1`).
- Delete a submitted report if `status === 'Submitted'` and `!reviewLocked`.

### Coordinator (Access-Code Authenticated)
- Sign in via `POST /api/coordinator/verify` (`X-Coordinator-Code` header).
- Filter and search all reports across lifecycle queues (`Submitted`, `Under Review`, `In Progress`, `Resolved`, `Closed`).
- Inspect original description, AI summary, follow-up answers, and attachments.
- Update report status with optional public note (automatically sets `review_locked = 1` when leaving `Submitted`).
- Add private internal notes (never exposed to public tracking endpoints).
- Configure global notification sound preferences (`GET/PUT /api/settings/sound`).
- Delete any report regardless of status.

---

## 4. Scope Boundaries (Record 2.0 Initial Rebuild)
- **In Scope:** Full parity with original Record `main` (`1c828ac`) + Record 2.0 Stitch UI redesign (**exclusively** from Stitch Project `16715115781815499070`, `Record 2.0 Incident Reporting System`) + **new** live camera capture on `/report/rapid` + **new** inline delete on `/my-reports` + fail-safe production coordinator credential enforcement.
- **Out of Scope (Deferred / Future Enhancements):** Multi-user accounts/OAuth/RBAC, real-time WebSocket push (original uses manual refresh / polling), two-way reporter-to-coordinator chat replies, reverse-geocoding of GPS coordinates to street addresses, and cloud object storage (S3/GCS) for uploads.
