# Record 2.0 — Vercel Frontend Deployment Fix Report

## 1. Root Cause Identified
- The Vercel project was building from the **repository root** (`.`) instead of **`frontend`**.
- Because Root Directory defaulted to `.`, Vercel executed root `package.json`'s `"build": "npm --workspace=frontend run build && npm --workspace=backend run build"`, which built `frontend/dist/` followed by `record-v2-backend@2.0.0 build` (`backend/dist/`), and then failed with `[STATIC_BUILD_NO_OUT_DIR] No Output Directory named "dist" found after the Build completed.` because no `./dist` directory existed at the repository root (and `frontend/vercel.json` was ignored).

---

## 2. Files Inspected
- `package.json` (root workspace scripts)
- `frontend/package.json` (independent Vite build scripts & dependencies)
- `frontend/vite.config.ts` (`envDir: '..'`, dev proxy)
- `frontend/index.html`
- `frontend/vercel.json`
- `backend/package.json`
- Checked for `.npmrc`, `frontend/.npmrc`, and root `vercel.json` (none present)

---

## 3. Files Modified and Exact Changes
- **[frontend/vercel.json](./frontend/vercel.json):** Updated to explicitly declare Vite framework settings alongside SPA route rewrites (non-conflicting when Root Directory = `frontend`):
  ```json
  {
    "framework": "vite",
    "buildCommand": "npm run build",
    "outputDirectory": "dist",
    "rewrites": [
      {
        "source": "/(.*)",
        "destination": "/index.html"
      }
    ]
  }
  ```

---

## 4. Correct Vercel Project Settings
In **Vercel Dashboard -> Project Settings -> Build and Deployment**:
- **Root Directory:** `frontend` *(critical — fixes the root-level build & missing `dist` error)*
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build` (or Override off, matching `frontend/vercel.json`)
- **Output Directory:** `dist`
- **Install Command:** `npm install`
- **Environment Variables:**
  - `VITE_API_BASE_URL` = your live Render backend URL (e.g., `https://<your-render-service>.onrender.com`)
  - `VITE_SUPABASE_URL` = `https://pkzanbczblufdiafimia.supabase.co`
  - `VITE_SUPABASE_ANON_KEY` = your Supabase publishable key (`sb_publishable_...`)

---

## 5. Build and Verification Results
Executed from `frontend/` (`Push-Location frontend; npm run build; Pop-Location`) and workspace root:
- **`frontend` production build:** **PASS** (`exit 0`, built `frontend/dist/index.html`, `frontend/dist/assets/index-B0WhNVjY.css`, `frontend/dist/assets/index-BlI6UfuW.js`, no backend build triggered).
- **`npm run typecheck`:** **PASS** (`exit 0`, both `frontend` and `backend`).
- **`npm test`:** **PASS** (`exit 0`, `39/39` tests passed).

---

## 6. Remaining Warnings or Limitations
- **`Unknown env config "cache-dir"`:** No `.npmrc` exists in this repository; this warning is emitted by Vercel's own build container environment (`npm_config_cache_dir`) on newer npm versions and is harmless.
- **Large JS chunk notice (`1,061.42 kB` minified / `254.28 kB` gzipped):** Non-blocking Vite/Rollup notice. Can be addressed in a separate future code-splitting task (`React.lazy` / `manualChunks`).

---

## 7. Exact Next Manual Steps Required
1. Approve committing and pushing [frontend/vercel.json](./frontend/vercel.json) and [VERCEL_FRONTEND_DEPLOYMENT_FIX_REPORT.md](./VERCEL_FRONTEND_DEPLOYMENT_FIX_REPORT.md) to `origin/main`.
2. In **Vercel Dashboard -> Project Settings -> General -> Root Directory**, set **Root Directory** to `frontend` and save.
3. Confirm `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` are set in Vercel Environment Variables, then trigger **Redeploy**.
4. Once Vercel gives you the live `https://...vercel.app` URL, set `CORS_ORIGIN=https://...vercel.app` on Render and add the Vercel URL + `/auth/callback` + `/auth/reset-password` to Supabase **Authentication -> URL Configuration**.
