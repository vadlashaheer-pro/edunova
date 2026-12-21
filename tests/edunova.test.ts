import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  buildWeeklyProgressSeries,
  calculateLearningStreak,
  calculateNextSm2Review,
  checkDailyMonthlyAiQuota,
  checkUserAiRateLimit,
  incrementAiUsageWithQuotas,
  retrieveRelevantDocumentChunks,
  validateAndRepairCourseQuality,
} from '../server/intelligence.ts';
import {
  buildCompactTutorContents,
  FAST_MODEL,
  formatGeminiError,
  REASONING_MODEL,
  selectTutorTier,
  summarizeProfileCompact,
} from '../server/gemini.ts';
import type {
  ActivityEvent,
  Course,
  CustomSubject,
  KnowledgeGraphData,
  LearnerProfile,
  LessonTeachingState,
  ProgressReportData,
  TutorMessage,
} from '../shared/types.ts';
import { validateEmailStrict } from '../shared/validation.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

async function apiJson<T = unknown>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data: data as T };
}

// ============================================================
// 1. DETERMINISTIC INTELLIGENCE ENGINE UNIT TESTS
// ============================================================

describe('Deterministic Intelligence Engine (Unit Tests)', () => {
  test('SM-2 spaced repetition handles again, good, hard, and easy ratings accurately', () => {
    const fixedNow = Date.UTC(2026, 11, 14, 12, 0, 0);

    // First review with "good" -> reps 1, interval 1 day
    const step1 = calculateNextSm2Review(
      { easeFactor: 2.5, intervalDays: 0, repetitions: 0, lapses: 0 },
      'good',
      fixedNow
    );
    assert.equal(step1.repetitions, 1);
    assert.equal(step1.intervalDays, 1);
    assert.equal(step1.lapses, 0);
    assert.ok(step1.easeFactor >= 1.3);

    // Second review with "good" -> reps 2, interval 6 days
    const step2 = calculateNextSm2Review(step1, 'good', fixedNow);
    assert.equal(step2.repetitions, 2);
    assert.equal(step2.intervalDays, 6);

    // Third review with "good" -> reps 3, interval round(6 * ef)
    const step3 = calculateNextSm2Review(step2, 'good', fixedNow);
    assert.equal(step3.repetitions, 3);
    assert.equal(step3.intervalDays, Math.round(6 * step2.easeFactor));

    // Easy review produces a longer interval than good at same state
    const easyStep = calculateNextSm2Review(step2, 'easy', fixedNow);
    assert.ok(easyStep.intervalDays > step3.intervalDays);
    assert.ok(easyStep.easeFactor >= step2.easeFactor);

    // Failed recall ("again") resets repetitions to 0, increments lapses, sets interval = 1
    const failed = calculateNextSm2Review(step3, 'again', fixedNow);
    assert.equal(failed.repetitions, 0);
    assert.equal(failed.intervalDays, 1);
    assert.equal(failed.lapses, 1);
    assert.ok(failed.easeFactor >= 1.3);
  });

  test('Learning streak counts consecutive UTC days, preserves yesterday streak, and resets on gap', () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const nowMs = Date.UTC(2026, 11, 14, 15, 0, 0);

    const mkEvt = (daysAgo: number, minutesSpent: number): ActivityEvent => ({
      id: `evt_${daysAgo}_${minutesSpent}`,
      type: 'focus_completed',
      subject: 'Physics',
      title: 'Study block',
      minutesSpent,
      timestamp: new Date(nowMs - daysAgo * dayMs).toISOString(),
    });

    // Active today, yesterday, and 2 days ago -> 3-day streak
    const active = calculateLearningStreak(
      [mkEvt(0, 20), mkEvt(0, 15), mkEvt(1, 30), mkEvt(2, 25), mkEvt(5, 10)],
      nowMs
    );
    assert.equal(active.currentStreakDays, 3);
    assert.equal(active.todayMinutes, 35);
    assert.equal(active.activeDaysLast7, 4);

    // Active yesterday and 2 days ago (not yet today) -> streak preserved at 2
    const yesterdayOnly = calculateLearningStreak([mkEvt(1, 25), mkEvt(2, 20)], nowMs);
    assert.equal(yesterdayOnly.currentStreakDays, 2);
    assert.equal(yesterdayOnly.todayMinutes, 0);

    // Last activity 2 days ago -> streak broken (0)
    const broken = calculateLearningStreak([mkEvt(2, 40), mkEvt(3, 40)], nowMs);
    assert.equal(broken.currentStreakDays, 0);
  });

  test('Weekly progress series returns 7 chronological days with accurate minutes, lessons, and targets', () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const nowMs = Date.UTC(2026, 11, 14, 18, 0, 0);
    const events: ActivityEvent[] = [
      {
        id: 'e1',
        type: 'lesson_completed',
        subject: 'Math',
        title: 'Limits',
        minutesSpent: 25,
        timestamp: new Date(nowMs).toISOString(),
      },
      {
        id: 'e2',
        type: 'focus_completed',
        subject: 'Math',
        title: 'Practice',
        minutesSpent: 20,
        timestamp: new Date(nowMs).toISOString(),
      },
      {
        id: 'e3',
        type: 'lesson_completed',
        subject: 'CS',
        title: 'Recursion',
        minutesSpent: 30,
        timestamp: new Date(nowMs - 2 * dayMs).toISOString(),
      },
    ];

    const series = buildWeeklyProgressSeries(events, 45, nowMs);
    assert.equal(series.length, 7);
    assert.ok(series.every((d) => d.target === 45));
    assert.equal(series[6].minutes, 45);
    assert.equal(series[6].lessons, 1);
    assert.equal(series[4].minutes, 30);
    assert.equal(series[4].lessons, 1);
    assert.equal(series[5].minutes, 0);
  });

  test('Document retriever ranks relevant sections highest and restores ascending section reading order', () => {
    const docText = [
      'Section one covers classical Newtonian kinematics, velocity vectors, and projectile motion under constant gravitational acceleration.',
      'Section two explains cellular respiration, glycolysis in the cytoplasm, the citric acid cycle, and oxidative phosphorylation producing ATP.',
      'Section three details the Krebs cycle enzymes, NADH electron transport chain gradients, and mitochondrial ATP synthase mechanics.',
      'Section four reviews macroeconomic fiscal policy, monetary transmission mechanisms, central bank interest rates, and inflation targeting.',
      'Section five discusses compiler lexical analysis, abstract syntax trees, and deterministic finite automata.',
    ].join('\n\n');

    const retrieved = retrieveRelevantDocumentChunks(
      docText,
      'How do glycolysis and mitochondrial ATP synthase produce energy?',
      2,
      140
    );

    assert.equal(retrieved.length, 2);
    // Ascending section reading order preserved
    assert.ok(retrieved[0].sectionIndex < retrieved[1].sectionIndex);
    // Both biology/ATP sections should be selected
    const combined = retrieved.map((c) => c.text).join(' ');
    assert.match(combined, /glycolysis/i);
    assert.match(combined, /ATP synthase/i);
  });

  test('Per-user AI sliding window rate limiter enforces cap and computes positive retryAfterSeconds', () => {
    const userKey = `rate_test_${Date.now()}`;
    const baseMs = 1_700_000_000_000;

    for (let i = 0; i < 3; i++) {
      const check = checkUserAiRateLimit(userKey, 3, baseMs + i * 1000);
      assert.equal(check.allowed, true);
      assert.equal(check.retryAfterSeconds, 0);
    }

    const blocked = checkUserAiRateLimit(userKey, 3, baseMs + 5000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 50 && blocked.retryAfterSeconds <= 60);

    // After 61 seconds window clears
    const recovered = checkUserAiRateLimit(userKey, 3, baseMs + 61_000);
    assert.equal(recovered.allowed, true);
  });

  test('AI context optimizer filters mastery by subject and compresses long tutor history safely', () => {
    const nowIso = new Date().toISOString();
    const profile: LearnerProfile = {
      fullName: 'Ada Tester',
      ageRange: '18-24',
      country: 'United States',
      educationSystem: 'University',
      educationBackground: 'undergraduate',
      currentStageLabel: 'CS Undergrad',
      preferredLanguage: 'English',
      dailyMinutes: 45,
      interests: ['Algorithms', 'Physics', 'Calculus', 'Biology', 'Economics', 'History'],
      goals: ['Master Mechanics'],
      onboardingCompleted: true,
      assessmentCompleted: true,
      knowledgeProfile: {
        recommendedPaths: ['Classical Mechanics'],
        summary: 'Strong algebra, developing thermodynamics',
        lastAssessedAt: nowIso,
        topicMastery: [
          {
            subject: 'History',
            topic: 'Roman Republic',
            score: 90,
            evidenceCount: 3,
            status: 'strong',
            source: 'measured',
            lastUpdated: nowIso,
            identifiedPrerequisites: [],
          },
          {
            subject: 'Physics',
            topic: 'Kinematics',
            score: 65,
            evidenceCount: 2,
            status: 'developing',
            source: 'measured',
            lastUpdated: nowIso,
            identifiedPrerequisites: [],
          },
          {
            subject: 'Physics',
            topic: 'Thermodynamics',
            score: 48,
            evidenceCount: 2,
            status: 'needs_practice',
            source: 'measured',
            lastUpdated: nowIso,
            identifiedPrerequisites: ['Energy conservation'],
          },
          {
            subject: 'Biology',
            topic: 'Mitosis',
            score: 80,
            evidenceCount: 2,
            status: 'strong',
            source: 'measured',
            lastUpdated: nowIso,
            identifiedPrerequisites: [],
          },
        ],
      },
    };

    const physicsCtx = summarizeProfileCompact(profile, 'Physics');
    assert.match(physicsCtx, /Kinematics:65%/);
    assert.match(physicsCtx, /Thermodynamics:48%/);
    assert.doesNotMatch(physicsCtx, /Roman Republic/);
    assert.ok(physicsCtx.length < 220, `Expected compact context <220 chars, got ${physicsCtx.length}`);

    // Long conversation (>6 messages) compresses older turns into recap and alternates user/model
    const messages: TutorMessage[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `m_${idx}`,
      role: idx % 2 === 0 ? 'user' : 'assistant',
      content: idx === 9 ? 'x'.repeat(2000) : `Turn ${idx} explanation about entropy and heat engines.`,
      createdAt: new Date().toISOString(),
    }));
    const contents = buildCompactTutorContents(messages);
    assert.equal(contents[0].role, 'user');
    assert.match(contents[0].parts[0].text, /Earlier session context:/);
    // Strict alternating user/model roles
    for (let i = 1; i < contents.length; i++) {
      assert.notEqual(contents[i].role, contents[i - 1].role);
    }
    // Verbatim cap enforced on huge turns
    const lastTurnText = contents[contents.length - 1].parts[0].text;
    assert.ok(lastTurnText.length <= 1405);

    // Model tier routing
    assert.equal(selectTutorTier('adaptive', 'Explain Newton second law briefly'), 'fast');
    assert.equal(selectTutorTier('socratic', 'Guide me through derivatives'), 'fast');
    assert.equal(selectTutorTier('deep_dive', 'Derive Euler-Lagrange equation'), 'reasoning');
    assert.equal(selectTutorTier('code_mentor', 'Review this binary search'), 'reasoning');
    assert.equal(
      selectTutorTier('adaptive', `Please provide a rigorous derivation and formal theorem proof. ${'a'.repeat(500)}`),
      'reasoning'
    );

    // Structured error formatter unwraps raw @google/genai JSON errors cleanly
    const err503 = formatGeminiError(
      new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}')
    );
    assert.equal(err503.status, 503);
    assert.equal(err503.retryable, true);
    assert.doesNotMatch(err503.message, /\{/);
    assert.match(err503.message, /high demand/i);

    const err403 = formatGeminiError(
      new Error('{"error":{"code":403,"message":"API_KEY_INVALID","status":"PERMISSION_DENIED"}}')
    );
    assert.equal(err403.status, 503);
    assert.equal(err403.retryable, false);
    assert.match(err403.message, /GEMINI_API_KEY/i);
  });

  test('Course Quality Validation Gate deduplicates titles, repairs sparse metadata, and scores curriculum depth', () => {
    const now = new Date().toISOString();
    const rawCourse: Course = {
      id: 'crs_unit_1',
      title: 'Linear Algebra Foundations',
      subject: 'Mathematics',
      description: 'Short',
      type: 'ai_generated',
      learningObjectives: ['Understand vectors'],
      prerequisites: [{ topic: 'Basic Algebra', status: 'met', rationale: 'Needed for linear systems' }],
      estimatedTotalHours: 6,
      completionCriteria: 'Complete all lessons and checks',
      generationState: 'completed',
      personalizationNote: 'Calibrated for high school',
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: now,
      modules: [
        {
          id: 'm1',
          title: 'Module 1: Vectors',
          description: 'Vector fundamentals',
          chapters: [
            {
              id: 'c1',
              title: 'Chapter 1',
              description: 'Basics',
              lessons: [
                {
                  id: 'l1',
                  title: 'Vector Operations',
                  objective: 'Add and scale geometric vectors accurately.',
                  estimatedMinutes: 15,
                  difficulty: 'foundational',
                  completed: false,
                  contentStatus: 'pending',
                },
                {
                  id: 'l2',
                  title: 'Vector Operations', // intentional duplicate
                  objective: 'Short',
                  estimatedMinutes: 20,
                  difficulty: 'intermediate',
                  completed: false,
                  contentStatus: 'pending',
                },
              ],
            },
          ],
        },
        {
          id: 'm2',
          title: 'Module 2: Matrices',
          description: 'Linear transformations',
          chapters: [
            {
              id: 'c2',
              title: 'Chapter 2',
              description: 'Matrix operations',
              lessons: [
                {
                  id: 'l3',
                  title: 'Matrix Multiplication',
                  objective: 'Compute matrix products and interpret transformations.',
                  estimatedMinutes: 20,
                  difficulty: 'intermediate',
                  completed: false,
                  contentStatus: 'pending',
                },
                {
                  id: 'l4',
                  title: 'Determinants & Inverses',
                  objective: 'Evaluate invertibility using determinants and row reduction.',
                  estimatedMinutes: 25,
                  difficulty: 'advanced',
                  completed: false,
                  contentStatus: 'pending',
                },
              ],
            },
          ],
        },
      ],
    };

    const { course, report } = validateAndRepairCourseQuality(rawCourse);
    assert.equal(report.passed, true);
    assert.equal(report.score, 100);
    assert.ok(report.repairedIssues.length >= 3);
    assert.ok(course.learningObjectives.length >= 3);
    assert.ok(course.description.length >= 30);
    const titles = course.modules.flatMap((m) => m.chapters.flatMap((c) => c.lessons.map((l) => l.title)));
    assert.equal(new Set(titles).size, 4);
    assert.ok(titles.includes('Vector Operations (Part 2)'));
  });

  test('Daily and Monthly AI quota tracker increments, enforces caps, and resets on new UTC day/month', () => {
    const day1 = Date.UTC(2026, 11, 14, 10, 0, 0);
    const day2 = Date.UTC(2026, 11, 15, 10, 0, 0);
    let usage = incrementAiUsageWithQuotas(undefined, 'tutorRequests', new Date(day1).toISOString());
    assert.equal(usage.dailyCount, 1);
    assert.equal(usage.monthlyCount, 1);

    // Simulate reaching daily limit
    usage = { ...usage, dailyCount: 150, dailyLimit: 150 };
    const blockedDay1 = checkDailyMonthlyAiQuota(usage, day1);
    assert.equal(blockedDay1.allowed, false);
    assert.match(blockedDay1.reason || '', /Daily AI learning quota/i);

    // Next UTC day resets dailyCount cleanly while preserving monthlyCount
    const allowedDay2 = checkDailyMonthlyAiQuota(usage, day2);
    assert.equal(allowedDay2.allowed, true);
    assert.equal(allowedDay2.dailyCount, 0);
    assert.equal(allowedDay2.monthlyCount, 1);
  });
});

// ============================================================
// 2. LIVE HTTP INTEGRATION & CROSS-USER SECURITY ISOLATION TESTS
// ============================================================

describe('Live HTTP API Integration & Cross-User Security Isolation', () => {
  test('Public endpoints, full authenticated workflows, validation, cross-user isolation, and real account deletion', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const emailA = `qa_user_a_${suffix}@edunova.test`;
    const emailB = `qa_user_b_${suffix}@edunova.test`;
    const password = 'StrongPassword!2026';

    let tokenA = '';
    let tokenB = '';

    try {
      // 0. Preview loads with HTTP 200 even behind external Cloud Run / AI Studio proxy Host headers
      const proxyPreview = await fetch(`${BASE_URL}/`, {
        headers: { Host: 'ais-dev-preview.asia-northeast1.run.app' },
      });
      const proxyHtml = await proxyPreview.text();
      assert.equal(proxyPreview.status, 200);
      assert.match(proxyHtml, /<div id="root"><\/div>/);

      // 1. Public Health & Catalog
      const health = await apiJson<{
        ok: boolean;
        geminiConfigured: boolean;
        firebaseConfigured: boolean;
        modelPolicy?: { fastModel: string; reasoningModel: string; fallbackEnabled: boolean };
      }>('/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.data.ok, true);
      assert.equal(health.data.firebaseConfigured, true);
      assert.equal(health.data.modelPolicy?.fastModel, FAST_MODEL);
      assert.equal(health.data.modelPolicy?.reasoningModel, REASONING_MODEL);
      assert.equal(health.data.modelPolicy?.fallbackEnabled, true);

      const catalog = await apiJson<{
        categories: string[];
        curatedCourses: { id: string }[];
        resources: { id: string; url: string }[];
      }>('/api/catalog');
      assert.equal(catalog.status, 200);
      assert.equal(catalog.data.categories.length, 20);
      assert.ok(catalog.data.curatedCourses.length >= 4);
      assert.ok(catalog.data.resources.length >= 8);

      // 2. Unauthenticated access rejected with 401
      for (const protectedPath of ['/api/auth/me', '/api/intelligence/summary']) {
        const res = await apiJson(protectedPath);
        assert.equal(res.status, 401, `Expected 401 on unauthenticated ${protectedPath}`);
      }
      const unauthNote = await apiJson('/api/notes', {
        method: 'POST',
        body: { title: 'Test', content: 'Body' },
      });
      assert.equal(unauthNote.status, 401);

      // 3. Input validation on registration
      const badReg = await apiJson('/api/auth/register', {
        method: 'POST',
        body: { fullName: 'A', email: 'not-an-email', password: 'short' },
      });
      assert.equal(badReg.status, 400);

      // 4. Register User A
      const regA = await apiJson<{ token: string; user: { id: string; email: string } }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: { fullName: 'Alice QA Learner', email: emailA, password },
        }
      );
      assert.equal(regA.status, 201);
      assert.ok(regA.data.token.length > 20);
      tokenA = regA.data.token;

      // 5. User A creates a note, pins it, and validates empty note rejection
      const badNote = await apiJson('/api/notes', {
        method: 'POST',
        token: tokenA,
        body: { title: '', content: '' },
      });
      assert.equal(badNote.status, 400);

      const createdNote = await apiJson<{ note: { id: string; title: string } }>('/api/notes', {
        method: 'POST',
        token: tokenA,
        body: {
          title: 'Thermodynamics Entropy Notes',
          subject: 'Physics',
          content: 'Entropy measures the number of accessible microstates in a thermodynamic system.',
          tags: ['physics', 'entropy'],
        },
      });
      assert.equal(createdNote.status, 201);
      const noteIdA = createdNote.data.note.id;

      const pinnedNote = await apiJson<{ workspace: { notes: { id: string; pinned?: boolean }[] } }>(
        `/api/notes/${noteIdA}/meta`,
        {
          method: 'PATCH',
          token: tokenA,
          body: { pinned: true, favorite: true },
        }
      );
      assert.equal(pinnedNote.status, 200);
      assert.equal(pinnedNote.data.workspace.notes.find((n) => n.id === noteIdA)?.pinned, true);

      // 6. User A imports CSV flashcards & reviews a card with SM-2
      const badCsv = await apiJson('/api/flashcards/import-csv', {
        method: 'POST',
        token: tokenA,
        body: { csvText: 'Front,Back\nOnlyOneColumn', deck: 'Test', subject: 'Physics' },
      });
      assert.equal(badCsv.status, 400);

      const csvRes = await apiJson<{
        importedCount: number;
        workspace: { flashcards: { id: string; front: string; repetitions: number; intervalDays: number }[] };
      }>('/api/flashcards/import-csv', {
        method: 'POST',
        token: tokenA,
        body: {
          deck: 'Physics Core',
          subject: 'Physics',
          csvText:
            'Front,Back,Hint\n"Second Law of Thermodynamics","Total entropy of an isolated system never decreases","Think arrow of time"\n"Boltzmann Constant","1.380649e-23 J/K","Links temp and energy"',
        },
      });
      assert.equal(csvRes.status, 201);
      assert.equal(csvRes.data.importedCount, 2);
      const cardIdA = csvRes.data.workspace.flashcards[0].id;

      const reviewRes = await apiJson<{
        workspace: { flashcards: { id: string; repetitions: number; intervalDays: number }[] };
      }>(`/api/flashcards/${cardIdA}/review`, {
        method: 'POST',
        token: tokenA,
        body: { rating: 'good' },
      });
      assert.equal(reviewRes.status, 200);
      const reviewedCard = reviewRes.data.workspace.flashcards.find((c) => c.id === cardIdA);
      assert.equal(reviewedCard?.repetitions, 1);
      assert.equal(reviewedCard?.intervalDays, 1);

      // 7. User A logs a Focus Mode session
      const focusRes = await apiJson<{ session: { id: string; actualFocusedMinutes: number } }>(
        '/api/focus/sessions',
        {
          method: 'POST',
          token: tokenA,
          body: {
            subject: 'Physics',
            taskTitle: 'Derive Carnot Efficiency',
            plannedMinutes: 25,
            actualFocusedMinutes: 25,
            status: 'completed',
          },
        }
      );
      assert.equal(focusRes.status, 201);
      assert.equal(focusRes.data.session.actualFocusedMinutes, 25);

      // 8. User A creates a Personal Learning Goal & Library Collection & Saves Verified Resource
      const goalRes = await apiJson<{ goal: { id: string; paused: boolean } }>('/api/goals', {
        method: 'POST',
        token: tokenA,
        body: {
          title: 'Study 180 minutes weekly',
          subject: 'Physics',
          metric: 'minutes_weekly',
          targetValue: 180,
        },
      });
      assert.equal(goalRes.status, 201);
      const goalIdA = goalRes.data.goal.id;

      const colRes = await apiJson<{ collection: { id: string; name: string } }>(
        '/api/library/collections',
        {
          method: 'POST',
          token: tokenA,
          body: { name: 'Midterm Prep Pack', description: 'Key physics notes and resources' },
        }
      );
      assert.equal(colRes.status, 201);
      const colIdA = colRes.data.collection.id;

      const validResourceId = catalog.data.resources[0].id;
      const saveRes = await apiJson<{ saved: boolean }>(
        `/api/resources/${validResourceId}/toggle-save`,
        { method: 'POST', token: tokenA }
      );
      assert.equal(saveRes.status, 200);
      assert.equal(saveRes.data.saved, true);

      const badResource = await apiJson('/api/resources/nonexistent_id/toggle-save', {
        method: 'POST',
        token: tokenA,
      });
      assert.equal(badResource.status, 404);

      // 9. Verify real computed intelligence summary (streak >= 1, todayMinutes >= 25)
      const intelRes = await apiJson<{
        streak: { currentStreakDays: number; todayMinutes: number };
        weeklyProgress: { minutes: number }[];
        recommendations: { id: string }[];
      }>('/api/intelligence/summary', { token: tokenA });
      assert.equal(intelRes.status, 200);
      assert.ok(intelRes.data.streak.currentStreakDays >= 1);
      assert.ok(intelRes.data.streak.todayMinutes >= 25);
      assert.equal(intelRes.data.weeklyProgress.length, 7);

      // 10. CROSS-USER SECURITY ISOLATION: Register User B and verify complete isolation
      const regB = await apiJson<{ token: string; user: { id: string } }>('/api/auth/register', {
        method: 'POST',
        body: { fullName: 'Bob Isolation Tester', email: emailB, password },
      });
      assert.equal(regB.status, 201);
      tokenB = regB.data.token;

      const meB = await apiJson<{
        workspace: {
          notes: unknown[];
          learningGoals: unknown[];
          libraryCollections: unknown[];
          focusSessions: unknown[];
        };
      }>('/api/auth/me', { token: tokenB });
      assert.equal(meB.status, 200);
      assert.equal(meB.data.workspace.notes.length, 0);
      assert.equal(meB.data.workspace.learningGoals.length, 0);
      assert.equal(meB.data.workspace.libraryCollections.length, 0);
      assert.equal(meB.data.workspace.focusSessions.length, 0);

      // User B attempting to modify User A's note, goal, and collection must be rejected (404)
      const crossNote = await apiJson(`/api/notes/${noteIdA}/meta`, {
        method: 'PATCH',
        token: tokenB,
        body: { pinned: false },
      });
      assert.equal(crossNote.status, 404);

      const crossGoal = await apiJson(`/api/goals/${goalIdA}`, {
        method: 'PATCH',
        token: tokenB,
        body: { paused: true },
      });
      assert.equal(crossGoal.status, 404);

      const crossCol = await apiJson(`/api/library/collections/${colIdA}`, {
        method: 'PATCH',
        token: tokenB,
        body: { name: 'Hijacked Collection' },
      });
      assert.equal(crossCol.status, 404);

      // 10b. Background Course Job returns 202 immediately, supports cross-user isolation, and cancels cleanly
      const startJobRes = await apiJson<{ job: { id: string; status: string } }>('/api/ai/courses/jobs', {
        method: 'POST',
        token: tokenA,
        body: {
          topic: 'Intro to Classical Mechanics',
          level: 'beginner',
          depth: 'concise',
        },
      });
      assert.equal(startJobRes.status, 202);
      const jobIdA = startJobRes.data.job.id;
      assert.ok(jobIdA.startsWith('job_'));

      // User B cannot view or cancel User A's background course job
      const crossJobView = await apiJson(`/api/ai/courses/jobs/${jobIdA}`, { token: tokenB });
      assert.equal(crossJobView.status, 404);
      const crossJobCancel = await apiJson(`/api/ai/courses/jobs/${jobIdA}/cancel`, {
        method: 'POST',
        token: tokenB,
      });
      assert.equal(crossJobCancel.status, 404);

      // User A cancels the background job cleanly
      const cancelJobRes = await apiJson<{ job: { id: string; status: string } }>(
        `/api/ai/courses/jobs/${jobIdA}/cancel`,
        { method: 'POST', token: tokenA }
      );
      assert.equal(cancelJobRes.status, 200);
      assert.ok(['cancelled', 'completed'].includes(cancelJobRes.data.job.status));

      // Confirm User A's records are untouched
      const meA = await apiJson<{
        workspace: {
          notes: { id: string; pinned?: boolean }[];
          learningGoals: { id: string; paused: boolean }[];
          libraryCollections: { id: string; name: string }[];
        };
      }>('/api/auth/me', { token: tokenA });
      assert.equal(meA.status, 200);
      assert.equal(meA.data.workspace.notes.find((n) => n.id === noteIdA)?.pinned, true);
      assert.equal(meA.data.workspace.learningGoals.find((g) => g.id === goalIdA)?.paused, false);
      assert.equal(
        meA.data.workspace.libraryCollections.find((c) => c.id === colIdA)?.name,
        'Midterm Prep Pack'
      );

      // 11. REAL ACCOUNT DELETION & TOKEN REVOCATION
      const delA = await apiJson<{ ok: boolean }>('/api/auth/account', {
        method: 'DELETE',
        token: tokenA,
      });
      assert.equal(delA.status, 200);
      assert.equal(delA.data.ok, true);

      // Token A must immediately be rejected
      const afterDelMe = await apiJson('/api/auth/me', { token: tokenA });
      assert.equal(afterDelMe.status, 401);
      tokenA = '';

      // Login with deleted credentials must fail with 401
      const afterDelLogin = await apiJson('/api/auth/login', {
        method: 'POST',
        body: { email: emailA, password },
      });
      assert.equal(afterDelLogin.status, 401);
    } finally {
      // Ensure zero leftover test accounts in local persistence store
      if (tokenA) {
        await apiJson('/api/auth/account', { method: 'DELETE', token: tokenA }).catch(() => {});
      }
      if (tokenB) {
        await apiJson('/api/auth/account', { method: 'DELETE', token: tokenB }).catch(() => {});
      }
    }
  });

  test('HttpOnly cookie session persists across refreshes, enforces CSRF protection, revokes on logout, and restores original profile on re-login', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `persist_${suffix}@edunova.test`;
    const password = 'StrongPassword!2026';
    let cleanupToken = '';

    try {
      // 1. Register over simulated HTTPS proxy and verify HttpOnly; Secure; SameSite=None; Partitioned cookie
      const regRes = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-Proto': 'https',
        },
        body: JSON.stringify({ fullName: 'Persistent Learner', email, password }),
      });
      assert.equal(regRes.status, 201);
      const setCookie = regRes.headers.get('set-cookie') || '';
      assert.match(setCookie, /edunova_session=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /Secure/i);
      assert.match(setCookie, /SameSite=None/i);
      assert.match(setCookie, /Partitioned/i);
      assert.match(setCookie, /Max-Age=2592000/i);

      const cookiePair = setCookie.split(';')[0];
      const regData = (await regRes.json()) as { token: string; user: { id: string } };
      cleanupToken = regData.token;
      const originalUserId = regData.user.id;

      // 2. Simulate full page refresh / second tab: NO Authorization header, ONLY HttpOnly cookie
      const refreshMe = await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(refreshMe.status, 200);
      const meJson = (await refreshMe.json()) as { user: { id: string; email: string } };
      assert.equal(meJson.user.id, originalUserId);
      assert.equal(meJson.user.email, email);

      // 3. CSRF protection: cookie-only mutation WITHOUT X-Requested-With or same-origin Origin must be rejected (403)
      const csrfBlocked = await fetch(`${BASE_URL}/api/notes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          Origin: 'https://evil.example.com',
        },
        body: JSON.stringify({ title: 'CSRF Test', content: 'Should fail' }),
      });
      assert.equal(csrfBlocked.status, 403);

      // 4. Legitimate cookie mutation WITH X-Requested-With: EduNova succeeds and persists data
      const noteCreated = await fetch(`${BASE_URL}/api/notes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          'X-Requested-With': 'EduNova',
        },
        body: JSON.stringify({
          title: 'Persisted Study Note',
          subject: 'Calculus',
          content: 'Fundamental Theorem of Calculus links differentiation and integration.',
        }),
      });
      assert.equal(noteCreated.status, 201);

      // 5. Explicit sign-out revokes session and clears cookie
      const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: cookiePair,
          'X-Requested-With': 'EduNova',
        },
      });
      assert.equal(logoutRes.status, 200);
      assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/i);

      // Reusing revoked cookie must immediately return 401
      const afterLogoutMe = await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(afterLogoutMe.status, 401);

      // 6. Sign back in -> same user ID & original note restored (no duplicate account)
      const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(loginRes.status, 200);
      const loginCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
      const loginData = (await loginRes.json()) as { token: string; user: { id: string } };
      cleanupToken = loginData.token;
      assert.equal(loginData.user.id, originalUserId);

      const restoredMe = await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { Cookie: loginCookie },
      });
      assert.equal(restoredMe.status, 200);
      const restoredData = (await restoredMe.json()) as { workspace: { notes: { title: string }[] } };
      assert.ok(restoredData.workspace.notes.some((n) => n.title === 'Persisted Study Note'));
    } finally {
      if (cleanupToken) {
        await apiJson('/api/auth/account', { method: 'DELETE', token: cleanupToken }).catch(() => {});
      }
    }
  });

  test('Strict email validation, class-aware profile, Custom Subjects, AI Teacher step-by-step, 6-state evidence mastery, multi-select quiz grading, and Weekly/Monthly reports', async () => {
    // 1. Unit checks for strict email validation
    for (const bad of [
      'not-an-email',
      'a@b.c',
      'test@test.test',
      'user..name@gmail.com',
      'user@123.456',
      'a@b.co',
      'has space@gmail.com',
    ]) {
      assert.equal(validateEmailStrict(bad).valid, false, `Expected invalid email: ${bad}`);
    }
    assert.equal(validateEmailStrict('student.name@university.edu').valid, true);

    // Live HTTP rejection on /api/auth/register & /api/auth/forgot-password
    for (const bad of ['a@b.c', 'test@test.test', 'user..name@gmail.com']) {
      const r = await apiJson('/api/auth/register', {
        method: 'POST',
        body: { fullName: 'Bad Email', email: bad, password: 'StrongPassword!2026' },
      });
      assert.equal(r.status, 400, `Expected 400 for register with ${bad}`);
    }

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const emailA = `teacher_qa_a_${suffix}@edunova.test`;
    const emailB = `teacher_qa_b_${suffix}@edunova.test`;
    const password = 'StrongPassword!2026';
    let tokenA = '';
    let tokenB = '';

    try {
      // Register User A & User B
      const regA = await apiJson<{ token: string }>('/api/auth/register', {
        method: 'POST',
        body: { fullName: 'Priya Adaptive Learner', email: emailA, password },
      });
      assert.equal(regA.status, 201);
      tokenA = regA.data.token;

      const regB = await apiJson<{ token: string }>('/api/auth/register', {
        method: 'POST',
        body: { fullName: 'Other Learner', email: emailB, password },
      });
      assert.equal(regB.status, 201);
      tokenB = regB.data.token;

      // 2. Class-aware profile persists across reload
      const profRes = await apiJson<{ user: { profile: LearnerProfile } }>('/api/profile', {
        method: 'PUT',
        token: tokenA,
        body: {
          classOrGrade: 'Grade 11',
          institutionType: 'school',
          educationSystem: 'IB Diploma',
          educationBackground: 'high_school',
          currentStageLabel: 'Grade 11 IB',
          examGoals: ['IB Physics HL'],
          interests: ['Physics', 'Algorithms'],
          dailyMinutes: 45,
          onboardingCompleted: true,
        },
      });
      assert.equal(profRes.status, 200);
      assert.equal(profRes.data.user.profile.classOrGrade, 'Grade 11');
      assert.equal(profRes.data.user.profile.institutionType, 'school');
      assert.equal(profRes.data.user.profile.educationSystem, 'IB Diploma');

      // 3. Custom Subject Intelligence CRUD + Live Gemini Analysis + Cross-user isolation
      const createSubj = await apiJson<{ subject: CustomSubject }>('/api/subjects', {
        method: 'POST',
        token: tokenA,
        body: {
          name: 'Astrophysics',
          description: 'Stellar evolution and orbital mechanics for Grade 11',
        },
      });
      assert.equal(createSubj.status, 201);
      const subjId = createSubj.data.subject.id;
      assert.equal(createSubj.data.subject.name, 'Astrophysics');
      assert.ok(createSubj.data.subject.topics.length >= 4, 'Expected structured custom subject topics');

      // User B cannot rename/archive User A's custom subject
      const crossPatch = await apiJson(`/api/subjects/${subjId}`, {
        method: 'PATCH',
        token: tokenB,
        body: { name: 'Hijacked Subject' },
      });
      assert.equal(crossPatch.status, 404);

      // User A renames & archives, then restores
      const patchSubj = await apiJson<{ subject: CustomSubject }>(`/api/subjects/${subjId}`, {
        method: 'PATCH',
        token: tokenA,
        body: { name: 'Modern Astrophysics', status: 'archived' },
      });
      assert.equal(patchSubj.status, 200);
      assert.equal(patchSubj.data.subject.name, 'Modern Astrophysics');
      assert.equal(patchSubj.data.subject.status, 'archived');

      await apiJson(`/api/subjects/${subjId}`, {
        method: 'PATCH',
        token: tokenA,
        body: { status: 'active' },
      });

      // 4. Enroll in a curated course to test Step-by-Step AI Teacher + 6-state evidence mastery
      const catalog = await apiJson<{ curatedCourses: { id: string }[] }>('/api/catalog');
      const enrollRes = await apiJson<{
        course: {
          id: string;
          subject: string;
          modules: { chapters: { lessons: { id: string; title: string }[] }[] }[];
        };
      }>('/api/courses/enroll-curated', {
        method: 'POST',
        token: tokenA,
        body: { catalogId: catalog.data.curatedCourses[0].id },
      });
      assert.equal(enrollRes.status, 201);
      const courseId = enrollRes.data.course.id;
      const lessons = enrollRes.data.course.modules.flatMap((m) =>
        m.chapters.flatMap((ch) => ch.lessons)
      );
      const lesson0 = lessons[0];
      const lesson1 = lessons[1] || lessons[0];

      // 4a. EVIDENCE-BASED MASTERY INVARIANT: Marking lesson completed WITHOUT assessment -> 'learning' (NOT 'proficient' or 'mastered')
      const compRes = await apiJson<{
        user: { profile: LearnerProfile };
      }>(`/api/courses/${courseId}/lessons/${lesson1.id}/complete`, {
        method: 'POST',
        token: tokenA,
        body: { completed: true },
      });
      assert.equal(compRes.status, 200);
      const lesson1Mastery = compRes.data.user.profile.knowledgeProfile.topicMastery.find(
        (t) => t.topic.toLowerCase() === lesson1.title.toLowerCase()
      );
      assert.ok(lesson1Mastery, 'Expected topic mastery row created on lesson engagement');
      assert.equal(
        lesson1Mastery.status,
        'learning',
        `Completing a lesson without assessment must stay 'learning', got '${lesson1Mastery.status}'`
      );

      // 4b. Step-by-step AI Teacher: generate Step 0, evaluate answer, trigger live control, verify resume position
      const stepRes = await apiJson<{
        step: { stepIndex: number; title: string; explanation: string };
        teachingState: LessonTeachingState;
      }>(`/api/ai/courses/${courseId}/lessons/${lesson0.id}/teacher/step`, {
        method: 'POST',
        token: tokenA,
        body: { stepIndex: 0 },
      });
      assert.equal(stepRes.status, 200);
      assert.equal(stepRes.data.step.stepIndex, 0);
      assert.ok(stepRes.data.step.explanation.length > 20);

      const ansRes = await apiJson<{
        feedback: { score: number; feedback: string };
        teachingState: LessonTeachingState;
      }>(`/api/ai/courses/${courseId}/lessons/${lesson0.id}/teacher/answer`, {
        method: 'POST',
        token: tokenA,
        body: {
          stepIndex: 0,
          studentAnswer:
            'Force equals mass times acceleration, so net force changes velocity over time.',
        },
      });
      assert.equal(ansRes.status, 200);
      assert.equal(typeof ansRes.data.feedback.score, 'number');
      assert.ok(ansRes.data.feedback.feedback.length > 10);

      const ctrlRes = await apiJson<{ reply: string; teachingState: LessonTeachingState }>(
        `/api/ai/courses/${courseId}/lessons/${lesson0.id}/teacher/interact`,
        {
          method: 'POST',
          token: tokenA,
          body: { stepIndex: 0, action: 'explain_differently' },
        }
      );
      assert.equal(ctrlRes.status, 200);
      assert.ok(ctrlRes.data.reply.length > 15);
      assert.ok(ctrlRes.data.teachingState.interruptions.length >= 1);

      // Verify lastLearningPosition persists across /api/auth/me
      const mePos = await apiJson<{
        workspace: { lastLearningPosition?: { courseId: string; lessonId: string; stepIndex: number } };
      }>('/api/auth/me', { token: tokenA });
      assert.equal(mePos.status, 200);
      assert.equal(mePos.data.workspace.lastLearningPosition?.courseId, courseId);
      assert.equal(mePos.data.workspace.lastLearningPosition?.lessonId, lesson0.id);
      assert.equal(mePos.data.workspace.lastLearningPosition?.stepIndex, 0);

      // 5. 7-Stage Adaptive Assessment Question
      const adaptQ = await apiJson<{
        question: { difficulty: number; stageLabel?: string; prompt: string };
      }>('/api/ai/assessment/next', {
        method: 'POST',
        token: tokenA,
        body: { history: [], targetSubject: 'Physics' },
      });
      assert.equal(adaptQ.status, 200);
      assert.ok(adaptQ.data.question.difficulty >= 1 && adaptQ.data.question.difficulty <= 7);
      assert.ok(adaptQ.data.question.prompt.length > 10);

      // 6. Multi-select quiz grading + progression to 'mastered' after repeated verified high scores
      const quizPayload = {
        title: 'Kinematics Verification Quiz',
        subject: 'Physics',
        topic: 'Vector Kinematics',
        durationSeconds: 90,
        questions: [
          {
            id: 'q1',
            type: 'multi_select',
            prompt: 'Which of the following are vector quantities?',
            options: ['Velocity', 'Mass', 'Acceleration', 'Temperature'],
            correctAnswer: 'Velocity | Acceleration',
            explanation: 'Vectors have both magnitude and direction.',
            misconceptionHint: 'Mass and temperature are scalars.',
            difficulty: 'intermediate',
            difficultyStage: 4,
          },
          {
            id: 'q2',
            type: 'mcq',
            prompt: 'What is the SI unit of acceleration?',
            options: ['m/s', 'm/s^2', 'N', 'J'],
            correctAnswer: 'm/s^2',
            explanation: 'Acceleration is rate of change of velocity per second.',
            misconceptionHint: 'm/s is velocity.',
            difficulty: 'foundational',
            difficultyStage: 2,
          },
        ],
        userAnswers: {
          q1: 'Acceleration | Velocity', // Order-independent multi_select!
          q2: 'm/s^2',
        },
      };

      const quiz1 = await apiJson<{
        attempt: { scorePercent: number; correctCount: number };
        user: { profile: LearnerProfile };
      }>('/api/quizzes/submit', { method: 'POST', token: tokenA, body: quizPayload });
      assert.equal(quiz1.status, 201);
      assert.equal(quiz1.data.attempt.scorePercent, 100);
      assert.equal(quiz1.data.attempt.correctCount, 2);

      // Submit a second verified quiz on the same topic so evidenceCount >= 2 -> 'mastered'
      const quiz2 = await apiJson<{
        user: { profile: LearnerProfile };
      }>('/api/quizzes/submit', { method: 'POST', token: tokenA, body: quizPayload });
      assert.equal(quiz2.status, 201);
      const vecMastery = quiz2.data.user.profile.knowledgeProfile.topicMastery.find(
        (t) => t.topic === 'Vector Kinematics'
      );
      assert.ok(vecMastery);
      assert.equal(vecMastery.status, 'mastered');
      assert.ok(vecMastery.evidenceCount >= 2);

      // 7. Weekly & Monthly Progress Reports return real measured metrics
      const weeklyRep = await apiJson<{ report: ProgressReportData }>(
        '/api/reports/progress?period=weekly',
        { token: tokenA }
      );
      assert.equal(weeklyRep.status, 200);
      assert.equal(weeklyRep.data.report.period, 'weekly');
      assert.equal(weeklyRep.data.report.student.classOrGrade, 'Grade 11');
      assert.ok(weeklyRep.data.report.measuredMetrics.quizzesCompleted >= 2);
      assert.equal(weeklyRep.data.report.measuredMetrics.averageQuizScore, 100);
      assert.ok(weeklyRep.data.report.masteryBreakdown.mastered.length >= 1);
      assert.ok(
        weeklyRep.data.report.subjectBreakdown.some(
          (s) => s.subject === 'Modern Astrophysics' && s.isCustomSubject === true
        ),
        'Expected active custom subject in progress report subject breakdown'
      );
      assert.ok(weeklyRep.data.report.recommendations.length >= 1);

      const monthlyRep = await apiJson<{ report: ProgressReportData }>(
        '/api/reports/progress?period=monthly',
        { token: tokenA }
      );
      assert.equal(monthlyRep.status, 200);
      assert.equal(monthlyRep.data.report.period, 'monthly');
      assert.equal(monthlyRep.data.report.measuredMetrics.totalDaysInPeriod, 30);

      // Delete custom subject cleanly
      const delSubj = await apiJson<{ workspace: { customSubjects?: CustomSubject[] } }>(
        `/api/subjects/${subjId}`,
        { method: 'DELETE', token: tokenA }
      );
      assert.equal(delSubj.status, 200);
      assert.ok(!(delSubj.data.workspace.customSubjects || []).some((s) => s.id === subjId));

      // 8. Database-Backed Knowledge Graph API
      const kgRes = await apiJson<{ graph: KnowledgeGraphData }>(
        '/api/intelligence/knowledge-graph',
        { token: tokenA }
      );
      assert.equal(kgRes.status, 200);
      assert.ok(kgRes.data.graph.summary.subjectCount >= 1);
      assert.ok(kgRes.data.graph.summary.topicCount >= 1);
      assert.ok(kgRes.data.graph.nodes.some((n) => n.label === 'Vector Kinematics'));

      // 9. Flashcard Edit API + Cross-User Isolation
      const createdCard = await apiJson<{ card: { id: string } }>('/api/flashcards', {
        method: 'POST',
        token: tokenA,
        body: { front: 'Initial Front', back: 'Initial Back', deck: 'Physics', subject: 'Physics' },
      });
      assert.equal(createdCard.status, 201);
      const editCardId = createdCard.data.card.id;

      const crossEditCard = await apiJson(`/api/flashcards/${editCardId}`, {
        method: 'PATCH',
        token: tokenB,
        body: { front: 'Hijacked' },
      });
      assert.equal(crossEditCard.status, 404);

      const editedCard = await apiJson<{ card: { front: string; back: string; hint?: string } }>(
        `/api/flashcards/${editCardId}`,
        {
          method: 'PATCH',
          token: tokenA,
          body: { front: 'Updated Vector Question', back: 'Updated Answer', hint: 'Magnitude + direction' },
        }
      );
      assert.equal(editedCard.status, 200);
      assert.equal(editedCard.data.card.front, 'Updated Vector Question');
      assert.equal(editedCard.data.card.hint, 'Magnitude + direction');

      // 10. Multimodal Document Upload Validation + Real Base64 Upload Analysis
      const badMimeUpload = await apiJson('/api/ai/documents/upload', {
        method: 'POST',
        token: tokenA,
        body: {
          fileName: 'malware.exe',
          mimeType: 'application/x-msdownload',
          subject: 'Physics',
          base64Data: Buffer.from('not allowed').toString('base64'),
        },
      });
      assert.equal(badMimeUpload.status, 400);

      const sampleStudyNotes =
        'Newton First Law (Inertia): An object at rest stays at rest and an object in motion maintains constant velocity unless acted upon by a net external force. Momentum p = m * v is conserved in isolated systems.';
      const validUpload = await apiJson<{
        document: { id: string; title: string; summary: string };
        meta?: { extractionMethod?: string };
      }>('/api/ai/documents/upload', {
        method: 'POST',
        token: tokenA,
        body: {
          title: 'Newtonian Mechanics Summary',
          fileName: 'mechanics.txt',
          mimeType: 'text/plain',
          subject: 'Physics',
          base64Data: Buffer.from(sampleStudyNotes, 'utf-8').toString('base64'),
        },
      });
      assert.equal(validUpload.status, 201);
      assert.equal(validUpload.data.meta?.extractionMethod, 'utf8');
      assert.ok(validUpload.data.document.summary.length > 10);

      // 11. Notification Preferences + Persisted Support Ticket + Security Audit Log + AI Quota Counters
      const prefRes = await apiJson<{ preferences: { courseUpdates: boolean } }>(
        '/api/notifications/preferences',
        {
          method: 'PUT',
          token: tokenA,
          body: { courseUpdates: false, studyReminders: true },
        }
      );
      assert.equal(prefRes.status, 200);
      assert.equal(prefRes.data.preferences.courseUpdates, false);

      const tktRes = await apiJson<{ ticket: { id: string; category: string; status: string } }>(
        '/api/support/tickets',
        {
          method: 'POST',
          token: tokenA,
          body: {
            category: 'feedback',
            subject: 'Love the Knowledge Graph view',
            message: 'The interactive concept prerequisite graph makes physics study planning very clear.',
          },
        }
      );
      assert.equal(tktRes.status, 201);
      assert.equal(tktRes.data.ticket.status, 'received');

      const listTickets = await apiJson<{ tickets: { id: string }[] }>('/api/support/tickets', {
        token: tokenA,
      });
      assert.equal(listTickets.status, 200);
      assert.ok(listTickets.data.tickets.some((t) => t.id === tktRes.data.ticket.id));

      // Verify security audit log & daily/monthly AI quota tracking in /api/auth/me
      const finalMe = await apiJson<{
        workspace: {
          securityAuditLog?: { action: string }[];
          aiUsage?: { dailyCount?: number; monthlyCount?: number; dailyLimit?: number };
        };
      }>('/api/auth/me', { token: tokenA });
      assert.equal(finalMe.status, 200);
      const auditActions = (finalMe.data.workspace.securityAuditLog || []).map((a) => a.action);
      assert.ok(auditActions.includes('register'));
      assert.ok(auditActions.includes('profile_updated'));
      assert.ok(auditActions.includes('preferences_updated'));
      assert.ok(auditActions.includes('support_ticket_created'));
      assert.ok((finalMe.data.workspace.aiUsage?.dailyCount || 0) >= 1);
      assert.ok((finalMe.data.workspace.aiUsage?.monthlyCount || 0) >= 1);
      assert.ok((finalMe.data.workspace.aiUsage?.dailyLimit || 0) >= 20);
    } finally {
      if (tokenA) {
        await apiJson('/api/auth/account', { method: 'DELETE', token: tokenA }).catch(() => {});
      }
      if (tokenB) {
        await apiJson('/api/auth/account', { method: 'DELETE', token: tokenB }).catch(() => {});
      }
    }
  });

  test('Production Readiness 2.0: Security headers, CORS allowlist, malformed JSON, forged JWT rejection, hydration, pagination, checksum backup/restore, and duplicate job deduplication', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `prod2_${suffix}@edunova.test`;
    const password = 'StrongPassword!2026';
    let token = '';

    try {
      // 1. Security headers, readiness probe, and strict CORS allowlist (no wildcard, no untrusted echo)
      const healthRaw = await fetch(`${BASE_URL}/api/health`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      assert.equal(healthRaw.status, 200);
      assert.equal(healthRaw.headers.get('x-powered-by'), null);
      assert.equal(healthRaw.headers.get('x-content-type-options'), 'nosniff');
      assert.match(healthRaw.headers.get('cache-control') || '', /no-store/i);
      assert.equal(healthRaw.headers.get('access-control-allow-origin'), null);

      const healthJson = (await healthRaw.json()) as {
        ok: boolean;
        storageMode: string;
        localJsonEnabled: boolean;
        uptimeSeconds: number;
      };
      assert.equal(healthJson.ok, true);
      assert.ok(['cloud_stateless', 'local_file_cache'].includes(healthJson.storageMode));
      assert.equal(typeof healthJson.localJsonEnabled, 'boolean');

      const readyRes = await apiJson<{ ready: boolean; storageMode: string }>('/api/health/ready');
      assert.equal(readyRes.status, 200);
      assert.equal(readyRes.data.ready, true);

      // 2. Malformed JSON returns clean JSON 400 (never HTML or stack trace)
      const badJsonRes = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(badJsonRes.status, 400);
      const badJsonBody = (await badJsonRes.json()) as { error?: string };
      assert.match(badJsonBody.error || '', /Malformed JSON/i);

      // 3. Forged / malformed 3-segment Firebase-like JWT rejected cleanly with 401
      const forgedJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJmYWtlLXVzZXIifQ.invalidsignature';
      const forgedRes = await apiJson('/api/auth/me', { token: forgedJwt });
      assert.equal(forgedRes.status, 401);

      // 4. Register user and verify hydration + pagination + SHA-256 backup/restore
      const reg = await apiJson<{ token: string; user: { id: string } }>('/api/auth/register', {
        method: 'POST',
        body: { fullName: 'Prod Two Tester', email, password },
      });
      assert.equal(reg.status, 201);
      token = reg.data.token;

      // Hydrate 4 notes + custom profile via POST /api/workspace/hydrate
      const nowIso = new Date().toISOString();
      const hydrateRes = await apiJson<{
        user: { profile: { classOrGrade?: string } };
        workspace: { notes: { id: string; title: string }[] };
      }>('/api/workspace/hydrate', {
        method: 'POST',
        token,
        body: {
          profile: { classOrGrade: 'Grade 12', onboardingCompleted: true },
          workspace: {
            notes: [1, 2, 3, 4].map((n) => ({
              id: `note_hyd_${n}`,
              title: `Hydrated Note ${n}`,
              content: `Cloud synced content #${n}`,
              subject: 'Physics',
              tags: ['cloud'],
              createdAt: nowIso,
              updatedAt: nowIso,
            })),
          },
        },
      });
      assert.equal(hydrateRes.status, 200);
      assert.equal(hydrateRes.data.user.profile.classOrGrade, 'Grade 12');
      assert.equal(hydrateRes.data.workspace.notes.length, 4);

      // Paginated collection endpoint returns bounded slices
      const page1 = await apiJson<{
        items: { id: string }[];
        total: number;
        hasMore: boolean;
      }>('/api/workspace/collection/notes?limit=2&offset=0', { token });
      assert.equal(page1.status, 200);
      assert.equal(page1.data.total, 4);
      assert.equal(page1.data.items.length, 2);
      assert.equal(page1.data.hasMore, true);

      const page2 = await apiJson<{
        items: { id: string }[];
        total: number;
        hasMore: boolean;
      }>('/api/workspace/collection/notes?limit=2&offset=2', { token });
      assert.equal(page2.status, 200);
      assert.equal(page2.data.items.length, 2);
      assert.equal(page2.data.hasMore, false);

      // Export SHA-256 verified portable backup
      const exportRes = await apiJson<{
        backup: {
          schemaVersion: number;
          checksum: string;
          user: { profile: Record<string, unknown> };
          workspace: { notes: { id: string; title: string }[] };
        };
      }>('/api/account/backup', { token });
      assert.equal(exportRes.status, 200);
      assert.equal(exportRes.data.backup.schemaVersion, 2);
      assert.match(exportRes.data.backup.checksum, /^[a-f0-9]{64}$/);

      // Tampering with backup content without updating checksum MUST be rejected (400)
      const tampered = structuredClone(exportRes.data.backup);
      tampered.workspace.notes[0].title = 'TAMPERED TITLE';
      const tamperedRes = await apiJson<{ error?: string }>('/api/account/restore', {
        method: 'POST',
        token,
        body: { backup: tampered },
      });
      assert.equal(tamperedRes.status, 400);
      assert.match(tamperedRes.data.error || '', /checksum/i);

      // Delete a note, then restore verified backup and confirm all 4 notes return
      await apiJson('/api/notes/note_hyd_1', { method: 'DELETE', token });
      const afterDel = await apiJson<{ workspace: { notes: unknown[] } }>('/api/auth/me', { token });
      assert.equal(afterDel.data.workspace.notes.length, 3);

      const restoreRes = await apiJson<{
        verifiedChecksum: boolean;
        workspace: { notes: { id: string }[] };
      }>('/api/account/restore', {
        method: 'POST',
        token,
        body: { backup: exportRes.data.backup },
      });
      assert.equal(restoreRes.status, 200);
      assert.equal(restoreRes.data.verifiedChecksum, true);
      assert.equal(restoreRes.data.workspace.notes.length, 4);

      // 5. Duplicate active course job deduplication
      const job1 = await apiJson<{ job: { id: string } }>('/api/ai/courses/jobs', {
        method: 'POST',
        token,
        body: { topic: 'Quantum Mechanics Basics' },
      });
      assert.equal(job1.status, 202);

      const job2 = await apiJson<{ job: { id: string } }>('/api/ai/courses/jobs', {
        method: 'POST',
        token,
        body: { topic: 'quantum mechanics basics' },
      });
      assert.equal(job2.status, 202);
      assert.equal(job2.data.job.id, job1.data.job.id, 'Duplicate active course topic should return existing job');

      // Cleanly cancel the job before deleting account
      await apiJson(`/api/ai/courses/jobs/${job1.data.job.id}/cancel`, { method: 'POST', token });
    } finally {
      if (token) {
        await apiJson('/api/auth/account', { method: 'DELETE', token }).catch(() => {});
      }
    }
  });
});

