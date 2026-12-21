import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { mergeEntityListsById, type TimestampedEntity } from '../../shared/mergeUtils';
import type {
  ActivityEvent,
  AppNotification,
  ContentReport,
  Course,
  CourseGenerationJob,
  CustomSubject,
  Flashcard,
  FocusSession,
  KnowledgeGap,
  LearnerProfile,
  LearningGoal,
  LearningPath,
  LibraryCollection,
  QuizAttempt,
  SecurityAuditEntry,
  StudyDocument,
  StudyNote,
  StudyTask,
  SupportTicket,
  TutorSession,
  UserPublic,
  UserWorkspaceData,
} from '../../shared/types';
import { auth, db, handleFirestoreError, isFirebaseConfigured, OperationType } from './firebase';

export interface CloudBackupRecord {
  id: string;
  label: string;
  checksum: string;
  recordCounts: Record<string, number>;
  totalRecords: number;
  createdAt: string;
}

export interface CloudSyncStatus {
  enabled: boolean;
  connected: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  syncVersion: number;
  checksum: string;
  recordCounts: Record<string, number>;
  totalRecords: number;
  lastError: string | null;
  backups: CloudBackupRecord[];
}

export interface LoadedCloudState {
  exists: boolean;
  syncVersion: number;
  profile: Partial<LearnerProfile> | null;
  workspace: Partial<UserWorkspaceData>;
  knownIds: Record<string, Set<string>>;
  backups: CloudBackupRecord[];
  recordCounts: Record<string, number>;
}

const SUBCOLLECTION_LIMITS: Record<string, number> = {
  courses: 100,
  customSubjects: 100,
  learningPaths: 50,
  tutorSessions: 60,
  quizAttempts: 120,
  knowledgeGaps: 150,
  flashcards: 500,
  notes: 250,
  documents: 60,
  studyTasks: 250,
  focusSessions: 150,
  learningGoals: 60,
  libraryCollections: 60,
  notifications: 60,
  supportTickets: 60,
  courseJobs: 30,
  activityEvents: 250,
  securityAudit: 60,
  contentReports: 50,
  backups: 30,
};

function sanitizeId(raw: string, fallbackPrefix = 'rec'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned.length >= 1 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((v) => v !== undefined)
      .map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (typeof value === 'object') {
    // Preserve Firestore FieldValue / Timestamp sentinel objects untouched
    if (value instanceof Timestamp || '_methodName' in (value as Record<string, unknown>)) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function tsToIso(val: unknown, fallback = new Date().toISOString()): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return fallback;
}

function boundStringArray(arr: unknown, maxItems: number, maxItemLen = 160): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, maxItems)
    .map((v) => v.slice(0, maxItemLen));
}

export function computeRecordCounts(ws: UserWorkspaceData): {
  recordCounts: Record<string, number>;
  totalRecords: number;
} {
  const recordCounts: Record<string, number> = {
    courses: (ws.courses || []).length,
    customSubjects: (ws.customSubjects || []).length,
    learningPaths: (ws.learningPaths || []).length,
    tutorSessions: (ws.tutorSessions || []).length,
    quizAttempts: (ws.quizAttempts || []).length,
    knowledgeGaps: (ws.knowledgeGaps || []).length,
    flashcards: (ws.flashcards || []).length,
    notes: (ws.notes || []).length,
    documents: (ws.documents || []).length,
    studyTasks: (ws.studyTasks || []).length,
    focusSessions: (ws.focusSessions || []).length,
    learningGoals: (ws.learningGoals || []).length,
    libraryCollections: (ws.libraryCollections || []).length,
    notifications: (ws.notifications || []).length,
    supportTickets: (ws.supportTickets || []).length,
    courseJobs: (ws.courseJobs || []).length,
    activityEvents: (ws.activityLog || []).length,
    securityAudit: (ws.securityAuditLog || []).length,
    contentReports: (ws.contentReports || []).length,
  };
  const totalRecords = Object.values(recordCounts).reduce((sum, n) => sum + n, 0);
  return { recordCounts, totalRecords };
}

export async function computeWorkspaceChecksum(
  profile: LearnerProfile,
  ws: UserWorkspaceData
): Promise<string> {
  const canonical = JSON.stringify({
    profile: {
      fullName: profile.fullName,
      classOrGrade: profile.classOrGrade || '',
      onboardingCompleted: profile.onboardingCompleted,
      masteryCount: profile.knowledgeProfile?.topicMastery?.length || 0,
    },
    counts: computeRecordCounts(ws).recordCounts,
    ids: {
      courses: (ws.courses || []).map((c) => `${c.id}:${c.updatedAt}`).sort(),
      notes: (ws.notes || []).map((n) => `${n.id}:${n.updatedAt}`).sort(),
      flashcards: (ws.flashcards || []).map((f) => `${f.id}:${f.repetitions}:${f.nextReviewAt}`).sort(),
      tasks: (ws.studyTasks || []).map((t) => `${t.id}:${t.completed}`).sort(),
      quizzes: (ws.quizAttempts || []).map((q) => q.id).sort(),
      docs: (ws.documents || []).map((d) => d.id).sort(),
    },
  });

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for non-WebCrypto runtimes
  let h = 2166136261;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16).padStart(8, '0')}_${canonical.length}`;
}

// ============================================================
// PAYLOAD SERIALIZERS (SYNCHRONIZED WITH firebase-blueprint.json & firestore.rules)
// ============================================================

function serializeUserProfileDoc(
  uid: string,
  user: UserPublic,
  ws: UserWorkspaceData,
  syncVersion: number,
  isCreate: boolean
): DocumentData {
  const profile = user.profile;
  const email = (auth.currentUser?.email || user.email || 'user@edunova.app')
    .trim()
    .toLowerCase()
    .slice(0, 254);
  const fullNameRaw = (profile.fullName || user.fullName || 'EduNova Learner').trim();
  const fullName = fullNameRaw.length >= 2 ? fullNameRaw.slice(0, 80) : 'EduNova Learner';

  const validInstitutionTypes = new Set([
    'school',
    'college',
    'university',
    'independent',
    'professional',
  ]);
  const institutionType = validInstitutionTypes.has(profile.institutionType || '')
    ? profile.institutionType
    : 'independent';

  const validProviders = new Set(['firebase_google', 'firebase_email', 'local']);
  const authProvider = validProviders.has(user.authProvider || '')
    ? user.authProvider
    : 'firebase_google';

  const base: Record<string, unknown> = {
    ownerId: uid,
    email,
    emailVerified: Boolean(auth.currentUser?.emailVerified),
    authProvider,
    fullName,
    ageRange: clampStr(profile.ageRange, 40),
    country: clampStr(profile.country, 60),
    preferredLanguage: clampStr(profile.preferredLanguage || 'English', 40),
    educationSystem: clampStr(profile.educationSystem, 80),
    educationBackground: clampStr(profile.educationBackground || 'self_learner', 40),
    currentStageLabel: clampStr(profile.currentStageLabel, 80),
    classOrGrade: clampStr(profile.classOrGrade || profile.currentStageLabel || '', 60),
    institutionType,
    studiedSubjects: boundStringArray(profile.studiedSubjects, 40, 120),
    examGoals: boundStringArray(profile.examGoals, 20, 120),
    interests: boundStringArray(profile.interests, 40, 120),
    goals: boundStringArray(profile.goals, 30, 200),
    dailyMinutes: clampNum(profile.dailyMinutes, 5, 360, 30),
    customScheduleNote: clampStr(profile.customScheduleNote, 400),
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    assessmentCompleted: Boolean(profile.assessmentCompleted),
    knowledgeProfile: stripUndefinedDeep({
      topicMastery: (profile.knowledgeProfile?.topicMastery || []).slice(0, 120),
      recommendedPaths: boundStringArray(profile.knowledgeProfile?.recommendedPaths, 20, 160),
      summary: clampStr(profile.knowledgeProfile?.summary, 1000),
      lastAssessedAt: profile.knowledgeProfile?.lastAssessedAt ?? null,
      ...(profile.knowledgeProfile?.learningTwinState
        ? { learningTwinState: profile.knowledgeProfile.learningTwinState }
        : {}),
    }),
    lastLearningPosition: ws.lastLearningPosition ? stripUndefinedDeep(ws.lastLearningPosition) : null,
    notificationPreferences: stripUndefinedDeep(
      ws.notificationPreferences || {
        studyReminders: true,
        revisionReminders: true,
        courseUpdates: true,
        goalMilestones: true,
        accountAlerts: true,
      }
    ),
    aiUsage: stripUndefinedDeep(ws.aiUsage || {}),
    savedResourceIds: boundStringArray(ws.savedResourceIds, 100, 120),
    dismissedRecommendationIds: boundStringArray(ws.dismissedRecommendationIds, 120, 120),
    syncVersion: clampNum(syncVersion, 0, 1_000_000_000, 1),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    base.createdAt = serverTimestamp();
  }
  return stripUndefinedDeep(base);
}

function boundCourseModulesForFirestore(modules: Course['modules'] | undefined): unknown[] {
  return (modules || []).slice(0, 20).map((mod) =>
    stripUndefinedDeep({
      ...mod,
      chapters: (mod.chapters || []).slice(0, 20).map((ch) => ({
        ...ch,
        lessons: (ch.lessons || []).slice(0, 30).map((les) => ({
          ...les,
          ...(les.teachingState
            ? {
                teachingState: {
                  ...les.teachingState,
                  steps: (les.teachingState.steps || []).slice(0, 10),
                  interruptions: (les.teachingState.interruptions || [])
                    .slice(-25)
                    .map((intr) => ({
                      ...intr,
                      studentPrompt: clampStr(intr.studentPrompt, 1000),
                      teacherReply: clampStr(intr.teacherReply, 3000),
                    })),
                },
              }
            : {}),
        })),
      })),
    })
  );
}

function serializeCourse(uid: string, c: Course, isCreate: boolean): DocumentData {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(c.title || 'Untitled Course', 200) || 'Untitled Course',
    subject: clampStr(c.subject || 'General', 120) || 'General',
    description: clampStr(c.description, 2000),
    type: c.type === 'curated_personalized' ? 'curated_personalized' : 'ai_generated',
    ...(c.externalSource ? { externalSource: stripUndefinedDeep(c.externalSource) } : {}),
    learningObjectives: boundStringArray(c.learningObjectives, 30, 240),
    prerequisites: (c.prerequisites || []).slice(0, 30).map((p) => stripUndefinedDeep(p)),
    estimatedTotalHours: clampNum(c.estimatedTotalHours, 0, 500, 4),
    completionCriteria: clampStr(c.completionCriteria, 600),
    generationState: clampStr(c.generationState || 'completed', 40),
    personalizationNote: clampStr(c.personalizationNote, 1000),
    ...(c.qualityReport ? { qualityReport: stripUndefinedDeep(c.qualityReport) } : {}),
    modules: boundCourseModulesForFirestore(c.modules),
    lastAccessedAt: clampStr(c.lastAccessedAt || new Date().toISOString(), 64),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeCustomSubject(uid: string, s: CustomSubject, isCreate: boolean): DocumentData {
  const name = clampStr(s.name || 'Subject', 120);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    name: name.length >= 2 ? name : `${name}_`.padEnd(2, '_'),
    description: clampStr(s.description, 600),
    status: s.status === 'archived' ? 'archived' : 'active',
    scopeSummary: clampStr(s.scopeSummary, 1000),
    pedagogyProfile: clampStr(s.pedagogyProfile, 120),
    prerequisites: boundStringArray(s.prerequisites, 30, 160),
    topics: (s.topics || []).slice(0, 50).map((t) => stripUndefinedDeep(t)),
    diagnosticCompleted: Boolean(s.diagnosticCompleted),
    ...(typeof s.diagnosticScore === 'number'
      ? { diagnosticScore: clampNum(s.diagnosticScore, 0, 100, 0) }
      : {}),
    linkedCourseIds: boundStringArray(s.linkedCourseIds, 40, 128),
    topicCount: clampNum((s.topics || []).length, 0, 100, 0),
    masteryScore: clampNum(s.diagnosticScore ?? 0, 0, 100, 0),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeLearningPath(uid: string, p: LearningPath, isCreate: boolean): DocumentData {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(p.title || 'Learning Path', 200) || 'Learning Path',
    goalDescription: clampStr(p.goalDescription, 1000),
    subjectDomain: clampStr(p.subjectDomain || 'General', 120) || 'General',
    adaptationNote: clampStr(p.adaptationNote, 1000),
    milestones: (p.milestones || []).slice(0, 40).map((m) => stripUndefinedDeep(m)),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeTutorSession(uid: string, s: TutorSession, isCreate: boolean): DocumentData {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(s.title || 'AI Tutor Session', 200) || 'AI Tutor Session',
    ...(s.courseId ? { courseId: clampStr(s.courseId, 128) } : {}),
    ...(s.lessonTitle ? { lessonTitle: clampStr(s.lessonTitle, 200) } : {}),
    mode: clampStr(s.mode || 'adaptive', 40),
    messages: (s.messages || []).slice(-80).map((m) => stripUndefinedDeep(m)),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeQuizAttempt(uid: string, q: QuizAttempt): DocumentData {
  return stripUndefinedDeep({
    ownerId: uid,
    title: clampStr(q.title || 'Quiz', 200) || 'Quiz',
    subject: clampStr(q.subject || 'General', 120) || 'General',
    topic: clampStr(q.topic || 'General', 160) || 'General',
    ...(q.courseId ? { courseId: clampStr(q.courseId, 128) } : {}),
    questions: (q.questions || []).slice(0, 40).map((item) => stripUndefinedDeep(item)),
    userAnswers: stripUndefinedDeep(q.userAnswers || {}),
    scorePercent: clampNum(q.scorePercent, 0, 100, 0),
    correctCount: clampNum(q.correctCount, 0, 40, 0),
    totalCount: clampNum(q.totalCount, 1, 40, 1),
    ...(typeof q.durationSeconds === 'number'
      ? { durationSeconds: clampNum(q.durationSeconds, 0, 86400, 0) }
      : {}),
    weakTopics: boundStringArray(q.weakTopics, 30, 160),
    completedAt: clampStr(q.completedAt || new Date().toISOString(), 64),
    createdAt: serverTimestamp(),
  });
}

function serializeKnowledgeGap(uid: string, g: KnowledgeGap, isCreate: boolean): DocumentData {
  const sev = g.severity === 'high' || g.severity === 'resolved' ? g.severity : 'moderate';
  const payload: Record<string, unknown> = {
    ownerId: uid,
    subject: clampStr(g.subject || 'General', 120) || 'General',
    topic: clampStr(g.topic || 'Topic', 160) || 'Topic',
    severity: sev,
    evidenceSource: clampStr(g.evidenceSource, 200),
    misconceptionSummary: clampStr(g.misconceptionSummary, 1000),
    recommendedPrerequisite: clampStr(g.recommendedPrerequisite, 300),
    detectedAt: clampStr(g.detectedAt || new Date().toISOString(), 64),
    ...(g.resolvedAt ? { resolvedAt: clampStr(g.resolvedAt, 64) } : {}),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeFlashcard(uid: string, f: Flashcard, isCreate: boolean): DocumentData {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    deck: clampStr(f.deck || 'General', 120) || 'General',
    subject: clampStr(f.subject || 'General', 120) || 'General',
    front: clampStr(f.front || 'Question', 2000) || 'Question',
    back: clampStr(f.back || 'Answer', 4000) || 'Answer',
    ...(f.hint ? { hint: clampStr(f.hint, 500) } : {}),
    ...(f.courseId ? { courseId: clampStr(f.courseId, 128) } : {}),
    easeFactor: clampNum(f.easeFactor, 1.0, 5.0, 2.5),
    intervalDays: clampNum(f.intervalDays, 0, 3650, 0),
    repetitions: clampNum(f.repetitions, 0, 10000, 0),
    lapses: clampNum(f.lapses ?? 0, 0, 10000, 0),
    nextReviewAt: clampStr(f.nextReviewAt || new Date().toISOString(), 64),
    ...(f.lastReviewedAt ? { lastReviewedAt: clampStr(f.lastReviewedAt, 64) } : {}),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeStudyNote(uid: string, n: StudyNote, isCreate: boolean): DocumentData {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(n.title || 'Untitled Note', 200) || 'Untitled Note',
    subject: clampStr(n.subject || 'General', 120) || 'General',
    ...(n.folder ? { folder: clampStr(n.folder, 100) } : {}),
    pinned: Boolean(n.pinned),
    favorite: Boolean(n.favorite),
    ...(n.courseId ? { courseId: clampStr(n.courseId, 128) } : {}),
    ...(n.lessonId ? { lessonId: clampStr(n.lessonId, 128) } : {}),
    content: clampStr(n.content, 50000),
    tags: boundStringArray(n.tags, 25, 60),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeStudyDocument(uid: string, d: StudyDocument): DocumentData {
  return stripUndefinedDeep({
    ownerId: uid,
    title: clampStr(d.title || d.fileName || 'Document', 200) || 'Document',
    fileName: clampStr(d.fileName || 'document.txt', 255) || 'document.txt',
    subject: clampStr(d.subject || 'General', 120) || 'General',
    rawText: clampStr(d.rawText, 200000),
    charCount: clampNum(d.charCount, 0, 2000000, (d.rawText || '').length),
    summary: clampStr(d.summary, 4000),
    keyConcepts: boundStringArray(d.keyConcepts, 40, 160),
    prerequisites: boundStringArray(d.prerequisites, 30, 160),
    studyQuestions: boundStringArray(d.studyQuestions, 30, 240),
    processingStatus: d.processingStatus === 'failed' ? 'failed' : 'ready',
    uploadedAt: clampStr(d.uploadedAt || new Date().toISOString(), 64),
    createdAt: serverTimestamp(),
  });
}

function serializeStudyTask(uid: string, t: StudyTask, isCreate: boolean): DocumentData {
  const prio = t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium';
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(t.title || 'Study Task', 200) || 'Study Task',
    subject: clampStr(t.subject || 'General', 120) || 'General',
    ...(t.courseId ? { courseId: clampStr(t.courseId, 128) } : {}),
    scheduledDate: clampStr(t.scheduledDate || new Date().toISOString().slice(0, 10), 20),
    durationMinutes: clampNum(t.durationMinutes, 5, 600, 30),
    priority: prio,
    completed: Boolean(t.completed),
    ...(t.completedAt ? { completedAt: clampStr(t.completedAt, 64) } : {}),
    source: t.source === 'ai_plan' ? 'ai_plan' : 'manual',
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeFocusSession(uid: string, f: FocusSession): DocumentData {
  return stripUndefinedDeep({
    ownerId: uid,
    subject: clampStr(f.subject || 'General', 120) || 'General',
    taskTitle: clampStr(f.taskTitle || 'Focus Session', 200) || 'Focus Session',
    plannedMinutes: clampNum(f.plannedMinutes, 1, 480, 25),
    actualFocusedMinutes: clampNum(f.actualFocusedMinutes, 0, 480, 0),
    startedAt: clampStr(f.startedAt || new Date().toISOString(), 64),
    endedAt: clampStr(f.endedAt || new Date().toISOString(), 64),
    status: f.status === 'ended_early' ? 'ended_early' : 'completed',
    createdAt: serverTimestamp(),
  });
}

function serializeLearningGoal(uid: string, g: LearningGoal, isCreate: boolean): DocumentData {
  const validMetrics = new Set([
    'minutes_weekly',
    'lessons_completed',
    'quizzes_completed',
    'flashcards_reviewed',
  ]);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(g.title || 'Study Goal', 200) || 'Study Goal',
    subject: clampStr(g.subject || 'All Subjects', 120) || 'All Subjects',
    metric: validMetrics.has(g.metric) ? g.metric : 'minutes_weekly',
    targetValue: clampNum(g.targetValue, 1, 100000, 60),
    ...(g.deadline ? { deadline: clampStr(g.deadline, 64) } : {}),
    paused: Boolean(g.paused),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeLibraryCollection(uid: string, c: LibraryCollection, isCreate: boolean): DocumentData {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    name: clampStr(c.name || 'Collection', 120) || 'Collection',
    ...(c.description ? { description: clampStr(c.description, 500) } : {}),
    itemRefs: (c.itemRefs || []).slice(0, 100).map((r) => stripUndefinedDeep(r)),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeNotification(uid: string, n: AppNotification, isCreate: boolean): DocumentData {
  const validCats = new Set([
    'study_reminder',
    'flashcard_review',
    'milestone',
    'assessment',
    'recommendation',
    'account',
  ]);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampStr(n.title || 'Notification', 160) || 'Notification',
    message: clampStr(n.message || 'Update', 600) || 'Update',
    category: validCats.has(n.category) ? n.category : 'account',
    read: Boolean(n.read),
    ...(n.destinationTab ? { destinationTab: clampStr(n.destinationTab, 40) } : {}),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeSupportTicket(uid: string, t: SupportTicket): DocumentData {
  const validCats = new Set(['bug', 'feedback', 'question', 'account', 'content']);
  return stripUndefinedDeep({
    ownerId: uid,
    category: validCats.has(t.category) ? t.category : 'question',
    subject: clampStr(t.subject || 'Support Request', 160) || 'Support Request',
    message: clampStr(t.message || 'No details provided', 3000) || 'No details provided',
    status: 'received',
    createdAt: serverTimestamp(),
  });
}

function serializeCourseJob(uid: string, j: CourseGenerationJob, isCreate: boolean): DocumentData {
  const validStatuses = new Set([
    'queued',
    'planning',
    'generating_opening_lesson',
    'enriching_lessons',
    'completed',
    'failed',
    'cancelled',
  ]);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    topic: clampStr(j.topic || 'Course', 200) || 'Course',
    ...(j.objective ? { objective: clampStr(j.objective, 600) } : {}),
    ...(j.desiredDepth ? { desiredDepth: clampStr(j.desiredDepth, 40) } : {}),
    status: validStatuses.has(j.status) ? j.status : 'queued',
    progressPercent: clampNum(j.progressPercent, 0, 100, 0),
    stageLabel: clampStr(j.stageLabel || 'Queued', 300) || 'Queued',
    ...(j.courseId ? { courseId: clampStr(j.courseId, 128) } : {}),
    ...(j.courseTitle ? { courseTitle: clampStr(j.courseTitle, 200) } : {}),
    totalLessons: clampNum(j.totalLessons, 0, 200, 0),
    readyLessons: clampNum(j.readyLessons, 0, 200, 0),
    ...(j.error ? { error: clampStr(j.error, 500) } : {}),
    ...(j.modelUsed ? { modelUsed: clampStr(j.modelUsed, 120) } : {}),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) payload.createdAt = serverTimestamp();
  return stripUndefinedDeep(payload);
}

function serializeActivityEvent(uid: string, a: ActivityEvent): DocumentData {
  return stripUndefinedDeep({
    ownerId: uid,
    type: clampStr(a.type || 'lesson_completed', 60) || 'lesson_completed',
    subject: clampStr(a.subject || 'General', 120) || 'General',
    title: clampStr(a.title || 'Activity', 240) || 'Activity',
    minutesSpent: clampNum(a.minutesSpent, 0, 600, 0),
    ...(typeof a.score === 'number' ? { score: clampNum(a.score, 0, 100, 0) } : {}),
    timestamp: clampStr(a.timestamp || new Date().toISOString(), 64),
    createdAt: serverTimestamp(),
  });
}

function serializeSecurityAudit(uid: string, s: SecurityAuditEntry): DocumentData {
  return stripUndefinedDeep({
    ownerId: uid,
    action: clampStr(s.action || 'login', 60) || 'login',
    detail: clampStr(s.detail || 'Account event', 240) || 'Account event',
    timestamp: clampStr(s.timestamp || new Date().toISOString(), 64),
    createdAt: serverTimestamp(),
  });
}

function serializeContentReport(uid: string, r: ContentReport): DocumentData {
  return stripUndefinedDeep({
    ownerId: uid,
    courseId: sanitizeId(r.courseId, 'crs'),
    lessonId: sanitizeId(r.lessonId, 'les'),
    reason: clampStr(r.reason || 'Content report', 1000) || 'Content report',
    createdAt: serverTimestamp(),
  });
}

// ============================================================
// LOAD FULL USER STATE FROM FIRESTORE (BOUNDED & OWNER-SCOPED)
// ============================================================

async function loadSubcollection(
  uid: string,
  subName: string
): Promise<{ id: string; data: DocumentData }[]> {
  const path = `users/${uid}/${subName}`;
  const maxDocs = SUBCOLLECTION_LIMITS[subName] || 100;
  try {
    const q = query(
      collection(db, 'users', uid, subName),
      where('ownerId', '==', uid),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadFullCloudStateFromFirestore(uid: string): Promise<LoadedCloudState> {
  if (!isFirebaseConfigured || !auth.currentUser || auth.currentUser.uid !== uid) {
    return {
      exists: false,
      syncVersion: 0,
      profile: null,
      workspace: {},
      knownIds: {},
      backups: [],
      recordCounts: {},
    };
  }

  const rootPath = `users/${uid}`;
  let rootData: DocumentData | null = null;
  try {
    const rootSnap = await getDoc(doc(db, 'users', uid));
    if (rootSnap.exists()) {
      rootData = rootSnap.data();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, rootPath);
  }

  if (!rootData) {
    return {
      exists: false,
      syncVersion: 0,
      profile: null,
      workspace: {},
      knownIds: {},
      backups: [],
      recordCounts: {},
    };
  }

  const subNames = Object.keys(SUBCOLLECTION_LIMITS);
  const loadedPairs = await Promise.all(
    subNames.map(async (name) => ({ name, docs: await loadSubcollection(uid, name) }))
  );

  const bySub: Record<string, { id: string; data: DocumentData }[]> = {};
  const knownIds: Record<string, Set<string>> = {};
  for (const { name, docs } of loadedPairs) {
    bySub[name] = docs;
    knownIds[name] = new Set(docs.map((d) => d.id));
  }

  const profile: Partial<LearnerProfile> = {
    fullName: rootData.fullName || '',
    ageRange: rootData.ageRange || '',
    country: rootData.country || '',
    preferredLanguage: rootData.preferredLanguage || 'English',
    educationSystem: rootData.educationSystem || '',
    educationBackground: rootData.educationBackground || 'self_learner',
    currentStageLabel: rootData.currentStageLabel || '',
    classOrGrade: rootData.classOrGrade || '',
    institutionType: rootData.institutionType || 'independent',
    studiedSubjects: Array.isArray(rootData.studiedSubjects) ? rootData.studiedSubjects : [],
    examGoals: Array.isArray(rootData.examGoals) ? rootData.examGoals : [],
    interests: Array.isArray(rootData.interests) ? rootData.interests : [],
    goals: Array.isArray(rootData.goals) ? rootData.goals : [],
    dailyMinutes: typeof rootData.dailyMinutes === 'number' ? rootData.dailyMinutes : 30,
    customScheduleNote: rootData.customScheduleNote || '',
    onboardingCompleted: Boolean(rootData.onboardingCompleted),
    assessmentCompleted: Boolean(rootData.assessmentCompleted),
    ...(rootData.knowledgeProfile
      ? { knowledgeProfile: rootData.knowledgeProfile }
      : {}),
  };

  const sortDesc = <
    T extends {
      updatedAt?: string;
      createdAt?: string;
      timestamp?: string;
      completedAt?: string;
      uploadedAt?: string;
      detectedAt?: string;
      endedAt?: string;
      startedAt?: string;
    },
  >(
    items: T[]
  ) =>
    items.sort((a, b) => {
      const ta =
        a.updatedAt ||
        a.timestamp ||
        a.completedAt ||
        a.endedAt ||
        a.startedAt ||
        a.uploadedAt ||
        a.detectedAt ||
        a.createdAt ||
        '';
      const tb =
        b.updatedAt ||
        b.timestamp ||
        b.completedAt ||
        b.endedAt ||
        b.startedAt ||
        b.uploadedAt ||
        b.detectedAt ||
        b.createdAt ||
        '';
      return tb.localeCompare(ta);
    });

  const courses: Course[] = sortDesc(
    (bySub.courses || []).map(({ id, data }) => ({
      id,
      title: data.title,
      subject: data.subject,
      description: data.description || '',
      type: data.type || 'ai_generated',
      externalSource: data.externalSource,
      learningObjectives: data.learningObjectives || [],
      prerequisites: data.prerequisites || [],
      estimatedTotalHours: data.estimatedTotalHours || 4,
      completionCriteria: data.completionCriteria || '',
      generationState: data.generationState || 'completed',
      personalizationNote: data.personalizationNote || '',
      qualityReport: data.qualityReport,
      modules: data.modules || [],
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
      lastAccessedAt: data.lastAccessedAt || tsToIso(data.updatedAt),
    }))
  );

  const customSubjects: CustomSubject[] = sortDesc(
    (bySub.customSubjects || []).map(({ id, data }) => ({
      id,
      name: data.name,
      description: data.description || '',
      status: data.status === 'archived' ? 'archived' : 'active',
      scopeSummary: data.scopeSummary || '',
      pedagogyProfile: data.pedagogyProfile || '',
      prerequisites: data.prerequisites || [],
      topics: data.topics || [],
      diagnosticCompleted: Boolean(data.diagnosticCompleted),
      diagnosticScore: data.diagnosticScore,
      linkedCourseIds: data.linkedCourseIds || [],
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    }))
  );

  const learningPaths: LearningPath[] = sortDesc(
    (bySub.learningPaths || []).map(({ id, data }) => ({
      id,
      title: data.title,
      goalDescription: data.goalDescription || '',
      subjectDomain: data.subjectDomain || '',
      adaptationNote: data.adaptationNote || '',
      milestones: data.milestones || [],
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    }))
  );

  const tutorSessions: TutorSession[] = sortDesc(
    (bySub.tutorSessions || []).map(({ id, data }) => ({
      id,
      title: data.title,
      courseId: data.courseId,
      lessonTitle: data.lessonTitle,
      mode: data.mode || 'adaptive',
      messages: data.messages || [],
      updatedAt: tsToIso(data.updatedAt),
    }))
  );

  const quizAttempts: QuizAttempt[] = sortDesc(
    (bySub.quizAttempts || []).map(({ id, data }) => ({
      id,
      title: data.title,
      subject: data.subject,
      topic: data.topic,
      courseId: data.courseId,
      questions: data.questions || [],
      userAnswers: data.userAnswers || {},
      scorePercent: data.scorePercent ?? 0,
      correctCount: data.correctCount ?? 0,
      totalCount: data.totalCount ?? 1,
      durationSeconds: data.durationSeconds,
      weakTopics: data.weakTopics || [],
      completedAt: data.completedAt || tsToIso(data.createdAt),
    }))
  );

  const knowledgeGaps: KnowledgeGap[] = sortDesc(
    (bySub.knowledgeGaps || []).map(({ id, data }) => ({
      id,
      subject: data.subject,
      topic: data.topic,
      severity: data.severity || 'moderate',
      evidenceSource: data.evidenceSource || '',
      misconceptionSummary: data.misconceptionSummary || '',
      recommendedPrerequisite: data.recommendedPrerequisite || '',
      detectedAt: data.detectedAt || tsToIso(data.createdAt),
      resolvedAt: data.resolvedAt,
    }))
  );

  const flashcards: Flashcard[] = (bySub.flashcards || []).map(({ id, data }) => ({
    id,
    deck: data.deck,
    subject: data.subject,
    front: data.front,
    back: data.back,
    hint: data.hint,
    courseId: data.courseId,
    easeFactor: data.easeFactor ?? 2.5,
    intervalDays: data.intervalDays ?? 0,
    repetitions: data.repetitions ?? 0,
    lapses: data.lapses ?? 0,
    nextReviewAt: data.nextReviewAt || new Date().toISOString(),
    lastReviewedAt: data.lastReviewedAt,
  }));

  const notes: StudyNote[] = sortDesc(
    (bySub.notes || []).map(({ id, data }) => ({
      id,
      title: data.title,
      subject: data.subject,
      folder: data.folder,
      pinned: Boolean(data.pinned),
      favorite: Boolean(data.favorite),
      courseId: data.courseId,
      lessonId: data.lessonId,
      content: data.content || '',
      tags: data.tags || [],
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    }))
  );

  const documents: StudyDocument[] = sortDesc(
    (bySub.documents || []).map(({ id, data }) => ({
      id,
      title: data.title,
      fileName: data.fileName,
      subject: data.subject,
      rawText: data.rawText || '',
      charCount: data.charCount ?? 0,
      summary: data.summary || '',
      keyConcepts: data.keyConcepts || [],
      prerequisites: data.prerequisites || [],
      studyQuestions: data.studyQuestions || [],
      processingStatus: data.processingStatus || 'ready',
      uploadedAt: data.uploadedAt || tsToIso(data.createdAt),
    }))
  );

  const studyTasks: StudyTask[] = (bySub.studyTasks || []).map(({ id, data }) => ({
    id,
    title: data.title,
    subject: data.subject,
    courseId: data.courseId,
    scheduledDate: data.scheduledDate,
    durationMinutes: data.durationMinutes ?? 30,
    priority: data.priority || 'medium',
    completed: Boolean(data.completed),
    completedAt: data.completedAt,
    source: data.source || 'manual',
  }));

  const focusSessions: FocusSession[] = sortDesc(
    (bySub.focusSessions || []).map(({ id, data }) => ({
      id,
      subject: data.subject,
      taskTitle: data.taskTitle,
      plannedMinutes: data.plannedMinutes ?? 25,
      actualFocusedMinutes: data.actualFocusedMinutes ?? 0,
      startedAt: data.startedAt,
      endedAt: data.endedAt,
      status: data.status || 'completed',
    }))
  );

  const learningGoals: LearningGoal[] = sortDesc(
    (bySub.learningGoals || []).map(({ id, data }) => ({
      id,
      title: data.title,
      subject: data.subject,
      metric: data.metric || 'minutes_weekly',
      targetValue: data.targetValue ?? 60,
      deadline: data.deadline,
      paused: Boolean(data.paused),
      createdAt: tsToIso(data.createdAt),
    }))
  );

  const libraryCollections: LibraryCollection[] = sortDesc(
    (bySub.libraryCollections || []).map(({ id, data }) => ({
      id,
      name: data.name,
      description: data.description,
      itemRefs: data.itemRefs || [],
      createdAt: tsToIso(data.createdAt),
    }))
  );

  const notifications: AppNotification[] = sortDesc(
    (bySub.notifications || []).map(({ id, data }) => ({
      id,
      title: data.title,
      message: data.message,
      category: data.category || 'account',
      read: Boolean(data.read),
      destinationTab: data.destinationTab,
      createdAt: tsToIso(data.createdAt),
    }))
  );

  const supportTickets: SupportTicket[] = sortDesc(
    (bySub.supportTickets || []).map(({ id, data }) => ({
      id,
      category: data.category || 'question',
      subject: data.subject,
      message: data.message,
      status: data.status || 'received',
      createdAt: tsToIso(data.createdAt),
    }))
  );

  const courseJobs: CourseGenerationJob[] = sortDesc(
    (bySub.courseJobs || []).map(({ id, data }) => ({
      id,
      topic: data.topic,
      objective: data.objective,
      desiredDepth: data.desiredDepth,
      status: data.status || 'completed',
      progressPercent: data.progressPercent ?? 0,
      stageLabel: data.stageLabel || '',
      courseId: data.courseId,
      courseTitle: data.courseTitle,
      totalLessons: data.totalLessons ?? 0,
      readyLessons: data.readyLessons ?? 0,
      error: data.error,
      modelUsed: data.modelUsed,
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    }))
  );

  const activityLog: ActivityEvent[] = sortDesc(
    (bySub.activityEvents || []).map(({ id, data }) => ({
      id,
      type: data.type,
      subject: data.subject,
      title: data.title,
      minutesSpent: data.minutesSpent ?? 0,
      score: data.score,
      timestamp: data.timestamp || tsToIso(data.createdAt),
    }))
  );

  const securityAuditLog: SecurityAuditEntry[] = sortDesc(
    (bySub.securityAudit || []).map(({ id, data }) => ({
      id,
      action: data.action,
      detail: data.detail,
      timestamp: data.timestamp || tsToIso(data.createdAt),
    }))
  );

  const contentReports: ContentReport[] = sortDesc(
    (bySub.contentReports || []).map(({ id, data }) => ({
      id,
      courseId: data.courseId,
      lessonId: data.lessonId,
      reason: data.reason,
      createdAt: tsToIso(data.createdAt),
    }))
  );

  const backups: CloudBackupRecord[] = sortDesc(
    (bySub.backups || []).map(({ id, data }) => ({
      id,
      label: data.label,
      checksum: data.checksum,
      recordCounts: data.recordCounts || {},
      totalRecords: data.totalRecords ?? 0,
      createdAt: tsToIso(data.createdAt),
    }))
  );

  const workspace: Partial<UserWorkspaceData> = {
    courses,
    customSubjects,
    lastLearningPosition: rootData.lastLearningPosition ?? null,
    courseJobs,
    learningPaths,
    tutorSessions,
    quizAttempts,
    knowledgeGaps,
    flashcards,
    notes,
    documents,
    studyTasks,
    focusSessions,
    learningGoals,
    savedResourceIds: Array.isArray(rootData.savedResourceIds) ? rootData.savedResourceIds : [],
    libraryCollections,
    notifications,
    notificationPreferences: rootData.notificationPreferences,
    supportTickets,
    securityAuditLog,
    dismissedRecommendationIds: Array.isArray(rootData.dismissedRecommendationIds)
      ? rootData.dismissedRecommendationIds
      : [],
    contentReports,
    aiUsage: rootData.aiUsage,
    activityLog,
  };

  const recordCounts: Record<string, number> = {};
  for (const name of subNames) {
    if (name !== 'backups') {
      recordCounts[name] = (bySub[name] || []).length;
    }
  }

  return {
    exists: true,
    syncVersion: typeof rootData.syncVersion === 'number' ? rootData.syncVersion : 1,
    profile,
    workspace,
    knownIds,
    backups,
    recordCounts,
  };
}

// ============================================================
// SAFE DIFF-BASED BATCHED SYNC ENGINE (QUOTA-EFFICIENT)
// ============================================================

interface SubcollectionSyncSpec<T extends { id: string }> {
  subName: string;
  extract: (ws: UserWorkspaceData) => T[];
  serialize: (uid: string, item: T, isCreate: boolean) => DocumentData;
  immutable?: boolean;
  skipUpdateIf?: (prev: T | undefined, next: T) => boolean;
}

const SUBCOLLECTION_SPECS: SubcollectionSyncSpec<{ id: string }>[] = [
  {
    subName: 'courses',
    extract: (ws) => ws.courses || [],
    serialize: (uid, item, isCreate) => serializeCourse(uid, item as Course, isCreate),
  },
  {
    subName: 'customSubjects',
    extract: (ws) => ws.customSubjects || [],
    serialize: (uid, item, isCreate) => serializeCustomSubject(uid, item as CustomSubject, isCreate),
  },
  {
    subName: 'learningPaths',
    extract: (ws) => ws.learningPaths || [],
    serialize: (uid, item, isCreate) => serializeLearningPath(uid, item as LearningPath, isCreate),
  },
  {
    subName: 'tutorSessions',
    extract: (ws) => ws.tutorSessions || [],
    serialize: (uid, item, isCreate) => serializeTutorSession(uid, item as TutorSession, isCreate),
  },
  {
    subName: 'quizAttempts',
    extract: (ws) => ws.quizAttempts || [],
    serialize: (uid, item) => serializeQuizAttempt(uid, item as QuizAttempt),
    immutable: true,
  },
  {
    subName: 'knowledgeGaps',
    extract: (ws) => ws.knowledgeGaps || [],
    serialize: (uid, item, isCreate) => serializeKnowledgeGap(uid, item as KnowledgeGap, isCreate),
  },
  {
    subName: 'flashcards',
    extract: (ws) => ws.flashcards || [],
    serialize: (uid, item, isCreate) => serializeFlashcard(uid, item as Flashcard, isCreate),
  },
  {
    subName: 'notes',
    extract: (ws) => ws.notes || [],
    serialize: (uid, item, isCreate) => serializeStudyNote(uid, item as StudyNote, isCreate),
  },
  {
    subName: 'documents',
    extract: (ws) => ws.documents || [],
    serialize: (uid, item) => serializeStudyDocument(uid, item as StudyDocument),
    immutable: true,
  },
  {
    subName: 'studyTasks',
    extract: (ws) => ws.studyTasks || [],
    serialize: (uid, item, isCreate) => serializeStudyTask(uid, item as StudyTask, isCreate),
  },
  {
    subName: 'focusSessions',
    extract: (ws) => ws.focusSessions || [],
    serialize: (uid, item) => serializeFocusSession(uid, item as FocusSession),
    immutable: true,
  },
  {
    subName: 'learningGoals',
    extract: (ws) => ws.learningGoals || [],
    serialize: (uid, item, isCreate) => serializeLearningGoal(uid, item as LearningGoal, isCreate),
  },
  {
    subName: 'libraryCollections',
    extract: (ws) => ws.libraryCollections || [],
    serialize: (uid, item, isCreate) =>
      serializeLibraryCollection(uid, item as LibraryCollection, isCreate),
  },
  {
    subName: 'notifications',
    extract: (ws) => ws.notifications || [],
    serialize: (uid, item, isCreate) => serializeNotification(uid, item as AppNotification, isCreate),
  },
  {
    subName: 'supportTickets',
    extract: (ws) => ws.supportTickets || [],
    serialize: (uid, item) => serializeSupportTicket(uid, item as SupportTicket),
    immutable: true,
  },
  {
    subName: 'courseJobs',
    extract: (ws) => ws.courseJobs || [],
    serialize: (uid, item, isCreate) =>
      serializeCourseJob(uid, item as CourseGenerationJob, isCreate),
    skipUpdateIf: (prev) => (prev as CourseGenerationJob | undefined)?.status === 'completed',
  },
  {
    subName: 'activityEvents',
    extract: (ws) => (ws.activityLog || []).slice(0, 250),
    serialize: (uid, item) => serializeActivityEvent(uid, item as ActivityEvent),
    immutable: true,
  },
  {
    subName: 'securityAudit',
    extract: (ws) => (ws.securityAuditLog || []).slice(0, 60),
    serialize: (uid, item) => serializeSecurityAudit(uid, item as SecurityAuditEntry),
    immutable: true,
  },
  {
    subName: 'contentReports',
    extract: (ws) => ws.contentReports || [],
    serialize: (uid, item) => serializeContentReport(uid, item as ContentReport),
    immutable: true,
  },
];

export interface SyncSessionTracker {
  uid: string;
  rootExists: boolean;
  syncVersion: number;
  knownIds: Record<string, Set<string>>;
  lastHashes: Record<string, Map<string, string>>;
  lastRootHash: string;
}

export function createSyncTracker(
  uid: string,
  loaded?: LoadedCloudState
): SyncSessionTracker {
  const knownIds: Record<string, Set<string>> = {};
  const lastHashes: Record<string, Map<string, string>> = {};
  for (const spec of SUBCOLLECTION_SPECS) {
    knownIds[spec.subName] = new Set(loaded?.knownIds?.[spec.subName] || []);
    lastHashes[spec.subName] = new Map();
  }
  return {
    uid,
    rootExists: Boolean(loaded?.exists),
    syncVersion: loaded?.syncVersion || 0,
    knownIds,
    lastHashes,
    lastRootHash: '',
  };
}

export function seedTrackerHashes(
  tracker: SyncSessionTracker,
  user: UserPublic,
  ws: UserWorkspaceData
): void {
  tracker.lastRootHash = JSON.stringify({
    profile: user.profile,
    lastLearningPosition: ws.lastLearningPosition,
    notificationPreferences: ws.notificationPreferences,
    aiUsage: ws.aiUsage,
    savedResourceIds: ws.savedResourceIds,
    dismissedRecommendationIds: ws.dismissedRecommendationIds,
  });
  for (const spec of SUBCOLLECTION_SPECS) {
    const map = tracker.lastHashes[spec.subName];
    map.clear();
    for (const item of spec.extract(ws)) {
      const id = sanitizeId(item.id, spec.subName.slice(0, 3));
      map.set(id, JSON.stringify(item));
    }
  }
}

export async function syncWorkspaceDiffToFirestore(
  tracker: SyncSessionTracker,
  user: UserPublic,
  ws: UserWorkspaceData,
  options: { forceFullSync?: boolean } = {}
): Promise<{ writtenOps: number; syncVersion: number }> {
  const fbUser = auth.currentUser;
  if (!isFirebaseConfigured || !fbUser || !fbUser.emailVerified || fbUser.uid !== tracker.uid) {
    return { writtenOps: 0, syncVersion: tracker.syncVersion };
  }

  const uid = tracker.uid;
  const rootRef = doc(db, 'users', uid);

  // 1. Ensure parent /users/{uid} exists BEFORE subcollection writes (Master Gate invariant)
  const rootSignature = JSON.stringify({
    profile: user.profile,
    lastLearningPosition: ws.lastLearningPosition,
    notificationPreferences: ws.notificationPreferences,
    aiUsage: ws.aiUsage,
    savedResourceIds: ws.savedResourceIds,
    dismissedRecommendationIds: ws.dismissedRecommendationIds,
  });

  type BatchOp =
    | { kind: 'set'; path: string; subName: string; id: string; data: DocumentData }
    | { kind: 'update'; path: string; subName: string; id: string; data: DocumentData }
    | { kind: 'delete'; path: string; subName: string; id: string };

  const ops: BatchOp[] = [];
  const nextItemHashes: Record<string, Map<string, string>> = {};

  for (const spec of SUBCOLLECTION_SPECS) {
    const known = tracker.knownIds[spec.subName] || (tracker.knownIds[spec.subName] = new Set());
    const prevHashMap = tracker.lastHashes[spec.subName] || new Map<string, string>();
    const currentHashMap = new Map<string, string>();
    const items = spec.extract(ws);
    const seenIds = new Set<string>();

    for (const item of items) {
      const id = sanitizeId(item.id, spec.subName.slice(0, 3));
      seenIds.add(id);
      const serializedSig = JSON.stringify(item);
      currentHashMap.set(id, serializedSig);

      const alreadyInCloud = known.has(id);
      const prevSig = prevHashMap.get(id);

      if (!alreadyInCloud) {
        ops.push({
          kind: 'set',
          path: `users/${uid}/${spec.subName}/${id}`,
          subName: spec.subName,
          id,
          data: spec.serialize(uid, item, true),
        });
      } else if (!spec.immutable && (options.forceFullSync || prevSig !== serializedSig)) {
        if (spec.skipUpdateIf && prevSig) {
          try {
            const prevObj = JSON.parse(prevSig);
            if (spec.skipUpdateIf(prevObj, item)) continue;
          } catch {
            // Proceed safely
          }
        }
        ops.push({
          kind: 'update',
          path: `users/${uid}/${spec.subName}/${id}`,
          subName: spec.subName,
          id,
          data: spec.serialize(uid, item, false),
        });
      }
    }

    // Delete items that were explicitly removed by the user
    for (const existingId of known) {
      if (!seenIds.has(existingId)) {
        ops.push({
          kind: 'delete',
          path: `users/${uid}/${spec.subName}/${existingId}`,
          subName: spec.subName,
          id: existingId,
        });
      }
    }

    nextItemHashes[spec.subName] = currentHashMap;
  }

  const rootChanged = !tracker.rootExists || options.forceFullSync || rootSignature !== tracker.lastRootHash;
  if (!rootChanged && ops.length === 0) {
    return { writtenOps: 0, syncVersion: tracker.syncVersion };
  }

  const nextSyncVersion = tracker.syncVersion + 1;

  // Create or update root document first so parentUserExists(uid) holds for all subcollection batches.
  // Also check remote syncVersion before writing so concurrent multi-device edits are detected cleanly.
  let remoteVersionAtWrite = tracker.syncVersion;
  try {
    const snap = await getDoc(rootRef);
    if (!snap.exists()) {
      await setDoc(rootRef, serializeUserProfileDoc(uid, user, ws, nextSyncVersion, true));
      tracker.rootExists = true;
    } else {
      const remoteData = snap.data();
      remoteVersionAtWrite =
        typeof remoteData.syncVersion === 'number' ? remoteData.syncVersion : tracker.syncVersion;
      if (!tracker.rootExists) {
        await updateDoc(
          rootRef,
          serializeUserProfileDoc(uid, user, ws, Math.max(nextSyncVersion, remoteVersionAtWrite + 1), false)
        );
        tracker.rootExists = true;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  // If another device advanced syncVersion concurrently, never execute blind deletes that could
  // erase records newly created on the other device — keep creates/updates and advance version monotonically.
  const concurrentDeviceDetected =
    !options.forceFullSync && remoteVersionAtWrite > tracker.syncVersion;
  const safeOps = concurrentDeviceDetected ? ops.filter((op) => op.kind !== 'delete') : ops;
  const finalSyncVersion = Math.max(nextSyncVersion, remoteVersionAtWrite + 1);

  // Execute subcollection mutations in safe batches of <= 350 operations
  const CHUNK_SIZE = 350;
  for (let i = 0; i < safeOps.length; i += CHUNK_SIZE) {
    const chunk = safeOps.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, 'users', uid, op.subName, op.id);
      if (op.kind === 'set') {
        batch.set(ref, op.data);
      } else if (op.kind === 'update') {
        batch.update(ref, op.data);
      } else {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        if (op.kind === 'set') tracker.knownIds[op.subName].add(op.id);
        if (op.kind === 'delete') tracker.knownIds[op.subName].delete(op.id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunk[0]?.path || `users/${uid}`);
    }
  }

  // Update root profile + bump syncVersion so other devices receive a single real-time push
  if (tracker.rootExists && (rootChanged || safeOps.length > 0)) {
    try {
      await updateDoc(rootRef, serializeUserProfileDoc(uid, user, ws, finalSyncVersion, false));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  }

  tracker.syncVersion = finalSyncVersion;
  tracker.lastRootHash = rootSignature;
  for (const [subName, map] of Object.entries(nextItemHashes)) {
    tracker.lastHashes[subName] = map;
  }

  return { writtenOps: safeOps.length + 1, syncVersion: finalSyncVersion };
}

// ============================================================
// REAL-TIME MULTI-DEVICE SYNC LISTENER (1 DOC LISTENER PER USER)
// ============================================================

export function subscribeToMultiDeviceSync(
  uid: string,
  getLocalSyncVersion: () => number,
  onRemoteVersionAdvanced: (remoteVersion: number) => void
): () => void {
  if (!isFirebaseConfigured || !auth.currentUser || auth.currentUser.uid !== uid) {
    return () => undefined;
  }
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  return onSnapshot(
    ref,
    (snapshot) => {
      if (!snapshot.exists()) return;
      // Ignore local pending writes so we never echo-loop our own commits
      if (snapshot.metadata.hasPendingWrites) return;
      const data = snapshot.data();
      const remoteVersion = typeof data.syncVersion === 'number' ? data.syncVersion : 0;
      if (remoteVersion > getLocalSyncVersion()) {
        onRemoteVersionAdvanced(remoteVersion);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

// ============================================================
// CLOUD BACKUP CHECKPOINT & ACCOUNT CLOUD DELETION
// ============================================================

export async function createCloudBackupCheckpoint(
  uid: string,
  user: UserPublic,
  ws: UserWorkspaceData,
  label = 'Manual verified backup'
): Promise<CloudBackupRecord> {
  const fbUser = auth.currentUser;
  if (!isFirebaseConfigured || !fbUser || !fbUser.emailVerified || fbUser.uid !== uid) {
    throw new Error('Verify your Firebase account email to save cloud backup checkpoints.');
  }

  const { recordCounts, totalRecords } = computeRecordCounts(ws);
  const checksum = await computeWorkspaceChecksum(user.profile, ws);
  const backupId = `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/backups/${backupId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'backups', backupId), {
      ownerId: uid,
      label: clampStr(label, 120) || 'Backup checkpoint',
      checksum,
      recordCounts,
      totalRecords,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id: backupId,
    label: clampStr(label, 120) || 'Backup checkpoint',
    checksum,
    recordCounts,
    totalRecords,
    createdAt: new Date().toISOString(),
  };
}

export async function deleteAllUserCloudDataFromFirestore(uid: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!isFirebaseConfigured || !fbUser || !fbUser.emailVerified || fbUser.uid !== uid) {
    return;
  }

  const allSubs = [
    ...Object.keys(SUBCOLLECTION_LIMITS),
    'teachingSessions',
    'progressReports',
  ];

  for (const sub of allSubs) {
    const path = `users/${uid}/${sub}`;
    try {
      const q = query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(500));
      const snap = await getDocs(q);
      if (snap.empty) continue;
      const batch = writeBatch(db);
      for (const docSnap of snap.docs) {
        batch.delete(docSnap.ref);
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}

// ============================================================
// SAFE CLOUD + LEGACY MERGE (ZERO DATA LOSS DURING MIGRATION)
// ============================================================

export { mergeEntityListsById };

function mergeById<T extends TimestampedEntity>(
  cloudItems: T[],
  serverItems: T[]
): { merged: T[]; serverOnlyCount: number } {
  return mergeEntityListsById(cloudItems, serverItems);
}

export function mergeCloudAndServerWorkspace(
  cloud: LoadedCloudState,
  serverUser: UserPublic,
  serverWorkspace: UserWorkspaceData
): {
  mergedProfile: LearnerProfile;
  mergedWorkspace: UserWorkspaceData;
  hasRecordsToSyncUp: boolean;
} {
  if (!cloud.exists) {
    return {
      mergedProfile: serverUser.profile,
      mergedWorkspace: serverWorkspace,
      hasRecordsToSyncUp: true,
    };
  }

  const cp = cloud.profile || {};
  const sp = serverUser.profile;

  // Prefer completed onboarding/assessment and richer topic mastery across cloud & server
  const cloudMastery = cp.knowledgeProfile?.topicMastery || [];
  const serverMastery = sp.knowledgeProfile?.topicMastery || [];
  const masteryMap = new Map<string, typeof cloudMastery[number]>();
  for (const m of cloudMastery) masteryMap.set(`${m.subject.toLowerCase()}::${m.topic.toLowerCase()}`, m);
  let serverOnlyCount = 0;
  for (const m of serverMastery) {
    const key = `${m.subject.toLowerCase()}::${m.topic.toLowerCase()}`;
    const ex = masteryMap.get(key);
    if (!ex || (m.lastUpdated && ex.lastUpdated && m.lastUpdated > ex.lastUpdated)) {
      masteryMap.set(key, m);
      if (!ex) serverOnlyCount += 1;
    }
  }

  const mergedProfile: LearnerProfile = {
    ...sp,
    ...cp,
    fullName: cp.fullName || sp.fullName,
    onboardingCompleted: Boolean(cp.onboardingCompleted || sp.onboardingCompleted),
    assessmentCompleted: Boolean(cp.assessmentCompleted || sp.assessmentCompleted),
    interests: (cp.interests && cp.interests.length > 0 ? cp.interests : sp.interests) || [],
    goals: (cp.goals && cp.goals.length > 0 ? cp.goals : sp.goals) || [],
    studiedSubjects:
      (cp.studiedSubjects && cp.studiedSubjects.length > 0
        ? cp.studiedSubjects
        : sp.studiedSubjects) || [],
    examGoals: (cp.examGoals && cp.examGoals.length > 0 ? cp.examGoals : sp.examGoals) || [],
    knowledgeProfile: {
      topicMastery: Array.from(masteryMap.values()),
      recommendedPaths:
        cp.knowledgeProfile?.recommendedPaths?.length
          ? cp.knowledgeProfile.recommendedPaths
          : sp.knowledgeProfile.recommendedPaths,
      summary: cp.knowledgeProfile?.summary || sp.knowledgeProfile.summary,
      lastAssessedAt: cp.knowledgeProfile?.lastAssessedAt || sp.knowledgeProfile.lastAssessedAt,
    },
  };

  const cw = cloud.workspace;
  const sw = serverWorkspace;

  const courses = mergeById(cw.courses || [], sw.courses || []);
  const customSubjects = mergeById(cw.customSubjects || [], sw.customSubjects || []);
  const learningPaths = mergeById(cw.learningPaths || [], sw.learningPaths || []);
  const tutorSessions = mergeById(cw.tutorSessions || [], sw.tutorSessions || []);
  const quizAttempts = mergeById(cw.quizAttempts || [], sw.quizAttempts || []);
  const knowledgeGaps = mergeById(cw.knowledgeGaps || [], sw.knowledgeGaps || []);
  const flashcards = mergeById(cw.flashcards || [], sw.flashcards || []);
  const notes = mergeById(cw.notes || [], sw.notes || []);
  const documents = mergeById(cw.documents || [], sw.documents || []);
  const studyTasks = mergeById(cw.studyTasks || [], sw.studyTasks || []);
  const focusSessions = mergeById(cw.focusSessions || [], sw.focusSessions || []);
  const learningGoals = mergeById(cw.learningGoals || [], sw.learningGoals || []);
  const libraryCollections = mergeById(cw.libraryCollections || [], sw.libraryCollections || []);
  const notifications = mergeById(cw.notifications || [], sw.notifications || []);
  const supportTickets = mergeById(cw.supportTickets || [], sw.supportTickets || []);
  const courseJobs = mergeById(cw.courseJobs || [], sw.courseJobs || []);
  const activityLog = mergeById(cw.activityLog || [], sw.activityLog || []);
  const securityAuditLog = mergeById(cw.securityAuditLog || [], sw.securityAuditLog || []);
  const contentReports = mergeById(cw.contentReports || [], sw.contentReports || []);

  serverOnlyCount +=
    courses.serverOnlyCount +
    customSubjects.serverOnlyCount +
    learningPaths.serverOnlyCount +
    tutorSessions.serverOnlyCount +
    quizAttempts.serverOnlyCount +
    knowledgeGaps.serverOnlyCount +
    flashcards.serverOnlyCount +
    notes.serverOnlyCount +
    documents.serverOnlyCount +
    studyTasks.serverOnlyCount +
    focusSessions.serverOnlyCount +
    learningGoals.serverOnlyCount +
    libraryCollections.serverOnlyCount +
    notifications.serverOnlyCount +
    supportTickets.serverOnlyCount +
    courseJobs.serverOnlyCount +
    activityLog.serverOnlyCount +
    securityAuditLog.serverOnlyCount +
    contentReports.serverOnlyCount;

  const mergedSavedResources = Array.from(
    new Set([...(cw.savedResourceIds || []), ...(sw.savedResourceIds || [])])
  );
  const mergedDismissed = Array.from(
    new Set([...(cw.dismissedRecommendationIds || []), ...(sw.dismissedRecommendationIds || [])])
  );

  const mergedWorkspace: UserWorkspaceData = {
    ...sw,
    ...cw,
    courses: courses.merged,
    customSubjects: customSubjects.merged,
    lastLearningPosition: cw.lastLearningPosition || sw.lastLearningPosition || null,
    courseJobs: courseJobs.merged,
    learningPaths: learningPaths.merged,
    tutorSessions: tutorSessions.merged,
    quizAttempts: quizAttempts.merged,
    knowledgeGaps: knowledgeGaps.merged,
    flashcards: flashcards.merged,
    notes: notes.merged,
    documents: documents.merged,
    studyTasks: studyTasks.merged,
    focusSessions: focusSessions.merged,
    learningGoals: learningGoals.merged,
    savedResourceIds: mergedSavedResources,
    libraryCollections: libraryCollections.merged,
    notifications: notifications.merged,
    notificationPreferences: cw.notificationPreferences || sw.notificationPreferences,
    supportTickets: supportTickets.merged,
    securityAuditLog: securityAuditLog.merged,
    dismissedRecommendationIds: mergedDismissed,
    contentReports: contentReports.merged,
    aiUsage:
      (cw.aiUsage?.totalRequests || 0) >= (sw.aiUsage?.totalRequests || 0)
        ? cw.aiUsage || sw.aiUsage
        : sw.aiUsage || cw.aiUsage,
    activityLog: activityLog.merged,
  };

  return {
    mergedProfile,
    mergedWorkspace,
    hasRecordsToSyncUp: serverOnlyCount > 0,
  };
}
