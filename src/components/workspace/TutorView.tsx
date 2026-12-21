import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Loader2,
  MessageCircle,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { TutorMode, UserWorkspaceData } from '../../../shared/types';
import { api } from '../../lib/api';
import { Button, Card, Input, Select, Textarea } from '../ui/Primitives';

interface TutorViewProps {
  workspace: UserWorkspaceData;
  prefillPrompt?: string;
  onClearPrefill?: () => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const TUTOR_MODES: { id: TutorMode; label: string; desc: string }[] = [
  { id: 'adaptive', label: 'Adaptive', desc: 'Intuitive explanation + example + check question' },
  { id: 'friendly_teacher', label: 'Friendly Teacher', desc: 'Warm, encouraging steps with everyday analogies' },
  { id: 'exam_coach', label: 'Strict Exam Coach', desc: 'Exact scoring criteria, traps, and timed precision' },
  { id: 'patient_mentor', label: 'Patient Mentor', desc: 'Gentle pacing that rebuilds confidence step by step' },
  { id: 'socratic', label: 'Socratic Teacher', desc: 'Guides you to discover the solution through questions' },
  { id: 'visual_explainer', label: 'Visual Explainer', desc: 'Structured diagrams, flow arrows, and comparison tables' },
  { id: 'practical_teacher', label: 'Practical Teacher', desc: 'Real-world applications and hands-on problem solving' },
  { id: 'step_by_step', label: 'Step-by-Step Solver', desc: 'Numbered logical progression verifying each step' },
  { id: 'practice', label: 'Practice Mode', desc: 'Targeted drills with constructive corrective hints' },
  { id: 'deep_dive', label: 'Deep Dive', desc: 'Rigorous first-principles derivations & edge cases' },
  { id: 'code_mentor', label: 'Code Mentor', desc: 'Idiomatic code, debugging & complexity trade-offs' },
];

const STARTER_PROMPTS = [
  'Walk me through why conservation of momentum holds during an inelastic collision.',
  'Explain recursion in Python using a clear call-stack trace and base case example.',
  'Help me understand the geometric meaning of eigenvalues from basic matrix transformations.',
  'What prerequisites do I need before studying organic chemistry reaction mechanisms?',
];

export function TutorView({
  workspace,
  prefillPrompt,
  onClearPrefill,
  onWorkspaceUpdated,
  onNotify,
}: TutorViewProps) {
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    workspace.tutorSessions[0]?.id || null
  );
  const [mode, setMode] = useState<TutorMode>('adaptive');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [sessionSearch, setSessionSearch] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
  const [savedNoteIds, setSavedNoteIds] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  // Optimistic + live streaming turn state
  const [pendingUserMsg, setPendingUserMsg] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState<string>('');
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const activeSession = workspace.tutorSessions.find((s) => s.id === activeSessionId) || null;

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return workspace.tutorSessions;
    return workspace.tutorSessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [workspace.tutorSessions, sessionSearch]);

  useEffect(() => {
    if (prefillPrompt) {
      setActiveSessionId(null);
      setInput(prefillPrompt);
      onClearPrefill?.();
    }
  }, [prefillPrompt, onClearPrefill]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length, pendingUserMsg, streamingText, sending]);

  function handleStopStreaming() {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }

  async function handleSend(e?: React.FormEvent, overrideText?: string) {
    if (e) e.preventDefault();
    const message = (overrideText ?? input).trim();
    if (!message || sending) return;

    setInput('');
    setSending(true);
    setPendingUserMsg(message);
    setStreamingText('');

    const controller = new AbortController();
    abortRef.current = controller;

    let streamCompleted = false;
    let streamErrored = false;

    try {
      await api.tutorChatStream(
        {
          sessionId: activeSessionId || undefined,
          message,
          mode,
          courseId: selectedCourseId || activeSession?.courseId,
        },
        {
          onChunk: (delta) => {
            setStreamingText((prev) => prev + delta);
          },
          onDone: (done) => {
            streamCompleted = true;
            setActiveSessionId(done.session.id);
            onWorkspaceUpdated(done.workspace);
          },
          onError: (errMsg) => {
            streamErrored = true;
            onNotify('error', errMsg);
            setInput(message);
          },
        },
        controller.signal
      );
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        onNotify('info', 'Generation stopped.');
        // Refresh workspace quietly in case backend saved a partial message
        api
          .me()
          .then((fresh) => {
            onWorkspaceUpdated(fresh.workspace);
            if (!activeSessionId && fresh.workspace.tutorSessions[0]) {
              setActiveSessionId(fresh.workspace.tutorSessions[0].id);
            }
          })
          .catch(() => {});
      } else if (!streamErrored) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to reach AI Tutor.');
        setInput(message);
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      if (streamCompleted || !streamingText) {
        setPendingUserMsg(null);
        setStreamingText('');
      } else {
        setPendingUserMsg(null);
        setStreamingText('');
      }
    }
  }

  async function handleSaveRename(sessionId: string) {
    if (!renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      const res = await api.renameTutorSession(sessionId, renameDraft.trim());
      onWorkspaceUpdated(res.workspace);
      setRenamingId(null);
      onNotify('info', 'Conversation renamed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to rename session.');
    }
  }

  async function handleDeleteSession(sessionId: string) {
    try {
      const res = await api.deleteTutorSession(sessionId);
      onWorkspaceUpdated(res.workspace);
      if (activeSessionId === sessionId) {
        setActiveSessionId(res.workspace.tutorSessions[0]?.id || null);
      }
      onNotify('info', 'Conversation deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete session.');
    }
  }

  async function handleCopyMessage(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      onNotify('error', 'Clipboard copy was blocked by the browser.');
    }
  }

  async function handleSaveMessageToNote(msgId: string, content: string) {
    if (savingNoteId) return;
    setSavingNoteId(msgId);
    try {
      const linkedCourse = workspace.courses.find(
        (c) => c.id === (activeSession?.courseId || selectedCourseId)
      );
      const subject = linkedCourse?.subject || 'General';
      const titleBase = activeSession?.title || linkedCourse?.title || 'AI Tutor Explanation';
      const res = await api.createNote({
        title: `${titleBase.slice(0, 72)} — Tutor Note`,
        subject,
        courseId: linkedCourse?.id,
        content,
        tags: [subject, 'ai-tutor'],
      });
      onWorkspaceUpdated(res.workspace);
      setSavedNoteIds((prev) => ({ ...prev, [msgId]: true }));
      onNotify('success', 'Saved Tutor explanation to your Study Notes.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setSavingNoteId(null);
    }
  }

  const showStarterView = !activeSession && !pendingUserMsg;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            EduNova AI Tutor
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            11 pedagogical teaching modes with live streaming responses calibrated to your Knowledge Profile.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            handleStopStreaming();
            setActiveSessionId(null);
            setPendingUserMsg(null);
            setStreamingText('');
            setInput('');
          }}
        >
          <Plus className="w-4 h-4" />
          New Session
        </Button>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        {/* Sessions Sidebar */}
        <Card className="lg:col-span-3 p-4 flex flex-col gap-3 max-h-[700px]">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Course Context (Optional)
            </label>
            <Select
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="text-xs"
            >
              <option value="">General Knowledge Profile</option>
              {workspace.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Search conversations..."
              className="pl-8 text-xs"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-muted)] px-1 mb-1">
              Saved Sessions ({filteredSessions.length})
            </div>
            {filteredSessions.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] px-1">
                {workspace.tutorSessions.length === 0
                  ? 'Start a conversation and your tutor sessions will be persisted here.'
                  : 'No conversations match your search.'}
              </p>
            ) : (
              filteredSessions.map((sess) => (
                <div
                  key={sess.id}
                  className={`group rounded-lg transition-colors ${
                    sess.id === activeSessionId
                      ? 'bg-[var(--accent-primary)]/15 text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {renamingId === sess.id ? (
                    <div className="p-2 flex items-center gap-1">
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(sess.id);
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        autoFocus
                        className="flex-1 min-w-0 px-2 py-1 rounded bg-[var(--bg-card)] border border-[var(--accent-primary)] text-xs text-[var(--text-primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRename(sess.id)}
                        aria-label="Save title"
                        className="p-1 text-[var(--semantic-success)] cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        aria-label="Cancel rename"
                        className="p-1 text-[var(--text-muted)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          handleStopStreaming();
                          setActiveSessionId(sess.id);
                          setMode(sess.mode);
                        }}
                        className="flex-1 min-w-0 text-left text-xs flex items-start gap-2 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent-primary)]" />
                        <span className="truncate font-medium">{sess.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(sess.id);
                          setRenameDraft(sess.title);
                        }}
                        aria-label="Rename conversation"
                        className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(sess.id)}
                        aria-label="Delete conversation"
                        className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Main Chat Canvas */}
        <Card className="lg:col-span-9 flex flex-col h-[700px] overflow-hidden">
          {/* Mode Selector Bar */}
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex flex-wrap items-center gap-1.5">
            {TUTOR_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.desc}
                onClick={() => setMode(m.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === m.id
                    ? 'edunova-gradient text-white'
                    : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {showStarterView ? (
              <div className="max-w-2xl mx-auto py-8 space-y-6">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl edunova-gradient text-white inline-flex items-center justify-center">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      Ask any concept, problem, or derivation
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Active mode:{' '}
                      <span className="font-semibold text-[var(--accent-cyan)]">
                        {TUTOR_MODES.find((m) => m.id === mode)?.label}
                      </span>{' '}
                      — {TUTOR_MODES.find((m) => m.id === mode)?.desc}
                    </p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void handleSend(undefined, prompt)}
                      className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-left text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)]/50 transition-colors cursor-pointer leading-relaxed"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {activeSession?.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-[var(--accent-primary)]/15 border border-[var(--accent-primary)]/30 text-[var(--text-primary)]'
                          : 'bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4 mb-1.5">
                        <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                          {msg.role === 'user' ? 'You' : `EduNova Tutor · ${msg.mode || mode}`}
                        </span>
                        {msg.role === 'assistant' && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              disabled={savingNoteId === msg.id}
                              onClick={() => void handleSaveMessageToNote(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)] cursor-pointer disabled:opacity-50"
                            >
                              {savedNoteIds[msg.id] ? (
                                <>
                                  <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                                  Saved
                                </>
                              ) : (
                                <>
                                  <NotebookPen className="w-3 h-3" />
                                  {savingNoteId === msg.id ? 'Saving…' : 'Save to Notes'}
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  Copy
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                      {msg.content}
                    </div>
                  </div>
                ))}

                {/* Optimistic student message while streaming */}
                {pendingUserMsg && (
                  <div className="flex flex-col items-end">
                    <div className="max-w-[85%] rounded-xl px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap bg-[var(--accent-primary)]/15 border border-[var(--accent-primary)]/30 text-[var(--text-primary)]">
                      <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
                        You
                      </div>
                      {pendingUserMsg}
                    </div>
                  </div>
                )}

                {/* Live streaming assistant reply */}
                {sending && (
                  <div className="flex flex-col items-start">
                    <div className="max-w-[85%] rounded-xl px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap bg-[var(--bg-secondary)] border border-[var(--accent-primary)]/40 text-[var(--text-primary)]">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-[11px] font-semibold text-[var(--accent-cyan)]">
                          EduNova Tutor · {mode}
                        </span>
                        <Loader2 className="w-3 h-3 animate-spin text-[var(--accent-primary)]" />
                      </div>
                      {streamingText ? (
                        <>
                          {streamingText}
                          <span
                            className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-[var(--accent-cyan)] animate-pulse"
                            aria-hidden="true"
                          />
                        </>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">
                          Thinking and preparing your explanation...
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={endRef} />
          </div>

          {/* Input Composer */}
          <form
            onSubmit={handleSend}
            className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex gap-3 items-end"
          >
            <Textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question, paste an equation, or describe where you got stuck..."
              className="resize-none bg-[var(--bg-card)]"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
            {sending ? (
              <Button
                type="button"
                variant="secondary"
                onClick={handleStopStreaming}
                aria-label="Stop generating"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </Button>
            ) : (
              <Button type="submit" variant="primary" disabled={!input.trim()}>
                <Send className="w-4 h-4" />
                Send
              </Button>
            )}
          </form>
        </Card>
      </div>
    </div>
  );
}
