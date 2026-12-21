import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  Loader2,
  MessageSquare,
  NotebookPen,
  RefreshCw,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  Course,
  Lesson,
  LessonTeachingStep,
  TeacherControlAction,
  UserPublic,
  UserWorkspaceData,
} from '../../../shared/types';
import { DIFFICULTY_STAGE_LABELS } from '../../../shared/validation';
import { api } from '../../lib/api';
import { syncTeachingSessionToFirestore } from '../../lib/firebase';
import { Button, Input, StatusLabel, Textarea } from '../ui/Primitives';

interface InteractiveTeacherPanelProps {
  course: Course;
  lesson: Lesson;
  onWorkspaceUpdated: (ws: UserWorkspaceData, user?: UserPublic) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
  onNextLesson?: () => void;
}

const TEACHER_CONTROLS: { action: TeacherControlAction; label: string }[] = [
  { action: 'explain_differently', label: 'Explain differently' },
  { action: 'give_hint', label: 'Give me a hint' },
  { action: 'another_example', label: 'Show another example' },
  { action: 'make_easier', label: 'Make it easier' },
  { action: 'challenge_me', label: 'Challenge me' },
  { action: 'ask_question', label: 'Ask me a question' },
  { action: 'visual_explanation', label: 'Visual explanation' },
  { action: 'summarise', label: 'Summarise concept' },
  { action: 'let_me_try', label: 'Let me try myself' },
];

const STEP_LABELS = [
  '1. Warm-Up',
  '2. Core Idea',
  '3. Visual Model',
  '4. Worked Example',
  '5. Guided Try',
  '6. Mastery Check',
];

export function InteractiveTeacherPanel({
  course,
  lesson,
  onWorkspaceUpdated,
  onNotify,
  onNextLesson,
}: InteractiveTeacherPanelProps) {
  const teachingState = lesson.teachingState;
  const activeStepIndex = teachingState?.currentStepIndex ?? 0;
  const totalSteps = teachingState?.totalSteps ?? 6;
  const difficultyStage = teachingState?.difficultyStage ?? 2;

  const activeStep: LessonTeachingStep | undefined = teachingState?.steps.find(
    (s) => s.stepIndex === activeStepIndex
  );

  const [loadingStep, setLoadingStep] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [activeControl, setActiveControl] = useState<TeacherControlAction | 'custom' | null>(null);
  const [questionInput, setQuestionInput] = useState('');
  const [savingStepNote, setSavingStepNote] = useState(false);
  const [savedStepKeys, setSavedStepKeys] = useState<Record<string, boolean>>({});

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Reset local input state whenever lesson or step changes
  useEffect(() => {
    setAnswerDraft(activeStep?.studentResponse || '');
    setShowHint(false);
    setStepError(null);
  }, [lesson.id, activeStepIndex, activeStep?.studentResponse]);

  async function loadStep(targetIndex: number, forceRegenerate = false) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadingStep(true);
    setStepError(null);

    try {
      const res = await api.getOrGenerateTeacherStep(
        course.id,
        lesson.id,
        { stepIndex: targetIndex, forceRegenerate },
        controller.signal
      );
      onWorkspaceUpdated(res.workspace);
      syncTeachingSessionToFirestore(
        {
          courseId: course.id,
          lessonId: lesson.id,
          subject: course.subject,
          lessonTitle: lesson.title,
          completed: lesson.completed,
        },
        res.teachingState
      ).catch(() => undefined);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Could not load teaching step.';
      setStepError(msg);
      onNotify('error', msg);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoadingStep(false);
    }
  }

  async function handleSubmitAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStep || !answerDraft.trim() || submittingAnswer) return;
    setSubmittingAnswer(true);
    try {
      const res = await api.submitTeacherStepAnswer(course.id, lesson.id, {
        stepIndex: activeStep.stepIndex,
        studentAnswer: answerDraft.trim(),
      });
      onWorkspaceUpdated(res.workspace, res.user);
      syncTeachingSessionToFirestore(
        {
          courseId: course.id,
          lessonId: lesson.id,
          subject: course.subject,
          lessonTitle: lesson.title,
          completed: res.teachingState.steps.length >= totalSteps && res.teachingState.steps.every((s) => s.completed),
        },
        res.teachingState
      ).catch(() => undefined);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to evaluate answer.');
    } finally {
      setSubmittingAnswer(false);
    }
  }

  async function handleControlClick(action: TeacherControlAction) {
    if (!activeStep || activeControl !== null) return;
    setActiveControl(action);
    try {
      const res = await api.sendTeacherInteraction(course.id, lesson.id, {
        stepIndex: activeStep.stepIndex,
        action,
      });
      onWorkspaceUpdated(res.workspace);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Teacher could not respond.');
    } finally {
      setActiveControl(null);
    }
  }

  async function handleAskMidLesson(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStep || !questionInput.trim() || activeControl !== null) return;
    const q = questionInput.trim();
    setQuestionInput('');
    setActiveControl('custom');
    try {
      const res = await api.sendTeacherInteraction(course.id, lesson.id, {
        stepIndex: activeStep.stepIndex,
        studentQuestion: q,
      });
      onWorkspaceUpdated(res.workspace);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Teacher could not answer.');
    } finally {
      setActiveControl(null);
    }
  }

  const stepInterruptions = (teachingState?.interruptions || []).filter(
    (item) => item.stepIndex === activeStepIndex
  );
  const completedStepsCount = (teachingState?.steps || []).filter((s) => s.completed).length;

  return (
    <div className="space-y-6">
      {/* Step Progress Header & Adaptive Stage Indicator */}
      <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[var(--accent-primary)]" />
            <span className="text-xs font-bold text-[var(--text-primary)]">
              Personal AI Teacher Session
            </span>
            <span className="text-xs text-[var(--text-muted)]">·</span>
            <span className="text-xs font-mono tabular-nums text-[var(--accent-cyan)]">
              Step {activeStepIndex + 1} of {totalSteps}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <StatusLabel
              tone="info"
              label={`Stage ${difficultyStage}/7 · ${DIFFICULTY_STAGE_LABELS[difficultyStage]}`}
            />
            <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
              {completedStepsCount}/{totalSteps} verified
            </span>
          </div>
        </div>

        {/* Interactive 6-Step Progress Rail */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {STEP_LABELS.map((label, idx) => {
            const stepData = teachingState?.steps.find((s) => s.stepIndex === idx);
            const isCurrent = idx === activeStepIndex && Boolean(activeStep);
            const isDone = Boolean(stepData?.completed);
            return (
              <button
                key={label}
                type="button"
                disabled={loadingStep}
                onClick={() => void loadStep(idx)}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border text-left transition-colors cursor-pointer truncate ${
                  isCurrent
                    ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                    : isDone
                      ? 'bg-[var(--semantic-success)]/10 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Step Card or Start Gate */}
      {!activeStep ? (
        <div className="py-10 px-4 text-center space-y-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
          <div className="w-12 h-12 rounded-xl edunova-gradient text-white inline-flex items-center justify-center mx-auto">
            {loadingStep ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <GraduationCap className="w-6 h-6" />
            )}
          </div>
          <div className="max-w-md mx-auto">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {loadingStep
                ? 'Your Personal AI Teacher is preparing Step ' + (activeStepIndex + 1) + '...'
                : 'Learn this lesson step-by-step with your AI Teacher'}
            </h3>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
              Instead of a long textbook page, EduNova teaches one bite-sized concept at a time,
              asks interactive check questions calibrated to your class & mastery, and adapts
              instantly whenever you want a hint, visual diagram, or deeper challenge.
            </p>
          </div>
          {stepError && (
            <div className="max-w-md mx-auto p-3 rounded-lg bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 text-xs text-[var(--semantic-error)]">
              {stepError}
            </div>
          )}
          <Button
            variant="primary"
            size="lg"
            loading={loadingStep}
            onClick={() => void loadStep(activeStepIndex)}
          >
            <Sparkles className="w-4 h-4" />
            {teachingState && teachingState.steps.length > 0
              ? `Resume Step ${activeStepIndex + 1}`
              : 'Start Interactive Lesson'}
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Teacher Explanation Card */}
          <div className="p-5 sm:p-6 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {activeStep.title}
              </h3>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={savingStepNote}
                  onClick={async () => {
                    const stepKey = `${lesson.id}:${activeStep.stepIndex}`;
                    setSavingStepNote(true);
                    try {
                      const body = [
                        activeStep.explanation,
                        activeStep.visualDiagram ? `\nVisual Model:\n${activeStep.visualDiagram}` : '',
                        activeStep.formulaOrCode ? `\nKey Formula / Code:\n${activeStep.formulaOrCode}` : '',
                        activeStep.realWorldConnection ? `\nReal-World Link: ${activeStep.realWorldConnection}` : '',
                      ]
                        .filter(Boolean)
                        .join('\n');
                      const res = await api.createNote({
                        title: `${lesson.title} — ${activeStep.title}`,
                        subject: course.subject,
                        courseId: course.id,
                        lessonId: lesson.id,
                        content: body,
                        tags: [course.subject, 'ai-teacher', `step-${activeStep.stepIndex + 1}`],
                      });
                      onWorkspaceUpdated(res.workspace);
                      setSavedStepKeys((prev) => ({ ...prev, [stepKey]: true }));
                      onNotify('success', 'Saved teaching step to your Study Notes.');
                    } catch (err) {
                      onNotify('error', err instanceof Error ? err.message : 'Unable to save note.');
                    } finally {
                      setSavingStepNote(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-cyan)] cursor-pointer disabled:opacity-50"
                >
                  {savedStepKeys[`${lesson.id}:${activeStep.stepIndex}`] ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                      Saved to Notes
                    </>
                  ) : (
                    <>
                      <NotebookPen className="w-3.5 h-3.5" />
                      {savingStepNote ? 'Saving…' : 'Save Step to Notes'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={loadingStep}
                  onClick={() => void loadStep(activeStep.stepIndex, true)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingStep ? 'animate-spin' : ''}`} />
                  Regenerate Step
                </button>
              </div>
            </div>

            <p className="text-[15px] leading-[1.7] text-[var(--text-primary)] whitespace-pre-wrap">
              {activeStep.explanation}
            </p>

            {activeStep.visualDiagram && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-cyan)]">
                  Visual Mental Model
                </div>
                <pre className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] overflow-x-auto text-xs font-mono text-[var(--text-primary)] leading-relaxed">
                  {activeStep.visualDiagram}
                </pre>
              </div>
            )}

            {activeStep.formulaOrCode && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                  Key Formula / Code
                </div>
                <pre className="p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] overflow-x-auto text-xs font-mono text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
                  {activeStep.formulaOrCode}
                </pre>
              </div>
            )}

            {activeStep.realWorldConnection && (
              <div className="p-3.5 rounded-lg bg-[var(--accent-cyan)]/10 border border-[var(--accent-cyan)]/25 text-xs text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--accent-cyan)]">Real-World Link: </span>
                {activeStep.realWorldConnection}
              </div>
            )}
          </div>

          {/* Interactive Check Question & Evaluation */}
          {activeStep.checkQuestion && (
            <div className="p-5 rounded-xl bg-[var(--bg-card)] border border-[var(--accent-primary)]/35 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--accent-primary)] flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4" />
                  Quick Check Before Moving On
                </div>
                {activeStep.checkQuestion.hint && !activeStep.teacherFeedback && (
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-cyan)] hover:underline cursor-pointer"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    {showHint ? 'Hide Hint' : 'Show Hint'}
                  </button>
                )}
              </div>

              <div className="text-sm font-semibold text-[var(--text-primary)] leading-relaxed">
                {activeStep.checkQuestion.prompt}
              </div>

              {showHint && activeStep.checkQuestion.hint && (
                <div className="p-3 rounded-lg bg-[var(--accent-cyan)]/10 border border-[var(--accent-cyan)]/25 text-xs text-[var(--text-secondary)]">
                  <strong className="text-[var(--accent-cyan)]">Teacher Hint: </strong>
                  {activeStep.checkQuestion.hint}
                </div>
              )}

              <form onSubmit={handleSubmitAnswer} className="space-y-3">
                {activeStep.checkQuestion.options && activeStep.checkQuestion.options.length > 0 ? (
                  <div className="space-y-2">
                    {activeStep.checkQuestion.options.map((opt) => {
                      const selected = answerDraft === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setAnswerDraft(opt)}
                          className={`w-full px-3.5 py-2.5 rounded-lg border text-left text-sm transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                              : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <Textarea
                    rows={2}
                    value={answerDraft}
                    onChange={(e) => setAnswerDraft(e.target.value)}
                    placeholder="Type your answer or reasoning for your teacher..."
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submittingAnswer}
                    disabled={!answerDraft.trim()}
                  >
                    <Send className="w-3.5 h-3.5" />
                    {activeStep.teacherFeedback ? 'Try Revised Answer' : 'Check With AI Teacher'}
                  </Button>

                  <div className="flex items-center gap-2">
                    {activeStepIndex > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={loadingStep}
                        onClick={() => void loadStep(activeStepIndex - 1)}
                      >
                        <ArrowLeft className="w-3.5 h-3.5" /> Prev Step
                      </Button>
                    )}
                    {activeStepIndex < totalSteps - 1 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={activeStep.completed ? 'primary' : 'secondary'}
                        loading={loadingStep}
                        onClick={() => void loadStep(activeStepIndex + 1)}
                      >
                        Next Step ({activeStepIndex + 2}/{totalSteps})
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    ) : (
                      onNextLesson && (
                        <Button type="button" size="sm" variant="primary" onClick={onNextLesson}>
                          Next Lesson <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </form>

              {activeStep.teacherFeedback && (
                <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      {activeStep.teacherFeedback.isCorrect ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                          <span className="text-[var(--semantic-success)]">
                            Great work! ({activeStep.teacherFeedback.score}%)
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-[var(--semantic-warning)]" />
                          <span className="text-[var(--semantic-warning)]">
                            Let’s refine this ({activeStep.teacherFeedback.score}%)
                          </span>
                        </>
                      )}
                    </div>
                    <StatusLabel
                      tone={
                        activeStep.teacherFeedback.nextAction === 'advance'
                          ? 'success'
                          : activeStep.teacherFeedback.nextAction === 'reinforce'
                            ? 'info'
                            : 'warning'
                      }
                      label={
                        activeStep.teacherFeedback.nextAction === 'advance'
                          ? 'Ready for next step'
                          : activeStep.teacherFeedback.nextAction === 'reinforce'
                            ? 'Reinforce idea'
                            : 'Simplifying next'
                      }
                    />
                  </div>
                  <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                    {activeStep.teacherFeedback.feedback}
                  </p>
                  {activeStep.teacherFeedback.misconception && (
                    <p className="text-xs text-[var(--semantic-warning)]">
                      <strong>Misconception spotted: </strong>
                      {activeStep.teacherFeedback.misconception}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 9 Live Teaching Controls + Free-Form Mid-Lesson Interruption */}
          <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                Live Teaching Controls
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Adapt pace, ask for visuals, or interrupt anytime
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {TEACHER_CONTROLS.map((ctrl) => (
                <button
                  key={ctrl.action}
                  type="button"
                  disabled={activeControl !== null}
                  onClick={() => void handleControlClick(ctrl.action)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {activeControl === ctrl.action ? 'Working…' : ctrl.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleAskMidLesson} className="flex gap-2 pt-1">
              <Input
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder="Interrupt anytime: ask your teacher why a step works or request a custom example..."
                disabled={activeControl !== null}
              />
              <Button
                type="submit"
                variant="secondary"
                loading={activeControl === 'custom'}
                disabled={!questionInput.trim()}
              >
                <MessageSquare className="w-4 h-4" />
                Ask Teacher
              </Button>
            </form>

            {stepInterruptions.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                {stepInterruptions.slice(-4).map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="text-[11px] font-semibold text-[var(--accent-primary)]">
                      {item.action
                        ? `Control: ${TEACHER_CONTROLS.find((c) => c.action === item.action)?.label || item.action}`
                        : `You asked: "${item.studentPrompt}"`}
                    </div>
                    <p className="text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                      {item.teacherReply}
                    </p>
                    {item.visualDiagram && (
                      <pre className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] overflow-x-auto">
                        {item.visualDiagram}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
