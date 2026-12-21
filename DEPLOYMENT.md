# EduNova Production Deployment & Operations Guide

## 1. Architecture Overview
- **Frontend**: React 19 + Vite SPA (`dist/`), communicating with `/api/*` and synchronizing all 23 persistent collections directly to **Cloud Firestore** (`pragmatic-orbit-ng33w`, database `ai-studio-edunova-9a822456-689a-43f5-8a6c-f22ad9cf3733`).
- **Backend**: Express + TypeScript (`server.ts`) handling Gemini AI requests, streaming SSE tutoring, background course generation jobs, strict Firebase ID token verification, rate limiting, and stateless cloud hydration (`POST /api/workspace/hydrate`).
- **Stateless Cloud Mode**: Setting `DISABLE_LOCAL_JSON_DB=true` (or deploying on Vercel where `VERCEL=1` is automatic) disables all local filesystem reads/writes completely.

---

## 2. Required Environment Variables

Configure these strictly in your hosting provider's secret manager (never commit `.env` or put secrets in `VITE_*` variables):

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Server-side Gemini API key (never exposed to browser) |
| `APP_URL` | Yes | Canonical HTTPS origin (e.g. `https://edunova.yourdomain.com`) |
| `SESSION_SECRET` | Yes (Prod) | Random string (>=32 chars) for stateless HMAC session cookies across restarts |
| `ALLOWED_ORIGINS` | Recommended | Comma-separated trusted origins allowed by CORS |
| `DISABLE_LOCAL_JSON_DB` | Recommended | Set to `true` in Cloud Run / containers (automatic on Vercel) |
| `DAILY_AI_QUOTA` | Optional | Per-user daily AI request cap (default: `150`) |
| `MONTHLY_AI_QUOTA` | Optional | Per-user monthly AI request cap (default: `2500`) |
| `AUTH_RATE_LIMIT_MAX` | Optional | Max auth attempts per IP per 15 min window (default: `40`) |

---

## 3. Firebase Console Configuration Checklist

Before opening production traffic to external users:
1. **Enable Email/Password Sign-In** (if desired alongside Google Sign-In):
   - Open Firebase Console -> Project `pragmatic-orbit-ng33w` -> **Authentication -> Sign-in method**.
   - Click **Email/Password** -> enable **Email/Password** -> **Save**.
   - (Google Sign-In is already active.)
2. **Authorized Domains**:
   - In **Authentication -> Settings -> Authorized domains**, add your production domain(s) (e.g., `your-app.vercel.app`, custom domain, Cloud Run URL).
3. **Review & Audit Firestore Rules**:
   - Inspect `firestore.rules` in Firebase Console -> **Firestore Database -> Rules** and confirm all 23 collections enforce verified owner access (`request.auth.uid == userId && request.auth.token.email_verified == true`).

---

## 4. Deploying to Vercel

1. Connect the repository to Vercel.
2. `vercel.json` is preconfigured with:
   - `buildCommand: "npm run build"`
   - `outputDirectory: "dist"`
   - `/api/*` routed to `api/index.ts` (serverless Express handler with `DISABLE_LOCAL_JSON_DB=true` and `maxDuration: 60`).
3. Set `GEMINI_API_KEY`, `APP_URL`, `SESSION_SECRET`, and `ALLOWED_ORIGINS` in Vercel Project Settings -> Environment Variables.
4. Deploy and verify:
   - `GET https://<your-domain>/api/health` -> expects `{ "ok": true, "storageMode": "cloud_stateless", "localJsonEnabled": false }`
   - `GET https://<your-domain>/api/health/ready` -> expects HTTP `200` with `{ "ready": true }`

---

## 5. Deploying to Google Cloud Run

1. Build container image or deploy from source (`npm run build && npm run start`).
2. Configure environment variables:
   - `NODE_ENV=production`
   - `PORT=3000` (or container port matching Cloud Run service port)
   - `DISABLE_LOCAL_JSON_DB=true`
   - `GEMINI_API_KEY`, `SESSION_SECRET`, `APP_URL`, `ALLOWED_ORIGINS` via Secret Manager.
3. Configure Cloud Run health probes:
   - Startup / Readiness probe: `GET /api/health/ready`
   - Liveness probe: `GET /api/health`

---

## 6. Backup, Verification & Recovery

- **In-App Cloud Checkpoints & Portable Backups**: Users can save SHA-256 verified cloud checkpoints to `/users/{uid}/backups` and export/restore checksum-verified JSON archives in **Settings -> Cloud Database Sync, Backup & Recovery**.
- **CLI Backup Verification**:
  ```bash
  npx tsx scripts/verify-backup.ts .data/backups/edunova-db.pre-migration.2026-12-15T13-25-57-793Z.json
  npx tsx scripts/verify-backup.ts --snapshot
  ```
- **Firestore Managed Backups**: Configure scheduled Firestore PITR / Cloud Storage exports in Google Cloud Console for database-wide disaster recovery.

---

## 7. Rollback Procedure

1. **Application Rollback**: Promote the previous healthy Vercel deployment or Cloud Run revision (`gcloud run services update-traffic`).
2. **Firestore Rules Rollback**: In Firebase Console -> Firestore -> Rules -> Release History, restore the previous verified rule release.
3. **Data Recovery**: Restore individual user workspaces from a SHA-256 verified portable JSON backup via **Settings -> Restore Backup JSON** or `POST /api/account/restore`.
