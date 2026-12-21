# EduNova — Controlled Real-World Beta Production Readiness Guide

**Version:** Master Completion Release (2026-12-15)  
**Target Deployment:** Controlled real-world student beta (Cloud Run / Node.js server or Vercel + Firebase Firestore)

---

## 1. Required Environment Variables

Configure all secrets in your hosting provider's secret manager (never commit `.env` files to source control):

| Variable | Required | Scope | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Server only | Server-side Gemini AI tutoring, course generation, OCR, and evaluation |
| `SESSION_SECRET` | Yes | Server only | High-entropy random string (>=32 chars) signing HttpOnly session cookies |
| `APP_URL` | Yes | Server only | Canonical HTTPS origin for CORS allowlist and security policies |
| `ALLOWED_ORIGINS` | Optional | Server only | Comma-separated extra trusted HTTPS origins |
| `DISABLE_LOCAL_JSON_DB` | Recommended (`true`) | Server only | Forces 100% stateless cloud mode with zero local disk writes |
| `REQUIRE_FIREBASE_AUTH` | Recommended (`true`) | Server only | Disables Express-only password endpoints so all production identities come from Firebase Auth |
| `DAILY_AI_QUOTA` | Optional (default `150`) | Server only | Per-user UTC daily AI request cap |
| `MONTHLY_AI_QUOTA` | Optional (default `2500`) | Server only | Per-user monthly AI request cap |
| `AUTH_RATE_LIMIT_MAX` | Optional (default `40`) | Server only | Max auth requests per 15 minutes per IP |

---

## 2. Pre-Launch Operator Checklist (External Actions Required)

Before inviting external beta students on a custom domain:

1. **Enable Email/Password Provider in Firebase Console (Required if using email login with Firebase):**
   - Open Firebase Console -> Project `pragmatic-orbit-ng33w` -> Authentication -> Sign-in method -> Enable **Email/Password** (Google Sign-In is already active).
   - Add your production domain to **Authentication -> Settings -> Authorized domains**.
2. **Review & Audit `firestore.rules`:**
   - Current rules enforce deny-by-default, `request.auth.uid == uid`, `email_verified == true`, field allowlists, size bounds, and immutable audit logs (verified 7/7 tests + 0 ESLint errors).
   - Always review rules again before expanding beyond controlled beta or adding new collections.
3. **Provision Cloud Backups & Alerts:**
   - Enable scheduled Firestore automated backups in Google Cloud Console (`gcloud firestore backups schedules create ...`).
   - Configure budget alerts on Google Cloud / Gemini API billing to prevent unexpected usage spikes.
4. **Verify Health Probes:**
   - Liveness: `GET /api/health` -> returns `200 OK` with `ok: true`, `storageMode`, `requireFirebaseAuth`, and `uptimeSeconds`.
   - Readiness: `GET /api/health/ready` -> returns `200 OK` when both Gemini and Firebase are configured (`503` otherwise).

---

## 3. Data Migration, Backup & Account Recovery

- **Legacy-to-Cloud Verification CLI:** Run `npx tsx scripts/migrate-local-to-cloud.ts --dry-run` (or without `--dry-run` to export) to inspect any legacy `.data/edunova-db.json` snapshot, compute SHA-256 checksums across all 19 workspace collections, and emit `schemaVersion: 2` portable backup files without exposing password hashes or `@edunova.test` accounts.
- **Learner Self-Service Export / Restore:** Learners can export a checksum-verified JSON backup (`GET /api/account/backup`), save cloud backup checkpoints in Firestore (`users/{uid}/backups/*`), download Weekly/Monthly Progress PDFs, or permanently delete all account + cloud records from Settings.
- **Multi-Device Sync & Stateless Job Recovery:** Real-time `syncVersion` tracking with pre-write remote version checks, Firestore size bounding for lesson teaching state, timestamp-aware entity merging (`shared/mergeUtils.ts`), and automatic recovery of orphaned active background course jobs on cloud hydration protect concurrent edits and resume interrupted work across restarts.

---

## 4. Security, Privacy & Legal Compliance

- **Zero Secrets in Frontend Bundles:** Verified `dist/` build contains zero `GEMINI_API_KEY` or `SESSION_SECRET` strings.
- **File Upload Safety:** Strict MIME allowlist, 4 MB ceiling (`HTTP 413`), and binary magic-byte header validation (`%PDF-`, PNG, JPEG, WEBP, DOCX ZIP `PK`, UTF-8 null-byte rejection -> `HTTP 400`). Raw binaries are never stored in Firestore.
- **Accessible Legal & Beta Disclaimers:** Clickable Privacy Policy, Terms of Service, and AI Educational Accuracy Disclaimer modals are wired in Landing Page, Registration (`AuthPage`), and Help & Support.

---

## 5. Verification & Build Commands

```bash
# Type-check & lint
npm run lint
npx eslint firestore.rules

# Production build & bundle check
npm run build
ls -lh dist/assets

# Automated test suites
npx tsx --test tests/firestore.rules.test.ts
npx tsx --test tests/production-e2e.test.ts
npx tsx --test tests/ai-teacher.eval.test.ts
```
