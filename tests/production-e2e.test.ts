/**
 * EduNova Production Readiness E2E, Multi-User Isolation, Conflict Merge & Security Test Suite
 *
 * Verifies:
 * 1. Unit: Magic-byte binary upload validator (PDF, PNG, JPEG, WEBP, DOCX, TXT, spoofed/corrupted/oversized).
 * 2. Unit: Conflict-safe multi-device timestamp merge (`mergeEntityListsById`).
 * 3. Live HTTP 16-step Learner Journey against http://localhost:3000:
 *    health -> register -> onboarding -> assessment -> curated course enroll & PATCH edit ->
 *    honest mastery check -> quiz submit + submissionId idempotency + gap auto-resolve ->
 *    SM-2 flashcards -> notes -> tasks -> support tickets -> corrupted/oversized upload rejection ->
 *    intelligence/graph/progress report/checksum backup -> strict multi-user isolation (User A vs User B) ->
 *    logout/revocation/re-login persistence -> complete account deletion cleanup.
 *
 * Run: npx tsx --test tests/production-e2e.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { UploadValidationError, validateUploadedFilePayload } from '../server/gemini.ts';
import { mergeEntityListsById } from '../shared/mergeUtils.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function apiReq<T = any>(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EduNova',
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

// ============================================================
// 1. UNIT TESTS: MAGIC-BYTE FILE VALIDATION & CONFLICT MERGE
// ============================================================

test('validateUploadedFilePayload accepts valid signatures and rejects spoofed/corrupted/oversized files', () => {
  // Valid PDF magic bytes
  const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj', 'latin1').toString('base64');
  assert.equal(
    validateUploadedFilePayload({ mimeType: 'application/pdf', base64Data: validPdf }).mimeType,
    'application/pdf'
  );

  // Valid PNG magic bytes
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]).toString('base64');
  assert.equal(
    validateUploadedFilePayload({ mimeType: 'image/png', base64Data: validPng }).mimeType,
    'image/png'
  );

  // Valid JPEG magic bytes
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64');
  assert.equal(
    validateUploadedFilePayload({ mimeType: 'image/jpeg', base64Data: validJpg }).mimeType,
    'image/jpeg'
  );

  // Valid WEBP magic bytes
  const validWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBP', 'latin1').toString('base64');
  assert.equal(
    validateUploadedFilePayload({ mimeType: 'image/webp', base64Data: validWebp }).mimeType,
    'image/webp'
  );

  // Spoofed PDF (HTML disguised as PDF) -> 400
  const fakePdf = Buffer.from('<html><script>alert(1)</script></html>', 'utf-8').toString('base64');
  assert.throws(
    () => validateUploadedFilePayload({ mimeType: 'application/pdf', base64Data: fakePdf }),
    (err: unknown) => err instanceof UploadValidationError && err.statusCode === 400
  );

  // Spoofed DOCX (non-ZIP bytes) -> 400
  const fakeDocx = Buffer.from('not a zip docx archive', 'utf-8').toString('base64');
  assert.throws(
    () =>
      validateUploadedFilePayload({
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        base64Data: fakeDocx,
      }),
    (err: unknown) => err instanceof UploadValidationError && err.statusCode === 400
  );

  // Binary null bytes disguised as text/plain -> 400
  const binaryTxt = Buffer.from([0x48, 0x65, 0x00, 0x00, 0x7f]).toString('base64');
  assert.throws(
    () => validateUploadedFilePayload({ mimeType: 'text/plain', base64Data: binaryTxt }),
    (err: unknown) => err instanceof UploadValidationError && err.statusCode === 400
  );

  // Unsupported executable MIME -> 400
  assert.throws(
    () =>
      validateUploadedFilePayload({
        mimeType: 'application/x-msdownload',
        base64Data: Buffer.from('MZ9000').toString('base64'),
      }),
    (err: unknown) => err instanceof UploadValidationError && err.statusCode === 400
  );

  // Oversized (> 4 MB) payload -> 413
  const bigBuf = Buffer.alloc(4 * 1024 * 1024 + 512, 0x41);
  assert.throws(
    () =>
      validateUploadedFilePayload({
        mimeType: 'text/plain',
        base64Data: bigBuf.toString('base64'),
      }),
    (err: unknown) => err instanceof UploadValidationError && err.statusCode === 413
  );
});

test('mergeEntityListsById preserves concurrent additions and newer timestamps across devices', () => {
  const cloudNotes = [
    { id: 'n1', title: 'Old Title', updatedAt: '2026-12-15T10:00:00.000Z' },
    { id: 'n2', title: 'Cloud Only Note', updatedAt: '2026-12-15T11:00:00.000Z' },
  ];
  const deviceNotes = [
    { id: 'n1', title: 'Updated Newer Title', updatedAt: '2026-12-15T12:00:00.000Z' },
    { id: 'n3', title: 'Device B Note', updatedAt: '2026-12-15T11:30:00.000Z' },
  ];

  const { merged, serverOnlyCount } = mergeEntityListsById(cloudNotes, deviceNotes);
  assert.equal(merged.length, 3);
  assert.equal(serverOnlyCount, 2);
  assert.equal(merged.find((n) => n.id === 'n1')?.title, 'Updated Newer Title');
  assert.equal(merged.find((n) => n.id === 'n2')?.title, 'Cloud Only Note');
  assert.equal(merged.find((n) => n.id === 'n3')?.title, 'Device B Note');
});

// ============================================================
// 2. LIVE HTTP 16-STEP END-TO-END & MULTI-USER ISOLATION SUITE
// ============================================================

test('Full 16-step learner journey, idempotency, upload hardening, and multi-user isolation', async () => {
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const emailA = `learner_a_${suffix}@edunova.test`;
  const emailB = `learner_b_${suffix}@edunova.test`;
  const password = 'EduNova#ProdTest2026!';

  let tokenA = '';
  let tokenB = '';

  try {
    // Step 1: Health & Readiness
    const health = await apiReq('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(typeof health.data.firebaseConfigured, 'boolean');

    // Step 2: Register User A & User B
    const regA = await apiReq('/api/auth/register', {
      method: 'POST',
      body: { fullName: 'Aarav Learner', email: emailA, password },
    });
    assert.equal(regA.status, 201, `Register A failed: ${JSON.stringify(regA.data)}`);
    tokenA = regA.data.token;
    assert.ok(tokenA.length > 20);

    const regB = await apiReq('/api/auth/register', {
      method: 'POST',
      body: { fullName: 'Maya Isolated', email: emailB, password },
    });
    assert.equal(regB.status, 201, `Register B failed: ${JSON.stringify(regB.data)}`);
    tokenB = regB.data.token;

    // Step 3: Onboarding profile setup
    const profRes = await apiReq('/api/profile', {
      method: 'PUT',
      token: tokenA,
      body: {
        classOrGrade: 'Grade 11',
        educationBackground: 'high_school',
        institutionType: 'school',
        interests: ['Physics', 'Computer Science'],
        goals: ['Master conceptual mechanics'],
        dailyMinutes: 45,
        onboardingCompleted: true,
      },
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.data.user.profile.classOrGrade, 'Grade 11');

    // Step 4: Complete assessment baseline
    const assessDone = await apiReq('/api/assessment/complete', { method: 'POST', token: tokenA });
    assert.equal(assessDone.status, 200);
    assert.equal(assessDone.data.user.profile.assessmentCompleted, true);

    // Step 5: Enroll in curated course + PATCH edit course + verify quality gate
    const catalog = await apiReq('/api/catalog');
    assert.equal(catalog.status, 200);
    const firstCatalogId = catalog.data.curatedCourses[0].id;
    const enrollRes = await apiReq('/api/courses/enroll-curated', {
      method: 'POST',
      token: tokenA,
      body: { catalogId: firstCatalogId },
    });
    assert.equal(enrollRes.status, 201);
    const courseId = enrollRes.data.course.id;
    const firstLessonId = enrollRes.data.course.modules[0].chapters[0].lessons[0].id;

    const editRes = await apiReq(`/api/courses/${courseId}`, {
      method: 'PATCH',
      token: tokenA,
      body: {
        title: 'Custom Edited Physics Pathway',
        description: 'Personalized syllabus edited by the learner with clear outcomes.',
        learningObjectives: ['Master force diagrams', 'Apply conservation laws accurately'],
        lessons: [{ id: firstLessonId, title: 'Lesson 1: Vectors & Force Intuition' }],
      },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.course.title, 'Custom Edited Physics Pathway');
    assert.equal(
      editRes.data.course.modules[0].chapters[0].lessons[0].title,
      'Lesson 1: Vectors & Force Intuition'
    );
    assert.ok(editRes.data.course.qualityReport, 'Course quality report must be preserved after edit');

    // Step 6: Complete lesson -> verify HONEST 6-state mastery (must NEVER mark mastered from lesson alone)
    const completeLessonRes = await apiReq(
      `/api/courses/${courseId}/lessons/${firstLessonId}/complete`,
      { method: 'POST', token: tokenA, body: { completed: true } }
    );
    assert.equal(completeLessonRes.status, 200);
    const lessonTopicMastery = completeLessonRes.data.user.profile.knowledgeProfile.topicMastery.find(
      (t: any) => t.topic === 'Lesson 1: Vectors & Force Intuition'
    );
    assert.ok(lessonTopicMastery, 'Completing lesson should record topic interaction');
    assert.notEqual(
      lessonTopicMastery.status,
      'mastered',
      'Completing a lesson alone must NEVER falsely mark a topic as mastered'
    );

    // Step 7: Submit failing quiz WITH submissionId -> detect gap -> replay same submissionId -> verify deduplication
    const sampleQuestions = [
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'What is the SI unit of force?',
        options: ['Newton', 'Joule', 'Watt', 'Pascal'],
        correctAnswer: 'Newton',
        explanation: 'Force is measured in Newtons (kg·m/s^2).',
        difficulty: 'foundational',
        difficultyStage: 2,
      },
      {
        id: 'q2',
        type: 'mcq',
        prompt: 'If net force doubles on constant mass, acceleration:',
        options: ['Doubles', 'Halves', 'Stays zero', 'Quadruples'],
        correctAnswer: 'Doubles',
        explanation: 'a = F/m, so doubling F doubles a.',
        difficulty: 'foundational',
        difficultyStage: 2,
      },
    ];

    const subId = `quiz_idemp_${suffix}`;
    const quizFail = await apiReq('/api/quizzes/submit', {
      method: 'POST',
      token: tokenA,
      body: {
        submissionId: subId,
        title: 'Forces Diagnostic',
        subject: 'Physics',
        topic: 'Newtonian Dynamics',
        questions: sampleQuestions,
        userAnswers: { q1: 'Joule', q2: 'Halves' },
        durationSeconds: 35,
      },
    });
    assert.equal(quizFail.status, 201);
    assert.equal(quizFail.data.attempt.scorePercent, 0);
    assert.ok(
      quizFail.data.workspace.knowledgeGaps.some(
        (g: any) => g.topic === 'Newtonian Dynamics' && g.severity !== 'resolved'
      ),
      'Low quiz score must detect an active knowledge gap'
    );

    // Replay identical submissionId -> must deduplicate without creating a 2nd attempt
    const quizReplay = await apiReq('/api/quizzes/submit', {
      method: 'POST',
      token: tokenA,
      body: {
        submissionId: subId,
        title: 'Forces Diagnostic',
        subject: 'Physics',
        topic: 'Newtonian Dynamics',
        questions: sampleQuestions,
        userAnswers: { q1: 'Joule', q2: 'Halves' },
        durationSeconds: 35,
      },
    });
    assert.equal(quizReplay.status, 200);
    assert.equal(quizReplay.data.deduplicated, true);
    assert.equal(quizReplay.data.workspace.quizAttempts.length, 1, 'Duplicate submissionId must not add extra attempt');

    // Step 8: Passing reassessment resolves the knowledge gap
    const quizPass = await apiReq('/api/quizzes/submit', {
      method: 'POST',
      token: tokenA,
      body: {
        submissionId: `quiz_pass_${suffix}`,
        title: 'Forces Reassessment',
        subject: 'Physics',
        topic: 'Newtonian Dynamics',
        questions: sampleQuestions,
        userAnswers: { q1: 'Newton', q2: 'Doubles' },
        durationSeconds: 28,
      },
    });
    assert.equal(quizPass.status, 201);
    assert.equal(quizPass.data.attempt.scorePercent, 100);
    assert.ok(
      quizPass.data.workspace.knowledgeGaps.some(
        (g: any) => g.topic === 'Newtonian Dynamics' && g.severity === 'resolved'
      ),
      'Passing reassessment must resolve matching knowledge gap'
    );

    // Step 9: Flashcard create + SM-2 review
    const fcCreate = await apiReq('/api/flashcards', {
      method: 'POST',
      token: tokenA,
      body: {
        front: 'State Newton Second Law',
        back: 'F_net = m * a',
        deck: 'Mechanics',
        subject: 'Physics',
      },
    });
    assert.equal(fcCreate.status, 201);
    const cardId = fcCreate.data.card.id;
    const fcReview = await apiReq(`/api/flashcards/${cardId}/review`, {
      method: 'POST',
      token: tokenA,
      body: { rating: 'good' },
    });
    assert.equal(fcReview.status, 200);
    const updatedCard = fcReview.data.workspace.flashcards.find((c: any) => c.id === cardId);
    assert.equal(updatedCard.repetitions, 1);

    // Step 10: Note + Planner task + Support ticket
    const noteRes = await apiReq('/api/notes', {
      method: 'POST',
      token: tokenA,
      body: {
        title: 'Mechanics Summary',
        subject: 'Physics',
        content: 'Net force equals mass times acceleration; check units in SI.',
      },
    });
    assert.equal(noteRes.status, 201);
    const noteId = noteRes.data.note.id;

    const taskRes = await apiReq('/api/planner/tasks', {
      method: 'POST',
      token: tokenA,
      body: {
        title: 'Solve 5 force balance problems',
        subject: 'Physics',
        scheduledDate: new Date().toISOString().slice(0, 10),
        durationMinutes: 25,
        priority: 'high',
      },
    });
    assert.equal(taskRes.status, 201);

    const ticketRes = await apiReq('/api/support/tickets', {
      method: 'POST',
      token: tokenA,
      body: {
        category: 'feedback',
        subject: 'Beta test check',
        message: 'Verifying support ticket storage and isolation during beta audit.',
      },
    });
    assert.equal(ticketRes.status, 201);

    // Step 11: Corrupted / spoofed / unsupported document upload rejections
    const fakePdfRes = await apiReq('/api/ai/documents/upload', {
      method: 'POST',
      token: tokenA,
      body: {
        title: 'Corrupted PDF',
        fileName: 'corrupt.pdf',
        subject: 'Physics',
        mimeType: 'application/pdf',
        base64Data: Buffer.from('THIS IS NOT A REAL PDF FILE').toString('base64'),
      },
    });
    assert.equal(fakePdfRes.status, 400, 'Spoofed/corrupted PDF must be rejected with HTTP 400');

    const unsupportedRes = await apiReq('/api/ai/documents/upload', {
      method: 'POST',
      token: tokenA,
      body: {
        title: 'Bad File',
        fileName: 'malware.exe',
        subject: 'General',
        mimeType: 'application/x-msdownload',
        base64Data: Buffer.from('MZ9000').toString('base64'),
      },
    });
    assert.equal(unsupportedRes.status, 400, 'Unsupported MIME type must be rejected with HTTP 400');

    // Step 12: Intelligence summary, Knowledge graph, Progress report, Checksum backup
    const intelRes = await apiReq('/api/intelligence/summary', { token: tokenA });
    assert.equal(intelRes.status, 200);
    const graphRes = await apiReq('/api/intelligence/knowledge-graph', { token: tokenA });
    assert.equal(graphRes.status, 200);
    const reportRes = await apiReq('/api/reports/progress?period=weekly', { token: tokenA });
    assert.equal(reportRes.status, 200);
    assert.equal(reportRes.data.report.period, 'weekly');
    const backupRes = await apiReq('/api/account/backup', { token: tokenA });
    assert.equal(backupRes.status, 200);
    assert.equal(backupRes.data.backup.schemaVersion, 2);
    assert.ok(backupRes.data.backup.checksum.length === 64);

    // Step 12b: Orphaned background course job recovery upon stateless/cloud hydration
    const hydrateRecoverRes = await apiReq('/api/workspace/hydrate', {
      method: 'POST',
      token: tokenB,
      body: {
        workspace: {
          courseJobs: [
            {
              id: 'job_orphaned_test',
              topic: 'Stateless Recovery Test',
              status: 'generating_opening_lesson',
              progressPercent: 48,
              stageLabel: 'Generating opening lesson',
              courseId: 'crs_preserved_123',
              totalLessons: 4,
              readyLessons: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      },
    });
    assert.equal(hydrateRecoverRes.status, 200);
    const recoveredJob = hydrateRecoverRes.data.workspace.courseJobs.find(
      (j: any) => j.id === 'job_orphaned_test'
    );
    assert.ok(recoveredJob, 'Hydrated course job must exist');
    assert.equal(recoveredJob.status, 'failed', 'Orphaned active job must recover to resumable failed state');
    assert.equal(recoveredJob.courseId, 'crs_preserved_123', 'Saved courseId must be preserved across recovery');

    // Step 13: STRICT MULTI-USER ISOLATION (User B cannot access/modify User A's records)
    const meB = await apiReq('/api/auth/me', { token: tokenB });
    assert.equal(meB.status, 200);
    assert.equal(meB.data.workspace.courses.length, 0, 'User B must see 0 of User A courses');
    assert.equal(meB.data.workspace.notes.length, 0, 'User B must see 0 of User A notes');
    assert.equal(meB.data.workspace.flashcards.length, 0, 'User B must see 0 of User A flashcards');
    assert.equal(meB.data.workspace.quizAttempts.length, 0, 'User B must see 0 of User A quizzes');

    const crossEdit = await apiReq(`/api/courses/${courseId}`, {
      method: 'PATCH',
      token: tokenB,
      body: { title: 'Hacked Title' },
    });
    assert.equal(crossEdit.status, 404, 'User B must NOT be able to edit User A course');

    const crossNoteDelete = await apiReq(`/api/notes/${noteId}`, {
      method: 'DELETE',
      token: tokenB,
    });
    assert.equal(crossNoteDelete.status, 200); // Delete is scoped to B's own workspace; verify A's note survives!

    // Step 14: Logout -> verify revoked token -> Re-login -> verify persistence
    const logoutA = await apiReq('/api/auth/logout', { method: 'POST', token: tokenA });
    assert.equal(logoutA.status, 200);

    const revokedCheck = await apiReq('/api/auth/me', { token: tokenA });
    assert.equal(revokedCheck.status, 401, 'Revoked token must be rejected immediately');

    const reloginA = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { email: emailA, password },
    });
    assert.equal(reloginA.status, 200);
    tokenA = reloginA.data.token;

    const verifyAfterRelogin = await apiReq('/api/auth/me', { token: tokenA });
    assert.equal(verifyAfterRelogin.status, 200);
    assert.equal(
      verifyAfterRelogin.data.workspace.courses[0].title,
      'Custom Edited Physics Pathway',
      'Edited course must persist across logout and re-login'
    );
    assert.equal(
      verifyAfterRelogin.data.workspace.notes.some((n: any) => n.id === noteId),
      true,
      'User A note must remain intact after User B attempted deletion and after re-login'
    );
    assert.equal(verifyAfterRelogin.data.workspace.quizAttempts.length, 2);
    assert.equal(verifyAfterRelogin.data.workspace.flashcards.length, 1);
  } finally {
    // Step 15: Clean up test accounts completely
    if (tokenA) {
      await apiReq('/api/auth/account', { method: 'DELETE', token: tokenA }).catch(() => undefined);
    }
    if (tokenB) {
      await apiReq('/api/auth/account', { method: 'DELETE', token: tokenB }).catch(() => undefined);
    }
  }
});
