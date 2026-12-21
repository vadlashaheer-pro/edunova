# EduNova — Verified Technical Reference Architecture

This document records the concrete, verified technical standards and architectural decisions governing EduNova's actual production codebase.

---

## 1. Frontend & Bundle Architecture (React 19 + TypeScript + Vite 8)

- **Code Splitting:** Top-level pages (`LandingPage`, `AuthPage`, `OnboardingPage`, `WorkspaceShell`) and heavy workspace views (`CoursesStudioView`, `LessonEnvironmentView`, `TutorView`, `QuizzesAndGapsView`, `StudyToolsView`, `PlannerAnalyticsSettingsView`, `DiscoveryCommunityView`, `HelpSupportView`) are loaded via `React.lazy` + `Suspense` with accessible loading fallbacks.
- **On-Demand Heavy Libraries:** `jspdf` is dynamically imported (`await import('jspdf')`) inside `src/lib/pdfReport.ts` only when the learner explicitly exports a PDF progress report, removing hundreds of kilobytes from the initial critical path.
- **Vendor Chunking (`vite.config.ts`):** `build.rollupOptions.output.manualChunks` separates `vendor-react`, `vendor-firebase`, `vendor-recharts`, and `vendor-lucide` for long-term browser caching and fast initial hydration.
- **Runtime Fault Isolation:** `AppErrorBoundary` in `src/main.tsx` catches unexpected render and Firestore errors, presenting an actionable recovery UI instead of a blank screen.

---

## 2. Cloud Persistence & Multi-Device Sync (Firebase Firestore)

- **Data Model:** Strict user-partitioned hierarchy `users/{uid}` (root profile + `syncVersion` monotonic counter + `schemaVersion`) with normalized subcollections: `courses`, `customSubjects`, `learningPaths`, `tutorSessions`, `quizAttempts`, `knowledgeGaps`, `flashcards`, `notes`, `documents`, `studyTasks`, `focusSessions`, `learningGoals`, `libraryCollections`, `notifications`, `supportTickets`, `courseJobs`, `activityLog`, `securityAuditLog`, `contentReports`, `backups`, `teachingSessions`, `progressReports`.
- **Conflict-Safe Multi-Device Sync (`src/lib/firestoreSync.ts`):**
  - Real-time single-document listener (`onSnapshot` on `users/{uid}`) detects remote `syncVersion` increments with minimal read cost.
  - Pre-write remote version verification detects concurrent edits from another device and runs deterministic timestamp-aware per-entity merging (`mergeCloudAndServerWorkspace`) before writing, preventing silent overwrites.
  - Diff-only `writeBatch` commits (chunked at `<= 350` ops) write only modified documents.
- **Security Rules (`firestore.rules`):** Deny-by-default; every collection enforces `request.auth.uid == uid`, `email_verified == true`, owner ID immutability, bounded document sizes/lengths, and append-only audit logs. Validated with `eslint firestore.rules` and `tests/firestore.rules.test.ts`.
- **Stateless Cloud Backend:** When `DISABLE_LOCAL_JSON_DB=true` (or `VERCEL=1`), `server/store.ts` performs zero local filesystem reads/writes and hydrates user state in memory from verified client Firestore snapshots via `POST /api/workspace/hydrate`.

---

## 3. Authentication & Session Security

- **Verified Identity Flow:**
  - Firebase Auth Google Sign-In + ID token verification (`server/firebaseAuth.ts`) mints HttpOnly, SameSite=Lax/Strict HMAC-signed session cookies (`SESSION_SECRET`).
  - Optional `REQUIRE_FIREBASE_AUTH=true` environment toggle disables Express-only password registration/login for strict Firebase-only cloud deployments while preserving local/preview compatibility when unset.
  - In-memory bearer token refresh (`src/lib/api.ts`) transparently refreshes expired Firebase ID tokens on HTTP 401 before falling back to sign-out.
- **Account Isolation:** Every backend API endpoint reads `req.userId` exclusively from the verified session/token—never from request bodies or query parameters—and accesses only that user's store partition.

---

## 4. AI Reliability, Pedagogy & Cost Engineering (`@google/genai`)

- **Model Routing:**
  - `gemini-3.5-flash-lite` (`FAST_MODEL`): interactive AI Tutor streaming, step-by-step AI Teacher turns, flashcards, note assistance, and quick quizzes.
  - `gemini-4-hydrogen` (`REASONING_MODEL`): multi-module curriculum planning, deep pedagogical evaluation, and complex document analysis.
  - Bidirectional failover + 30-second congestion circuit breaker (`server/gemini.ts`) + per-request `AbortSignal` propagation.
- **Structured Output Safety (`server/aiTeacher.ts`):**
  - `safeParseStructuredJson` strips accidental markdown code fences, extracts balanced JSON objects, validates required fields, and falls back deterministically rather than crashing on malformed model responses.
  - Hard per-call timeout guard prevents hanging serverless requests.
- **Document Upload Security (`server/gemini.ts` + `server.ts`):**
  - Validates MIME allowlist, base64 integrity, `<= 4 MB` decoded size, and binary magic-byte signatures (`%PDF-`, PNG `89 50 4E 47`, JPEG `FF D8 FF`, WEBP `RIFF....WEBP`, DOCX ZIP `50 4B 03 04`) before passing payloads to `mammoth` or Gemini OCR.
  - Corrupted, empty, oversized, or spoofed files return clean HTTP 400 / 413 responses with actionable messages; raw binaries are never stored in Firestore.

---

## 5. Adaptive Learning & Assessment Mechanics

- **6-State Evidence-Based Mastery (`server/intelligence.ts`):**
  - `not_started` → `learning` (lesson interaction) → `developing` / `proficient` / `mastered` (verified quiz, diagnostic, or AI Teacher check scores; `mastered` requires >=85% across multiple checks) → `needs_revision` (14-day inactivity decay or low reassessment score).
- **7-Stage Adaptive Difficulty:** Calibrated from class/grade level, subject familiarity, and rolling accuracy, automatically stepping up on streaks and simplifying with hints/prerequisites on misconceptions.
- **SM-2 Spaced Repetition:** Deterministic ease-factor (`>= 1.3`), interval, and repetition scheduling on every flashcard review.
- **Idempotency & Resumability:**
  - Server-side `submissionId` deduplication on quiz submissions and assessment evaluations prevents duplicate attempts/mastery distortion from double-clicks or network retries.
  - Client-side user-scoped draft persistence preserves in-progress onboarding diagnostic and quiz answers across accidental page refreshes.

---

## 6. Security & Compliance Baseline (OWASP Web Standards)

- Helmet security headers + Content Security Policy (no `unsafe-eval`, scoped connect-src).
- Strict origin allowlist (`APP_URL`, `ALLOWED_ORIGINS`) + custom header CSRF protection (`X-Requested-With: EduNova`).
- Per-IP auth rate limiting (`AUTH_RATE_LIMIT_MAX`) and per-user daily/monthly AI quotas (`DAILY_AI_QUOTA`, `MONTHLY_AI_QUOTA`).
- Zero API keys or secrets in frontend bundles (`dist/` verified via automated scan).
- Accessible Privacy Policy, Terms of Service, and AI Educational Accuracy Disclaimer modal reachable from Landing, Auth, and Help/Settings.
