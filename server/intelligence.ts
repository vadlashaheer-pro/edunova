import type {
  ActivityEvent,
  AdaptiveRecommendation,
  AIUsageStats,
  Course,
  CourseQualityCheck,
  CourseQualityReport,
  Flashcard,
  KnowledgeGraphData,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  LearnerProfile,
  LearningTwinState,
  MisconceptionCategory,
  MisconceptionRecord,
  PersonalLearningTwin,
  PrerequisiteChainItem,
  ProgressReportData,
  ProgressReportSubjectRow,
  RetentionDecayAlert,
  TeacherTeachingStyle,
  TopicConfidenceCalibration,
  TopicMastery,
  TopicMasteryStatus,
  UserPublic,
  UserWorkspaceData,
} from '../shared/types.ts';

/**
 * Normalizes legacy mastery statuses ('strong', 'needs_practice', 'not_assessed')
 * into the 6-state evidence-based Topic Mastery model.
 */
export function normalizeMasteryStatus(
  entry: Pick<TopicMastery, 'score' | 'evidenceCount' | 'status' | 'lastUpdated' | 'lastAssessedAt' | 'highestDifficultyStage' | 'correctStreak'>,
  nowMs: number = Date.now()
): 'not_started' | 'learning' | 'developing' | 'proficient' | 'mastered' | 'needs_revision' {
  if (entry.evidenceCount <= 0) {
    return entry.status === 'learning' ? 'learning' : 'not_started';
  }

  const assessedAtMs = new Date(entry.lastAssessedAt || entry.lastUpdated || nowMs).getTime();
  const daysSinceAssessed = Number.isFinite(assessedAtMs)
    ? (nowMs - assessedAtMs) / (24 * 60 * 60 * 1000)
    : 0;

  // Detect forgetting/staleness on previously strong topics
  if (daysSinceAssessed >= 14 && entry.score >= 70) {
    return 'needs_revision';
  }

  // Mastered requires repeated assessment evidence + high score (never from a single click/lesson)
  if (
    entry.score >= 85 &&
    entry.evidenceCount >= 2 &&
    ((entry.correctStreak ?? 0) >= 2 || (entry.highestDifficultyStage ?? 2) >= 3 || entry.evidenceCount >= 3)
  ) {
    return 'mastered';
  }
  if (entry.score >= 75 && entry.evidenceCount >= 1) {
    return 'proficient';
  }
  if (entry.score >= 50) {
    return 'developing';
  }
  if (entry.evidenceCount >= 2 && entry.score < 50) {
    return 'needs_revision';
  }
  return 'learning';
}

/**
 * Evidence-based Topic Mastery updater.
 * - `evidenceType === 'assessment'` (quiz, diagnostic check, interactive step answer): updates score,
 *   evidenceCount, streak, and computes 6-state status strictly from demonstrated performance.
 * - `evidenceType === 'lesson_engagement'` (opening/completing a lesson): ONLY transitions an unassessed
 *   topic to 'learning' without inflating score or marking it proficient/mastered!
 */
export function upsertEvidenceBasedTopicMastery(
  current: TopicMastery[],
  params: {
    subject: string;
    topic: string;
    evidenceType: 'assessment' | 'lesson_engagement';
    score?: number;
    difficultyStage?: number;
    prerequisiteConcept?: string;
    nowMs?: number;
  }
): TopicMastery[] {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const key = `${params.subject.trim().toLowerCase()}::${params.topic.trim().toLowerCase()}`;
  const idx = current.findIndex(
    (t) => `${t.subject.trim().toLowerCase()}::${t.topic.trim().toLowerCase()}` === key
  );

  // Lesson engagement alone NEVER marks a topic proficient or mastered
  if (params.evidenceType === 'lesson_engagement') {
    if (idx !== -1) {
      // Preserve measured assessment evidence untouched
      return current;
    }
    return [
      ...current,
      {
        topic: params.topic,
        subject: params.subject,
        score: 0,
        evidenceCount: 0,
        status: 'learning',
        source: 'estimated',
        lastUpdated: nowIso,
        identifiedPrerequisites: params.prerequisiteConcept ? [params.prerequisiteConcept] : [],
        correctStreak: 0,
        highestDifficultyStage: 1,
      },
    ];
  }

  const measuredScore = Math.max(0, Math.min(100, Math.round(params.score ?? 0)));
  const stage = Math.max(1, Math.min(7, params.difficultyStage ?? 2));
  const passed = measuredScore >= 70;

  if (idx === -1) {
    const draft: TopicMastery = {
      topic: params.topic,
      subject: params.subject,
      score: measuredScore,
      evidenceCount: 1,
      status: 'developing',
      source: 'measured',
      lastUpdated: nowIso,
      lastAssessedAt: nowIso,
      identifiedPrerequisites: params.prerequisiteConcept ? [params.prerequisiteConcept] : [],
      correctStreak: passed ? 1 : 0,
      highestDifficultyStage: stage,
    };
    draft.status = normalizeMasteryStatus(draft, nowMs);
    return [...current, draft];
  }

  const existing = current[idx];
  const prevCount = existing.evidenceCount || 0;
  const nextCount = prevCount + 1;
  // Weighted moving average giving recent performance slightly stronger voice when prior count grows
  const blended =
    prevCount === 0
      ? measuredScore
      : Math.round((existing.score * Math.min(prevCount, 4) + measuredScore) / (Math.min(prevCount, 4) + 1));

  const prereqs = new Set(existing.identifiedPrerequisites || []);
  if (params.prerequisiteConcept) prereqs.add(params.prerequisiteConcept);

  const nextStreak = passed ? (existing.correctStreak || 0) + 1 : 0;
  const nextHighestStage = Math.max(existing.highestDifficultyStage || 1, stage);

  const updatedEntry: TopicMastery = {
    ...existing,
    score: blended,
    evidenceCount: nextCount,
    source: 'measured',
    lastUpdated: nowIso,
    lastAssessedAt: nowIso,
    identifiedPrerequisites: Array.from(prereqs),
    correctStreak: nextStreak,
    highestDifficultyStage: nextHighestStage,
    status: 'developing',
  };
  updatedEntry.status = normalizeMasteryStatus(updatedEntry, nowMs);

  const updated = [...current];
  updated[idx] = updatedEntry;
  return updated;
}

/**
 * Deterministic SM-2 spaced repetition scheduler (kept independent of AI and UI).
 */
export function calculateNextSm2Review(
  card: Pick<Flashcard, 'easeFactor' | 'intervalDays' | 'repetitions' | 'lapses'>,
  rating: 'again' | 'hard' | 'good' | 'easy',
  nowMs: number = Date.now()
): {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  nextReviewAt: string;
  lastReviewedAt: string;
} {
  const qualityMap = { again: 1, hard: 3, good: 4, easy: 5 } as const;
  const q = qualityMap[rating];

  let repetitions = card.repetitions || 0;
  let intervalDays = card.intervalDays || 0;
  let easeFactor = card.easeFactor || 2.5;
  let lapses = card.lapses || 0;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
    lapses += 1;
  } else {
    if (repetitions === 0) intervalDays = 1;
    else if (repetitions === 1) intervalDays = 6;
    else intervalDays = Math.max(1, Math.round(intervalDays * easeFactor));

    if (rating === 'hard') {
      intervalDays = Math.max(1, Math.round(intervalDays * 0.8));
    } else if (rating === 'easy') {
      intervalDays = Math.max(2, Math.round(intervalDays * 1.3));
    }
    repetitions += 1;
  }

  easeFactor = Math.max(1.3, Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2)));
  const lastReviewedAt = new Date(nowMs).toISOString();
  const nextReviewAt = new Date(nowMs + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  return { easeFactor, intervalDays, repetitions, lapses, nextReviewAt, lastReviewedAt };
}

/**
 * Deterministic UTC-day learning streak calculator.
 * A day qualifies if at least one genuine learning activity was logged on that date.
 */
export function calculateLearningStreak(
  activityLog: ActivityEvent[],
  nowMs: number = Date.now()
): { currentStreakDays: number; activeDaysLast7: number; todayMinutes: number } {
  const toDayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const todayKey = toDayKey(nowMs);
  const yesterdayKey = toDayKey(nowMs - 24 * 60 * 60 * 1000);

  const dayMinutes = new Map<string, number>();
  for (const evt of activityLog) {
    if (!evt.timestamp) continue;
    const key = evt.timestamp.slice(0, 10);
    dayMinutes.set(key, (dayMinutes.get(key) || 0) + Math.max(0, evt.minutesSpent || 0));
  }

  const todayMinutes = dayMinutes.get(todayKey) || 0;

  // Count consecutive days ending today or yesterday
  let streak = 0;
  let cursorMs = dayMinutes.has(todayKey)
    ? nowMs
    : dayMinutes.has(yesterdayKey)
      ? nowMs - 24 * 60 * 60 * 1000
      : 0;

  if (cursorMs > 0) {
    while (dayMinutes.has(toDayKey(cursorMs))) {
      streak += 1;
      cursorMs -= 24 * 60 * 60 * 1000;
    }
  }

  let activeDaysLast7 = 0;
  for (let i = 0; i < 7; i++) {
    const k = toDayKey(nowMs - i * 24 * 60 * 60 * 1000);
    if (dayMinutes.has(k)) activeDaysLast7 += 1;
  }

  return { currentStreakDays: streak, activeDaysLast7, todayMinutes };
}

/**
 * Build real 7-day daily study time & lesson completion series from actual activityLog.
 */
export function buildWeeklyProgressSeries(
  activityLog: ActivityEvent[],
  dailyTargetMinutes: number,
  nowMs: number = Date.now()
): { date: string; label: string; minutes: number; lessons: number; target: number }[] {
  const days: { date: string; label: string; minutes: number; lessons: number; target: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(nowMs - i * 24 * 60 * 60 * 1000);
    const dateKey = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { weekday: 'short' });
    let minutes = 0;
    let lessons = 0;
    for (const evt of activityLog) {
      if (evt.timestamp.slice(0, 10) === dateKey) {
        minutes += Math.max(0, evt.minutesSpent || 0);
        if (evt.type === 'lesson_completed') lessons += 1;
      }
    }
    days.push({ date: dateKey, label, minutes, lessons, target: dailyTargetMinutes });
  }
  return days;
}

/**
 * Builds a complete, 100% evidence-backed Weekly (7-day) or Monthly (30-day) Student Progress Report
 * with period-over-period comparisons, subject breakdowns, 6-state mastery buckets, and clearly
 * separated measured analysis vs recommended next steps.
 */
export function buildProgressReport(
  user: UserPublic,
  workspace: UserWorkspaceData,
  period: 'weekly' | 'monthly',
  nowMs: number = Date.now()
): ProgressReportData {
  const totalDays = period === 'weekly' ? 7 : 30;
  const dayMs = 24 * 60 * 60 * 1000;
  const periodStartMs = nowMs - totalDays * dayMs;
  const prevStartMs = periodStartMs - totalDays * dayMs;

  const inCurrent = (ts?: string) => {
    if (!ts) return false;
    const ms = new Date(ts).getTime();
    return ms >= periodStartMs && ms <= nowMs;
  };
  const inPrev = (ts?: string) => {
    if (!ts) return false;
    const ms = new Date(ts).getTime();
    return ms >= prevStartMs && ms < periodStartMs;
  };

  const currActivities = workspace.activityLog.filter((e) => inCurrent(e.timestamp));
  const prevActivities = workspace.activityLog.filter((e) => inPrev(e.timestamp));

  const studyMinutes = currActivities.reduce((s, e) => s + Math.max(0, e.minutesSpent || 0), 0);
  const previousPeriodMinutes = prevActivities.reduce((s, e) => s + Math.max(0, e.minutesSpent || 0), 0);
  const studyMinutesDeltaPct =
    previousPeriodMinutes > 0
      ? Math.round(((studyMinutes - previousPeriodMinutes) / previousPeriodMinutes) * 100)
      : null;

  const lessonsCompleted = currActivities.filter((e) => e.type === 'lesson_completed').length;
  const previousLessonsCompleted = prevActivities.filter((e) => e.type === 'lesson_completed').length;
  const teachingStepsCompleted = currActivities.filter((e) => e.type === 'teaching_step_completed').length;
  const flashcardsReviewed = currActivities.filter((e) => e.type === 'flashcard_reviewed').length;

  const currQuizzes = workspace.quizAttempts.filter((q) => inCurrent(q.completedAt));
  const prevQuizzes = workspace.quizAttempts.filter((q) => inPrev(q.completedAt));
  const averageQuizScore =
    currQuizzes.length > 0
      ? Math.round(currQuizzes.reduce((s, q) => s + q.scorePercent, 0) / currQuizzes.length)
      : null;
  const previousAverageQuizScore =
    prevQuizzes.length > 0
      ? Math.round(prevQuizzes.reduce((s, q) => s + q.scorePercent, 0) / prevQuizzes.length)
      : null;

  const focusMinutes = (workspace.focusSessions || [])
    .filter((f) => inCurrent(f.endedAt || f.startedAt))
    .reduce((s, f) => s + Math.max(0, f.actualFocusedMinutes || 0), 0);

  const activeDayKeys = new Set(currActivities.map((e) => e.timestamp.slice(0, 10)));
  const activeDays = activeDayKeys.size;
  const consistencyPercent = Math.round((activeDays / totalDays) * 100);
  const streak = calculateLearningStreak(workspace.activityLog, nowMs);

  // Build daily series
  const dailySeries: { date: string; label: string; minutes: number; lessons: number }[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(nowMs - i * dayMs);
    const dateKey = d.toISOString().slice(0, 10);
    const label =
      period === 'weekly'
        ? d.toLocaleDateString('en-US', { weekday: 'short' })
        : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    let minutes = 0;
    let lessons = 0;
    for (const evt of currActivities) {
      if (evt.timestamp.slice(0, 10) === dateKey) {
        minutes += Math.max(0, evt.minutesSpent || 0);
        if (evt.type === 'lesson_completed') lessons += 1;
      }
    }
    dailySeries.push({ date: dateKey, label, minutes, lessons });
  }

  // 6-State Topic Mastery Breakdown
  const normalizedTopics = (user.profile.knowledgeProfile.topicMastery || []).map((t) => ({
    ...t,
    status: normalizeMasteryStatus(t, nowMs) as TopicMasteryStatus,
  }));

  const mastered = normalizedTopics.filter((t) => t.status === 'mastered');
  const proficient = normalizedTopics.filter((t) => t.status === 'proficient');
  const developing = normalizedTopics.filter((t) => t.status === 'developing');
  const learning = normalizedTopics.filter((t) => t.status === 'learning');
  const needsRevision = normalizedTopics.filter((t) => t.status === 'needs_revision');

  // Count planned subjects/topics not started yet
  const studiedTopicKeys = new Set(normalizedTopics.map((t) => t.topic.toLowerCase()));
  const customSubjs = (workspace.customSubjects || []).filter((s) => s.status === 'active');
  let notStartedCount = 0;
  for (const cs of customSubjs) {
    for (const topic of cs.topics) {
      if (!studiedTopicKeys.has(topic.title.toLowerCase())) notStartedCount += 1;
    }
  }
  for (const c of workspace.courses) {
    for (const m of c.modules) {
      for (const ch of m.chapters) {
        for (const l of ch.lessons) {
          if (!l.completed && !studiedTopicKeys.has(l.title.toLowerCase())) notStartedCount += 1;
        }
      }
    }
  }

  // Subject-wise breakdown
  const customSubjectNames = new Set(customSubjs.map((s) => s.name.toLowerCase()));
  const allSubjectsMap = new Map<string, string>();
  for (const s of [...(user.profile.studiedSubjects || []), ...(user.profile.interests || [])]) {
    allSubjectsMap.set(s.toLowerCase(), s);
  }
  for (const cs of customSubjs) allSubjectsMap.set(cs.name.toLowerCase(), cs.name);
  for (const c of workspace.courses) allSubjectsMap.set(c.subject.toLowerCase(), c.subject);
  for (const e of currActivities) allSubjectsMap.set(e.subject.toLowerCase(), e.subject);
  for (const t of normalizedTopics) allSubjectsMap.set(t.subject.toLowerCase(), t.subject);

  const subjectBreakdown: ProgressReportSubjectRow[] = Array.from(allSubjectsMap.entries())
    .map(([key, displayName]) => {
      const sMinutes = currActivities
        .filter((e) => e.subject.toLowerCase() === key)
        .reduce((s, e) => s + Math.max(0, e.minutesSpent || 0), 0);
      const sLessons = currActivities.filter(
        (e) => e.subject.toLowerCase() === key && e.type === 'lesson_completed'
      ).length;
      const sQuizzes = currQuizzes.filter((q) => q.subject.toLowerCase() === key);
      const sQuizAvg =
        sQuizzes.length > 0
          ? Math.round(sQuizzes.reduce((s, q) => s + q.scorePercent, 0) / sQuizzes.length)
          : null;
      const sTopics = normalizedTopics.filter(
        (t) => t.subject.toLowerCase() === key && t.evidenceCount > 0
      );
      const sMasteryScore =
        sTopics.length > 0
          ? Math.round(sTopics.reduce((s, t) => s + t.score, 0) / sTopics.length)
          : null;
      const sMasteryState: TopicMasteryStatus =
        sTopics.length === 0
          ? sMinutes > 0
            ? 'learning'
            : 'not_started'
          : sMasteryScore! >= 85 && sTopics.every((t) => t.evidenceCount >= 2)
            ? 'mastered'
            : sMasteryScore! >= 75
              ? 'proficient'
              : sMasteryScore! >= 50
                ? 'developing'
                : 'needs_revision';

      return {
        subject: displayName,
        isCustomSubject: customSubjectNames.has(key),
        studyMinutes: sMinutes,
        lessonsCompleted: sLessons,
        quizzesCompleted: sQuizzes.length,
        averageQuizScore: sQuizAvg,
        masteryScore: sMasteryScore,
        masteryState: sMasteryState,
      };
    })
    .filter((row) => row.studyMinutes > 0 || row.masteryScore !== null || row.isCustomSubject)
    .sort((a, b) => b.studyMinutes - a.studyMinutes || (b.masteryScore ?? -1) - (a.masteryScore ?? -1));

  // Strengths & Weak areas strictly from measured evidence
  const strengths = [...mastered, ...proficient]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((t) => `${t.topic} (${t.subject} — ${t.score}% across ${t.evidenceCount} check${t.evidenceCount === 1 ? '' : 's'})`);

  const weakAreas = [
    ...needsRevision,
    ...developing.filter((t) => t.score < 65),
    ...learning.filter((t) => t.evidenceCount > 0 && t.score < 50),
  ]
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)
    .map((t) => ({
      topic: t.topic,
      subject: t.subject,
      score: t.score,
      reason:
        t.status === 'needs_revision'
          ? 'Flagged for revision due to low recent accuracy or memory decay window.'
          : `Measured at ${t.score}% (${t.evidenceCount} check${t.evidenceCount === 1 ? '' : 's'}).`,
    }));

  // Recommendations separated into measured analysis vs next-step guidance
  const recommendations: ProgressReportData['recommendations'] = [];
  if (weakAreas.length > 0) {
    recommendations.push({
      title: `Prioritize revision in ${weakAreas[0].topic}`,
      detail: `Measured evidence shows ${weakAreas[0].score}% accuracy in ${weakAreas[0].subject}. Run an interactive AI Teacher review or targeted quiz before advancing.`,
      source: 'measured_analysis',
    });
  }
  const dueCards = workspace.flashcards.filter((f) => new Date(f.nextReviewAt).getTime() <= nowMs).length;
  if (dueCards > 0) {
    recommendations.push({
      title: `Clear ${dueCards} due spaced-repetition flashcard${dueCards === 1 ? '' : 's'}`,
      detail: 'Reviewing cards right as their SM-2 interval expires dramatically improves long-term retention.',
      source: 'measured_analysis',
    });
  }
  if (consistencyPercent < 50) {
    recommendations.push({
      title: `Build steady ${user.profile.dailyMinutes}-minute sessions`,
      detail: `You logged activity on ${activeDays} of ${totalDays} days (${consistencyPercent}%). Even 15 focused minutes per day compounds retention faster than occasional long sessions.`,
      source: 'ai_recommendation',
    });
  } else {
    recommendations.push({
      title: 'Push into higher adaptive difficulty stages',
      detail: `Strong study consistency (${consistencyPercent}% of days active). Use "Challenge me" inside interactive lessons or stage 5–7 adaptive quizzes to lock in deep mastery.`,
      source: 'ai_recommendation',
    });
  }

  const startDate = new Date(periodStartMs).toISOString().slice(0, 10);
  const endDate = new Date(nowMs).toISOString().slice(0, 10);

  return {
    period,
    periodLabel: period === 'weekly' ? 'Last 7 Days (Weekly Report)' : 'Last 30 Days (Monthly Report)',
    dateRangeStart: startDate,
    dateRangeEnd: endDate,
    generatedAt: new Date(nowMs).toISOString(),
    student: {
      fullName: user.profile.fullName || user.fullName,
      classOrGrade: user.profile.classOrGrade || user.profile.currentStageLabel || user.profile.educationBackground.replace('_', ' '),
      educationSystem: user.profile.educationSystem || 'General / Self-Directed',
      dailyMinutesGoal: user.profile.dailyMinutes || 30,
      emailVerified: Boolean(user.emailVerified),
    },
    measuredMetrics: {
      studyMinutes,
      previousPeriodMinutes,
      studyMinutesDeltaPct,
      lessonsCompleted,
      previousLessonsCompleted,
      teachingStepsCompleted,
      quizzesCompleted: currQuizzes.length,
      averageQuizScore,
      previousAverageQuizScore,
      activeDays,
      totalDaysInPeriod: totalDays,
      consistencyPercent,
      currentStreakDays: streak.currentStreakDays,
      focusMinutes,
      flashcardsReviewed,
    },
    masteryBreakdown: {
      mastered,
      proficient,
      developing,
      learning,
      needsRevision,
      notStartedCount,
    },
    subjectBreakdown,
    strengths,
    weakAreas,
    dailySeries,
    recommendations,
  };
}

/**
 * Deterministic chunk-based document retriever for source-grounded Document Q&A.
 */
export function retrieveRelevantDocumentChunks(
  rawText: string,
  query: string,
  maxChunks = 4,
  chunkSize = 1100
): { sectionIndex: number; text: string; score: number }[] {
  const clean = rawText.trim();
  if (!clean) return [];

  const paragraphs = clean.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const chunks: { sectionIndex: number; text: string }[] = [];

  let buffer = '';
  let sectionIndex = 1;
  for (const para of paragraphs) {
    if (buffer.length + para.length + 2 > chunkSize && buffer.length > 0) {
      chunks.push({ sectionIndex, text: buffer.trim() });
      sectionIndex += 1;
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer.trim()) {
    chunks.push({ sectionIndex, text: buffer.trim() });
  }

  const stopWords = new Set([
    'the', 'and', 'for', 'that', 'this', 'with', 'from', 'what', 'when', 'where',
    'which', 'about', 'into', 'explain', 'summarize', 'summarise', 'does', 'have', 'are',
  ]);
  const queryTerms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const scored = chunks.map((ch) => {
    const lower = ch.text.toLowerCase();
    let score = 0;
    for (const term of queryTerms) {
      if (lower.includes(term)) {
        score += 2;
        const occurrences = lower.split(term).length - 1;
        score += Math.min(3, occurrences * 0.5);
      }
    }
    return { ...ch, score };
  });

  scored.sort((a, b) => b.score - a.score || a.sectionIndex - b.sectionIndex);
  const top = scored.slice(0, maxChunks);
  top.sort((a, b) => a.sectionIndex - b.sectionIndex);
  return top;
}

/**
 * Adaptive recommendation engine combining last learning position, custom subjects, knowledge gaps, flashcards, and profile.
 */
export function buildAdaptiveRecommendations(
  profile: LearnerProfile,
  workspace: UserWorkspaceData,
  nowMs: number = Date.now()
): AdaptiveRecommendation[] {
  const dismissed = new Set(workspace.dismissedRecommendationIds || []);
  const recs: AdaptiveRecommendation[] = [];

  // 1. Resume exact interactive AI Teacher step if in progress
  if (workspace.lastLearningPosition) {
    const pos = workspace.lastLearningPosition;
    recs.push({
      id: `rec_resume_${pos.courseId}_${pos.lessonId}`,
      title: `Resume Step ${pos.stepIndex + 1}/${pos.totalSteps}: ${pos.lessonTitle}`,
      reason: `Pick up right where you paused with your Personal AI Teacher in ${pos.subject}.`,
      actionLabel: 'Continue Lesson',
      destinationTab: 'lesson',
      payload: `${pos.courseId}::${pos.lessonId}`,
      priority: 'high',
    });
  }

  // 2. Open high-priority knowledge gaps or needs_revision topics
  const openGap = workspace.knowledgeGaps.find((g) => g.severity !== 'resolved');
  if (openGap) {
    recs.push({
      id: `rec_gap_${openGap.id}`,
      title: `Strengthen ${openGap.topic}`,
      reason: `Recommended because your ${openGap.evidenceSource} flagged "${openGap.recommendedPrerequisite}" as a prerequisite to reinforce.`,
      actionLabel: 'Inspect Gap',
      destinationTab: 'gaps',
      priority: openGap.severity === 'high' ? 'high' : 'medium',
    });
  }

  // 3. Due flashcards
  const dueCards = workspace.flashcards.filter(
    (f) => new Date(f.nextReviewAt).getTime() <= nowMs
  );
  if (dueCards.length > 0) {
    recs.push({
      id: `rec_flashcards_${dueCards.length}`,
      title: `Revise ${dueCards.length} Due Flashcard${dueCards.length === 1 ? '' : 's'}`,
      reason: 'Scheduled by your spaced-repetition engine right before memory decay accelerates.',
      actionLabel: 'Start Review',
      destinationTab: 'flashcards',
      priority: dueCards.length >= 5 ? 'high' : 'medium',
    });
  }

  // 4. Custom subject ready for first course or diagnostic
  const activeCustom = (workspace.customSubjects || []).find(
    (s) => s.status === 'active' && s.linkedCourseIds.length === 0
  );
  if (activeCustom) {
    recs.push({
      id: `rec_custom_subj_${activeCustom.id}`,
      title: `Start Learning ${activeCustom.name}`,
      reason: `Your custom subject has ${activeCustom.topics.length} mapped topics ready for an interactive AI course.`,
      actionLabel: 'Open Subjects',
      destinationTab: 'courses',
      priority: 'medium',
    });
  }

  // 5. Unfinished active course (if not already covered by resume card)
  const activeCourse = workspace.courses.find((c) =>
    c.modules.some((m) => m.chapters.some((ch) => ch.lessons.some((l) => !l.completed)))
  );
  if (activeCourse && !workspace.lastLearningPosition) {
    const nextLes = activeCourse.modules
      .flatMap((m) => m.chapters.flatMap((ch) => ch.lessons))
      .find((l) => !l.completed);
    if (nextLes) {
      recs.push({
        id: `rec_course_${activeCourse.id}_${nextLes.id}`,
        title: `Continue: ${nextLes.title}`,
        reason: `Next logical step in your "${activeCourse.title}" sequence (~${nextLes.estimatedMinutes} min).`,
        actionLabel: 'Open Lesson',
        destinationTab: 'lesson',
        payload: `${activeCourse.id}::${nextLes.id}`,
        priority: 'high',
      });
    }
  } else if (!activeCourse && profile.interests.length > 0) {
    const interest = profile.interests[0];
    recs.push({
      id: `rec_gen_${interest.toLowerCase()}`,
      title: `Generate Your First ${interest} Course`,
      reason: `Based on your selected interest in ${interest} and ${profile.dailyMinutes}-minute daily study pace.`,
      actionLabel: 'Create Course',
      destinationTab: 'courses',
      payload: `Complete ${interest} from foundational concepts to advanced applications`,
      priority: 'high',
    });
  }

  // 6. Unassessed diagnostic prompt
  if (profile.knowledgeProfile.topicMastery.length === 0) {
    recs.push({
      id: 'rec_first_quiz',
      title: 'Run a Quick Adaptive Check',
      reason: 'Your Knowledge Profile has no measured quiz evidence yet; one short check calibrates difficulty across stages 1–7.',
      actionLabel: 'Take Quiz',
      destinationTab: 'quizzes',
      priority: 'medium',
    });
  }

  return recs.filter((r) => !dismissed.has(r.id)).slice(0, 4);
}

/**
 * Per-user sliding window rate limiter for expensive server AI routes.
 */
const userAiWindows = new Map<string, number[]>();

export function checkUserAiRateLimit(
  userId: string,
  maxRequestsPerMinute = 20,
  nowMs: number = Date.now()
): { allowed: boolean; retryAfterSeconds: number } {
  const windowMs = 60 * 1000;
  const timestamps = (userAiWindows.get(userId) || []).filter((t) => nowMs - t < windowMs);
  if (timestamps.length >= maxRequestsPerMinute) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    userAiWindows.set(userId, timestamps);
    return { allowed: false, retryAfterSeconds };
  }
  timestamps.push(nowMs);
  userAiWindows.set(userId, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Configurable daily and monthly AI usage quotas per learner account.
 */
export const DAILY_AI_QUOTA = Math.max(20, Number(process.env.DAILY_AI_QUOTA) || 150);
export const MONTHLY_AI_QUOTA = Math.max(200, Number(process.env.MONTHLY_AI_QUOTA) || 2500);

export type AIUsageBucket =
  | 'tutorRequests'
  | 'coursePlans'
  | 'lessonsGenerated'
  | 'quizzesGenerated'
  | 'documentsAnalyzed'
  | 'noteAssists';

export function checkDailyMonthlyAiQuota(
  usage?: AIUsageStats,
  nowMs: number = Date.now()
): {
  allowed: boolean;
  reason?: string;
  dailyCount: number;
  dailyLimit: number;
  monthlyCount: number;
  monthlyLimit: number;
} {
  const nowIso = new Date(nowMs).toISOString();
  const todayKey = nowIso.slice(0, 10);
  const monthKey = nowIso.slice(0, 7);
  const dailyLimit = usage?.dailyLimit || DAILY_AI_QUOTA;
  const monthlyLimit = usage?.monthlyLimit || MONTHLY_AI_QUOTA;
  const dailyCount = usage?.dailyDate === todayKey ? usage.dailyCount || 0 : 0;
  const monthlyCount = usage?.monthlyKey === monthKey ? usage.monthlyCount || 0 : 0;

  if (dailyCount >= dailyLimit) {
    return {
      allowed: false,
      reason: `Daily AI learning quota (${dailyLimit} requests/day) reached. Quotas reset automatically at midnight UTC.`,
      dailyCount,
      dailyLimit,
      monthlyCount,
      monthlyLimit,
    };
  }
  if (monthlyCount >= monthlyLimit) {
    return {
      allowed: false,
      reason: `Monthly AI learning quota (${monthlyLimit} requests/month) reached. Quotas reset on the 1st of next month.`,
      dailyCount,
      dailyLimit,
      monthlyCount,
      monthlyLimit,
    };
  }
  return { allowed: true, dailyCount, dailyLimit, monthlyCount, monthlyLimit };
}

export function incrementAiUsageWithQuotas(
  usage: AIUsageStats | undefined,
  bucket: AIUsageBucket,
  nowIso: string = new Date().toISOString()
): AIUsageStats {
  const todayKey = nowIso.slice(0, 10);
  const monthKey = nowIso.slice(0, 7);
  const current: AIUsageStats = usage || {
    totalRequests: 0,
    tutorRequests: 0,
    coursePlans: 0,
    lessonsGenerated: 0,
    quizzesGenerated: 0,
    documentsAnalyzed: 0,
    noteAssists: 0,
    lastRequestAt: null,
  };
  const dailyCount = (current.dailyDate === todayKey ? current.dailyCount || 0 : 0) + 1;
  const monthlyCount = (current.monthlyKey === monthKey ? current.monthlyCount || 0 : 0) + 1;
  return {
    ...current,
    totalRequests: current.totalRequests + 1,
    [bucket]: (current[bucket] || 0) + 1,
    lastRequestAt: nowIso,
    dailyDate: todayKey,
    dailyCount,
    dailyLimit: current.dailyLimit || DAILY_AI_QUOTA,
    monthlyKey: monthKey,
    monthlyCount,
    monthlyLimit: current.monthlyLimit || MONTHLY_AI_QUOTA,
  };
}

/**
 * Automated Course Quality Validation & Repair Gate (runs before persisting any generated course).
 * Verifies curriculum completeness, deduplicates repeated lesson titles, guarantees non-empty
 * modules/chapters/lessons, checks progressive difficulty order, and computes a transparent score.
 */
export function validateAndRepairCourseQuality(course: Course): {
  course: Course;
  report: CourseQualityReport;
} {
  const repairedIssues: string[] = [];
  const checks: CourseQualityCheck[] = [];
  const seenLessonTitles = new Map<string, number>();

  // 1. Clean & deduplicate curriculum hierarchy
  const cleanedModules = (course.modules || [])
    .filter((m) => m && Array.isArray(m.chapters) && m.chapters.length > 0)
    .map((m, mIdx) => {
      const cleanedChapters = m.chapters
        .filter((ch) => ch && Array.isArray(ch.lessons) && ch.lessons.length > 0)
        .map((ch, cIdx) => {
          const cleanedLessons = ch.lessons.map((les, lIdx) => {
            const rawTitle = (les.title || `Lesson ${lIdx + 1}`).trim();
            const key = rawTitle.toLowerCase();
            const count = (seenLessonTitles.get(key) || 0) + 1;
            seenLessonTitles.set(key, count);
            let finalTitle = rawTitle;
            if (count > 1) {
              finalTitle = `${rawTitle} (Part ${count})`;
              repairedIssues.push(`Disambiguated duplicate lesson title "${rawTitle}" -> "${finalTitle}"`);
            }
            const cleanObjective =
              les.objective && les.objective.trim().length >= 12
                ? les.objective.trim()
                : `Apply and explain core concepts of ${finalTitle} in ${course.subject}.`;
            if (!les.objective || les.objective.trim().length < 12) {
              repairedIssues.push(`Strengthened missing objective for "${finalTitle}"`);
            }
            return {
              ...les,
              title: finalTitle,
              objective: cleanObjective,
              estimatedMinutes: Math.max(8, Math.min(90, Number(les.estimatedMinutes) || 15)),
            };
          });
          return {
            ...ch,
            title: (ch.title || `Chapter ${cIdx + 1}`).trim(),
            description:
              (ch.description || '').trim() ||
              `Focused exploration of ${ch.title || `Chapter ${cIdx + 1}`}.`,
            lessons: cleanedLessons,
          };
        });
      return {
        ...m,
        title: (m.title || `Module ${mIdx + 1}`).trim(),
        description:
          (m.description || '').trim() || `Structured progression through ${m.title || `Module ${mIdx + 1}`}.`,
        chapters: cleanedChapters,
      };
    })
    .filter((m) => m.chapters.length > 0);

  const allLessons = cleanedModules.flatMap((m) => m.chapters.flatMap((c) => c.lessons));
  const objectives = (course.learningObjectives || [])
    .map((o) => String(o || '').trim())
    .filter(Boolean);
  while (objectives.length < 3) {
    const fallback = `Master core concepts and problem-solving in ${course.subject} (Milestone ${objectives.length + 1}).`;
    objectives.push(fallback);
    repairedIssues.push('Added baseline learning objective to ensure at least 3 clear outcomes');
  }

  const description =
    course.description && course.description.trim().length >= 30
      ? course.description.trim()
      : `Structured, adaptive course in ${course.subject} covering ${course.title} with guided interactive teaching, worked examples, and mastery checkpoints.`;
  if (!course.description || course.description.trim().length < 30) {
    repairedIssues.push('Expanded sparse course description for clarity');
  }

  // Evaluate quality checks
  const hasDescription = description.length >= 30;
  checks.push({
    name: 'Course overview & scope',
    passed: hasDescription,
    detail: hasDescription ? 'Clear curriculum scope and rationale verified.' : 'Description too brief.',
  });

  const hasObjectives = objectives.length >= 3;
  checks.push({
    name: 'Measurable learning objectives',
    passed: hasObjectives,
    detail: `${objectives.length} concrete learning objectives verified.`,
  });

  const hasPrereqs = Array.isArray(course.prerequisites) && course.prerequisites.length > 0;
  checks.push({
    name: 'Prerequisite mapping',
    passed: hasPrereqs,
    detail: hasPrereqs
      ? `${course.prerequisites.length} prerequisite concept(s) explicitly mapped.`
      : 'No prerequisite concepts declared.',
  });

  const hasStructure = cleanedModules.length >= 2 && allLessons.length >= 4;
  checks.push({
    name: 'Multi-module curriculum depth',
    passed: hasStructure,
    detail: `${cleanedModules.length} modules and ${allLessons.length} structured lessons.`,
  });

  const allUnique = new Set(allLessons.map((l) => l.title.toLowerCase())).size === allLessons.length;
  checks.push({
    name: 'No duplicated lesson titles',
    passed: allUnique,
    detail: allUnique ? 'Every lesson has a distinct title and objective.' : 'Duplicate titles detected.',
  });

  const rank = { foundational: 1, intermediate: 2, advanced: 3 } as const;
  const firstHalf = allLessons.slice(0, Math.max(1, Math.floor(allLessons.length / 2)));
  const secondHalf = allLessons.slice(Math.max(1, Math.floor(allLessons.length / 2)));
  const avgFirst =
    firstHalf.reduce((s, l) => s + (rank[l.difficulty] || 2), 0) / Math.max(1, firstHalf.length);
  const avgSecond =
    secondHalf.reduce((s, l) => s + (rank[l.difficulty] || 2), 0) / Math.max(1, secondHalf.length);
  const progressiveOrder = allLessons.length <= 1 || avgSecond >= avgFirst - 0.15;
  checks.push({
    name: 'Progressive difficulty sequencing',
    passed: progressiveOrder,
    detail: progressiveOrder
      ? 'Difficulty progresses smoothly from foundational to applied mastery.'
      : 'Difficulty ordering varies across modules.',
  });

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);
  const report: CourseQualityReport = {
    score,
    passed: score >= 80 && cleanedModules.length > 0 && allLessons.length > 0,
    repairedIssues,
    checks,
    validatedAt: new Date().toISOString(),
  };

  return {
    course: {
      ...course,
      description,
      learningObjectives: objectives,
      modules: cleanedModules.length > 0 ? cleanedModules : course.modules,
      qualityReport: report,
    },
    report,
  };
}

/**
 * Database-Backed Knowledge Graph Builder.
 * Synthesizes Subject -> Topic -> Prerequisite Concept nodes and directed edges directly from
 * the student's measured TopicMastery, CustomSubjects, Courses, and KnowledgeGaps (no fake data).
 */
export function buildKnowledgeGraph(
  user: UserPublic,
  ws: UserWorkspaceData
): KnowledgeGraphData {
  const nodesMap = new Map<string, KnowledgeGraphNode>();
  const edgesMap = new Map<string, KnowledgeGraphEdge>();
  const subjectsSet = new Set<string>();

  const slug = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'item';

  const openGapTopics = new Set(
    (ws.knowledgeGaps || [])
      .filter((g) => g.severity !== 'resolved')
      .map((g) => `${g.subject.toLowerCase()}::${g.topic.toLowerCase()}`)
  );

  const masteryByKey = new Map<string, TopicMastery>();
  for (const tm of user.profile.knowledgeProfile.topicMastery || []) {
    masteryByKey.set(`${tm.subject.toLowerCase()}::${tm.topic.toLowerCase()}`, tm);
  }

  const ensureSubjectNode = (subjectName: string): string => {
    const clean = subjectName.trim() || 'General';
    subjectsSet.add(clean);
    const id = `subj_${slug(clean)}`;
    if (!nodesMap.has(id)) {
      const subjectTopics = (user.profile.knowledgeProfile.topicMastery || []).filter(
        (t) => t.subject.toLowerCase() === clean.toLowerCase() && t.evidenceCount > 0
      );
      const avgScore =
        subjectTopics.length > 0
          ? Math.round(subjectTopics.reduce((s, t) => s + t.score, 0) / subjectTopics.length)
          : null;
      const state: TopicMasteryStatus =
        avgScore === null
          ? 'not_started'
          : avgScore >= 85
            ? 'mastered'
            : avgScore >= 75
              ? 'proficient'
              : avgScore >= 50
                ? 'developing'
                : 'learning';
      nodesMap.set(id, {
        id,
        label: clean,
        kind: 'subject',
        subject: clean,
        masteryScore: avgScore,
        masteryState: state,
        evidenceCount: subjectTopics.reduce((s, t) => s + t.evidenceCount, 0),
        hasOpenGap: (ws.knowledgeGaps || []).some(
          (g) => g.severity !== 'resolved' && g.subject.toLowerCase() === clean.toLowerCase()
        ),
      });
    }
    return id;
  };

  const ensureTopicNode = (subjectName: string, topicName: string): string => {
    const subj = subjectName.trim() || 'General';
    const topic = topicName.trim();
    const subjId = ensureSubjectNode(subj);
    const id = `topic_${slug(subj)}_${slug(topic)}`;
    const tm = masteryByKey.get(`${subj.toLowerCase()}::${topic.toLowerCase()}`);
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        label: topic,
        kind: 'topic',
        subject: subj,
        masteryScore: tm && tm.evidenceCount > 0 ? tm.score : null,
        masteryState: tm ? normalizeMasteryStatus(tm) : 'not_started',
        evidenceCount: tm ? tm.evidenceCount : 0,
        hasOpenGap: openGapTopics.has(`${subj.toLowerCase()}::${topic.toLowerCase()}`),
      });
    }
    const edgeId = `e_${subjId}_${id}`;
    if (!edgesMap.has(edgeId)) {
      edgesMap.set(edgeId, { id: edgeId, source: subjId, target: id, relation: 'contains' });
    }
    return id;
  };

  const linkPrerequisite = (subjectName: string, topicId: string, prereqLabel: string) => {
    const cleanPrereq = prereqLabel.trim();
    if (!cleanPrereq) return;
    const subj = subjectName.trim() || 'General';
    const preId = `pre_${slug(subj)}_${slug(cleanPrereq)}`;
    const tm = masteryByKey.get(`${subj.toLowerCase()}::${cleanPrereq.toLowerCase()}`);
    if (!nodesMap.has(preId)) {
      nodesMap.set(preId, {
        id: preId,
        label: cleanPrereq,
        kind: 'prerequisite',
        subject: subj,
        masteryScore: tm && tm.evidenceCount > 0 ? tm.score : null,
        masteryState: tm ? normalizeMasteryStatus(tm) : 'not_started',
        evidenceCount: tm ? tm.evidenceCount : 0,
        hasOpenGap: openGapTopics.has(`${subj.toLowerCase()}::${cleanPrereq.toLowerCase()}`),
      });
    }
    const edgeId = `e_${topicId}_req_${preId}`;
    if (!edgesMap.has(edgeId)) {
      edgesMap.set(edgeId, { id: edgeId, source: topicId, target: preId, relation: 'requires' });
    }
  };

  // 1. Measured Topic Mastery entries
  for (const tm of user.profile.knowledgeProfile.topicMastery || []) {
    const tId = ensureTopicNode(tm.subject, tm.topic);
    for (const pre of tm.identifiedPrerequisites || []) {
      linkPrerequisite(tm.subject, tId, pre);
    }
  }

  // 2. Knowledge Gaps
  for (const gap of ws.knowledgeGaps || []) {
    const tId = ensureTopicNode(gap.subject, gap.topic);
    if (gap.recommendedPrerequisite) {
      linkPrerequisite(gap.subject, tId, gap.recommendedPrerequisite);
    }
  }

  // 3. Custom Subjects & their mapped topics/prerequisites
  for (const cs of ws.customSubjects || []) {
    if (cs.status === 'archived') continue;
    ensureSubjectNode(cs.name);
    for (const topic of cs.topics || []) {
      const tId = ensureTopicNode(cs.name, topic.title);
      for (const pre of cs.prerequisites || []) {
        linkPrerequisite(cs.name, tId, pre);
      }
    }
  }

  // 4. Enrolled Courses & their prerequisites
  for (const course of ws.courses || []) {
    const tId = ensureTopicNode(course.subject, course.title);
    for (const pre of course.prerequisites || []) {
      linkPrerequisite(course.subject, tId, pre.topic);
    }
  }

  const nodes = Array.from(nodesMap.values());
  const edges = Array.from(edgesMap.values());

  return {
    subjects: Array.from(subjectsSet).sort(),
    nodes,
    edges,
    summary: {
      subjectCount: nodes.filter((n) => n.kind === 'subject').length,
      topicCount: nodes.filter((n) => n.kind === 'topic').length,
      prerequisiteCount: nodes.filter((n) => n.kind === 'prerequisite').length,
      masteredCount: nodes.filter(
        (n) => n.kind === 'topic' && (n.masteryState === 'mastered' || n.masteryState === 'proficient')
      ).length,
      needsAttentionCount: nodes.filter(
        (n) =>
          n.hasOpenGap ||
          n.masteryState === 'needs_revision' ||
          (n.kind === 'topic' && n.masteryScore !== null && n.masteryScore < 65)
      ).length,
    },
    generatedAt: new Date().toISOString(),
  };
}

// ============================================================
// PERSONAL LEARNING TWIN (PLT) & MISCONCEPTION INTELLIGENCE 2.0
// ============================================================

const ARCHETYPE_LABELS: Record<string, string> = {
  elementary_school: 'Primary / Elementary School Student',
  middle_school: 'Middle School Student',
  high_school: 'High School Student',
  undergraduate: 'College / Undergraduate Student',
  graduate: 'Graduate Student',
  researcher: 'Academic / Independent Researcher',
  teacher_educator: 'Teacher / Educator',
  certification_candidate: 'Exam / Certification Candidate',
  skill_builder: 'Career & Technical Skill Builder',
  language_learner: 'Language & Communication Learner',
  professional: 'Working Professional',
  self_learner: 'Independent Self-Learner',
  lifelong_learner: 'Lifelong Curiosity Learner',
  exam_prep: 'Competitive Exam Candidate',
};

export function createDefaultTwinState(profile?: LearnerProfile): LearningTwinState {
  const bg = profile?.educationBackground || 'self_learner';
  let defaultStyle: TeacherTeachingStyle = 'step_by_step';
  if (bg === 'researcher' || bg === 'graduate') defaultStyle = 'academic';
  else if (bg === 'elementary_school' || bg === 'middle_school') defaultStyle = 'analogy';
  else if (bg === 'certification_candidate' || bg === 'exam_prep') defaultStyle = 'exam_prep';
  else if (bg === 'skill_builder' || bg === 'professional') defaultStyle = 'practical';
  else if (bg === 'language_learner') defaultStyle = 'socratic';

  return {
    preferredTeachingStyle: defaultStyle,
    preferredPace: 'balanced',
    voiceSpeed: 1.0,
    voiceLanguage: profile?.preferredLanguage || 'English',
    autoSpeakTeacher: false,
    confidenceRatings: [],
    misconceptions: [],
    updatedAt: new Date().toISOString(),
  };
}

export function getOrInitTwinState(profile: LearnerProfile): LearningTwinState {
  const fallback = createDefaultTwinState(profile);
  const existing = profile.knowledgeProfile?.learningTwinState;
  if (!existing) return fallback;
  return {
    ...fallback,
    ...existing,
    confidenceRatings: Array.isArray(existing.confidenceRatings) ? existing.confidenceRatings : [],
    misconceptions: Array.isArray(existing.misconceptions) ? existing.misconceptions : [],
  };
}

export function upsertConfidenceCalibration(
  current: TopicConfidenceCalibration[],
  params: {
    subject: string;
    topic: string;
    selfConfidence: number;
    measuredAccuracy: number;
    nowIso?: string;
  }
): TopicConfidenceCalibration[] {
  const nowIso = params.nowIso || new Date().toISOString();
  const conf = Math.max(0, Math.min(100, Math.round(params.selfConfidence)));
  const acc = Math.max(0, Math.min(100, Math.round(params.measuredAccuracy)));
  const delta = conf - acc;
  const label: TopicConfidenceCalibration['calibrationLabel'] =
    delta >= 20
      ? 'overconfident_blind_spot'
      : delta <= -20
        ? 'underconfident_strong'
        : 'well_calibrated';

  const key = `${params.subject.trim().toLowerCase()}::${params.topic.trim().toLowerCase()}`;
  const entry: TopicConfidenceCalibration = {
    subject: params.subject.trim() || 'General',
    topic: params.topic.trim() || 'Concept',
    selfConfidence: conf,
    measuredAccuracy: acc,
    gapDelta: delta,
    calibrationLabel: label,
    updatedAt: nowIso,
  };
  const next = [...current];
  const idx = next.findIndex(
    (c) => `${c.subject.trim().toLowerCase()}::${c.topic.trim().toLowerCase()}` === key
  );
  if (idx >= 0) next[idx] = entry;
  else next.unshift(entry);
  return next.slice(0, 60);
}

export function upsertMisconceptionRecord(
  current: MisconceptionRecord[],
  record: MisconceptionRecord
): MisconceptionRecord[] {
  const next = [
    record,
    ...current.filter(
      (m) =>
        !(
          m.subject.toLowerCase() === record.subject.toLowerCase() &&
          m.topic.toLowerCase() === record.topic.toLowerCase() &&
          m.category === record.category &&
          !m.resolved
        )
    ),
  ];
  return next.slice(0, 80);
}

export function inferMisconceptionCategoryFallback(text: string): MisconceptionCategory {
  const lower = (text || '').toLowerCase();
  if (/prereq|foundation|earlier|basic|before/.test(lower)) return 'missing_prerequisite';
  if (/formula|equation|law|substitute|wrong formula/.test(lower)) return 'misapplied_formula';
  if (/arithmetic|sign|multiply|divide|calculat|unit/.test(lower)) return 'calculation_error';
  if (/assum|always|never|only when/.test(lower)) return 'incorrect_assumption';
  if (/misread|question ask|instead of|confused what/.test(lower)) return 'question_misinterpretation';
  if (/incomplete|partial|missed step|stopped early/.test(lower)) return 'incomplete_reasoning';
  if (/wording|vocab|terminology|meaning|language/.test(lower)) return 'language_comprehension';
  return 'conceptual_misunderstanding';
}

export function buildPersonalLearningTwin(
  user: UserPublic,
  workspace: UserWorkspaceData,
  nowMs: number = Date.now()
): PersonalLearningTwin {
  const profile = user.profile;
  const twinState = getOrInitTwinState(profile);
  const topics = (profile.knowledgeProfile?.topicMastery || []).map((t) => ({
    ...t,
    status: normalizeMasteryStatus(t, nowMs) as TopicMasteryStatus,
  }));

  const measuredTopics = topics.filter((t) => t.evidenceCount > 0);
  const overallMasteryScore =
    measuredTopics.length > 0
      ? Math.round(measuredTopics.reduce((s, t) => s + t.score, 0) / measuredTopics.length)
      : 0;
  const masteredCount = topics.filter(
    (t) => t.status === 'mastered' || t.status === 'proficient' || t.status === 'strong'
  ).length;
  const developingCount = topics.filter(
    (t) => t.status === 'developing' || t.status === 'learning'
  ).length;
  const needsAttentionCount = topics.filter(
    (t) => t.status === 'needs_revision' || t.status === 'needs_practice' || (t.evidenceCount > 0 && t.score < 60)
  ).length;

  // Learning Velocity (last 7 days)
  const dayMs = 24 * 60 * 60 * 1000;
  const weekCutoff = nowMs - 7 * dayMs;
  const weekEvents = (workspace.activityLog || []).filter(
    (e) => new Date(e.timestamp).getTime() >= weekCutoff
  );
  const lessonsPerWeek = weekEvents.filter((e) => e.type === 'lesson_completed').length;
  const minutesLast7Days = weekEvents.reduce((s, e) => s + Math.max(0, e.minutesSpent || 0), 0);
  const streakInfo = calculateLearningStreak(workspace.activityLog || [], nowMs);
  const consistencyPercent = Math.round((streakInfo.activeDaysLast7 / 7) * 100);
  const velocityLabel: PersonalLearningTwin['learningVelocity']['velocityLabel'] =
    minutesLast7Days >= (profile.dailyMinutes || 30) * 5
      ? 'Accelerating'
      : streakInfo.activeDaysLast7 >= 3
        ? 'Steady'
        : minutesLast7Days > 0
          ? 'Building Momentum'
          : 'Paused';

  // Retention Decay Alerts (Ebbinghaus decay estimate based on days since last assessment)
  const retentionDecayAlerts: RetentionDecayAlert[] = measuredTopics
    .map((t) => {
      const lastMs = new Date(t.lastAssessedAt || t.lastUpdated || nowMs).getTime();
      const daysSince = Math.max(0, Math.floor((nowMs - lastMs) / dayMs));
      const stabilityDays = Math.max(5, (t.correctStreak || 0) * 4 + (t.score >= 85 ? 10 : 5));
      const retentionPct = Math.max(
        18,
        Math.min(99, Math.round(100 * Math.exp(-daysSince / stabilityDays)))
      );
      if (daysSince < 5 && retentionPct >= 82 && t.status !== 'needs_revision') return null;
      return {
        subject: t.subject,
        topic: t.topic,
        currentScore: t.score,
        daysSinceLastReview: daysSince,
        estimatedRetentionPct: retentionPct,
        urgency: (retentionPct < 65 || t.status === 'needs_revision' ? 'high' : 'moderate') as
          | 'high'
          | 'moderate',
        recommendedAction:
          retentionPct < 65
            ? `Run a 5-minute active recall check on ${t.topic} before deeper topics drift.`
            : `Quick spaced-repetition refresh in ${t.subject} will lock ${t.topic} above 85% retention.`,
      };
    })
    .filter((a): a is RetentionDecayAlert => a !== null)
    .sort((a, b) => a.estimatedRetentionPct - b.estimatedRetentionPct)
    .slice(0, 6);

  // Prerequisite Root-Cause Chains
  const prerequisiteChains: PrerequisiteChainItem[] = [];
  const seenPrereqKeys = new Set<string>();
  for (const t of topics) {
    if ((t.evidenceCount > 0 && t.score < 70) || t.status === 'needs_revision') {
      const root = t.identifiedPrerequisites?.[0];
      if (root) {
        const k = `${t.subject.toLowerCase()}::${t.topic.toLowerCase()}`;
        if (!seenPrereqKeys.has(k)) {
          seenPrereqKeys.add(k);
          prerequisiteChains.push({
            targetTopic: t.topic,
            targetSubject: t.subject,
            targetScore: t.score,
            likelyRootPrerequisite: root,
            rationale: `Measured ${t.score}% accuracy on "${t.topic}" points back to reinforcing "${root}" first.`,
            bridgeActionLabel: `Bridge "${root}"`,
          });
        }
      }
    }
  }
  for (const g of workspace.knowledgeGaps || []) {
    if (g.severity === 'resolved' || !g.recommendedPrerequisite) continue;
    const k = `${g.subject.toLowerCase()}::${g.topic.toLowerCase()}`;
    if (!seenPrereqKeys.has(k)) {
      seenPrereqKeys.add(k);
      prerequisiteChains.push({
        targetTopic: g.topic,
        targetSubject: g.subject,
        targetScore: 45,
        likelyRootPrerequisite: g.recommendedPrerequisite,
        rationale: g.misconceptionSummary,
        bridgeActionLabel: `Review "${g.recommendedPrerequisite}"`,
      });
    }
  }

  // Merge unresolved misconceptions with open knowledgeGaps for completeness
  const misconceptions: MisconceptionRecord[] = [...twinState.misconceptions];
  for (const gap of workspace.knowledgeGaps || []) {
    const alreadyMapped = misconceptions.some(
      (m) =>
        m.subject.toLowerCase() === gap.subject.toLowerCase() &&
        m.topic.toLowerCase() === gap.topic.toLowerCase()
    );
    if (!alreadyMapped && gap.severity !== 'resolved') {
      misconceptions.push({
        id: `m_${gap.id}`,
        subject: gap.subject,
        topic: gap.topic,
        category: inferMisconceptionCategoryFallback(gap.misconceptionSummary),
        whatWentWrong: gap.misconceptionSummary,
        whyIncorrect: `Observed during ${gap.evidenceSource}.`,
        prerequisiteLink: gap.recommendedPrerequisite || gap.topic,
        clearerExplanation: `Review the core prerequisite "${gap.recommendedPrerequisite || gap.topic}" step-by-step and verify with one targeted problem.`,
        verificationQuestion: `In your own words, explain why "${gap.recommendedPrerequisite || gap.topic}" is needed before solving "${gap.topic}".`,
        resolved: false,
        evidenceSource: gap.evidenceSource,
        detectedAt: gap.detectedAt,
      });
    }
  }

  // Confidence calibration aggregation
  const calTopics = twinState.confidenceRatings;
  const averageSelfConfidence =
    calTopics.length > 0
      ? Math.round(calTopics.reduce((s, c) => s + c.selfConfidence, 0) / calTopics.length)
      : null;
  const averageMeasuredAccuracy =
    calTopics.length > 0
      ? Math.round(calTopics.reduce((s, c) => s + c.measuredAccuracy, 0) / calTopics.length)
      : null;
  const avgDelta =
    averageSelfConfidence !== null && averageMeasuredAccuracy !== null
      ? averageSelfConfidence - averageMeasuredAccuracy
      : 0;
  const overallCalibration: PersonalLearningTwin['confidenceCalibration']['overallCalibration'] =
    calTopics.length === 0
      ? 'uncalibrated'
      : avgDelta >= 15
        ? 'overconfident_trend'
        : avgDelta <= -15
          ? 'underconfident_trend'
          : 'well_calibrated';

  // Recommended adaptive teaching style
  let recommendedTeachingStyle: TeacherTeachingStyle = twinState.preferredTeachingStyle;
  let recommendedStyleReason =
    'Matched to your declared learner archetype and recent comprehension signals.';
  const openMisconceptionsCount = misconceptions.filter((m) => !m.resolved).length;
  if (overallCalibration === 'overconfident_trend') {
    recommendedTeachingStyle = 'socratic';
    recommendedStyleReason =
      'Calibration signals suggest Socratic questioning to test hidden assumptions before advancing.';
  } else if (openMisconceptionsCount >= 2 || needsAttentionCount >= 2) {
    recommendedTeachingStyle = 'visual';
    recommendedStyleReason =
      'Multiple developing concepts benefit from visual diagrams and concrete step-by-step scaffolding.';
  } else if ((profile.examGoals || []).length > 0) {
    recommendedTeachingStyle = 'exam_prep';
    recommendedStyleReason =
      'Active exam/certification goals favor high-yield marking-scheme framing and timed checks.';
  }

  const strengths = measuredTopics
    .filter((t) => t.score >= 75)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((t) => `${t.topic} (${t.subject} · ${t.score}%)`);

  const weakAreas = measuredTopics
    .filter((t) => t.score < 70 || t.status === 'needs_revision')
    .sort((a, b) => a.score - b.score)
    .slice(0, 6)
    .map((t) => ({ subject: t.subject, topic: t.topic, score: t.score, status: t.status }));

  return {
    generatedAt: new Date(nowMs).toISOString(),
    learnerArchetype: ARCHETYPE_LABELS[profile.educationBackground] || 'Universal Learner',
    preferredTeachingStyle: twinState.preferredTeachingStyle,
    recommendedTeachingStyle,
    recommendedStyleReason,
    preferredPace: twinState.preferredPace,
    voiceSpeed: twinState.voiceSpeed,
    voiceLanguage: twinState.voiceLanguage || profile.preferredLanguage || 'English',
    autoSpeakTeacher: twinState.autoSpeakTeacher,
    masterySummary: {
      overallMasteryScore,
      measuredTopicsCount: measuredTopics.length,
      masteredCount,
      developingCount,
      needsAttentionCount,
    },
    learningVelocity: {
      lessonsPerWeek,
      minutesLast7Days,
      activeDaysLast7: streakInfo.activeDaysLast7,
      consistencyPercent,
      velocityLabel,
    },
    confidenceCalibration: {
      averageSelfConfidence,
      averageMeasuredAccuracy,
      overallCalibration,
      topics: calTopics,
    },
    retentionDecayAlerts,
    prerequisiteChains: prerequisiteChains.slice(0, 6),
    misconceptions,
    strengths,
    weakAreas,
  };
}


