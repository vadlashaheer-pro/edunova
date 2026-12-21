import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flag,
  HelpCircle,
  Network,
  Sparkles,
  Square,
} from 'lucide-react';
import type {
  AdaptiveDifficultyStage,
  KnowledgeGraphData,
  KnowledgeGraphNode,
  PracticeQuestion,
  QuizAttempt,
  TopicMasteryStatus,
  UserPublic,
  UserWorkspaceData,
} from '../../../shared/types';
import { DIFFICULTY_STAGE_LABELS } from '../../../shared/validation';
import { api } from '../../lib/api';
import { Button, Card, Input, Select, StatusLabel } from '../ui/Primitives';

function gradeAnswerLocal(q: PracticeQuestion, rawUserAnswer: string): boolean {
  const cleanUser = rawUserAnswer.trim().toLowerCase();
  const cleanCorrect = q.correctAnswer.trim().toLowerCase();
  if (!cleanUser) return false;
  if (q.type === 'multi_select') {
    const uParts = cleanUser
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    const cParts = cleanCorrect
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    return uParts.length === cParts.length && uParts.every((v, i) => v === cParts[i]);
  }
  if (cleanUser === cleanCorrect) return true;
  if (q.type !== 'mcq' && q.type !== 'true_false') {
    return cleanCorrect.includes(cleanUser) || cleanUser.includes(cleanCorrect);
  }
  return false;
}

function getMasteryBadge(status: TopicMasteryStatus): {
  tone: 'success' | 'info' | 'warning' | 'error' | 'neutral';
  label: string;
} {
  switch (status) {
    case 'mastered':
      return { tone: 'success', label: 'Mastered' };
    case 'proficient':
    case 'strong':
      return { tone: 'success', label: 'Proficient' };
    case 'developing':
      return { tone: 'info', label: 'Developing' };
    case 'learning':
      return { tone: 'info', label: 'Learning' };
    case 'needs_revision':
    case 'needs_practice':
      return { tone: 'warning', label: 'Needs Revision' };
    default:
      return { tone: 'neutral', label: 'Not Started' };
  }
}

interface QuizzesAndGapsViewProps {
  mode: 'quizzes' | 'gaps';
  user: UserPublic;
  workspace: UserWorkspaceData;
  prefillTopic?: { topic: string; subject: string; sourceContext?: string } | null;
  onClearPrefill?: () => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData, user?: UserPublic) => void;
  onLaunchRemediationCourse: (topic: string) => void;
  onAskTutorAboutGap: (prompt: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function QuizzesAndGapsView({
  mode,
  user,
  workspace,
  prefillTopic,
  onClearPrefill,
  onWorkspaceUpdated,
  onLaunchRemediationCourse,
  onAskTutorAboutGap,
  onNotify,
}: QuizzesAndGapsViewProps) {
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState(user.profile.interests[0] || 'Physics');
  const [count, setCount] = useState(5);
  const [targetStage, setTargetStage] = useState(0); // 0 = auto-calibrated
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(0); // 0 = untimed
  const [feedbackMode, setFeedbackMode] = useState<'end' | 'immediate'>('end');
  const [sourceContext, setSourceContext] = useState<string | undefined>(undefined);
  const [generating, setGenerating] = useState(false);

  const quizDraftKey = `edunova_active_quiz_${user.id}`;
  const [activeQuiz, setActiveQuiz] = useState<{
    submissionId: string;
    title: string;
    subject: string;
    topic: string;
    questions: PracticeQuestion[];
    startedAtMs: number;
    timeLimitSeconds: number;
  } | null>(() => {
    try {
      const raw = window.localStorage.getItem(`edunova_active_quiz_${user.id}`);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.activeQuiz || null;
    } catch {
      return null;
    }
  });
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem(`edunova_active_quiz_${user.id}`);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.answers || {};
    } catch {
      return {};
    }
  });
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(`edunova_active_quiz_${user.id}`);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.flaggedIds || {};
    } catch {
      return {};
    }
  });
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [shownHints, setShownHints] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [lastAttempt, setLastAttempt] = useState<QuizAttempt | null>(null);

  useEffect(() => {
    try {
      if (!activeQuiz) {
        window.localStorage.removeItem(quizDraftKey);
      } else {
        window.localStorage.setItem(
          quizDraftKey,
          JSON.stringify({ activeQuiz, answers, flaggedIds })
        );
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [quizDraftKey, activeQuiz, answers, flaggedIds]);

  useEffect(() => {
    if (!activeQuiz) return;
    setElapsedSeconds(Math.max(0, Math.floor((Date.now() - activeQuiz.startedAtMs) / 1000)));
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - activeQuiz.startedAtMs) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQuiz]);

  useEffect(() => {
    if (prefillTopic) {
      setTopic(prefillTopic.topic);
      setSubject(prefillTopic.subject);
      setSourceContext(prefillTopic.sourceContext);
      onClearPrefill?.();
    }
  }, [prefillTopic, onClearPrefill]);

  const quizAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      quizAbortRef.current?.abort();
    };
  }, []);

  async function handleGenerateQuiz(overrideTopic?: string, overrideSubject?: string) {
    const qTopic = (overrideTopic ?? topic).trim();
    const qSubject = (overrideSubject ?? subject).trim() || 'General';
    if (qTopic.length < 2) {
      onNotify('error', 'Please enter a topic for the quiz.');
      return;
    }
    quizAbortRef.current?.abort();
    const controller = new AbortController();
    quizAbortRef.current = controller;

    setGenerating(true);
    setLastAttempt(null);
    try {
      const res = await api.generateQuiz(
        {
          topic: qTopic,
          subject: qSubject,
          sourceContext,
          count,
          targetStage: targetStage > 0 ? (targetStage as AdaptiveDifficultyStage) : undefined,
        },
        controller.signal
      );
      setActiveQuiz({
        submissionId: `qsub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        title: res.title,
        subject: qSubject,
        topic: qTopic,
        questions: res.questions,
        startedAtMs: Date.now(),
        timeLimitSeconds: timeLimitMinutes * 60,
      });
      setAnswers({});
      setFlaggedIds({});
      setRevealedIds({});
      setShownHints({});
      setElapsedSeconds(0);
      setSourceContext(undefined);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        onNotify('info', 'Quiz generation cancelled.');
        return;
      }
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate quiz.');
    } finally {
      if (quizAbortRef.current === controller) quizAbortRef.current = null;
      setGenerating(false);
    }
  }

  async function handleSubmitQuiz(e: React.FormEvent) {
    e.preventDefault();
    if (!activeQuiz || submitting) return;
    const durationSeconds = Math.max(1, Math.round((Date.now() - activeQuiz.startedAtMs) / 1000));
    setSubmitting(true);
    try {
      const res = await api.submitQuiz({
        submissionId: activeQuiz.submissionId,
        title: activeQuiz.title,
        subject: activeQuiz.subject,
        topic: activeQuiz.topic,
        questions: activeQuiz.questions,
        userAnswers: answers,
        durationSeconds,
      });
      setLastAttempt(res.attempt);
      setActiveQuiz(null);
      onWorkspaceUpdated(res.workspace, res.user);
      onNotify(
        res.attempt.scorePercent >= 75 ? 'success' : 'info',
        `Quiz graded: ${res.attempt.scorePercent}% (${res.attempt.correctCount}/${res.attempt.totalCount}). Knowledge Profile updated.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to grade quiz.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResolveGap(gapId: string) {
    try {
      const res = await api.resolveGap(gapId);
      onWorkspaceUpdated(res.workspace);
      onNotify('success', 'Knowledge gap marked as resolved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update gap.');
    }
  }

  // Knowledge Graph state (mode === 'gaps')
  const [knowledgeGraph, setKnowledgeGraph] = useState<KnowledgeGraphData | null>(null);
  const [graphSubject, setGraphSubject] = useState<string>('all');
  const [selectedGraphNode, setSelectedGraphNode] = useState<KnowledgeGraphNode | null>(null);

  useEffect(() => {
    if (mode !== 'gaps') return;
    let active = true;
    api
      .getKnowledgeGraph()
      .then((res) => {
        if (active) setKnowledgeGraph(res.graph);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    mode,
    workspace.knowledgeGaps.length,
    workspace.courses.length,
    user.profile.knowledgeProfile.topicMastery.length,
  ]);

  if (mode === 'gaps') {
    const activeGaps = workspace.knowledgeGaps.filter((g) => g.severity !== 'resolved');
    const resolvedGaps = workspace.knowledgeGaps.filter((g) => g.severity === 'resolved');
    const visibleTopicNodes = (knowledgeGraph?.nodes || []).filter(
      (n) => n.kind === 'topic' && (graphSubject === 'all' || n.subject === graphSubject)
    );
    const nodeById = new Map((knowledgeGraph?.nodes || []).map((n) => [n.id, n]));
    const prereqsForNode = (nodeId: string): KnowledgeGraphNode[] =>
      (knowledgeGraph?.edges || [])
        .filter((e) => e.source === nodeId && e.relation === 'requires')
        .map((e) => nodeById.get(e.target))
        .filter((n): n is KnowledgeGraphNode => Boolean(n));

    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Knowledge Gap Detection &amp; Concept Graph
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Weak concepts, prerequisite links, and mastery nodes computed strictly from your
            adaptive assessments, quizzes, courses, and custom subjects.
          </p>
        </div>

        {/* Interactive Database-Backed Knowledge Graph Explorer */}
        <Card className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Network className="w-4 h-4 text-[var(--accent-cyan)]" />
                Personal Knowledge &amp; Prerequisite Graph
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Inspect how subjects connect to topics and prerequisite concepts across your real
                measured mastery profile.
              </p>
            </div>
            {knowledgeGraph && (
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[var(--text-muted)]">
                <span>{knowledgeGraph.summary.subjectCount} subjects</span>
                <span>·</span>
                <span>{knowledgeGraph.summary.topicCount} topics</span>
                <span>·</span>
                <span>{knowledgeGraph.summary.prerequisiteCount} prerequisites</span>
              </div>
            )}
          </div>

          {knowledgeGraph && knowledgeGraph.subjects.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setGraphSubject('all');
                  setSelectedGraphNode(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  graphSubject === 'all'
                    ? 'edunova-gradient text-white'
                    : 'bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                All Subjects ({knowledgeGraph.summary.topicCount})
              </button>
              {knowledgeGraph.subjects.map((subj) => (
                <button
                  key={subj}
                  type="button"
                  onClick={() => {
                    setGraphSubject(subj);
                    setSelectedGraphNode(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    graphSubject === subj
                      ? 'bg-[var(--accent-primary)]/15 border border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                      : 'bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {subj}
                </button>
              ))}
            </div>
          )}

          {visibleTopicNodes.length === 0 ? (
            <div className="p-6 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
              Your personal knowledge graph builds automatically as you take diagnostic quizzes,
              add custom subjects, or generate courses.
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-8 grid sm:grid-cols-2 gap-3">
                {visibleTopicNodes.slice(0, 12).map((node) => {
                  const badge = getMasteryBadge(node.masteryState);
                  const prereqs = prereqsForNode(node.id);
                  const active = selectedGraphNode?.id === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedGraphNode(node)}
                      className={`p-4 rounded-xl border text-left transition-colors space-y-2 cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[var(--accent-cyan)] truncate">
                          {node.subject}
                        </span>
                        <StatusLabel tone={badge.tone} label={badge.label} />
                      </div>
                      <div className="text-sm font-bold text-[var(--text-primary)] line-clamp-1">
                        {node.label}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                        <span>
                          {node.masteryScore !== null ? `${node.masteryScore}% measured` : 'Unassessed'}
                        </span>
                        <span>{prereqs.length} prereq{prereqs.length === 1 ? '' : 's'}</span>
                      </div>
                      {prereqs.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {prereqs.slice(0, 3).map((p) => (
                            <span
                              key={p.id}
                              className="px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] truncate max-w-[160px]"
                            >
                              ↳ {p.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-4 p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  Concept Node Inspector
                </div>
                {!selectedGraphNode ? (
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Select any topic node on the left to inspect its prerequisite dependencies,
                    measured evidence, and launch a targeted study action.
                  </p>
                ) : (
                  (() => {
                    const prereqs = prereqsForNode(selectedGraphNode.id);
                    const badge = getMasteryBadge(selectedGraphNode.masteryState);
                    return (
                      <div className="space-y-3 text-xs">
                        <div>
                          <div className="text-[11px] text-[var(--accent-cyan)] font-semibold">
                            {selectedGraphNode.subject}
                          </div>
                          <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                            {selectedGraphNode.label}
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <StatusLabel tone={badge.tone} label={badge.label} />
                          <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                            {selectedGraphNode.masteryScore !== null
                              ? `${selectedGraphNode.masteryScore}% (${selectedGraphNode.evidenceCount} checks)`
                              : 'Not assessed yet'}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          <div className="font-semibold text-[var(--text-secondary)]">
                            Prerequisite Dependencies ({prereqs.length})
                          </div>
                          {prereqs.length === 0 ? (
                            <p className="text-[var(--text-muted)]">
                              No blocking prerequisites recorded for this topic.
                            </p>
                          ) : (
                            <ul className="space-y-1">
                              {prereqs.map((p) => (
                                <li
                                  key={p.id}
                                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                                >
                                  <span className="text-[var(--text-primary)] truncate">
                                    {p.label}
                                  </span>
                                  <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                                    {p.masteryScore !== null ? `${p.masteryScore}%` : 'Review'}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-col gap-2">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() =>
                              onLaunchRemediationCourse(
                                prereqs[0]
                                  ? `${selectedGraphNode.label} (starting with prerequisite: ${prereqs[0].label})`
                                  : `${selectedGraphNode.label} in ${selectedGraphNode.subject}`
                              )
                            }
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Study in Course Studio
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              onAskTutorAboutGap(
                                `Explain "${selectedGraphNode.label}" (${selectedGraphNode.subject})${
                                  prereqs.length > 0
                                    ? ` and connect its prerequisite(s): ${prereqs.map((p) => p.label).join(', ')}`
                                    : ''
                                }.`
                              )
                            }
                          >
                            <Bot className="w-3.5 h-3.5" />
                            Bridge with AI Tutor
                          </Button>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          )}
        </Card>

        {/* Active Gaps */}
        <div className="space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Active Focus Areas ({activeGaps.length})
          </h2>

          {activeGaps.length === 0 ? (
            <Card className="p-8 text-center space-y-3">
              <CheckCircle2 className="w-8 h-8 text-[var(--semantic-success)] mx-auto" />
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                No unresolved knowledge gaps right now
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Take a diagnostic quiz in any subject to test deeper conceptual mastery and uncover
                hidden prerequisite gaps.
              </p>
            </Card>
          ) : (
            <div className="grid md:grid-cols-2 gap-5">
              {activeGaps.map((gap) => (
                <Card key={gap.id} className="p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--accent-cyan)]">
                        {gap.subject}
                      </span>
                      <StatusLabel
                        tone={gap.severity === 'high' ? 'error' : 'warning'}
                        label={gap.severity === 'high' ? 'High Priority' : 'Needs Review'}
                      />
                    </div>
                    <h3 className="text-lg font-bold text-[var(--text-primary)]">{gap.topic}</h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {gap.misconceptionSummary}
                    </p>
                    <div className="text-xs text-[var(--text-muted)] pt-1 space-y-1">
                      <div>
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Evidence:{' '}
                        </span>
                        {gap.evidenceSource}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Prerequisite to strengthen:{' '}
                        </span>
                        {gap.recommendedPrerequisite}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        onLaunchRemediationCourse(
                          `${gap.topic} (focusing on prerequisite: ${gap.recommendedPrerequisite})`
                        )
                      }
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Build Remediation Course
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        onAskTutorAboutGap(
                          `I have a knowledge gap in "${gap.topic}" (${gap.subject}). Misconception noted: ${gap.misconceptionSummary}. Please bridge the prerequisite "${gap.recommendedPrerequisite}" and walk me through an example.`
                        )
                      }
                    >
                      <Bot className="w-3.5 h-3.5" />
                      Ask Tutor
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleResolveGap(gap.id)}>
                      Mark Resolved
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Measured Topic Mastery Table */}
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Full Measured Topic Mastery Profile
          </h2>
          {user.profile.knowledgeProfile.topicMastery.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No measured topics yet. Complete an assessment or quiz to populate evidence.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 pr-4 font-semibold">Topic</th>
                    <th className="py-2.5 pr-4 font-semibold">Subject</th>
                    <th className="py-2.5 pr-4 font-semibold">Status</th>
                    <th className="py-2.5 pr-4 font-semibold text-right">Checks</th>
                    <th className="py-2.5 font-semibold text-right">Measured Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {user.profile.knowledgeProfile.topicMastery.map((row) => {
                    const badge = getMasteryBadge(row.status);
                    return (
                      <tr key={`${row.subject}-${row.topic}`}>
                        <td className="py-3 pr-4 font-semibold text-[var(--text-primary)]">
                          {row.topic}
                        </td>
                        <td className="py-3 pr-4 text-[var(--text-secondary)]">{row.subject}</td>
                        <td className="py-3 pr-4">
                          <StatusLabel tone={badge.tone} label={badge.label} />
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                          {row.evidenceCount}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums font-bold text-[var(--text-primary)]">
                          {row.score}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {resolvedGaps.length > 0 && (
          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Resolved Knowledge Gaps ({resolvedGaps.length})
            </h3>
            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {resolvedGaps.map((g) => (
                <div key={g.id} className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[var(--text-secondary)]">
                    <strong className="text-[var(--text-primary)]">{g.topic}</strong> · {g.subject}
                  </span>
                  <StatusLabel tone="success" label="Resolved" />
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  // QUIZZES MODE
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Diagnostic Quizzes & Reassessment
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Generate evidence-based mixed-format quizzes on any subject. Every submission updates your
          measured Knowledge Profile and automatically resolves or flags knowledge gaps.
        </p>
      </div>

      {/* Quiz Generator Form */}
      {!activeQuiz && (
        <Card className="p-6 space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Generate a New Diagnostic Quiz
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleGenerateQuiz();
            }}
            className="grid sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Topic
              </label>
              <Input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., Newton's Laws, Python Recursion, Cellular Respiration"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Subject
              </label>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Questions
              </label>
              <Select value={count} onChange={(e) => setCount(Number(e.target.value))}>
                <option value={3}>3 questions</option>
                <option value={5}>5 questions</option>
                <option value={8}>8 questions</option>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Timer
              </label>
              <Select
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
              >
                <option value={0}>Untimed</option>
                <option value={5}>5 minutes</option>
                <option value={10}>10 minutes</option>
                <option value={15}>15 minutes</option>
              </Select>
            </div>
            <div className="sm:col-span-2 flex gap-1.5">
              {generating ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={() => quizAbortRef.current?.abort()}
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Cancel
                </Button>
              ) : (
                <Button type="submit" variant="primary" className="w-full">
                  <Sparkles className="w-4 h-4" />
                  Generate
                </Button>
              )}
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <span>Difficulty stage:</span>
              <Select
                value={targetStage}
                onChange={(e) => setTargetStage(Number(e.target.value))}
                className="w-56 text-xs py-1"
              >
                <option value={0}>Auto-Calibrated (Class &amp; Mastery)</option>
                {([1, 2, 3, 4, 5, 6, 7] as const).map((stage) => (
                  <option key={stage} value={stage}>
                    Stage {stage}/7 — {DIFFICULTY_STAGE_LABELS[stage]}
                  </option>
                ))}
              </Select>
            </div>
            <span className="hidden sm:inline text-[var(--border-subtle)]">|</span>
            <span>Feedback mode:</span>
            <button
              type="button"
              onClick={() => setFeedbackMode('end')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                feedbackMode === 'end'
                  ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] border border-[var(--accent-primary)]/40'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
              }`}
            >
              End of Quiz (Exam Style)
            </button>
            <button
              type="button"
              onClick={() => setFeedbackMode('immediate')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                feedbackMode === 'immediate'
                  ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] border border-[var(--accent-primary)]/40'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
              }`}
            >
              Immediate Check Per Question
            </button>
          </div>

          {((workspace.customSubjects || []).filter((s) => s.status === 'active').length > 0 ||
            workspace.courses.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-[var(--text-muted)]">Quick topics:</span>
              {(workspace.customSubjects || [])
                .filter((s) => s.status === 'active')
                .slice(0, 4)
                .map((subj) => (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => {
                      setTopic(subj.topics[0]?.title || subj.name);
                      setSubject(subj.name);
                    }}
                    className="px-2.5 py-1 rounded-md text-xs bg-[var(--accent-cyan)]/10 border border-[var(--accent-cyan)]/30 text-[var(--text-primary)] hover:border-[var(--accent-cyan)] cursor-pointer"
                  >
                    {subj.name} (Custom)
                  </button>
                ))}
              {workspace.courses.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setTopic(c.title);
                    setSubject(c.subject);
                  }}
                  className="px-2.5 py-1 rounded-md text-xs bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {c.title}
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Active Quiz Runner */}
      {activeQuiz && (
        <Card className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <div className="text-xs text-[var(--accent-cyan)] font-semibold">
                {activeQuiz.subject} · {activeQuiz.questions.length} Questions
              </div>
              <h2 className="text-xl font-bold text-[var(--text-primary)] mt-0.5">
                {activeQuiz.title}
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <div className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs font-mono tabular-nums text-[var(--text-primary)] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
                {activeQuiz.timeLimitSeconds > 0
                  ? (() => {
                      const rem = Math.max(0, activeQuiz.timeLimitSeconds - elapsedSeconds);
                      return `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')} left`;
                    })()
                  : `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`}
              </div>
              {Object.values(flaggedIds).filter(Boolean).length > 0 && (
                <span className="text-xs font-mono tabular-nums text-[var(--semantic-warning)]">
                  {Object.values(flaggedIds).filter(Boolean).length} flagged
                </span>
              )}
              <Button variant="ghost" size="sm" onClick={() => setActiveQuiz(null)}>
                Cancel Quiz
              </Button>
            </div>
          </div>

          <form onSubmit={handleSubmitQuiz} className="space-y-6">
            {activeQuiz.questions.map((q, idx) => {
              const isFlagged = Boolean(flaggedIds[q.id]);
              const isRevealed = Boolean(revealedIds[q.id]);
              const showHint = Boolean(shownHints[q.id]);
              const ans = answers[q.id] || '';
              const isImmediateRight = gradeAnswerLocal(q, ans);
              const selectedMulti =
                q.type === 'multi_select'
                  ? ans
                      .split('|')
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : [];

              const toggleMultiOption = (opt: string) => {
                const exists = selectedMulti.includes(opt);
                const next = exists
                  ? selectedMulti.filter((o) => o !== opt)
                  : [...selectedMulti, opt].sort();
                setAnswers((prev) => ({ ...prev, [q.id]: next.join(' | ') }));
              };

              return (
                <div
                  key={q.id}
                  className={`p-5 rounded-xl bg-[var(--bg-secondary)] border space-y-3 ${
                    isFlagged ? 'border-[var(--semantic-warning)]/60' : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums flex flex-wrap items-center gap-2">
                      <span>
                        Question {idx + 1} · {q.type.replace(/_/g, ' ')}
                      </span>
                      {q.difficultyStage ? (
                        <span className="text-[var(--accent-cyan)]">
                          Stage {q.difficultyStage}/7 (
                          {DIFFICULTY_STAGE_LABELS[q.difficultyStage] || q.difficulty})
                        </span>
                      ) : (
                        <span>· {q.difficulty}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      {q.hint && (
                        <button
                          type="button"
                          onClick={() =>
                            setShownHints((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-cyan)] hover:underline cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          {showHint ? 'Hide Hint' : 'Hint'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setFlaggedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                          isFlagged
                            ? 'text-[var(--semantic-warning)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Flag className="w-3.5 h-3.5" />
                        {isFlagged ? 'Flagged for Review' : 'Flag'}
                      </button>
                    </div>
                  </div>
                  <div className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                    {q.prompt}
                  </div>

                  {q.codeSnippet && (
                    <pre className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap">
                      <code>{q.codeSnippet}</code>
                    </pre>
                  )}

                  {showHint && q.hint && (
                    <div className="px-3.5 py-2 rounded-lg bg-[var(--accent-cyan)]/10 border border-[var(--accent-cyan)]/30 text-xs text-[var(--text-secondary)]">
                      <strong className="text-[var(--accent-cyan)]">Hint:</strong> {q.hint}
                    </div>
                  )}

                  {q.options && q.options.length > 0 ? (
                    <div className="space-y-2">
                      {q.type === 'multi_select' && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Select all options that apply.
                        </p>
                      )}
                      {q.options.map((opt) => {
                        const isSelected =
                          q.type === 'multi_select'
                            ? selectedMulti.includes(opt)
                            : answers[q.id] === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              q.type === 'multi_select'
                                ? toggleMultiOption(opt)
                                : setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                            }
                            className={`w-full px-4 py-2.5 rounded-lg border text-left text-sm transition-colors flex items-center gap-2.5 cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                                : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {q.type === 'multi_select' && (
                              <span
                                className={`w-4 h-4 rounded border inline-flex items-center justify-center text-[10px] shrink-0 ${
                                  isSelected
                                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                                    : 'border-[var(--border-subtle)]'
                                }`}
                              >
                                {isSelected ? '✓' : ''}
                              </span>
                            )}
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Input
                      value={answers[q.id] || ''}
                      onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                      placeholder={
                        q.type === 'code_writing' || q.type === 'debugging'
                          ? 'Write your code or corrected expression...'
                          : q.type === 'step_by_step_math' || q.type === 'numerical'
                            ? 'Enter your numerical result or key steps...'
                            : 'Enter your answer...'
                      }
                    />
                  )}

                  {feedbackMode === 'immediate' && !isRevealed && ans.trim().length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
                    >
                      Check Question Now
                    </Button>
                  )}

                  {feedbackMode === 'immediate' && isRevealed && (
                    <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-1 text-xs">
                      <StatusLabel
                        tone={isImmediateRight ? 'success' : 'warning'}
                        label={isImmediateRight ? 'Correct' : `Expected: ${q.correctAnswer}`}
                      />
                      <p className="text-[var(--text-secondary)]">{q.explanation}</p>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button type="submit" variant="primary" size="lg" loading={submitting}>
                Submit & Grade Quiz <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Post-Submission Detailed Feedback */}
      {lastAttempt && (
        <Card className="p-6 sm:p-8 space-y-5 border-[var(--accent-primary)]/40">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <div className="text-xs text-[var(--text-muted)]">Graded Assessment Result</div>
              <h2 className="text-xl font-bold text-[var(--text-primary)]">{lastAttempt.title}</h2>
            </div>
            <div className="text-right">
              <div className="text-2xl font-extrabold font-mono tabular-nums text-[var(--text-primary)]">
                {lastAttempt.scorePercent}%
              </div>
              <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                {lastAttempt.correctCount} / {lastAttempt.totalCount} correct
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {lastAttempt.questions.map((q, i) => {
              const userAns = lastAttempt.userAnswers[q.id] || '(No answer)';
              const correct = gradeAnswerLocal(q, lastAttempt.userAnswers[q.id] || '');
              return (
                <div
                  key={q.id}
                  className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {i + 1}. {q.prompt}
                    </span>
                    <StatusLabel
                      tone={correct ? 'success' : 'error'}
                      label={correct ? 'Correct' : 'Incorrect'}
                    />
                  </div>
                  <div className="text-[var(--text-secondary)]">
                    Your answer: <span className="text-[var(--text-primary)]">{userAns}</span> ·
                    Correct answer:{' '}
                    <span className="text-[var(--semantic-success)] font-medium">
                      {q.correctAnswer}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{q.explanation}</p>
                  {!correct && q.misconceptionHint && (
                    <p className="text-[var(--semantic-warning)]">
                      Misconception note: {q.misconceptionHint}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Attempt History */}
      <Card className="p-6 space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-[var(--accent-primary)]" />
          Quiz History ({workspace.quizAttempts.length})
        </h2>
        {workspace.quizAttempts.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No quizzes completed yet. Generate your first diagnostic quiz above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 pr-4 font-semibold">Quiz</th>
                  <th className="py-2.5 pr-4 font-semibold">Subject</th>
                  <th className="py-2.5 pr-4 font-semibold">Date</th>
                  <th className="py-2.5 text-right font-semibold">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {workspace.quizAttempts.map((qa) => (
                  <tr key={qa.id}>
                    <td className="py-3 pr-4 font-semibold text-[var(--text-primary)]">{qa.title}</td>
                    <td className="py-3 pr-4 text-[var(--text-secondary)]">{qa.subject}</td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[var(--text-muted)]">
                      {new Date(qa.completedAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums font-bold text-[var(--text-primary)]">
                      {qa.scorePercent}% ({qa.correctCount}/{qa.totalCount})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
