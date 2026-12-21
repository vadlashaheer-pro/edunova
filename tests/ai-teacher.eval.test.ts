/**
 * EduNova AI Teacher Educational Evaluation Suite
 *
 * Verifies:
 * 1. Subject pedagogy detection across STEM, humanities, coding, and custom subjects.
 * 2. Class/grade adaptive difficulty stage calibration (Stages 1-7).
 * 3. Structured JSON resilience (fence stripping, prose extraction, malformed rejection).
 * 4. Live Gemini AI Teacher pedagogical quality (step generation, misconception evaluation,
 *    and live teaching control adaptation) when GEMINI_API_KEY is configured.
 *
 * Run: npx tsx --test tests/ai-teacher.eval.test.ts
 */

import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectSubjectPedagogy,
  evaluateTeachingStepAnswer,
  generateInteractiveTeachingStep,
  getInitialDifficultyStageForProfile,
  handleTeacherControlOrInterruption,
  safeParseStructuredJson,
} from '../server/aiTeacher.ts';
import { isGeminiConfigured } from '../server/gemini.ts';
import type { Course, LearnerProfile, Lesson } from '../shared/types.ts';

function makeProfile(overrides: Partial<LearnerProfile>): LearnerProfile {
  return {
    fullName: 'Eval Learner',
    ageRange: '13-17',
    country: 'Global',
    preferredLanguage: 'English',
    educationBackground: 'high_school',
    classOrGrade: 'Grade 9',
    institutionType: 'school',
    educationSystem: 'CBSE',
    currentStageLabel: 'Grade 9',
    studiedSubjects: ['Physics', 'Mathematics'],
    examGoals: [],
    interests: ['Physics', 'Mathematics'],
    goals: ['Build strong conceptual intuition'],
    dailyMinutes: 30,
    onboardingCompleted: true,
    assessmentCompleted: true,
    knowledgeProfile: {
      topicMastery: [],
      recommendedPaths: [],
      summary: 'Baseline evaluation profile.',
      lastAssessedAt: null,
    },
    ...overrides,
  };
}

test('Pedagogy detector maps STEM, CS, Humanities, and Custom Subjects accurately', () => {
  assert.match(detectSubjectPedagogy('Calculus & Linear Algebra'), /Mathematics Pedagogy/i);
  assert.match(detectSubjectPedagogy('Classical Mechanics Physics'), /Physics Pedagogy/i);
  assert.match(detectSubjectPedagogy('Organic Chemistry'), /Chemistry Pedagogy/i);
  assert.match(detectSubjectPedagogy('Molecular Biology'), /Biology Pedagogy/i);
  assert.match(detectSubjectPedagogy('Python Algorithms'), /Computer Science/i);
  assert.match(detectSubjectPedagogy('World History'), /Humanities|Social Science/i);
  const custom = detectSubjectPedagogy('Urban Sustainable Architecture');
  assert.ok(custom.length > 30, 'Custom subject should receive substantive general pedagogy');
});

test('Adaptive initial difficulty stage calibrates across class/grade levels', () => {
  const elem = getInitialDifficultyStageForProfile(
    makeProfile({ educationBackground: 'middle_school', classOrGrade: 'Grade 5' })
  );
  const highSchool = getInitialDifficultyStageForProfile(
    makeProfile({ educationBackground: 'high_school', classOrGrade: 'Grade 11' })
  );
  const undergrad = getInitialDifficultyStageForProfile(
    makeProfile({ educationBackground: 'undergraduate', classOrGrade: 'University Year 2' })
  );
  const postgrad = getInitialDifficultyStageForProfile(
    makeProfile({ educationBackground: 'graduate', classOrGrade: 'Masters' })
  );

  assert.ok(elem >= 1 && elem <= 2, `Expected elementary stage 1-2, got ${elem}`);
  assert.ok(highSchool >= 2 && highSchool <= 4, `Expected high school stage 2-4, got ${highSchool}`);
  assert.ok(undergrad >= 3 && undergrad <= 5, `Expected undergrad stage 3-5, got ${undergrad}`);
  assert.ok(postgrad >= 4 && postgrad <= 7, `Expected postgrad stage 4-7, got ${postgrad}`);
  assert.ok(elem <= highSchool && highSchool <= postgrad, 'Stages must progress monotonically');
});

test('safeParseStructuredJson recovers markdown-fenced and prose-wrapped JSON and rejects corrupt text', () => {
  const plain = safeParseStructuredJson<{ title: string }>('{"title":"Newton"}');
  assert.equal(plain.title, 'Newton');

  const fenced = safeParseStructuredJson<{ score: number }>('```json\n{"score": 92}\n```');
  assert.equal(fenced.score, 92);

  const wrapped = safeParseStructuredJson<{ ok: boolean }>('Here is the JSON:\n{"ok":true}\nThanks!');
  assert.equal(wrapped.ok, true);

  assert.throws(() => safeParseStructuredJson(''), /empty/i);
  assert.throws(() => safeParseStructuredJson('not json at all'), /malformed/i);
});

test('Live Gemini AI Teacher educational evaluation (step generation, misconception check, live control)', async (t) => {
  if (!isGeminiConfigured()) {
    t.skip('GEMINI_API_KEY not configured in environment — live evaluation skipped.');
    return;
  }

  const profile = makeProfile({ classOrGrade: 'Grade 9', educationBackground: 'high_school' });
  const lesson: Lesson = {
    id: 'eval_lesson_1',
    title: "Newton's Second Law (F = ma)",
    objective: 'Connect net force, mass, and acceleration using everyday examples and calculations.',
    estimatedMinutes: 15,
    difficulty: 'foundational',
    completed: false,
    contentStatus: 'pending',
  };
  const course: Course = {
    id: 'eval_course_1',
    title: 'Foundations of Classical Mechanics',
    subject: 'Physics',
    description: 'Core mechanics concepts for Grade 9 students.',
    type: 'ai_generated',
    estimatedTotalHours: 4,
    completionCriteria: 'Complete interactive checks and pass mastery quiz with >=75%.',
    generationState: 'completed',
    personalizationNote: 'Calibrated for Grade 9 classical mechanics.',
    prerequisites: [
      { topic: 'Basic Algebra', status: 'met', rationale: 'Needed to rearrange F = ma.' },
    ],
    learningObjectives: ['Apply F = ma to real motion scenarios'],
    modules: [
      {
        id: 'mod_1',
        title: 'Forces and Motion',
        description: 'Understanding how forces change velocity.',
        chapters: [
          {
            id: 'ch_1',
            title: 'Newtonian Laws',
            description: 'Core laws of motion.',
            lessons: [lesson],
          },
        ],
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastAccessedAt: new Date().toISOString(),
  };

  // 1. Generate Step 0 (Warm-Up)
  const stepRes = await generateInteractiveTeachingStep({
    profile,
    course,
    lesson,
    stepIndex: 0,
    difficultyStage: 2,
    previousSteps: [],
  });

  assert.ok(stepRes.step.title.length >= 3, 'Step title must be non-empty');
  assert.ok(stepRes.step.explanation.length >= 60, 'Step explanation must be substantive');
  assert.ok(
    stepRes.step.checkQuestion && stepRes.step.checkQuestion.prompt.length >= 10,
    'Step must include a check question'
  );

  // 2. Evaluate a genuine student misconception ("heavier objects always accelerate faster with the same force")
  const evalRes = await evaluateTeachingStepAnswer({
    subject: course.subject,
    lessonTitle: lesson.title,
    step: stepRes.step,
    studentAnswer: 'I think a heavier object accelerates faster when pushed with the same force.',
    profile,
  });

  assert.ok(evalRes.feedback.feedback.length >= 25, 'Teacher feedback must be constructive');
  assert.ok(
    evalRes.feedback.score >= 0 && evalRes.feedback.score <= 100,
    'Score must be bounded 0-100'
  );
  assert.ok(
    ['advance', 'reinforce', 'simplify'].includes(evalRes.feedback.nextAction),
    'Next pedagogical action must be valid'
  );

  // 3. Test live teaching control ("explain_differently")
  const ctrlRes = await handleTeacherControlOrInterruption({
    subject: course.subject,
    lessonTitle: lesson.title,
    currentStep: stepRes.step,
    difficultyStage: 2,
    profile,
    action: 'explain_differently',
  });

  assert.ok(ctrlRes.reply.length >= 40, 'Live teaching control must return a rich alternative explanation');
});
