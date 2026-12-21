import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  Route,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { UserPublic, UserWorkspaceData } from '../../../shared/types';
import { api } from '../../lib/api';
import { Button, Card, Input } from '../ui/Primitives';

interface LearningPathsViewProps {
  user: UserPublic;
  workspace: UserWorkspaceData;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onGenerateCourseForMilestone: (topic: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const EXAMPLE_GOALS = [
  'Master calculus and linear algebra from scratch for machine learning',
  'Learn astrophysics and orbital mechanics starting from high school physics',
  'Become fluent in Python data structures, algorithms, and systems design',
];

export function LearningPathsView({
  user,
  workspace,
  onWorkspaceUpdated,
  onGenerateCourseForMilestone,
  onNotify,
}: LearningPathsViewProps) {
  const [goalInput, setGoalInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [simulatedDailyMins, setSimulatedDailyMins] = useState<number>(
    user.profile.dailyMinutes || 30
  );

  const paths = workspace.learningPaths || [];

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (goalInput.trim().length < 5) {
      onNotify('error', 'Describe your learning goal in at least 5 characters.');
      return;
    }
    setGenerating(true);
    try {
      const res = await api.generateLearningPath(goalInput.trim());
      onWorkspaceUpdated(res.workspace);
      setGoalInput('');
      onNotify('success', `Learning path "${res.path.title}" generated and saved.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate learning path.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleToggleMilestone(pathId: string, milestoneId: string, completed: boolean) {
    setBusyId(milestoneId);
    try {
      const res = await api.updatePathMilestone(pathId, milestoneId, { completed });
      onWorkspaceUpdated(res.workspace);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update milestone.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePath(pathId: string) {
    setBusyId(pathId);
    try {
      const res = await api.deleteLearningPath(pathId);
      onWorkspaceUpdated(res.workspace);
      onNotify('info', 'Learning path deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete path.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Personal Learning Paths &amp; Pace Simulator
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Describe any multi-stage ambition in plain language and simulate completion dates against
          your daily study commitment.
        </p>
      </div>

      {/* Generator Card */}
      <Card className="p-6 space-y-4">
        <form onSubmit={handleGenerate} className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <Input
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="e.g., Master quantum mechanics foundations from calculus and classical physics"
              aria-label="Describe your learning path goal"
            />
          </div>
          <Button type="submit" variant="primary" loading={generating}>
            <Sparkles className="w-4 h-4" />
            Generate Roadmap
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">Try:</span>
          {EXAMPLE_GOALS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setGoalInput(ex)}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
            >
              {ex}
            </button>
          ))}
        </div>

        {/* Learning Path Pace Simulator Controls */}
        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-[var(--text-secondary)]">
            Simulate Daily Study Pace:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {[15, 30, 60, 90, 120].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setSimulatedDailyMins(mins)}
                className={`px-2.5 py-1 rounded-md font-mono tabular-nums border cursor-pointer transition-colors ${
                  simulatedDailyMins === mins
                    ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {mins}m/day
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Saved Paths */}
      {paths.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <Route className="w-7 h-7 mx-auto text-[var(--accent-primary)]" />
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            No learning paths created yet
          </h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Create a structured multi-milestone roadmap above. Each milestone can launch a dedicated AI course with one click.
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          {paths.map((path) => {
            const doneCount = path.milestones.filter((m) => m.completed).length;
            const totalCount = path.milestones.length;
            const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
            const remainingHours = path.milestones
              .filter((m) => !m.completed)
              .reduce((s, m) => s + (m.estimatedHours || 0), 0);
            const totalHours = path.milestones.reduce((s, m) => s + (m.estimatedHours || 0), 0);
            const daysNeeded = Math.max(
              1,
              Math.ceil((remainingHours * 60) / Math.max(10, simulatedDailyMins))
            );
            const projectedDate = new Date(Date.now() + daysNeeded * 86_400_000)
              .toISOString()
              .slice(0, 10);

            return (
              <Card key={path.id} className="p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--accent-cyan)]">
                        {path.subjectDomain}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {doneCount}/{totalCount} milestones ({pct}%)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3 h-3" />~{totalHours}h total
                      </span>
                      {remainingHours > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[var(--accent-primary)]">
                            At {simulatedDailyMins}m/day: ~{daysNeeded}d (est. {projectedDate})
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">{path.title}</h2>
                    <p className="text-xs text-[var(--text-secondary)]">{path.adaptationNote}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busyId === path.id}
                    onClick={() => void handleDeletePath(path.id)}
                    aria-label="Delete learning path"
                  >
                    <Trash2 className="w-4 h-4 text-[var(--text-muted)] hover:text-[var(--semantic-error)]" />
                  </Button>
                </div>

                {/* Progress Bar */}
                <div className="h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                  <div
                    className="h-full rounded-full edunova-gradient transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {/* Milestones */}
                <div className="space-y-3">
                  {path.milestones.map((ms, idx) => (
                    <div
                      key={ms.id}
                      className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          disabled={busyId === ms.id}
                          onClick={() => void handleToggleMilestone(path.id, ms.id, !ms.completed)}
                          className="mt-0.5 text-[var(--accent-primary)] hover:opacity-80 cursor-pointer shrink-0"
                          aria-label={ms.completed ? 'Mark milestone incomplete' : 'Mark milestone complete'}
                        >
                          {ms.completed ? (
                            <CheckCircle2 className="w-5 h-5 text-[var(--semantic-success)]" />
                          ) : (
                            <Circle className="w-5 h-5 text-[var(--text-muted)]" />
                          )}
                        </button>
                        <div className="space-y-1.5 min-w-0">
                          <div className="text-sm font-bold text-[var(--text-primary)] flex flex-wrap items-center gap-2">
                            <span className="font-mono tabular-nums text-xs text-[var(--text-muted)]">
                              0{idx + 1}
                            </span>
                            <span className={ms.completed ? 'line-through opacity-70' : ''}>
                              {ms.title}
                            </span>
                            <span className="text-xs font-normal font-mono tabular-nums text-[var(--text-muted)]">
                              · ~{ms.estimatedHours}h
                            </span>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {ms.description}
                          </p>
                          {ms.prerequisites.length > 0 && (
                            <div className="text-[11px] text-[var(--text-muted)]">
                              <span className="font-semibold text-[var(--text-secondary)]">
                                Prerequisites:
                              </span>{' '}
                              {ms.prerequisites.join(' · ')}
                            </div>
                          )}
                          {ms.competencies.length > 0 && (
                            <div className="text-[11px] text-[var(--text-muted)]">
                              <span className="font-semibold text-[var(--text-secondary)]">
                                Competencies:
                              </span>{' '}
                              {ms.competencies.join(' · ')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            onGenerateCourseForMilestone(`${ms.title} (${path.subjectDomain})`)
                          }
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Generate Course
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
