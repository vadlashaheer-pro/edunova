import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  HelpCircle,
  MessageSquarePlus,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { SupportTicket, UserPublic, UserWorkspaceData } from '../../../shared/types';
import { api } from '../../lib/api';
import { LegalModal, type LegalDocType } from '../ui/LegalModal';
import { Button, Card, Input, Select, StatusLabel, Textarea } from '../ui/Primitives';

interface HelpSupportViewProps {
  user: UserPublic;
  workspace: UserWorkspaceData;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const FAQS: { id: string; category: string; question: string; answer: string }[] = [
  {
    id: 'faq_mastery',
    category: 'Mastery & Progress',
    question: 'How does EduNova calculate my 6-state Topic Mastery?',
    answer:
      'EduNova never marks a topic as Mastered from merely opening or completing a lesson. Opening a lesson moves an unassessed topic from Not Started to Learning. Moving to Developing, Proficient, or Mastered requires verified evidence from diagnostic quizzes, adaptive assessments, or interactive AI Teacher check questions (Mastered requires 85%+ accuracy across multiple checks). Topics not reviewed for 14+ days automatically transition to Needs Revision.',
  },
  {
    id: 'faq_teacher',
    category: 'AI Teacher & Courses',
    question: 'How is the Interactive AI Teacher different from standard reading lessons?',
    answer:
      'Inside any lesson, Interactive Teacher Mode guides you one focused concept step at a time—checking prior knowledge, drawing structured visual diagrams, giving worked examples, and asking you a comprehension question before moving on. You can interrupt at any time with your own question or use live controls like "Explain Differently", "Give a Hint", or "Challenge Me".',
  },
  {
    id: 'faq_documents',
    category: 'Documents & OCR',
    question: 'What file types can I upload to Document Intelligence?',
    answer:
      'You can upload PDF documents, Microsoft Word (.docx) files, study images (.png, .jpg, .webp) for AI OCR transcription, as well as Markdown, TXT, CSV, and JSON notes up to 4 MB. Once extracted, you can run source-grounded Q&A with section citations or convert your document directly into flashcards, quizzes, or a full course.',
  },
  {
    id: 'faq_custom_subjects',
    category: 'Subjects & Curriculum',
    question: 'Can I add subjects that are not in the default catalog?',
    answer:
      'Yes. Open Courses → My Subjects and add any academic, technical, exam, or hobby subject. EduNova analyses its pedagogy, maps prerequisite foundations, structures 6–8 progressive topics calibrated to your class/grade, and lets you generate targeted courses and adaptive quizzes for it.',
  },
  {
    id: 'faq_privacy',
    category: 'Privacy & Account',
    question: 'How is my learning data stored and can I export or delete it?',
    answer:
      'Your courses, notes, quizzes, flashcards, and progress reports are strictly isolated to your authenticated account with HttpOnly session cookies and server-side AI keys. You can export your complete learning record as JSON or download PDF progress reports at any time, and you can permanently erase your account and all stored data from Settings.',
  },
  {
    id: 'faq_quotas',
    category: 'AI Usage & Speed',
    question: 'Why are there daily and monthly AI quotas, and where can I view them?',
    answer:
      'Fair daily and monthly AI quotas keep tutoring fast, responsive, and reliable for every learner. You can inspect your real-time daily (UTC) and monthly usage meters in Settings under Server-Side AI Usage & Quotas.',
  },
];

export function HelpSupportView({
  user,
  workspace,
  onWorkspaceUpdated,
  onNotify,
}: HelpSupportViewProps) {
  const [faqQuery, setFaqQuery] = useState('');
  const [category, setCategory] = useState<SupportTicket['category']>('question');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);

  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return FAQS;
    return FAQS.filter(
      (f) =>
        f.question.toLowerCase().includes(q) ||
        f.answer.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q)
    );
  }, [faqQuery]);

  const tickets = workspace.supportTickets || [];

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    if (subject.trim().length < 3 || message.trim().length < 10) {
      onNotify(
        'error',
        'Please provide a subject (3+ characters) and details (10+ characters).'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createSupportTicket({
        category,
        subject: subject.trim(),
        message: message.trim(),
      });
      onWorkspaceUpdated(res.workspace);
      setSubject('');
      setMessage('');
      onNotify('success', 'Your support ticket has been recorded.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Help &amp; Support Centre
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Search guides on EduNova’s adaptive learning engine, review privacy &amp; mastery
          transparency, or submit a bug report or feedback ticket.
        </p>
      </div>

      {/* Searchable FAQs */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[var(--accent-primary)]" />
            Frequently Asked Questions
          </h2>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={faqQuery}
              onChange={(e) => setFaqQuery(e.target.value)}
              placeholder="Search help articles..."
              className="pl-9 text-xs"
            />
          </div>
        </div>

        {filteredFaqs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-4 text-center">
            No help articles matched &ldquo;{faqQuery.trim()}&rdquo;. Submit a question below.
          </p>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {filteredFaqs.map((faq) => (
              <div
                key={faq.id}
                className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2"
              >
                <div className="text-[11px] font-semibold text-[var(--accent-cyan)]">
                  {faq.category}
                </div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">{faq.question}</h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Transparency: Privacy, Safety & Assessment Integrity */}
      <div className="grid md:grid-cols-2 gap-5">
        <Card className="p-5 space-y-2.5">
          <div className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)]" />
            Student Privacy &amp; Data Isolation
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Signed in as <strong className="text-[var(--text-primary)]">{user.email}</strong>.
            Every course, note, quiz attempt, and uploaded document is scoped strictly to your
            account. AI requests are routed server-side so credentials are never exposed in the
            browser.
          </p>
        </Card>
        <Card className="p-5 space-y-2.5">
          <div className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent-cyan)]" />
            Honest Progress &amp; Quality Verification
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Every AI-generated course runs through an automated pre-publish Curriculum Quality
            Gate checking objectives, prerequisites, non-duplicated lessons, and progressive
            difficulty before appearing in your workspace.
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-xs">
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('ai_disclaimer')}
              className="font-semibold text-[var(--accent-cyan)] hover:underline cursor-pointer"
            >
              AI Accuracy Disclaimer
            </button>
          </div>
        </Card>
      </div>

      {/* Contact Support / Bug Report / Feedback Form + History */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-6 p-6 space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-[var(--accent-primary)]" />
            Submit Support Ticket, Bug Report, or Feedback
          </h2>
          <form onSubmit={handleSubmitTicket} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Category
              </label>
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportTicket['category'])}
              >
                <option value="question">General Question</option>
                <option value="bug">Report a Bug</option>
                <option value="feedback">Product Feedback / Feature Idea</option>
                <option value="content">Report Course or Quiz Content Issue</option>
                <option value="account">Account &amp; Privacy Help</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Subject
              </label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your question or issue"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Details
              </label>
              <Textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what happened, what you expected, or how we can help..."
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={submitting}>
                <Send className="w-3.5 h-3.5" />
                Submit Ticket
              </Button>
            </div>
          </form>
        </Card>

        <Card className="lg:col-span-6 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Your Submitted Tickets ({tickets.length})
            </h2>
          </div>
          {tickets.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-[var(--text-muted)] mx-auto" />
              <p className="text-xs text-[var(--text-muted)]">
                No support tickets or bug reports submitted yet.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[380px] overflow-y-auto">
              {tickets.map((t) => (
                <div
                  key={t.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--text-primary)]">{t.subject}</span>
                    <StatusLabel
                      tone={t.status === 'resolved' ? 'success' : 'info'}
                      label={t.status === 'resolved' ? 'Resolved' : 'Received'}
                    />
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{t.message}</p>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] uppercase">
                    {t.category} · {new Date(t.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
