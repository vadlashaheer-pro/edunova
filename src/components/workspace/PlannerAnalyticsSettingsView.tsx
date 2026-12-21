import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  ExternalLink,
  FileDown,
  Files,
  FolderPlus,
  History,
  Layers,
  Loader2,
  Moon,
  NotebookPen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import type {
  EducationBackground,
  ExternalResource,
  InstitutionType,
  LearningGoal,
  NotificationPreferences,
  ProgressReportData,
  ThemeMode,
  UserPublic,
  UserWorkspaceData,
} from '../../../shared/types';
import { api, type PortableAccountBackup } from '../../lib/api';
import { saveProgressReportToFirestore } from '../../lib/firebase';
import type { CloudSyncStatus } from '../../lib/firestoreSync';
import { downloadProgressReportPdf } from '../../lib/pdfReport';
import { Button, Card, Input, Modal, Select, StatusLabel } from '../ui/Primitives';
import { getCourseProgress, type WorkspaceTab } from './DashboardView';

interface PlannerAnalyticsSettingsViewProps {
  mode: 'planner' | 'analytics' | 'library' | 'achievements' | 'settings';
  user: UserPublic;
  workspace: UserWorkspaceData;
  theme: ThemeMode;
  cloudSyncStatus?: CloudSyncStatus;
  onForceCloudSync?: () => Promise<void>;
  onCreateCloudBackup?: (label?: string) => Promise<void>;
  onRestoreAccountBackup?: (backup: PortableAccountBackup) => Promise<void>;
  onToggleTheme: () => void;
  onUserUpdated: (user: UserPublic) => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onOpenCourse: (courseId: string) => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onRetakeAssessment: () => void;
  onAccountDeleted?: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const GOAL_METRIC_LABELS: Record<LearningGoal['metric'], string> = {
  minutes_weekly: 'Minutes studied (last 7 days)',
  lessons_completed: 'Lessons completed (total)',
  quizzes_completed: 'Quizzes completed (total)',
  flashcards_reviewed: 'Flashcards reviewed (total)',
};

export function PlannerAnalyticsSettingsView({
  mode,
  user,
  workspace,
  theme,
  cloudSyncStatus,
  onForceCloudSync,
  onCreateCloudBackup,
  onRestoreAccountBackup,
  onToggleTheme,
  onUserUpdated,
  onWorkspaceUpdated,
  onOpenCourse,
  onNavigate,
  onRetakeAssessment,
  onAccountDeleted,
  onNotify,
}: PlannerAnalyticsSettingsViewProps) {
  // Planner state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubject, setTaskSubject] = useState(user.profile.interests[0] || 'General');
  const [taskDate, setTaskDate] = useState(new Date().toISOString().slice(0, 10));
  const [taskMins, setTaskMins] = useState(user.profile.dailyMinutes || 30);
  const [taskPriority, setTaskPriority] = useState<'high' | 'medium' | 'low'>('medium');
  const [generatingPlan, setGeneratingPlan] = useState(false);

  // Library state (Search + Collections + Saved OER)
  const [libSearch, setLibSearch] = useState('');
  const [newColName, setNewColName] = useState('');
  const [creatingCol, setCreatingCol] = useState(false);
  const [catalogResources, setCatalogResources] = useState<ExternalResource[]>([]);

  // Goals state
  const [goalTitle, setGoalTitle] = useState('');
  const [goalSubject, setGoalSubject] = useState(user.profile.interests[0] || 'All Subjects');
  const [goalMetric, setGoalMetric] = useState<LearningGoal['metric']>('minutes_weekly');
  const [goalTarget, setGoalTarget] = useState(120);
  const [creatingGoal, setCreatingGoal] = useState(false);

  // Analytics Progress Report & Filters state
  const [reportPeriod, setReportPeriod] = useState<'weekly' | 'monthly'>('weekly');
  const [analyticsRange, setAnalyticsRange] = useState<'all' | '7d' | '30d'>('all');
  const [analyticsSubject, setAnalyticsSubject] = useState<string>('all');
  const [progressReport, setProgressReport] = useState<ProgressReportData | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false);

  // Settings & Accessibility state
  const [sName, setSName] = useState(user.profile.fullName);
  const [sLang, setSLang] = useState(user.profile.preferredLanguage);
  const [sBg, setSBg] = useState<EducationBackground>(user.profile.educationBackground);
  const [sStage, setSStage] = useState(user.profile.currentStageLabel);
  const [sClassOrGrade, setSClassOrGrade] = useState(
    user.profile.classOrGrade || user.profile.currentStageLabel || ''
  );
  const [sInstitution, setSInstitution] = useState<InstitutionType>(
    user.profile.institutionType || 'school'
  );
  const [sEduSystem, setSEduSystem] = useState(user.profile.educationSystem || '');
  const [sExamGoals, setSExamGoals] = useState((user.profile.examGoals || []).join(', '));
  const [sDaily, setSDaily] = useState(user.profile.dailyMinutes);
  const [savingSettings, setSavingSettings] = useState(false);

  const [textScale, setTextScale] = useState<'standard' | 'large' | 'xlarge'>(() => {
    try {
      const v = localStorage.getItem('edunova_text_scale');
      return v === 'large' || v === 'xlarge' ? v : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [highContrast, setHighContrast] = useState<boolean>(() => {
    try {
      return localStorage.getItem('edunova_high_contrast') === 'true';
    } catch {
      return false;
    }
  });
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [creatingCheckpoint, setCreatingCheckpoint] = useState(false);
  const [pendingRestoreBackup, setPendingRestoreBackup] = useState<PortableAccountBackup | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize =
      textScale === 'xlarge' ? '18px' : textScale === 'large' ? '17px' : '16px';
    try {
      localStorage.setItem('edunova_text_scale', textScale);
    } catch {
      // ignore
    }
  }, [textScale]);

  useEffect(() => {
    document.documentElement.classList.toggle('high-contrast', highContrast);
    try {
      localStorage.setItem('edunova_high_contrast', String(highContrast));
    } catch {
      // ignore
    }
  }, [highContrast]);

  useEffect(() => {
    if (mode !== 'library') return;
    let active = true;
    api
      .getCatalog()
      .then((res) => {
        if (active) setCatalogResources(res.resources || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'analytics') return;
    let active = true;
    setLoadingReport(true);
    api
      .getProgressReport(reportPeriod)
      .then((res) => {
        if (active) setProgressReport(res.report);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingReport(false);
      });
    return () => {
      active = false;
    };
  }, [mode, reportPeriod, workspace.activityLog.length, workspace.quizAttempts.length]);

  // Real derived Analytics data (dynamically filtered by date range & subject)
  const analyticsSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const t of user.profile.knowledgeProfile.topicMastery) set.add(t.subject);
    for (const e of workspace.activityLog) if (e.subject) set.add(e.subject);
    for (const q of workspace.quizAttempts) if (q.subject) set.add(q.subject);
    return Array.from(set).sort();
  }, [user.profile.knowledgeProfile.topicMastery, workspace.activityLog, workspace.quizAttempts]);

  const analyticsCutoffMs = useMemo(() => {
    if (analyticsRange === '7d') return Date.now() - 7 * 24 * 60 * 60 * 1000;
    if (analyticsRange === '30d') return Date.now() - 30 * 24 * 60 * 60 * 1000;
    return 0;
  }, [analyticsRange]);

  const filteredActivity = useMemo(
    () =>
      workspace.activityLog.filter((e) => {
        const matchTime =
          analyticsCutoffMs === 0 || new Date(e.timestamp).getTime() >= analyticsCutoffMs;
        const matchSubj = analyticsSubject === 'all' || e.subject === analyticsSubject;
        return matchTime && matchSubj;
      }),
    [workspace.activityLog, analyticsCutoffMs, analyticsSubject]
  );

  const filteredQuizzes = useMemo(
    () =>
      workspace.quizAttempts.filter((q) => {
        const matchTime =
          analyticsCutoffMs === 0 || new Date(q.completedAt).getTime() >= analyticsCutoffMs;
        const matchSubj = analyticsSubject === 'all' || q.subject === analyticsSubject;
        return matchTime && matchSubj;
      }),
    [workspace.quizAttempts, analyticsCutoffMs, analyticsSubject]
  );

  const filteredMastery = useMemo(
    () =>
      user.profile.knowledgeProfile.topicMastery.filter(
        (t) => analyticsSubject === 'all' || t.subject === analyticsSubject
      ),
    [user.profile.knowledgeProfile.topicMastery, analyticsSubject]
  );

  const masteryChartData = useMemo(
    () =>
      filteredMastery.slice(0, 8).map((t) => ({
        name: t.topic.length > 18 ? `${t.topic.slice(0, 16)}…` : t.topic,
        score: t.score,
      })),
    [filteredMastery]
  );

  const studyBySubjectData = useMemo(() => {
    const map = new Map<string, number>();
    for (const evt of filteredActivity) {
      map.set(evt.subject, (map.get(evt.subject) || 0) + (evt.minutesSpent || 0));
    }
    return Array.from(map.entries()).map(([subject, minutes]) => ({ subject, minutes }));
  }, [filteredActivity]);

  // Real derived Achievements & Goal metrics
  const lessonsDoneTotal = useMemo(
    () => workspace.courses.reduce((s, c) => s + getCourseProgress(c).completed, 0),
    [workspace.courses]
  );
  const cardsReviewedTotal = useMemo(
    () => workspace.activityLog.filter((e) => e.type === 'flashcard_reviewed').length,
    [workspace.activityLog]
  );
  const weeklyMinutesTotal = useMemo(() => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return workspace.activityLog
      .filter((e) => new Date(e.timestamp).getTime() >= cutoff)
      .reduce((s, e) => s + (e.minutesSpent || 0), 0);
  }, [workspace.activityLog]);

  const achievements = useMemo(() => {
    const resolvedGaps = workspace.knowledgeGaps.filter((g) => g.severity === 'resolved').length;
    return [
      {
        id: 'ach_onboarding',
        title: 'Knowledge Profile Calibrated',
        desc: 'Completed onboarding and configured your personalised learner profile.',
        unlocked: user.profile.onboardingCompleted,
      },
      {
        id: 'ach_first_course',
        title: 'Curriculum Architect',
        desc: 'Generated or enrolled in your first structured EduNova course.',
        unlocked: workspace.courses.length >= 1,
      },
      {
        id: 'ach_first_lesson',
        title: 'First Milestone Mastered',
        desc: 'Completed your first full lesson inside the interactive lesson environment.',
        unlocked: lessonsDoneTotal >= 1,
      },
      {
        id: 'ach_quiz',
        title: 'Evidence-Based Learner',
        desc: 'Completed a diagnostic quiz to verify real topic mastery.',
        unlocked: workspace.quizAttempts.length >= 1,
      },
      {
        id: 'ach_gap_closed',
        title: 'Prerequisite Bridge Builder',
        desc: 'Detected and resolved a conceptual knowledge gap.',
        unlocked: resolvedGaps >= 1,
      },
      {
        id: 'ach_recall',
        title: 'Active Recall Momentum',
        desc: 'Reviewed 5 or more spaced-repetition flashcards.',
        unlocked: cardsReviewedTotal >= 5,
      },
      {
        id: 'ach_focus',
        title: 'Deep Focus Practitioner',
        desc: 'Logged at least one verified Focus Mode Pomodoro session.',
        unlocked: (workspace.focusSessions || []).length >= 1,
      },
      {
        id: 'ach_deep_learner',
        title: 'Deep Focus Scholar',
        desc: 'Completed 5 or more structured lessons across your courses.',
        unlocked: lessonsDoneTotal >= 5,
      },
    ];
  }, [user.profile.onboardingCompleted, workspace, lessonsDoneTotal, cardsReviewedTotal]);

  function computeGoalCurrent(metric: LearningGoal['metric']): number {
    switch (metric) {
      case 'minutes_weekly':
        return weeklyMinutesTotal;
      case 'lessons_completed':
        return lessonsDoneTotal;
      case 'quizzes_completed':
        return workspace.quizAttempts.length;
      case 'flashcards_reviewed':
        return cardsReviewedTotal;
    }
  }

  // ========================================================
  // STUDY PLANNER
  // ========================================================
  if (mode === 'planner') {
    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Intelligent Study Planner
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Aligned to your{' '}
              <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                {user.profile.dailyMinutes} min/day
              </span>{' '}
              study budget, active courses, and priority knowledge gaps.
            </p>
          </div>
          <Button
            variant="primary"
            loading={generatingPlan}
            onClick={async () => {
              setGeneratingPlan(true);
              try {
                const res = await api.generateStudyPlan();
                onWorkspaceUpdated(res.workspace);
                onNotify('success', `Scheduled ${res.tasks.length} personalised study sessions.`);
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'Unable to build plan.');
              } finally {
                setGeneratingPlan(false);
              }
            }}
          >
            <Sparkles className="w-4 h-4" />
            Generate 5-Day AI Plan
          </Button>
        </div>

        <Card className="p-6 space-y-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Add Study Session</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!taskTitle.trim()) return;
              try {
                const res = await api.createStudyTask({
                  title: taskTitle.trim(),
                  subject: taskSubject.trim() || 'General',
                  scheduledDate: taskDate,
                  durationMinutes: taskMins,
                  priority: taskPriority,
                });
                onWorkspaceUpdated(res.workspace);
                setTaskTitle('');
                onNotify('success', 'Study session scheduled.');
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'Could not add task.');
              }
            }}
            className="grid sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Session Title</label>
              <Input
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="e.g., Review Newton's 2nd Law examples"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Subject</label>
              <Input value={taskSubject} onChange={(e) => setTaskSubject(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Date</label>
              <Input type="date" value={taskDate} onChange={(e) => setTaskDate(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Minutes</label>
              <Input
                type="number"
                min={10}
                max={240}
                value={taskMins}
                onChange={(e) => setTaskMins(Number(e.target.value))}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary" className="w-full">
                <Plus className="w-4 h-4" /> Schedule
              </Button>
            </div>
          </form>
        </Card>

        {/* Study Strategist: Weakness-Aware Accept / Modify / Reject Proposals */}
        {(() => {
          const proposedTasks: {
            id: string;
            title: string;
            subject: string;
            reason: string;
            minutes: number;
            priority: 'high' | 'medium';
          }[] = [];
          const openGap = workspace.knowledgeGaps.find((g) => g.severity !== 'resolved');
          if (openGap) {
            proposedTasks.push({
              id: `prop_gap_${openGap.id}`,
              title: `Repair prerequisite: ${openGap.recommendedPrerequisite || openGap.topic}`,
              subject: openGap.subject,
              reason: `Addresses open misconception in "${openGap.topic}".`,
              minutes: Math.min(45, Math.max(15, user.profile.dailyMinutes)),
              priority: 'high',
            });
          }
          const dueCount = workspace.flashcards.filter(
            (f) => new Date(f.nextReviewAt).getTime() <= Date.now()
          ).length;
          if (dueCount > 0) {
            proposedTasks.push({
              id: 'prop_cards_due',
              title: `Spaced-repetition sprint (${dueCount} cards due)`,
              subject: workspace.flashcards[0]?.subject || user.profile.interests[0] || 'Revision',
              reason: 'Clears memory decay backlog before intervals lapse.',
              minutes: 15,
              priority: 'high',
            });
          }
          const nextCourse = workspace.courses.find((c) =>
            c.modules.some((m) => m.chapters.some((ch) => ch.lessons.some((l) => !l.completed)))
          );
          if (nextCourse) {
            const nextLes = nextCourse.modules
              .flatMap((m) => m.chapters.flatMap((ch) => ch.lessons))
              .find((l) => !l.completed);
            if (nextLes) {
              proposedTasks.push({
                id: `prop_les_${nextLes.id}`,
                title: `Interactive lesson: ${nextLes.title}`,
                subject: nextCourse.subject,
                reason: `Next uncompleted step in "${nextCourse.title}".`,
                minutes: nextLes.estimatedMinutes || 20,
                priority: 'medium',
              });
            }
          }
          const existingTitles = new Set(workspace.studyTasks.map((t) => t.title.toLowerCase()));
          const visibleProposals = proposedTasks.filter(
            (p) => !existingTitles.has(p.title.toLowerCase())
          );
          if (visibleProposals.length === 0) return null;
          return (
            <Card className="p-6 space-y-3">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--accent-cyan)]" />
                  AI Study Strategist Recommendations
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Accept directly into today&apos;s plan, load into the editor above to modify date/duration, or skip.
                </p>
              </div>
              <div className="space-y-2.5">
                {visibleProposals.map((prop) => (
                  <div
                    key={prop.id}
                    className="p-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {prop.title}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {prop.subject} · <span className="font-mono tabular-nums">{prop.minutes} min</span> · {prop.reason}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTaskTitle(prop.title);
                          setTaskSubject(prop.subject);
                          setTaskMins(prop.minutes);
                          setTaskPriority(prop.priority);
                          onNotify('info', 'Loaded suggestion into the session editor above—adjust & click Schedule.');
                        }}
                      >
                        Modify
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          try {
                            const res = await api.createStudyTask({
                              title: prop.title,
                              subject: prop.subject,
                              scheduledDate: new Date().toISOString().slice(0, 10),
                              durationMinutes: prop.minutes,
                              priority: prop.priority,
                            });
                            onWorkspaceUpdated(res.workspace);
                            onNotify('success', `Accepted "${prop.title}" into your study plan.`);
                          } catch (err) {
                            onNotify('error', err instanceof Error ? err.message : 'Unable to add task.');
                          }
                        }}
                      >
                        Accept
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          );
        })()}

        <Card className="p-6 space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[var(--accent-primary)]" />
            Scheduled Sessions ({workspace.studyTasks.length})
          </h2>
          {workspace.studyTasks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No sessions scheduled yet. Click “Generate 5-Day AI Plan” or add a manual session.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {workspace.studyTasks.map((t) => (
                <div
                  key={t.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-4 text-sm"
                >
                  <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-[240px]">
                    <input
                      type="checkbox"
                      checked={t.completed}
                      onChange={async (e) => {
                        const res = await api.toggleStudyTask(t.id, e.target.checked);
                        onWorkspaceUpdated(res.workspace);
                      }}
                      className="mt-1 accent-[#8065F2]"
                    />
                    <div>
                      <div
                        className={`font-semibold ${
                          t.completed
                            ? 'line-through text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {t.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                        {t.scheduledDate} · {t.durationMinutes} min · {t.subject} ·{' '}
                        {t.source === 'ai_plan' ? 'AI Planned' : 'Manual'}
                      </div>
                    </div>
                  </label>
                  <div className="flex items-center gap-3">
                    <StatusLabel
                      tone={t.priority === 'high' ? 'warning' : 'info'}
                      label={t.priority}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.deleteStudyTask(t.id);
                        onWorkspaceUpdated(res.workspace);
                      }}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // ========================================================
  // ANALYTICS VIEW (100% REAL COMPUTED DATA)
  // ========================================================
  if (mode === 'analytics') {
    const totalMinutes = filteredActivity.reduce((s, e) => s + (e.minutesSpent || 0), 0);
    const avgQuiz =
      filteredQuizzes.length > 0
        ? Math.round(
            filteredQuizzes.reduce((s, q) => s + q.scorePercent, 0) / filteredQuizzes.length
          )
        : null;

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Learning Analytics &amp; Progress Reports
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Every metric, mastery state, and PDF report below is computed strictly from your
              verified lessons, quizzes, focus sessions, assessments, and reviews.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              {(
                [
                  ['weekly', 'Weekly (7d)'],
                  ['monthly', 'Monthly (30d)'],
                ] as const
              ).map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setReportPeriod(p)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    reportPeriod === p
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="primary"
              disabled={!progressReport || loadingReport}
              onClick={async () => {
                if (!progressReport) return;
                try {
                  await downloadProgressReportPdf(progressReport);
                  void saveProgressReportToFirestore(progressReport).catch(() => undefined);
                  onNotify(
                    'success',
                    `Downloaded ${progressReport.period === 'weekly' ? 'Weekly' : 'Monthly'} Progress Report PDF.`
                  );
                } catch (err) {
                  onNotify(
                    'error',
                    err instanceof Error ? err.message : 'Unable to generate PDF report.'
                  );
                }
              }}
            >
              <FileDown className="w-4 h-4" />
              Download PDF Report
            </Button>
          </div>
        </div>

        {/* Weekly / Monthly Evidence-Based Report Panel */}
        <Card className="p-6 space-y-5">
          {loadingReport && !progressReport ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
              Computing verified {reportPeriod} report…
            </div>
          ) : progressReport ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
                <div>
                  <div className="text-xs font-semibold text-[var(--accent-cyan)]">
                    {progressReport.periodLabel} · {progressReport.dateRangeStart} to{' '}
                    {progressReport.dateRangeEnd}
                  </div>
                  <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">
                    {progressReport.student.fullName} —{' '}
                    {progressReport.period === 'weekly' ? 'Weekly' : 'Monthly'} Performance Summary
                  </h2>
                </div>
                <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                  {progressReport.student.classOrGrade || 'General'} ·{' '}
                  {progressReport.student.educationSystem || 'Adaptive'} · Goal{' '}
                  {progressReport.student.dailyMinutesGoal}m/day
                </div>
              </div>

              {/* 4 Period KPIs with real period-over-period comparisons */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Period Study Time</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                    {progressReport.measuredMetrics.studyMinutes}m
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {progressReport.measuredMetrics.studyMinutesDeltaPct !== null
                      ? `${progressReport.measuredMetrics.studyMinutesDeltaPct >= 0 ? '+' : ''}${progressReport.measuredMetrics.studyMinutesDeltaPct}% vs prior period`
                      : `Prior period: ${progressReport.measuredMetrics.previousPeriodMinutes}m`}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Lessons &amp; AI Steps</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                    {progressReport.measuredMetrics.lessonsCompleted} /{' '}
                    {progressReport.measuredMetrics.teachingStepsCompleted}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    Prior period: {progressReport.measuredMetrics.previousLessonsCompleted} lessons
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Avg Quiz Accuracy</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                    {progressReport.measuredMetrics.averageQuizScore !== null
                      ? `${progressReport.measuredMetrics.averageQuizScore}%`
                      : '—'}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {progressReport.measuredMetrics.quizzesCompleted} quiz(zes) ·{' '}
                    {progressReport.measuredMetrics.flashcardsReviewed} cards
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Consistency &amp; Streak</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                    {progressReport.measuredMetrics.consistencyPercent}%
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {progressReport.measuredMetrics.activeDays}/
                    {progressReport.measuredMetrics.totalDaysInPeriod} active days ·{' '}
                    {progressReport.measuredMetrics.currentStreakDays}d streak
                  </div>
                </div>
              </div>

              {/* 6-State Evidence-Based Mastery Buckets */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  6-State Evidence-Based Topic Mastery
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
                  {[
                    {
                      label: 'Mastered',
                      count: progressReport.masteryBreakdown.mastered.length,
                      color: 'text-[var(--semantic-success)]',
                    },
                    {
                      label: 'Proficient',
                      count: progressReport.masteryBreakdown.proficient.length,
                      color: 'text-[var(--semantic-success)]',
                    },
                    {
                      label: 'Developing',
                      count: progressReport.masteryBreakdown.developing.length,
                      color: 'text-[var(--accent-cyan)]',
                    },
                    {
                      label: 'Learning',
                      count: progressReport.masteryBreakdown.learning.length,
                      color: 'text-[var(--accent-primary)]',
                    },
                    {
                      label: 'Needs Revision',
                      count: progressReport.masteryBreakdown.needsRevision.length,
                      color: 'text-[var(--semantic-warning)]',
                    },
                    {
                      label: 'Not Started',
                      count: progressReport.masteryBreakdown.notStartedCount,
                      color: 'text-[var(--text-muted)]',
                    },
                  ].map((b) => (
                    <div
                      key={b.label}
                      className="p-2.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]"
                    >
                      <div className={`text-base font-bold font-mono tabular-nums ${b.color}`}>
                        {b.count}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{b.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Subject Breakdown Table */}
              {progressReport.subjectBreakdown.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Subject-by-Subject Breakdown
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="py-2 pr-4 font-semibold">Subject</th>
                          <th className="py-2 pr-4 font-semibold text-right">Study Min</th>
                          <th className="py-2 pr-4 font-semibold text-right">Lessons</th>
                          <th className="py-2 pr-4 font-semibold text-right">Avg Quiz</th>
                          <th className="py-2 font-semibold text-right">Mastery</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {progressReport.subjectBreakdown.map((row) => (
                          <tr key={row.subject}>
                            <td className="py-2.5 pr-4 font-semibold text-[var(--text-primary)]">
                              {row.subject}
                              {row.isCustomSubject && (
                                <span className="ml-1.5 text-[10px] font-mono text-[var(--accent-cyan)]">
                                  Custom
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                              {row.studyMinutes}m
                            </td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                              {row.lessonsCompleted}
                            </td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                              {row.averageQuizScore !== null ? `${row.averageQuizScore}%` : '—'}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                              {row.masteryScore !== null
                                ? `${row.masteryScore}% · ${row.masteryState.replace(/_/g, ' ')}`
                                : row.masteryState.replace(/_/g, ' ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Strengths & Weak Areas + Clearly Badged Measured Analysis vs AI Recommendations */}
              <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)]">
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Strengths &amp; Priority Focus Areas
                  </div>
                  {progressReport.strengths.length > 0 ? (
                    <div className="text-xs text-[var(--semantic-success)]">
                      <strong>Verified Strengths:</strong> {progressReport.strengths.join(', ')}
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-muted)]">
                      Complete diagnostic quizzes to verify topic strengths.
                    </div>
                  )}
                  {progressReport.weakAreas.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {progressReport.weakAreas.slice(0, 4).map((w) => (
                        <div
                          key={`${w.subject}-${w.topic}`}
                          className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--semantic-warning)]/30 text-xs"
                        >
                          <div className="font-semibold text-[var(--text-primary)]">
                            {w.topic} ({w.subject}) —{' '}
                            <span className="font-mono text-[var(--semantic-warning)]">
                              {w.score}%
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">{w.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Measured Analysis &amp; Next-Period Recommendations
                  </div>
                  <div className="space-y-2">
                    {progressReport.recommendations.map((rec) => (
                      <div
                        key={rec.title}
                        className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {rec.title}
                          </span>
                          <StatusLabel
                            tone={rec.source === 'measured_analysis' ? 'info' : 'neutral'}
                            label={
                              rec.source === 'measured_analysis'
                                ? 'Measured Data'
                                : 'AI Recommendation'
                            }
                          />
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                          {rec.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </Card>

        {/* Interactive Date-Range & Subject Filter Bar for KPIs & Charts */}
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            Filter Detailed Charts &amp; Metrics
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex p-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
              {(
                [
                  ['all', 'All Time'],
                  ['7d', 'Last 7 Days'],
                  ['30d', 'Last 30 Days'],
                ] as const
              ).map(([r, label]) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setAnalyticsRange(r)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                    analyticsRange === r
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Select
              value={analyticsSubject}
              onChange={(e) => setAnalyticsSubject(e.target.value)}
              className="w-48 text-xs py-1.5"
            >
              <option value="all">All Subjects</option>
              {analyticsSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-5">
            <div className="text-xs text-[var(--text-muted)]">Study Time (Filtered)</div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {totalMinutes}m
            </div>
          </Card>
          <Card className="p-5">
            <div className="text-xs text-[var(--text-muted)]">Measured Topics</div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {filteredMastery.length}
            </div>
          </Card>
          <Card className="p-5">
            <div className="text-xs text-[var(--text-muted)]">Average Quiz Score</div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {avgQuiz !== null ? `${avgQuiz}%` : '—'}
            </div>
          </Card>
          <Card className="p-5">
            <div className="text-xs text-[var(--text-muted)]">Logged Activities</div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {filteredActivity.length}
            </div>
          </Card>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Measured Topic Mastery (%)
            </h2>
            {masteryChartData.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-xs text-[var(--text-muted)]">
                Complete an adaptive assessment or quiz to view measured topic scores.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={masteryChartData}
                    margin={{ top: 10, right: 16, left: -16, bottom: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: '8px',
                        color: 'var(--text-primary)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="score" fill="#8065F2" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Logged Study Minutes by Subject
            </h2>
            {studyBySubjectData.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-xs text-[var(--text-muted)]">
                Study minutes will populate here once you complete lessons, quizzes, focus sessions,
                or notes.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={studyBySubjectData}
                    margin={{ top: 10, right: 16, left: -16, bottom: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis dataKey="subject" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: '8px',
                        color: 'var(--text-primary)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="minutes" fill="#37C9E8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  // ========================================================
  // UNIFIED LIBRARY VIEW (+ CUSTOM COLLECTIONS + SAVED OER)
  // ========================================================
  if (mode === 'library') {
    const q = libSearch.trim().toLowerCase();
    const courses = workspace.courses.filter(
      (c) => !q || c.title.toLowerCase().includes(q) || c.subject.toLowerCase().includes(q)
    );
    const notes = workspace.notes.filter(
      (n) => !q || n.title.toLowerCase().includes(q) || n.subject.toLowerCase().includes(q)
    );
    const docs = workspace.documents.filter(
      (d) => !q || d.title.toLowerCase().includes(q) || d.subject.toLowerCase().includes(q)
    );
    const collections = workspace.libraryCollections || [];
    const savedResources = catalogResources.filter((r) =>
      (workspace.savedResourceIds || []).includes(r.id)
    );

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Personal Learning Library
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Organize courses, notes, analyzed documents, flashcards, and verified OER resources
              into custom study collections.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              value={libSearch}
              onChange={(e) => setLibSearch(e.target.value)}
              placeholder="Search entire library..."
              className="pl-10"
            />
          </div>
        </div>

        {/* Custom Collections Manager */}
        <Card className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-[var(--accent-primary)]" />
              Custom Collections ({collections.length})
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (newColName.trim().length < 2) return;
                setCreatingCol(true);
                try {
                  const res = await api.createLibraryCollection({ name: newColName.trim() });
                  onWorkspaceUpdated(res.workspace);
                  setNewColName('');
                  onNotify('success', `Collection "${res.collection.name}" created.`);
                } catch (err) {
                  onNotify(
                    'error',
                    err instanceof Error ? err.message : 'Unable to create collection.'
                  );
                } finally {
                  setCreatingCol(false);
                }
              }}
              className="flex gap-2"
            >
              <Input
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="New collection name..."
                className="sm:w-56"
              />
              <Button type="submit" size="sm" variant="primary" loading={creatingCol}>
                Create
              </Button>
            </form>
          </div>

          {collections.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Create a collection (e.g., &ldquo;Midterm Exam Prep&rdquo; or &ldquo;Physics
              Foundations&rdquo;) to group references to your courses, notes, and documents without
              duplicating or deleting originals.
            </p>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {collections.map((col) => (
                <div
                  key={col.id}
                  className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold text-[var(--text-primary)]">{col.name}</div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.deleteLibraryCollection(col.id);
                        onWorkspaceUpdated(res.workspace);
                        onNotify('info', 'Collection removed (original items kept safe).');
                      }}
                      className="text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {col.itemRefs.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      Empty collection. Add a course or note below.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {col.itemRefs.map((ref) => (
                        <div
                          key={`${ref.type}-${ref.refId}`}
                          className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                        >
                          <span className="truncate text-[var(--text-primary)]">
                            <span className="text-[var(--accent-cyan)] uppercase font-mono text-[10px] mr-1.5">
                              {ref.type}
                            </span>
                            {ref.label}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await api.updateLibraryCollection(col.id, {
                                removeRefId: ref.refId,
                              });
                              onWorkspaceUpdated(res.workspace);
                            }}
                            className="text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer shrink-0"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {workspace.courses.length > 0 && (
                    <Select
                      value=""
                      onChange={async (e) => {
                        const cid = e.target.value;
                        const found = workspace.courses.find((c) => c.id === cid);
                        if (!found) return;
                        const res = await api.updateLibraryCollection(col.id, {
                          addItem: {
                            type: 'course',
                            refId: found.id,
                            label: found.title,
                            subject: found.subject,
                          },
                        });
                        onWorkspaceUpdated(res.workspace);
                      }}
                      className="text-xs"
                    >
                      <option value="">+ Add course to this collection...</option>
                      {workspace.courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="grid md:grid-cols-3 gap-6">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--accent-primary)]" />
                Courses ({courses.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('courses')}
                className="text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                Open Studio
              </button>
            </div>
            {courses.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No matching courses.</p>
            ) : (
              <div className="space-y-2">
                {courses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenCourse(c.id)}
                    className="w-full p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-left hover:border-[var(--accent-primary)]/50 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {c.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{c.subject}</div>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <NotebookPen className="w-4 h-4 text-[var(--accent-secondary)]" />
                Notes ({notes.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('notes')}
                className="text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            {notes.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No matching notes.</p>
            ) : (
              <div className="space-y-2">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => onNavigate('notes')}
                    className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] cursor-pointer hover:border-[var(--accent-primary)]/50"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {n.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{n.subject}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Files className="w-4 h-4 text-[var(--accent-cyan)]" />
                Documents ({docs.length}) &amp; Saved OER ({savedResources.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('resources')}
                className="text-xs text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                Discover
              </button>
            </div>
            {docs.length === 0 && savedResources.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No matching documents or saved OER.</p>
            ) : (
              <div className="space-y-2">
                {docs.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => onNavigate('documents')}
                    className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] cursor-pointer hover:border-[var(--accent-primary)]/50"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {d.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{d.subject}</div>
                  </div>
                ))}
                {savedResources.map((r) => (
                  <a
                    key={r.id}
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] hover:border-[var(--accent-cyan)]/50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {r.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">{r.provider}</div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--accent-cyan)] shrink-0" />
                  </a>
                ))}
              </div>
            )}
            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" /> {workspace.flashcards.length} Flashcards
              </span>
              <button
                type="button"
                onClick={() => onNavigate('flashcards')}
                className="text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                Review →
              </button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  // ========================================================
  // ACHIEVEMENTS & PERSONAL LEARNING GOALS VIEW
  // ========================================================
  if (mode === 'achievements') {
    const unlockedCount = achievements.filter((a) => a.unlocked).length;
    const goals = workspace.learningGoals || [];

    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Learning Goals &amp; Milestones
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Set personal measurable targets and unlock milestones verified strictly against your
            real study progress.
          </p>
        </div>

        {/* Personal Learning Goals CRUD */}
        <Card className="p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Target className="w-4 h-4 text-[var(--accent-cyan)]" />
              Personal Learning Goals ({goals.length})
            </h2>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (goalTitle.trim().length < 2) return;
              setCreatingGoal(true);
              try {
                const res = await api.createGoal({
                  title: goalTitle.trim(),
                  subject: goalSubject.trim() || 'All Subjects',
                  metric: goalMetric,
                  targetValue: goalTarget,
                });
                onWorkspaceUpdated(res.workspace);
                setGoalTitle('');
                onNotify('success', 'Personal learning goal created.');
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'Unable to create goal.');
              } finally {
                setCreatingGoal(false);
              }
            }}
            className="grid sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-4">
              <Input
                label="Goal Title"
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                placeholder="e.g., Study 180 minutes this week"
              />
            </div>
            <div className="sm:col-span-4">
              <Select
                label="Measured Metric"
                value={goalMetric}
                onChange={(e) => setGoalMetric(e.target.value as LearningGoal['metric'])}
              >
                {Object.entries(GOAL_METRIC_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Input
                label="Target"
                type="number"
                min={1}
                max={5000}
                value={goalTarget}
                onChange={(e) => setGoalTarget(Number(e.target.value))}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" loading={creatingGoal} className="w-full">
                <Plus className="w-4 h-4" /> Add Goal
              </Button>
            </div>
          </form>

          {goals.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No personal goals defined yet. Add a measurable target above to track real progress.
            </p>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {goals.map((g) => {
                const currentVal = computeGoalCurrent(g.metric);
                const pct = Math.min(100, Math.round((currentVal / Math.max(1, g.targetValue)) * 100));
                return (
                  <div
                    key={g.id}
                    className={`p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2.5 ${
                      g.paused ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-[var(--text-primary)]">{g.title}</div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {GOAL_METRIC_LABELS[g.metric]}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.updateGoal(g.id, { paused: !g.paused });
                            onWorkspaceUpdated(res.workspace);
                          }}
                          aria-label={g.paused ? 'Resume goal' : 'Pause goal'}
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {g.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.deleteGoal(g.id);
                            onWorkspaceUpdated(res.workspace);
                          }}
                          aria-label="Delete goal"
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-[var(--text-secondary)]">
                        {currentVal} / {g.targetValue}
                      </span>
                      <span className="font-bold text-[var(--text-primary)]">
                        {g.paused ? 'Paused' : `${pct}%`}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                      <div className="h-full rounded-full edunova-gradient" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Verified Milestones */}
        <div className="space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Verified Milestones ({unlockedCount} of {achievements.length})
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {achievements.map((ach) => (
              <Card
                key={ach.id}
                className={`p-5 space-y-3 ${
                  ach.unlocked ? 'border-[var(--accent-primary)]/40' : 'opacity-65'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl inline-flex items-center justify-center ${
                    ach.unlocked
                      ? 'edunova-gradient text-white'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  <Trophy className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">{ach.title}</h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                    {ach.desc}
                  </p>
                </div>
                <StatusLabel
                  tone={ach.unlocked ? 'success' : 'neutral'}
                  label={ach.unlocked ? 'Unlocked' : 'In progress'}
                />
              </Card>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ========================================================
  // SETTINGS VIEW (PROFILE + ACCESSIBILITY + AI USAGE + ACCOUNT DELETION)
  // ========================================================
  const aiUsage = workspace.aiUsage || {
    totalRequests: 0,
    tutorRequests: 0,
    coursePlans: 0,
    lessonsGenerated: 0,
    quizzesGenerated: 0,
    documentsAnalyzed: 0,
    noteAssists: 0,
    lastRequestAt: null,
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Account, Accessibility &amp; Data Controls
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Manage your learner profile, visual accessibility, server-side AI usage accounting, data
          export, or permanent account deletion.
        </p>
      </div>

      {/* Account & Email Verification Status */}
      <Card className="p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] inline-flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Account &amp; Verification Status
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {user.email} · Provider:{' '}
                <span className="font-mono text-[var(--text-primary)]">
                  {user.authProvider === 'firebase_google'
                    ? 'Google Sign-In (Firebase)'
                    : user.authProvider === 'firebase_email'
                      ? 'Email & Password (Firebase)'
                      : 'Standard Account'}
                </span>
              </p>
            </div>
          </div>
          <StatusLabel
            tone={user.emailVerified ? 'success' : 'warning'}
            label={user.emailVerified ? 'Verified Account' : 'Verification Pending'}
          />
        </div>
        {user.emailVerified && (
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
            Your session persists across reloads and your learning progress is secured to your
            account.
          </div>
        )}
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Learner &amp; Curriculum Profile
        </h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingSettings(true);
            try {
              const examGoalsArr = sExamGoals
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              const res = await api.updateProfile({
                fullName: sName,
                preferredLanguage: sLang,
                educationBackground: sBg,
                currentStageLabel: sStage || sClassOrGrade,
                classOrGrade: sClassOrGrade,
                institutionType: sInstitution,
                educationSystem: sEduSystem,
                examGoals: examGoalsArr,
                dailyMinutes: sDaily,
              });
              onUserUpdated(res.user);
              onNotify('success', 'Learner and curriculum preferences saved.');
            } catch (err) {
              onNotify('error', err instanceof Error ? err.message : 'Unable to save preferences.');
            } finally {
              setSavingSettings(false);
            }
          }}
          className="grid sm:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Full Name
            </label>
            <Input value={sName} onChange={(e) => setSName(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Preferred Language
            </label>
            <Input value={sLang} onChange={(e) => setSLang(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Learner Archetype &amp; Educational Context
            </label>
            <Select value={sBg} onChange={(e) => setSBg(e.target.value as EducationBackground)}>
              <option value="elementary_school">Primary / Elementary School Student</option>
              <option value="middle_school">Middle School Student</option>
              <option value="high_school">High School Student</option>
              <option value="undergraduate">College / Undergraduate Student</option>
              <option value="graduate">Graduate Student</option>
              <option value="researcher">Academic / Independent Researcher</option>
              <option value="teacher_educator">Teacher / Educator / Curriculum Designer</option>
              <option value="certification_candidate">Competitive Exam / Certification Candidate</option>
              <option value="skill_builder">Technical / Career Skill Builder</option>
              <option value="language_learner">Language &amp; Communication Learner</option>
              <option value="professional">Working Professional</option>
              <option value="self_learner">Independent / Self-Directed Learner</option>
              <option value="lifelong_learner">Lifelong / Curiosity-Driven Learner</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Institution Type
            </label>
            <Select
              value={sInstitution}
              onChange={(e) => setSInstitution(e.target.value as InstitutionType)}
            >
              <option value="school">School (Primary / Secondary / High)</option>
              <option value="college">College / Sixth Form / Polytechnic</option>
              <option value="university">University</option>
              <option value="independent">Independent Self-Learner</option>
              <option value="professional">Working Professional</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Class / Grade / Year
            </label>
            <Input
              value={sClassOrGrade}
              onChange={(e) => setSClassOrGrade(e.target.value)}
              placeholder="e.g., Grade 10, Class 12, Year 2 B.Sc."
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Curriculum / Education System
            </label>
            <Input
              value={sEduSystem}
              onChange={(e) => setSEduSystem(e.target.value)}
              placeholder="e.g., CBSE, IB, A-Levels, AP, University Honours"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Current Stage / Focus
            </label>
            <Input value={sStage} onChange={(e) => setSStage(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Daily Study Availability (minutes)
            </label>
            <Input
              type="number"
              min={10}
              max={300}
              value={sDaily}
              onChange={(e) => setSDaily(Number(e.target.value))}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Target Exams / Goals (comma-separated)
            </label>
            <Input
              value={sExamGoals}
              onChange={(e) => setSExamGoals(e.target.value)}
              placeholder="e.g., JEE, SAT, GCSE, Final Semester Exams"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end pt-2">
            <Button type="submit" variant="primary" loading={savingSettings}>
              Save Profile Changes
            </Button>
          </div>
        </form>
      </Card>

      {/* Appearance & Accessibility */}
      <Card className="p-6 space-y-5">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Appearance &amp; Accessibility
        </h2>

        <div className="flex flex-wrap items-center justify-between gap-4 py-2 border-b border-[var(--border-subtle)]">
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">Color Theme</div>
            <div className="text-xs text-[var(--text-secondary)]">
              Currently using {theme === 'dark' ? 'Dark Mode (Navy)' : 'Light Mode'}
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={onToggleTheme}>
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            Switch to {theme === 'dark' ? 'Light' : 'Dark'} Mode
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 py-2 border-b border-[var(--border-subtle)]">
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Reading Text Size
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Scale interface and lesson typography for comfortable reading
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {(['standard', 'large', 'xlarge'] as const).map((sz) => (
              <Button
                key={sz}
                size="sm"
                variant={textScale === sz ? 'primary' : 'secondary'}
                onClick={() => setTextScale(sz)}
              >
                {sz === 'standard' ? 'Standard' : sz === 'large' ? 'Large' : 'Extra Large'}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 py-2">
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Enhanced Contrast
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Boost surface and text contrast across the workspace
            </div>
          </div>
          <Button
            size="sm"
            variant={highContrast ? 'primary' : 'secondary'}
            onClick={() => setHighContrast((p) => !p)}
          >
            {highContrast ? 'Enabled' : 'Standard'}
          </Button>
        </div>
      </Card>

      {/* Notification Preferences */}
      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[var(--accent-primary)]" />
              Notification Preferences
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Choose which real study alerts appear in your Notification Centre.
            </p>
          </div>
          {savingNotifPrefs && (
            <span className="text-xs text-[var(--text-muted)]">Saving…</span>
          )}
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {(
            [
              {
                key: 'studyReminders',
                label: 'Study Reminders',
                desc: 'Scheduled session and daily study pace nudges',
              },
              {
                key: 'revisionReminders',
                label: 'Spaced-Repetition Revisions',
                desc: 'Alerts when flashcards or weak concepts are due for review',
              },
              {
                key: 'courseUpdates',
                label: 'Course Generation Ready Alerts',
                desc: 'Notify when background AI courses finish preparing opening lessons',
              },
              {
                key: 'goalMilestones',
                label: 'Goal & Mastery Milestones',
                desc: 'Celebrate verified quiz breakthroughs and topic mastery gains',
              },
              {
                key: 'accountAlerts',
                label: 'Account & Security Notices',
                desc: 'Important notifications about account settings and verification',
              },
            ] as { key: keyof NotificationPreferences; label: string; desc: string }[]
          ).map((item) => {
            const prefs = workspace.notificationPreferences || {
              studyReminders: true,
              revisionReminders: true,
              courseUpdates: true,
              goalMilestones: true,
              accountAlerts: true,
            };
            const enabled = prefs[item.key] !== false;
            return (
              <div key={item.key} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {item.label}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">{item.desc}</div>
                </div>
                <Button
                  size="sm"
                  variant={enabled ? 'primary' : 'secondary'}
                  disabled={savingNotifPrefs}
                  onClick={async () => {
                    setSavingNotifPrefs(true);
                    try {
                      const res = await api.updateNotificationPreferences({
                        [item.key]: !enabled,
                      });
                      onWorkspaceUpdated(res.workspace);
                      onNotify(
                        'success',
                        `${item.label} ${!enabled ? 'enabled' : 'muted'}.`
                      );
                    } catch (err) {
                      onNotify(
                        'error',
                        err instanceof Error ? err.message : 'Unable to save preference.'
                      );
                    } finally {
                      setSavingNotifPrefs(false);
                    }
                  }}
                >
                  {enabled ? 'Enabled' : 'Muted'}
                </Button>
              </div>
            );
          })}
        </div>
      </Card>

      {/* AI Usage Accounting & Daily/Monthly Quotas */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Server-Side AI Usage &amp; Quotas
          </h2>
          <span className="text-xs font-mono tabular-nums text-[var(--accent-cyan)]">
            {aiUsage.totalRequests} lifetime AI requests
          </span>
        </div>

        {/* Live Daily & Monthly Quota Meters */}
        {(() => {
          const todayKey = new Date().toISOString().slice(0, 10);
          const monthKey = new Date().toISOString().slice(0, 7);
          const dailyUsed = aiUsage.dailyDate === todayKey ? aiUsage.dailyCount || 0 : 0;
          const dailyLimit = aiUsage.dailyLimit || 150;
          const monthlyUsed = aiUsage.monthlyKey === monthKey ? aiUsage.monthlyCount || 0 : 0;
          const monthlyLimit = aiUsage.monthlyLimit || 2500;
          const dailyPct = Math.min(100, Math.round((dailyUsed / dailyLimit) * 100));
          const monthlyPct = Math.min(100, Math.round((monthlyUsed / monthlyLimit) * 100));
          return (
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">Daily Quota (UTC)</span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {dailyUsed} / {dailyLimit}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                  <div
                    className="h-full rounded-full edunova-gradient"
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">Monthly Quota</span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {monthlyUsed} / {monthlyLimit}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-cyan)]"
                    style={{ width: `${monthlyPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">AI Tutor Chats</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {aiUsage.tutorRequests}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Courses &amp; Paths</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {aiUsage.coursePlans}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Lessons &amp; Adaptations</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {aiUsage.lessonsGenerated}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Quizzes Generated</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {aiUsage.quizzesGenerated}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Document Analyses &amp; Q&amp;A</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {aiUsage.documentsAnalyzed}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Note Assistant Calls</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {aiUsage.noteAssists}
            </div>
          </div>
        </div>
      </Card>

      {/* Recent Account Security Activity Audit Log */}
      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)]" />
            Recent Account Security Activity
          </h2>
          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
            {(workspace.securityAuditLog || []).length} events recorded
          </span>
        </div>
        {(workspace.securityAuditLog || []).length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Sign-ins, profile changes, and security updates will appear here automatically.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] text-xs">
            {(workspace.securityAuditLog || []).slice(0, 8).map((entry) => (
              <div
                key={entry.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {entry.detail}
                  </span>
                  <span className="ml-2 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    {entry.action.replace(/_/g, ' ')}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  {new Date(entry.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Cloud Database Sync, Backup & Recovery */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] inline-flex items-center justify-center">
              <Cloud className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Cloud Database Sync, Backup &amp; Recovery
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                All 23 workspace collections synchronize across devices via Cloud Firestore with
                SHA-256 integrity checksums.
              </p>
            </div>
          </div>
          <StatusLabel
            tone={
              cloudSyncStatus?.syncing
                ? 'info'
                : cloudSyncStatus?.connected
                  ? 'success'
                  : 'warning'
            }
            label={
              cloudSyncStatus?.syncing
                ? 'Syncing…'
                : cloudSyncStatus?.connected
                  ? 'Cloud Synced'
                  : 'Verification Required'
            }
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Synced Records</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {cloudSyncStatus?.totalRecords ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Sync Version</div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
              v{cloudSyncStatus?.syncVersion ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Integrity SHA-256</div>
            <div className="mt-1 text-xs font-bold font-mono text-[var(--accent-cyan)] truncate">
              {cloudSyncStatus?.checksum ? cloudSyncStatus.checksum.slice(0, 12) : '—'}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">Last Synced</div>
            <div className="mt-1 text-xs font-semibold text-[var(--text-primary)] truncate">
              {cloudSyncStatus?.lastSyncedAt
                ? new Date(cloudSyncStatus.lastSyncedAt).toLocaleTimeString()
                : 'Not yet synced'}
            </div>
          </div>
        </div>

        {cloudSyncStatus?.lastError && (
          <div className="p-3 rounded-lg bg-[var(--semantic-warning)]/12 border border-[var(--semantic-warning)]/30 text-xs text-[var(--text-primary)]">
            {cloudSyncStatus.lastError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {onForceCloudSync && (
            <Button
              size="sm"
              variant="secondary"
              loading={Boolean(cloudSyncStatus?.syncing)}
              onClick={() => void onForceCloudSync()}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync Now
            </Button>
          )}
          {onCreateCloudBackup && (
            <Button
              size="sm"
              variant="secondary"
              loading={creatingCheckpoint}
              disabled={!cloudSyncStatus?.connected}
              onClick={async () => {
                setCreatingCheckpoint(true);
                try {
                  await onCreateCloudBackup(`Checkpoint ${new Date().toLocaleDateString()}`);
                } finally {
                  setCreatingCheckpoint(false);
                }
              }}
            >
              <Database className="w-3.5 h-3.5" /> Save Cloud Checkpoint
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            loading={exportingBackup}
            onClick={async () => {
              setExportingBackup(true);
              try {
                const { backup } = await api.exportAccountBackup();
                const blob = new Blob([JSON.stringify(backup, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `edunova-verified-backup-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                onNotify('success', 'Downloaded SHA-256 verified portable backup.');
              } catch (err) {
                onNotify(
                  'error',
                  err instanceof Error ? err.message : 'Unable to export verified backup.'
                );
              } finally {
                setExportingBackup(false);
              }
            }}
          >
            <Download className="w-3.5 h-3.5" /> Export Verified Backup
          </Button>
          {onRestoreAccountBackup && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              Restore Backup JSON
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const text = await file.text();
                    const parsed = JSON.parse(text) as PortableAccountBackup;
                    if (!parsed || typeof parsed !== 'object' || !parsed.workspace) {
                      onNotify('error', 'Selected file is not a valid EduNova backup archive.');
                      return;
                    }
                    setPendingRestoreBackup(parsed);
                  } catch {
                    onNotify('error', 'Could not read JSON backup file.');
                  }
                }}
              />
            </label>
          )}
        </div>

        {(cloudSyncStatus?.backups || []).length > 0 && (
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              Recent Cloud Checkpoints ({cloudSyncStatus?.backups.length})
            </div>
            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {(cloudSyncStatus?.backups || []).slice(0, 5).map((bkp) => (
                <div key={bkp.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--text-primary)]">{bkp.label}</span>
                    <span className="ml-2 font-mono text-[10px] text-[var(--text-muted)]">
                      {bkp.totalRecords} records · sha256:{bkp.checksum.slice(0, 10)}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-[var(--text-muted)]">
                    {new Date(bkp.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Reassessment, Export & Real Account Deletion */}
      <Card className="p-6 space-y-5">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Reassessment, Data Export &amp; Privacy
        </h2>

        <div className="flex flex-wrap items-center justify-between gap-4 py-2 border-b border-[var(--border-subtle)]">
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Adaptive Knowledge Reassessment
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Revisit onboarding preferences or run a fresh adaptive diagnostic check.
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={onRetakeAssessment}>
            <RefreshCw className="w-4 h-4" /> Launch Reassessment
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 py-2 border-b border-[var(--border-subtle)]">
          <div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Export Your Learning Data
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Download your courses, paths, notes, flashcards, quiz history, and Knowledge Profile
              as checksum-verified JSON.
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            loading={exportingBackup}
            onClick={async () => {
              setExportingBackup(true);
              try {
                const { backup } = await api.exportAccountBackup();
                const blob = new Blob([JSON.stringify(backup, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `edunova-export-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
              } catch {
                const blob = new Blob([JSON.stringify({ user, workspace }, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `edunova-export-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
              } finally {
                setExportingBackup(false);
              }
            }}
          >
            <Download className="w-4 h-4" /> Export JSON
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 py-2">
          <div>
            <div className="text-sm font-semibold text-[var(--semantic-error)]">
              Delete Account Permanently
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              Permanently erase your user account, active session, cloud Firestore records, and all
              stored learning data.
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDeleteModalOpen(true)}
            className="border-[var(--semantic-error)]/40 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10"
          >
            <AlertTriangle className="w-4 h-4" /> Delete Account
          </Button>
        </div>
      </Card>

      <Modal
        open={Boolean(pendingRestoreBackup)}
        onClose={() => setPendingRestoreBackup(null)}
        title="Confirm Verified Backup Restore"
      >
        {pendingRestoreBackup && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Restoring this portable backup will replace your current workspace records and sync
              the restored state to Cloud Firestore.
            </p>
            <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs space-y-1 font-mono">
              <div>Exported: {pendingRestoreBackup.exportedAt || 'Unknown'}</div>
              <div>
                Checksum:{' '}
                {pendingRestoreBackup.checksum
                  ? `${pendingRestoreBackup.checksum.slice(0, 16)}… (will be verified server-side)`
                  : 'Not present (legacy export)'}
              </div>
              <div>
                Courses: {pendingRestoreBackup.workspace?.courses?.length || 0} · Notes:{' '}
                {pendingRestoreBackup.workspace?.notes?.length || 0} · Flashcards:{' '}
                {pendingRestoreBackup.workspace?.flashcards?.length || 0}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPendingRestoreBackup(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={restoringBackup}
                onClick={async () => {
                  if (!onRestoreAccountBackup) return;
                  setRestoringBackup(true);
                  try {
                    await onRestoreAccountBackup(pendingRestoreBackup);
                    setPendingRestoreBackup(null);
                  } finally {
                    setRestoringBackup(false);
                  }
                }}
              >
                Verify &amp; Restore Workspace
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Confirm Permanent Account Deletion"
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            This action permanently deletes your account (<strong className="text-[var(--text-primary)]">{user.email}</strong>)
            and all courses, learning paths, notes, flashcards, focus sessions, and quiz history
            from both EduNova and Cloud Firestore.
            Type <code className="font-mono font-bold text-[var(--semantic-error)]">DELETE</code> to
            confirm.
          </p>
          <Input
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="Type DELETE to confirm"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={deletingAccount}
              disabled={deleteConfirmText !== 'DELETE'}
              onClick={async () => {
                setDeletingAccount(true);
                try {
                  await api.deleteAccount();
                  setDeleteModalOpen(false);
                  onAccountDeleted?.();
                } catch (err) {
                  onNotify(
                    'error',
                    err instanceof Error ? err.message : 'Unable to delete account.'
                  );
                } finally {
                  setDeletingAccount(false);
                }
              }}
            >
              Permanently Delete Account
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
