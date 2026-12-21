import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Plus,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  AssessmentEvaluation,
  AssessmentQuestion,
  EducationBackground,
  UserPublic,
  UserWorkspaceData,
} from '../../shared/types';
import { api } from '../lib/api';
import { Button, Card, EduNovaLogo, Input, Select, StatusLabel, Textarea } from '../components/ui/Primitives';

interface OnboardingPageProps {
  user: UserPublic;
  onProfileUpdated: (user: UserPublic) => void;
  onComplete: (user: UserPublic, workspace: UserWorkspaceData) => void;
}

const INTEREST_OPTIONS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Computer Science',
  'Programming',
  'History',
  'Geography',
  'Literature',
  'Languages',
  'Economics',
  'Business',
  'Design',
  'Music Theory',
  'Astronomy',
  'Philosophy',
];

const GOAL_OPTIONS = [
  'Improve school performance',
  'Prepare for examinations',
  'Understand difficult subjects',
  'Learn a completely new subject',
  'Develop professional skills',
  'Learn programming',
  'Explore advanced science',
  'Study out of curiosity',
  'Build projects',
  'Prepare for higher education',
];

const DAILY_TIME_OPTIONS = [
  { minutes: 15, label: '15 minutes / day', desc: 'Quick daily concept momentum' },
  { minutes: 30, label: '30 minutes / day', desc: 'Steady structured progression' },
  { minutes: 45, label: '45 minutes / day', desc: 'Lesson + active practice each day' },
  { minutes: 60, label: '60 minutes / day', desc: 'Deep focus across subjects' },
  { minutes: 90, label: '90 minutes / day', desc: 'Accelerated mastery pace' },
  { minutes: 120, label: 'More than 90 minutes', desc: 'Intensive exam or project sprint' },
];

const TOTAL_ASSESSMENT_QUESTIONS = 5;

export function OnboardingPage({ user, onProfileUpdated, onComplete }: OnboardingPageProps) {
  const [step, setStep] = useState<number>(1);

  // Profile fields
  const [fullName, setFullName] = useState(user.profile.fullName || user.fullName);
  const [ageRange, setAgeRange] = useState(user.profile.ageRange || '18–24');
  const [country, setCountry] = useState(user.profile.country || '');
  const [preferredLanguage, setPreferredLanguage] = useState(user.profile.preferredLanguage || 'English');
  const [classOrGrade, setClassOrGrade] = useState(
    user.profile.classOrGrade || user.profile.currentStageLabel || ''
  );
  const [institutionType, setInstitutionType] = useState<
    'school' | 'college' | 'university' | 'independent' | 'professional'
  >(user.profile.institutionType || 'school');
  const [educationSystem, setEducationSystem] = useState(user.profile.educationSystem || '');
  const [educationBackground, setEducationBackground] = useState<EducationBackground>(
    user.profile.educationBackground || 'self_learner'
  );
  const [currentStageLabel, setCurrentStageLabel] = useState(user.profile.currentStageLabel || '');
  const [examGoalInput, setExamGoalInput] = useState((user.profile.examGoals || []).join(', '));
  const [interests, setInterests] = useState<string[]>(
    user.profile.interests.length > 0 ? user.profile.interests : ['Physics', 'Programming']
  );
  const [customInterest, setCustomInterest] = useState('');
  const [goals, setGoals] = useState<string[]>(
    user.profile.goals.length > 0 ? user.profile.goals : ['Understand difficult subjects']
  );
  const [dailyMinutes, setDailyMinutes] = useState<number>(user.profile.dailyMinutes || 30);
  const [customScheduleNote, setCustomScheduleNote] = useState(user.profile.customScheduleNote || '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draftKey = `edunova_onboarding_draft_${user.id}`;
  const savedDraft = (() => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  // Adaptive Assessment state (restored if learner refreshes mid-diagnostic)
  const [assessmentHistory, setAssessmentHistory] = useState<
    { topic: string; subject: string; difficulty: number; isCorrect: boolean }[]
  >(() => (Array.isArray(savedDraft?.assessmentHistory) ? savedDraft.assessmentHistory : []));
  const [currentQuestion, setCurrentQuestion] = useState<AssessmentQuestion | null>(
    () => (savedDraft?.currentQuestion as AssessmentQuestion | null) || null
  );
  const [studentAnswer, setStudentAnswer] = useState<string>(() =>
    typeof savedDraft?.studentAnswer === 'string' ? savedDraft.studentAnswer : ''
  );
  const [showHint, setShowHint] = useState(false);
  const [evaluation, setEvaluation] = useState<AssessmentEvaluation | null>(null);
  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [evaluating, setEvaluating] = useState(false);

  React.useEffect(() => {
    if (savedDraft?.step && typeof savedDraft.step === 'number' && savedDraft.step >= 1 && savedDraft.step <= 6) {
      setStep(savedDraft.step);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    try {
      if (step >= 7) {
        window.localStorage.removeItem(draftKey);
        return;
      }
      window.localStorage.setItem(
        draftKey,
        JSON.stringify({
          step,
          assessmentHistory,
          currentQuestion,
          studentAnswer,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [draftKey, step, assessmentHistory, currentQuestion, studentAnswer]);

  const stepsMeta = [
    'Welcome',
    'Background',
    'Interests',
    'Goals',
    'Availability',
    'Adaptive Assessment',
    'Knowledge Profile',
  ];

  function toggleListItem(list: string[], setList: (v: string[]) => void, item: string) {
    if (list.includes(item)) {
      setList(list.filter((i) => i !== item));
    } else {
      setList([...list, item]);
    }
  }

  function handleAddCustomInterest() {
    const clean = customInterest.trim();
    if (!clean) return;
    if (!interests.includes(clean)) {
      setInterests([...interests, clean]);
    }
    setCustomInterest('');
  }

  async function saveProfileDraft() {
    setSaving(true);
    setError(null);
    const parsedExamGoals = examGoalInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8);
    try {
      const res = await api.updateProfile({
        fullName,
        ageRange,
        country,
        preferredLanguage,
        classOrGrade: classOrGrade.trim() || currentStageLabel.trim(),
        institutionType,
        educationSystem,
        educationBackground,
        currentStageLabel: classOrGrade.trim() || currentStageLabel.trim(),
        studiedSubjects: interests,
        examGoals: parsedExamGoals,
        interests,
        goals,
        dailyMinutes,
        customScheduleNote,
      });
      onProfileUpdated(res.user);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function fetchNextQuestion(
    nextHistory: { topic: string; subject: string; difficulty: number; isCorrect: boolean }[]
  ) {
    setLoadingQuestion(true);
    setError(null);
    setEvaluation(null);
    setStudentAnswer('');
    setShowHint(false);
    try {
      const res = await api.nextAssessmentQuestion(nextHistory);
      setCurrentQuestion(res.question);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load next assessment question.');
    } finally {
      setLoadingQuestion(false);
    }
  }

  async function handleStartAssessment() {
    const ok = await saveProfileDraft();
    if (!ok) return;
    setStep(6);
    await fetchNextQuestion([]);
  }

  async function handleSubmitAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!currentQuestion || !studentAnswer.trim() || evaluating) return;
    setEvaluating(true);
    setError(null);
    const submissionId = `assess_${currentQuestion.id}_${assessmentHistory.length}`;
    try {
      const res = await api.evaluateAssessment(
        currentQuestion,
        studentAnswer.trim(),
        submissionId
      );
      setEvaluation(res.evaluation);
      onProfileUpdated(res.user);
      setAssessmentHistory((prev) => [
        ...prev,
        {
          topic: currentQuestion.topic,
          subject: currentQuestion.subject,
          difficulty: currentQuestion.difficulty,
          isCorrect: res.evaluation.isCorrect,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not evaluate response.');
    } finally {
      setEvaluating(false);
    }
  }

  async function handleFinishAssessment() {
    setSaving(true);
    setError(null);
    try {
      const res = await api.completeAssessment();
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      onProfileUpdated(res.user);
      setStep(7);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to finalize profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleEnterDashboard() {
    setSaving(true);
    try {
      const res = await api.completeAssessment();
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      onComplete(res.user, res.workspace);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open workspace.');
    } finally {
      setSaving(false);
    }
  }

  const progressPercent = Math.round((step / stepsMeta.length) * 100);

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col">
      {/* Top Progress Header */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <EduNovaLogo size="sm" />
          <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">{stepsMeta[step - 1]}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Step {step} of {stepsMeta.length}
            </span>
          </div>
        </div>
        <div className="h-1 bg-[var(--border-subtle)]">
          <div
            className="h-full edunova-gradient transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10">
        {error && (
          <div className="mb-6 p-4 rounded-lg bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 text-sm text-[var(--semantic-error)]">
            {error}
          </div>
        )}

        {/* STEP 1: Welcome */}
        {step === 1 && (
          <Card className="p-8 sm:p-10 space-y-6">
            <div className="w-11 h-11 rounded-xl edunova-gradient text-white inline-flex items-center justify-center">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                Welcome to EduNova. Let’s understand how you learn.
              </h1>
              <p className="mt-3 text-base text-[var(--text-secondary)] leading-relaxed max-w-2xl">
                We’ll build your personalised Learner Knowledge Profile in a few minutes. Instead of
                boxing you into an arbitrary “beginner” or “advanced” label, EduNova combines your
                goals, interests, and a brief adaptive check to map what you already know and which
                prerequisites to unlock next.
              </p>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 pt-2">
              {[
                ['No artificial ceilings', 'Explore any subject beyond your current class or career stage.'],
                ['Evidence-based mapping', 'Distinguishes measured topic mastery from topics not yet assessed.'],
                ['Continuously updated', 'Your profile adapts automatically as you learn and practise.'],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]"
                >
                  <div className="text-sm font-bold text-[var(--text-primary)]">{title}</div>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>

            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={handleEnterDashboard}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Skip for now and explore workspace
              </button>
              <Button variant="primary" size="lg" onClick={() => setStep(2)}>
                Begin Setup
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </Card>
        )}

        {/* STEP 2: Basic Student Information */}
        {step === 2 && (
          <Card className="p-8 space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                Tell us a bit about your background
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                This establishes helpful context for explanations and examples—never a limit on
                what you can study.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Full Name
                </label>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Age Range
                </label>
                <Select value={ageRange} onChange={(e) => setAgeRange(e.target.value)}>
                  <option value="Under 14">Under 14</option>
                  <option value="14–17">14–17</option>
                  <option value="18–24">18–24</option>
                  <option value="25–34">25–34</option>
                  <option value="35–49">35–49</option>
                  <option value="50+">50+</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Country
                </label>
                <Input
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="e.g., India, United States, Germany"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Preferred Language
                </label>
                <Input
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  placeholder="English"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Institution Type
                </label>
                <Select
                  value={institutionType}
                  onChange={(e) =>
                    setInstitutionType(
                      e.target.value as 'school' | 'college' | 'university' | 'independent' | 'professional'
                    )
                  }
                >
                  <option value="school">School (Primary / Middle / High)</option>
                  <option value="college">College / Sixth Form</option>
                  <option value="university">University / Degree Program</option>
                  <option value="independent">Independent Self-Learner</option>
                  <option value="professional">Working Professional</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Learner Archetype & Educational Context
                </label>
                <Select
                  value={educationBackground}
                  onChange={(e) => setEducationBackground(e.target.value as EducationBackground)}
                >
                  <option value="elementary_school">Primary / Elementary School Student</option>
                  <option value="middle_school">Middle School Student</option>
                  <option value="high_school">High School Student</option>
                  <option value="undergraduate">College / Undergraduate Student</option>
                  <option value="graduate">Graduate Student</option>
                  <option value="researcher">Academic / Independent Researcher</option>
                  <option value="teacher_educator">Teacher / Educator / Curriculum Designer</option>
                  <option value="certification_candidate">Competitive Exam / Certification Candidate</option>
                  <option value="skill_builder">Technical / Career Skill Builder</option>
                  <option value="language_learner">Language & Communication Learner</option>
                  <option value="professional">Working Professional</option>
                  <option value="self_learner">Independent / Self-Directed Learner</option>
                  <option value="lifelong_learner">Lifelong / Curiosity-Driven Learner</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Current Class, Grade, or Year
                </label>
                <Input
                  value={classOrGrade}
                  onChange={(e) => {
                    setClassOrGrade(e.target.value);
                    setCurrentStageLabel(e.target.value);
                  }}
                  placeholder="e.g., Class 9, Grade 11, B.Tech Year 2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Education System / Curriculum
                </label>
                <Input
                  value={educationSystem}
                  onChange={(e) => setEducationSystem(e.target.value)}
                  placeholder="e.g., CBSE, ICSE, IB, GCSE, AP, SAT, University STEM"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Exam or Certification Goals (Optional, comma-separated)
                </label>
                <Input
                  value={examGoalInput}
                  onChange={(e) => setExamGoalInput(e.target.value)}
                  placeholder="e.g., Board Exams, JEE Main, SAT, AP Calculus, AWS Certified"
                />
              </div>
            </div>

            <div className="pt-4 flex items-center justify-between border-t border-[var(--border-subtle)]">
              <Button variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeft className="w-4 h-4" /> Back
              </Button>
              <Button variant="primary" onClick={() => setStep(3)}>
                Continue <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </Card>
        )}

        {/* STEP 3: Learning Interests */}
        {step === 3 && (
          <Card className="p-8 space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                What subjects spark your curiosity?
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                Select one or more subjects, or add your own custom interest below.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {Array.from(new Set([...INTEREST_OPTIONS, ...interests])).map((subj) => {
                const selected = interests.includes(subj);
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => toggleListItem(interests, setInterests, subj)}
                    className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors cursor-pointer inline-flex items-center gap-2 ${
                      selected
                        ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    <span>{subj}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2.5 max-w-md">
              <Input
                value={customInterest}
                onChange={(e) => setCustomInterest(e.target.value)}
                placeholder="Add a custom topic (e.g., Quantum Computing)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomInterest();
                  }
                }}
              />
              <Button variant="secondary" onClick={handleAddCustomInterest}>
                <Plus className="w-4 h-4" /> Add
              </Button>
            </div>

            <div className="pt-4 flex items-center justify-between border-t border-[var(--border-subtle)]">
              <Button variant="ghost" onClick={() => setStep(2)}>
                <ArrowLeft className="w-4 h-4" /> Back
              </Button>
              <Button variant="primary" disabled={interests.length === 0} onClick={() => setStep(4)}>
                Continue ({interests.length} selected) <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </Card>
        )}

        {/* STEP 4: Learning Goals */}
        {step === 4 && (
          <Card className="p-8 space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                What would you like to achieve with EduNova?
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                Choose all goals that apply so course sequencing and study plans match your aims.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {GOAL_OPTIONS.map((goal) => {
                const selected = goals.includes(goal);
                return (
                  <button
                    key={goal}
                    type="button"
                    onClick={() => toggleListItem(goals, setGoals, goal)}
                    className={`p-3.5 rounded-lg border text-left text-sm font-medium transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{goal}</span>
                    {selected && <Check className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="pt-4 flex items-center justify-between border-t border-[var(--border-subtle)]">
              <Button variant="ghost" onClick={() => setStep(3)}>
                <ArrowLeft className="w-4 h-4" /> Back
              </Button>
              <Button variant="primary" disabled={goals.length === 0} onClick={() => setStep(5)}>
                Continue <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </Card>
        )}

        {/* STEP 5: Daily Availability */}
        {step === 5 && (
          <Card className="p-8 space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                How much time can you realistically dedicate each day?
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                Used purely for pacing your study planner and lesson chunks—never to judge your
                ability.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {DAILY_TIME_OPTIONS.map((opt) => {
                const selected = dailyMinutes === opt.minutes;
                return (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => setDailyMinutes(opt.minutes)}
                    className={`p-4 rounded-lg border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="text-sm font-bold text-[var(--text-primary)]">{opt.label}</div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Custom Schedule Note (Optional)
              </label>
              <Input
                value={customScheduleNote}
                onChange={(e) => setCustomScheduleNote(e.target.value)}
                placeholder="e.g., Weekends 2 hours, weekdays 25 min before dinner"
              />
            </div>

            <div className="pt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)]">
              <Button variant="ghost" onClick={() => setStep(4)}>
                <ArrowLeft className="w-4 h-4" /> Back
              </Button>
              <div className="flex items-center gap-3">
                <Button variant="outline" loading={saving} onClick={handleFinishAssessment}>
                  Skip Assessment
                </Button>
                <Button variant="primary" loading={saving} onClick={handleStartAssessment}>
                  <Sparkles className="w-4 h-4" />
                  Start Adaptive Check ({TOTAL_ASSESSMENT_QUESTIONS} Questions)
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* STEP 6: Live Adaptive Knowledge Assessment */}
        {step === 6 && (
          <Card className="p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)]">
                  Adaptive Knowledge Check
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Questions adjust up or down based on each response to measure topic-level
                  understanding accurately.
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                Question {Math.min(assessmentHistory.length + (evaluation ? 0 : 1), TOTAL_ASSESSMENT_QUESTIONS)} of{' '}
                {TOTAL_ASSESSMENT_QUESTIONS}
              </div>
            </div>

            {loadingQuestion ? (
              <div className="py-12 space-y-3 text-center">
                <div className="text-sm font-medium text-[var(--accent-primary)]">
                  Selecting the next calibrated diagnostic question with Gemini...
                </div>
                <div className="max-w-md mx-auto h-3 rounded bg-[var(--bg-elevated)] animate-pulse" />
                <div className="max-w-sm mx-auto h-3 rounded bg-[var(--bg-elevated)] animate-pulse" />
              </div>
            ) : currentQuestion ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--accent-cyan)]">
                    {currentQuestion.subject}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{currentQuestion.topic}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[var(--accent-primary)]">
                    Stage {currentQuestion.difficulty}/7
                    {currentQuestion.stageLabel ? ` (${currentQuestion.stageLabel})` : ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{currentQuestion.type.replace(/_/g, ' ')}</span>
                </div>

                <div className="text-base sm:text-lg font-semibold text-[var(--text-primary)] leading-relaxed">
                  {currentQuestion.prompt}
                </div>

                {currentQuestion.codeSnippet && (
                  <pre className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] overflow-x-auto">
                    <code>{currentQuestion.codeSnippet}</code>
                  </pre>
                )}

                {currentQuestion.hint && !evaluation && (
                  <div>
                    {showHint ? (
                      <div className="p-3 rounded-lg bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--accent-primary)]">Hint: </span>
                        {currentQuestion.hint}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowHint(true)}
                        className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Need a hint?
                      </button>
                    )}
                  </div>
                )}

                <form onSubmit={handleSubmitAnswer} className="space-y-4">
                  {currentQuestion.options && currentQuestion.options.length > 0 ? (
                    <div className="space-y-2.5">
                      {currentQuestion.type === 'multi_select' && (
                        <p className="text-xs text-[var(--text-muted)]">
                          Select all options that apply.
                        </p>
                      )}
                      {currentQuestion.options.map((opt) => {
                        const selectedList = studentAnswer
                          ? studentAnswer.split(' | ').filter(Boolean)
                          : [];
                        const selected =
                          currentQuestion.type === 'multi_select'
                            ? selectedList.includes(opt)
                            : studentAnswer === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={evaluation !== null}
                            onClick={() => {
                              if (currentQuestion.type === 'multi_select') {
                                const next = selected
                                  ? selectedList.filter((i) => i !== opt)
                                  : [...selectedList, opt];
                                setStudentAnswer(next.join(' | '));
                              } else {
                                setStudentAnswer(opt);
                              }
                            }}
                            className={`w-full p-3.5 rounded-lg border text-left text-sm transition-colors cursor-pointer disabled:cursor-default flex items-center justify-between gap-3 ${
                              selected
                                ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-medium'
                                : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span>{opt}</span>
                            {selected && <Check className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Textarea
                      rows={3}
                      disabled={evaluation !== null}
                      value={studentAnswer}
                      onChange={(e) => setStudentAnswer(e.target.value)}
                      placeholder="Write your reasoning, calculation, or code answer..."
                    />
                  )}

                  {!evaluation && (
                    <div className="flex items-center justify-between pt-2">
                      <Button variant="ghost" size="sm" onClick={handleFinishAssessment}>
                        Finish Early & Save Evidence
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        loading={evaluating}
                        disabled={!studentAnswer.trim()}
                      >
                        Submit Answer
                      </Button>
                    </div>
                  )}
                </form>

                {evaluation && (
                  <div className="p-5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2 font-bold text-sm">
                        {evaluation.isCorrect ? (
                          <>
                            <CheckCircle2 className="w-5 h-5 text-[var(--semantic-success)]" />
                            <span className="text-[var(--semantic-success)]">
                              Solid Understanding ({evaluation.score}%)
                            </span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-5 h-5 text-[var(--semantic-warning)]" />
                            <span className="text-[var(--semantic-warning)]">
                              Diagnostic Opportunity ({evaluation.score}%)
                            </span>
                          </>
                        )}
                      </div>
                      <span className="text-xs text-[var(--text-muted)]">
                        {evaluation.nextDifficultyDelta > 0
                          ? 'Stepping difficulty up next'
                          : 'Checking prerequisite foundation next'}
                      </span>
                    </div>

                    <div className="text-sm text-[var(--text-primary)]">
                      <span className="font-semibold">Reference Answer: </span>
                      {evaluation.correctAnswer}
                    </div>

                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {evaluation.reasoning}
                    </p>

                    {evaluation.misconception && (
                      <div className="text-xs text-[var(--semantic-warning)]">
                        <span className="font-semibold">Potential misconception: </span>
                        {evaluation.misconception}
                      </div>
                    )}

                    <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">Example: </span>
                      {evaluation.example}
                    </div>

                    <div className="text-xs text-[var(--text-muted)]">
                      <span className="font-semibold text-[var(--text-secondary)]">Next step: </span>
                      {evaluation.recommendedPractice}
                    </div>

                    <div className="pt-3 flex justify-end">
                      {assessmentHistory.length >= TOTAL_ASSESSMENT_QUESTIONS ? (
                        <Button variant="primary" loading={saving} onClick={handleFinishAssessment}>
                          View My Knowledge Profile
                          <ArrowRight className="w-4 h-4" />
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          onClick={() => fetchNextQuestion(assessmentHistory)}
                        >
                          Next Adaptive Question
                          <ArrowRight className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center space-y-4">
                <p className="text-sm text-[var(--text-secondary)]">
                  Unable to load the question automatically.
                </p>
                <div className="flex justify-center gap-3">
                  <Button variant="secondary" onClick={() => fetchNextQuestion(assessmentHistory)}>
                    Retry Question
                  </Button>
                  <Button variant="primary" onClick={handleFinishAssessment}>
                    Continue to Profile Summary
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )}

        {/* STEP 7: Personalised Learning Profile Summary */}
        {step === 7 && (
          <Card className="p-8 space-y-6">
            <div>
              <p className="text-xs font-semibold text-[var(--accent-cyan)]">
                Onboarding Complete
              </p>
              <h2 className="mt-1 text-2xl font-bold text-[var(--text-primary)]">
                Your Personalised Knowledge Profile
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">
                {user.profile.knowledgeProfile.summary ||
                  'Your initial profile is ready. Topic mastery updates continuously as you study.'}
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5 text-xs">
                <div className="font-bold text-sm text-[var(--text-primary)]">Learner Context</div>
                <div className="text-[var(--text-secondary)]">
                  Name: <span className="text-[var(--text-primary)]">{user.profile.fullName}</span>
                </div>
                <div className="text-[var(--text-secondary)]">
                  Focus: <span className="text-[var(--text-primary)]">{user.profile.interests.join(', ')}</span>
                </div>
                <div className="text-[var(--text-secondary)]">
                  Daily Budget:{' '}
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {user.profile.dailyMinutes} min/day
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-1.5 text-xs">
                <div className="font-bold text-sm text-[var(--text-primary)]">
                  Recommended Starting Paths
                </div>
                <ul className="space-y-1 text-[var(--text-secondary)]">
                  {(user.profile.knowledgeProfile.recommendedPaths.length > 0
                    ? user.profile.knowledgeProfile.recommendedPaths
                    : user.profile.interests.slice(0, 3).map((s) => `Structured ${s} Pathway`)
                  ).map((p) => (
                    <li key={p}>• {p}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Topic-Level Evidence
              </h3>
              {user.profile.knowledgeProfile.topicMastery.length > 0 ? (
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg overflow-hidden">
                  {user.profile.knowledgeProfile.topicMastery.map((item) => (
                    <div
                      key={`${item.subject}-${item.topic}`}
                      className="px-4 py-3 bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-3 text-sm"
                    >
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{item.topic}</div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {item.subject} · {item.source === 'measured' ? 'Measured' : 'Estimated'} ({item.evidenceCount}{' '}
                          check{item.evidenceCount === 1 ? '' : 's'})
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusLabel
                          tone={
                            item.status === 'mastered' || item.status === 'proficient' || item.status === 'strong'
                              ? 'success'
                              : item.status === 'developing' || item.status === 'learning'
                                ? 'info'
                                : 'warning'
                          }
                          label={
                            item.status === 'mastered'
                              ? 'Mastered'
                              : item.status === 'proficient' || item.status === 'strong'
                                ? 'Proficient'
                                : item.status === 'developing'
                                  ? 'Developing'
                                  : item.status === 'learning'
                                    ? 'Learning'
                                    : 'Needs Revision'
                          }
                        />
                        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                          {item.score}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  No topics have been assessed yet — all subjects are marked “Not yet assessed” until
                  you complete a diagnostic check or quiz.
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <Button variant="outline" onClick={() => setStep(2)}>
                Review Profile Details
              </Button>
              <Button variant="primary" size="lg" loading={saving} onClick={handleEnterDashboard}>
                Enter My Learning Workspace
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </Card>
        )}
      </main>
    </div>
  );
}
