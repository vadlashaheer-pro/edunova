import crypto from 'crypto';
import type { Course, CourseGenerationJob, LearnerProfile } from '../shared/types.ts';
import {
  AiAbortError,
  formatGeminiError,
  generateLessonContent,
  planPersonalizedCourse,
  type CoursePlanInput,
} from './gemini.ts';
import {
  incrementAiUsageWithQuotas,
  validateAndRepairCourseQuality,
} from './intelligence.ts';
import { store } from './store.ts';

const JOB_OVERALL_TIMEOUT_MS = 180_000; // 3-minute hard watchdog per background job
const MAX_STAGE_RETRIES = 2;

const ACTIVE_JOB_STATUSES = new Set<CourseGenerationJob['status']>([
  'queued',
  'planning',
  'generating_opening_lesson',
  'enriching_lessons',
]);

// Active AbortControllers keyed by jobId so users can cancel cleanly mid-flight
const activeJobControllers = new Map<string, { userId: string; controller: AbortController }>();

/**
 * Aborts all active background jobs owned by a user (e.g., on account deletion).
 */
export function cancelAllJobsForUser(userId: string): void {
  for (const [jobId, entry] of activeJobControllers.entries()) {
    if (entry.userId === userId) {
      entry.controller.abort();
      activeJobControllers.delete(jobId);
    }
  }
}

/**
 * Transitions any active course-generation jobs for a single user that have no live
 * in-memory AbortController (e.g. after a server restart or cloud hydration into a cold instance)
 * safely into a resumable `failed` state while preserving saved curriculum and ready lessons.
 */
export function recoverUserInterruptedJobs(userId: string): number {
  let recoveredCount = 0;
  const now = new Date().toISOString();
  try {
    const ws = store.getWorkspace(userId);
    const jobs = ws.courseJobs || [];
    const hasStuck = jobs.some(
      (j) => ACTIVE_JOB_STATUSES.has(j.status) && !activeJobControllers.has(j.id)
    );
    if (!hasStuck) return 0;

    store.updateWorkspace(userId, (curr) => ({
      ...curr,
      courseJobs: (curr.courseJobs || []).map((j) => {
        if (!ACTIVE_JOB_STATUSES.has(j.status) || activeJobControllers.has(j.id)) {
          return j;
        }
        recoveredCount += 1;
        return {
          ...j,
          status: 'failed' as const,
          error:
            'Course generation was interrupted by a server restart. Your saved progress was preserved.',
          stageLabel: j.courseId
            ? 'Interrupted after syllabus save — click Resume to finish opening lessons'
            : 'Interrupted during planning — click Resume to restart safely',
          updatedAt: now,
        };
      }),
    }));
  } catch {
    // Ignore individual user recovery errors cleanly
  }
  return recoveredCount;
}

/**
 * Startup crash-recovery pass: finds any jobs left in active states after an unexpected
 * server restart/deploy and safely transitions them to a resumable `failed` state
 * while preserving any saved syllabus and already-generated lessons.
 */
export function recoverInterruptedJobs(): number {
  let recoveredCount = 0;
  for (const userId of store.getAllUserIds()) {
    recoveredCount += recoverUserInterruptedJobs(userId);
  }
  return recoveredCount;
}

function countCourseLessons(course: Course): { total: number; ready: number } {
  let total = 0;
  let ready = 0;
  for (const mod of course.modules) {
    for (const ch of mod.chapters) {
      for (const les of ch.lessons) {
        total += 1;
        if (les.contentStatus === 'ready') ready += 1;
      }
    }
  }
  return { total, ready };
}

function findNextPendingLesson(course: Course): {
  moduleTitle: string;
  chapterTitle: string;
  lesson: Course['modules'][0]['chapters'][0]['lessons'][0];
} | null {
  for (const mod of course.modules) {
    for (const ch of mod.chapters) {
      for (const les of ch.lessons) {
        if (les.contentStatus !== 'ready') {
          return { moduleTitle: mod.title, chapterTitle: ch.title, lesson: les };
        }
      }
    }
  }
  return null;
}

function updateJobRecord(
  userId: string,
  jobId: string,
  patch: Partial<CourseGenerationJob>
): CourseGenerationJob | null {
  if (!store.getPublicUser(userId)) return null;
  let updated: CourseGenerationJob | null = null;
  store.updateWorkspace(userId, (ws) => {
    const jobs = ws.courseJobs || [];
    const nextJobs = jobs.map((j) => {
      if (j.id !== jobId) return j;
      updated = { ...j, ...patch, updatedAt: new Date().toISOString() };
      return updated;
    });
    return { ...ws, courseJobs: nextJobs };
  });
  return updated;
}

async function runStageWithRetry<T>(
  fn: () => Promise<T>,
  signal: AbortSignal,
  maxAttempts = MAX_STAGE_RETRIES
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) throw new AiAbortError();
    try {
      return await fn();
    } catch (err) {
      if (err instanceof AiAbortError || signal.aborted) throw err;
      lastErr = err;
      const formatted = formatGeminiError(err);
      if (!formatted.retryable || attempt === maxAttempts) {
        throw err;
      }
      const backoffMs = 800 * attempt;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        }, backoffMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new AiAbortError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
      });
    }
  }
  throw lastErr;
}

/**
 * Starts a non-blocking, incremental, resumable course generation job in the background.
 * Includes duplicate-job prevention: if an identical topic job is already active for this
 * user, returns that existing active job rather than duplicating Gemini API spend.
 */
export function enqueueCourseGenerationJob(
  userId: string,
  input: CoursePlanInput
): CourseGenerationJob {
  const normalizedTopic = input.topic.trim().toLowerCase();
  const ws = store.getWorkspace(userId);
  const existingActive = (ws.courseJobs || []).find(
    (j) =>
      ACTIVE_JOB_STATUSES.has(j.status) &&
      j.topic.trim().toLowerCase() === normalizedTopic &&
      activeJobControllers.has(j.id)
  );
  if (existingActive) {
    return existingActive;
  }

  const now = new Date().toISOString();
  const job: CourseGenerationJob = {
    id: `job_${crypto.randomBytes(6).toString('hex')}`,
    topic: input.topic.trim(),
    objective: input.objective,
    desiredDepth: input.desiredDepth,
    availableStudyTime: input.availableStudyTime,
    deadline: input.deadline,
    preferredLanguage: input.preferredLanguage,
    status: 'queued',
    progressPercent: 5,
    stageLabel: 'Queued for curriculum planning',
    totalLessons: 0,
    readyLessons: 0,
    createdAt: now,
    updatedAt: now,
  };

  store.updateWorkspace(userId, (curr) => ({
    ...curr,
    courseJobs: [job, ...(curr.courseJobs || [])].slice(0, 15),
  }));

  setImmediate(() => {
    void runCourseJob(userId, job.id);
  });

  return job;
}

/**
 * Cancels an in-flight background job immediately while preserving any saved syllabus/lessons.
 */
export function cancelCourseGenerationJob(
  userId: string,
  jobId: string
): CourseGenerationJob | null {
  const ws = store.getWorkspace(userId);
  const job = (ws.courseJobs || []).find((j) => j.id === jobId);
  if (!job) return null;

  const entry = activeJobControllers.get(jobId);
  if (entry) {
    entry.controller.abort();
    activeJobControllers.delete(jobId);
  }

  return updateJobRecord(userId, jobId, {
    status: 'cancelled',
    stageLabel: job.courseId
      ? 'Cancelled — saved curriculum and ready lessons were preserved'
      : 'Generation cancelled',
  });
}

/**
 * Resumes a failed or cancelled job from its last completed stage (skips curriculum planning
 * if the course structure is already persisted in the user workspace).
 */
export function resumeCourseGenerationJob(
  userId: string,
  jobId: string
): CourseGenerationJob | null {
  const ws = store.getWorkspace(userId);
  const job = (ws.courseJobs || []).find((j) => j.id === jobId);
  if (!job) return null;
  if (job.status === 'completed') return job;
  if (activeJobControllers.has(jobId)) return job;

  const resumed = updateJobRecord(userId, jobId, {
    status: 'queued',
    error: undefined,
    stageLabel: job.courseId
      ? 'Resuming lesson generation for saved curriculum'
      : 'Resuming curriculum planning',
  });

  setImmediate(() => {
    void runCourseJob(userId, jobId);
  });

  return resumed;
}

async function runCourseJob(userId: string, jobId: string): Promise<void> {
  const controller = new AbortController();
  activeJobControllers.set(jobId, { userId, controller });
  const { signal } = controller;

  let timedOut = false;
  const watchdogTimer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, JOB_OVERALL_TIMEOUT_MS);

  const getUserAndJob = (): { profile: LearnerProfile; job: CourseGenerationJob } | null => {
    const user = store.getPublicUser(userId);
    if (!user) return null;
    const ws = store.getWorkspace(userId);
    const job = (ws.courseJobs || []).find((j) => j.id === jobId);
    if (!job) return null;
    return { profile: user.profile, job };
  };

  try {
    const ctx = getUserAndJob();
    if (!ctx) return;

    let courseId = ctx.job.courseId;
    let currentCourse: Course | undefined;

    if (courseId) {
      currentCourse = store.getWorkspace(userId).courses.find((c) => c.id === courseId);
    }

    // STAGE 1: Plan curriculum (skipped cleanly on resume if already created)
    if (!currentCourse) {
      updateJobRecord(userId, jobId, {
        status: 'planning',
        progressPercent: 18,
        stageLabel: 'Designing prerequisites & course syllabus',
      });

      const { courseData, modelUsed, aiMs } = await runStageWithRetry(
        () =>
          planPersonalizedCourse(
            {
              topic: ctx.job.topic,
              objective: ctx.job.objective,
              desiredDepth: ctx.job.desiredDepth,
              availableStudyTime: ctx.job.availableStudyTime,
              deadline: ctx.job.deadline,
              preferredLanguage: ctx.job.preferredLanguage,
            },
            ctx.profile,
            signal
          ),
        signal
      );

      if (signal.aborted || !store.getPublicUser(userId)) throw new AiAbortError();

      const now = new Date().toISOString();
      const rawCourse: Course = {
        ...courseData,
        id: `crs_${crypto.randomBytes(8).toString('hex')}`,
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now,
      };
      const { course: createdCourse } = validateAndRepairCourseQuality(rawCourse);
      courseId = createdCourse.id;
      currentCourse = createdCourse;
      const counts = countCourseLessons(createdCourse);

      if (!store.getPublicUser(userId)) return;
      store.updateWorkspace(userId, (ws) => ({
        ...ws,
        courses: [createdCourse, ...ws.courses],
        aiUsage: incrementAiUsageWithQuotas(ws.aiUsage, 'coursePlans', now),
        activityLog: [
          {
            id: `act_${crypto.randomBytes(6).toString('hex')}`,
            type: 'course_generated' as const,
            subject: createdCourse.subject,
            title: `Generated course: ${createdCourse.title}`,
            minutesSpent: 2,
            timestamp: now,
          },
          ...ws.activityLog,
        ].slice(0, 250),
        courseJobs: (ws.courseJobs || []).map((j) =>
          j.id === jobId
            ? {
                ...j,
                status: 'generating_opening_lesson' as const,
                progressPercent: 48,
                stageLabel: 'Syllabus ready! Generating opening lesson…',
                courseId: createdCourse.id,
                courseTitle: createdCourse.title,
                totalLessons: counts.total,
                readyLessons: counts.ready,
                modelUsed,
                planMs: aiMs,
                updatedAt: now,
              }
            : j
        ),
      }));
    }

    // STAGE 2 & 3: Generate Lesson 1 immediately, pre-warm Lesson 2 in background
    const targetWarmCount = 2;

    for (let step = 0; step < targetWarmCount; step++) {
      if (signal.aborted) throw new AiAbortError();
      const latestCtx = getUserAndJob();
      if (!latestCtx) return;

      const freshCourse = store.getWorkspace(userId).courses.find((c) => c.id === courseId);
      if (!freshCourse) break;

      const countsBefore = countCourseLessons(freshCourse);
      if (countsBefore.ready >= targetWarmCount) break;

      const pending = findNextPendingLesson(freshCourse);
      if (!pending) break;

      const isOpening = countsBefore.ready === 0;
      updateJobRecord(userId, jobId, {
        status: isOpening ? 'generating_opening_lesson' : 'enriching_lessons',
        progressPercent: isOpening ? 62 : 86,
        stageLabel: isOpening
          ? `Generating Lesson 1: ${pending.lesson.title}`
          : `Pre-warming next lesson in background: ${pending.lesson.title}`,
        totalLessons: countsBefore.total,
        readyLessons: countsBefore.ready,
      });

      const { content, aiMs } = await runStageWithRetry(
        () =>
          generateLessonContent(
            freshCourse,
            pending.moduleTitle,
            pending.chapterTitle,
            pending.lesson,
            latestCtx.profile,
            signal
          ),
        signal
      );

      if (signal.aborted || !store.getPublicUser(userId)) throw new AiAbortError();

      const now = new Date().toISOString();
      store.updateWorkspace(userId, (ws) => {
        let nextReadyCount = countsBefore.ready + 1;
        const nextCourses = ws.courses.map((c) => {
          if (c.id !== courseId) return c;
          const nextModules = c.modules.map((m) => ({
            ...m,
            chapters: m.chapters.map((ch) => ({
              ...ch,
              lessons: ch.lessons.map((l) =>
                l.id === pending.lesson.id
                  ? { ...l, content, contentStatus: 'ready' as const }
                  : l
              ),
            })),
          }));
          const updatedCourse = {
            ...c,
            modules: nextModules,
            generationState: 'completed' as const,
            updatedAt: now,
          };
          nextReadyCount = countCourseLessons(updatedCourse).ready;
          return updatedCourse;
        });

        const allowCourseNotif = ws.notificationPreferences?.courseUpdates !== false;
        const notifications =
          isOpening && freshCourse && allowCourseNotif
            ? [
                {
                  id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
                  title: 'New AI Course Ready',
                  message: `"${freshCourse.title}" is ready to study with Lesson 1 prepared.`,
                  category: 'milestone' as const,
                  destinationTab: 'courses',
                  read: false,
                  createdAt: now,
                },
                ...(ws.notifications || []),
              ].slice(0, 50)
            : ws.notifications || [];

        return {
          ...ws,
          courses: nextCourses,
          notifications,
          aiUsage: incrementAiUsageWithQuotas(ws.aiUsage, 'lessonsGenerated', now),
          courseJobs: (ws.courseJobs || []).map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  readyLessons: nextReadyCount,
                  openingLessonMs: isOpening ? aiMs : j.openingLessonMs,
                  progressPercent: isOpening ? 82 : 100,
                  stageLabel: isOpening
                    ? 'Lesson 1 ready! Pre-warming Lesson 2 in background…'
                    : 'Course ready with opening lessons prepared',
                  updatedAt: now,
                }
              : j
          ),
        };
      });
    }

    if (!store.getPublicUser(userId)) return;
    const finalCourse = courseId
      ? store.getWorkspace(userId).courses.find((c) => c.id === courseId)
      : undefined;
    const finalCounts = finalCourse
      ? countCourseLessons(finalCourse)
      : { total: 0, ready: 0 };

    updateJobRecord(userId, jobId, {
      status: 'completed',
      progressPercent: 100,
      stageLabel: `Ready to learn (${finalCounts.ready} of ${finalCounts.total} lessons pre-generated)`,
      totalLessons: finalCounts.total,
      readyLessons: finalCounts.ready,
    });
  } catch (err) {
    if (timedOut) {
      updateJobRecord(userId, jobId, {
        status: 'failed',
        error: 'Background course generation exceeded its time limit. Saved progress was preserved.',
        stageLabel: 'Timed out — click Resume to continue from your last saved stage',
      });
    } else if (err instanceof AiAbortError || signal.aborted) {
      updateJobRecord(userId, jobId, {
        status: 'cancelled',
        stageLabel: 'Cancelled — saved progress preserved',
      });
    } else {
      const msg = formatGeminiError(err, 'Background course generation failed.').message;
      updateJobRecord(userId, jobId, {
        status: 'failed',
        error: msg,
        stageLabel: 'Generation paused due to an error — click Resume to continue',
      });
    }
  } finally {
    clearTimeout(watchdogTimer);
    activeJobControllers.delete(jobId);
  }
}
