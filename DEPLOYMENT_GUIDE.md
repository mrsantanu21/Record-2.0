# Record 2.0 — Deployment Guide (Vercel + Render)

This guide explains how to run Record 2.0 locally and deploy the **frontend** on **Vercel** and the **backend** on **Render** independently.

---

## 1. Project Architecture Overview

Record 2.0 is organized into three top-level directories:
- `frontend/`: React 18 + Vite + Tailwind CSS + React Router v7 + Supabase Auth client.
- `backend/`: Express 4 + SQLite (`node:sqlite`) + Gemini AI + Multer uploads + `jose` JWT verification.
- `shared/`: Shared Zod v4 schemas (`schemas.ts`) and draft helpers (`reportDraft.ts`) used by both `frontend` and `backend`.

---

## 2. Frontend vs. Backend Responsibilities

- **Frontend (`frontend/`):** UI screens, Stitch 2.0 design system, camera/microphone/GPS browser APIs, client-side upload validation, Supabase PKCE login/signup UI, and API calls via `VITE_API_BASE_URL`.
- **Backend (`backend/`):** Persistent SQLite database, file upload storage and validation, coordinator access-code verification, Gemini API calls, rate limiting, and 24-hour orphan draft cleanup.

---

## 3. Local Development Setup

1. **Install dependencies (from root):**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   - Copy `.env.example` (or `frontend/.env.example` + `backend/.env.example`) to `.env` at the repository root.
   - Set `COORDINATOR_ACCESS_CODE` (any strong local secret) and optionally `GEMINI_API_KEY` and Supabase `VITE_SUPABASE_*` / `SUPABASE_URL` values.
3. **Run both services together:**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173` (proxies `/api` and `/uploads` to `http://localhost:3001`)
   - Backend: `http://localhost:3001`
4. **Or run independently:**
   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```
5. **Typecheck, Build & Test:**
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```

---

## 4. Environment Variable Configuration

### Frontend (`frontend/.env.example` — Public / Build-Time Only)
- `VITE_API_BASE_URL`: Leave empty locally; set to your Render backend URL in production (e.g. `https://record-backend.onrender.com`).
- `VITE_SUPABASE_URL`: Your Supabase project URL.
- `VITE_SUPABASE_ANON_KEY`: Your Supabase publishable key (`sb_publishable_...`).
- **Never** put `GEMINI_API_KEY`, `COORDINATOR_ACCESS_CODE`, or Supabase `service_role` keys in `VITE_*` variables.

### Backend (`backend/.env.example` — Server-Only Secrets)
- `NODE_ENV=production`
- `PORT=3001` (Render sets `PORT` automatically)
- `DATABASE_PATH=/var/data/record.db` (must point to Render persistent disk)
- `UPLOADS_DIR=/var/data/uploads` (must point to Render persistent disk)
- `CORS_ORIGIN=https://your-app.vercel.app` (exact frontend origin; comma-separated for multiple)
- `TRUST_PROXY=1` (required on Render so per-IP rate limiting reads client IP safely)
- `COORDINATOR_ACCESS_CODE=<strong-random-secret>` (required; backend fails closed with `503` if unset)
- `GEMINI_API_KEY=<your-gemini-key>` (optional; manual adaptive fallback works if unset)
- `GEMINI_MODEL=gemini-3.5-flash-lite`
- `SUPABASE_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE=authenticated`

---

## 5. Frontend Deployment on Vercel

1. Import the `mrsantanu21/Record-2.0` GitHub repository in Vercel.
2. Set **Root Directory** to `frontend`.
3. **Build Command:** `npm run build`
4. **Output Directory:** `dist`
5. Add Environment Variables:
   - `VITE_API_BASE_URL=https://your-render-backend.onrender.com`
   - `VITE_SUPABASE_URL=...`
   - `VITE_SUPABASE_ANON_KEY=...`
6. [frontend/vercel.json](./frontend/vercel.json) is already included to rewrite all routes (`/track/:code`, `/coordinator`, etc.) to `/index.html`.
7. Deploy.

---

## 6. Backend Deployment on Render

1. Create a new **Web Service** in Render connected to `mrsantanu21/Record-2.0`.
2. Set **Root Directory** to `backend`.
3. **Runtime:** Node (Node 22+ / 25 LTS).
4. **Build Command:** `npm install && npm run build`
5. **Start Command:** `npm start` (runs `tsx src/index.ts`).
6. **Health Check Path:** `/api/health`.
7. Attach a **Persistent Disk** (see §7 & §8) and configure all backend environment variables.

---

## 7. SQLite Persistent Disk Configuration

- Do **not** use ephemeral container storage for SQLite; restarts/redeploys will wipe incidents.
- Mount a Render Persistent Disk at `/var/data`.
- Set `DATABASE_PATH=/var/data/record.db`.

---

## 8. Upload Storage Configuration

- Set `UPLOADS_DIR=/var/data/uploads` on the same persistent disk so uploaded photos and documents survive redeploys and stay in sync with `DATABASE_PATH`.

---

## 9. CORS Configuration

- Set `CORS_ORIGIN=https://your-app.vercel.app` on the Render backend.
- Multiple origins can be comma-separated (`https://your-app.vercel.app,http://localhost:5173`).

---

## 10. Supabase Production Configuration

1. In Supabase Dashboard -> **Authentication -> URL Configuration**:
   - Set **Site URL** to `https://your-app.vercel.app`.
   - Add `https://your-app.vercel.app/auth/callback` and `https://your-app.vercel.app/auth/reset-password` to **Redirect URLs**.
2. Configure custom SMTP before production traffic.

---

## 11. Gemini Production Configuration

- Set `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.5-flash-lite` on Render only.
- Monitor `/api/health` for `geminiConfigured` and `geminiCircuitState`.

---

## 12. Health-Check Verification

Verify the live backend:
```bash
curl https://your-render-backend.onrender.com/api/health
```
Confirm `ok: true`, `coordinatorAuthConfigured: true`, and `geminiConfigured: true`.

---

## 13. Backup and Recovery Instructions

- Back up `/var/data/record.db` (using SQLite `.backup` / `VACUUM INTO`) together with `/var/data/uploads` at the same point in time.
- To restore: stop the service, restore both files, run `PRAGMA integrity_check;` and `PRAGMA foreign_key_check;`, and restart.

---

## 14. Common Deployment Errors & Solutions

- **`503 COORDINATOR_AUTH_NOT_CONFIGURED`:** `COORDINATOR_ACCESS_CODE` is missing on Render. Add it in Render Environment Variables.
- **CORS blocked in browser:** `CORS_ORIGIN` on Render does not match the exact Vercel `https://...` origin (check for trailing slash).
- **Direct URL `/track/REC-...` returns 404 on Vercel:** Ensure `frontend/vercel.json` is present and Root Directory is `frontend`.
- **Camera/Mic/GPS unavailable:** Ensure the frontend is served over `https://` (Vercel provides HTTPS automatically).
