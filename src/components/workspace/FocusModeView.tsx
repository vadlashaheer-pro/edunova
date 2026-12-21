import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Square,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { UserWorkspaceData } from '../../../shared/types';
import { api } from '../../lib/api';
import { Button, Card, Input, StatusLabel } from '../ui/Primitives';

interface FocusModeViewProps {
  workspace: UserWorkspaceData;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

interface PersistedTimerState {
  taskTitle: string;
  subject: string;
  plannedMinutes: number;
  breakMinutes: number;
  phase: 'focus' | 'break';
  status: 'idle' | 'running' | 'paused';
  startedAtMs: number | null;
  lastResumeAtMs: number | null;
  accumulatedFocusMs: number;
}

const STORAGE_KEY = 'edunova_focus_timer_v1';

const PRESETS = [
  { id: 'pomodoro_25', label: '25 / 5 Pomodoro', focus: 25, breakMin: 5 },
  { id: 'deep_50', label: '50 / 10 Deep Work', focus: 50, breakMin: 10 },
  { id: 'marathon_90', label: '90 / 15 Ultradian', focus: 90, breakMin: 15 },
];

function loadTimerState(): PersistedTimerState {
  const fallback: PersistedTimerState = {
    taskTitle: '',
    subject: 'General',
    plannedMinutes: 25,
    breakMinutes: 5,
    phase: 'focus',
    status: 'idle',
    startedAtMs: null,
    lastResumeAtMs: null,
    accumulatedFocusMs: 0,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function FocusModeView({
  workspace,
  onWorkspaceUpdated,
  onNotify,
}: FocusModeViewProps) {
  const [timer, setTimer] = useState<PersistedTimerState>(loadTimerState);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [customMinutes, setCustomMinutes] = useState('35');
  const [saving, setSaving] = useState(false);
  const [ambientOn, setAmbientOn] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const autoCompletedRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(timer));
    } catch {
      // Ignore storage quota issues
    }
  }, [timer]);

  useEffect(() => {
    if (timer.status !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [timer.status]);

  // Clean up Web Audio ambient brown noise on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  function toggleAmbientNoise() {
    if (ambientOn) {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        gainNodeRef.current = null;
      }
      setAmbientOn(false);
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 2.5;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0.06;
      noise.connect(gain);
      gain.connect(ctx.destination);
      noise.start();
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      setAmbientOn(true);
    } catch {
      onNotify('error', 'Browser blocked ambient audio playback.');
    }
  }

  // Elapsed active focus ms excludes paused intervals strictly
  const elapsedMs = useMemo(() => {
    if (timer.status === 'running' && timer.lastResumeAtMs) {
      return timer.accumulatedFocusMs + Math.max(0, nowMs - timer.lastResumeAtMs);
    }
    return timer.accumulatedFocusMs;
  }, [timer, nowMs]);

  const targetMs = (timer.phase === 'focus' ? timer.plannedMinutes : timer.breakMinutes) * 60 * 1000;
  const remainingSeconds = Math.max(0, Math.ceil((targetMs - elapsedMs) / 1000));
  const progressPercent = Math.min(100, Math.round((elapsedMs / Math.max(1, targetMs)) * 100));

  async function finalizeSession(sessionStatus: 'completed' | 'ended_early') {
    const focusedMinutes = Math.max(1, Math.round(elapsedMs / 60000));
    const startedAt = timer.startedAtMs
      ? new Date(timer.startedAtMs).toISOString()
      : new Date().toISOString();
    const endedAt = new Date().toISOString();

    if (timer.phase === 'focus' && elapsedMs >= 30_000) {
      setSaving(true);
      try {
        const res = await api.recordFocusSession({
          subject: timer.subject.trim() || 'General',
          taskTitle: timer.taskTitle.trim() || 'Focused Study Session',
          plannedMinutes: timer.plannedMinutes,
          actualFocusedMinutes: focusedMinutes,
          startedAt,
          endedAt,
          status: sessionStatus,
        });
        onWorkspaceUpdated(res.workspace);
        onNotify(
          'success',
          sessionStatus === 'completed'
            ? `Focus session completed (${focusedMinutes} min logged).`
            : `Focus session ended early (${focusedMinutes} min logged).`
        );
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to save focus session.');
      } finally {
        setSaving(false);
      }
    }

    autoCompletedRef.current = false;
    setTimer((prev) => ({
      ...prev,
      phase: sessionStatus === 'completed' && prev.phase === 'focus' ? 'break' : 'focus',
      status: 'idle',
      startedAtMs: null,
      lastResumeAtMs: null,
      accumulatedFocusMs: 0,
    }));
  }

  // Trigger completion when timestamp-anchored clock reaches zero
  useEffect(() => {
    if (timer.status === 'running' && remainingSeconds <= 0 && !autoCompletedRef.current) {
      autoCompletedRef.current = true;
      void finalizeSession('completed');
    }
  }, [timer.status, remainingSeconds]);

  function handleStartOrResume() {
    const now = Date.now();
    autoCompletedRef.current = false;
    setNowMs(now);
    setTimer((prev) => ({
      ...prev,
      status: 'running',
      startedAtMs: prev.startedAtMs ?? now,
      lastResumeAtMs: now,
    }));
  }

  function handlePause() {
    const now = Date.now();
    setNowMs(now);
    setTimer((prev) => {
      if (prev.status !== 'running' || !prev.lastResumeAtMs) return prev;
      return {
        ...prev,
        status: 'paused',
        accumulatedFocusMs: prev.accumulatedFocusMs + Math.max(0, now - prev.lastResumeAtMs),
        lastResumeAtMs: null,
      };
    });
  }

  function handleReset() {
    autoCompletedRef.current = false;
    setTimer((prev) => ({
      ...prev,
      status: 'idle',
      startedAtMs: null,
      lastResumeAtMs: null,
      accumulatedFocusMs: 0,
    }));
  }

  function selectPreset(focus: number, breakMin: number) {
    autoCompletedRef.current = false;
    setTimer((prev) => ({
      ...prev,
      plannedMinutes: focus,
      breakMinutes: breakMin,
      phase: 'focus',
      status: 'idle',
      startedAtMs: null,
      lastResumeAtMs: null,
      accumulatedFocusMs: 0,
    }));
  }

  const sessions = workspace.focusSessions || [];
  const totalFocusMinutes = sessions.reduce((sum, s) => sum + (s.actualFocusedMinutes || 0), 0);
  const completedCount = sessions.filter((s) => s.status === 'completed').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Focus Mode & Pomodoro Timer
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Timestamp-anchored distraction-free timer. Paused intervals are excluded automatically and completed sessions sync directly to your learning analytics.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={toggleAmbientNoise}
          aria-pressed={ambientOn}
        >
          {ambientOn ? <Volume2 className="w-4 h-4 text-[var(--accent-cyan)]" /> : <VolumeX className="w-4 h-4" />}
          {ambientOn ? 'Ambient Focus Sound On' : 'Ambient Focus Sound Off'}
        </Button>
      </div>

      {/* Real Focus Analytics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">Total Focused Time</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {totalFocusMinutes} <span className="text-xs font-normal text-[var(--text-muted)]">min</span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">Sessions Logged</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {sessions.length}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">Full Completions</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {completedCount}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">Active Mode</div>
          <div className="mt-1.5 text-lg font-bold text-[var(--accent-cyan)] capitalize">
            {timer.phase === 'focus' ? 'Deep Focus' : 'Recovery Break'}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Main Focus Console */}
        <Card className="lg:col-span-7 p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={timer.status !== 'idle'}
                onClick={() => setTimer((p) => ({ ...p, phase: 'focus' }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                  timer.phase === 'focus'
                    ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)] border border-[var(--accent-primary)]/40'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                Focus Session ({timer.plannedMinutes}m)
              </button>
              <button
                type="button"
                disabled={timer.status !== 'idle'}
                onClick={() => setTimer((p) => ({ ...p, phase: 'break' }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                  timer.phase === 'break'
                    ? 'bg-[var(--accent-cyan)]/15 text-[var(--text-primary)] border border-[var(--accent-cyan)]/40'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                Break ({timer.breakMinutes}m)
              </button>
            </div>
            <StatusLabel
              tone={timer.status === 'running' ? 'success' : timer.status === 'paused' ? 'warning' : 'info'}
              label={
                timer.status === 'running'
                  ? 'Active'
                  : timer.status === 'paused'
                    ? 'Paused (time excluded)'
                    : 'Ready'
              }
            />
          </div>

          {/* Clock Face */}
          <div className="py-6 text-center space-y-4">
            <div className="text-6xl sm:text-7xl font-bold font-mono tabular-nums tracking-tight text-[var(--text-primary)]">
              {formatClock(remainingSeconds)}
            </div>
            <div className="max-w-md mx-auto h-2 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
              <div
                className="h-full rounded-full edunova-gradient transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <p className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
              Active focused elapsed: {Math.floor(elapsedMs / 60000)}m {Math.floor((elapsedMs % 60000) / 1000)}s · {progressPercent}%
            </p>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {timer.status !== 'running' ? (
              <Button variant="primary" size="lg" onClick={handleStartOrResume}>
                <Play className="w-4 h-4" />
                {timer.status === 'paused' ? 'Resume Focus' : 'Start Session'}
              </Button>
            ) : (
              <Button variant="secondary" size="lg" onClick={handlePause}>
                <Pause className="w-4 h-4" />
                Pause
              </Button>
            )}

            {timer.status !== 'idle' && timer.phase === 'focus' && (
              <Button
                variant="secondary"
                size="lg"
                loading={saving}
                onClick={() => void finalizeSession('ended_early')}
              >
                <Square className="w-4 h-4" />
                Finish & Log
              </Button>
            )}

            <Button variant="ghost" size="lg" onClick={handleReset} disabled={timer.status === 'idle'}>
              <RotateCcw className="w-4 h-4" />
              Reset
            </Button>
          </div>

          {/* Session Metadata & Presets */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <Input
                label="What are you studying?"
                value={timer.taskTitle}
                onChange={(e) => setTimer((p) => ({ ...p, taskTitle: e.target.value }))}
                placeholder="e.g., Chain Rule Worked Problems"
              />
              <Input
                label="Subject"
                value={timer.subject}
                onChange={(e) => setTimer((p) => ({ ...p, subject: e.target.value }))}
                placeholder="e.g., Calculus"
              />
            </div>

            {workspace.studyTasks.filter((t) => !t.completed).length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Link an upcoming planner task:
                </span>
                <div className="flex flex-wrap gap-2">
                  {workspace.studyTasks
                    .filter((t) => !t.completed)
                    .slice(0, 4)
                    .map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() =>
                          setTimer((p) => ({
                            ...p,
                            taskTitle: task.title,
                            subject: task.subject,
                            plannedMinutes: task.durationMinutes,
                          }))
                        }
                        className="px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:border-[var(--accent-primary)] text-[var(--text-secondary)] cursor-pointer"
                      >
                        {task.title} ({task.durationMinutes}m)
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end gap-2">
              {PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  size="sm"
                  variant={timer.plannedMinutes === preset.focus ? 'primary' : 'secondary'}
                  disabled={timer.status !== 'idle'}
                  onClick={() => selectPreset(preset.focus, preset.breakMin)}
                >
                  <Timer className="w-3.5 h-3.5" />
                  {preset.label}
                </Button>
              ))}
              <div className="flex items-center gap-1.5 ml-auto">
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  disabled={timer.status !== 'idle'}
                  aria-label="Custom focus minutes"
                  className="w-16 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs font-mono tabular-nums text-[var(--text-primary)]"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={timer.status !== 'idle'}
                  onClick={() => {
                    const m = Math.max(5, Math.min(180, Number(customMinutes) || 25));
                    selectPreset(m, Math.max(5, Math.round(m / 5)));
                  }}
                >
                  Set Custom
                </Button>
              </div>
            </div>
          </div>
        </Card>

        {/* Verified Focus Session Log */}
        <Card className="lg:col-span-5 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Flame className="w-4 h-4 text-[var(--accent-primary)]" />
              Focus Session History
            </h2>
            <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
              {sessions.length} logged
            </span>
          </div>

          {sessions.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm text-[var(--text-secondary)]">No focus sessions logged yet.</p>
              <p className="text-xs text-[var(--text-muted)]">
                Start the timer and focus for at least 30 seconds before finishing to persist a verified session.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] max-h-[480px] overflow-y-auto">
              {sessions.map((s) => (
                <div key={s.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {s.taskTitle}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      {s.subject} · {new Date(s.endedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold font-mono tabular-nums text-[var(--text-primary)]">
                      {s.actualFocusedMinutes}m
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] flex items-center justify-end gap-1">
                      {s.status === 'completed' ? (
                        <>
                          <CheckCircle2 className="w-3 h-3 text-[var(--semantic-success)]" />
                          Completed
                        </>
                      ) : (
                        'Ended early'
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
