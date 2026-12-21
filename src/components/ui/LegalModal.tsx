import React from 'react';
import { Modal } from './Primitives';

export type LegalDocType = 'privacy' | 'terms' | 'ai_disclaimer';

interface LegalModalProps {
  doc: LegalDocType | null;
  onClose: () => void;
}

export function LegalModal({ doc, onClose }: LegalModalProps) {
  const title =
    doc === 'privacy'
      ? 'EduNova Privacy Policy'
      : doc === 'terms'
        ? 'EduNova Terms of Service'
        : 'AI Educational Accuracy & Beta Disclaimer';

  return (
    <Modal open={doc !== null} onClose={onClose} title={title}>
      <div className="space-y-3.5 text-sm text-[var(--text-secondary)] leading-relaxed max-h-[65vh] overflow-y-auto pr-1">
        {doc === 'privacy' && (
          <>
            <p>
              <strong className="text-[var(--text-primary)]">Strict Per-Account Data Isolation:</strong>{' '}
              Every learner’s profile, adaptive mastery scores, generated courses, quiz history,
              flashcards, notes, and uploaded study documents are strictly partitioned under your
              authenticated user ID. No other user can read or modify your workspace.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Cloud Storage &amp; Security:</strong>{' '}
              Workspace records sync to Firebase Firestore under owner-only security rules.
              Server-side AI requests protect API credentials and never expose private keys to the
              browser. Session cookies are HttpOnly and protected against cross-site forgery.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Your Data Rights:</strong> You may
              export a complete checksum-verified backup of your learning data (JSON) or download
              PDF progress reports at any time from Settings, and you can permanently delete your
              account and all associated cloud records with one action.
            </p>
          </>
        )}

        {doc === 'terms' && (
          <>
            <p>
              <strong className="text-[var(--text-primary)]">Educational Purpose:</strong> EduNova
              is an interactive AI learning platform built to help students understand concepts
              step-by-step, practice actively, and track genuine mastery across subjects.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Open Curricula Attribution:</strong>{' '}
              Curated external pathways reference openly licensed educational publishers (such as
              OpenStax CC BY 4.0 and MIT OpenCourseWare) with transparent source attribution.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Acceptable Use &amp; Fair Quotas:</strong>{' '}
              Learners agree not to upload malicious files, attempt unauthorized access to other
              accounts, or abuse automated AI endpoints. Daily and monthly AI usage quotas keep
              response times reliable for every student.
            </p>
          </>
        )}

        {doc === 'ai_disclaimer' && (
          <>
            <p>
              <strong className="text-[var(--text-primary)]">Verify Critical Material:</strong>{' '}
              EduNova’s AI Teacher, Course Generator, and Document Q&amp;A use structured
              pedagogical prompts and automated quality checks, but generative AI can occasionally
              make arithmetic, citation, or domain errors.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Exam &amp; Professional Guidance:</strong>{' '}
              Always cross-check important formulas, historical dates, medical/legal facts, and
              official exam syllabi against authoritative textbooks or your instructor.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">Controlled Beta Notice:</strong> If you
              spot an inaccurate lesson explanation or quiz question, use the in-lesson Report button
              or submit a ticket in Help &amp; Support so it can be logged and improved.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
