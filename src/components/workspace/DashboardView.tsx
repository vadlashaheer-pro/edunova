import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Layers,
  Sparkles,
  Timer,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Course, UserPublic, UserWorkspaceData } from '../../../shared/types';
import { api, type IntelligenceSummary } from '../../lib/api';
import {
  AlertCoralGlyph,
  BookGlowGlyph,
  FlameGlyph,
  ProgressRing,
  SparkleStar,
  SubjectArtwork,
} from '../ui/EduNovaIcons';
import { Button, Card, StatusLabel } from '../ui/Primitives';

export type WorkspaceTab =
  | 'home'
  | 'tutor'
  | 'courses'
  | 'paths'
  | 'lesson'
  | 'quizzes'
  | 'gaps'
  | 'flashcards'
  | 'notes'
  | 'documents'
  | 'planner'
  | 'focus'
  | 'resources'
  | 'twin'
  | 'analytics'
  | 'library'
  | 'achievements'
  | 'settings'
  | 'help';

interface DashboardViewProps {
  user: UserPublic;
  workspace: UserWorkspaceData;
  onNavigate: (tab: WorkspaceTab) => void;
  onOpenCourse: (courseId: string, lessonId?: string) => void;
  onQuickGenerateCourse: (topic: string) => void;
  onToggleTask: (taskId: string, completed: boolean) => void;
  onWorkspaceUpdated?: (ws: UserWorkspaceData) => void;
  onNotify?: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function getCourseProgress(course: Course): {
  completed: number;
  total: number;
  percent: number;
  nextLessonId?: string;
  nextLessonTitle?: string;
} {
  const allLessons = course.modules.flatMap((m) => m.chapters.flatMap((ch) => ch.lessons));
  const completed = allLessons.filter((l) => l.completed).length;
  const total = allLessons.length;
  const next = allLessons.find((l) => !l.completed) || allLessons[0];
  return {
    completed,
    total,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    nextLessonId: next?.id,
    nextLessonTitle: next?.title,
  };
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const WEEK_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function DashboardView({
  user,
  workspace,
  onNavigate,
  onOpenCourse,
  onQuickGenerateCourse,
  onToggleTask,
  onWorkspaceUpdated,
  onNotify,
}: DashboardViewProps) {
  const [quickTopic, setQuickTopic] = useState('');
  const [intel, setIntel] = useState<IntelligenceSummary | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getIntelligenceSummary()
      .then((res) => {
        if (active) setIntel(res);
      })
      .catch(() => {
        // Fallback gracefully
      });
    return () => {
      active = false;
    };
  }, [workspace]);

  const stats = useMemo(() => {
    const totalLessonsCompleted = workspace.courses.reduce(
      (sum, c) => sum + getCourseProgress(c).completed,
      0
    );
    const totalLessons = workspace.courses.reduce(
      (sum, c) => sum + getCourseProgress(c).total,
      0
    );
    const totalMinutes = workspace.activityLog.reduce((sum, e) => sum + (e.minutesSpent || 0), 0);
    const openGaps = workspace.knowledgeGaps.filter((g) => g.severity !== 'resolved').length;
    const dueCards = workspace.flashcards.filter(
      (f) => new Date(f.nextReviewAt).getTime() <= Date.now()
    ).length;
    const nextCourse = workspace.courses[0];
    const nextProg = nextCourse ? getCourseProgress(nextCourse) : null;
    return {
      courseCount: workspace.courses.length,
      totalLessonsCompleted,
      totalLessons,
      nextLessonTitle: nextProg?.nextLessonTitle,
      totalMinutes,
      openGaps,
      dueCards,
    };
  }, [workspace]);

  const activeGaps = workspace.knowledgeGaps.filter((g) => g.severity !== 'resolved').slice(0, 4);
  const upcomingTasks = workspace.studyTasks.filter((t) => !t.completed).slice(0, 4);

  const streakDays = intel?.streak.currentStreakDays ?? 0;
  const activeDaysLast7 = intel?.streak.activeDaysLast7 ?? 0;
  const todayMinutes = intel?.streak.todayMinutes ?? 0;
  const dailyTarget = Math.max(1, user.profile.dailyMinutes || 30);
  const dailyGoalPct = Math.round((todayMinutes / dailyTarget) * 100);
  const cappedGoalPct = Math.min(100, dailyGoalPct);

  // Active weekday dots derived from last 7 days of activity log
  const activeWeekdaySet = useMemo(() => {
    const set = new Set<number>();
    const weekAgo = Date.now() - 7 * 86400 * 1000;
    for (const evt of workspace.activityLog) {
      const ts = new Date(evt.timestamp).getTime();
      if (ts >= weekAgo) {
        set.add(new Date(ts).getDay());
      }
    }
    return set;
  }, [workspace.activityLog]);

  // Adaptive summary line for hero insight banner
  const insightLines = useMemo(() => {
    const kp = user.profile.knowledgeProfile;
    const summary = kp.summary?.trim();
    if (summary) {
      const sentences = summary.split(/(?<=\.)\s+/).filter(Boolean);
      return {
        primary: sentences[0] || summary,
        secondary: sentences.slice(1).join(' '),
      };
    }
    const topicCount = kp.topicMastery.length;
    const strong = kp.topicMastery
      .filter((t) => t.status === 'mastered' || t.status === 'proficient' || t.status === 'strong')
      .map((t) => t.topic)
      .slice(0, 3);
    const weak = activeGaps.map((g) => g.topic).slice(0, 2);

    const primary =
      topicCount > 0
        ? `Assessed ${topicCount} topic${topicCount === 1 ? '' : 's'} in your Knowledge Profile.${
            strong.length > 0 ? ` Demonstrated strength in ${strong.join(', ')}.` : ''
          }`
        : `Your personal AI learning workspace is calibrated to ${
            user.profile.classOrGrade || user.profile.educationBackground.replace(/_/g, ' ')
          }.`;
    const secondary =
      weak.length > 0
        ? `Recommended focus: Prerequisite building in ${weak.join(' and ')}.`
        : 'Recommended focus: Generate an adaptive course or run a quick AI Teacher step to build mastery evidence.';
    return { primary, secondary };
  }, [user.profile, activeGaps]);

  async function handleDismissRec(recId: string) {
    try {
      const res = await api.dismissRecommendation(recId);
      onWorkspaceUpdated?.(res.workspace);
      setIntel((prev) =>
        prev
          ? { ...prev, recommendations: prev.recommendations.filter((r) => r.id !== recId) }
          : prev
      );
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Unable to dismiss recommendation.');
    }
  }

  function handleRecommendationAction(tab: string, payload?: string) {
    if (tab === 'lesson' && payload) {
      const [cid, lid] = payload.split('::');
      if (cid) {
        onOpenCourse(cid, lid);
        return;
      }
    }
    if (tab === 'courses' && payload) {
      onQuickGenerateCourse(payload);
      return;
    }
    onNavigate(tab as WorkspaceTab);
  }

  const firstName = user.profile.fullName.split(' ')[0] || 'Learner';
  const stageText =
    user.profile.classOrGrade ||
    user.profile.currentStageLabel ||
    user.profile.educationBackground.replace(/_/g, ' ');

  return (
    <div className="space-y-6">
      {/* Row 1: Greeting & Daily Target Badge */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-[32px] font-extrabold tracking-tight leading-tight flex items-center gap-2.5">
          <span className="edunova-gradient-text">
            {getTimeGreeting()}, {firstName}
          </span>
          <span aria-hidden="true" className="text-2xl sm:text-[28px]">
            👋
          </span>
        </h1>

        <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 px-3.5 py-2 rounded-2xl sm:rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] w-fit max-w-full">
          <CheckCircle2
            className={`w-4 h-4 shrink-0 ${
              cappedGoalPct >= 100 ? 'text-[var(--semantic-success)]' : 'text-[var(--accent-cyan)]'
            }`}
          />
          <span>
            Daily Target:{' '}
            <strong className="font-mono tabular-nums text-[var(--text-primary)]">
              {dailyTarget} min
            </strong>
          </span>
          <span aria-hidden="true" className="opacity-40">
            ·
          </span>
          <span>
            Today:{' '}
            <strong className="font-mono tabular-nums text-[var(--text-primary)]">
              {todayMinutes}m logged
            </strong>{' '}
            <span className="text-[var(--text-muted)] font-mono tabular-nums">
              ({cappedGoalPct}%{cappedGoalPct >= 100 ? ' completed' : ''})
            </span>
          </span>
        </div>
      </div>

      {/* Row 2: Luminous AI Insight Summary Banner */}
      <div className="edunova-insight-banner edunova-ambient-sparkles relative overflow-hidden rounded-2xl px-5 sm:px-6 py-4 flex items-center gap-4 text-white">
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 inline-flex items-center justify-center shrink-0 backdrop-blur-xs">
          <SparkleStar className="w-5 h-5 text-white" />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5 text-[13.5px] sm:text-[14.5px] leading-snug">
          <p className="font-semibold text-white">{insightLines.primary}</p>
          {insightLines.secondary && (
            <p className="font-medium text-white/90">{insightLines.secondary}</p>
          )}
        </div>
        <SparkleStar className="hidden sm:block w-4 h-4 text-white/70 shrink-0 -mt-5" />
      </div>

      {/* Row 3: Quick AI Course Generator Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!quickTopic.trim()) return;
          onQuickGenerateCourse(quickTopic.trim());
          setQuickTopic('');
        }}
        className="edunova-surface-card rounded-2xl p-2 pl-4 flex flex-col sm:flex-row sm:items-center gap-2 focus-within:border-[var(--border-glow)] transition-colors"
      >
        <input
          type="text"
          value={quickTopic}
          onChange={(e) => setQuickTopic(e.target.value)}
          placeholder="What would you like to learn today?"
          aria-label="Generate an AI course topic"
          className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] py-2 focus:outline-none min-w-0"
        />
        <Button type="submit" variant="primary" size="md" className="px-5">
          <Sparkles className="w-4 h-4" />
          Generate AI Course
        </Button>
      </form>

      {/* Row 4: 4-Column KPI Stat Cards matching reference */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Learning Streak */}
        <Card className="p-5 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">Learning Streak</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--text-primary)] leading-none">
              {streakDays}{' '}
              <span className="text-lg font-bold font-sans">
                Day{streakDays === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              {activeDaysLast7}/7 active days this week
            </div>
          </div>

          <div className="flex flex-col items-end justify-between gap-2.5 shrink-0">
            <FlameGlyph className="w-10 h-10" />
            <div className="flex items-center gap-1" aria-label="Last 7 days activity">
              {WEEK_INITIALS.map((day, idx) => {
                const isActive = activeWeekdaySet.has(idx);
                return (
                  <div key={`${day}-${idx}`} className="flex flex-col items-center gap-0.5">
                    <span className="text-[8.5px] font-bold text-[var(--text-muted)]">{day}</span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isActive
                          ? 'bg-[var(--accent-primary)] shadow-[0_0_6px_rgba(139,92,246,0.7)]'
                          : 'bg-[var(--text-muted)]/28'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        {/* KPI 2: Active Courses */}
        <Card className="p-5 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">Active Courses</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--text-primary)] leading-none">
              {stats.courseCount}{' '}
              <span className="text-lg font-bold font-sans">
                Course{stats.courseCount === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)] truncate">
              {stats.totalLessonsCompleted}/{stats.totalLessons} lessons completed
              {stats.nextLessonTitle ? ` · Next: ${stats.nextLessonTitle}` : ''}
            </div>
          </div>
          <BookGlowGlyph className="w-11 h-11 shrink-0" />
        </Card>

        {/* KPI 3: Study Time Logged with Gradient Circular Ring */}
        <Card className="p-5 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Study Time Logged
            </div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--text-primary)] leading-none">
              {todayMinutes > 0 ? todayMinutes : stats.totalMinutes}{' '}
              <span className="text-lg font-bold font-sans">min</span>
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              {cappedGoalPct >= 100
                ? `Daily goal: ${dailyTarget} min reached`
                : `Daily goal: ${Math.max(0, dailyTarget - todayMinutes)} min remaining`}
            </div>
          </div>
          <ProgressRing percent={dailyGoalPct} size={56} stroke={5.5} />
        </Card>

        {/* KPI 4: Open Knowledge Gaps */}
        <Card className="p-5 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Open Knowledge Gaps
            </div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--text-primary)] leading-none">
              {stats.openGaps}{' '}
              <span className="text-lg font-bold font-sans">
                Gap{stats.openGaps === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              {stats.dueCards} flashcard{stats.dueCards === 1 ? '' : 's'} due for review
            </div>
          </div>
          <AlertCoralGlyph className="w-10 h-10 shrink-0" />
        </Card>
      </div>

      {/* Exact Continue Learning Resume Banner (when learner has a saved AI Teacher step) */}
      {workspace.lastLearningPosition && (
        <div className="edunova-surface-card rounded-2xl p-4 sm:p-5 border border-[var(--border-glow)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusLabel tone="info" label="Pick Up Where You Paused" />
              <span className="font-semibold text-[var(--accent-cyan)]">
                {workspace.lastLearningPosition.subject}
              </span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                ·
              </span>
              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                Step {workspace.lastLearningPosition.stepIndex + 1} of{' '}
                {workspace.lastLearningPosition.totalSteps}
              </span>
            </div>
            <h2 className="text-base font-bold text-[var(--text-primary)] truncate">
              {workspace.lastLearningPosition.lessonTitle}
            </h2>
            <p className="text-xs text-[var(--text-muted)] truncate">
              {workspace.lastLearningPosition.courseTitle}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              onOpenCourse(
                workspace.lastLearningPosition!.courseId,
                workspace.lastLearningPosition!.lessonId
              )
            }
            className="shrink-0"
          >
            Resume AI Teacher Step
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      )}

      {/* Row 5: Recommended Next Actions */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <h2 className="text-[17px] font-bold text-[var(--text-primary)] tracking-tight">
            Recommended Next Actions
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Derived from your adaptive mastery, due cards & active courses
          </span>
        </div>

        {intel && intel.recommendations.length > 0 ? (
          <div className="grid md:grid-cols-2 gap-4">
            {intel.recommendations.slice(0, 2).map((rec) => {
              const isHigh = rec.priority === 'high';
              return (
                <Card key={rec.id} className="group p-5 flex flex-col justify-between gap-4 relative min-w-0 overflow-hidden">
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-[var(--text-primary)] leading-snug pr-5">
                          {rec.title}
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          {stageText}
                          {user.profile.educationSystem ? ` · ${user.profile.educationSystem}` : ''}
                        </p>
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] line-clamp-2">
                        {rec.reason}
                      </div>
                    </div>
                    <SubjectArtwork subject={rec.title + ' ' + rec.reason} className="w-12 h-12 sm:w-16 sm:h-16 shrink-0 mt-2" />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDismissRec(rec.id)}
                    aria-label="Dismiss recommendation"
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer transition-opacity absolute top-2.5 right-2.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                        isHigh
                          ? 'bg-[#F6A856]/10 border-[#F6A856]/25 text-[#F6A856]'
                          : 'bg-[var(--semantic-info)]/12 border-[var(--semantic-info)]/28 text-[var(--semantic-info)]'
                      }`}
                    >
                      {isHigh ? (
                        <Flame className="w-3 h-3 shrink-0" />
                      ) : (
                        <Sparkles className="w-3 h-3 shrink-0" />
                      )}
                      {rec.priority.charAt(0).toUpperCase() + rec.priority.slice(1)} Priority
                    </span>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleRecommendationAction(rec.destinationTab, rec.payload)}
                    >
                      {rec.actionLabel}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            <Card className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Explore a Personalised Course
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Turn any topic or exam syllabus into interactive step-by-step AI Teacher lessons.
                </p>
                <div className="pt-1">
                  <Button size="sm" variant="primary" onClick={() => onNavigate('courses')}>
                    Open Courses <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
              <SubjectArtwork subject="science" className="w-16 h-16 shrink-0" />
            </Card>
            <Card className="p-5 flex items-center justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Open Your Learning Twin
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Inspect mastery calibration, misconception categories, and preferred teaching style.
                </p>
                <div className="pt-1">
                  <Button size="sm" variant="primary" onClick={() => onNavigate('twin')}>
                    Inspect Twin <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
              <SubjectArtwork subject="coding" className="w-16 h-16 shrink-0" />
            </Card>
          </div>
        )}
      </section>

      {/* Row 6: Asymmetric Split — Continue Learning (8 cols) + Knowledge Gaps (4 cols) */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Continue Learning */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold text-[var(--text-primary)] tracking-tight">
                Continue Learning
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('courses')}
                className="text-xs font-semibold text-[#A285FF] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Open Course Studio →
              </button>
            </div>

            {workspace.courses.length === 0 ? (
              <Card className="p-7 space-y-4">
                <BookGlowGlyph className="w-11 h-11" />
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    No courses enrolled yet
                  </h3>
                  <p className="mt-1 text-sm text-[var(--text-secondary)] max-w-xl leading-relaxed">
                    Generate a personalised multi-module AI course tailored to your Knowledge Profile,
                    or enroll in a curated open-licensed course across STEM, Programming, and Humanities.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button variant="primary" onClick={() => onNavigate('courses')}>
                    <Sparkles className="w-4 h-4" />
                    Generate My First Course
                  </Button>
                  <Button variant="secondary" onClick={() => onNavigate('tutor')}>
                    <Bot className="w-4 h-4" />
                    Ask AI Tutor
                  </Button>
                </div>
              </Card>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4">
                {workspace.courses.slice(0, 4).map((course) => {
                  const prog = getCourseProgress(course);
                  return (
                    <Card
                      key={course.id}
                      interactive
                      onClick={() => onOpenCourse(course.id, prog.nextLessonId)}
                      className="p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-14 h-14 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] inline-flex items-center justify-center shrink-0">
                          <SubjectArtwork subject={course.subject + ' ' + course.title} className="w-11 h-11" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-semibold text-[var(--accent-cyan)] truncate">
                            {course.subject}
                          </div>
                          <h3 className="text-[15px] font-bold text-[var(--text-primary)] truncate mt-0.5">
                            {course.title}
                          </h3>
                          <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                            {prog.completed}/{prog.total} lessons · {prog.percent}%
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                          <div
                            className="h-full rounded-full edunova-gradient transition-all duration-300"
                            style={{ width: `${Math.max(prog.percent, 6)}%` }}
                          />
                        </div>
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0">
                          Resume Lesson →
                        </span>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>

          {/* 7-Day Study Activity Chart */}
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  7-Day Study Activity
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Minutes logged per day vs your {dailyTarget}m daily goal
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-semibold text-[#A285FF] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Full Analytics →
              </button>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={intel?.weeklyProgress || []}
                  margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="en-bar-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#C84DF5" />
                      <stop offset="55%" stopColor="#8556F7" />
                      <stop offset="100%" stopColor="#4C84FF" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,224,0.12)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(139, 92, 246, 0.08)' }}
                    contentStyle={{
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <Bar
                    dataKey="minutes"
                    name="Minutes studied"
                    fill="url(#en-bar-grad)"
                    radius={[7, 7, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Core Tools Quick Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { tab: 'tutor' as WorkspaceTab, icon: Bot, title: 'AI Tutor', desc: '11 adaptive modes', color: 'text-[#A285FF]' },
              { tab: 'quizzes' as WorkspaceTab, icon: ClipboardCheck, title: 'Quizzes', desc: 'Adaptive diagnostics', color: 'text-[#62A2FF]' },
              { tab: 'flashcards' as WorkspaceTab, icon: Layers, title: `Flashcards (${stats.dueCards})`, desc: 'SM-2 active recall', color: 'text-[#45C9EE]' },
              { tab: 'focus' as WorkspaceTab, icon: Timer, title: 'Focus Mode', desc: 'Deep Pomodoro', color: 'text-[#38D292]' },
            ].map((tool) => {
              const Icon = tool.icon;
              return (
                <Card
                  key={tool.tab}
                  interactive
                  onClick={() => onNavigate(tool.tab)}
                  className="p-4 space-y-1.5"
                >
                  <Icon className={`w-4 h-4 ${tool.color}`} />
                  <div className="text-sm font-bold text-[var(--text-primary)]">{tool.title}</div>
                  <p className="text-xs text-[var(--text-muted)]">{tool.desc}</p>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Right 4 columns: Knowledge Gaps + Upcoming Tasks + Recent Activity */}
        <div className="lg:col-span-4 space-y-5">
          {/* Knowledge Gaps Card matching bottom-right of reference */}
          <Card className="p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[var(--text-primary)]">Knowledge Gaps</h3>
              <button
                type="button"
                onClick={() => onNavigate('gaps')}
                className="text-xs font-semibold text-[#A285FF] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Inspect All
              </button>
            </div>
            {activeGaps.length === 0 ? (
              <div className="text-xs text-[var(--text-secondary)] leading-relaxed py-2">
                No active knowledge gaps detected yet. Complete an adaptive check or quiz to surface
                concepts needing reinforcement.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeGaps.map((gap) => (
                  <button
                    key={gap.id}
                    type="button"
                    onClick={() => onNavigate('gaps')}
                    className="w-full text-left px-3.5 py-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] hover:border-[var(--border-glow)] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                        {gap.topic}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {gap.subject}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-[var(--semantic-warning)] shrink-0">
                      <TriangleAlert className="w-3.5 h-3.5" />
                      {gap.severity === 'high' ? '~30 min' : '~15 min'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {/* Upcoming Study Tasks */}
          <Card className="p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[var(--text-primary)] flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[var(--accent-secondary)]" />
                Study Tasks
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('planner')}
                className="text-xs font-semibold text-[#A285FF] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Planner
              </button>
            </div>
            {upcomingTasks.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  No sessions scheduled yet. Build a personalised plan for your {dailyTarget}-minute
                  daily budget.
                </p>
                <Button size="sm" variant="secondary" onClick={() => onNavigate('planner')}>
                  Open Study Planner <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {upcomingTasks.map((task) => (
                  <label
                    key={task.id}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] cursor-pointer hover:border-[var(--border-strong)]"
                  >
                    <input
                      type="checkbox"
                      checked={task.completed}
                      onChange={(e) => onToggleTask(task.id, e.target.checked)}
                      className="mt-0.5 accent-[#8B5CF6]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {task.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                        {task.scheduledDate} · {task.durationMinutes}m · {task.subject}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </Card>

          {/* Recent Activity */}
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[var(--text-primary)]">Recent Activity</h3>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-semibold text-[#A285FF] hover:text-[var(--text-primary)] cursor-pointer"
              >
                All
              </button>
            </div>
            {workspace.activityLog.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Verified learning sessions will appear here as you study.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {workspace.activityLog.slice(0, 4).map((evt) => (
                  <div
                    key={evt.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {evt.title}
                      </div>
                      <div className="text-[var(--text-muted)] text-[11px]">
                        {evt.subject} · {new Date(evt.timestamp).toLocaleDateString()}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                      {evt.score !== undefined ? `${evt.score}%` : `${evt.minutesSpent}m`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
