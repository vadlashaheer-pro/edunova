import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Clock,
  Compass,
  GitBranch,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  MisconceptionCategory,
  PersonalLearningTwin,
  TeacherTeachingStyle,
  UserPublic,
  UserWorkspaceData,
} from '../../../shared/types';
import { api } from '../../lib/api';
import { Button, Card, Input, Select, StatusLabel, Textarea } from '../ui/Primitives';

interface LearningTwinViewProps {
  user: UserPublic;
  workspace: UserWorkspaceData;
  onUserUpdated: (u: UserPublic) => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onNavigateTab: (tab: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const TEACHING_STYLE_OPTIONS: { value: TeacherTeachingStyle; label: string; desc: string }[] = [
  { value: 'step_by_step', label: 'Step-by-Step Guide', desc: 'Micro-steps with explicit transitions' },
  { value: 'visual', label: 'Visual Explainer', desc: 'Diagrams, graphs & whiteboard-first' },
  { value: 'socratic', label: 'Socratic Mentor', desc: 'Probing questions so you discover why' },
  { value: 'analogy', label: 'Analogy Builder', desc: 'Memorable everyday mental parallels' },
  { value: 'simple', label: 'Simple & Everyday', desc: 'Plain language, zero unnecessary jargon' },
  { value: 'academic', label: 'Academic Rigor', desc: 'Formal definitions & full precision' },
  { value: 'practical', label: 'Applied & Practical', desc: 'Real-world engineering & case use' },
  { value: 'exam_prep', label: 'Exam & Rubric Coach', desc: 'Marking schemes & timed precision' },
  { value: 'research', label: 'Deep Research Mode', desc: 'First principles, edge cases & frontiers' },
];

const MISCONCEPTION_LABELS: Record<MisconceptionCategory, string> = {
  conceptual_misunderstanding: 'Conceptual Misunderstanding',
  calculation_error: 'Calculation / Sign Error',
  incorrect_assumption: 'Incorrect Hidden Assumption',
  missing_prerequisite: 'Missing Prerequisite Foundation',
  question_misinterpretation: 'Question Misinterpretation',
  incomplete_reasoning: 'Incomplete Stepwise Reasoning',
  misapplied_formula: 'Misapplied Formula / Rule',
  language_comprehension: 'Terminology / Language Ambiguity',
};

export function LearningTwinView({
  user,
  workspace,
  onUserUpdated,
  onWorkspaceUpdated,
  onNavigateTab,
  onNotify,
}: LearningTwinViewProps) {
  const [twin, setTwin] = useState<PersonalLearningTwin | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Confidence Calibration entry form
  const [calSubject, setCalSubject] = useState(
    user.profile.interests[0] || user.profile.knowledgeProfile.topicMastery[0]?.subject || 'Physics'
  );
  const [calTopic, setCalTopic] = useState(
    user.profile.knowledgeProfile.topicMastery[0]?.topic || ''
  );
  const [calScore, setCalScore] = useState(70);

  // 8-Category Misconception Diagnostic Lab
  const [miscSubject, setMiscSubject] = useState(
    user.profile.interests[0] || 'Physics'
  );
  const [miscTopic, setMiscTopic] = useState('');
  const [miscQuestion, setMiscQuestion] = useState('');
  const [miscExpected, setMiscExpected] = useState('');
  const [miscAttempt, setMiscAttempt] = useState('');
  const [miscConfidence, setMiscConfidence] = useState(75);
  const [diagnosing, setDiagnosing] = useState(false);

  async function refreshTwin() {
    setLoading(true);
    try {
      const res = await api.getLearningTwin();
      setTwin(res.twin);
      onUserUpdated(res.user);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load Personal Learning Twin.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshTwin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.profile.knowledgeProfile.topicMastery.length, workspace.knowledgeGaps.length, workspace.activityLog.length]);

  async function handleUpdatePreference(patch: Parameters<typeof api.updateTwinPreferences>[0], successMsg: string) {
    setSavingPrefs(true);
    try {
      const res = await api.updateTwinPreferences(patch);
      setTwin(res.twin);
      onUserUpdated(res.user);
      onNotify('success', successMsg);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update twin preferences.');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleRunMisconceptionDiagnosis(e: React.FormEvent) {
    e.preventDefault();
    if (!miscSubject.trim() || !miscTopic.trim() || !miscAttempt.trim()) return;
    setDiagnosing(true);
    try {
      const res = await api.diagnoseMisconception({
        subject: miscSubject.trim(),
        topic: miscTopic.trim(),
        questionPrompt: miscQuestion.trim() || `Problem on ${miscTopic.trim()}`,
        expectedAnswer: miscExpected.trim() || `Correct reasoning for ${miscTopic.trim()}`,
        studentAnswer: miscAttempt.trim(),
        confidenceAtAttempt: miscConfidence,
      });
      setTwin(res.twin);
      onUserUpdated(res.user);
      onWorkspaceUpdated(res.workspace);
      setMiscAttempt('');
      onNotify('success', `Classified root cause: ${MISCONCEPTION_LABELS[res.misconception.category]}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Misconception diagnosis failed.');
    } finally {
      setDiagnosing(false);
    }
  }

  async function handleResolveMisconception(id: string) {
    try {
      const res = await api.resolveMisconception(id);
      setTwin(res.twin);
      onUserUpdated(res.user);
      onWorkspaceUpdated(res.workspace);
      onNotify('success', 'Misconception marked resolved in your Learning Twin.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to resolve misconception.');
    }
  }

  const openMisconceptions = (twin?.misconceptions || []).filter((m) => !m.resolved);
  const resolvedMisconceptions = (twin?.misconceptions || []).filter((m) => m.resolved);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Personal Learning Twin
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Your transparent, learner-controlled cognitive model uniting mastery, memory retention,
            confidence calibration, prerequisite chains, and misconception repair.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void refreshTwin()} loading={loading}>
            <RefreshCw className="w-4 h-4" /> Refresh Twin
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={savingPrefs}
            onClick={() =>
              void handleUpdatePreference(
                { resetMisconceptions: true },
                'Cleared stored misconception history in your Learning Twin.'
              )
            }
          >
            <RotateCcw className="w-4 h-4" /> Reset Misconceptions
          </Button>
        </div>
      </div>

      {/* Top 4 Cognitive Telemetry Cards */}
      {twin && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-4">
            <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Brain className="w-3.5 h-3.5 text-[var(--accent-primary)]" /> Measured Mastery
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {twin.masterySummary.overallMasteryScore}%
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              {twin.masterySummary.masteredCount} mastered · {twin.masterySummary.developingCount} active ·{' '}
              {twin.masterySummary.needsAttentionCount} fragile
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--accent-cyan)]" /> Learning Velocity
            </div>
            <div className="mt-1.5 text-xl font-bold text-[var(--text-primary)]">
              {twin.learningVelocity.velocityLabel}
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
              {twin.learningVelocity.minutesLast7Days}m / 7d · {twin.learningVelocity.activeDaysLast7}/7 active days
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[var(--semantic-info)]" /> Confidence Calibration
            </div>
            <div className="mt-1.5 text-xl font-bold text-[var(--text-primary)]">
              {twin.confidenceCalibration.overallCalibration === 'overconfident_trend'
                ? 'Overconfident Bias'
                : twin.confidenceCalibration.overallCalibration === 'underconfident_trend'
                  ? 'Underconfident Bias'
                  : twin.confidenceCalibration.overallCalibration === 'well_calibrated'
                    ? 'Well Calibrated'
                    : 'Needs Check-in'}
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
              {twin.confidenceCalibration.averageSelfConfidence !== null
                ? `Self ${twin.confidenceCalibration.averageSelfConfidence}% vs Measured ${twin.confidenceCalibration.averageMeasuredAccuracy}%`
                : 'Log a confidence check below'}
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[var(--semantic-warning)]" /> Retention &amp; Gaps
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {openMisconceptions.length} open
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              {twin.retentionDecayAlerts.length} memory decay alert{twin.retentionDecayAlerts.length === 1 ? '' : 's'}
            </div>
          </Card>
        </div>
      )}

      {/* Learner Control: 9 Adaptive Teaching Styles & Pacing */}
      {twin && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--accent-cyan)]">
                Archetype: {twin.learnerArchetype}
              </div>
              <h2 className="text-lg font-bold text-[var(--text-primary)] mt-0.5 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
                Adaptive Teaching Style &amp; Pacing Controls
              </h2>
            </div>
            {twin.recommendedTeachingStyle !== twin.preferredTeachingStyle && (
              <Button
                size="sm"
                variant="outline"
                disabled={savingPrefs}
                onClick={() =>
                  void handleUpdatePreference(
                    { preferredTeachingStyle: twin.recommendedTeachingStyle },
                    `Switched AI Teacher style to ${twin.recommendedTeachingStyle.replace(/_/g, ' ')}.`
                  )
                }
              >
                <Sparkles className="w-3.5 h-3.5" />
                Apply Recommended ({twin.recommendedTeachingStyle.replace(/_/g, ' ')})
              </Button>
            )}
          </div>

          <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-lg px-3.5 py-2.5">
            <span className="font-semibold text-[var(--text-primary)]">Twin Recommendation: </span>
            {twin.recommendedStyleReason}
          </p>

          <div className="grid sm:grid-cols-3 gap-2.5">
            {TEACHING_STYLE_OPTIONS.map((opt) => {
              const active = twin.preferredTeachingStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={savingPrefs}
                  onClick={() =>
                    void handleUpdatePreference(
                      { preferredTeachingStyle: opt.value },
                      `Preferred teaching style updated to ${opt.label}.`
                    )
                  }
                  className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--text-primary)] flex items-center justify-between gap-2">
                    <span>{opt.label}</span>
                    {active && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-[var(--border-subtle)]">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Curriculum Pace
              </label>
              <Select
                value={twin.preferredPace}
                onChange={(e) =>
                  void handleUpdatePreference(
                    { preferredPace: e.target.value as 'gentle' | 'balanced' | 'accelerated' },
                    'Learning pace preference saved.'
                  )
                }
              >
                <option value="gentle">Gentle · Extra Scaffolding</option>
                <option value="balanced">Balanced · Standard Sequence</option>
                <option value="accelerated">Accelerated · Compact Theory</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Voice Teacher Language
              </label>
              <Select
                value={twin.voiceLanguage}
                onChange={(e) =>
                  void handleUpdatePreference(
                    { voiceLanguage: e.target.value },
                    `Voice language set to ${e.target.value}.`
                  )
                }
              >
                <option value="English">English</option>
                <option value="Spanish">Spanish</option>
                <option value="French">French</option>
                <option value="German">German</option>
                <option value="Hindi">Hindi</option>
                <option value="Japanese">Japanese</option>
              </Select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() =>
                  void handleUpdatePreference(
                    { autoSpeakTeacher: !twin.autoSpeakTeacher },
                    `Auto-speak AI Teacher ${!twin.autoSpeakTeacher ? 'enabled' : 'disabled'}.`
                  )
                }
                className={`w-full px-3.5 py-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  twin.autoSpeakTeacher
                    ? 'bg-[var(--accent-cyan)]/15 border-[var(--accent-cyan)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                Auto-Speak Steps: {twin.autoSpeakTeacher ? 'Enabled' : 'Manual Play'}
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Confidence Calibration & Retention Decay */}
      {twin && (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Confidence vs. Measured Accuracy Calibration
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Log how confident you feel on any topic. EduNova compares your self-rating against
              measured quiz &amp; teacher evidence to uncover blind spots or imposter syndrome.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <Input
                value={calSubject}
                onChange={(e) => setCalSubject(e.target.value)}
                placeholder="Subject (e.g., Calculus)"
              />
              <Input
                value={calTopic}
                onChange={(e) => setCalTopic(e.target.value)}
                placeholder="Topic (e.g., Chain Rule)"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                <span>Self-rated confidence</span>
                <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                  {calScore}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={calScore}
                onChange={(e) => setCalScore(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
            <Button
              size="sm"
              variant="primary"
              disabled={!calTopic.trim() || savingPrefs}
              onClick={() =>
                void handleUpdatePreference(
                  {
                    topicConfidence: {
                      subject: calSubject.trim() || 'General',
                      topic: calTopic.trim(),
                      selfConfidence: calScore,
                    },
                  },
                  `Recorded ${calScore}% confidence calibration for ${calTopic.trim()}.`
                )
              }
            >
              Record Calibration Check
            </Button>

            <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
              {twin.confidenceCalibration.topics.length === 0 ? (
                <div className="p-4 text-xs text-[var(--text-muted)]">
                  No topic confidence entries yet. Submit your first confidence rating above.
                </div>
              ) : (
                twin.confidenceCalibration.topics.slice(0, 6).map((c) => (
                  <div
                    key={`${c.subject}-${c.topic}`}
                    className="p-3 bg-[var(--bg-secondary)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">{c.topic}</div>
                      <div className="text-[var(--text-muted)] font-mono tabular-nums">
                        {c.subject} · Self {c.selfConfidence}% vs Accuracy {c.measuredAccuracy}% (
                        {c.gapDelta >= 0 ? `+${c.gapDelta}` : c.gapDelta}%)
                      </div>
                    </div>
                    <StatusLabel
                      tone={
                        c.calibrationLabel === 'well_calibrated'
                          ? 'success'
                          : c.calibrationLabel === 'overconfident_blind_spot'
                            ? 'warning'
                            : 'info'
                      }
                      label={
                        c.calibrationLabel === 'overconfident_blind_spot'
                          ? 'Blind Spot'
                          : c.calibrationLabel === 'underconfident_strong'
                            ? 'Stronger Than You Think'
                            : 'Calibrated'
                      }
                    />
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[var(--accent-cyan)]" />
              Retention Decay &amp; Prerequisite Root-Cause Chains
            </h2>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Forgetting / Memory Decay Alerts
              </div>
              {twin.retentionDecayAlerts.length === 0 ? (
                <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  All assessed topics remain within healthy retention windows.
                </div>
              ) : (
                twin.retentionDecayAlerts.map((alert) => (
                  <div
                    key={`${alert.subject}-${alert.topic}`}
                    className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[var(--text-primary)]">
                        {alert.topic} · {alert.subject}
                      </span>
                      <StatusLabel
                        tone={alert.urgency === 'high' ? 'warning' : 'info'}
                        label={`${alert.estimatedRetentionPct}% est. retention`}
                      />
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">{alert.recommendedAction}</p>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('flashcards')}
                      className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Open Spaced Repetition Review →
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Prerequisite Root-Cause Investigator
              </div>
              {twin.prerequisiteChains.length === 0 ? (
                <div className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  No missing prerequisite chains flagged yet.
                </div>
              ) : (
                twin.prerequisiteChains.map((chain) => (
                  <div
                    key={`${chain.targetSubject}-${chain.targetTopic}`}
                    className="p-3 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs space-y-1"
                  >
                    <div className="font-bold text-[var(--text-primary)]">
                      {chain.targetTopic} ({chain.targetScore}%) → Root Prerequisite:{' '}
                      <span className="text-[var(--accent-cyan)]">{chain.likelyRootPrerequisite}</span>
                    </div>
                    <p className="text-[var(--text-secondary)]">{chain.rationale}</p>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('tutor')}
                      className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      {chain.bridgeActionLabel} with AI Tutor →
                    </button>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* 8-Category Misconception Detector & Remediation Center */}
      <Card className="p-6 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)]" />
            AI Misconception Detector &amp; 7-Part Remediation Center
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Paste any tricky problem and your attempt to diagnose cognitive root causes across 8
            scientific categories—with targeted re-explanation and verification.
          </p>
        </div>

        <form onSubmit={handleRunMisconceptionDiagnosis} className="grid sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Subject
            </label>
            <Input
              value={miscSubject}
              onChange={(e) => setMiscSubject(e.target.value)}
              placeholder="e.g., Mathematics"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Topic
            </label>
            <Input
              value={miscTopic}
              onChange={(e) => setMiscTopic(e.target.value)}
              placeholder="e.g., Quadratic Formula / Derivatives"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Question / Concept Prompt (Optional)
            </label>
            <Input
              value={miscQuestion}
              onChange={(e) => setMiscQuestion(e.target.value)}
              placeholder="e.g., What happens to kinetic energy when velocity doubles?"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Your Attempt or Reasoning
            </label>
            <Textarea
              rows={2}
              value={miscAttempt}
              onChange={(e) => setMiscAttempt(e.target.value)}
              placeholder="Write the answer or step where you got stuck or marked wrong..."
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Expected Concept / Answer (Optional)
            </label>
            <Input
              value={miscExpected}
              onChange={(e) => setMiscExpected(e.target.value)}
              placeholder="e.g., Quadruples because KE = 1/2 m v^2"
            />
          </div>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <div className="flex justify-between text-xs text-[var(--text-secondary)] mb-1">
                <span>Attempt Confidence</span>
                <span className="font-mono tabular-nums">{miscConfidence}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={miscConfidence}
                onChange={(e) => setMiscConfidence(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
            <Button type="submit" variant="primary" loading={diagnosing}>
              <Sparkles className="w-4 h-4" /> Diagnose Root Cause
            </Button>
          </div>
        </form>

        {/* Active & Resolved Misconceptions List */}
        <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
          <div className="text-xs font-bold text-[var(--text-primary)]">
            Diagnosed Misconceptions ({openMisconceptions.length} open · {resolvedMisconceptions.length} resolved)
          </div>
          {openMisconceptions.length === 0 ? (
            <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
              No unresolved misconceptions right now. Any mistakes in quizzes, mock exams, or interactive teacher checks appear here with root-cause repair guides.
            </div>
          ) : (
            <div className="space-y-3">
              {openMisconceptions.map((m) => (
                <div
                  key={m.id}
                  className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-sm text-[var(--text-primary)]">{m.topic}</span>
                      <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--accent-cyan)]">{m.subject}</span>
                      <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--semantic-warning)] font-semibold">
                        {MISCONCEPTION_LABELS[m.category] || m.category}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleResolveMisconception(m.id)}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Resolved
                    </Button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-[var(--text-secondary)]">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">1. What happened: </span>
                      {m.whatWentWrong}
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">2. Why incorrect: </span>
                      {m.whyIncorrect}
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">3. Prerequisite Link: </span>
                      {m.prerequisiteLink}
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">4. Clearer Mental Model: </span>
                      {m.clearerExplanation}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                    <span className="font-semibold text-[var(--accent-primary)]">Verification Check: </span>
                    {m.verificationQuestion}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
