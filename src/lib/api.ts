import type {
  AdaptiveDifficultyStage,
  AdaptiveRecommendation,
  AssessmentEvaluation,
  AssessmentQuestion,
  Course,
  CourseGenerationJob,
  CuratedCatalogCourse,
  CustomSubject,
  DocumentComparisonResult,
  ExamAttempt,
  ExamFormatType,
  ExamSession,
  ExternalResource,
  Flashcard,
  FocusSession,
  KnowledgeGraphData,
  LearnerProfile,
  LearningGoal,
  LearningPath,
  LessonContent,
  LessonTeachingFeedback,
  LessonTeachingState,
  LessonTeachingStep,
  LibraryCollection,
  MisconceptionRecord,
  NotificationPreferences,
  PersonalLearningTwin,
  PracticeQuestion,
  ProgressReportData,
  QuizAttempt,
  StudyDocument,
  StudyGuideArtifact,
  StudyNote,
  StudyTask,
  SupportTicket,
  TeacherControlAction,
  TeacherTeachingStyle,
  TutorMode,
  TutorSession,
  UserPublic,
  UserWorkspaceData,
  WhiteboardScene,
} from '../../shared/types';

// Keep optional Bearer token strictly in JS memory; primary cross-refresh persistence uses
// the server-issued HttpOnly session cookie sent automatically via `credentials: 'include'`.
let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let firebaseTokenGetter: (() => Promise<string | null>) | null = null;
let firebaseTokenRefresher: (() => Promise<string | null>) | null = null;

export class ApiError extends Error {
  public readonly status: number;
  public readonly data?: Record<string, unknown>;
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function setFirebaseTokenHandlers(
  getter: (() => Promise<string | null>) | null,
  refresher: (() => Promise<string | null>) | null
): void {
  firebaseTokenGetter = getter;
  firebaseTokenRefresher = refresher;
}

async function resolveBearerToken(forceFirebaseRefresh = false): Promise<string | null> {
  if (forceFirebaseRefresh && firebaseTokenRefresher) {
    const fresh = await firebaseTokenRefresher().catch(() => null);
    if (fresh) {
      inMemoryToken = fresh;
      return fresh;
    }
    return null;
  }
  if (inMemoryToken) return inMemoryToken;
  if (firebaseTokenGetter) {
    const fb = await firebaseTokenGetter().catch(() => null);
    if (fb) return fb;
  }
  return null;
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
    suppressUnauthorizedEvent?: boolean;
    _retriedAfterRefresh?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EduNova',
  };
  if (options.auth !== false) {
    const bearer = await resolveBearerToken(false);
    if (bearer) {
      headers.Authorization = `Bearer ${bearer}`;
    }
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 45_000;
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      window.clearTimeout(timer);
      throw new DOMException('Request cancelled.', 'AbortError');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message =
        typeof data?.error === 'string' && data.error
          ? data.error
          : `Request failed (${res.status})`;
      if (
        res.status === 401 &&
        options.auth !== false &&
        !path.startsWith('/api/auth/login') &&
        !path.startsWith('/api/auth/register')
      ) {
        // Attempt a single transparent Firebase ID token refresh before treating as expired
        if (!options._retriedAfterRefresh && firebaseTokenRefresher) {
          const freshToken = await resolveBearerToken(true);
          if (freshToken) {
            return request<T>(path, { ...options, _retriedAfterRefresh: true });
          }
        }
        inMemoryToken = null;
        if (!options.suppressUnauthorizedEvent) {
          unauthorizedHandler?.();
        }
      }
      throw new ApiError(res.status, message, data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined);
    }
    return data as T;
  } catch (err) {
    if (timedOut) {
      throw new Error('The AI request took too long and timed out. Please try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export interface TutorStreamDonePayload {
  session: TutorSession;
  workspace: UserWorkspaceData;
  meta?: { modelUsed?: string; ttftMs?: number; totalMs?: number };
}

async function streamTutorPost(
  payload: {
    sessionId?: string;
    message: string;
    mode: TutorMode;
    courseId?: string;
    lessonTitle?: string;
    subject?: string;
  },
  handlers: {
    onMeta?: (meta: { sessionId: string; assistantMessageId: string }) => void;
    onChunk: (deltaText: string) => void;
    onDone: (done: TutorStreamDonePayload) => void;
    onError: (message: string) => void;
  },
  signal?: AbortSignal,
  retriedAfterRefresh = false
): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'X-Requested-With': 'EduNova',
  };
  const bearer = await resolveBearerToken(false);
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }

  const internalController = new AbortController();
  let timedOut = false;
  let idleTimer = window.setTimeout(() => {
    timedOut = true;
    internalController.abort();
  }, 60_000);

  const resetIdleTimer = () => {
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      timedOut = true;
      internalController.abort();
    }, 60_000);
  };

  const onExternalAbort = () => internalController.abort();
  if (signal) {
    if (signal.aborted) {
      window.clearTimeout(idleTimer);
      throw new DOMException('Request cancelled.', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch('/api/ai/tutor/stream', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
      signal: internalController.signal,
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        if (!retriedAfterRefresh && firebaseTokenRefresher) {
          const fresh = await resolveBearerToken(true);
          if (fresh) {
            return streamTutorPost(payload, handlers, signal, true);
          }
        }
        inMemoryToken = null;
        unauthorizedHandler?.();
      }
      const msg =
        typeof data?.error === 'string' && data.error
          ? data.error
          : `Tutor stream failed (${res.status})`;
      handlers.onError(msg);
      return;
    }

    if (!res.body) {
      handlers.onError('Streaming is not supported by this browser.');
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const dispatchBlock = (block: string) => {
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const rawLine of block.split('\n')) {
        const line = rawLine.trimEnd();
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;
      const rawData = dataLines.join('\n');
      try {
        const parsed = JSON.parse(rawData);
        if (eventName === 'meta') {
          handlers.onMeta?.(parsed);
        } else if (eventName === 'chunk' && typeof parsed.text === 'string') {
          handlers.onChunk(parsed.text);
        } else if (eventName === 'done') {
          handlers.onDone(parsed as TutorStreamDonePayload);
        } else if (eventName === 'error') {
          handlers.onError(
            typeof parsed.error === 'string' ? parsed.error : 'AI Tutor stream error.'
          );
        }
      } catch {
        // Ignore malformed keepalive fragments
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetIdleTimer();
      buffer += decoder.decode(value, { stream: true });
      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        if (block.trim()) dispatchBlock(block);
        sepIdx = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) dispatchBlock(buffer);
  } catch (err) {
    if (timedOut) {
      handlers.onError('The AI Tutor response timed out. Please try again.');
      return;
    }
    throw err;
  } finally {
    window.clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export interface LandingCoursePreview {
  courseTitle: string;
  subject: string;
  summary: string;
  estimatedHours: number;
  prerequisites: string[];
  modules: {
    title: string;
    focus: string;
    sampleLessons: string[];
  }[];
}

export interface CatalogResponse {
  categories: { id: string; name: string; description: string }[];
  curatedCourses: CuratedCatalogCourse[];
  resources: ExternalResource[];
}

export interface IntelligenceSummary {
  streak: { currentStreakDays: number; activeDaysLast7: number; todayMinutes: number };
  weeklyProgress: {
    date: string;
    label: string;
    minutes: number;
    lessons: number;
    target: number;
  }[];
  recommendations: AdaptiveRecommendation[];
}

export interface PortableAccountBackup {
  schemaVersion: 2;
  exportedAt: string;
  checksum: string;
  user: {
    email: string;
    fullName: string;
    createdAt: string;
    profile: LearnerProfile;
  };
  workspace: UserWorkspaceData;
}

export const api = {
  health: () =>
    request<{
      ok: boolean;
      geminiConfigured: boolean;
      firebaseConfigured: boolean;
      storageMode?: 'cloud_stateless' | 'local_file_cache';
      localJsonEnabled?: boolean;
      uptimeSeconds?: number;
    }>('/api/health', { auth: false }),

  getCatalog: () => request<CatalogResponse>('/api/catalog', { auth: false }),

  demoPreview: (topic: string) =>
    request<{ preview: LandingCoursePreview }>('/api/ai/demo-preview', {
      method: 'POST',
      body: { topic },
      auth: false,
    }),

  register: (fullName: string, email: string, password: string) =>
    request<{ user: UserPublic; token: string }>('/api/auth/register', {
      method: 'POST',
      body: { fullName, email, password },
      auth: false,
    }),

  login: (email: string, password: string) =>
    request<{ user: UserPublic; token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    }),

  syncFirebaseSession: (idToken: string, fullName?: string) =>
    request<{ user: UserPublic; workspace: UserWorkspaceData; token: string }>(
      '/api/auth/firebase-sync',
      {
        method: 'POST',
        body: { idToken, fullName },
        auth: false,
      }
    ),

  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      auth: false,
    }),

  me: (opts?: { suppressUnauthorizedEvent?: boolean }) =>
    request<{ user: UserPublic; workspace: UserWorkspaceData }>('/api/auth/me', {
      suppressUnauthorizedEvent: opts?.suppressUnauthorizedEvent,
      timeoutMs: 12_000,
    }),

  hydrateWorkspace: (payload: {
    profile?: Partial<LearnerProfile>;
    workspace?: Partial<UserWorkspaceData>;
  }) =>
    request<{ user: UserPublic; workspace: UserWorkspaceData }>('/api/workspace/hydrate', {
      method: 'POST',
      body: payload,
      timeoutMs: 25_000,
    }),

  getPaginatedCollection: <T = unknown>(name: string, limit = 25, offset = 0) =>
    request<{
      collection: string;
      items: T[];
      total: number;
      limit: number;
      offset: number;
      hasMore: boolean;
    }>(
      `/api/workspace/collection/${encodeURIComponent(name)}?limit=${encodeURIComponent(String(limit))}&offset=${encodeURIComponent(String(offset))}`
    ),

  exportAccountBackup: () =>
    request<{ backup: PortableAccountBackup }>('/api/account/backup', {
      timeoutMs: 25_000,
    }),

  restoreAccountBackup: (backup: PortableAccountBackup) =>
    request<{ user: UserPublic; workspace: UserWorkspaceData; verifiedChecksum: boolean }>(
      '/api/account/restore',
      {
        method: 'POST',
        body: { backup },
        timeoutMs: 25_000,
      }
    ),

  deleteAccount: () =>
    request<{ ok: boolean }>('/api/auth/account', {
      method: 'DELETE',
    }),

  getIntelligenceSummary: () => request<IntelligenceSummary>('/api/intelligence/summary'),

  getKnowledgeGraph: () => request<{ graph: KnowledgeGraphData }>('/api/intelligence/knowledge-graph'),

  dismissRecommendation: (recId: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/recommendations/${encodeURIComponent(recId)}/dismiss`,
      { method: 'POST' }
    ),

  updateProfile: (patch: Partial<LearnerProfile>) =>
    request<{ user: UserPublic }>('/api/profile', {
      method: 'PUT',
      body: patch,
    }),

  nextAssessmentQuestion: (
    history: { topic: string; subject: string; difficulty: number; isCorrect: boolean }[],
    targetSubject?: string
  ) =>
    request<{ question: AssessmentQuestion }>('/api/ai/assessment/next', {
      method: 'POST',
      body: { history, targetSubject },
    }),

  evaluateAssessment: (
    question: AssessmentQuestion,
    studentAnswer: string,
    submissionId?: string
  ) =>
    request<{ evaluation: AssessmentEvaluation; user: UserPublic; deduplicated?: boolean }>(
      '/api/ai/assessment/evaluate',
      {
        method: 'POST',
        body: { question, studentAnswer, submissionId },
      }
    ),

  completeAssessment: () =>
    request<{ user: UserPublic; workspace: UserWorkspaceData }>('/api/assessment/complete', {
      method: 'POST',
    }),

  planCourse: (
    payload: {
      topic: string;
      objective?: string;
      desiredDepth?: 'foundational' | 'comprehensive' | 'advanced' | 'research';
      availableStudyTime?: string;
      deadline?: string;
      preferredLanguage?: string;
    },
    signal?: AbortSignal
  ) =>
    request<{ course: Course; workspace: UserWorkspaceData }>('/api/ai/courses/plan', {
      method: 'POST',
      body: payload,
      signal,
    }),

  startCourseJob: (payload: {
    topic: string;
    objective?: string;
    desiredDepth?: 'foundational' | 'comprehensive' | 'advanced' | 'research';
    availableStudyTime?: string;
    deadline?: string;
    preferredLanguage?: string;
  }) =>
    request<{ job: CourseGenerationJob; workspace: UserWorkspaceData }>('/api/ai/courses/jobs', {
      method: 'POST',
      body: payload,
    }),

  getCourseJob: (jobId: string) =>
    request<{ job: CourseGenerationJob; course: Course | null; workspace: UserWorkspaceData }>(
      `/api/ai/courses/jobs/${encodeURIComponent(jobId)}`
    ),

  cancelCourseJob: (jobId: string) =>
    request<{ job: CourseGenerationJob; workspace: UserWorkspaceData }>(
      `/api/ai/courses/jobs/${encodeURIComponent(jobId)}/cancel`,
      { method: 'POST' }
    ),

  resumeCourseJob: (jobId: string) =>
    request<{ job: CourseGenerationJob; workspace: UserWorkspaceData }>(
      `/api/ai/courses/jobs/${encodeURIComponent(jobId)}/resume`,
      { method: 'POST' }
    ),

  enrollCuratedCourse: (catalogId: string) =>
    request<{ course: Course; workspace: UserWorkspaceData }>('/api/courses/enroll-curated', {
      method: 'POST',
      body: { catalogId },
    }),

  generateLesson: (courseId: string, lessonId: string, signal?: AbortSignal) =>
    request<{ content: LessonContent; course: Course; workspace: UserWorkspaceData }>(
      `/api/ai/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/generate`,
      { method: 'POST', signal }
    ),

  completeLesson: (courseId: string, lessonId: string, completed: boolean) =>
    request<{ workspace: UserWorkspaceData; user: UserPublic }>(
      `/api/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/complete`,
      { method: 'POST', body: { completed } }
    ),

  updateCourse: (
    courseId: string,
    patch: {
      title?: string;
      description?: string;
      subject?: string;
      learningObjectives?: string[];
      lessons?: { id: string; title?: string; objective?: string }[];
    }
  ) =>
    request<{ course: Course; workspace: UserWorkspaceData }>(
      `/api/courses/${encodeURIComponent(courseId)}`,
      { method: 'PATCH', body: patch }
    ),

  deleteCourse: (courseId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/courses/${encodeURIComponent(courseId)}`, {
      method: 'DELETE',
    }),

  tutorChat: (
    payload: {
      sessionId?: string;
      message: string;
      mode: TutorMode;
      courseId?: string;
      lessonTitle?: string;
      subject?: string;
    },
    signal?: AbortSignal
  ) =>
    request<{ session: TutorSession; workspace: UserWorkspaceData }>('/api/ai/tutor/chat', {
      method: 'POST',
      body: payload,
      signal,
    }),

  tutorChatStream: (
    payload: {
      sessionId?: string;
      message: string;
      mode: TutorMode;
      courseId?: string;
      lessonTitle?: string;
      subject?: string;
    },
    handlers: {
      onMeta?: (meta: { sessionId: string; assistantMessageId: string }) => void;
      onChunk: (deltaText: string) => void;
      onDone: (done: TutorStreamDonePayload) => void;
      onError: (message: string) => void;
    },
    signal?: AbortSignal
  ) => streamTutorPost(payload, handlers, signal),

  generateQuiz: (
    payload: {
      topic: string;
      subject: string;
      sourceContext?: string;
      count?: number;
      targetStage?: AdaptiveDifficultyStage;
    },
    signal?: AbortSignal
  ) =>
    request<{ title: string; questions: PracticeQuestion[] }>('/api/ai/quizzes/generate', {
      method: 'POST',
      body: payload,
      signal,
    }),

  submitQuiz: (payload: {
    title: string;
    subject: string;
    topic: string;
    courseId?: string;
    questions: PracticeQuestion[];
    userAnswers: Record<string, string>;
    durationSeconds?: number;
    submissionId?: string;
  }) =>
    request<{
      attempt: QuizAttempt;
      user: UserPublic;
      workspace: UserWorkspaceData;
      deduplicated?: boolean;
    }>('/api/quizzes/submit', { method: 'POST', body: payload }),

  resolveGap: (gapId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/gaps/${encodeURIComponent(gapId)}/resolve`, {
      method: 'POST',
    }),

  generateFlashcards: (payload: {
    topic: string;
    subject: string;
    deck?: string;
    sourceText?: string;
    count?: number;
    courseId?: string;
  }) =>
    request<{ cards: Flashcard[]; workspace: UserWorkspaceData }>('/api/ai/flashcards/generate', {
      method: 'POST',
      body: payload,
    }),

  createFlashcard: (payload: {
    front: string;
    back: string;
    deck: string;
    subject: string;
    hint?: string;
  }) =>
    request<{ card: Flashcard; workspace: UserWorkspaceData }>('/api/flashcards', {
      method: 'POST',
      body: payload,
    }),

  reviewFlashcard: (cardId: string, rating: 'again' | 'hard' | 'good' | 'easy') =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/flashcards/${encodeURIComponent(cardId)}/review`,
      { method: 'POST', body: { rating } }
    ),

  updateFlashcard: (
    cardId: string,
    patch: { front?: string; back?: string; deck?: string; subject?: string; hint?: string }
  ) =>
    request<{ card: Flashcard; workspace: UserWorkspaceData }>(
      `/api/flashcards/${encodeURIComponent(cardId)}`,
      { method: 'PATCH', body: patch }
    ),

  deleteFlashcard: (cardId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/flashcards/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
    }),

  createNote: (payload: {
    title: string;
    content: string;
    subject: string;
    tags?: string[];
    courseId?: string;
    lessonId?: string;
  }) =>
    request<{ note: StudyNote; workspace: UserWorkspaceData }>('/api/notes', {
      method: 'POST',
      body: payload,
    }),

  updateNote: (noteId: string, payload: { title: string; content: string; subject: string }) =>
    request<{ workspace: UserWorkspaceData }>(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'PUT',
      body: payload,
    }),

  deleteNote: (noteId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'DELETE',
    }),

  analyzeDocument: (payload: {
    title: string;
    fileName: string;
    subject: string;
    rawText: string;
    replaceDocId?: string;
  }) =>
    request<{ document: StudyDocument; workspace: UserWorkspaceData }>(
      '/api/ai/documents/analyze',
      { method: 'POST', body: payload }
    ),

  uploadStudyDocument: (
    payload: {
      title?: string;
      fileName: string;
      subject: string;
      mimeType: string;
      base64Data: string;
    },
    signal?: AbortSignal
  ) =>
    request<{
      document: StudyDocument;
      workspace: UserWorkspaceData;
      meta?: { extractionMethod?: string; modelUsed?: string; aiMs?: number };
    }>('/api/ai/documents/upload', {
      method: 'POST',
      body: payload,
      signal,
      timeoutMs: 60_000,
    }),

  deleteDocument: (docId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    }),

  createStudyTask: (payload: {
    title: string;
    subject: string;
    scheduledDate: string;
    durationMinutes: number;
    priority: 'high' | 'medium' | 'low';
  }) =>
    request<{ task: StudyTask; workspace: UserWorkspaceData }>('/api/planner/tasks', {
      method: 'POST',
      body: payload,
    }),

  generateStudyPlan: () =>
    request<{ tasks: StudyTask[]; workspace: UserWorkspaceData }>('/api/ai/planner/generate', {
      method: 'POST',
    }),

  toggleStudyTask: (taskId: string, completed: boolean) =>
    request<{ workspace: UserWorkspaceData }>(`/api/planner/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      body: { completed },
    }),

  deleteStudyTask: (taskId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/planner/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    }),

  // Lesson adaptation, bookmarks & content reports
  adaptLesson: (
    courseId: string,
    lessonId: string,
    style: 'simpler' | 'deeper' | 'analogy' | 'step_by_step' | 'derivation' | 'real_world',
    signal?: AbortSignal
  ) =>
    request<{ heading: string; adaptedExplanation: string; keyTakeaway: string }>(
      `/api/ai/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/adapt`,
      { method: 'POST', body: { style }, signal }
    ),

  toggleBookmarkLesson: (courseId: string, lessonId: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/bookmark`,
      { method: 'POST' }
    ),

  reportLessonContent: (courseId: string, lessonId: string, reason: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/report`,
      { method: 'POST', body: { reason } }
    ),

  // Tutor session management
  renameTutorSession: (sessionId: string, title: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/tutor/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'PATCH', body: { title } }
    ),

  deleteTutorSession: (sessionId: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/tutor/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' }
    ),

  // Personal Learning Paths
  generateLearningPath: (goalDescription: string) =>
    request<{ path: LearningPath; workspace: UserWorkspaceData }>('/api/ai/paths/generate', {
      method: 'POST',
      body: { goalDescription },
    }),

  updatePathMilestone: (
    pathId: string,
    milestoneId: string,
    patch: { completed?: boolean; linkedCourseId?: string }
  ) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/paths/${encodeURIComponent(pathId)}/milestones/${encodeURIComponent(milestoneId)}`,
      { method: 'PATCH', body: patch }
    ),

  deleteLearningPath: (pathId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/paths/${encodeURIComponent(pathId)}`, {
      method: 'DELETE',
    }),

  // Notes assistant & metadata
  assistNote: (
    title: string,
    content: string,
    action: 'summarize' | 'improve' | 'explain' | 'extract_key_points' | 'create_outline' | 'find_gaps'
  ) =>
    request<{ proposedContent: string; changeSummary: string }>('/api/ai/notes/assist', {
      method: 'POST',
      body: { title, content, action },
    }),

  updateNoteMeta: (
    noteId: string,
    patch: { pinned?: boolean; favorite?: boolean; folder?: string }
  ) =>
    request<{ workspace: UserWorkspaceData }>(`/api/notes/${encodeURIComponent(noteId)}/meta`, {
      method: 'PATCH',
      body: patch,
    }),

  // Document Q&A
  askDocument: (docId: string, question: string) =>
    request<{ answer: string; citedSections: number[]; groundedInDocument: boolean }>(
      `/api/ai/documents/${encodeURIComponent(docId)}/ask`,
      { method: 'POST', body: { question } }
    ),

  // Flashcards CSV bulk import
  importFlashcardsCsv: (payload: { csvText: string; deck: string; subject: string }) =>
    request<{ importedCount: number; skippedRows: number; workspace: UserWorkspaceData }>(
      '/api/flashcards/import-csv',
      { method: 'POST', body: payload }
    ),

  // Focus Mode
  recordFocusSession: (payload: {
    subject: string;
    taskTitle: string;
    plannedMinutes: number;
    actualFocusedMinutes: number;
    startedAt: string;
    endedAt: string;
    status: 'completed' | 'ended_early';
  }) =>
    request<{ session: FocusSession; workspace: UserWorkspaceData }>('/api/focus/sessions', {
      method: 'POST',
      body: payload,
    }),

  // Personal Learning Goals
  createGoal: (payload: {
    title: string;
    subject: string;
    metric: LearningGoal['metric'];
    targetValue: number;
    deadline?: string;
  }) =>
    request<{ goal: LearningGoal; workspace: UserWorkspaceData }>('/api/goals', {
      method: 'POST',
      body: payload,
    }),

  updateGoal: (goalId: string, patch: { paused?: boolean; targetValue?: number; title?: string }) =>
    request<{ workspace: UserWorkspaceData }>(`/api/goals/${encodeURIComponent(goalId)}`, {
      method: 'PATCH',
      body: patch,
    }),

  deleteGoal: (goalId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/goals/${encodeURIComponent(goalId)}`, {
      method: 'DELETE',
    }),

  // Resource Discovery & Library Collections
  toggleSaveResource: (resourceId: string) =>
    request<{ saved: boolean; workspace: UserWorkspaceData }>(
      `/api/resources/${encodeURIComponent(resourceId)}/toggle-save`,
      { method: 'POST' }
    ),

  createLibraryCollection: (payload: { name: string; description?: string }) =>
    request<{ collection: LibraryCollection; workspace: UserWorkspaceData }>(
      '/api/library/collections',
      { method: 'POST', body: payload }
    ),

  updateLibraryCollection: (
    colId: string,
    payload: {
      name?: string;
      addItem?: LibraryCollection['itemRefs'][number];
      removeRefId?: string;
    }
  ) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/library/collections/${encodeURIComponent(colId)}`,
      { method: 'PATCH', body: payload }
    ),

  deleteLibraryCollection: (colId: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/library/collections/${encodeURIComponent(colId)}`,
      { method: 'DELETE' }
    ),

  // Notifications
  markNotificationRead: (notifId: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/notifications/${encodeURIComponent(notifId)}/read`,
      { method: 'PATCH' }
    ),

  markAllNotificationsRead: () =>
    request<{ workspace: UserWorkspaceData }>('/api/notifications/read-all', {
      method: 'POST',
    }),

  deleteNotification: (notifId: string) =>
    request<{ workspace: UserWorkspaceData }>(
      `/api/notifications/${encodeURIComponent(notifId)}`,
      { method: 'DELETE' }
    ),

  updateNotificationPreferences: (prefs: Partial<NotificationPreferences>) =>
    request<{ preferences: NotificationPreferences; workspace: UserWorkspaceData }>(
      '/api/notifications/preferences',
      { method: 'PUT', body: prefs }
    ),

  // Help & Support Centre
  getSupportTickets: () => request<{ tickets: SupportTicket[] }>('/api/support/tickets'),

  createSupportTicket: (payload: {
    category: SupportTicket['category'];
    subject: string;
    message: string;
  }) =>
    request<{ ticket: SupportTicket; workspace: UserWorkspaceData }>('/api/support/tickets', {
      method: 'POST',
      body: payload,
    }),

  // Custom Subjects Intelligence
  createCustomSubject: (payload: { name: string; description?: string }, signal?: AbortSignal) =>
    request<{ subject: CustomSubject; workspace: UserWorkspaceData }>('/api/subjects', {
      method: 'POST',
      body: payload,
      signal,
    }),

  updateCustomSubject: (
    subjectId: string,
    patch: { name?: string; description?: string; status?: 'active' | 'archived'; linkCourseId?: string }
  ) =>
    request<{ subject: CustomSubject; workspace: UserWorkspaceData }>(
      `/api/subjects/${encodeURIComponent(subjectId)}`,
      {
        method: 'PATCH',
        body: patch,
      }
    ),

  deleteCustomSubject: (subjectId: string) =>
    request<{ workspace: UserWorkspaceData }>(`/api/subjects/${encodeURIComponent(subjectId)}`, {
      method: 'DELETE',
    }),

  // Step-by-Step Interactive AI Teacher
  getOrGenerateTeacherStep: (
    courseId: string,
    lessonId: string,
    payload?: { stepIndex?: number; forceRegenerate?: boolean; teachingStyle?: TeacherTeachingStyle },
    signal?: AbortSignal
  ) =>
    request<{
      step: LessonTeachingStep;
      teachingState: LessonTeachingState;
      course: Course;
      workspace: UserWorkspaceData;
    }>(
      `/api/ai/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/teacher/step`,
      { method: 'POST', body: payload || {}, signal }
    ),

  submitTeacherStepAnswer: (
    courseId: string,
    lessonId: string,
    payload: { stepIndex: number; studentAnswer: string },
    signal?: AbortSignal
  ) =>
    request<{
      feedback: LessonTeachingFeedback;
      teachingState: LessonTeachingState;
      course: Course;
      workspace: UserWorkspaceData;
      user: UserPublic;
    }>(
      `/api/ai/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/teacher/answer`,
      { method: 'POST', body: payload, signal }
    ),

  sendTeacherInteraction: (
    courseId: string,
    lessonId: string,
    payload: {
      stepIndex: number;
      action?: TeacherControlAction;
      teachingStyle?: TeacherTeachingStyle;
      studentQuestion?: string;
    },
    signal?: AbortSignal
  ) =>
    request<{
      reply: string;
      visualDiagram?: string;
      whiteboardScene?: WhiteboardScene;
      teachingState: LessonTeachingState;
      course: Course;
      workspace: UserWorkspaceData;
    }>(
      `/api/ai/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/teacher/interact`,
      { method: 'POST', body: payload, signal }
    ),

  // Weekly & Monthly Progress Reports
  getProgressReport: (period: 'weekly' | 'monthly') =>
    request<{ report: ProgressReportData }>(`/api/reports/progress?period=${period}`),

  // EduNova 4.0: Personal Learning Twin & Misconceptions
  getLearningTwin: () => request<{ twin: PersonalLearningTwin; user: UserPublic }>('/api/twin'),

  updateTwinPreferences: (patch: {
    preferredTeachingStyle?: TeacherTeachingStyle;
    preferredPace?: 'gentle' | 'balanced' | 'accelerated';
    voiceSpeed?: number;
    voiceLanguage?: string;
    autoSpeakTeacher?: boolean;
    topicConfidence?: { subject: string; topic: string; selfConfidence: number; measuredAccuracy?: number };
    resetMisconceptions?: boolean;
  }) =>
    request<{ twin: PersonalLearningTwin; user: UserPublic }>('/api/twin/preferences', {
      method: 'PATCH',
      body: patch,
    }),

  diagnoseMisconception: (
    payload: {
      subject: string;
      topic: string;
      questionPrompt: string;
      expectedAnswer: string;
      studentAnswer: string;
      confidenceAtAttempt?: number;
    },
    signal?: AbortSignal
  ) =>
    request<{
      misconception: MisconceptionRecord;
      twin: PersonalLearningTwin;
      user: UserPublic;
      workspace: UserWorkspaceData;
    }>('/api/ai/misconceptions/diagnose', { method: 'POST', body: payload, signal }),

  resolveMisconception: (misconceptionId: string) =>
    request<{
      twin: PersonalLearningTwin;
      user: UserPublic;
      workspace: UserWorkspaceData;
    }>(`/api/misconceptions/${encodeURIComponent(misconceptionId)}/resolve`, { method: 'POST' }),

  // EduNova 4.0: Adaptive Course In-Place Adaptation
  adaptCourseInPlace: (
    courseId: string,
    payload: {
      goal: 'simplify_struggling' | 'inject_prerequisites' | 'add_practice' | 'accelerate_advanced';
      focusTopic?: string;
    },
    signal?: AbortSignal
  ) =>
    request<{ course: Course; adaptationSummary: string; workspace: UserWorkspaceData }>(
      `/api/ai/courses/${encodeURIComponent(courseId)}/adapt`,
      { method: 'POST', body: payload, signal }
    ),

  // EduNova 4.0: Voice Teacher (TTS & STT) + Interactive Whiteboard
  speakWithVoiceTeacher: (payload: {
    text: string;
    voice?: string;
    language?: string;
    styleHint?: string;
  }) =>
    request<{ audioBase64: string; mimeType: string; modelUsed: string; aiMs: number }>(
      '/api/ai/voice/speak',
      { method: 'POST', body: payload, timeoutMs: 30_000 }
    ),

  transcribeVoiceInput: (payload: {
    audioBase64: string;
    mimeType: string;
    languageHint?: string;
  }) =>
    request<{ transcript: string; modelUsed: string; aiMs: number }>('/api/ai/voice/transcribe', {
      method: 'POST',
      body: payload,
      timeoutMs: 30_000,
    }),

  explainWhiteboard: (
    payload: {
      subject: string;
      topic: string;
      prompt: string;
      currentScene?: WhiteboardScene;
      sketchBase64?: string;
    },
    signal?: AbortSignal
  ) =>
    request<{
      explanation: string;
      whiteboardScene: WhiteboardScene;
      modelUsed: string;
      aiMs: number;
    }>('/api/ai/whiteboard/explain', { method: 'POST', body: payload, signal }),

  // EduNova 4.0: AI Examination & Assessment Studio
  generateExamPaper: (
    payload: {
      subject: string;
      examFormat: ExamFormatType;
      focusTopics?: string[];
      durationMinutes?: number;
      questionCount?: number;
    },
    signal?: AbortSignal
  ) =>
    request<{ exam: ExamSession }>('/api/ai/exams/generate', {
      method: 'POST',
      body: payload,
      signal,
    }),

  gradeExamSubmission: (
    payload: {
      exam: ExamSession;
      answers: Record<string, string>;
      durationSecondsSpent: number;
    },
    signal?: AbortSignal
  ) =>
    request<{
      attempt: ExamAttempt;
      workspace: UserWorkspaceData;
      user: UserPublic;
      twin: PersonalLearningTwin;
    }>('/api/ai/exams/grade', { method: 'POST', body: payload, signal }),

  // EduNova 4.0: Document Intelligence 2.0
  compareDocuments: (
    payload: { documentIds: string[]; focusQuestion?: string },
    signal?: AbortSignal
  ) =>
    request<{ comparison: DocumentComparisonResult }>('/api/ai/documents/compare', {
      method: 'POST',
      body: payload,
      signal,
    }),

  generateDocumentStudyGuide: (docId: string, signal?: AbortSignal) =>
    request<{ studyGuide: StudyGuideArtifact; workspace: UserWorkspaceData }>(
      `/api/ai/documents/${encodeURIComponent(docId)}/study-guide`,
      { method: 'POST', signal }
    ),
};
