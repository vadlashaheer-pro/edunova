import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ClipboardCheck,
  Download,
  Files,
  Layers,
  MessageSquareText,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { UserWorkspaceData } from '../../../shared/types';
import { ApiError, api } from '../../lib/api';
import { Button, Card, Input, Modal, StatusLabel, Textarea } from '../ui/Primitives';

interface StudyToolsViewProps {
  mode: 'flashcards' | 'notes' | 'documents';
  workspace: UserWorkspaceData;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onLaunchQuizFromContext: (topic: string, subject: string, sourceContext: string) => void;
  onLaunchCourseFromDocument?: (topic: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const NOTE_ASSIST_ACTIONS: {
  id: 'summarize' | 'improve' | 'explain' | 'extract_key_points' | 'create_outline' | 'find_gaps';
  label: string;
}[] = [
  { id: 'summarize', label: 'Summarise' },
  { id: 'improve', label: 'Improve Clarity' },
  { id: 'explain', label: 'Explain Terms' },
  { id: 'extract_key_points', label: 'Key Points' },
  { id: 'create_outline', label: 'Outline' },
  { id: 'find_gaps', label: 'Find Gaps' },
];

function escapeCsvCell(val: string): string {
  const s = val.replace(/"/g, '""');
  return /[",\n\r]/.test(s) ? `"${s}"` : s;
}

export function StudyToolsView({
  mode,
  workspace,
  onWorkspaceUpdated,
  onLaunchQuizFromContext,
  onLaunchCourseFromDocument,
  onNotify,
}: StudyToolsViewProps) {
  // === FLASHCARDS STATE ===
  const [fcTopic, setFcTopic] = useState('');
  const [fcSubject, setFcSubject] = useState('Physics');
  const [fcGenerating, setFcGenerating] = useState(false);
  const [manualFront, setManualFront] = useState('');
  const [manualBack, setManualBack] = useState('');
  const [manualHint, setManualHint] = useState('');
  const [manualDeck, setManualDeck] = useState('General');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [selectedDeck, setSelectedDeck] = useState<string>('all');
  const [reviewIndex, setReviewIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvDeck, setCsvDeck] = useState('Imported Deck');
  const [csvImporting, setCsvImporting] = useState(false);

  // === NOTES STATE ===
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSubject, setNoteSubject] = useState('General');
  const [noteContent, setNoteContent] = useState('');
  const [noteSearch, setNoteSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [assistingAction, setAssistingAction] = useState<string | null>(null);
  const [notePreview, setNotePreview] = useState<{
    actionLabel: string;
    proposedContent: string;
    changeSummary: string;
  } | null>(null);

  // === DOCUMENTS STATE ===
  const [docTitle, setDocTitle] = useState('');
  const [docSubject, setDocSubject] = useState('General');
  const [docFileName, setDocFileName] = useState('');
  const [docText, setDocText] = useState('');
  const [pendingBinaryFile, setPendingBinaryFile] = useState<{
    fileName: string;
    mimeType: string;
    base64Data: string;
    sizeBytes: number;
  } | null>(null);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);
  const [activeDocQaId, setActiveDocQaId] = useState<string | null>(null);
  const [docQuestion, setDocQuestion] = useState('');
  const [askingDoc, setAskingDoc] = useState(false);
  const [docQaHistory, setDocQaHistory] = useState<
    Record<
      string,
      {
        question: string;
        answer: string;
        citedSections: number[];
        groundedInDocument: boolean;
      }[]
    >
  >({});

  const decks = useMemo(
    () => Array.from(new Set(workspace.flashcards.map((f) => f.deck))),
    [workspace.flashcards]
  );

  const dueCards = useMemo(() => {
    const now = Date.now();
    return workspace.flashcards.filter((f) => {
      const matchDeck = selectedDeck === 'all' || f.deck === selectedDeck;
      return matchDeck && new Date(f.nextReviewAt).getTime() <= now;
    });
  }, [workspace.flashcards, selectedDeck]);

  const activeDeckCards = useMemo(
    () => workspace.flashcards.filter((f) => selectedDeck === 'all' || f.deck === selectedDeck),
    [workspace.flashcards, selectedDeck]
  );

  const reviewCard =
    dueCards[reviewIndex % Math.max(1, dueCards.length)] ||
    activeDeckCards[reviewIndex % Math.max(1, activeDeckCards.length)];

  // === FLASHCARD HANDLERS ===
  async function handleGenerateFlashcards(e: React.FormEvent) {
    e.preventDefault();
    if (fcTopic.trim().length < 2) return;
    setFcGenerating(true);
    try {
      const res = await api.generateFlashcards({
        topic: fcTopic.trim(),
        subject: fcSubject.trim() || 'General',
        deck: fcTopic.trim(),
        count: 6,
      });
      onWorkspaceUpdated(res.workspace);
      setFcTopic('');
      onNotify('success', `Generated ${res.cards.length} spaced-repetition flashcards.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to generate flashcards.');
    } finally {
      setFcGenerating(false);
    }
  }

  async function handleCreateManualCard(e: React.FormEvent) {
    e.preventDefault();
    if (!manualFront.trim() || !manualBack.trim()) return;
    try {
      if (editingCardId) {
        const res = await api.updateFlashcard(editingCardId, {
          front: manualFront.trim(),
          back: manualBack.trim(),
          hint: manualHint.trim(),
          deck: manualDeck.trim() || 'General',
          subject: fcSubject.trim() || 'General',
        });
        onWorkspaceUpdated(res.workspace);
        setEditingCardId(null);
        setManualFront('');
        setManualBack('');
        setManualHint('');
        onNotify('success', 'Flashcard updated.');
      } else {
        const res = await api.createFlashcard({
          front: manualFront.trim(),
          back: manualBack.trim(),
          hint: manualHint.trim() || undefined,
          deck: manualDeck.trim() || 'General',
          subject: fcSubject.trim() || 'General',
        });
        onWorkspaceUpdated(res.workspace);
        setManualFront('');
        setManualBack('');
        setManualHint('');
        onNotify('success', 'Flashcard added.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save card.');
    }
  }

  async function handleRateCard(rating: 'again' | 'hard' | 'good' | 'easy') {
    if (!reviewCard) return;
    try {
      const res = await api.reviewFlashcard(reviewCard.id, rating);
      onWorkspaceUpdated(res.workspace);
      setFlipped(false);
      setShowHint(false);
      setReviewIndex((i) => i + 1);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to log review.');
    }
  }

  function handleExportCsv() {
    if (activeDeckCards.length === 0) {
      onNotify('info', 'No flashcards in the selected view to export.');
      return;
    }
    const header = 'Front,Back,Hint,Deck,Subject';
    const rows = activeDeckCards.map((c) =>
      [c.front, c.back, c.hint || '', c.deck, c.subject].map(escapeCsvCell).join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edunova-flashcards-${selectedDeck.replace(/\s+/g, '-').toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!csvText.trim()) return;
    setCsvImporting(true);
    try {
      const res = await api.importFlashcardsCsv({
        csvText: csvText.trim(),
        deck: csvDeck.trim() || 'Imported Deck',
        subject: fcSubject.trim() || 'General',
      });
      onWorkspaceUpdated(res.workspace);
      setCsvText('');
      setCsvModalOpen(false);
      onNotify(
        'success',
        `Imported ${res.importedCount} flashcards${res.skippedRows > 0 ? ` (${res.skippedRows} invalid rows skipped)` : ''}.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setCsvImporting(false);
    }
  }

  // === NOTES HANDLERS ===
  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) return;
    setSavingNote(true);
    try {
      if (editingNoteId) {
        const res = await api.updateNote(editingNoteId, {
          title: noteTitle.trim(),
          subject: noteSubject.trim() || 'General',
          content: noteContent.trim(),
        });
        onWorkspaceUpdated(res.workspace);
        setEditingNoteId(null);
        onNotify('success', 'Note updated.');
      } else {
        const res = await api.createNote({
          title: noteTitle.trim(),
          subject: noteSubject.trim() || 'General',
          content: noteContent.trim(),
        });
        onWorkspaceUpdated(res.workspace);
        onNotify('success', 'Study note saved.');
      }
      setNoteTitle('');
      setNoteContent('');
      setNotePreview(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleNoteAssist(
    action: 'summarize' | 'improve' | 'explain' | 'extract_key_points' | 'create_outline' | 'find_gaps',
    label: string
  ) {
    if (noteContent.trim().length < 15) {
      onNotify('error', 'Write at least 15 characters in your note before running AI assistance.');
      return;
    }
    setAssistingAction(action);
    try {
      const res = await api.assistNote(noteTitle.trim() || 'Study Note', noteContent, action);
      setNotePreview({
        actionLabel: label,
        proposedContent: res.proposedContent,
        changeSummary: res.changeSummary,
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'AI Note Assistant failed.');
    } finally {
      setAssistingAction(null);
    }
  }

  function handleExportNoteMarkdown(title: string, subject: string, content: string) {
    const md = `# ${title}\n\n_Subject: ${subject}_\n\n${content}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFlashcardsFromText(title: string, subject: string, text: string) {
    try {
      const res = await api.generateFlashcards({
        topic: title,
        subject,
        deck: title,
        sourceText: text,
        count: 5,
      });
      onWorkspaceUpdated(res.workspace);
      onNotify('success', `Generated ${res.cards.length} flashcards in deck "${title}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create flashcards.');
    }
  }

  // === DOCUMENT HANDLERS ===
  function inferMimeType(file: File): string {
    if (file.type) return file.type.toLowerCase();
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'pdf') return 'application/pdf';
    if (ext === 'docx')
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'md' || ext === 'markdown') return 'text/markdown';
    if (ext === 'csv') return 'text/csv';
    if (ext === 'json') return 'application/json';
    return 'text/plain';
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const maxBytes = 4 * 1024 * 1024;
    if (file.size > maxBytes) {
      onNotify('error', 'Please upload a study file under 4 MB.');
      return;
    }
    const mimeType = inferMimeType(file);
    setDocFileName(file.name);
    if (!docTitle) setDocTitle(file.name.replace(/\.[^.]+$/, ''));

    const isTextLike =
      mimeType === 'text/plain' ||
      mimeType === 'text/markdown' ||
      mimeType === 'text/csv' ||
      mimeType === 'application/json';

    const reader = new FileReader();
    if (isTextLike) {
      setPendingBinaryFile(null);
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        setDocText(text);
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        setPendingBinaryFile({
          fileName: file.name,
          mimeType,
          base64Data: dataUrl,
          sizeBytes: file.size,
        });
        setDocText('');
        onNotify(
          'info',
          `Attached "${file.name}" for server-side ${mimeType.includes('wordprocessingml') ? 'DOCX text extraction' : mimeType === 'application/pdf' ? 'PDF text extraction' : 'image OCR'}.`
        );
      };
      reader.readAsDataURL(file);
    }
  }

  async function handleAnalyzeDocument(e: React.FormEvent) {
    e.preventDefault();
    if (pendingBinaryFile) {
      setAnalyzingDoc(true);
      try {
        const res = await api.uploadStudyDocument({
          title: docTitle.trim() || pendingBinaryFile.fileName.replace(/\.[^.]+$/, ''),
          fileName: pendingBinaryFile.fileName,
          subject: docSubject.trim() || 'General',
          mimeType: pendingBinaryFile.mimeType,
          base64Data: pendingBinaryFile.base64Data,
        });
        onWorkspaceUpdated(res.workspace);
        setDocTitle('');
        setDocText('');
        setDocFileName('');
        setPendingBinaryFile(null);
        const methodLabel =
          res.meta?.extractionMethod === 'docx'
            ? 'DOCX extraction'
            : res.meta?.extractionMethod === 'gemini_ocr'
              ? 'multimodal OCR'
              : 'text extraction';
        onNotify('success', `Processed "${res.document.title}" via ${methodLabel}.`);
      } catch (err) {
        if (err instanceof ApiError && err.data?.workspace) {
          onWorkspaceUpdated(err.data.workspace as UserWorkspaceData);
          setPendingBinaryFile(null);
        }
        onNotify('error', err instanceof Error ? err.message : 'File extraction & analysis failed.');
      } finally {
        setAnalyzingDoc(false);
      }
      return;
    }

    if (!docTitle.trim() || docText.trim().length < 40) {
      onNotify(
        'error',
        'Upload a PDF, DOCX, image, or text file — or paste at least 40 characters of study material.'
      );
      return;
    }
    setAnalyzingDoc(true);
    try {
      const res = await api.analyzeDocument({
        title: docTitle.trim(),
        fileName: docFileName || 'study-notes.txt',
        subject: docSubject.trim() || 'General',
        rawText: docText.trim(),
      });
      onWorkspaceUpdated(res.workspace);
      setDocTitle('');
      setDocText('');
      setDocFileName('');
      onNotify('success', `Analyzed "${res.document.title}" with AI.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Document analysis failed.');
    } finally {
      setAnalyzingDoc(false);
    }
  }

  async function handleAskDocument(docId: string, e: React.FormEvent) {
    e.preventDefault();
    if (docQuestion.trim().length < 3 || askingDoc) return;
    const q = docQuestion.trim();
    setAskingDoc(true);
    try {
      const res = await api.askDocument(docId, q);
      setDocQaHistory((prev) => ({
        ...prev,
        [docId]: [
          ...(prev[docId] || []),
          {
            question: q,
            answer: res.answer,
            citedSections: res.citedSections,
            groundedInDocument: res.groundedInDocument,
          },
        ],
      }));
      setDocQuestion('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Document Q&A failed.');
    } finally {
      setAskingDoc(false);
    }
  }

  // ========================================================
  // FLASHCARDS VIEW
  // ========================================================
  if (mode === 'flashcards') {
    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Spaced-Repetition Flashcards
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Deterministic SM-2 active recall scheduling with CSV import/export and AI deck generation.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setCsvModalOpen(true)}>
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </Button>
            <Button size="sm" variant="outline" onClick={handleExportCsv}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </Button>
          </div>
        </div>

        {/* AI Generator + Deck Filters */}
        <Card className="p-6 space-y-4">
          <form onSubmit={handleGenerateFlashcards} className="grid sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-6">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Generate AI Flashcard Deck on Any Topic
              </label>
              <Input
                value={fcTopic}
                onChange={(e) => setFcTopic(e.target.value)}
                placeholder="e.g., Thermodynamics Laws, French Verb Conjugations, Big-O Notation"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Subject
              </label>
              <Input value={fcSubject} onChange={(e) => setFcSubject(e.target.value)} />
            </div>
            <div className="sm:col-span-3">
              <Button type="submit" variant="primary" loading={fcGenerating} className="w-full">
                <Sparkles className="w-4 h-4" />
                Generate Deck
              </Button>
            </div>
          </form>

          {decks.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setSelectedDeck('all');
                  setReviewIndex(0);
                  setFlipped(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  selectedDeck === 'all'
                    ? 'edunova-gradient text-white'
                    : 'bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                All Decks ({workspace.flashcards.length})
              </button>
              {decks.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setSelectedDeck(d);
                    setReviewIndex(0);
                    setFlipped(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    selectedDeck === d
                      ? 'bg-[var(--accent-primary)]/15 border border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                      : 'bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* Active Study Stage + Manual Creator */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7 p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="font-semibold text-[var(--text-primary)]">Active Recall Review</span>
              <span className="font-mono tabular-nums">
                {dueCards.length} due now · {activeDeckCards.length} total in view
              </span>
            </div>

            {!reviewCard ? (
              <div className="py-12 text-center space-y-2">
                <Layers className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
                <p className="text-sm font-semibold text-[var(--text-primary)]">No flashcards yet</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Generate an AI deck above, import CSV, or create your first card on the right.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div
                  onClick={() => setFlipped((v) => !v)}
                  className="min-h-[220px] p-6 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex flex-col justify-between cursor-pointer hover:border-[var(--accent-primary)]/50 transition-colors"
                >
                  <div className="text-xs text-[var(--text-muted)] flex items-center justify-between gap-2">
                    <span>
                      {reviewCard.deck} · {reviewCard.subject}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-[var(--accent-cyan)]">
                        {flipped ? 'Answer' : 'Prompt — click to reveal'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingCardId(reviewCard.id);
                          setManualDeck(reviewCard.deck);
                          setFcSubject(reviewCard.subject);
                          setManualFront(reviewCard.front);
                          setManualBack(reviewCard.back);
                          setManualHint(reviewCard.hint || '');
                        }}
                        aria-label="Edit flashcard"
                        className="text-[var(--text-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const res = await api.deleteFlashcard(reviewCard.id);
                          onWorkspaceUpdated(res.workspace);
                          if (editingCardId === reviewCard.id) setEditingCardId(null);
                          setFlipped(false);
                          onNotify('info', 'Flashcard deleted.');
                        }}
                        aria-label="Delete flashcard"
                        className="text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="my-6 text-base sm:text-lg font-semibold text-[var(--text-primary)] leading-relaxed">
                    {flipped ? reviewCard.back : reviewCard.front}
                  </div>

                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span className="font-mono tabular-nums">
                      Interval: {reviewCard.intervalDays}d · Reps: {reviewCard.repetitions} · EF:{' '}
                      {reviewCard.easeFactor.toFixed(2)}
                    </span>
                    {!flipped && reviewCard.hint && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowHint((v) => !v);
                        }}
                        className="text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        {showHint ? reviewCard.hint : 'Show hint'}
                      </button>
                    )}
                  </div>
                </div>

                {flipped ? (
                  <div className="grid grid-cols-4 gap-2.5">
                    <Button variant="outline" size="sm" onClick={() => handleRateCard('again')}>
                      Again (1d)
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => handleRateCard('hard')}>
                      Hard
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => handleRateCard('good')}>
                      Good
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => handleRateCard('easy')}>
                      Easy
                    </Button>
                  </div>
                ) : (
                  <Button variant="primary" className="w-full" onClick={() => setFlipped(true)}>
                    <RotateCcw className="w-4 h-4" />
                    Reveal Answer
                  </Button>
                )}
              </div>
            )}
          </Card>

          {/* Add / Edit Custom Flashcard */}
          <Card className="lg:col-span-5 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {editingCardId ? 'Edit Flashcard' : 'Add Custom Flashcard'}
              </h3>
              {editingCardId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCardId(null);
                    setManualFront('');
                    setManualBack('');
                    setManualHint('');
                  }}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <form onSubmit={handleCreateManualCard} className="space-y-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Deck Name</label>
                <Input value={manualDeck} onChange={(e) => setManualDeck(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Front (Question / Concept)
                </label>
                <Textarea
                  rows={2}
                  value={manualFront}
                  onChange={(e) => setManualFront(e.target.value)}
                  placeholder="What does the Second Law of Thermodynamics state?"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Back (Answer / Explanation)
                </label>
                <Textarea
                  rows={3}
                  value={manualBack}
                  onChange={(e) => setManualBack(e.target.value)}
                  placeholder="The total entropy of an isolated system never decreases over time."
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">
                  Hint (Optional)
                </label>
                <Input
                  value={manualHint}
                  onChange={(e) => setManualHint(e.target.value)}
                  placeholder="Think about entropy in an isolated system"
                />
              </div>
              <Button type="submit" variant={editingCardId ? 'primary' : 'secondary'} className="w-full">
                {editingCardId ? (
                  <>
                    <Check className="w-4 h-4" /> Save Changes
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" /> Save Card
                  </>
                )}
              </Button>
            </form>
          </Card>
        </div>

        <Modal open={csvModalOpen} onClose={() => setCsvModalOpen(false)} title="Import Flashcards from CSV">
          <form onSubmit={handleImportCsv} className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Paste CSV rows formatted as <code className="font-mono">Front,Back,Optional Hint</code>{' '}
              (one card per line; header row optional).
            </p>
            <Input
              label="Target Deck Name"
              value={csvDeck}
              onChange={(e) => setCsvDeck(e.target.value)}
            />
            <Textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`Front,Back,Hint\n"What is F = ma?","Newton's Second Law of Motion","Force and acceleration"\n"What is the derivative of sin(x)?","cos(x)","Trig calculus"`}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCsvModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={csvImporting} disabled={!csvText.trim()}>
                Import Cards
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // ========================================================
  // NOTES VIEW (WITH AI NOTE ASSISTANT PREVIEW/APPLY SAFEGUARD)
  // ========================================================
  if (mode === 'notes') {
    const filteredNotes = workspace.notes
      .filter((n) => {
        const q = noteSearch.trim().toLowerCase();
        return (
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.subject.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Smart Study Notes
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Capture concepts in your own words, preview AI enhancements safely before applying,
            export to Markdown, or turn notes into flashcards and quizzes.
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Note Editor + AI Note Assistant */}
          <Card className="lg:col-span-5 p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {editingNoteId ? 'Edit Note' : 'New Study Note'}
            </h2>
            <form onSubmit={handleSaveNote} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Title
                </label>
                <Input
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="e.g., Wave Interference & Phase Difference"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Subject
                </label>
                <Input
                  value={noteSubject}
                  onChange={(e) => setNoteSubject(e.target.value)}
                  placeholder="Physics"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Notes
                </label>
                <Textarea
                  rows={8}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write explanations, key formulas, analogies, or open questions..."
                />
              </div>

              {/* AI Note Assistant Bar */}
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  AI Note Assistant (previews changes before overwriting):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {NOTE_ASSIST_ACTIONS.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      disabled={assistingAction !== null}
                      onClick={() => void handleNoteAssist(act.id, act.label)}
                      className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer disabled:opacity-50"
                    >
                      {assistingAction === act.id ? 'Working…' : act.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preview / Apply / Cancel Safeguard */}
              {notePreview && (
                <div className="p-3.5 rounded-xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/40 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold text-[var(--accent-cyan)]">
                        AI Suggestion Preview · {notePreview.actionLabel}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {notePreview.changeSummary}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotePreview(null)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
                    {notePreview.proposedContent}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setNotePreview(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setNoteContent((prev) => `${prev}\n\n---\n${notePreview.proposedContent}`);
                        setNotePreview(null);
                        onNotify('info', 'Appended AI suggestion below your note.');
                      }}
                    >
                      Append Below
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setNoteContent(notePreview.proposedContent);
                        setNotePreview(null);
                        onNotify('success', 'Applied AI suggestion to editor (click Save to persist).');
                      }}
                    >
                      <Check className="w-3.5 h-3.5" /> Apply
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                {editingNoteId && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setEditingNoteId(null);
                      setNoteTitle('');
                      setNoteContent('');
                      setNotePreview(null);
                    }}
                  >
                    Cancel
                  </Button>
                )}
                <Button type="submit" variant="primary" loading={savingNote} className="flex-1">
                  <NotebookPen className="w-4 h-4" />
                  {editingNoteId ? 'Update Note' : 'Save Note'}
                </Button>
              </div>
            </form>
          </Card>

          {/* Saved Notes List */}
          <div className="lg:col-span-7 space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={noteSearch}
                onChange={(e) => setNoteSearch(e.target.value)}
                placeholder="Search notes..."
                className="pl-10"
              />
            </div>

            {filteredNotes.length === 0 ? (
              <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
                No study notes saved yet. Create a note on the left or save summaries from any
                lesson.
              </Card>
            ) : (
              <div className="space-y-4">
                {filteredNotes.map((note) => (
                  <Card key={note.id} className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                          <span className="font-semibold text-[var(--accent-cyan)]">
                            {note.subject}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Updated {new Date(note.updatedAt).toLocaleDateString()}</span>
                          {note.pinned && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--accent-primary)] font-semibold">
                                Pinned
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-[var(--text-primary)] mt-0.5">
                          {note.title}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                          onClick={async () => {
                            const res = await api.updateNoteMeta(note.id, { pinned: !note.pinned });
                            onWorkspaceUpdated(res.workspace);
                          }}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            note.pinned
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={note.favorite ? 'Remove favorite' : 'Favorite note'}
                          onClick={async () => {
                            const res = await api.updateNoteMeta(note.id, {
                              favorite: !note.favorite,
                            });
                            onWorkspaceUpdated(res.workspace);
                          }}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            note.favorite
                              ? 'text-[var(--semantic-warning)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Star className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Export ${note.title} as Markdown`}
                          onClick={() =>
                            handleExportNoteMarkdown(note.title, note.subject, note.content)
                          }
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${note.title}`}
                          onClick={async () => {
                            const res = await api.deleteNote(note.id);
                            onWorkspaceUpdated(res.workspace);
                            onNotify('info', 'Note deleted.');
                          }}
                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed line-clamp-5">
                      {note.content}
                    </p>

                    <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingNoteId(note.id);
                          setNoteTitle(note.title);
                          setNoteSubject(note.subject);
                          setNoteContent(note.content);
                          setNotePreview(null);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          handleFlashcardsFromText(note.title, note.subject, note.content)
                        }
                      >
                        <Layers className="w-3.5 h-3.5" /> Turn into Flashcards
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          onLaunchQuizFromContext(note.title, note.subject, note.content)
                        }
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Quiz Me
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ========================================================
  // STUDY DOCUMENTS VIEW (WITH RETRIEVAL-GROUNDED Q&A + DOC-TO-COURSE)
  // ========================================================
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Document Intelligence & Grounded Q&amp;A
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Upload PDF, DOCX, study images (OCR), or Markdown/text notes to extract summaries, ask
          source-grounded questions with section citations, or convert documents into full AI courses.
        </p>
      </div>

      <Card className="p-6 space-y-4">
        <form onSubmit={handleAnalyzeDocument} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Document Title
              </label>
              <Input
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g., Chapter 4 Thermodynamics Lecture Notes"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Subject
              </label>
              <Input
                value={docSubject}
                onChange={(e) => setDocSubject(e.target.value)}
                placeholder="Physics"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Upload PDF, DOCX, Image (OCR), or Text (max 4 MB)
              </label>
              <label className="flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-lg bg-[var(--bg-secondary)] border border-dashed border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer">
                <Upload className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {docFileName || 'Choose PDF / DOCX / Image / TXT'}
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown,.csv,.json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {pendingBinaryFile ? (
            <div className="p-4 rounded-xl bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 flex items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-[var(--text-primary)]">
                  Ready for server-side extraction: {pendingBinaryFile.fileName}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {pendingBinaryFile.mimeType.includes('wordprocessingml')
                    ? 'DOCX text extraction'
                    : pendingBinaryFile.mimeType === 'application/pdf'
                      ? 'Multimodal PDF text extraction'
                      : 'Multimodal image OCR'}{' '}
                  · {(pendingBinaryFile.sizeBytes / 1024).toFixed(1)} KB
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setPendingBinaryFile(null);
                  setDocFileName('');
                }}
              >
                <X className="w-3.5 h-3.5" /> Remove
              </Button>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Or Paste Study Content Directly
              </label>
              <Textarea
                rows={6}
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                placeholder="Paste study material, lecture transcript, or chapter notes (at least 40 characters)..."
              />
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={analyzingDoc}>
              <Sparkles className="w-4 h-4" />
              {pendingBinaryFile ? 'Extract & Analyze File' : 'Analyze Study Document'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Analyzed Documents */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
          <Files className="w-4 h-4 text-[var(--accent-primary)]" />
          Analyzed Study Documents ({workspace.documents.length})
        </h2>

        {workspace.documents.length === 0 ? (
          <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
            No documents analyzed yet. Upload or paste material above to build AI study guides.
          </Card>
        ) : (
          <div className="space-y-4">
            {workspace.documents.map((doc) => {
              const qaOpen = activeDocQaId === doc.id;
              const history = docQaHistory[doc.id] || [];
              return (
                <Card key={doc.id} className="p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--accent-cyan)]">{doc.subject}</span>
                        <span>· {doc.fileName} ·</span>
                        <span className="font-mono tabular-nums">
                          {doc.charCount.toLocaleString()} chars
                        </span>
                        {doc.processingStatus === 'failed' && (
                          <StatusLabel tone="error" label="Processing Failed" />
                        )}
                      </div>
                      <h3 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">
                        {doc.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.deleteDocument(doc.id);
                        onWorkspaceUpdated(res.workspace);
                        onNotify('info', 'Document removed.');
                      }}
                      className="p-1.5 text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {doc.processingStatus === 'failed' && (
                    <div className="p-3.5 rounded-lg bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--semantic-error)]">
                      <span>
                        Document analysis encountered an error. You can retry with extracted text or remove and re-upload.
                      </span>
                      {doc.rawText.trim().length >= 40 && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={retryingDocId === doc.id}
                          onClick={async () => {
                            setRetryingDocId(doc.id);
                            try {
                              const res = await api.analyzeDocument({
                                title: doc.title,
                                fileName: doc.fileName,
                                subject: doc.subject,
                                rawText: doc.rawText,
                                replaceDocId: doc.id,
                              });
                              onWorkspaceUpdated(res.workspace);
                              onNotify('success', 'Re-analyzed study document successfully.');
                            } catch (err) {
                              onNotify('error', err instanceof Error ? err.message : 'Retry failed.');
                            } finally {
                              setRetryingDocId(null);
                            }
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Retry Analysis
                        </Button>
                      )}
                    </div>
                  )}

                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    {doc.summary}
                  </p>

                  <div className="grid md:grid-cols-2 gap-4 text-xs">
                    <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5">
                      <div className="font-bold text-[var(--text-primary)]">Key Concepts</div>
                      <ul className="list-disc list-inside text-[var(--text-secondary)] space-y-1">
                        {doc.keyConcepts.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5">
                      <div className="font-bold text-[var(--text-primary)]">
                        Active Recall Questions
                      </div>
                      <ul className="list-disc list-inside text-[var(--text-secondary)] space-y-1">
                        {doc.studyQuestions.map((q) => (
                          <li key={q}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={qaOpen ? 'primary' : 'secondary'}
                      onClick={() => setActiveDocQaId(qaOpen ? null : doc.id)}
                    >
                      <MessageSquareText className="w-3.5 h-3.5" />
                      {qaOpen ? 'Hide Document Q&A' : 'Chat with Document'}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          const content = [
                            `Summary:\n${doc.summary}`,
                            doc.keyConcepts.length
                              ? `\nKey Concepts:\n${doc.keyConcepts.map((c) => `- ${c}`).join('\n')}`
                              : '',
                            doc.prerequisites.length
                              ? `\nPrerequisites:\n${doc.prerequisites.map((p) => `- ${p}`).join('\n')}`
                              : '',
                            doc.studyQuestions.length
                              ? `\nActive Recall Questions:\n${doc.studyQuestions.map((q) => `- ${q}`).join('\n')}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join('\n');
                          const res = await api.createNote({
                            title: `${doc.title} — Study Guide`,
                            subject: doc.subject,
                            content,
                            tags: [doc.subject, 'document-guide'],
                          });
                          onWorkspaceUpdated(res.workspace);
                          onNotify('success', 'Saved document study guide to Notes.');
                        } catch (err) {
                          onNotify('error', err instanceof Error ? err.message : 'Unable to save note.');
                        }
                      }}
                    >
                      <NotebookPen className="w-3.5 h-3.5" /> Save as Note
                    </Button>
                    {onLaunchCourseFromDocument && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          onLaunchCourseFromDocument(
                            `${doc.title} (${doc.subject}) — covering ${doc.keyConcepts.slice(0, 4).join(', ')}`
                          )
                        }
                      >
                        <BookOpen className="w-3.5 h-3.5" /> Convert to Course
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleFlashcardsFromText(doc.title, doc.subject, doc.rawText)}
                    >
                      <Layers className="w-3.5 h-3.5" /> Generate Flashcards
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onLaunchQuizFromContext(doc.title, doc.subject, doc.rawText)}
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" /> Generate Quiz
                    </Button>
                  </div>

                  {/* Retrieval-Grounded Document Q&A Panel */}
                  {qaOpen && (
                    <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3">
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        Retrieval-Grounded Q&amp;A (answers cite specific document sections)
                      </div>
                      {history.length > 0 && (
                        <div className="space-y-3 max-h-64 overflow-y-auto">
                          {history.map((item, idx) => (
                            <div
                              key={idx}
                              className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-1.5 text-xs"
                            >
                              <div className="font-semibold text-[var(--text-primary)]">
                                Q: {item.question}
                              </div>
                              <p className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                                {item.answer}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <StatusLabel
                                  tone={item.groundedInDocument ? 'success' : 'warning'}
                                  label={
                                    item.groundedInDocument
                                      ? `Grounded · Sections ${item.citedSections.join(', ') || '1'}`
                                      : 'Not covered in uploaded sections'
                                  }
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <form
                        onSubmit={(e) => void handleAskDocument(doc.id, e)}
                        className="flex gap-2"
                      >
                        <Input
                          value={docQuestion}
                          onChange={(e) => setDocQuestion(e.target.value)}
                          placeholder="Ask a question grounded strictly in this document..."
                        />
                        <Button
                          type="submit"
                          size="sm"
                          variant="primary"
                          loading={askingDoc}
                          disabled={docQuestion.trim().length < 3}
                        >
                          <Send className="w-3.5 h-3.5" />
                        </Button>
                      </form>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
