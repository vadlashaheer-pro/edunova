import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  CURATED_OER_COURSES,
  LEARNING_CATEGORIES,
  VERIFIED_EXTERNAL_RESOURCES,
} from './server/catalog.ts';
import {
  AiAbortError,
  adaptCourseInPlace,
  adaptLessonExplanation,
  analyzeStudyDocument,
  answerDocumentQuestion,
  assistStudyNote,
  chatWithTutor,
  compareDocuments,
  diagnoseMisconception,
  evaluateAssessmentAnswer,
  extractTextFromUploadedFile,
  formatGeminiError,
  generateAdaptiveQuestion,
  generateDocumentStudyGuide,
  generateExamPaper,
  generateFlashcards,
  generateLandingCoursePreview,
  generateLearningPath,
  generateLessonContent,
  generateQuiz,
  generateStudyPlan,
  gradeExamSubmission,
  isGeminiConfigured,
  MODEL_POLICY,
  planPersonalizedCourse,
  streamChatWithTutor,
  SUPPORTED_UPLOAD_MIME_TYPES,
  synthesizeSpeechWithGemini,
  transcribeAudioWithGemini,
  UploadValidationError,
  type CourseAdaptationGoal,
  type ExplanationAdaptationStyle,
  type NoteAssistAction,
} from './server/gemini.ts';
import {
  cancelAllJobsForUser,
  cancelCourseGenerationJob,
  enqueueCourseGenerationJob,
  recoverInterruptedJobs,
  recoverUserInterruptedJobs,
  resumeCourseGenerationJob,
} from './server/courseJobs.ts';
import {
  buildAdaptiveRecommendations,
  buildKnowledgeGraph,
  buildPersonalLearningTwin,
  buildProgressReport,
  buildWeeklyProgressSeries,
  calculateLearningStreak,
  calculateNextSm2Review,
  checkDailyMonthlyAiQuota,
  checkUserAiRateLimit,
  getOrInitTwinState,
  incrementAiUsageWithQuotas,
  inferMisconceptionCategoryFallback,
  normalizeMasteryStatus,
  retrieveRelevantDocumentChunks,
  upsertConfidenceCalibration,
  upsertEvidenceBasedTopicMastery,
  upsertMisconceptionRecord,
  validateAndRepairCourseQuality,
  type AIUsageBucket,
} from './server/intelligence.ts';
import {
  analyzeCustomSubject,
  detectSubjectPedagogy,
  evaluateTeachingStepAnswer,
  explainWhiteboardInteraction,
  generateInteractiveTeachingStep,
  getInitialDifficultyStageForProfile,
  handleTeacherControlOrInterruption,
  TOTAL_TEACHING_STEPS,
} from './server/aiTeacher.ts';
import {
  isServerFirebaseConfigured,
  verifyFirebaseIdToken,
} from './server/firebaseAuth.ts';
import { validateEmailStrict } from './shared/validation.ts';
import { isSessionSecretConfigured, store } from './server/store.ts';
import type {
  ActivityEvent,
  AdaptiveDifficultyStage,
  AppNotification,
  AssessmentQuestion,
  ContentReport,
  Course,
  CustomSubject,
  ExamAttempt,
  ExamFormatType,
  ExamSession,
  Flashcard,
  FocusSession,
  KnowledgeGap,
  LearnerProfile,
  LearningGoal,
  LearningPath,
  LessonTeachingState,
  LibraryCollection,
  NotificationPreferences,
  QuizAttempt,
  SecurityAuditEntry,
  StudyDocument,
  StudyGuideArtifact,
  StudyNote,
  StudyTask,
  SupportTicket,
  TeacherControlAction,
  TeacherTeachingStyle,
  TutorMode,
  TutorSession,
  WhiteboardScene,
} from './shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SERVER_STARTED_AT = Date.now();

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Strict origin-allowlisted CORS & baseline security headers (never wildcard * on authenticated routes)
const CONFIGURED_ORIGINS = new Set(
  [
    process.env.APP_URL,
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ]
    .map((v) => (v || '').trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
  if (origin) {
    let allowed = CONFIGURED_ORIGINS.has(origin);
    if (!allowed) {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
          .split(',')[0]
          .trim()
          .toLowerCase();
        if (reqHost && originHost === reqHost) {
          allowed = true;
        }
      } catch {
        allowed = false;
      }
    }
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '8mb' }));

// Attach lightweight Server-Timing header & no-store caching on every /api/* response
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const startedAt = performance.now();
  const origEnd = res.end.bind(res);
  res.end = ((...args: Parameters<typeof res.end>) => {
    if (!res.headersSent) {
      const totalMs = Math.round(performance.now() - startedAt);
      const existing = res.getHeader('Server-Timing');
      const timing = existing ? `${String(existing)}, total;dur=${totalMs}` : `total;dur=${totalMs}`;
      res.setHeader('Server-Timing', timing);
    }
    return origEnd(...args);
  }) as typeof res.end;
  next();
});

// Create an AbortSignal tied to client disconnect so cancelled requests stop waiting immediately
function createRequestAbortSignal(req: Request, res: Response): AbortSignal {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  return controller.signal;
}

// In-flight deduplication for lesson generation so rapid double-clicks share one Gemini call
const inFlightLessonGenerations = new Map<
  string,
  Promise<{ content: import('./shared/types.ts').LessonContent; modelUsed: string; aiMs: number }>
>();

function shouldEmitNotification(
  prefs: NotificationPreferences | undefined,
  category: AppNotification['category']
): boolean {
  if (!prefs) return true;
  if (category === 'study_reminder') return prefs.studyReminders;
  if (category === 'flashcard_review') return prefs.revisionReminders;
  if (category === 'milestone') return prefs.goalMilestones && prefs.courseUpdates;
  if (category === 'account') return prefs.accountAlerts;
  return true;
}

// Helper to apply AI usage + quota tracking + activity + notification inside a single workspace update
function withAiBookkeeping(
  ws: import('./shared/types.ts').UserWorkspaceData,
  opts: {
    usageBucket?: AIUsageBucket;
    activity?: Omit<ActivityEvent, 'id' | 'timestamp'>;
    notification?: Omit<AppNotification, 'id' | 'read' | 'createdAt'>;
  }
): import('./shared/types.ts').UserWorkspaceData {
  const now = new Date().toISOString();
  const nextUsage = opts.usageBucket
    ? incrementAiUsageWithQuotas(ws.aiUsage, opts.usageBucket, now)
    : ws.aiUsage;
  const nextActivity = opts.activity
    ? [
        {
          ...opts.activity,
          id: `act_${crypto.randomBytes(6).toString('hex')}`,
          timestamp: now,
        },
        ...ws.activityLog,
      ].slice(0, 250)
    : ws.activityLog;
  const allowNotif =
    opts.notification && shouldEmitNotification(ws.notificationPreferences, opts.notification.category);
  const nextNotifications =
    opts.notification && allowNotif
      ? [
          {
            ...opts.notification,
            id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
            read: false,
            createdAt: now,
          },
          ...(ws.notifications || []),
        ].slice(0, 50)
      : ws.notifications || [];

  return {
    ...ws,
    aiUsage: nextUsage,
    activityLog: nextActivity,
    notifications: nextNotifications,
  };
}

// Simple in-memory rate limiter for public demo endpoint
const demoHits = new Map<string, { count: number; resetAt: number }>();
function checkDemoRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = demoHits.get(ip);
  if (!entry || now > entry.resetAt) {
    demoHits.set(ip, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= 8) return false;
  entry.count += 1;
  return true;
}

// Sliding-window brute-force limiter for authentication endpoints (30 req / 15 min per IP)
const authHits = new Map<string, number[]>();
function requireAuthRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = String(req.ip || req.headers['x-forwarded-for'] || 'local')
    .split(',')[0]
    .trim();
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = Number(process.env.AUTH_RATE_LIMIT_MAX) || 40;
  const recent = (authHits.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxAttempts) {
    const retryAfter = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: `Too many authentication attempts. Please wait ${retryAfter}s and try again.`,
    });
    return;
  }
  recent.push(now);
  authHits.set(ip, recent);
  next();
}

interface AuthedRequest extends Request {
  userId?: string;
  authToken?: string;
}

const SESSION_COOKIE_NAME = 'edunova_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function isSameOriginMutationAllowed(req: Request): boolean {
  // Custom header set by our SPA client prevents cross-site form/simple CSRF requests
  if (req.headers['x-requested-with'] === 'EduNova') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  let token = '';
  let authenticatedViaCookie = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      authenticatedViaCookie = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  // Enforce CSRF protection on cookie-authenticated state-changing requests
  const method = req.method.toUpperCase();
  if (
    authenticatedViaCookie &&
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') &&
    !isSameOriginMutationAllowed(req)
  ) {
    res.status(403).json({ error: 'Cross-site state-changing request rejected.' });
    return;
  }

  let userId = store.verifySessionToken(token);
  // Also accept verified Firebase ID tokens via Bearer Authorization
  if (!userId && !authenticatedViaCookie && token.split('.').length === 3 && isServerFirebaseConfigured()) {
    try {
      const fbUser = await verifyFirebaseIdToken(token);
      if (fbUser?.uid && fbUser.email) {
        const synced = store.upsertFirebaseUser({
          uid: fbUser.uid,
          email: fbUser.email,
          fullName: fbUser.name || fbUser.email.split('@')[0],
          emailVerified: fbUser.emailVerified,
          provider: fbUser.provider,
        });
        userId = synced.user.id;
      }
    } catch {
      // Fall through to standard 401 response
    }
  }

  if (!userId) {
    if (authenticatedViaCookie) {
      clearSessionCookie(req, res);
    }
    res.status(401).json({ error: 'Your session is invalid or has expired. Please sign in again.' });
    return;
  }
  req.userId = userId;
  req.authToken = token;
  next();
}

function requireAiRateLimit(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const check = checkUserAiRateLimit(req.userId, 20);
  if (!check.allowed) {
    res.status(429).json({
      error: `AI request rate limit reached. Please wait ${check.retryAfterSeconds}s before trying again.`,
    });
    return;
  }
  try {
    const ws = store.getWorkspace(req.userId);
    const quota = checkDailyMonthlyAiQuota(ws.aiUsage);
    if (!quota.allowed) {
      res.status(429).json({
        error: quota.reason || 'AI usage quota exceeded. Please try again later.',
      });
      return;
    }
  } catch {
    // If user lookup fails, downstream route handles 404 cleanly
  }
  next();
}

function trackAiUsage(userId: string, bucket: AIUsageBucket): void {
  store.updateWorkspace(userId, (ws) => ({
    ...ws,
    aiUsage: incrementAiUsageWithQuotas(ws.aiUsage, bucket),
  }));
}

function appendSecurityAudit(
  userId: string,
  action: SecurityAuditEntry['action'],
  detail: string
): void {
  try {
    store.updateWorkspace(userId, (ws) => ({
      ...ws,
      securityAuditLog: [
        {
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          action,
          detail: detail.slice(0, 180),
          timestamp: new Date().toISOString(),
        },
        ...(ws.securityAuditLog || []),
      ].slice(0, 50),
    }));
  } catch {
    // Ignore if account no longer exists
  }
}

function pushNotification(
  userId: string,
  notif: Omit<AppNotification, 'id' | 'read' | 'createdAt'>
): void {
  store.updateWorkspace(userId, (ws) => {
    if (!shouldEmitNotification(ws.notificationPreferences, notif.category)) {
      return ws;
    }
    const existing = ws.notifications || [];
    const newItem: AppNotification = {
      ...notif,
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      read: false,
      createdAt: new Date().toISOString(),
    };
    return {
      ...ws,
      notifications: [newItem, ...existing].slice(0, 50),
    };
  });
}

function formatError(err: unknown): string {
  return formatGeminiError(err, 'An unexpected server error occurred.').message;
}

function addActivity(
  userId: string,
  event: Omit<ActivityEvent, 'id' | 'timestamp'>
): void {
  store.updateWorkspace(userId, (ws) => ({
    ...ws,
    activityLog: [
      {
        ...event,
        id: `act_${crypto.randomBytes(6).toString('hex')}`,
        timestamp: new Date().toISOString(),
      },
      ...ws.activityLog,
    ].slice(0, 250),
  }));
}

// ============================================================
// PUBLIC ROUTES
// ============================================================

app.get('/api/health', (_req, res) => {
  const storage = store.getStorageInfo();
  res.json({
    ok: true,
    geminiConfigured: isGeminiConfigured(),
    firebaseConfigured: isServerFirebaseConfigured(),
    requireFirebaseAuth: process.env.REQUIRE_FIREBASE_AUTH === 'true',
    storageMode: storage.mode,
    localJsonEnabled: storage.localJsonEnabled,
    uptimeSeconds: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
    modelPolicy: MODEL_POLICY,
  });
});

app.get('/api/health/ready', (_req, res) => {
  const geminiReady = isGeminiConfigured();
  const firebaseReady = isServerFirebaseConfigured();
  const storage = store.getStorageInfo();
  const ready = geminiReady && firebaseReady;
  res.status(ready ? 200 : 503).json({
    ready,
    checks: {
      geminiConfigured: geminiReady,
      firebaseConfigured: firebaseReady,
      sessionSecretConfigured: isSessionSecretConfigured,
      appUrlConfigured: Boolean(process.env.APP_URL),
      requireFirebaseAuth: process.env.REQUIRE_FIREBASE_AUTH === 'true',
      storageMode: storage.mode,
      statelessReady: storage.mode === 'cloud_stateless' || firebaseReady,
    },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/catalog', (_req, res) => {
  res.json({
    categories: LEARNING_CATEGORIES,
    curatedCourses: CURATED_OER_COURSES,
    resources: VERIFIED_EXTERNAL_RESOURCES,
  });
});

app.post('/api/ai/demo-preview', async (req, res) => {
  const ip = req.ip || 'local';
  if (!checkDemoRateLimit(ip)) {
    res.status(429).json({ error: 'Rate limit reached for demo previews. Please wait a minute or sign in.' });
    return;
  }
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  if (topic.length < 2 || topic.length > 160) {
    res.status(400).json({ error: 'Please enter a learning topic between 2 and 160 characters.' });
    return;
  }
  try {
    const preview = await generateLandingCoursePreview(topic);
    res.json({ preview });
  } catch (err) {
    res.status(502).json({ error: formatError(err) });
  }
});

// ============================================================
// AUTHENTICATION ROUTES
// ============================================================

const isFirebaseOnlyAuthRequired = (): boolean => process.env.REQUIRE_FIREBASE_AUTH === 'true';

// Bounded in-memory idempotency cache (prevents duplicate quiz/assessment submissions on retries/double-clicks)
const submissionIdCache = new Map<string, { expiresAt: number; payload: unknown }>();
function getIdempotentSubmission<T>(userId: string, submissionId: unknown): T | null {
  if (typeof submissionId !== 'string') return null;
  const key = submissionId.trim();
  if (key.length < 6 || key.length > 120) return null;
  const fullKey = `${userId}:${key}`;
  const hit = submissionIdCache.get(fullKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    submissionIdCache.delete(fullKey);
    return null;
  }
  return hit.payload as T;
}
function storeIdempotentSubmission(userId: string, submissionId: unknown, payload: unknown): void {
  if (typeof submissionId !== 'string') return;
  const key = submissionId.trim();
  if (key.length < 6 || key.length > 120) return;
  if (submissionIdCache.size > 2000) {
    const now = Date.now();
    for (const [k, v] of submissionIdCache.entries()) {
      if (v.expiresAt <= now) submissionIdCache.delete(k);
    }
    if (submissionIdCache.size > 2000) submissionIdCache.clear();
  }
  submissionIdCache.set(`${userId}:${key}`, {
    expiresAt: Date.now() + 15 * 60_000,
    payload,
  });
}

app.post('/api/auth/register', requireAuthRateLimit, (req, res) => {
  if (isFirebaseOnlyAuthRequired()) {
    res.status(403).json({
      error: 'Direct server registration is disabled in cloud-only auth mode. Please sign in with Firebase Authentication.',
    });
    return;
  }
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (fullName.length < 2 || fullName.length > 80) {
    res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
    return;
  }
  const emailCheck = validateEmailStrict(rawEmail);
  if (!emailCheck.valid) {
    res.status(400).json({ error: emailCheck.error || 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  try {
    const result = store.registerUser(fullName, emailCheck.normalized, password);
    appendSecurityAudit(result.user.id, 'register', 'Account created with email & password.');
    setSessionCookie(req, res, result.token);
    res.status(201).json(result);
  } catch (err) {
    res.status(409).json({ error: formatError(err) });
  }
});

app.post('/api/auth/firebase-sync', requireAuthRateLimit, async (req, res) => {
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
  const fullNameOverride =
    typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 80) : '';

  if (!idToken) {
    res.status(400).json({ error: 'Firebase ID token is required.' });
    return;
  }
  if (!isServerFirebaseConfigured()) {
    res.status(503).json({ error: 'Firebase authentication is not configured on the server.' });
    return;
  }

  try {
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified || !verified.email) {
      res.status(401).json({ error: 'Invalid or expired Firebase authentication token.' });
      return;
    }

    const emailCheck = validateEmailStrict(verified.email);
    const cleanEmail = emailCheck.valid ? emailCheck.normalized : verified.email.trim().toLowerCase();
    const synced = store.upsertFirebaseUser({
      uid: verified.uid,
      email: cleanEmail,
      fullName: fullNameOverride || verified.name || cleanEmail.split('@')[0],
      emailVerified: verified.emailVerified,
      provider: verified.provider,
    });

    appendSecurityAudit(
      synced.user.id,
      'firebase_sync',
      `Signed in via ${verified.provider === 'firebase_google' ? 'Google Sign-In' : 'Firebase Email'}.`
    );
    setSessionCookie(req, res, synced.token);
    res.json({
      user: synced.user,
      workspace: store.getWorkspace(synced.user.id),
      token: synced.token,
    });
  } catch (err) {
    res.status(401).json({ error: formatError(err) });
  }
});

app.post('/api/auth/login', requireAuthRateLimit, (req, res) => {
  if (isFirebaseOnlyAuthRequired()) {
    res.status(403).json({
      error: 'Direct server password sign-in is disabled in cloud-only auth mode. Please sign in with Firebase Authentication.',
    });
    return;
  }
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!rawEmail.trim() || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  try {
    const result = store.authenticateUser(rawEmail.trim().toLowerCase(), password);
    appendSecurityAudit(result.user.id, 'login', 'Signed in with email & password.');
    setSessionCookie(req, res, result.token);
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: formatError(err) });
  }
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const header = req.headers.authorization;
  let token = '';
  let authenticatedViaCookie = false;
  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      authenticatedViaCookie = true;
    }
  }
  if (authenticatedViaCookie && !isSameOriginMutationAllowed(req)) {
    res.status(403).json({ error: 'Cross-site state-changing request rejected.' });
    return;
  }
  if (token) {
    const uid = store.verifySessionToken(token);
    if (uid) appendSecurityAudit(uid, 'logout', 'Signed out and revoked session token.');
    store.revokeToken(token);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', requireAuthRateLimit, (req, res) => {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
  const emailCheck = validateEmailStrict(rawEmail);
  if (!emailCheck.valid) {
    res.status(400).json({ error: emailCheck.error || 'Please enter a valid email address.' });
    return;
  }
  res.json({
    ok: true,
    message:
      'If this account uses Firebase Email/Password sign-in, a password reset link is sent via Firebase Authentication. For Google accounts, sign in directly with Google.',
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }
  recoverUserInterruptedJobs(req.userId!);
  const workspace = store.getWorkspace(req.userId!);
  res.json({ user, workspace });
});

// Cloud-first hydration endpoint: restores the authenticated user's Firestore cloud state into
// a stateless server instance (cold starts, multi-device sync) strictly scoped to req.userId.
app.post('/api/workspace/hydrate', requireAuth, (req: AuthedRequest, res) => {
  const profile = req.body?.profile;
  const workspace = req.body?.workspace;
  if ((!profile || typeof profile !== 'object') && (!workspace || typeof workspace !== 'object')) {
    res.status(400).json({ error: 'Cloud hydration requires a valid profile or workspace object.' });
    return;
  }
  try {
    const hydrated = store.hydrateUserFromCloud(req.userId!, { profile, workspace });
    if (recoverUserInterruptedJobs(req.userId!) > 0) {
      res.json({
        user: hydrated.user,
        workspace: store.getWorkspace(req.userId!),
      });
      return;
    }
    res.json(hydrated);
  } catch (err) {
    res.status(404).json({ error: formatError(err) });
  }
});

// Paginated collection reader for scalable large-workspace browsing
app.get('/api/workspace/collection/:name', requireAuth, (req: AuthedRequest, res) => {
  const ws = store.getWorkspace(req.userId!);
  const name = req.params.name;
  const rawLimit = Number(req.query?.limit);
  const rawOffset = Number(req.query?.offset);
  const pageLimit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.round(rawLimit))) : 25;
  const pageOffset = Number.isFinite(rawOffset) ? Math.max(0, Math.round(rawOffset)) : 0;

  const collections: Record<string, unknown[]> = {
    courses: ws.courses || [],
    customSubjects: ws.customSubjects || [],
    notes: ws.notes || [],
    flashcards: ws.flashcards || [],
    quizzes: ws.quizAttempts || [],
    documents: ws.documents || [],
    tasks: ws.studyTasks || [],
    activity: ws.activityLog || [],
    notifications: ws.notifications || [],
    supportTickets: ws.supportTickets || [],
  };

  const list = collections[name];
  if (!list) {
    res.status(400).json({ error: 'Unsupported collection name.' });
    return;
  }
  const items = list.slice(pageOffset, pageOffset + pageLimit);
  res.json({
    collection: name,
    items,
    total: list.length,
    limit: pageLimit,
    offset: pageOffset,
    hasMore: pageOffset + items.length < list.length,
  });
});

// Portable checksum-verified account backup & restore
app.get('/api/account/backup', requireAuth, (req: AuthedRequest, res) => {
  try {
    const backup = store.exportUserBackup(req.userId!);
    res.json({ backup });
  } catch (err) {
    res.status(404).json({ error: formatError(err) });
  }
});

app.post('/api/account/restore', requireAuth, (req: AuthedRequest, res) => {
  const backup = req.body?.backup;
  if (!backup || typeof backup !== 'object') {
    res.status(400).json({ error: 'A valid backup payload is required.' });
    return;
  }
  try {
    const restored = store.restoreUserBackup(req.userId!, backup);
    appendSecurityAudit(
      req.userId!,
      'preferences_updated',
      `Restored workspace from portable backup (checksum ${restored.verifiedChecksum ? 'verified' : 'unverified'}).`
    );
    res.json(restored);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Backup restore failed.' });
  }
});

app.delete('/api/auth/account', requireAuth, (req: AuthedRequest, res) => {
  cancelAllJobsForUser(req.userId!);
  const deleted = store.deleteUser(req.userId!, req.authToken);
  clearSessionCookie(req, res);
  if (!deleted) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/intelligence/summary', requireAuth, (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const ws = store.getWorkspace(req.userId!);
  const streak = calculateLearningStreak(ws.activityLog);
  const weeklyProgress = buildWeeklyProgressSeries(ws.activityLog, user.profile.dailyMinutes || 30);
  const recommendations = buildAdaptiveRecommendations(user.profile, ws);
  res.json({ streak, weeklyProgress, recommendations });
});

app.get('/api/intelligence/knowledge-graph', requireAuth, (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const ws = store.getWorkspace(req.userId!);
  const graph = buildKnowledgeGraph(user, ws);
  res.json({ graph });
});

app.post('/api/recommendations/:recId/dismiss', requireAuth, (req: AuthedRequest, res) => {
  const { recId } = req.params;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => {
    const existing = ws.dismissedRecommendationIds || [];
    if (existing.includes(recId)) return ws;
    return {
      ...ws,
      dismissedRecommendationIds: [...existing, recId].slice(-100),
    };
  });
  res.json({ workspace: updatedWs });
});

// ============================================================
// PROFILE & ONBOARDING ROUTES
// ============================================================

app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const patch = req.body as Partial<LearnerProfile>;
  const validInstitutions: LearnerProfile['institutionType'][] = [
    'school',
    'college',
    'university',
    'independent',
    'professional',
  ];
  try {
    const updatedUser = store.updateProfile(req.userId!, (current) => ({
      ...current,
      fullName:
        typeof patch.fullName === 'string' && patch.fullName.trim().length >= 2
          ? patch.fullName.trim().slice(0, 80)
          : current.fullName,
      ageRange: typeof patch.ageRange === 'string' ? patch.ageRange.slice(0, 40) : current.ageRange,
      country: typeof patch.country === 'string' ? patch.country.slice(0, 60) : current.country,
      preferredLanguage:
        typeof patch.preferredLanguage === 'string' && patch.preferredLanguage.trim()
          ? patch.preferredLanguage.trim().slice(0, 40)
          : current.preferredLanguage,
      classOrGrade:
        typeof patch.classOrGrade === 'string'
          ? patch.classOrGrade.trim().slice(0, 60)
          : current.classOrGrade,
      institutionType:
        patch.institutionType && validInstitutions.includes(patch.institutionType)
          ? patch.institutionType
          : current.institutionType,
      educationSystem:
        typeof patch.educationSystem === 'string'
          ? patch.educationSystem.slice(0, 80)
          : current.educationSystem,
      educationBackground: patch.educationBackground || current.educationBackground,
      currentStageLabel:
        typeof patch.currentStageLabel === 'string'
          ? patch.currentStageLabel.slice(0, 80)
          : typeof patch.classOrGrade === 'string' && patch.classOrGrade.trim()
            ? patch.classOrGrade.trim().slice(0, 80)
            : current.currentStageLabel,
      studiedSubjects: Array.isArray(patch.studiedSubjects)
        ? patch.studiedSubjects
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 60))
            .slice(0, 20)
        : current.studiedSubjects,
      examGoals: Array.isArray(patch.examGoals)
        ? patch.examGoals
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim().slice(0, 80))
            .slice(0, 10)
        : current.examGoals,
      interests: Array.isArray(patch.interests)
        ? patch.interests.filter((x): x is string => typeof x === 'string').slice(0, 20)
        : current.interests,
      goals: Array.isArray(patch.goals)
        ? patch.goals.filter((x): x is string => typeof x === 'string').slice(0, 12)
        : current.goals,
      dailyMinutes:
        typeof patch.dailyMinutes === 'number' && patch.dailyMinutes >= 5 && patch.dailyMinutes <= 360
          ? Math.round(patch.dailyMinutes)
          : current.dailyMinutes,
      customScheduleNote:
        typeof patch.customScheduleNote === 'string'
          ? patch.customScheduleNote.slice(0, 160)
          : current.customScheduleNote,
      onboardingCompleted:
        typeof patch.onboardingCompleted === 'boolean'
          ? patch.onboardingCompleted
          : current.onboardingCompleted,
      assessmentCompleted:
        typeof patch.assessmentCompleted === 'boolean'
          ? patch.assessmentCompleted
          : current.assessmentCompleted,
    }));
    appendSecurityAudit(req.userId!, 'profile_updated', 'Updated learner profile & study preferences.');
    res.json({ user: updatedUser });
  } catch (err) {
    res.status(400).json({ error: formatError(err) });
  }
});

// ============================================================
// ADAPTIVE KNOWLEDGE ASSESSMENT ROUTES
// ============================================================

app.post('/api/ai/assessment/next', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  const targetSubject =
    typeof req.body?.targetSubject === 'string' && req.body.targetSubject.trim()
      ? req.body.targetSubject.trim()
      : undefined;

  try {
    const question = await generateAdaptiveQuestion(user.profile, history, targetSubject);
    res.json({ question });
  } catch (err) {
    res.status(502).json({ error: formatError(err) });
  }
});

app.post('/api/ai/assessment/evaluate', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const question = req.body?.question as AssessmentQuestion | undefined;
  const studentAnswer = typeof req.body?.studentAnswer === 'string' ? req.body.studentAnswer.trim() : '';

  if (!question || !question.prompt || !studentAnswer) {
    res.status(400).json({ error: 'Question and student answer are required.' });
    return;
  }

  const submissionId = typeof req.body?.submissionId === 'string' ? req.body.submissionId.trim() : '';
  const cachedEval = getIdempotentSubmission<{ evaluation: unknown; user: unknown }>(
    req.userId!,
    submissionId
  );
  if (cachedEval) {
    res.json({ ...cachedEval, deduplicated: true });
    return;
  }

  try {
    const evaluation = await evaluateAssessmentAnswer(question, studentAnswer, user.profile);

    // Update real measured topic mastery (6-state evidence-based model)
    const updatedUser = store.updateProfile(req.userId!, (profile) => {
      const nextMastery = upsertEvidenceBasedTopicMastery(profile.knowledgeProfile.topicMastery, {
        subject: question.subject,
        topic: question.topic,
        evidenceType: 'assessment',
        score: evaluation.score,
        difficultyStage: question.difficulty || 2,
        prerequisiteConcept: evaluation.isCorrect ? undefined : question.prerequisiteConcept,
      });
      return {
        ...profile,
        knowledgeProfile: {
          ...profile.knowledgeProfile,
          topicMastery: nextMastery,
          lastAssessedAt: new Date().toISOString(),
        },
      };
    });

    // If incorrect, record a real knowledge gap
    if (!evaluation.isCorrect) {
      store.updateWorkspace(req.userId!, (ws) => {
        const exists = ws.knowledgeGaps.some(
          (g) =>
            g.severity !== 'resolved' &&
            g.topic.toLowerCase() === question.topic.toLowerCase() &&
            g.subject.toLowerCase() === question.subject.toLowerCase()
        );
        if (exists) return ws;
        const newGap: KnowledgeGap = {
          id: `gap_${crypto.randomBytes(6).toString('hex')}`,
          subject: question.subject,
          topic: question.topic,
          severity: evaluation.score < 40 ? 'high' : 'moderate',
          evidenceSource: 'Adaptive Knowledge Assessment',
          misconceptionSummary:
            evaluation.misconception || `Needs stronger conceptual footing in ${question.topic}.`,
          recommendedPrerequisite: question.prerequisiteConcept,
          detectedAt: new Date().toISOString(),
        };
        return { ...ws, knowledgeGaps: [newGap, ...ws.knowledgeGaps] };
      });
    }

    const responsePayload = { evaluation, user: updatedUser };
    storeIdempotentSubmission(req.userId!, submissionId, responsePayload);
    res.json(responsePayload);
  } catch (err) {
    res.status(502).json({ error: formatError(err) });
  }
});

app.post('/api/assessment/complete', requireAuth, (req: AuthedRequest, res) => {
  const updatedUser = store.updateProfile(req.userId!, (profile) => {
    const normalized = profile.knowledgeProfile.topicMastery.map((t) => ({
      ...t,
      status: normalizeMasteryStatus(t),
    }));
    const strong = normalized
      .filter((t) => t.status === 'mastered' || t.status === 'proficient')
      .map((t) => t.topic);
    const needs = normalized
      .filter((t) => t.status !== 'mastered' && t.status !== 'proficient')
      .map((t) => t.topic);
    const recommendedPaths =
      profile.interests.length > 0
        ? profile.interests.slice(0, 3).map((subj) => `Structured ${subj} Mastery Path`)
        : ['Foundational Analytical Reasoning Path'];

    const summary =
      normalized.length > 0
        ? `Assessed ${normalized.length} topic(s). ${
            strong.length > 0 ? `Demonstrated proficiency in ${strong.join(', ')}. ` : ''
          }${
            needs.length > 0
              ? `Recommended focused prerequisite building in ${needs.join(', ')}.`
              : 'Ready to explore intermediate and advanced concepts.'
          }`
        : 'Onboarding profile saved. Take an adaptive check anytime to build measured topic mastery.';

    return {
      ...profile,
      onboardingCompleted: true,
      assessmentCompleted: true,
      knowledgeProfile: {
        ...profile.knowledgeProfile,
        topicMastery: normalized,
        recommendedPaths,
        summary,
        lastAssessedAt: new Date().toISOString(),
      },
    };
  });

  addActivity(req.userId!, {
    type: 'assessment_completed',
    subject: updatedUser.profile.interests[0] || 'General',
    title: 'Completed Adaptive Knowledge Assessment',
    minutesSpent: 6,
  });

  res.json({ user: updatedUser, workspace: store.getWorkspace(req.userId!) });
});

// ============================================================
// INDEPENDENT AI COURSE GENERATION & CURATED COURSES
// ============================================================

app.post('/api/ai/courses/plan', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  if (topic.length < 2 || topic.length > 180) {
    res.status(400).json({ error: 'Please specify a course topic (2–180 characters).' });
    return;
  }

  // Prevent accidental duplicate submission within 20 seconds
  const ws = store.getWorkspace(req.userId!);
  const recentDuplicate = ws.courses.find(
    (c) =>
      c.title.toLowerCase() === topic.toLowerCase() &&
      Date.now() - new Date(c.createdAt).getTime() < 20_000
  );
  if (recentDuplicate) {
    res.json({ course: recentDuplicate, workspace: ws });
    return;
  }

  const signal = createRequestAbortSignal(req, res);

  try {
    const { courseData, modelUsed, aiMs } = await planPersonalizedCourse(
      {
        topic,
        objective: typeof req.body?.objective === 'string' ? req.body.objective.trim() : undefined,
        desiredDepth: req.body?.desiredDepth,
        availableStudyTime:
          typeof req.body?.availableStudyTime === 'string' ? req.body.availableStudyTime.trim() : undefined,
        deadline: typeof req.body?.deadline === 'string' ? req.body.deadline.trim() : undefined,
        preferredLanguage:
          typeof req.body?.preferredLanguage === 'string' ? req.body.preferredLanguage.trim() : undefined,
      },
      user.profile,
      signal
    );

    const now = new Date().toISOString();
    const rawCourse: Course = {
      ...courseData,
      id: `crs_${crypto.randomBytes(8).toString('hex')}`,
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: now,
    };
    const { course } = validateAndRepairCourseQuality(rawCourse);

    const updatedWs = store.updateWorkspace(req.userId!, (curr) =>
      withAiBookkeeping(
        {
          ...curr,
          courses: [course, ...curr.courses],
        },
        {
          usageBucket: 'coursePlans',
          activity: {
            type: 'course_generated',
            subject: course.subject,
            title: `Generated course: ${course.title}`,
            minutesSpent: 2,
          },
          notification: {
            title: 'New AI Course Ready',
            message: `Your personalised curriculum "${course.title}" is structured and ready to start.`,
            category: 'milestone',
            destinationTab: 'courses',
          },
        }
      )
    );

    res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
    res.status(201).json({ course, workspace: updatedWs, meta: { modelUsed, aiMs } });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Request cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

// Non-blocking background, incremental, resumable course generation jobs
app.post('/api/ai/courses/jobs', requireAuth, requireAiRateLimit, (req: AuthedRequest, res) => {
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  if (topic.length < 2 || topic.length > 180) {
    res.status(400).json({ error: 'Please specify a course topic (2–180 characters).' });
    return;
  }

  const job = enqueueCourseGenerationJob(req.userId!, {
    topic,
    objective: typeof req.body?.objective === 'string' ? req.body.objective.trim() : undefined,
    desiredDepth: req.body?.desiredDepth,
    availableStudyTime:
      typeof req.body?.availableStudyTime === 'string' ? req.body.availableStudyTime.trim() : undefined,
    deadline: typeof req.body?.deadline === 'string' ? req.body.deadline.trim() : undefined,
    preferredLanguage:
      typeof req.body?.preferredLanguage === 'string' ? req.body.preferredLanguage.trim() : undefined,
  });

  res.status(202).json({ job, workspace: store.getWorkspace(req.userId!) });
});

app.get('/api/ai/courses/jobs/:jobId', requireAuth, (req: AuthedRequest, res) => {
  recoverUserInterruptedJobs(req.userId!);
  const ws = store.getWorkspace(req.userId!);
  const job = (ws.courseJobs || []).find((j) => j.id === req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Course generation job not found.' });
    return;
  }
  const course = job.courseId ? ws.courses.find((c) => c.id === job.courseId) || null : null;
  res.json({ job, course, workspace: ws });
});

app.post('/api/ai/courses/jobs/:jobId/cancel', requireAuth, (req: AuthedRequest, res) => {
  const job = cancelCourseGenerationJob(req.userId!, req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Course generation job not found.' });
    return;
  }
  res.json({ job, workspace: store.getWorkspace(req.userId!) });
});

app.post('/api/ai/courses/jobs/:jobId/resume', requireAuth, requireAiRateLimit, (req: AuthedRequest, res) => {
  const job = resumeCourseGenerationJob(req.userId!, req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Course generation job not found.' });
    return;
  }
  res.status(202).json({ job, workspace: store.getWorkspace(req.userId!) });
});

app.post('/api/courses/enroll-curated', requireAuth, (req: AuthedRequest, res) => {
  const catalogId = typeof req.body?.catalogId === 'string' ? req.body.catalogId : '';
  const item = CURATED_OER_COURSES.find((c) => c.id === catalogId);
  if (!item) {
    res.status(404).json({ error: 'Curated course not found.' });
    return;
  }
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const existingWs = store.getWorkspace(req.userId!);
  const already = existingWs.courses.find(
    (c) => c.type === 'curated_personalized' && c.title === item.title
  );
  if (already) {
    res.json({ course: already, workspace: existingWs });
    return;
  }

  const now = new Date().toISOString();
  const ts = Date.now();
  const course: Course = {
    id: `crs_${crypto.randomBytes(8).toString('hex')}`,
    title: item.title,
    subject: item.subject,
    description: item.description,
    type: 'curated_personalized',
    externalSource: {
      publisher: item.publisher,
      url: item.url,
      license: item.license,
      attribution: item.attribution,
    },
    learningObjectives: [
      `Master core concepts from ${item.title} with AI-adapted explanations`,
      'Bridge prerequisite concepts based on your personal Knowledge Profile',
      'Verify comprehension through interactive worked examples and quizzes',
    ],
    prerequisites: item.prerequisites.map((p) => ({
      topic: p,
      status: 'recommended_review',
      rationale: `Checked against your knowledge profile for ${item.subject}.`,
    })),
    estimatedTotalHours: item.estimatedTotalHours,
    completionCriteria: 'Complete all lessons and verify mastery with end-of-lesson practice checks.',
    generationState: 'completed',
    personalizationNote: `Curated open-licensed sequence from ${item.publisher} (${item.license}), personalized with on-demand EduNova AI lesson explanations and practice.`,
    modules: item.modules.map((m, mi) => ({
      id: `mod_${ts}_${mi}`,
      title: m.title,
      description: m.description,
      chapters: m.chapters.map((c, ci) => ({
        id: `ch_${ts}_${mi}_${ci}`,
        title: c.title,
        description: c.description,
        lessons: c.lessons.map((l, li) => ({
          id: `les_${ts}_${mi}_${ci}_${li}`,
          title: l.title,
          objective: l.objective,
          estimatedMinutes: l.estimatedMinutes,
          difficulty: l.difficulty,
          completed: false,
          contentStatus: 'pending',
        })),
      })),
    })),
    createdAt: now,
    updatedAt: now,
    lastAccessedAt: now,
  };

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    courses: [course, ...ws.courses],
  }));

  res.status(201).json({ course, workspace: updatedWs });
});

app.post('/api/ai/courses/:courseId/lessons/:lessonId/generate', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const { courseId, lessonId } = req.params;
  const ws = store.getWorkspace(req.userId!);
  const course = ws.courses.find((c) => c.id === courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found.' });
    return;
  }

  let foundModuleTitle = '';
  let foundChapterTitle = '';
  let foundLesson: Course['modules'][0]['chapters'][0]['lessons'][0] | null = null;

  for (const mod of course.modules) {
    for (const ch of mod.chapters) {
      const les = ch.lessons.find((l) => l.id === lessonId);
      if (les) {
        foundModuleTitle = mod.title;
        foundChapterTitle = ch.title;
        foundLesson = les;
        break;
      }
    }
    if (foundLesson) break;
  }

  if (!foundLesson) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  const dedupeKey = `${req.userId}:${courseId}:${lessonId}`;

  try {
    let genPromise = inFlightLessonGenerations.get(dedupeKey);
    if (!genPromise) {
      genPromise = generateLessonContent(
        course,
        foundModuleTitle,
        foundChapterTitle,
        foundLesson,
        user.profile,
        signal
      ).finally(() => {
        inFlightLessonGenerations.delete(dedupeKey);
      });
      inFlightLessonGenerations.set(dedupeKey, genPromise);
    }

    const { content, modelUsed, aiMs } = await genPromise;

    const latestWs = store.updateWorkspace(req.userId!, (curr) =>
      withAiBookkeeping(
        {
          ...curr,
          courses: curr.courses.map((c) => {
            if (c.id !== courseId) return c;
            const nextModules = c.modules.map((m) => ({
              ...m,
              chapters: m.chapters.map((ch) => ({
                ...ch,
                lessons: ch.lessons.map((l) =>
                  l.id === lessonId ? { ...l, content, contentStatus: 'ready' as const } : l
                ),
              })),
            }));
            const allReady = nextModules.every((m) =>
              m.chapters.every((ch) => ch.lessons.every((l) => l.contentStatus === 'ready'))
            );
            return {
              ...c,
              modules: nextModules,
              generationState: allReady ? 'completed' : c.generationState,
              updatedAt: new Date().toISOString(),
              lastAccessedAt: new Date().toISOString(),
            };
          }),
        },
        { usageBucket: 'lessonsGenerated' }
      )
    );

    const updatedCourse = latestWs.courses.find((c) => c.id === courseId)!;
    res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
    res.json({ content, course: updatedCourse, workspace: latestWs, meta: { modelUsed, aiMs } });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Lesson generation cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.post('/api/courses/:courseId/lessons/:lessonId/complete', requireAuth, (req: AuthedRequest, res) => {
  const { courseId, lessonId } = req.params;
  const completed = Boolean(req.body?.completed ?? true);
  let lessonTitle = '';
  let subject = 'General';
  let minutes = 20;

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    courses: ws.courses.map((c) => {
      if (c.id !== courseId) return c;
      subject = c.subject;
      return {
        ...c,
        lastAccessedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        modules: c.modules.map((m) => ({
          ...m,
          chapters: m.chapters.map((ch) => ({
            ...ch,
            lessons: ch.lessons.map((l) => {
              if (l.id !== lessonId) return l;
              lessonTitle = l.title;
              minutes = l.estimatedMinutes;
              return {
                ...l,
                completed,
                completedAt: completed ? new Date().toISOString() : undefined,
              };
            }),
          })),
        })),
      };
    }),
  }));

  if (completed && lessonTitle) {
    addActivity(req.userId!, {
      type: 'lesson_completed',
      subject,
      title: `Completed lesson: ${lessonTitle}`,
      minutesSpent: minutes,
    });
    // Evidence-based mastery rule: completing a lesson ONLY marks an unassessed topic as 'learning',
    // never 'proficient' or 'mastered' without demonstrated assessment performance.
    store.updateProfile(req.userId!, (profile) => ({
      ...profile,
      knowledgeProfile: {
        ...profile.knowledgeProfile,
        topicMastery: upsertEvidenceBasedTopicMastery(profile.knowledgeProfile.topicMastery, {
          subject,
          topic: lessonTitle,
          evidenceType: 'lesson_engagement',
        }),
      },
    }));
  }

  res.json({
    workspace: store.getWorkspace(req.userId!),
    user: store.getPublicUser(req.userId!),
  });
});

app.patch('/api/courses/:courseId', requireAuth, (req: AuthedRequest, res) => {
  const { courseId } = req.params;
  const ws = store.getWorkspace(req.userId!);
  const existing = ws.courses.find((c) => c.id === courseId);
  if (!existing) {
    res.status(404).json({ error: 'Course not found.' });
    return;
  }

  const title =
    typeof req.body?.title === 'string' && req.body.title.trim().length >= 3
      ? req.body.title.trim().slice(0, 140)
      : existing.title;
  const description =
    typeof req.body?.description === 'string' && req.body.description.trim().length >= 10
      ? req.body.description.trim().slice(0, 800)
      : existing.description;
  const subject =
    typeof req.body?.subject === 'string' && req.body.subject.trim().length >= 2
      ? req.body.subject.trim().slice(0, 80)
      : existing.subject;
  const learningObjectives = Array.isArray(req.body?.learningObjectives)
    ? req.body.learningObjectives
        .filter((o: unknown): o is string => typeof o === 'string' && o.trim().length > 0)
        .map((o: string) => o.trim().slice(0, 220))
        .slice(0, 10)
    : existing.learningObjectives;

  const lessonUpdates = Array.isArray(req.body?.lessons)
    ? (req.body.lessons as { id?: string; title?: string; objective?: string }[])
    : [];
  const lessonPatchMap = new Map<string, { title?: string; objective?: string }>();
  for (const l of lessonUpdates) {
    if (typeof l?.id === 'string' && l.id.trim()) {
      lessonPatchMap.set(l.id.trim(), {
        title: typeof l.title === 'string' && l.title.trim() ? l.title.trim().slice(0, 140) : undefined,
        objective:
          typeof l.objective === 'string' && l.objective.trim()
            ? l.objective.trim().slice(0, 240)
            : undefined,
      });
    }
  }

  const updatedModules = existing.modules.map((mod) => ({
    ...mod,
    chapters: mod.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.map((lesson) => {
        const patch = lessonPatchMap.get(lesson.id);
        if (!patch) return lesson;
        return {
          ...lesson,
          title: patch.title || lesson.title,
          objective: patch.objective || lesson.objective,
        };
      }),
    })),
  }));

  const candidate: Course = {
    ...existing,
    title,
    description,
    subject,
    learningObjectives:
      learningObjectives && learningObjectives.length > 0
        ? learningObjectives
        : existing.learningObjectives,
    modules: updatedModules,
    updatedAt: new Date().toISOString(),
  };

  const { course: repairedCourse } = validateAndRepairCourseQuality(candidate);
  const updatedWs = store.updateWorkspace(req.userId!, (curr) => ({
    ...curr,
    courses: curr.courses.map((c) => (c.id === courseId ? repairedCourse : c)),
  }));

  res.json({ course: repairedCourse, workspace: updatedWs });
});

app.delete('/api/courses/:courseId', requireAuth, (req: AuthedRequest, res) => {
  const { courseId } = req.params;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    courses: ws.courses.filter((c) => c.id !== courseId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// AI TUTOR ROUTES
// ============================================================

const VALID_TUTOR_MODES = new Set<TutorMode>([
  'adaptive',
  'friendly_teacher',
  'exam_coach',
  'patient_mentor',
  'socratic',
  'visual_explainer',
  'practical_teacher',
  'step_by_step',
  'practice',
  'deep_dive',
  'beginner_friendly',
  'code_mentor',
  'worked_example',
  'prerequisite_bridge',
]);

function normalizeTutorMode(raw: unknown): TutorMode {
  return typeof raw === 'string' && VALID_TUTOR_MODES.has(raw as TutorMode)
    ? (raw as TutorMode)
    : 'adaptive';
}

app.post('/api/ai/tutor/chat', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const mode = normalizeTutorMode(req.body?.mode);
  const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : undefined;
  const lessonTitle = typeof req.body?.lessonTitle === 'string' ? req.body.lessonTitle : undefined;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject : undefined;

  if (!message || message.length > 4000) {
    res.status(400).json({ error: 'Please enter a message (1–4000 characters).' });
    return;
  }

  const ws = store.getWorkspace(req.userId!);
  let session = ws.tutorSessions.find((s) => s.id === sessionId);
  const course = courseId ? ws.courses.find((c) => c.id === courseId) : undefined;

  const userMsg = {
    id: `msg_${crypto.randomBytes(6).toString('hex')}`,
    role: 'user' as const,
    content: message,
    mode,
    createdAt: new Date().toISOString(),
  };

  const workingMessages = session ? [...session.messages, userMsg] : [userMsg];

  const signal = createRequestAbortSignal(req, res);

  try {
    const { text: replyText, modelUsed, aiMs } = await chatWithTutor(
      workingMessages,
      mode,
      user.profile,
      {
        courseTitle: course?.title,
        lessonTitle,
        subject: subject || course?.subject,
      },
      signal
    );

    const assistantMsg = {
      id: `msg_${crypto.randomBytes(6).toString('hex')}`,
      role: 'assistant' as const,
      content: replyText,
      mode,
      createdAt: new Date().toISOString(),
    };

    const now = new Date().toISOString();
    const savedSession: TutorSession = session
      ? {
          ...session,
          mode,
          messages: [...workingMessages, assistantMsg],
          updatedAt: now,
        }
      : {
          id: `tut_${crypto.randomBytes(6).toString('hex')}`,
          title: lessonTitle || message.slice(0, 54),
          courseId,
          lessonTitle,
          mode,
          messages: [...workingMessages, assistantMsg],
          updatedAt: now,
        };

    const latestWs = store.updateWorkspace(req.userId!, (curr) =>
      withAiBookkeeping(
        {
          ...curr,
          tutorSessions: [
            savedSession,
            ...curr.tutorSessions.filter((s) => s.id !== savedSession.id),
          ],
        },
        {
          usageBucket: 'tutorRequests',
          activity: {
            type: 'tutor_message',
            subject: subject || course?.subject || 'AI Tutor',
            title: `Tutor session: ${savedSession.title}`,
            minutesSpent: 3,
          },
        }
      )
    );

    res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
    res.json({ session: savedSession, workspace: latestWs, meta: { modelUsed, aiMs } });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Tutor request cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

// True SSE Streaming AI Tutor endpoint for near-instant Time-To-First-Token
app.post('/api/ai/tutor/stream', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const mode = normalizeTutorMode(req.body?.mode);
  const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : undefined;
  const lessonTitle = typeof req.body?.lessonTitle === 'string' ? req.body.lessonTitle : undefined;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject : undefined;

  if (!message || message.length > 4000) {
    res.status(400).json({ error: 'Please enter a message (1–4000 characters).' });
    return;
  }

  const ws = store.getWorkspace(req.userId!);
  const existingSession = ws.tutorSessions.find((s) => s.id === sessionId);
  const course = courseId ? ws.courses.find((c) => c.id === courseId) : undefined;

  const userMsg = {
    id: `msg_${crypto.randomBytes(6).toString('hex')}`,
    role: 'user' as const,
    content: message,
    mode,
    createdAt: new Date().toISOString(),
  };

  const workingMessages = existingSession ? [...existingSession.messages, userMsg] : [userMsg];
  const resolvedSessionId = existingSession ? existingSession.id : `tut_${crypto.randomBytes(6).toString('hex')}`;
  const assistantMsgId = `msg_${crypto.randomBytes(6).toString('hex')}`;

  // Configure Server-Sent Events headers (disable proxy buffering)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const signal = createRequestAbortSignal(req, res);
  sendEvent('meta', { sessionId: resolvedSessionId, assistantMessageId: assistantMsgId });

  let accumulated = '';
  try {
    const result = await streamChatWithTutor(
      workingMessages,
      mode,
      user.profile,
      {
        courseTitle: course?.title,
        lessonTitle,
        subject: subject || course?.subject,
      },
      (delta) => {
        accumulated += delta;
        sendEvent('chunk', { text: delta });
      },
      signal
    );

    const now = new Date().toISOString();
    const assistantMsg = {
      id: assistantMsgId,
      role: 'assistant' as const,
      content: result.fullText,
      mode,
      createdAt: now,
    };

    const savedSession: TutorSession = existingSession
      ? {
          ...existingSession,
          mode,
          messages: [...workingMessages, assistantMsg],
          updatedAt: now,
        }
      : {
          id: resolvedSessionId,
          title: lessonTitle || message.slice(0, 54),
          courseId,
          lessonTitle,
          mode,
          messages: [...workingMessages, assistantMsg],
          updatedAt: now,
        };

    const latestWs = store.updateWorkspace(req.userId!, (curr) =>
      withAiBookkeeping(
        {
          ...curr,
          tutorSessions: [
            savedSession,
            ...curr.tutorSessions.filter((s) => s.id !== savedSession.id),
          ],
        },
        {
          usageBucket: 'tutorRequests',
          activity: {
            type: 'tutor_message',
            subject: subject || course?.subject || 'AI Tutor',
            title: `Tutor session: ${savedSession.title}`,
            minutesSpent: 3,
          },
        }
      )
    );

    sendEvent('done', {
      session: savedSession,
      workspace: latestWs,
      meta: {
        modelUsed: result.modelUsed,
        ttftMs: result.ttftMs,
        totalMs: result.totalMs,
      },
    });
    res.end();
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      // Save partial response if meaningful text was already streamed before cancel
      if (accumulated.trim().length > 20) {
        const now = new Date().toISOString();
        const savedSession: TutorSession = existingSession
          ? {
              ...existingSession,
              mode,
              messages: [
                ...workingMessages,
                {
                  id: assistantMsgId,
                  role: 'assistant',
                  content: `${accumulated.trim()}\n\n[Generation stopped]`,
                  mode,
                  createdAt: now,
                },
              ],
              updatedAt: now,
            }
          : {
              id: resolvedSessionId,
              title: lessonTitle || message.slice(0, 54),
              courseId,
              lessonTitle,
              mode,
              messages: [
                ...workingMessages,
                {
                  id: assistantMsgId,
                  role: 'assistant',
                  content: `${accumulated.trim()}\n\n[Generation stopped]`,
                  mode,
                  createdAt: now,
                },
              ],
              updatedAt: now,
            };
        store.updateWorkspace(req.userId!, (curr) => ({
          ...curr,
          tutorSessions: [
            savedSession,
            ...curr.tutorSessions.filter((s) => s.id !== savedSession.id),
          ],
        }));
      }
      if (!res.writableEnded) res.end();
      return;
    }
    // If substantial answer text was already streamed before an upstream interruption,
    // preserve it cleanly in the session instead of wiping the learner's screen.
    if (accumulated.trim().length > 40) {
      const now = new Date().toISOString();
      const interruptedContent = `${accumulated.trim()}\n\n*(Response interrupted by temporary AI high demand — send "continue" to finish.)*`;
      const savedSession: TutorSession = existingSession
        ? {
            ...existingSession,
            mode,
            messages: [
              ...workingMessages,
              {
                id: assistantMsgId,
                role: 'assistant',
                content: interruptedContent,
                mode,
                createdAt: now,
              },
            ],
            updatedAt: now,
          }
        : {
            id: resolvedSessionId,
            title: lessonTitle || message.slice(0, 54),
            courseId,
            lessonTitle,
            mode,
            messages: [
              ...workingMessages,
              {
                id: assistantMsgId,
                role: 'assistant',
                content: interruptedContent,
                mode,
                createdAt: now,
              },
            ],
            updatedAt: now,
          };
      const latestWs = store.updateWorkspace(req.userId!, (curr) => ({
        ...curr,
        tutorSessions: [
          savedSession,
          ...curr.tutorSessions.filter((s) => s.id !== savedSession.id),
        ],
      }));
      sendEvent('done', {
        session: savedSession,
        workspace: latestWs,
        meta: { modelUsed: 'interrupted', interrupted: true },
      });
      if (!res.writableEnded) res.end();
      return;
    }

    sendEvent('error', { error: formatError(err) });
    if (!res.writableEnded) res.end();
  }
});

// ============================================================
// QUIZZES & KNOWLEDGE GAPS
// ============================================================

app.post('/api/ai/quizzes/generate', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : 'General';
  const sourceContext = typeof req.body?.sourceContext === 'string' ? req.body.sourceContext : undefined;
  const count = typeof req.body?.count === 'number' ? req.body.count : 5;
  const targetStage =
    typeof req.body?.targetStage === 'number' && req.body.targetStage >= 1 && req.body.targetStage <= 7
      ? (Math.round(req.body.targetStage) as AdaptiveDifficultyStage)
      : undefined;

  if (topic.length < 2 || topic.length > 160) {
    res.status(400).json({ error: 'Please enter a valid quiz topic.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const generated = await generateQuiz(
      topic,
      subject,
      user.profile,
      sourceContext,
      count,
      signal,
      targetStage
    );
    trackAiUsage(req.userId!, 'quizzesGenerated');
    res.setHeader('Server-Timing', `ai;dur=${generated.aiMs}`);
    res.json({
      title: generated.title,
      questions: generated.questions,
      meta: { modelUsed: generated.modelUsed, aiMs: generated.aiMs },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Quiz generation cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.post('/api/quizzes/submit', requireAuth, (req: AuthedRequest, res) => {
  const { title, subject, topic, courseId, questions, userAnswers, durationSeconds, submissionId } =
    req.body as {
      title: string;
      subject: string;
      topic: string;
      courseId?: string;
      questions: QuizAttempt['questions'];
      userAnswers: Record<string, string>;
      durationSeconds?: number;
      submissionId?: string;
    };

  if (!Array.isArray(questions) || questions.length === 0) {
    res.status(400).json({ error: 'Quiz questions are required.' });
    return;
  }

  const cachedQuiz = getIdempotentSubmission<{
    attempt: QuizAttempt;
    user: unknown;
    workspace: unknown;
  }>(req.userId!, submissionId);
  if (cachedQuiz) {
    res.status(200).json({
      ...cachedQuiz,
      user: store.getPublicUser(req.userId!),
      workspace: store.getWorkspace(req.userId!),
      deduplicated: true,
    });
    return;
  }

  let correctCount = 0;
  let maxStage = 2;
  const missedHints: string[] = [];

  for (const q of questions) {
    if (typeof q.difficultyStage === 'number') {
      maxStage = Math.max(maxStage, q.difficultyStage);
    }
    const rawSubmitted = (userAnswers?.[q.id] ?? '').trim();
    const rawExpected = (q.correctAnswer ?? '').trim();
    const submitted = rawSubmitted.toLowerCase();
    const expected = rawExpected.toLowerCase();

    let isCorrect = false;
    if (submitted.length > 0) {
      if (q.type === 'multi_select') {
        const subSet = submitted
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
          .sort();
        const expSet = expected
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
          .sort();
        isCorrect =
          subSet.length > 0 &&
          subSet.length === expSet.length &&
          subSet.every((item, i) => item === expSet[i]);
      } else if (q.type === 'mcq' || q.type === 'true_false') {
        isCorrect = submitted === expected;
      } else {
        isCorrect =
          submitted === expected ||
          expected.includes(submitted) ||
          submitted.includes(expected);
      }
    }

    if (isCorrect) {
      correctCount += 1;
    } else if (q.misconceptionHint) {
      missedHints.push(q.misconceptionHint);
    }
  }

  const scorePercent = Math.round((correctCount / questions.length) * 100);
  const weakTopics = scorePercent < 75 ? [topic] : [];

  const attempt: QuizAttempt = {
    id: `qa_${crypto.randomBytes(6).toString('hex')}`,
    title: title || `${topic} Quiz`,
    subject: subject || 'General',
    topic: topic || title,
    courseId,
    questions,
    userAnswers: userAnswers || {},
    scorePercent,
    correctCount,
    totalCount: questions.length,
    durationSeconds:
      typeof durationSeconds === 'number' && durationSeconds >= 0
        ? Math.min(86400, Math.round(durationSeconds))
        : undefined,
    weakTopics,
    completedAt: new Date().toISOString(),
  };

  store.updateWorkspace(req.userId!, (ws) => {
    let nextGaps = [...ws.knowledgeGaps];
    if (scorePercent < 75) {
      const existingIdx = nextGaps.findIndex(
        (g) => g.topic.toLowerCase() === attempt.topic.toLowerCase() && g.severity !== 'resolved'
      );
      const gapObj: KnowledgeGap = {
        id: `gap_${crypto.randomBytes(6).toString('hex')}`,
        subject: attempt.subject,
        topic: attempt.topic,
        severity: scorePercent < 50 ? 'high' : 'moderate',
        evidenceSource: `Quiz: ${attempt.title} (${scorePercent}%)`,
        misconceptionSummary:
          missedHints[0] || `Scored ${scorePercent}% on ${attempt.topic}; targeted review recommended.`,
        recommendedPrerequisite: `Foundational review of ${attempt.topic}`,
        detectedAt: new Date().toISOString(),
      };
      if (existingIdx >= 0) {
        nextGaps[existingIdx] = gapObj;
      } else {
        nextGaps = [gapObj, ...nextGaps];
      }
    } else {
      // Resolve matching knowledge gaps when mastery >= 75%
      nextGaps = nextGaps.map((g) =>
        g.topic.toLowerCase() === attempt.topic.toLowerCase()
          ? { ...g, severity: 'resolved' as const, resolvedAt: new Date().toISOString() }
          : g
      );
    }

    return {
      ...ws,
      quizAttempts: [attempt, ...ws.quizAttempts],
      knowledgeGaps: nextGaps,
    };
  });

  const updatedUser = store.updateProfile(req.userId!, (profile) => ({
    ...profile,
    knowledgeProfile: {
      ...profile.knowledgeProfile,
      topicMastery: upsertEvidenceBasedTopicMastery(profile.knowledgeProfile.topicMastery, {
        subject: attempt.subject,
        topic: attempt.topic,
        evidenceType: 'assessment',
        score: scorePercent,
        difficultyStage: maxStage,
      }),
    },
  }));

  addActivity(req.userId!, {
    type: 'quiz_completed',
    subject: attempt.subject,
    title: `${attempt.title} (${scorePercent}%)`,
    minutesSpent: Math.max(
      2,
      attempt.durationSeconds ? Math.round(attempt.durationSeconds / 60) : questions.length * 2
    ),
    score: scorePercent,
  });

  pushNotification(req.userId!, {
    title: scorePercent >= 75 ? `Strong Quiz Result: ${scorePercent}%` : `Knowledge Gap Flagged: ${attempt.topic}`,
    message:
      scorePercent >= 75
        ? `You scored ${scorePercent}% on "${attempt.title}". Mastery profile updated.`
        : `You scored ${scorePercent}% on "${attempt.title}". Review the detected gap and prerequisite notes.`,
    category: 'assessment',
    destinationTab: scorePercent >= 75 ? 'quizzes' : 'gaps',
  });

  const responsePayload = {
    attempt,
    user: updatedUser,
    workspace: store.getWorkspace(req.userId!),
  };
  storeIdempotentSubmission(req.userId!, submissionId, responsePayload);
  res.status(201).json(responsePayload);
});

app.post('/api/gaps/:gapId/resolve', requireAuth, (req: AuthedRequest, res) => {
  const { gapId } = req.params;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    knowledgeGaps: ws.knowledgeGaps.map((g) =>
      g.id === gapId ? { ...g, severity: 'resolved', resolvedAt: new Date().toISOString() } : g
    ),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// FLASHCARDS (SM-2 SPACED REPETITION)
// ============================================================

app.post('/api/ai/flashcards/generate', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : 'General';
  const deck = typeof req.body?.deck === 'string' && req.body.deck.trim() ? req.body.deck.trim() : topic;
  const sourceText = typeof req.body?.sourceText === 'string' ? req.body.sourceText : undefined;
  const count = typeof req.body?.count === 'number' ? req.body.count : 6;
  const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : undefined;

  if (topic.length < 2 || topic.length > 160) {
    res.status(400).json({ error: 'Please specify a topic for flashcards.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const { cards: generated, modelUsed, aiMs } = await generateFlashcards(
      topic,
      subject,
      sourceText,
      count,
      signal
    );
    const now = new Date().toISOString();
    const newCards: Flashcard[] = generated.map((c) => ({
      id: `fc_${crypto.randomBytes(6).toString('hex')}`,
      deck,
      subject,
      front: c.front,
      back: c.back,
      hint: c.hint,
      courseId,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: now,
    }));

    const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
      ...ws,
      flashcards: [...newCards, ...ws.flashcards],
    }));

    res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
    res.status(201).json({ cards: newCards, workspace: updatedWs, meta: { modelUsed, aiMs } });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Flashcard generation cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.post('/api/flashcards', requireAuth, (req: AuthedRequest, res) => {
  const front = typeof req.body?.front === 'string' ? req.body.front.trim() : '';
  const back = typeof req.body?.back === 'string' ? req.body.back.trim() : '';
  const deck = typeof req.body?.deck === 'string' && req.body.deck.trim() ? req.body.deck.trim() : 'General';
  const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'General';
  const hint = typeof req.body?.hint === 'string' ? req.body.hint.trim() : undefined;

  if (!front || !back) {
    res.status(400).json({ error: 'Front and back text are required.' });
    return;
  }

  const card: Flashcard = {
    id: `fc_${crypto.randomBytes(6).toString('hex')}`,
    deck,
    subject,
    front: front.slice(0, 500),
    back: back.slice(0, 1000),
    hint: hint?.slice(0, 300),
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  };

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    flashcards: [card, ...ws.flashcards],
  }));

  res.status(201).json({ card, workspace: updatedWs });
});

app.post('/api/flashcards/:cardId/review', requireAuth, (req: AuthedRequest, res) => {
  const { cardId } = req.params;
  const rawRating = req.body?.rating;
  const rating: 'again' | 'hard' | 'good' | 'easy' =
    rawRating === 'again' || rawRating === 'hard' || rawRating === 'good' || rawRating === 'easy'
      ? rawRating
      : 'good';
  let subject = 'General';
  let found = false;

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    flashcards: ws.flashcards.map((card) => {
      if (card.id !== cardId) return card;
      found = true;
      subject = card.subject;
      const next = calculateNextSm2Review(card, rating);
      return {
        ...card,
        ...next,
      };
    }),
  }));

  if (!found) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }

  addActivity(req.userId!, {
    type: 'flashcard_reviewed',
    subject,
    title: 'Reviewed spaced-repetition flashcard',
    minutesSpent: 1,
  });

  res.json({ workspace: updatedWs });
});

app.patch('/api/flashcards/:cardId', requireAuth, (req: AuthedRequest, res) => {
  const { cardId } = req.params;
  const front = typeof req.body?.front === 'string' ? req.body.front.trim() : undefined;
  const back = typeof req.body?.back === 'string' ? req.body.back.trim() : undefined;
  const deck = typeof req.body?.deck === 'string' ? req.body.deck.trim() : undefined;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : undefined;
  const hint = typeof req.body?.hint === 'string' ? req.body.hint.trim() : undefined;

  if (front !== undefined && !front) {
    res.status(400).json({ error: 'Flashcard front text cannot be empty.' });
    return;
  }
  if (back !== undefined && !back) {
    res.status(400).json({ error: 'Flashcard back text cannot be empty.' });
    return;
  }

  let updatedCard: Flashcard | null = null;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    flashcards: ws.flashcards.map((card) => {
      if (card.id !== cardId) return card;
      updatedCard = {
        ...card,
        front: front !== undefined ? front.slice(0, 500) : card.front,
        back: back !== undefined ? back.slice(0, 1000) : card.back,
        deck: deck ? deck.slice(0, 80) : card.deck,
        subject: subject ? subject.slice(0, 60) : card.subject,
        hint: hint !== undefined ? hint.slice(0, 300) : card.hint,
      };
      return updatedCard;
    }),
  }));

  if (!updatedCard) {
    res.status(404).json({ error: 'Flashcard not found.' });
    return;
  }
  res.json({ card: updatedCard, workspace: updatedWs });
});

app.delete('/api/flashcards/:cardId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    flashcards: ws.flashcards.filter((c) => c.id !== req.params.cardId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// STUDY NOTES
// ============================================================

app.post('/api/notes', requireAuth, (req: AuthedRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'General';
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags.filter((t: unknown): t is string => typeof t === 'string').slice(0, 8)
    : [];

  if (!title || !content) {
    res.status(400).json({ error: 'Note title and content are required.' });
    return;
  }

  const now = new Date().toISOString();
  const note: StudyNote = {
    id: `note_${crypto.randomBytes(6).toString('hex')}`,
    title: title.slice(0, 140),
    subject: subject.slice(0, 60),
    courseId: typeof req.body?.courseId === 'string' ? req.body.courseId : undefined,
    lessonId: typeof req.body?.lessonId === 'string' ? req.body.lessonId : undefined,
    content: content.slice(0, 20000),
    tags,
    createdAt: now,
    updatedAt: now,
  };

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notes: [note, ...ws.notes],
  }));

  addActivity(req.userId!, {
    type: 'note_created',
    subject: note.subject,
    title: `Saved study note: ${note.title}`,
    minutesSpent: 3,
  });

  res.status(201).json({ note, workspace: updatedWs });
});

app.put('/api/notes/:noteId', requireAuth, (req: AuthedRequest, res) => {
  const { noteId } = req.params;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : undefined;

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notes: ws.notes.map((n) =>
      n.id === noteId
        ? {
            ...n,
            title: title || n.title,
            content: content || n.content,
            subject: subject || n.subject,
            updatedAt: new Date().toISOString(),
          }
        : n
    ),
  }));
  res.json({ workspace: updatedWs });
});

app.delete('/api/notes/:noteId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notes: ws.notes.filter((n) => n.id !== req.params.noteId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// STUDY DOCUMENTS & AI ANALYSIS
// ============================================================

app.post('/api/ai/documents/analyze', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'study-material.txt';
  const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'General';
  const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
  const replaceDocId =
    typeof req.body?.replaceDocId === 'string' && req.body.replaceDocId.trim()
      ? req.body.replaceDocId.trim()
      : null;

  if (!title || rawText.length < 40) {
    res.status(400).json({ error: 'Please provide a document title and at least 40 characters of study text.' });
    return;
  }
  if (rawText.length > 500_000) {
    res.status(400).json({ error: 'Document exceeds the 500KB text limit.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const analysis = await analyzeStudyDocument(title, subject, rawText, signal);
    const docRecord: StudyDocument = {
      id: `doc_${crypto.randomBytes(6).toString('hex')}`,
      title: title.slice(0, 140),
      fileName: fileName.slice(0, 120),
      subject: subject.slice(0, 60),
      rawText: rawText.slice(0, 25000),
      charCount: rawText.length,
      summary: analysis.summary,
      keyConcepts: analysis.keyConcepts,
      prerequisites: analysis.prerequisites,
      studyQuestions: analysis.studyQuestions,
      processingStatus: 'ready',
      uploadedAt: new Date().toISOString(),
    };

    const latestWs = store.updateWorkspace(req.userId!, (ws) =>
      withAiBookkeeping(
        {
          ...ws,
          documents: [
            docRecord,
            ...(replaceDocId ? ws.documents.filter((d) => d.id !== replaceDocId) : ws.documents),
          ],
        },
        {
          usageBucket: 'documentsAnalyzed',
          activity: {
            type: 'document_analyzed',
            subject: docRecord.subject,
            title: `Analyzed document: ${docRecord.title}`,
            minutesSpent: 5,
          },
        }
      )
    );

    res.setHeader('Server-Timing', `ai;dur=${analysis.aiMs}`);
    res.status(201).json({
      document: docRecord,
      workspace: latestWs,
      meta: { modelUsed: analysis.modelUsed, aiMs: analysis.aiMs },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Document analysis cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.post('/api/ai/documents/upload', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const fileName =
    typeof req.body?.fileName === 'string' && req.body.fileName.trim()
      ? req.body.fileName.trim().slice(0, 120)
      : 'uploaded-study-file';
  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 140)
      : fileName.replace(/\.[^/.]+$/, '').slice(0, 140);
  const subject =
    typeof req.body?.subject === 'string' && req.body.subject.trim()
      ? req.body.subject.trim().slice(0, 60)
      : 'General';
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
  const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

  if (!mimeType || !SUPPORTED_UPLOAD_MIME_TYPES.has(mimeType)) {
    res.status(400).json({
      error:
        'Unsupported file type. Please upload PDF, DOCX, PNG, JPG, WEBP, TXT, MD, CSV, or JSON (max 4 MB).',
    });
    return;
  }
  if (!base64Data) {
    res.status(400).json({ error: 'File content is required.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  let extracted: Awaited<ReturnType<typeof extractTextFromUploadedFile>>;
  try {
    extracted = await extractTextFromUploadedFile({
      fileName,
      mimeType,
      base64Data,
      signal,
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Document upload cancelled.' });
      return;
    }
    if (err instanceof UploadValidationError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const msg = err instanceof Error ? err.message : formatError(err);
    const isValidation =
      msg.includes('Unsupported file type') ||
      msg.includes('4 MB') ||
      msg.includes('valid base64') ||
      msg.includes('empty') ||
      msg.includes('too little text');
    res.status(isValidation ? 400 : 502).json({ error: msg });
    return;
  }

  const rawText = extracted.extractedText.slice(0, 500_000);
  try {
    const analysis = await analyzeStudyDocument(title, subject, rawText, signal);

    const docRecord: StudyDocument = {
      id: `doc_${crypto.randomBytes(6).toString('hex')}`,
      title,
      fileName,
      subject,
      rawText: rawText.slice(0, 25000),
      charCount: rawText.length,
      summary: analysis.summary,
      keyConcepts: analysis.keyConcepts,
      prerequisites: analysis.prerequisites,
      studyQuestions: analysis.studyQuestions,
      processingStatus: 'ready',
      uploadedAt: new Date().toISOString(),
    };

    const latestWs = store.updateWorkspace(req.userId!, (ws) =>
      withAiBookkeeping(
        {
          ...ws,
          documents: [docRecord, ...ws.documents],
        },
        {
          usageBucket: 'documentsAnalyzed',
          activity: {
            type: 'document_analyzed',
            subject: docRecord.subject,
            title: `Uploaded & analyzed: ${docRecord.title}`,
            minutesSpent: 5,
          },
        }
      )
    );

    const totalAiMs = (extracted.aiMs || 0) + analysis.aiMs;
    res.setHeader('Server-Timing', `ai;dur=${totalAiMs}`);
    res.status(201).json({
      document: docRecord,
      workspace: latestWs,
      meta: {
        extractionMethod: extracted.extractionMethod,
        modelUsed: analysis.modelUsed,
        aiMs: totalAiMs,
      },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Document upload cancelled.' });
      return;
    }
    const msg = err instanceof Error ? err.message : formatError(err);
    const failedDoc: StudyDocument = {
      id: `doc_${crypto.randomBytes(6).toString('hex')}`,
      title,
      fileName,
      subject,
      rawText: rawText.slice(0, 25000),
      charCount: rawText.length,
      summary:
        'Text was extracted successfully, but AI concept analysis failed. Click Retry Analysis to process this document.',
      keyConcepts: [],
      prerequisites: [],
      studyQuestions: [],
      processingStatus: 'failed',
      uploadedAt: new Date().toISOString(),
    };
    const latestWs = store.updateWorkspace(req.userId!, (ws) => ({
      ...ws,
      documents: [failedDoc, ...ws.documents],
    }));
    res.status(502).json({
      error: msg,
      document: failedDoc,
      workspace: latestWs,
    });
  }
});

app.delete('/api/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    documents: ws.documents.filter((d) => d.id !== req.params.docId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// STUDY PLANNER
// ============================================================

app.post('/api/planner/tasks', requireAuth, (req: AuthedRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'General';
  const scheduledDate =
    typeof req.body?.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.scheduledDate)
      ? req.body.scheduledDate
      : new Date().toISOString().slice(0, 10);
  const durationMinutes =
    typeof req.body?.durationMinutes === 'number'
      ? Math.max(10, Math.min(240, Math.round(req.body.durationMinutes)))
      : 30;
  const priority =
    req.body?.priority === 'high' || req.body?.priority === 'low' ? req.body.priority : 'medium';

  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }

  const task: StudyTask = {
    id: `tsk_${crypto.randomBytes(6).toString('hex')}`,
    title: title.slice(0, 140),
    subject: subject.slice(0, 60),
    scheduledDate,
    durationMinutes,
    priority,
    completed: false,
    source: 'manual',
  };

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    studyTasks: [task, ...ws.studyTasks],
  }));
  res.status(201).json({ task, workspace: updatedWs });
});

app.post('/api/ai/planner/generate', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const ws = store.getWorkspace(req.userId!);
  const weakTopics = ws.knowledgeGaps.filter((g) => g.severity !== 'resolved').map((g) => g.topic);

  const signal = createRequestAbortSignal(req, res);
  try {
    const { tasks: planItems, modelUsed, aiMs } = await generateStudyPlan(
      user.profile,
      ws.courses,
      weakTopics,
      signal
    );
    const baseTime = Date.now();
    const newTasks: StudyTask[] = planItems.map((p) => {
      const d = new Date(baseTime + p.dayOffset * 24 * 60 * 60 * 1000);
      return {
        id: `tsk_${crypto.randomBytes(6).toString('hex')}`,
        title: p.title,
        subject: p.subject,
        scheduledDate: d.toISOString().slice(0, 10),
        durationMinutes: p.durationMinutes,
        priority: p.priority,
        completed: false,
        source: 'ai_plan',
      };
    });

    const updatedWs = store.updateWorkspace(req.userId!, (curr) => ({
      ...curr,
      studyTasks: [...newTasks, ...curr.studyTasks],
    }));

    res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
    res.status(201).json({ tasks: newTasks, workspace: updatedWs, meta: { modelUsed, aiMs } });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Study plan generation cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.patch('/api/planner/tasks/:taskId', requireAuth, (req: AuthedRequest, res) => {
  const { taskId } = req.params;
  const completed = Boolean(req.body?.completed);
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    studyTasks: ws.studyTasks.map((t) =>
      t.id === taskId
        ? { ...t, completed, completedAt: completed ? new Date().toISOString() : undefined }
        : t
    ),
  }));
  res.json({ workspace: updatedWs });
});

app.delete('/api/planner/tasks/:taskId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    studyTasks: ws.studyTasks.filter((t) => t.id !== req.params.taskId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// LESSON ADAPTATION, BOOKMARKS & CONTENT REPORTING
// ============================================================

app.post(
  '/api/ai/courses/:courseId/lessons/:lessonId/adapt',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { courseId, lessonId } = req.params;
    const validStyles: ExplanationAdaptationStyle[] = [
      'simpler',
      'deeper',
      'analogy',
      'step_by_step',
      'derivation',
      'real_world',
    ];
    const style = validStyles.includes(req.body?.style)
      ? (req.body.style as ExplanationAdaptationStyle)
      : 'simpler';

    const ws = store.getWorkspace(req.userId!);
    const course = ws.courses.find((c) => c.id === courseId);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }
    const lesson = course.modules
      .flatMap((m) => m.chapters.flatMap((ch) => ch.lessons))
      .find((l) => l.id === lessonId);
    if (!lesson) {
      res.status(404).json({ error: 'Lesson not found.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const adapted = await adaptLessonExplanation(
        course.title,
        lesson.title,
        lesson.content?.conceptOverview || lesson.objective,
        style,
        user.profile,
        `${req.userId}:${courseId}:${lessonId}`,
        signal
      );
      if (!adapted.cached) {
        trackAiUsage(req.userId!, 'lessonsGenerated');
      }
      res.setHeader('Server-Timing', `ai;dur=${adapted.aiMs}`);
      res.json({
        heading: adapted.heading,
        adaptedExplanation: adapted.adaptedExplanation,
        keyTakeaway: adapted.keyTakeaway,
        meta: { modelUsed: adapted.modelUsed, cached: Boolean(adapted.cached), aiMs: adapted.aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Adaptation cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post('/api/courses/:courseId/lessons/:lessonId/bookmark', requireAuth, (req: AuthedRequest, res) => {
  const { courseId, lessonId } = req.params;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    courses: ws.courses.map((c) => {
      if (c.id !== courseId) return c;
      return {
        ...c,
        modules: c.modules.map((m) => ({
          ...m,
          chapters: m.chapters.map((ch) => ({
            ...ch,
            lessons: ch.lessons.map((l) =>
              l.id === lessonId ? { ...l, bookmarked: !l.bookmarked } : l
            ),
          })),
        })),
      };
    }),
  }));
  res.json({ workspace: updatedWs });
});

app.post('/api/courses/:courseId/lessons/:lessonId/report', requireAuth, (req: AuthedRequest, res) => {
  const { courseId, lessonId } = req.params;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 5 || reason.length > 1000) {
    res.status(400).json({ error: 'Please describe the issue (5–1000 characters).' });
    return;
  }
  const report: ContentReport = {
    id: `rpt_${crypto.randomBytes(6).toString('hex')}`,
    courseId,
    lessonId,
    reason,
    createdAt: new Date().toISOString(),
  };
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    contentReports: [report, ...(ws.contentReports || [])].slice(0, 100),
  }));
  res.status(201).json({ report, workspace: updatedWs });
});

// ============================================================
// TUTOR SESSION RENAME / DELETE
// ============================================================

app.patch('/api/tutor/sessions/:sessionId', requireAuth, (req: AuthedRequest, res) => {
  const { sessionId } = req.params;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (title.length < 1 || title.length > 120) {
    res.status(400).json({ error: 'Session title must be 1–120 characters.' });
    return;
  }
  let found = false;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    tutorSessions: ws.tutorSessions.map((s) => {
      if (s.id !== sessionId) return s;
      found = true;
      return { ...s, title, updatedAt: new Date().toISOString() };
    }),
  }));
  if (!found) {
    res.status(404).json({ error: 'Tutor session not found.' });
    return;
  }
  res.json({ workspace: updatedWs });
});

app.delete('/api/tutor/sessions/:sessionId', requireAuth, (req: AuthedRequest, res) => {
  const { sessionId } = req.params;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    tutorSessions: ws.tutorSessions.filter((s) => s.id !== sessionId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// PERSONAL LEARNING PATHS
// ============================================================

app.post('/api/ai/paths/generate', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const goalDescription =
    typeof req.body?.goalDescription === 'string' ? req.body.goalDescription.trim() : '';
  if (goalDescription.length < 5 || goalDescription.length > 300) {
    res.status(400).json({ error: 'Describe your learning goal (5–300 characters).' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const generated = await generateLearningPath(goalDescription, user.profile, signal);
    const now = new Date().toISOString();
    const pathRecord: LearningPath = {
      id: `pth_${crypto.randomBytes(6).toString('hex')}`,
      title: generated.title,
      goalDescription,
      subjectDomain: generated.subjectDomain,
      adaptationNote: generated.adaptationNote,
      milestones: generated.milestones.map((m, idx) => ({
        id: `ms_${crypto.randomBytes(5).toString('hex')}_${idx}`,
        title: m.title,
        description: m.description,
        prerequisites: m.prerequisites,
        estimatedHours: m.estimatedHours,
        competencies: m.competencies,
        completed: false,
      })),
      createdAt: now,
      updatedAt: now,
    };

    const latestWs = store.updateWorkspace(req.userId!, (ws) =>
      withAiBookkeeping(
        {
          ...ws,
          learningPaths: [pathRecord, ...(ws.learningPaths || [])],
        },
        {
          usageBucket: 'coursePlans',
          activity: {
            type: 'path_created',
            subject: pathRecord.subjectDomain,
            title: `Created learning path: ${pathRecord.title}`,
            minutesSpent: 2,
          },
          notification: {
            title: 'Learning Path Created',
            message: `Your roadmap "${pathRecord.title}" has ${pathRecord.milestones.length} sequenced milestones.`,
            category: 'milestone',
            destinationTab: 'paths',
          },
        }
      )
    );

    res.setHeader('Server-Timing', `ai;dur=${generated.aiMs}`);
    res.status(201).json({
      path: pathRecord,
      workspace: latestWs,
      meta: { modelUsed: generated.modelUsed, aiMs: generated.aiMs },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Learning path generation cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.patch('/api/paths/:pathId/milestones/:milestoneId', requireAuth, (req: AuthedRequest, res) => {
  const { pathId, milestoneId } = req.params;
  const completed =
    typeof req.body?.completed === 'boolean' ? req.body.completed : undefined;
  const linkedCourseId =
    typeof req.body?.linkedCourseId === 'string' ? req.body.linkedCourseId : undefined;

  let found = false;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    learningPaths: (ws.learningPaths || []).map((p) => {
      if (p.id !== pathId) return p;
      return {
        ...p,
        updatedAt: new Date().toISOString(),
        milestones: p.milestones.map((m) => {
          if (m.id !== milestoneId) return m;
          found = true;
          return {
            ...m,
            completed: completed !== undefined ? completed : m.completed,
            completedAt:
              completed === true
                ? new Date().toISOString()
                : completed === false
                  ? undefined
                  : m.completedAt,
            linkedCourseId: linkedCourseId !== undefined ? linkedCourseId : m.linkedCourseId,
          };
        }),
      };
    }),
  }));

  if (!found) {
    res.status(404).json({ error: 'Learning path milestone not found.' });
    return;
  }
  res.json({ workspace: updatedWs });
});

app.delete('/api/paths/:pathId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    learningPaths: (ws.learningPaths || []).filter((p) => p.id !== req.params.pathId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// NOTES AI ASSISTANT & METADATA (PIN / FAVORITE / FOLDER)
// ============================================================

app.post('/api/ai/notes/assist', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : 'Untitled Note';
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const validActions: NoteAssistAction[] = [
    'summarize',
    'improve',
    'explain',
    'extract_key_points',
    'create_outline',
    'find_gaps',
  ];
  const action = validActions.includes(req.body?.action)
    ? (req.body.action as NoteAssistAction)
    : 'improve';

  if (content.length < 15) {
    res.status(400).json({ error: 'Write at least 15 characters in your note before using AI assistance.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const result = await assistStudyNote(title, content, action, signal);
    trackAiUsage(req.userId!, 'noteAssists');
    res.setHeader('Server-Timing', `ai;dur=${result.aiMs}`);
    res.json({
      proposedContent: result.proposedContent,
      changeSummary: result.changeSummary,
      meta: { modelUsed: result.modelUsed, aiMs: result.aiMs },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Note assist cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.patch('/api/notes/:noteId/meta', requireAuth, (req: AuthedRequest, res) => {
  const { noteId } = req.params;
  let found = false;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notes: ws.notes.map((n) => {
      if (n.id !== noteId) return n;
      found = true;
      return {
        ...n,
        pinned: typeof req.body?.pinned === 'boolean' ? req.body.pinned : n.pinned,
        favorite: typeof req.body?.favorite === 'boolean' ? req.body.favorite : n.favorite,
        folder: typeof req.body?.folder === 'string' ? req.body.folder.slice(0, 60) : n.folder,
        updatedAt: new Date().toISOString(),
      };
    }),
  }));
  if (!found) {
    res.status(404).json({ error: 'Note not found.' });
    return;
  }
  res.json({ workspace: updatedWs });
});

// ============================================================
// DOCUMENT RETRIEVAL-GROUNDED Q&A
// ============================================================

app.post('/api/ai/documents/:docId/ask', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (question.length < 3 || question.length > 800) {
    res.status(400).json({ error: 'Enter a question between 3 and 800 characters.' });
    return;
  }
  const ws = store.getWorkspace(req.userId!);
  const doc = ws.documents.find((d) => d.id === req.params.docId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const chunks = retrieveRelevantDocumentChunks(doc.rawText, question, 4);
    const result = await answerDocumentQuestion(doc.title, question, chunks, user.profile, signal);
    trackAiUsage(req.userId!, 'documentsAnalyzed');
    res.setHeader('Server-Timing', `ai;dur=${result.aiMs}`);
    res.json({
      answer: result.answer,
      citedSections: result.citedSections,
      groundedInDocument: result.groundedInDocument,
      meta: { modelUsed: result.modelUsed, aiMs: result.aiMs },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Document Q&A cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

// ============================================================
// FLASHCARDS CSV IMPORT
// ============================================================

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

app.post('/api/flashcards/import-csv', requireAuth, (req: AuthedRequest, res) => {
  const csvText: string = typeof req.body?.csvText === 'string' ? req.body.csvText.trim() : '';
  const deck: string = typeof req.body?.deck === 'string' && req.body.deck.trim() ? req.body.deck.trim() : 'Imported Deck';
  const subject: string = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'General';

  if (!csvText) {
    res.status(400).json({ error: 'CSV content is empty.' });
    return;
  }

  const lines: string[] = csvText.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
  const now = new Date().toISOString();
  const imported: Flashcard[] = [];
  let skippedRows = 0;

  for (let idx = 0; idx < lines.length && imported.length < 200; idx++) {
    const cols = parseCsvLine(lines[idx]);
    const front = (cols[0] || '').trim();
    const back = (cols[1] || '').trim();
    const hint = (cols[2] || '').trim() || undefined;
    if (idx === 0 && front.toLowerCase() === 'front' && back.toLowerCase() === 'back') {
      continue;
    }
    if (!front || !back) {
      skippedRows += 1;
      continue;
    }
    imported.push({
      id: `fc_${crypto.randomBytes(6).toString('hex')}`,
      deck: deck.slice(0, 80),
      subject: subject.slice(0, 60),
      front: front.slice(0, 500),
      back: back.slice(0, 1000),
      hint: hint?.slice(0, 300),
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      nextReviewAt: now,
    });
  }

  if (imported.length === 0) {
    res.status(400).json({
      error: 'No valid rows found. Format each row as: Front,Back,Optional Hint',
    });
    return;
  }

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    flashcards: [...imported, ...ws.flashcards],
  }));

  res.status(201).json({
    importedCount: imported.length,
    skippedRows,
    workspace: updatedWs,
  });
});

// ============================================================
// FOCUS MODE SESSIONS
// ============================================================

app.post('/api/focus/sessions', requireAuth, (req: AuthedRequest, res) => {
  const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'General';
  const taskTitle = typeof req.body?.taskTitle === 'string' && req.body.taskTitle.trim() ? req.body.taskTitle.trim() : 'Deep Focus Study';
  const plannedMinutes = Math.max(1, Math.min(240, Math.round(Number(req.body?.plannedMinutes) || 25)));
  const actualFocusedMinutes = Math.max(1, Math.min(240, Math.round(Number(req.body?.actualFocusedMinutes) || 1)));
  const status: FocusSession['status'] =
    req.body?.status === 'ended_early' ? 'ended_early' : 'completed';
  const now = new Date().toISOString();
  const startedAt = typeof req.body?.startedAt === 'string' ? req.body.startedAt : now;
  const endedAt = typeof req.body?.endedAt === 'string' ? req.body.endedAt : now;

  const session: FocusSession = {
    id: `foc_${crypto.randomBytes(6).toString('hex')}`,
    subject: subject.slice(0, 60),
    taskTitle: taskTitle.slice(0, 140),
    plannedMinutes,
    actualFocusedMinutes,
    startedAt,
    endedAt,
    status,
  };

  store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    focusSessions: [session, ...(ws.focusSessions || [])].slice(0, 200),
  }));

  addActivity(req.userId!, {
    type: 'focus_completed',
    subject: session.subject,
    title: `Focus session: ${session.taskTitle} (${session.actualFocusedMinutes}m)`,
    minutesSpent: session.actualFocusedMinutes,
  });

  res.status(201).json({ session, workspace: store.getWorkspace(req.userId!) });
});

// ============================================================
// PERSONAL LEARNING GOALS
// ============================================================

app.post('/api/goals', requireAuth, (req: AuthedRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const subject = typeof req.body?.subject === 'string' && req.body.subject.trim() ? req.body.subject.trim() : 'All Subjects';
  const validMetrics: LearningGoal['metric'][] = [
    'minutes_weekly',
    'lessons_completed',
    'quizzes_completed',
    'flashcards_reviewed',
  ];
  const metric = validMetrics.includes(req.body?.metric)
    ? (req.body.metric as LearningGoal['metric'])
    : 'minutes_weekly';
  const targetValue = Math.max(1, Math.min(10000, Math.round(Number(req.body?.targetValue) || 60)));
  const deadline =
    typeof req.body?.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.deadline)
      ? req.body.deadline
      : undefined;

  if (title.length < 2 || title.length > 120) {
    res.status(400).json({ error: 'Goal title must be 2–120 characters.' });
    return;
  }

  const goal: LearningGoal = {
    id: `gol_${crypto.randomBytes(6).toString('hex')}`,
    title,
    subject: subject.slice(0, 60),
    metric,
    targetValue,
    deadline,
    paused: false,
    createdAt: new Date().toISOString(),
  };

  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    learningGoals: [goal, ...(ws.learningGoals || [])],
  }));
  res.status(201).json({ goal, workspace: updatedWs });
});

app.patch('/api/goals/:goalId', requireAuth, (req: AuthedRequest, res) => {
  const { goalId } = req.params;
  let found = false;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    learningGoals: (ws.learningGoals || []).map((g) => {
      if (g.id !== goalId) return g;
      found = true;
      return {
        ...g,
        paused: typeof req.body?.paused === 'boolean' ? req.body.paused : g.paused,
        title:
          typeof req.body?.title === 'string' && req.body.title.trim().length >= 2
            ? req.body.title.trim().slice(0, 120)
            : g.title,
        targetValue:
          typeof req.body?.targetValue === 'number' && req.body.targetValue >= 1
            ? Math.min(10000, Math.round(req.body.targetValue))
            : g.targetValue,
      };
    }),
  }));
  if (!found) {
    res.status(404).json({ error: 'Learning goal not found.' });
    return;
  }
  res.json({ workspace: updatedWs });
});

app.delete('/api/goals/:goalId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    learningGoals: (ws.learningGoals || []).filter((g) => g.id !== req.params.goalId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// RESOURCE DISCOVERY SAVES & LIBRARY COLLECTIONS
// ============================================================

app.post('/api/resources/:resourceId/toggle-save', requireAuth, (req: AuthedRequest, res) => {
  const { resourceId } = req.params;
  const exists = VERIFIED_EXTERNAL_RESOURCES.some((r) => r.id === resourceId);
  if (!exists) {
    res.status(404).json({ error: 'Verified resource not found.' });
    return;
  }
  let saved = false;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => {
    const current = ws.savedResourceIds || [];
    if (current.includes(resourceId)) {
      saved = false;
      return { ...ws, savedResourceIds: current.filter((id) => id !== resourceId) };
    }
    saved = true;
    return { ...ws, savedResourceIds: [resourceId, ...current] };
  });
  res.json({ saved, workspace: updatedWs });
});

app.post('/api/library/collections', requireAuth, (req: AuthedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : undefined;
  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Collection name must be 2–80 characters.' });
    return;
  }
  const collection: LibraryCollection = {
    id: `col_${crypto.randomBytes(6).toString('hex')}`,
    name,
    description: description?.slice(0, 200),
    itemRefs: [],
    createdAt: new Date().toISOString(),
  };
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    libraryCollections: [collection, ...(ws.libraryCollections || [])],
  }));
  res.status(201).json({ collection, workspace: updatedWs });
});

app.patch('/api/library/collections/:colId', requireAuth, (req: AuthedRequest, res) => {
  const { colId } = req.params;
  let found = false;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    libraryCollections: (ws.libraryCollections || []).map((col) => {
      if (col.id !== colId) return col;
      found = true;
      let nextRefs = [...col.itemRefs];
      if (req.body?.addItem && req.body.addItem.refId) {
        const item = req.body.addItem as LibraryCollection['itemRefs'][number];
        if (!nextRefs.some((r) => r.refId === item.refId && r.type === item.type)) {
          nextRefs = [item, ...nextRefs];
        }
      }
      if (typeof req.body?.removeRefId === 'string') {
        nextRefs = nextRefs.filter((r) => r.refId !== req.body.removeRefId);
      }
      return {
        ...col,
        name:
          typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
            ? req.body.name.trim().slice(0, 80)
            : col.name,
        itemRefs: nextRefs,
      };
    }),
  }));
  if (!found) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  res.json({ workspace: updatedWs });
});

app.delete('/api/library/collections/:colId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    libraryCollections: (ws.libraryCollections || []).filter((c) => c.id !== req.params.colId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// NOTIFICATION CENTRE
// ============================================================

app.patch('/api/notifications/:notifId/read', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notifications: (ws.notifications || []).map((n) =>
      n.id === req.params.notifId ? { ...n, read: true } : n
    ),
  }));
  res.json({ workspace: updatedWs });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notifications: (ws.notifications || []).map((n) => ({ ...n, read: true })),
  }));
  res.json({ workspace: updatedWs });
});

app.delete('/api/notifications/:notifId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    notifications: (ws.notifications || []).filter((n) => n.id !== req.params.notifId),
  }));
  res.json({ workspace: updatedWs });
});

app.put('/api/notifications/preferences', requireAuth, (req: AuthedRequest, res) => {
  const body = req.body as Partial<NotificationPreferences>;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => {
    const curr: NotificationPreferences = ws.notificationPreferences || {
      studyReminders: true,
      revisionReminders: true,
      courseUpdates: true,
      goalMilestones: true,
      accountAlerts: true,
    };
    return {
      ...ws,
      notificationPreferences: {
        studyReminders:
          typeof body?.studyReminders === 'boolean' ? body.studyReminders : curr.studyReminders,
        revisionReminders:
          typeof body?.revisionReminders === 'boolean'
            ? body.revisionReminders
            : curr.revisionReminders,
        courseUpdates:
          typeof body?.courseUpdates === 'boolean' ? body.courseUpdates : curr.courseUpdates,
        goalMilestones:
          typeof body?.goalMilestones === 'boolean' ? body.goalMilestones : curr.goalMilestones,
        accountAlerts:
          typeof body?.accountAlerts === 'boolean' ? body.accountAlerts : curr.accountAlerts,
      },
    };
  });
  appendSecurityAudit(req.userId!, 'preferences_updated', 'Updated notification preferences.');
  res.json({
    preferences: updatedWs.notificationPreferences,
    workspace: store.getWorkspace(req.userId!),
  });
});

// ============================================================
// HELP & SUPPORT CENTRE (PERSISTED TICKETS & FEEDBACK)
// ============================================================

app.get('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
  const ws = store.getWorkspace(req.userId!);
  res.json({ tickets: ws.supportTickets || [] });
});

app.post('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
  const validCategories: SupportTicket['category'][] = [
    'bug',
    'feedback',
    'question',
    'account',
    'content',
  ];
  const category: SupportTicket['category'] = validCategories.includes(req.body?.category)
    ? req.body.category
    : 'question';
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

  if (subject.length < 3 || subject.length > 140) {
    res.status(400).json({ error: 'Please provide a brief subject (3–140 characters).' });
    return;
  }
  if (message.length < 10 || message.length > 3000) {
    res.status(400).json({ error: 'Please describe your issue or feedback (10–3000 characters).' });
    return;
  }

  const ticket: SupportTicket = {
    id: `tkt_${crypto.randomBytes(6).toString('hex')}`,
    category,
    subject,
    message,
    status: 'received',
    createdAt: new Date().toISOString(),
  };

  store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    supportTickets: [ticket, ...(ws.supportTickets || [])].slice(0, 50),
  }));
  appendSecurityAudit(req.userId!, 'support_ticket_created', `Submitted ${category} ticket: ${subject}`);
  res.status(201).json({ ticket, workspace: store.getWorkspace(req.userId!) });
});

// ============================================================
// USER-ADDED SUBJECT INTELLIGENCE (CUSTOM SUBJECTS)
// ============================================================

app.post('/api/subjects', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

  if (name.length < 2 || name.length > 90) {
    res.status(400).json({ error: 'Subject name must be between 2 and 90 characters.' });
    return;
  }

  const ws = store.getWorkspace(req.userId!);
  const duplicate = (ws.customSubjects || []).find(
    (s) => s.name.toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    res.status(409).json({ error: `You already have a subject named "${duplicate.name}".` });
    return;
  }

  const signal = createRequestAbortSignal(req, res);
  try {
    const { analysis, modelUsed, aiMs } = await analyzeCustomSubject(
      name,
      description,
      user.profile,
      signal
    );
    const now = new Date().toISOString();
    const subjectRecord: CustomSubject = {
      id: `sub_${crypto.randomBytes(6).toString('hex')}`,
      name,
      description: description.slice(0, 400),
      scopeSummary: analysis.scopeSummary,
      pedagogyProfile: analysis.pedagogyProfile || detectSubjectPedagogy(name),
      prerequisites: analysis.prerequisites,
      topics: analysis.topics,
      diagnosticCompleted: false,
      status: 'active',
      linkedCourseIds: [],
      createdAt: now,
      updatedAt: now,
    };

    const updatedWs = store.updateWorkspace(req.userId!, (curr) =>
      withAiBookkeeping(
        {
          ...curr,
          customSubjects: [subjectRecord, ...(curr.customSubjects || [])],
        },
        {
          usageBucket: 'coursePlans',
          activity: {
            type: 'subject_created',
            subject: subjectRecord.name,
            title: `Added custom subject: ${subjectRecord.name}`,
            minutesSpent: 2,
          },
          notification: {
            title: `Subject Ready: ${subjectRecord.name}`,
            message: `EduNova mapped ${subjectRecord.topics.length} progressive topics and prerequisites for ${subjectRecord.name}.`,
            category: 'milestone',
            destinationTab: 'courses',
          },
        }
      )
    );

    res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
    res.status(201).json({
      subject: subjectRecord,
      workspace: updatedWs,
      meta: { modelUsed, aiMs },
    });
  } catch (err) {
    if (err instanceof AiAbortError || signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Subject analysis cancelled.' });
      return;
    }
    res.status(502).json({ error: formatError(err) });
  }
});

app.patch('/api/subjects/:subjectId', requireAuth, (req: AuthedRequest, res) => {
  const { subjectId } = req.params;
  let updatedSubject: CustomSubject | null = null;
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    customSubjects: (ws.customSubjects || []).map((s) => {
      if (s.id !== subjectId) return s;
      const nextName =
        typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
          ? req.body.name.trim().slice(0, 90)
          : s.name;
      const nextDescription =
        typeof req.body?.description === 'string'
          ? req.body.description.trim().slice(0, 400)
          : s.description;
      const nextStatus =
        req.body?.status === 'archived' || req.body?.status === 'active'
          ? req.body.status
          : s.status;
      const nextLinked =
        typeof req.body?.linkCourseId === 'string' &&
        !s.linkedCourseIds.includes(req.body.linkCourseId)
          ? [...s.linkedCourseIds, req.body.linkCourseId]
          : s.linkedCourseIds;
      updatedSubject = {
        ...s,
        name: nextName,
        description: nextDescription,
        status: nextStatus,
        linkedCourseIds: nextLinked,
        updatedAt: new Date().toISOString(),
      };
      return updatedSubject;
    }),
  }));

  if (!updatedSubject) {
    res.status(404).json({ error: 'Custom subject not found.' });
    return;
  }
  res.json({ subject: updatedSubject, workspace: updatedWs });
});

app.delete('/api/subjects/:subjectId', requireAuth, (req: AuthedRequest, res) => {
  const updatedWs = store.updateWorkspace(req.userId!, (ws) => ({
    ...ws,
    customSubjects: (ws.customSubjects || []).filter((s) => s.id !== req.params.subjectId),
  }));
  res.json({ workspace: updatedWs });
});

// ============================================================
// STEP-BY-STEP INTERACTIVE PERSONAL AI TEACHER ROUTES
// ============================================================

function findCourseAndLesson(ws: import('./shared/types.ts').UserWorkspaceData, courseId: string, lessonId: string) {
  const course = ws.courses.find((c) => c.id === courseId);
  if (!course) return null;
  for (const mod of course.modules) {
    for (const ch of mod.chapters) {
      const lesson = ch.lessons.find((l) => l.id === lessonId);
      if (lesson) return { course, lesson };
    }
  }
  return null;
}

app.post(
  '/api/ai/courses/:courseId/lessons/:lessonId/teacher/step',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { courseId, lessonId } = req.params;
    const ws = store.getWorkspace(req.userId!);
    const located = findCourseAndLesson(ws, courseId, lessonId);
    if (!located) {
      res.status(404).json({ error: 'Course or lesson not found.' });
      return;
    }

    const { course, lesson } = located;
    const forceRegenerate = Boolean(req.body?.forceRegenerate);
    const initNow = new Date().toISOString();
    const existingState: LessonTeachingState = lesson.teachingState || {
      courseId: course.id,
      lessonId: lesson.id,
      subject: course.subject,
      lessonTitle: lesson.title,
      pedagogyStyle: detectSubjectPedagogy(course.subject),
      currentStepIndex: 0,
      totalSteps: TOTAL_TEACHING_STEPS,
      difficultyStage: getInitialDifficultyStageForProfile(user.profile),
      steps: [],
      interruptions: [],
      completed: false,
      startedAt: initNow,
      updatedAt: initNow,
    };

    const requestedIndex =
      typeof req.body?.stepIndex === 'number'
        ? Math.max(0, Math.min(TOTAL_TEACHING_STEPS - 1, Math.round(req.body.stepIndex)))
        : existingState.currentStepIndex;

    const existingStep = existingState.steps.find((s) => s.stepIndex === requestedIndex);
    const now = new Date().toISOString();

    if (existingStep && !forceRegenerate) {
      const updatedState: LessonTeachingState = {
        ...existingState,
        currentStepIndex: requestedIndex,
        updatedAt: now,
      };
      const updatedWs = store.updateWorkspace(req.userId!, (curr) => ({
        ...curr,
        lastLearningPosition: {
          courseId: course.id,
          courseTitle: course.title,
          subject: course.subject,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          stepIndex: requestedIndex,
          totalSteps: TOTAL_TEACHING_STEPS,
          updatedAt: now,
        },
        courses: curr.courses.map((c) =>
          c.id !== courseId
            ? c
            : {
                ...c,
                lastAccessedAt: now,
                modules: c.modules.map((m) => ({
                  ...m,
                  chapters: m.chapters.map((ch) => ({
                    ...ch,
                    lessons: ch.lessons.map((l) =>
                      l.id === lessonId ? { ...l, teachingState: updatedState } : l
                    ),
                  })),
                })),
              }
        ),
      }));
      const updatedCourse = updatedWs.courses.find((c) => c.id === courseId)!;
      res.json({
        step: existingStep,
        teachingState: updatedState,
        course: updatedCourse,
        workspace: updatedWs,
      });
      return;
    }

    const validStyles = new Set<TeacherTeachingStyle>([
      'simple',
      'academic',
      'visual',
      'analogy',
      'socratic',
      'step_by_step',
      'practical',
      'exam_prep',
      'research',
    ]);
    const requestedStyle = validStyles.has(req.body?.teachingStyle)
      ? (req.body.teachingStyle as TeacherTeachingStyle)
      : existingState.teachingStyle;

    const signal = createRequestAbortSignal(req, res);
    try {
      const { step, modelUsed, aiMs } = await generateInteractiveTeachingStep({
        course,
        lesson,
        profile: user.profile,
        stepIndex: requestedIndex,
        difficultyStage: existingState.difficultyStage,
        previousSteps: existingState.steps,
        teachingStyle: requestedStyle,
        signal,
      });

      const mergedSteps = [
        ...existingState.steps.filter((s) => s.stepIndex !== requestedIndex),
        step,
      ].sort((a, b) => a.stepIndex - b.stepIndex);

      const updatedState: LessonTeachingState = {
        ...existingState,
        currentStepIndex: requestedIndex,
        totalSteps: TOTAL_TEACHING_STEPS,
        steps: mergedSteps,
        updatedAt: now,
      };

      const updatedWs = store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(
          {
            ...curr,
            lastLearningPosition: {
              courseId: course.id,
              courseTitle: course.title,
              subject: course.subject,
              lessonId: lesson.id,
              lessonTitle: lesson.title,
              stepIndex: requestedIndex,
              totalSteps: TOTAL_TEACHING_STEPS,
              updatedAt: now,
            },
            courses: curr.courses.map((c) =>
              c.id !== courseId
                ? c
                : {
                    ...c,
                    lastAccessedAt: now,
                    updatedAt: now,
                    modules: c.modules.map((m) => ({
                      ...m,
                      chapters: m.chapters.map((ch) => ({
                        ...ch,
                        lessons: ch.lessons.map((l) =>
                          l.id === lessonId ? { ...l, teachingState: updatedState } : l
                        ),
                      })),
                    })),
                  }
            ),
          },
          { usageBucket: 'lessonsGenerated' }
        )
      );

      // Opening an interactive step registers topic as 'learning' (never proficient/mastered)
      store.updateProfile(req.userId!, (profile) => ({
        ...profile,
        knowledgeProfile: {
          ...profile.knowledgeProfile,
          topicMastery: upsertEvidenceBasedTopicMastery(profile.knowledgeProfile.topicMastery, {
            subject: course.subject,
            topic: lesson.title,
            evidenceType: 'lesson_engagement',
          }),
        },
      }));

      const updatedCourse = updatedWs.courses.find((c) => c.id === courseId)!;
      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({
        step,
        teachingState: updatedState,
        course: updatedCourse,
        workspace: updatedWs,
        meta: { modelUsed, aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Teaching step cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post(
  '/api/ai/courses/:courseId/lessons/:lessonId/teacher/answer',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { courseId, lessonId } = req.params;
    const studentAnswer =
      typeof req.body?.studentAnswer === 'string' ? req.body.studentAnswer.trim() : '';
    const stepIndex =
      typeof req.body?.stepIndex === 'number' ? Math.round(req.body.stepIndex) : 0;

    if (!studentAnswer || studentAnswer.length > 2000) {
      res.status(400).json({ error: 'Please enter an answer (1–2000 characters).' });
      return;
    }

    const ws = store.getWorkspace(req.userId!);
    const located = findCourseAndLesson(ws, courseId, lessonId);
    const state = located?.lesson.teachingState;
    if (!located || !state) {
      res.status(404).json({ error: 'Active interactive teaching step not found.' });
      return;
    }

    const { course, lesson } = located;
    const step = state.steps.find((s) => s.stepIndex === stepIndex);
    if (!step) {
      res.status(404).json({ error: 'Teaching step not found.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const { feedback, modelUsed, aiMs } = await evaluateTeachingStepAnswer({
        subject: course.subject,
        lessonTitle: lesson.title,
        step,
        studentAnswer,
        profile: user.profile,
        signal,
      });

      const now = new Date().toISOString();
      const nextStage = Math.max(
        1,
        Math.min(
          7,
          state.difficultyStage + (feedback.score >= 85 ? 1 : feedback.score < 45 ? -1 : 0)
        )
      ) as AdaptiveDifficultyStage;

      const updatedSteps = state.steps.map((s) =>
        s.stepIndex === stepIndex
          ? {
              ...s,
              studentResponse: studentAnswer,
              teacherFeedback: feedback,
              completed: feedback.isCorrect || feedback.score >= 60,
            }
          : s
      );

      const allStepsPassed =
        updatedSteps.length >= TOTAL_TEACHING_STEPS &&
        updatedSteps.every((s) => s.completed);

      const updatedState: LessonTeachingState = {
        ...state,
        difficultyStage: nextStage,
        steps: updatedSteps,
        updatedAt: now,
      };

      const updatedWs = store.updateWorkspace(req.userId!, (curr) => {
        let nextGaps = [...curr.knowledgeGaps];
        if (!feedback.isCorrect && feedback.misconception) {
          const exists = nextGaps.some(
            (g) =>
              g.severity !== 'resolved' &&
              g.topic.toLowerCase() === lesson.title.toLowerCase() &&
              g.subject.toLowerCase() === course.subject.toLowerCase()
          );
          if (!exists) {
            nextGaps = [
              {
                id: `gap_${crypto.randomBytes(6).toString('hex')}`,
                subject: course.subject,
                topic: lesson.title,
                severity: feedback.score < 40 ? 'high' : 'moderate',
                evidenceSource: `AI Teacher Step ${stepIndex + 1}`,
                misconceptionSummary: feedback.misconception,
                recommendedPrerequisite: step.checkQuestion?.expectedConcept || lesson.title,
                detectedAt: now,
              },
              ...nextGaps,
            ];
          }
        }

        return withAiBookkeeping(
          {
            ...curr,
            knowledgeGaps: nextGaps,
            lastLearningPosition: {
              courseId: course.id,
              courseTitle: course.title,
              subject: course.subject,
              lessonId: lesson.id,
              lessonTitle: lesson.title,
              stepIndex,
              totalSteps: TOTAL_TEACHING_STEPS,
              updatedAt: now,
            },
            courses: curr.courses.map((c) =>
              c.id !== courseId
                ? c
                : {
                    ...c,
                    lastAccessedAt: now,
                    updatedAt: now,
                    modules: c.modules.map((m) => ({
                      ...m,
                      chapters: m.chapters.map((ch) => ({
                        ...ch,
                        lessons: ch.lessons.map((l) =>
                          l.id === lessonId
                            ? {
                                ...l,
                                teachingState: updatedState,
                                completed: allStepsPassed ? true : l.completed,
                                completedAt: allStepsPassed ? now : l.completedAt,
                              }
                            : l
                        ),
                      })),
                    })),
                  }
            ),
          },
          {
            usageBucket: 'tutorRequests',
            activity: {
              type: 'teaching_step_completed',
              subject: course.subject,
              title: `${lesson.title} — Step ${stepIndex + 1} (${feedback.score}%)`,
              minutesSpent: 3,
              score: feedback.score,
            },
          }
        );
      });

      const updatedUser = store.updateProfile(req.userId!, (profile) => ({
        ...profile,
        knowledgeProfile: {
          ...profile.knowledgeProfile,
          topicMastery: upsertEvidenceBasedTopicMastery(profile.knowledgeProfile.topicMastery, {
            subject: course.subject,
            topic: lesson.title,
            evidenceType: 'assessment',
            score: feedback.score,
            difficultyStage: state.difficultyStage,
            prerequisiteConcept: feedback.misconception || undefined,
          }),
          lastAssessedAt: now,
        },
      }));

      const updatedCourse = updatedWs.courses.find((c) => c.id === courseId)!;
      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({
        feedback,
        teachingState: updatedState,
        course: updatedCourse,
        workspace: updatedWs,
        user: updatedUser,
        meta: { modelUsed, aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Evaluation cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post(
  '/api/ai/courses/:courseId/lessons/:lessonId/teacher/interact',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { courseId, lessonId } = req.params;
    const validControls: TeacherControlAction[] = [
      'explain_differently',
      'give_hint',
      'another_example',
      'make_easier',
      'challenge_me',
      'ask_question',
      'visual_explanation',
      'summarise',
      'let_me_try',
    ];
    const action = validControls.includes(req.body?.action)
      ? (req.body.action as TeacherControlAction)
      : undefined;
    const studentQuestion =
      typeof req.body?.studentQuestion === 'string' ? req.body.studentQuestion.trim() : '';

    if (!action && !studentQuestion) {
      res.status(400).json({ error: 'Select a teaching control or enter a question.' });
      return;
    }

    const ws = store.getWorkspace(req.userId!);
    const located = findCourseAndLesson(ws, courseId, lessonId);
    const state = located?.lesson.teachingState;
    if (!located || !state) {
      res.status(404).json({ error: 'Start the interactive lesson first.' });
      return;
    }

    const { course, lesson } = located;
    const stepIndex =
      typeof req.body?.stepIndex === 'number'
        ? Math.round(req.body.stepIndex)
        : state.currentStepIndex;
    const currentStep = state.steps.find((s) => s.stepIndex === stepIndex) || state.steps[0];
    if (!currentStep) {
      res.status(404).json({ error: 'Current teaching step not found.' });
      return;
    }

    const validStyles = new Set<TeacherTeachingStyle>([
      'simple',
      'academic',
      'visual',
      'analogy',
      'socratic',
      'step_by_step',
      'practical',
      'exam_prep',
      'research',
    ]);
    const requestedStyle = validStyles.has(req.body?.teachingStyle)
      ? (req.body.teachingStyle as TeacherTeachingStyle)
      : state.teachingStyle;

    const signal = createRequestAbortSignal(req, res);
    try {
      const result = await handleTeacherControlOrInterruption({
        subject: course.subject,
        lessonTitle: lesson.title,
        currentStep,
        difficultyStage: state.difficultyStage,
        profile: user.profile,
        action,
        teachingStyle: requestedStyle,
        studentQuestion: studentQuestion || undefined,
        signal,
      });

      const now = new Date().toISOString();
      const nextStage = Math.max(
        1,
        Math.min(7, state.difficultyStage + result.recommendedDifficultyDelta)
      ) as AdaptiveDifficultyStage;

      const interruption = {
        id: `int_${crypto.randomBytes(5).toString('hex')}`,
        stepIndex: currentStep.stepIndex,
        action,
        teachingStyle: requestedStyle,
        studentPrompt: studentQuestion || action || 'interact',
        teacherReply: result.reply,
        visualDiagram: result.visualDiagram,
        createdAt: now,
      };

      const updatedState: LessonTeachingState = {
        ...state,
        teachingStyle: requestedStyle || state.teachingStyle,
        difficultyStage: nextStage,
        interruptions: [...(state.interruptions || []), interruption].slice(-30),
        updatedAt: now,
      };

      const updatedWs = store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(
          {
            ...curr,
            courses: curr.courses.map((c) =>
              c.id !== courseId
                ? c
                : {
                    ...c,
                    lastAccessedAt: now,
                    modules: c.modules.map((m) => ({
                      ...m,
                      chapters: m.chapters.map((ch) => ({
                        ...ch,
                        lessons: ch.lessons.map((l) =>
                          l.id === lessonId ? { ...l, teachingState: updatedState } : l
                        ),
                      })),
                    })),
                  }
            ),
          },
          { usageBucket: 'tutorRequests' }
        )
      );

      const updatedCourse = updatedWs.courses.find((c) => c.id === courseId)!;
      res.setHeader('Server-Timing', `ai;dur=${result.aiMs}`);
      res.json({
        reply: result.reply,
        visualDiagram: result.visualDiagram,
        interruption,
        teachingState: updatedState,
        course: updatedCourse,
        workspace: updatedWs,
        meta: { modelUsed: result.modelUsed, aiMs: result.aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Teacher request cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

// ============================================================
// WEEKLY & MONTHLY PROGRESS REPORTS
// ============================================================

app.get('/api/reports/progress', requireAuth, (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const period = req.query?.period === 'monthly' ? 'monthly' : 'weekly';
  const ws = store.getWorkspace(req.userId!);
  const report = buildProgressReport(user, ws, period);
  res.json({ report });
});

// ============================================================
// EDUNOVA 4.0: PERSONAL LEARNING TWIN & MISCONCEPTION ENGINE
// ============================================================

const TEACHING_STYLES_SET = new Set<TeacherTeachingStyle>([
  'simple',
  'academic',
  'visual',
  'analogy',
  'socratic',
  'step_by_step',
  'practical',
  'exam_prep',
  'research',
]);

app.get('/api/twin', requireAuth, (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const ws = store.getWorkspace(req.userId!);
  const twin = buildPersonalLearningTwin(user, ws);
  res.json({ twin, user });
});

app.patch('/api/twin/preferences', requireAuth, (req: AuthedRequest, res) => {
  const user = store.getPublicUser(req.userId!);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const body = req.body || {};
  const updatedUser = store.updateProfile(req.userId!, (profile) => {
    const twinState = getOrInitTwinState(profile);
    const now = new Date().toISOString();

    const nextStyle = TEACHING_STYLES_SET.has(body.preferredTeachingStyle)
      ? (body.preferredTeachingStyle as TeacherTeachingStyle)
      : twinState.preferredTeachingStyle;

    const validPaces = new Set(['gentle', 'balanced', 'accelerated']);
    const nextPace = validPaces.has(body.preferredPace)
      ? (body.preferredPace as 'gentle' | 'balanced' | 'accelerated')
      : twinState.preferredPace;

    const nextSpeed =
      typeof body.voiceSpeed === 'number' && Number.isFinite(body.voiceSpeed)
        ? Math.max(0.75, Math.min(1.5, Number(body.voiceSpeed)))
        : twinState.voiceSpeed;

    const nextVoiceLang =
      typeof body.voiceLanguage === 'string' && body.voiceLanguage.trim().length > 0
        ? body.voiceLanguage.trim().slice(0, 40)
        : twinState.voiceLanguage;

    const nextAutoSpeak =
      typeof body.autoSpeakTeacher === 'boolean'
        ? body.autoSpeakTeacher
        : twinState.autoSpeakTeacher;

    let nextConfidence = twinState.confidenceRatings;
    if (
      body.topicConfidence &&
      typeof body.topicConfidence.topic === 'string' &&
      typeof body.topicConfidence.selfConfidence === 'number'
    ) {
      const subj = String(body.topicConfidence.subject || 'General').trim();
      const topic = body.topicConfidence.topic.trim();
      const match = (profile.knowledgeProfile.topicMastery || []).find(
        (t) =>
          t.topic.toLowerCase() === topic.toLowerCase() &&
          t.subject.toLowerCase() === subj.toLowerCase()
      );
      const accuracy =
        typeof body.topicConfidence.measuredAccuracy === 'number'
          ? body.topicConfidence.measuredAccuracy
          : match?.score ?? 50;
      nextConfidence = upsertConfidenceCalibration(nextConfidence, {
        subject: subj,
        topic,
        selfConfidence: body.topicConfidence.selfConfidence,
        measuredAccuracy: accuracy,
        nowIso: now,
      });
    }

    const nextMisconceptions =
      body.resetMisconceptions === true ? [] : twinState.misconceptions;

    return {
      ...profile,
      knowledgeProfile: {
        ...profile.knowledgeProfile,
        learningTwinState: {
          ...twinState,
          preferredTeachingStyle: nextStyle,
          preferredPace: nextPace,
          voiceSpeed: nextSpeed,
          voiceLanguage: nextVoiceLang,
          autoSpeakTeacher: nextAutoSpeak,
          confidenceRatings: nextConfidence,
          misconceptions: nextMisconceptions,
          ...(body.resetMisconceptions === true ? { lastTwinResetAt: now } : {}),
          updatedAt: now,
        },
      },
    };
  });

  const ws = store.getWorkspace(req.userId!);
  const twin = buildPersonalLearningTwin(updatedUser, ws);
  res.json({ twin, user: updatedUser });
});

app.post(
  '/api/ai/misconceptions/diagnose',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const questionPrompt =
      typeof req.body?.questionPrompt === 'string' ? req.body.questionPrompt.trim() : '';
    const expectedAnswer =
      typeof req.body?.expectedAnswer === 'string' ? req.body.expectedAnswer.trim() : '';
    const studentAnswer =
      typeof req.body?.studentAnswer === 'string' ? req.body.studentAnswer.trim() : '';
    const confidenceAtAttempt =
      typeof req.body?.confidenceAtAttempt === 'number'
        ? req.body.confidenceAtAttempt
        : undefined;

    if (!subject || !topic || !studentAnswer) {
      res.status(400).json({ error: 'Subject, topic, and student answer are required.' });
      return;
    }
    if (studentAnswer.length > 2000 || questionPrompt.length > 1200) {
      res.status(400).json({ error: 'Diagnostic inputs exceed length limits.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const { record, modelUsed, aiMs } = await diagnoseMisconception({
        subject: subject.slice(0, 120),
        topic: topic.slice(0, 120),
        questionPrompt: questionPrompt || `Check understanding of ${topic}`,
        expectedAnswer: expectedAnswer || `Core principles of ${topic}`,
        studentAnswer,
        confidenceAtAttempt,
        evidenceSource: 'Misconception Diagnostic Lab',
        profile: user.profile,
        signal,
      });

      const updatedUser = store.updateProfile(req.userId!, (profile) => {
        const twinState = getOrInitTwinState(profile);
        return {
          ...profile,
          knowledgeProfile: {
            ...profile.knowledgeProfile,
            learningTwinState: {
              ...twinState,
              misconceptions: upsertMisconceptionRecord(twinState.misconceptions, record),
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });

      const updatedWs = store.updateWorkspace(req.userId!, (curr) => {
        const gapExists = curr.knowledgeGaps.some(
          (g) =>
            g.severity !== 'resolved' &&
            g.topic.toLowerCase() === topic.toLowerCase() &&
            g.subject.toLowerCase() === subject.toLowerCase()
        );
        const nextGaps = gapExists
          ? curr.knowledgeGaps
          : [
              {
                id: `gap_${crypto.randomBytes(6).toString('hex')}`,
                subject,
                topic,
                severity: 'high' as const,
                evidenceSource: `Misconception (${record.category.replace(/_/g, ' ')})`,
                misconceptionSummary: record.whatWentWrong,
                recommendedPrerequisite: record.prerequisiteLink,
                detectedAt: record.detectedAt,
              },
              ...curr.knowledgeGaps,
            ];
        return withAiBookkeeping({ ...curr, knowledgeGaps: nextGaps }, { usageBucket: 'tutorRequests' });
      });

      const twin = buildPersonalLearningTwin(updatedUser, updatedWs);
      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({
        misconception: record,
        twin,
        user: updatedUser,
        workspace: updatedWs,
        meta: { modelUsed, aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Diagnostic cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post('/api/misconceptions/:id/resolve', requireAuth, (req: AuthedRequest, res) => {
  const { id } = req.params;
  const now = new Date().toISOString();
  let resolvedSubject = '';
  let resolvedTopic = '';

  const updatedUser = store.updateProfile(req.userId!, (profile) => {
    const twinState = getOrInitTwinState(profile);
    const nextMisc = twinState.misconceptions.map((m) => {
      if (m.id === id) {
        resolvedSubject = m.subject;
        resolvedTopic = m.topic;
        return { ...m, resolved: true, resolvedAt: now };
      }
      return m;
    });
    return {
      ...profile,
      knowledgeProfile: {
        ...profile.knowledgeProfile,
        learningTwinState: {
          ...twinState,
          misconceptions: nextMisc,
          updatedAt: now,
        },
      },
    };
  });

  const updatedWs = store.updateWorkspace(req.userId!, (curr) => ({
    ...curr,
    knowledgeGaps: curr.knowledgeGaps.map((g) => {
      if (`m_${g.id}` === id || (resolvedTopic && g.topic.toLowerCase() === resolvedTopic.toLowerCase() && g.subject.toLowerCase() === resolvedSubject.toLowerCase())) {
        return { ...g, severity: 'resolved', resolvedAt: now };
      }
      return g;
    }),
  }));

  const twin = buildPersonalLearningTwin(updatedUser, updatedWs);
  res.json({ twin, user: updatedUser, workspace: updatedWs });
});

// ============================================================
// EDUNOVA 4.0: IN-PLACE ADAPTIVE COURSE ADAPTER
// ============================================================

app.post(
  '/api/ai/courses/:courseId/adapt',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { courseId } = req.params;
    const validGoals = new Set<CourseAdaptationGoal>([
      'simplify_struggling',
      'inject_prerequisites',
      'add_practice',
      'accelerate_advanced',
    ]);
    const goal: CourseAdaptationGoal = validGoals.has(req.body?.goal)
      ? req.body.goal
      : 'inject_prerequisites';
    const focusTopic =
      typeof req.body?.focusTopic === 'string' ? req.body.focusTopic.trim().slice(0, 120) : undefined;

    const ws = store.getWorkspace(req.userId!);
    const course = ws.courses.find((c) => c.id === courseId);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const { adaptedCourse, adaptationSummary, modelUsed, aiMs } = await adaptCourseInPlace({
        course,
        goal,
        focusTopic,
        profile: user.profile,
        signal,
      });

      const updatedWs = store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(
          {
            ...curr,
            courses: curr.courses.map((c) => (c.id === courseId ? adaptedCourse : c)),
          },
          {
            usageBucket: 'coursePlans',
            activity: {
              type: 'course_generated',
              subject: adaptedCourse.subject,
              title: `Adapted course in place: ${adaptedCourse.title}`,
              minutesSpent: 2,
            },
          }
        )
      );

      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({
        course: adaptedCourse,
        adaptationSummary,
        workspace: updatedWs,
        meta: { modelUsed, aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Course adaptation cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

// ============================================================
// EDUNOVA 4.0: VOICE TEACHER & INTERACTIVE WHITEBOARD
// ============================================================

app.post('/api/ai/voice/speak', requireAuth, requireAiRateLimit, async (req: AuthedRequest, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const voice = typeof req.body?.voice === 'string' ? req.body.voice.trim() : undefined;
  const language = typeof req.body?.language === 'string' ? req.body.language.trim() : undefined;
  const styleHint = typeof req.body?.styleHint === 'string' ? req.body.styleHint.trim() : undefined;

  if (!text) {
    res.status(400).json({ error: 'Text is required for speech generation.' });
    return;
  }
  if (text.length > 2500) {
    res.status(400).json({ error: 'Text exceeds 2500 character speech limit.' });
    return;
  }

  try {
    const result = await synthesizeSpeechWithGemini({ text, voice, language, styleHint });
    store.updateWorkspace(req.userId!, (curr) =>
      withAiBookkeeping(curr, { usageBucket: 'tutorRequests' })
    );
    res.setHeader('Server-Timing', `ai;dur=${result.aiMs}`);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: formatError(err) });
  }
});

app.post(
  '/api/ai/voice/transcribe',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    const languageHint =
      typeof req.body?.languageHint === 'string' ? req.body.languageHint.trim() : undefined;

    if (!audioBase64) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }

    try {
      const result = await transcribeAudioWithGemini({ audioBase64, mimeType, languageHint });
      store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(curr, { usageBucket: 'tutorRequests' })
      );
      res.setHeader('Server-Timing', `ai;dur=${result.aiMs}`);
      res.json(result);
    } catch (err) {
      if (err instanceof UploadValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post(
  '/api/ai/whiteboard/explain',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : 'General';
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : 'Concept';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const sketchBase64 =
      typeof req.body?.sketchBase64 === 'string' ? req.body.sketchBase64 : undefined;
    const currentScene =
      req.body?.currentScene && typeof req.body.currentScene === 'object'
        ? (req.body.currentScene as WhiteboardScene)
        : undefined;

    if (!prompt && !sketchBase64) {
      res.status(400).json({ error: 'Enter a visual request or submit a whiteboard sketch.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const result = await explainWhiteboardInteraction({
        subject: subject.slice(0, 120),
        topic: topic.slice(0, 120),
        prompt: prompt || 'Analyze what I drew on the whiteboard and guide my next step.',
        currentScene,
        sketchBase64,
        profile: user.profile,
        signal,
      });

      store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(curr, { usageBucket: 'tutorRequests' })
      );
      res.setHeader('Server-Timing', `ai;dur=${result.aiMs}`);
      res.json(result);
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Whiteboard request cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

// ============================================================
// EDUNOVA 4.0: AI EXAMINATION & ASSESSMENT STUDIO
// ============================================================

app.post(
  '/api/ai/exams/generate',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    if (!subject) {
      res.status(400).json({ error: 'Exam subject is required.' });
      return;
    }
    const validFormats = new Set<ExamFormatType>([
      'school_board',
      'university_midterm',
      'competitive_certification',
      'custom_mock',
    ]);
    const examFormat: ExamFormatType = validFormats.has(req.body?.examFormat)
      ? req.body.examFormat
      : 'custom_mock';
    const focusTopics = Array.isArray(req.body?.focusTopics)
      ? req.body.focusTopics.filter((t: unknown) => typeof t === 'string').slice(0, 6)
      : undefined;
    const durationMinutes =
      typeof req.body?.durationMinutes === 'number' ? req.body.durationMinutes : 25;
    const questionCount =
      typeof req.body?.questionCount === 'number' ? req.body.questionCount : 5;

    const signal = createRequestAbortSignal(req, res);
    try {
      const { exam, modelUsed, aiMs } = await generateExamPaper({
        subject: subject.slice(0, 120),
        examFormat,
        focusTopics,
        durationMinutes,
        questionCount,
        profile: user.profile,
        signal,
      });

      store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(curr, { usageBucket: 'quizzesGenerated' })
      );
      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({ exam, meta: { modelUsed, aiMs } });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Exam generation cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post(
  '/api/ai/exams/grade',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const exam = req.body?.exam as ExamSession | undefined;
    const answers = (req.body?.answers || {}) as Record<string, string>;
    const durationSecondsSpent = Math.max(
      1,
      Math.min(10_800, Number(req.body?.durationSecondsSpent) || 300)
    );

    if (!exam || !Array.isArray(exam.questions) || exam.questions.length === 0) {
      res.status(400).json({ error: 'Valid exam paper and answers are required.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const { grades, overallSummary, modelUsed, aiMs } = await gradeExamSubmission({
        exam,
        answers,
        profile: user.profile,
        signal,
      });

      const now = new Date().toISOString();
      const totalAwarded = grades.reduce((s, g) => s + g.marksAwarded, 0);
      const totalMarks = Math.max(1, grades.reduce((s, g) => s + g.maxMarks, 0));
      const scorePercent = Math.round((totalAwarded / totalMarks) * 100);
      const weakTopics = Array.from(
        new Set(
          grades
            .filter((g) => !g.isCorrect)
            .map((g) => exam.questions.find((q) => q.id === g.questionId)?.topic || exam.subject)
        )
      );

      const attempt: ExamAttempt = {
        id: `exa_${crypto.randomBytes(6).toString('hex')}`,
        examId: exam.id,
        title: exam.title,
        subject: exam.subject,
        examFormat: exam.examFormat,
        answers,
        durationSecondsSpent,
        totalAwarded,
        totalMarks,
        scorePercent,
        grades,
        overallSummary,
        weakTopics,
        completedAt: now,
      };

      const updatedUser = store.updateProfile(req.userId!, (profile) => {
        let nextMastery = profile.knowledgeProfile.topicMastery;
        const twinState = getOrInitTwinState(profile);
        let nextMisconceptions = twinState.misconceptions;

        for (const q of exam.questions) {
          const grade = grades.find((g) => g.questionId === q.id);
          if (!grade) continue;
          const qPct = Math.round((grade.marksAwarded / Math.max(1, grade.maxMarks)) * 100);
          nextMastery = upsertEvidenceBasedTopicMastery(nextMastery, {
            subject: exam.subject,
            topic: q.topic,
            evidenceType: 'assessment',
            score: qPct,
            difficultyStage: q.difficulty === 'advanced' ? 6 : q.difficulty === 'foundational' ? 2 : 4,
          });
          if (!grade.isCorrect && grade.misconceptionSummary) {
            nextMisconceptions = upsertMisconceptionRecord(nextMisconceptions, {
              id: `misc_ex_${crypto.randomBytes(4).toString('hex')}`,
              subject: exam.subject,
              topic: q.topic,
              category:
                grade.misconceptionCategory ||
                inferMisconceptionCategoryFallback(grade.misconceptionSummary),
              whatWentWrong: grade.misconceptionSummary,
              whyIncorrect: grade.stepFeedback[0] || 'Marks lost against exam marking criteria.',
              prerequisiteLink: q.topic,
              clearerExplanation: grade.modelAnswer,
              verificationQuestion: `Without looking at notes, state the key steps required for "${q.topic}".`,
              resolved: false,
              evidenceSource: `Mock Exam: ${exam.title}`,
              detectedAt: now,
            });
          }
        }

        return {
          ...profile,
          knowledgeProfile: {
            ...profile.knowledgeProfile,
            topicMastery: nextMastery,
            lastAssessedAt: now,
            learningTwinState: {
              ...twinState,
              misconceptions: nextMisconceptions,
              updatedAt: now,
            },
          },
        };
      });

      const updatedWs = store.updateWorkspace(req.userId!, (curr) => {
        const extraGaps: KnowledgeGap[] = weakTopics.map((wt) => ({
          id: `gap_${crypto.randomBytes(5).toString('hex')}`,
          subject: exam.subject,
          topic: wt,
          severity: scorePercent < 55 ? 'high' : 'moderate',
          evidenceSource: `Mock Exam (${scorePercent}%)`,
          misconceptionSummary: `Score improvement opportunity spotted during "${exam.title}".`,
          recommendedPrerequisite: wt,
          detectedAt: now,
        }));
        const existingTopics = new Set(
          curr.knowledgeGaps
            .filter((g) => g.severity !== 'resolved')
            .map((g) => `${g.subject.toLowerCase()}::${g.topic.toLowerCase()}`)
        );
        const filteredNewGaps = extraGaps.filter(
          (g) => !existingTopics.has(`${g.subject.toLowerCase()}::${g.topic.toLowerCase()}`)
        );
        return withAiBookkeeping(
          {
            ...curr,
            examAttempts: [attempt, ...(curr.examAttempts || [])].slice(0, 40),
            knowledgeGaps: [...filteredNewGaps, ...curr.knowledgeGaps],
          },
          {
            usageBucket: 'quizzesGenerated',
            activity: {
              type: 'assessment_completed',
              subject: exam.subject,
              title: `Exam Studio: ${exam.title} (${scorePercent}%)`,
              minutesSpent: Math.max(1, Math.round(durationSecondsSpent / 60)),
              score: scorePercent,
            },
          }
        );
      });

      const twin = buildPersonalLearningTwin(updatedUser, updatedWs);
      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({
        attempt,
        workspace: updatedWs,
        user: updatedUser,
        twin,
        meta: { modelUsed, aiMs },
      });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Exam grading cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

// ============================================================
// EDUNOVA 4.0: DOCUMENT INTELLIGENCE 2.0 (SYNTHESIS & STUDY GUIDE)
// ============================================================

app.post(
  '/api/ai/documents/compare',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const documentIds = Array.isArray(req.body?.documentIds)
      ? (req.body.documentIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    const focusQuestion =
      typeof req.body?.focusQuestion === 'string' ? req.body.focusQuestion.trim() : undefined;

    if (documentIds.length < 2 || documentIds.length > 4) {
      res.status(400).json({ error: 'Select between 2 and 4 uploaded documents to compare.' });
      return;
    }

    const ws = store.getWorkspace(req.userId!);
    const selectedDocs = documentIds
      .map((id) => ws.documents.find((d) => d.id === id))
      .filter((d): d is StudyDocument => Boolean(d));

    if (selectedDocs.length < 2) {
      res.status(404).json({ error: 'At least 2 matching documents are required.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const { comparison, modelUsed, aiMs } = await compareDocuments({
        documents: selectedDocs,
        focusQuestion,
        profile: user.profile,
        signal,
      });

      store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(curr, { usageBucket: 'documentsAnalyzed' })
      );
      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({ comparison, meta: { modelUsed, aiMs } });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Document comparison cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

app.post(
  '/api/ai/documents/:docId/study-guide',
  requireAuth,
  requireAiRateLimit,
  async (req: AuthedRequest, res) => {
    const user = store.getPublicUser(req.userId!);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const ws = store.getWorkspace(req.userId!);
    const doc = ws.documents.find((d) => d.id === req.params.docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const signal = createRequestAbortSignal(req, res);
    try {
      const { markdownContent, modelUsed, aiMs } = await generateDocumentStudyGuide({
        document: doc,
        profile: user.profile,
        signal,
      });

      const guide: StudyGuideArtifact = {
        id: `sg_${crypto.randomBytes(6).toString('hex')}`,
        documentId: doc.id,
        documentTitle: doc.title,
        subject: doc.subject,
        markdownContent,
        createdAt: new Date().toISOString(),
      };

      const updatedWs = store.updateWorkspace(req.userId!, (curr) =>
        withAiBookkeeping(
          {
            ...curr,
            studyGuides: [guide, ...(curr.studyGuides || [])].slice(0, 30),
          },
          { usageBucket: 'documentsAnalyzed' }
        )
      );

      res.setHeader('Server-Timing', `ai;dur=${aiMs}`);
      res.json({ studyGuide: guide, workspace: updatedWs, meta: { modelUsed, aiMs } });
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) {
        if (!res.headersSent) res.status(499).json({ error: 'Study guide generation cancelled.' });
        return;
      }
      res.status(502).json({ error: formatError(err) });
    }
  }
);

// Global API error handler: prevent malformed JSON or unexpected errors from leaking HTML/stack traces
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  console.error(`[EduNova API Error] ${req.method} ${req.path}:`, err instanceof Error ? err.message : err);
  res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
});

// ============================================================
// VITE MIDDLEWARE (DEV) / STATIC DIST (PROD)
// ============================================================

async function startServer() {
  const recovered = recoverInterruptedJobs();
  if (recovered > 0) {
    console.log(`[EduNova] Recovered ${recovered} interrupted background course job(s) safely.`);
  }

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const storage = store.getStorageInfo();
    console.log(
      `EduNova server running on http://0.0.0.0:${PORT} (storage=${storage.mode}, firebase=${isServerFirebaseConfigured()})`
    );
  });
}

// Only bind HTTP listener when running directly as a Node server (not when imported by Vercel Serverless)
if (process.env.VERCEL !== '1' && process.env.EDUNOVA_NO_LISTEN !== 'true') {
  startServer().catch((err) => {
    console.error('Failed to start EduNova server:', err);
    process.exit(1);
  });
}

