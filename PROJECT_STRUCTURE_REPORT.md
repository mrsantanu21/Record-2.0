# Record 2.0 — Project Structure Report

## 1. Before and After Structure

### Before (Monolithic Root Layout)
- `src/` (frontend React code at root)
- `server/` (backend Express + SQLite code at root)
- `shared/` (shared Zod contracts)
- Root `index.html`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`, `tsconfig.server.json`

### After (Separated Workspace Layout)
- `frontend/`: `src/` (`components/`, `pages/`, `context/`, `lib/`), `index.html`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`, `package.json`, `.env.example`, `vercel.json`
- `backend/`: `src/` (`middleware/`, `services/`, `tests/`, `app.ts`, `index.ts`, `db.ts`, `ai.ts`), `storage/.gitkeep`, `tsconfig.json`, `package.json`, `.env.example`
- `shared/`: `schemas.ts`, `reportDraft.ts` (single source of truth shared by both workspaces)
- Root: `package.json` (npm workspaces + unified scripts), `.gitignore`, `README.md`, `DEPLOYMENT_GUIDE.md`, `PROJECT_STRUCTURE_REPORT.md`

---

## 2. Files Moved, Created & Modified
- **Moved to `frontend/`:** `src/*`, `index.html`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`
- **Moved to `backend/`:** `server/*` -> `backend/src/*`, `tsconfig.server.json` -> `backend/tsconfig.json`
- **Created:** `frontend/package.json`, `frontend/.env.example`, `frontend/vercel.json`, `backend/package.json`, `backend/.env.example`, `backend/storage/.gitkeep`, `docs/`, `DEPLOYMENT_GUIDE.md`, `PROJECT_STRUCTURE_REPORT.md`
- **Modified:**
  - Updated `shared/` relative import paths across `frontend/src/` and `backend/src/`.
  - Added `API_BASE_URL` / `apiUrl()` in `frontend/src/lib/api.ts` and `RapidEvidenceReporting.tsx` for independent `VITE_API_BASE_URL` hosting.
  - Added `CORS_ORIGIN` env support in `backend/src/app.ts` and root `.env` fallback + `./storage/*` defaults in `backend/src/index.ts`.
  - Added `envDir: '..'` in `frontend/vite.config.ts` so local dev reads root `.env`.
  - Updated `.gitignore` to exclude `backend/storage/*` (keeping `!backend/storage/.gitkeep`).

---

## 3. Root Developer Commands
- `npm run dev` — Starts both `backend` and `frontend` concurrently
- `npm run dev:frontend` — Starts Vite dev server (`frontend/`)
- `npm run dev:backend` — Starts Express API with `tsx watch` (`backend/`)
- `npm run build` — Builds both `frontend/dist` and `backend/dist`
- `npm run typecheck` — Typechecks both `frontend` and `backend`
- `npm test` — Runs all 39 backend & shared contract tests

---

## 4. Quality Check Results (Verified After Restructuring)
- `npm run typecheck`: **PASS** (exit `0` — `frontend` and `backend`)
- `npm run build`: **PASS** (exit `0` — `frontend` Vite build + `backend` `tsc` build)
- `npm test`: **PASS** (exit `0` — `39/39` tests passed)
- `npm audit`: **PASS** (exit `0` — `0` vulnerabilities)
