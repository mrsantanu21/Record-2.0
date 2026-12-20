# Record 2.0 — Database & API Plan

## 1. Database Schema (`node:sqlite`, WAL Mode, Foreign Keys ON)
Retains the proven 5-table relational schema from original Record `server/db.ts`:

1. **`incidents`**
   - `id` (`TEXT PRIMARY KEY`, e.g. `inc-<uuid>`)
   - `tracking_code` (`TEXT NOT NULL UNIQUE`, format `REC-YYYY-XXXX`)
   - `title`, `category`, `original_description`, `ai_summary` (`TEXT NOT NULL`)
   - `location`, `occurred_at`, `urgency` (`Low|Medium|High|Critical`), `severity_label`, `additional_details`
   - `answers_json` (`TEXT NOT NULL DEFAULT '{}'`)
   - `status` (`TEXT NOT NULL DEFAULT 'Submitted'`: `Submitted | Under Review | In Progress | Resolved | Closed`)
   - `ai_source` (`gemini | manual`)
   - `review_locked` (`INTEGER NOT NULL DEFAULT 0` — set to `1` once status leaves `Submitted`)
   - `is_test_data` (`INTEGER NOT NULL DEFAULT 0`)
   - `created_at`, `updated_at` (`TEXT NOT NULL`, ISO-8601)
   - Indexes: `idx_incidents_tracking_code`, `idx_incidents_status`

2. **`attachments`**
   - `id` (`TEXT PRIMARY KEY`, e.g. `att-<uuid>`)
   - `incident_id` (`TEXT NULL`, FK -> `incidents(id) ON DELETE CASCADE`)
   - `original_name`, `stored_filename`, `mime_type`, `size_bytes`, `is_image` (`INTEGER`), `created_at`
   - Index: `idx_attachments_incident`

3. **`status_history`**
   - `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`)
   - `incident_id` (`TEXT NOT NULL`, FK -> `incidents(id) ON DELETE CASCADE`)
   - `status`, `message`, `actor`, `created_at`
   - Index: `idx_status_history_incident`

4. **`internal_notes`**
   - `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`)
   - `incident_id` (`TEXT NOT NULL`, FK -> `incidents(id) ON DELETE CASCADE`)
   - `note`, `actor`, `created_at`
   - Index: `idx_internal_notes_incident`

5. **`app_settings`**
   - `key` (`TEXT PRIMARY KEY`, e.g. `sound_preferences`)
   - `value_json`, `updated_at`

---

## 2. REST API Surface
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | Server health, `geminiConfigured`, `geminiCircuitState` |
| `POST /api/ai/analyze` | Public | Multimodal Gemini analysis -> category, urgency, safetyNotice, 1–6 adaptive components |
| `POST /api/ai/structure` | Public | Synthesizes structured report preview from description + answers + attachments |
| `POST /api/uploads` | Public | Multipart upload (`file`), 5 MB max, MIME + magic-byte validation |
| `GET /api/attachments/:id` | Draft / `?code=` / Coordinator | Serves attachment with path-traversal guard and `Content-Disposition` for non-images |
| `POST /api/incidents` | Public | Creates incident (`Submitted`), links `attachmentIds`, writes initial `status_history` |
| `GET /api/incidents` | `?codes=...` or Coordinator | Lists reports for local tracking codes or full coordinator queue (`scope=coordinator`) |
| `GET /api/incidents/:idOrCode` | Public or Coordinator | Fetches single incident (`internalNotes` included only when `scope=coordinator` + authorized) |
| `PATCH /api/incidents/:id/status` | Coordinator | Updates status, locks review (`review_locked = 1` if `!= Submitted`), appends `status_history` |
| `POST /api/incidents/:id/notes` | Coordinator | Adds private internal note |
| `DELETE /api/incidents/:id` | Reporter (`Submitted` & unlocked) or Coordinator | Deletes incident, cascades DB rows, removes physical upload files |
| `POST /api/coordinator/verify` | Public (code check) | Validates `COORDINATOR_ACCESS_CODE` |
| `GET /api/settings/sound` | Public | Returns global sound preferences |
| `PUT /api/settings/sound` | Coordinator | Updates global sound preferences |

---

## 3. Visibility Boundaries & Security Hardening for Record 2.0
1. **Reporter Notes vs. Confidential Internal Notes:**
   - **Reporter-visible updates (`publicNote`):** Passed via `PATCH /api/incidents/:id/status`, stored in `status_history.message`, and returned on public tracking (`GET /api/incidents/:idOrCode`).
   - **Confidential internal notes (`internal_notes`):** Created via `POST /api/incidents/:id/notes` (coordinator-only), never returned on public tracking or reporter list endpoints, and exposed **only** when `scope=coordinator` and coordinator authorization succeeds.
2. **Fail-safe coordinator credentials (no hardcoded production fallback):** Never fall back to a hardcoded development access code in production. If `COORDINATOR_ACCESS_CODE` is missing or empty in production (`NODE_ENV=production`), coordinator endpoints must fail closed (`503 Service Unavailable` / `401 Unauthorized` or startup refusal).
3. **Orphaned upload cleanup:** Add a periodic or startup cleanup task for unattached `attachments` (`incident_id IS NULL`) older than 24 hours.
4. **Rate limiting:** Add lightweight rate limiting on `/api/ai/*`, `/api/uploads`, and `/api/coordinator/verify` to protect Gemini quota and prevent brute-force code guessing.
