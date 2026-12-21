import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Bot,
  CheckCircle2,
  Circle,
  ExternalLink,
  Flag,
  GraduationCap,
  Layers,
  Loader2,
  NotebookPen,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { Course, Lesson, TutorMode, UserPublic, UserWorkspaceData } from '../../../shared/types';
import { api } from '../../lib/api';
import { Button, Card, Input, Modal, StatusLabel, Textarea } from '../ui/Primitives';
import { InteractiveTeacherPanel } from './InteractiveTeacherPanel';

interface LessonEnvironmentViewProps {
  course: Course;
  initialLessonId?: string;
  onLessonChange?: (lessonId: string) => void;
  onBackToCourses: () => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData, user?: unknown) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function LessonEnvironmentView({
  course,
  initialLessonId,
  onLessonChange,
  onBackToCourses,
  onWorkspaceUpdated,
  onNotify,
}: LessonEnvironmentViewProps) {
  const flatLessons = useMemo(() => {
    const list: {
      moduleTitle: string;
      chapterTitle: string;
      lesson: Lesson;
    }[] = [];
    for (const m of course.modules) {
      for (const ch of m.chapters) {
        for (const l of ch.lessons) {
          list.push({ moduleTitle: m.title, chapterTitle: ch.title, lesson: l });
        }
      }
    }
    return list;
  }, [course]);

  const [activeLessonId, setActiveLessonId] = useState<string>(
    initialLessonId || flatLessons[0]?.lesson.id || ''
  );

  useEffect(() => {
    if (initialLessonId && initialLessonId !== activeLessonId) {
      setActiveLessonId(initialLessonId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLessonId]);

  useEffect(() => {
    if (activeLessonId) {
      onLessonChange?.(activeLessonId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLessonId]);
  const [viewMode, setViewMode] = useState<'teacher' | 'notes'>('teacher');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);

  // Interactive Practice answers per question id
  const [practiceAnswers, setPracticeAnswers] = useState<Record<string, string>>({});
  const [practiceChecked, setPracticeChecked] = useState<Record<string, boolean>>({});

  // Quick Save Note / Flashcards loading states
  const [savingNote, setSavingNote] = useState(false);
  const [makingCards, setMakingCards] = useState(false);

  // Lesson Explanation Adaptation, Bookmark & Content Report
  const [adaptingStyle, setAdaptingStyle] = useState<string | null>(null);
  const [adaptedPanel, setAdaptedPanel] = useState<{
    styleLabel: string;
    heading: string;
    adaptedExplanation: string;
    keyTakeaway: string;
  } | null>(null);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Contextual Inline AI Tutor drawer (streaming + cancellable)
  const [tutorOpen, setTutorOpen] = useState(false);
  const [tutorSessionId, setTutorSessionId] = useState<string | undefined>(undefined);
  const [tutorMode, setTutorMode] = useState<TutorMode>('adaptive');
  const [tutorInput, setTutorInput] = useState('');
  const [tutorSending, setTutorSending] = useState(false);
  const [tutorMessages, setTutorMessages] = useState<
    { id: string; role: 'user' | 'assistant'; content: string }[]
  >([]);
  const [tutorStreamingText, setTutorStreamingText] = useState('');
  const [savingTutorNoteId, setSavingTutorNoteId] = useState<string | null>(null);
  const [savedTutorNoteIds, setSavedTutorNoteIds] = useState<Record<string, boolean>>({});

  const genAbortRef = useRef<AbortController | null>(null);
  const adaptAbortRef = useRef<AbortController | null>(null);
  const tutorAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      genAbortRef.current?.abort();
      adaptAbortRef.current?.abort();
      tutorAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (initialLessonId && flatLessons.some((f) => f.lesson.id === initialLessonId)) {
      setActiveLessonId(initialLessonId);
    }
  }, [initialLessonId, flatLessons]);

  const activeIndex = flatLessons.findIndex((f) => f.lesson.id === activeLessonId);
  const activeEntry = flatLessons[activeIndex] || flatLessons[0];
  const lesson = activeEntry?.lesson;

  // Reset per-lesson practice state when lesson switches
  useEffect(() => {
    setPracticeAnswers({});
    setPracticeChecked({});
    setGenError(null);
    setAdaptedPanel(null);
  }, [activeLessonId]);

  const ADAPT_STYLES: {
    id: 'simpler' | 'deeper' | 'analogy' | 'step_by_step' | 'derivation' | 'real_world';
    label: string;
  }[] = [
    { id: 'simpler', label: 'Simpler' },
    { id: 'deeper', label: 'Deeper' },
    { id: 'analogy', label: 'Analogy' },
    { id: 'step_by_step', label: 'Step-by-Step' },
    { id: 'derivation', label: 'Derivation' },
    { id: 'real_world', label: 'Real-World' },
  ];

  async function handleAdaptExplanation(
    style: 'simpler' | 'deeper' | 'analogy' | 'step_by_step' | 'derivation' | 'real_world',
    label: string
  ) {
    if (!lesson) return;
    adaptAbortRef.current?.abort();
    const controller = new AbortController();
    adaptAbortRef.current = controller;
    setAdaptingStyle(style);
    try {
      const res = await api.adaptLesson(course.id, lesson.id, style, controller.signal);
      setAdaptedPanel({
        styleLabel: label,
        heading: res.heading,
        adaptedExplanation: res.adaptedExplanation,
        keyTakeaway: res.keyTakeaway,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotify('error', err instanceof Error ? err.message : 'Could not adapt explanation.');
    } finally {
      if (adaptAbortRef.current === controller) adaptAbortRef.current = null;
      setAdaptingStyle(null);
    }
  }

  async function handleToggleBookmark() {
    if (!lesson) return;
    setBookmarkBusy(true);
    try {
      const res = await api.toggleBookmarkLesson(course.id, lesson.id);
      onWorkspaceUpdated(res.workspace);
      onNotify('info', lesson.bookmarked ? 'Bookmark removed.' : 'Lesson bookmarked.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update bookmark.');
    } finally {
      setBookmarkBusy(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!lesson || reportReason.trim().length < 5) return;
    setSubmittingReport(true);
    try {
      const res = await api.reportLessonContent(course.id, lesson.id, reportReason.trim());
      onWorkspaceUpdated(res.workspace);
      setReportReason('');
      setReportModalOpen(false);
      onNotify('success', 'Thank you — content issue logged for review.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmittingReport(false);
    }
  }

  async function handleGenerateLesson(targetLessonId: string) {
    genAbortRef.current?.abort();
    const controller = new AbortController();
    genAbortRef.current = controller;
    setGenerating(true);
    setGenError(null);
    try {
      const res = await api.generateLesson(course.id, targetLessonId, controller.signal);
      onWorkspaceUpdated(res.workspace);
      onNotify('success', 'Lesson generated and saved to your course.');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        onNotify('info', 'Lesson generation cancelled.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to generate lesson content.';
      setGenError(msg);
      onNotify('error', msg);
    } finally {
      if (genAbortRef.current === controller) genAbortRef.current = null;
      setGenerating(false);
    }
  }

  async function handleToggleComplete() {
    if (!lesson) return;
    setCompleting(true);
    try {
      const res = await api.completeLesson(course.id, lesson.id, !lesson.completed);
      onWorkspaceUpdated(res.workspace, res.user);
      onNotify(
        'success',
        !lesson.completed ? `Marked "${lesson.title}" complete.` : 'Lesson marked incomplete.'
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update lesson status.');
    } finally {
      setCompleting(false);
    }
  }

  async function handleSaveSummaryToNotes() {
    if (!lesson?.content) return;
    setSavingNote(true);
    try {
      const body = [
        `Concept Overview:\n${lesson.content.conceptOverview}`,
        lesson.content.keyFormulasOrCode
          ? `\nKey Formulas / Code:\n${lesson.content.keyFormulasOrCode}`
          : '',
        `\nKey Summary Points:\n${lesson.content.summaryPoints.map((s) => `- ${s}`).join('\n')}`,
        `\nRevision Checkpoint:\n${lesson.content.revisionCheckpoint}`,
      ]
        .filter(Boolean)
        .join('\n');

      const res = await api.createNote({
        title: `${lesson.title} — Study Summary`,
        subject: course.subject,
        courseId: course.id,
        lessonId: lesson.id,
        content: body,
        tags: [course.subject, 'Lesson Summary'],
      });
      onWorkspaceUpdated(res.workspace);
      onNotify('success', 'Saved structured lesson summary to your Notes.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleGenerateLessonFlashcards() {
    if (!lesson?.content) return;
    setMakingCards(true);
    try {
      const sourceText = `${lesson.content.conceptOverview}\n${lesson.content.deepExplanation.join('\n')}\n${lesson.content.summaryPoints.join('\n')}`;
      const res = await api.generateFlashcards({
        topic: lesson.title,
        subject: course.subject,
        deck: course.title,
        sourceText,
        count: 5,
        courseId: course.id,
      });
      onWorkspaceUpdated(res.workspace);
      onNotify('success', `Added ${res.cards.length} flashcards to your "${course.title}" deck.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to generate flashcards.');
    } finally {
      setMakingCards(false);
    }
  }

  async function handleSendTutorMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!tutorInput.trim() || !lesson || tutorSending) return;
    const msgText = tutorInput.trim();
    setTutorInput('');
    setTutorMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', content: msgText },
    ]);
    setTutorSending(true);
    setTutorStreamingText('');

    const controller = new AbortController();
    tutorAbortRef.current = controller;

    let streamErrored = false;
    try {
      await api.tutorChatStream(
        {
          sessionId: tutorSessionId,
          message: msgText,
          mode: tutorMode,
          courseId: course.id,
          lessonTitle: lesson.title,
          subject: course.subject,
        },
        {
          onChunk: (delta) => {
            setTutorStreamingText((prev) => prev + delta);
          },
          onDone: (done) => {
            setTutorSessionId(done.session.id);
            setTutorMessages(
              done.session.messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))
            );
            onWorkspaceUpdated(done.workspace);
          },
          onError: (errMsg) => {
            streamErrored = true;
            onNotify('error', errMsg);
          },
        },
        controller.signal
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        onNotify('info', 'Stopped tutor response.');
      } else if (!streamErrored) {
        onNotify('error', err instanceof Error ? err.message : 'AI Tutor could not reply.');
      }
    } finally {
      tutorAbortRef.current = null;
      setTutorSending(false);
      setTutorStreamingText('');
    }
  }

  async function handleSaveTutorReplyToNotes(msgId: string, content: string) {
    if (!lesson || savingTutorNoteId) return;
    setSavingTutorNoteId(msgId);
    try {
      const res = await api.createNote({
        title: `${lesson.title} — Lesson Tutor Note`,
        subject: course.subject,
        courseId: course.id,
        lessonId: lesson.id,
        content,
        tags: [course.subject, 'lesson-tutor'],
      });
      onWorkspaceUpdated(res.workspace);
      setSavedTutorNoteIds((prev) => ({ ...prev, [msgId]: true }));
      onNotify('success', 'Saved tutor answer to your Study Notes.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingTutorNoteId(null);
    }
  }

  const completedCount = flatLessons.filter((f) => f.lesson.completed).length;
  const progressPct =
    flatLessons.length > 0 ? Math.round((completedCount / flatLessons.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="sm" onClick={onBackToCourses}>
            <ArrowLeft className="w-4 h-4" /> Courses
          </Button>
          <div className="min-w-0">
            <div className="text-xs text-[var(--text-muted)] truncate">
              {course.subject} · {completedCount}/{flatLessons.length} lessons completed ({progressPct}%)
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] truncate">
              {course.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {lesson && (
            <>
              <Button
                variant={lesson.bookmarked ? 'primary' : 'secondary'}
                size="sm"
                loading={bookmarkBusy}
                onClick={handleToggleBookmark}
                aria-label={lesson.bookmarked ? 'Remove bookmark' : 'Bookmark lesson'}
              >
                {lesson.bookmarked ? (
                  <BookmarkCheck className="w-4 h-4" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {lesson.bookmarked ? 'Bookmarked' : 'Bookmark'}
                </span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setReportModalOpen(true)}
                title="Report factual or unclear content"
              >
                <Flag className="w-4 h-4" />
              </Button>
            </>
          )}
          <Button variant="secondary" size="sm" onClick={() => setTutorOpen((v) => !v)}>
            <Bot className="w-4 h-4 text-[var(--accent-primary)]" />
            {tutorOpen ? 'Hide Lesson Tutor' : 'Ask AI Tutor'}
          </Button>
        </div>
      </div>

      {/* Main Split: Curriculum Sidebar + Lesson Stage (+ Optional Tutor Drawer) */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Curriculum Navigator */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
          <Card className="p-4 space-y-4 max-h-[calc(100vh-190px)] overflow-y-auto">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-[var(--text-primary)]">Course Progress</span>
                <span className="font-mono tabular-nums text-[var(--accent-cyan)]">
                  {progressPct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                <div className="h-full edunova-gradient" style={{ width: `${progressPct}%` }} />
              </div>
            </div>

            {course.externalSource && (
              <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  External Curriculum Reference
                </div>
                <div>
                  {course.externalSource.publisher} ({course.externalSource.license})
                </div>
                <a
                  href={course.externalSource.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent-primary)] hover:underline"
                >
                  View Publisher Source <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            <div className="space-y-4">
              {course.modules.map((mod, mi) => (
                <div key={mod.id} className="space-y-2">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    {mi + 1}. {mod.title}
                  </div>
                  {mod.chapters.map((ch) => (
                    <div key={ch.id} className="space-y-1 pl-2 border-l border-[var(--border-subtle)]">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] px-2 py-0.5">
                        {ch.title}
                      </div>
                      {ch.lessons.map((l) => {
                        const isActive = l.id === lesson?.id;
                        return (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setActiveLessonId(l.id)}
                            className={`w-full px-2.5 py-2 rounded-lg text-left text-xs flex items-start gap-2 transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {l.completed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0 mt-0.5" />
                            ) : (
                              <Circle className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                            )}
                            <span className="flex-1 leading-snug">{l.title}</span>
                            {l.bookmarked && (
                              <BookmarkCheck className="w-3.5 h-3.5 text-[var(--accent-cyan)] shrink-0 mt-0.5" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </Card>
        </aside>

        {/* Lesson Content Canvas */}
        <div className={tutorOpen ? 'lg:col-span-5 xl:col-span-6 space-y-6' : 'lg:col-span-8 xl:col-span-9 space-y-6'}>
          {lesson ? (
            <>
              <Card className="p-6 sm:p-8 space-y-6">
                {/* Lesson Header */}
                <div className="pb-5 border-b border-[var(--border-subtle)] space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>{activeEntry.moduleTitle}</span>
                    <span aria-hidden="true">/</span>
                    <span>{activeEntry.chapterTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{lesson.estimatedMinutes} min</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{lesson.difficulty}</span>
                  </div>
                  <h2 className="text-2xl font-bold text-[var(--text-primary)]">{lesson.title}</h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    <span className="font-semibold text-[var(--text-primary)]">Objective: </span>
                    {lesson.objective}
                  </p>
                  {lesson.prerequisiteNote && (
                    <p className="text-xs text-[var(--accent-cyan)]">
                      Prerequisite bridge: {lesson.prerequisiteNote}
                    </p>
                  )}

                  {/* Lesson Learning Mode Toggle: Interactive AI Teacher (Default) vs Reference Study Notes */}
                  <div className="pt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setViewMode('teacher')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                        viewMode === 'teacher'
                          ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <GraduationCap className="w-4 h-4 text-[var(--accent-primary)]" />
                      Interactive AI Teacher (Step-by-Step)
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('notes')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                        viewMode === 'notes'
                          ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <BookOpen className="w-4 h-4 text-[var(--accent-cyan)]" />
                      Reference Study Notes
                    </button>
                  </div>
                </div>

                {viewMode === 'teacher' ? (
                  <InteractiveTeacherPanel
                    course={course}
                    lesson={lesson}
                    onWorkspaceUpdated={(ws, updatedUser) =>
                      onWorkspaceUpdated(ws, updatedUser as UserPublic | undefined)
                    }
                    onNotify={onNotify}
                    onNextLesson={
                      activeIndex < flatLessons.length - 1
                        ? () => setActiveLessonId(flatLessons[activeIndex + 1].lesson.id)
                        : undefined
                    }
                  />
                ) : !lesson.content ? (
                  <div className="py-10 text-center space-y-4">
                    <div className="w-12 h-12 rounded-xl bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] inline-flex items-center justify-center mx-auto">
                      {generating ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                      ) : (
                        <BookOpen className="w-6 h-6" />
                      )}
                    </div>
                    <div className="max-w-md mx-auto">
                      <h3 className="text-base font-bold text-[var(--text-primary)]">
                        {generating
                          ? 'Generating substantive lesson content with Gemini...'
                          : 'Ready to generate this personalised lesson'}
                      </h3>
                      <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                        EduNova generates full explanations, formulas or code, step-by-step worked
                        examples, practice questions, and summaries on demand—and saves them
                        permanently to your course.
                      </p>
                    </div>
                    {genError && (
                      <div className="max-w-md mx-auto p-3 rounded-lg bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 text-xs text-[var(--semantic-error)]">
                        {genError}
                      </div>
                    )}
                    <div className="flex items-center justify-center gap-2.5">
                      <Button
                        variant="primary"
                        size="lg"
                        loading={generating}
                        onClick={() => void handleGenerateLesson(lesson.id)}
                      >
                        <Sparkles className="w-4 h-4" />
                        {genError ? 'Retry Lesson Generation' : 'Generate Lesson Content'}
                      </Button>
                      {generating && (
                        <Button
                          variant="secondary"
                          size="lg"
                          onClick={() => genAbortRef.current?.abort()}
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-8">
                    {/* 1. Concept Overview */}
                    <section className="space-y-2">
                      <h3 className="text-sm font-bold text-[var(--accent-cyan)]">
                        01. Concept Overview
                      </h3>
                      <p className="text-base leading-relaxed text-[var(--text-primary)]">
                        {lesson.content.conceptOverview}
                      </p>
                    </section>

                    {/* 2. Deep Explanation */}
                    <section className="space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[var(--accent-primary)]">
                          02. Deep Explanation
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[var(--text-muted)] mr-1">
                            Adapt view:
                          </span>
                          {ADAPT_STYLES.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              disabled={adaptingStyle !== null}
                              onClick={() => void handleAdaptExplanation(st.id, st.label)}
                              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {adaptingStyle === st.id ? 'Adapting…' : st.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {adaptedPanel && (
                        <div className="p-4 rounded-xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/35 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <span className="text-[11px] font-semibold text-[var(--accent-cyan)]">
                                Adapted Explanation · {adaptedPanel.styleLabel}
                              </span>
                              <h4 className="text-sm font-bold text-[var(--text-primary)]">
                                {adaptedPanel.heading}
                              </h4>
                            </div>
                            <button
                              type="button"
                              onClick={() => setAdaptedPanel(null)}
                              aria-label="Close adapted explanation"
                              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                            {adaptedPanel.adaptedExplanation}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] pt-1 border-t border-[var(--border-subtle)]">
                            <strong className="text-[var(--text-primary)]">Key Takeaway: </strong>
                            {adaptedPanel.keyTakeaway}
                          </p>
                        </div>
                      )}

                      <div className="space-y-4 text-[15px] leading-[1.7] text-[var(--text-secondary)] max-w-[72ch]">
                        {lesson.content.deepExplanation.map((para, idx) => (
                          <p key={idx}>{para}</p>
                        ))}
                      </div>
                    </section>

                    {/* Key Formulas / Code */}
                    {lesson.content.keyFormulasOrCode && (
                      <section className="space-y-2">
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Key Formulas, Laws & Notation
                        </h3>
                        <pre className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] overflow-x-auto text-xs font-mono text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                          {lesson.content.keyFormulasOrCode}
                        </pre>
                      </section>
                    )}

                    {/* 3. Worked Examples */}
                    {lesson.content.workedExamples.length > 0 && (
                      <section className="space-y-4">
                        <h3 className="text-sm font-bold text-[var(--accent-secondary)]">
                          03. Worked Examples
                        </h3>
                        <div className="space-y-4">
                          {lesson.content.workedExamples.map((ex, i) => (
                            <div
                              key={i}
                              className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3"
                            >
                              <div className="text-sm font-bold text-[var(--text-primary)]">
                                Example {i + 1}: {ex.title}
                              </div>
                              <p className="text-sm text-[var(--text-primary)]">{ex.problem}</p>
                              <ol className="space-y-1.5 list-decimal list-inside text-sm text-[var(--text-secondary)]">
                                {ex.steps.map((s, si) => (
                                  <li key={si} className="leading-relaxed">
                                    {s}
                                  </li>
                                ))}
                              </ol>
                              <div className="pt-2 border-t border-[var(--border-subtle)] text-sm">
                                <span className="font-semibold text-[var(--semantic-success)]">
                                  Solution:{' '}
                                </span>
                                <span className="text-[var(--text-primary)]">{ex.solution}</span>
                              </div>
                              <p className="text-xs text-[var(--text-muted)]">
                                Key takeaway: {ex.takeaway}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* 4. Interactive Practice Check */}
                    {lesson.content.practiceQuestions.length > 0 && (
                      <section className="space-y-4">
                        <h3 className="text-sm font-bold text-[var(--accent-primary)]">
                          04. Practice & Concept Check
                        </h3>
                        <div className="space-y-4">
                          {lesson.content.practiceQuestions.map((q, qi) => {
                            const ans = practiceAnswers[q.id] || '';
                            const isChecked = Boolean(practiceChecked[q.id]);
                            const isRight =
                              ans.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase() ||
                              (q.type !== 'mcq' &&
                                q.type !== 'true_false' &&
                                ans.trim().length > 0 &&
                                (q.correctAnswer.toLowerCase().includes(ans.trim().toLowerCase()) ||
                                  ans.trim().toLowerCase().includes(q.correctAnswer.toLowerCase())));

                            return (
                              <div
                                key={q.id}
                                className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3"
                              >
                                <div className="text-xs text-[var(--text-muted)]">
                                  Practice {qi + 1} · {q.type.replace('_', ' ')} · {q.difficulty}
                                </div>
                                <div className="text-sm font-semibold text-[var(--text-primary)]">
                                  {q.prompt}
                                </div>

                                {q.options && q.options.length > 0 ? (
                                  <div className="space-y-2">
                                    {q.options.map((opt) => (
                                      <button
                                        key={opt}
                                        type="button"
                                        disabled={isChecked}
                                        onClick={() =>
                                          setPracticeAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                        }
                                        className={`w-full px-3.5 py-2.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                                          ans === opt
                                            ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                                            : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        {opt}
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <Input
                                    disabled={isChecked}
                                    value={ans}
                                    onChange={(e) =>
                                      setPracticeAnswers((prev) => ({
                                        ...prev,
                                        [q.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Type your answer..."
                                  />
                                )}

                                {!isChecked ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={!ans.trim()}
                                    onClick={() =>
                                      setPracticeChecked((prev) => ({ ...prev, [q.id]: true }))
                                    }
                                  >
                                    Check Answer
                                  </Button>
                                ) : (
                                  <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-1.5 text-xs">
                                    <StatusLabel
                                      tone={isRight ? 'success' : 'warning'}
                                      label={
                                        isRight
                                          ? 'Correct'
                                          : `Expected: ${q.correctAnswer}`
                                      }
                                    />
                                    <p className="text-[var(--text-secondary)] leading-relaxed">
                                      {q.explanation}
                                    </p>
                                    {!isRight && q.misconceptionHint && (
                                      <p className="text-[var(--semantic-warning)]">
                                        Watch out for: {q.misconceptionHint}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* 5. Summary & Revision Checkpoint */}
                    <section className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3">
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        05. Lesson Summary & Revision Checkpoint
                      </h3>
                      <ul className="space-y-1.5 text-sm text-[var(--text-secondary)] list-disc list-inside">
                        {lesson.content.summaryPoints.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                      <div className="pt-2 border-t border-[var(--border-subtle)] text-xs text-[var(--text-primary)]">
                        <span className="font-semibold text-[var(--accent-cyan)]">
                          Active Recall Prompt:{' '}
                        </span>
                        {lesson.content.revisionCheckpoint}
                      </div>
                      {lesson.content.uncertaintyNote && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Note: {lesson.content.uncertaintyNote}
                        </p>
                      )}
                    </section>

                    {/* Lesson Action Footer */}
                    <div className="pt-5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={savingNote}
                          onClick={handleSaveSummaryToNotes}
                        >
                          <NotebookPen className="w-3.5 h-3.5" />
                          Save to Notes
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={makingCards}
                          onClick={handleGenerateLessonFlashcards}
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Create Flashcards
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={generating}
                          onClick={() => handleGenerateLesson(lesson.id)}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Regenerate
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {activeIndex > 0 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setActiveLessonId(flatLessons[activeIndex - 1].lesson.id)}
                          >
                            <ArrowLeft className="w-3.5 h-3.5" /> Previous
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={lesson.completed ? 'outline' : 'primary'}
                          loading={completing}
                          onClick={handleToggleComplete}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {lesson.completed ? 'Completed' : 'Mark Lesson Complete'}
                        </Button>
                        {activeIndex < flatLessons.length - 1 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setActiveLessonId(flatLessons[activeIndex + 1].lesson.id)}
                          >
                            Next Lesson <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </Card>
            </>
          ) : (
            <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
              No lessons found in this course.
            </Card>
          )}
        </div>

        {/* Inline Contextual AI Tutor Panel */}
        {tutorOpen && (
          <aside className="lg:col-span-3">
            <Card className="flex flex-col h-[calc(100vh-190px)] overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                  <Bot className="w-4 h-4 text-[var(--accent-primary)]" />
                  Lesson AI Tutor
                </div>
                <button
                  type="button"
                  onClick={() => setTutorOpen(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex flex-wrap gap-1">
                {(
                  [
                    ['adaptive', 'Adaptive'],
                    ['socratic', 'Socratic'],
                    ['worked_example', 'Example'],
                    ['prerequisite_bridge', 'Prereq'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTutorMode(m)}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      tutorMode === m
                        ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
                {tutorMessages.length === 0 ? (
                  <div className="text-[var(--text-muted)] leading-relaxed space-y-2">
                    <p>
                      Ask anything about <strong className="text-[var(--text-primary)]">{lesson?.title}</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setTutorInput(`Explain the intuition behind "${lesson?.title}" with a simple analogy.`)
                      }
                      className="block w-full text-left p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      “Explain this with an intuitive analogy”
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTutorInput(`What prerequisite concepts should I check before mastering "${lesson?.title}"?`)
                      }
                      className="block w-full text-left p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      “What prerequisites do I need?”
                    </button>
                  </div>
                ) : (
                  tutorMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-lg whitespace-pre-wrap leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] ml-4'
                          : 'bg-[var(--bg-secondary)] text-[var(--text-primary)] mr-2 border border-[var(--border-subtle)]'
                      }`}
                    >
                      <div>{m.content}</div>
                      {m.role === 'assistant' && (
                        <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] flex justify-end">
                          <button
                            type="button"
                            disabled={savingTutorNoteId === m.id}
                            onClick={() => void handleSaveTutorReplyToNotes(m.id, m.content)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-cyan)] cursor-pointer disabled:opacity-50"
                          >
                            {savedTutorNoteIds[m.id] ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-[var(--semantic-success)]" />
                                Saved to Notes
                              </>
                            ) : (
                              <>
                                <NotebookPen className="w-3 h-3" />
                                {savingTutorNoteId === m.id ? 'Saving…' : 'Save to Notes'}
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
                {tutorSending && (
                  <div className="p-3 rounded-lg whitespace-pre-wrap leading-relaxed bg-[var(--bg-secondary)] text-[var(--text-primary)] mr-2 border border-[var(--accent-primary)]/40">
                    {tutorStreamingText ? (
                      <>
                        {tutorStreamingText}
                        <span
                          className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-[var(--accent-cyan)] animate-pulse"
                          aria-hidden="true"
                        />
                      </>
                    ) : (
                      <span className="text-[var(--accent-primary)] flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking...
                      </span>
                    )}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSendTutorMessage}
                className="p-3 border-t border-[var(--border-subtle)] flex gap-2"
              >
                <Textarea
                  rows={2}
                  value={tutorInput}
                  onChange={(e) => setTutorInput(e.target.value)}
                  placeholder="Ask about this lesson..."
                  className="text-xs resize-none"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendTutorMessage(e);
                    }
                  }}
                />
                {tutorSending ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-label="Stop response"
                    onClick={() => tutorAbortRef.current?.abort()}
                    className="self-end"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </Button>
                ) : (
                  <Button type="submit" size="sm" variant="primary" disabled={!tutorInput.trim()} className="self-end">
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                )}
              </form>
            </Card>
          </aside>
        )}
      </div>

      <Modal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        title="Report Lesson Content Issue"
      >
        <form onSubmit={handleSubmitReport} className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Found a mathematical error, unclear explanation, or missing prerequisite in{' '}
            <strong className="text-[var(--text-primary)]">{lesson?.title}</strong>? Describe the
            issue below so it is logged for quality review.
          </p>
          <Textarea
            rows={4}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Describe what appears inaccurate or confusing..."
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setReportModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={submittingReport}
              disabled={reportReason.trim().length < 5}
            >
              Submit Report
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
