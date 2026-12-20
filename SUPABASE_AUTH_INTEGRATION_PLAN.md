# Record 2.0 — Supabase Authentication Integration Plan (Phase A)

**Status:** Discovery & Architecture Proposal (Read-Only Investigation; Not Implemented)
**Date:** 2026-12-20
**Scope:** Optional/progressive reporter identity via Supabase Auth while preserving Express, SQLite (`node:sqlite`), local attachment storage, Gemini AI, and `COORDINATOR_ACCESS_CODE` authorization.

---

## 1. Existing Authentication Architecture

- **Coordinator Auth ([server/app.ts](file:///c:/Users/santanu%20dey/Downloads/Record-V2.0/server/app.ts#L104-L199)):** Uses a single shared server secret `COORDINATOR_ACCESS_CODE` compared via SHA-256 + `crypto.timingSafeEqual`. Fails closed (`503 COORDINATOR_AUTH_NOT_CONFIGURED`) when unset. Frontend stores the entered code in `sessionStorage` and sends `X-Coordinator-Code` on coordinator requests (`GET /api/incidents?scope=coordinator`, `PATCH /api/incidents/:id/status`, `POST /api/incidents/:id/notes`, `PUT /api/settings/sound`, and `fetchProtectedAttachmentBlobUrl`).
- **Reporter Auth:** None. Reporters do not register or sign in.

---

## 2. Existing Reporter Identity and Ownership Model

Inspected in [server/db.ts](file:///c:/Users/santanu%20dey/Downloads/Record-V2.0/server/db.ts#L40-L71), [server/app.ts](file:///c:/Users/santanu%20dey/Downloads/Record-V2.0/server/app.ts#L445-L650), and [ReportContext.tsx](file:///c:/Users/santanu%20dey/Downloads/Record-V2.0/src/context/ReportContext.tsx#L28-L83):

1. **No User Account Fields:** `incidents` and `attachments` have **no** `user_id`, `reporter_id`, or `email` columns.
2. **Tracking Code Generation:** `generateTrackingCode` creates `REC-YYYY-NNNN` using `crypto.randomInt(1000, 9999)` (4-digit suffix, collision-checked).
3. **My Reports Discovery:** `ReportContext` stores up to 50 submitted tracking codes in browser `localStorage` (`record_my_report_codes_v1`). `MyReports` fetches `GET /api/incidents?codes=REC-...`. Active drafts are stored in `sessionStorage` (`record_active_draft_v1`).
4. **Report Deletion Authorization:** `DELETE /api/incidents/:id` authorizes either a valid `X-Coordinator-Code` or a matching `trackingCode` (`x-tracking-code`, body, or query) when `status === 'Submitted' && review_locked === 0`.
5. **Attachment Retrieval Authorization:** `GET /api/attachments/:id` permits access if `incident_id IS NULL` (unlinked draft), `isCoordinatorAuthorized(req)`, or `req.query.code` matches the linked incident's `tracking_code`.

---

## 3. Proposed Supabase Auth Architecture

- **Identity Provider:** Supabase Auth (`@supabase/supabase-js` on frontend) for **reporter identity only**.
- **Data & Storage Preserved:** SQLite (`node:sqlite`), Express API, local `uploads/` storage, Gemini AI, and `COORDINATOR_ACCESS_CODE` remain unchanged. No migration to PostgreSQL or Supabase Storage.
- **Client Flow & Persistence:**
  - Use Supabase Auth **PKCE** flow (`flowType: 'pkce'`) for email verification and password recovery redirects.
  - Note on default Supabase JS persistence: `@supabase/supabase-js` defaults to `localStorage` (`persistSession: true`, `autoRefreshToken: true`) and reads `detectSessionInUrl: true`. For Record 2.0, `localStorage` persistence is standard for keeping a reporter signed in across tabs/reloads, **or** `sessionStorage` can be configured via custom `auth.storage` if stricter browser-close expiry is desired (requires decision in §17).

---

## 4. Authentication Flow

1. **Registration:** Reporter submits email + password via `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`. Email verification required before sign-in (`Confirm email` enabled).
2. **Login:** `supabase.auth.signInWithPassword({ email, password })` returns a Supabase session (`access_token` JWT + `refresh_token`).
3. **Session Restoration & Expiry:** On app mount, `AuthContext` calls `supabase.auth.getSession()` and subscribes to `supabase.auth.onAuthStateChange`. Expired/invalid tokens trigger automatic refresh via Supabase client; if refresh fails, the client clears the session and prompts re-login.
4. **Password Recovery:** `supabase.auth.resetPasswordForEmail(email, { redirectTo })` -> user opens PKCE recovery link -> `supabase.auth.updateUser({ password })`.
5. **Logout:** `supabase.auth.signOut()` clears client session storage and revokes the refresh token on Supabase.

---

## 5. Backend Token Verification Strategy

Express must verify every Supabase `Authorization: Bearer <access_token>` header **server-side** and never trust a client-supplied `userId`:

- **Primary Strategy (Asymmetric Signing Keys — ES256/RS256, Recommended):**
  - Verify JWT signature, `exp`, `nbf`, `iss` (`https://<project-ref>.supabase.co/auth/v1`), and `aud` (`authenticated`) against Supabase's JWKS endpoint (`https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`) using `jose` (`createRemoteJWKSet` + `jwtVerify`), caching JWKS keys with standard HTTP/in-memory caching.
  - Enforce `sub` (UUID) and `role === 'authenticated'`; fail closed (`401 UNAUTHORIZED`) on any missing, expired, malformed, or unverified token.
- **Fallback / Revocation-Sensitive Strategy (Legacy HS256 or Immediate Revocation):**
  - If the Supabase project uses legacy symmetric HS256 or if an endpoint requires immediate check against server-side logout/user deletion (e.g., account-linked deletion), call Supabase Auth `GET /auth/v1/user` (with `apikey` + `Authorization: Bearer <token>`) or `supabaseAdmin.auth.getUser(token)`.
- **Never** decode a JWT with `atob` / `JSON.parse` without cryptographic signature verification.

---

## 6. Authorization Strategy

Authentication (`req.reporterUserId` from verified `sub`) and authorization remain strictly separated:

- **Authenticated Reporter Permissions:**
  - Create incidents tagged with `reporter_user_id = req.reporterUserId`.
  - List **only** their own account-linked incidents via `GET /api/incidents?scope=mine` (`WHERE reporter_user_id = ?`).
  - View/delete **only** their own `Submitted` (`review_locked = 0`) account-linked incidents (or matching tracking code if anonymous).
  - Retrieve attachments belonging to their own account-linked incidents via `Authorization: Bearer <token>` (avoiding putting JWTs in query strings).
- **Explicit Denials:** An authenticated reporter **never** gains coordinator access, access to other reporters' incidents, `internal_notes`, or other users' attachments.

---

## 7. Existing Report Compatibility

| Scenario | Behavior & Security Trade-Off |
|---|---|
| **Anonymous reporting (no account)** | Preserved if optional mode is kept (§17 Decision 1): `reporter_user_id = NULL`, tracking code stored in `localStorage`. |
| **Pre-existing / pre-registration reports** | `reporter_user_id` remains `NULL`. **Never** auto-claimed by email match or new registration. |
| **Tracking codes (`REC-YYYY-XXXX`)** | Existing `4`-digit tracking codes continue to work for anonymous lookup (`/track/:code`). For account-owned incidents (`reporter_user_id IS NOT NULL`), decide whether tracking-code-only lookup remains public or requires owner auth (§17 Decision 2). |
| **Explicit Claiming (Optional)** | If supported later, must require authenticated session + possession of the exact tracking code (and optionally rate-limited verification), only for rows where `reporter_user_id IS NULL`. |
| **My Reports** | When signed in, displays server-persisted `scope=mine` incidents (plus optionally local anonymous codes from `localStorage` if dual-mode is approved). |

---

## 8. Proposed Database Changes (Not Implemented — Requires Approval)

No changes made to SQLite in Phase A. Proposed Migration v3 (when approved):

- **Table `incidents`:**
  - Add column `reporter_user_id TEXT NULL` (stores Supabase Auth `sub` UUID; `NULL` for legacy/anonymous reports).
  - Add index `CREATE INDEX IF NOT EXISTS idx_incidents_reporter_user ON incidents(reporter_user_id);`.
- **Table `attachments` (optional defense-in-depth):**
  - Add column `uploaded_by_user_id TEXT NULL` to bind unlinked draft uploads to the authenticated uploader if desired.
- **Backward Compatibility:** `NULL` default ensures all existing `incidents` rows remain valid without backfilling or synthetic user IDs.

---

## 9. Coordinator Compatibility

- `COORDINATOR_ACCESS_CODE` remains the sole coordinator authentication mechanism.
- Coordinator sign-in does **not** require a Supabase reporter account.
- Reporter JWTs are ignored by coordinator-only routes (`requireCoordinatorAuth`).
- *Future option (out of scope now):* Individual coordinator accounts could later be mapped via a server-side `coordinator_users` allowlist table or Supabase custom claims (`app_metadata.role = 'coordinator'`).

---

## 10. Security Threat Assessment

| Threat | Required Control |
|---|---|
| **Forged / unsigned JWT** | Verify signature via Supabase JWKS (`jose`) or `auth.getUser()`; reject `alg: none` and untrusted issuers. |
| **Expired / revoked token** | Enforce `exp` in `jwtVerify`; handle `401` on frontend by refreshing once or signing out. |
| **Refresh-token theft (XSS)** | Strict CSP/React escaping (no `dangerouslySetInnerHTML`), zero secrets in bundles, optional `sessionStorage` adapter. |
| **Cross-account IDOR** | Scope `scope=mine`, `DELETE`, and attachment retrieval by `reporter_user_id === verifiedSub` (not client-supplied ID). |
| **Account enumeration** | Use generic auth error messages on login/reset (`"Invalid login credentials"` / `"If an account exists, a reset email was sent"`). |
| **Password recovery / signup abuse** | Rely on Supabase Auth rate limits + email verification + strict redirect URL allowlist. |
| **Attachment leakage** | Require `Bearer` token (via Blob fetch like `fetchProtectedAttachmentBlobUrl`) for account-owned attachments; never put JWTs in URL query params. |
| **Coordinator privilege escalation** | Keep `requireCoordinatorAuth` (`X-Coordinator-Code`) completely independent of Supabase JWTs. |
| **CORS & Redirect hijacking** | Restrict `Site URL` and `Redirect URLs` in Supabase Dashboard to exact app origins; tighten Express `cors({ origin })` for production. |

---

## 11. Supabase Dashboard Setup Instructions

1. Create a Supabase project (for Auth only; no database tables or Storage buckets required).
2. Under **Authentication -> Providers -> Email**: enable **Email** provider and enable **Confirm email** (email verification).
3. Under **Authentication -> URL Configuration**:
   - Set **Site URL** to the exact application origin (e.g., `http://localhost:5173` for dev or `https://your-domain.example` for prod).
   - Add exact **Redirect URLs** allowlist (e.g., `http://localhost:5173/auth/callback`, `http://localhost:5173/auth/reset-password`, and production equivalents).
4. Under **Authentication -> Email Templates**: verify confirmation and password-reset templates use PKCE token/code links.
5. Configure custom SMTP under **Project Settings -> Authentication -> SMTP Settings** before production rollout (Supabase built-in email is rate-limited for testing only).
6. Copy **Project URL** and **Publishable (anon) key** from **Project Settings -> API** (do **not** expose `service_role` / secret keys to the frontend).

---

## 12. Required Environment Variables

- **Frontend (Vite public env — safe to bundle):**
  - `VITE_SUPABASE_URL` (Supabase Project URL)
  - `VITE_SUPABASE_ANON_KEY` (Supabase publishable anon key)
- **Backend (Express server-only):**
  - `SUPABASE_URL` (used to derive `iss` and JWKS URL `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`)
  - `SUPABASE_JWT_ISSUER` (optional override; defaults to `${SUPABASE_URL}/auth/v1`)
  - `SUPABASE_JWT_AUDIENCE` (defaults to `authenticated`)
  - `SUPABASE_ANON_KEY` (only needed if using `GET /auth/v1/user` fallback)

---

## 13. Dependency Impact (Not Installed Yet)

- **Frontend:** `@supabase/supabase-js` (official Auth client with PKCE, session management, and token refresh).
- **Backend:** `jose` (lightweight zero-dependency WebCrypto/Node-crypto JWT + `createRemoteJWKSet` verifier for asymmetric ES256/RS256 Supabase tokens). *Note:* `jose` avoids pulling in the full `@supabase/supabase-js` on the backend unless `auth.getUser()` revocation checks are required.

---

## 14. UI Impact Assessment (Stitch 2.0)

- **No redesign of existing 8 screens.**
- Minimal, Stitch-consistent additions requiring approval:
  1. `ReporterHeader.tsx`: Compact `Sign In` / account menu pill next to `Coordinator` and `ThemeToggle`.
  2. Lightweight Auth modal or `/auth` route (Sign In, Create Account, Forgot/Reset Password, Email Verification notice) using existing Stitch tokens (`#2563eb`, `#dbe1ff`, `Public Sans`, `surface`/`border`).
  3. `MyReports.tsx`: Banner/toggle distinguishing account-synced reports from local browser-saved tracking codes (if anonymous mode is retained).

---

## 15. Implementation Phases & Testing Plan

1. **Phase B1 (Config & Schema):** Add env vars, Migration v3 (`reporter_user_id`), and Zod optional `reporterUserId` field.
2. **Phase B2 (Backend Auth & Ownership):** Add `jose` JWKS middleware, `scope=mine`, `reporter_user_id` binding on `POST /api/incidents`, owner-scoped deletion and attachment retrieval; add unit/integration tests with signed test JWKS.
3. **Phase B3 (Frontend Auth & UI):** Install `@supabase/supabase-js`, add `AuthContext`, Sign-In/Register/Reset UI, `Authorization: Bearer` header in `src/lib/api.ts`, and `MyReports` integration.
4. **Phase B4 (E2E & Security Verification):** Verify registration, email confirmation, login, expiry/refresh, cross-account IDOR rejection (`403`/`404`), and anonymous backward compatibility.

---

## 16. Rollback Strategy

- Because `reporter_user_id` is nullable (`TEXT NULL`) and existing tracking-code / `COORDINATOR_ACCESS_CODE` paths remain intact:
  - Disabling `VITE_SUPABASE_URL` / `SUPABASE_URL` or reverting the auth middleware cleanly restores anonymous tracking-code operation without data loss.
  - Existing `incidents` and `attachments` remain readable by tracking code and coordinator access code.

---

## 17. Decisions Requiring User Approval

1. **Anonymous Reporting Policy:** Should reporters still be allowed to submit reports *without* signing in (progressive/optional auth), or should login be mandatory for new submissions? *(Recommended: Optional/progressive auth to preserve "Start with the problem. Not the form.")*
2. **Tracking-Code Access for Account-Owned Reports:** When a report is created by a signed-in reporter (`reporter_user_id IS NOT NULL`), should `/track/:code` remain accessible to anyone holding the tracking code, or require the owner's Supabase session?
3. **Existing Local Tracking Codes (`localStorage`):** Should signed-in users see both their account reports and any pre-existing local browser codes in `MyReports`, and should an explicit "Claim with tracking code" feature be included?
4. **Client Session Storage:** Approve Supabase default `localStorage` persistence (stays signed in across browser restarts) or require `sessionStorage` (clears on browser close)?
5. **Backend Verification Mode:** Approve stateless JWKS (`jose`) verification for asymmetric Supabase keys (fast, no per-request auth call) or `GET /auth/v1/user` verification (immediate revocation check)?
6. **UI Surface:** Approve adding a `Sign In` / account pill to `ReporterHeader` and an Auth modal/route in Stitch 2.0 styling.
