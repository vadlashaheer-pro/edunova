import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  Play,
  Route,
  Search,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  Course,
  CourseGenerationJob,
  CuratedCatalogCourse,
  CustomSubject,
  UserPublic,
  UserWorkspaceData,
} from '../../../shared/types';
import { api } from '../../lib/api';
import {
  deleteCustomSubjectFromFirestore,
  syncCustomSubjectToFirestore,
} from '../../lib/firebase';
import { Button, Card, Input, Modal, Select, StatusLabel, Textarea } from '../ui/Primitives';
import { getCourseProgress } from './DashboardView';

interface CoursesStudioViewProps {
  user: UserPublic;
  workspace: UserWorkspaceData;
  initialSubTab?: 'my_courses' | 'subjects' | 'explore' | 'paths';
  prefillTopic?: string;
  onClearPrefill?: () => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onOpenCourse: (courseId: string, lessonId?: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const EXAMPLE_PROMPTS = [
  'Complete physics',
  'Python programming',
  'Advanced mathematics',
  'Human anatomy',
  'Machine learning',
  'Astronomy',
  'World history',
];

const ACTIVE_JOB_STATUSES = new Set<CourseGenerationJob['status']>([
  'queued',
  'planning',
  'generating_opening_lesson',
  'enriching_lessons',
]);

export function CoursesStudioView({
  user,
  workspace,
  initialSubTab = 'my_courses',
  prefillTopic,
  onClearPrefill,
  onWorkspaceUpdated,
  onOpenCourse,
  onNotify,
}: CoursesStudioViewProps) {
  const [subTab, setSubTab] = useState<'my_courses' | 'subjects' | 'explore' | 'paths'>(
    initialSubTab
  );
  const [topic, setTopic] = useState(prefillTopic || '');
  const [showOptions, setShowOptions] = useState(false);
  const [objective, setObjective] = useState('');
  const [desiredDepth, setDesiredDepth] = useState<
    'foundational' | 'comprehensive' | 'advanced' | 'research'
  >('comprehensive');
  const [availableStudyTime, setAvailableStudyTime] = useState(`${user.profile.dailyMinutes} min/day`);
  const [deadline, setDeadline] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState(
    user.profile.preferredLanguage || 'English'
  );

  // Course Editor Modal state
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [editCourseTitle, setEditCourseTitle] = useState('');
  const [editCourseSubject, setEditCourseSubject] = useState('');
  const [editCourseDescription, setEditCourseDescription] = useState('');
  const [editCourseObjectives, setEditCourseObjectives] = useState('');
  const [editCourseLessons, setEditCourseLessons] = useState<
    { id: string; title: string; objective: string }[]
  >([]);
  const [savingCourseEdit, setSavingCourseEdit] = useState(false);

  // Adaptive Course In-Place Adapter Modal
  const [adaptingCourse, setAdaptingCourse] = useState<Course | null>(null);
  const [adaptGoal, setAdaptGoal] = useState<
    'simplify_struggling' | 'inject_prerequisites' | 'add_practice' | 'accelerate_advanced'
  >('inject_prerequisites');
  const [adaptTopic, setAdaptTopic] = useState('');
  const [adaptingBusy, setAdaptingBusy] = useState(false);

  // Custom Subjects Intelligence state
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectDesc, setNewSubjectDesc] = useState('');
  const [creatingSubject, setCreatingSubject] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editSubjectName, setEditSubjectName] = useState('');
  const [editSubjectDesc, setEditSubjectDesc] = useState('');
  const [expandedSubjectIds, setExpandedSubjectIds] = useState<Record<string, boolean>>({});
  const [showArchivedSubjects, setShowArchivedSubjects] = useState(false);

  // Real persistent background job tracking (resumes across tab switches & reloads)
  const [activeJobId, setActiveJobId] = useState<string | null>(() => {
    const existing = (workspace.courseJobs || []).find((j) => ACTIVE_JOB_STATUSES.has(j.status));
    return existing ? existing.id : null;
  });
  const [submittingJob, setSubmittingJob] = useState(false);
  const [jobActionBusy, setJobActionBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const notifiedCompletedJobsRef = useRef<Set<string>>(new Set());

  // Curated OER catalog
  const [curated, setCurated] = useState<CuratedCatalogCourse[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string; description: string }[]>([]);
  const [catalogFilter, setCatalogFilter] = useState('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [enrollingId, setEnrollingId] = useState<string | null>(null);

  const customSubjects = workspace.customSubjects || [];
  const activeCustomSubjects = customSubjects.filter((s) => s.status === 'active');
  const archivedCustomSubjects = customSubjects.filter((s) => s.status === 'archived');

  const activeJob: CourseGenerationJob | null =
    (workspace.courseJobs || []).find((j) => j.id === activeJobId) ||
    (workspace.courseJobs || []).find((j) => ACTIVE_JOB_STATUSES.has(j.status)) ||
    null;

  const isJobRunning = Boolean(activeJob && ACTIVE_JOB_STATUSES.has(activeJob.status));

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (prefillTopic) {
      setTopic(prefillTopic);
      onClearPrefill?.();
    }
  }, [prefillTopic, onClearPrefill]);

  useEffect(() => {
    api
      .getCatalog()
      .then((res) => {
        setCurated(res.curatedCourses);
        setCategories(res.categories);
      })
      .catch(() => {});
  }, []);

  // Poll real server-side progress while a background course job is active
  useEffect(() => {
    if (!activeJob || !ACTIVE_JOB_STATUSES.has(activeJob.status)) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await api.getCourseJob(activeJob.id);
        if (cancelled) return;
        onWorkspaceUpdated(res.workspace);
        if (
          res.job.status === 'completed' &&
          !notifiedCompletedJobsRef.current.has(res.job.id)
        ) {
          notifiedCompletedJobsRef.current.add(res.job.id);
          onNotify(
            'success',
            `Course "${res.job.courseTitle || res.job.topic}" is ready (${res.job.readyLessons} lessons pre-generated).`
          );
        } else if (res.job.status === 'failed' && res.job.error) {
          onNotify('error', res.job.error);
        }
      } catch {
        // Silent transient poll miss; next tick retries automatically
      }
    };

    const intervalId = window.setInterval(() => {
      void poll();
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [activeJob?.id, activeJob?.status, onWorkspaceUpdated, onNotify]);

  async function handleGenerateCourse(overrideTopic?: string) {
    const query = (overrideTopic ?? topic).trim();
    if (query.length < 2) {
      setFormError('Please enter a topic or learning goal (at least 2 characters).');
      return;
    }
    setTopic(query);
    setFormError(null);
    setSubmittingJob(true);

    try {
      const res = await api.startCourseJob({
        topic: query,
        objective: objective.trim() || undefined,
        desiredDepth,
        availableStudyTime: availableStudyTime.trim() || undefined,
        deadline: deadline.trim() || undefined,
        preferredLanguage: preferredLanguage.trim() || undefined,
      });
      setActiveJobId(res.job.id);
      onWorkspaceUpdated(res.workspace);
      setSubTab('my_courses');
      onNotify('info', `Started background course generation for "${query}". You can keep using EduNova while it builds.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start course generation.';
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSubmittingJob(false);
    }
  }

  async function handleCancelJob(jobId: string) {
    setJobActionBusy(true);
    try {
      const res = await api.cancelCourseJob(jobId);
      onWorkspaceUpdated(res.workspace);
      onNotify('info', 'Course generation cancelled. Any saved syllabus or lessons were preserved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to cancel job.');
    } finally {
      setJobActionBusy(false);
    }
  }

  async function handleResumeJob(jobId: string) {
    setJobActionBusy(true);
    try {
      const res = await api.resumeCourseJob(jobId);
      setActiveJobId(res.job.id);
      onWorkspaceUpdated(res.workspace);
      onNotify('info', 'Resumed background course generation from the last completed step.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to resume job.');
    } finally {
      setJobActionBusy(false);
    }
  }

  async function handleEnrollCurated(courseId: string) {
    setEnrollingId(courseId);
    try {
      const res = await api.enrollCuratedCourse(courseId);
      onWorkspaceUpdated(res.workspace);
      onNotify('success', `Enrolled in "${res.course.title}".`);
      const prog = getCourseProgress(res.course);
      onOpenCourse(res.course.id, prog.nextLessonId);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to enroll.');
    } finally {
      setEnrollingId(null);
    }
  }

  async function handleDeleteCourse(course: Course) {
    try {
      const res = await api.deleteCourse(course.id);
      onWorkspaceUpdated(res.workspace);
      onNotify('info', `Removed "${course.title}" from your courses.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete course.');
    }
  }

  async function handleCreateCustomSubject(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = newSubjectName.trim();
    if (cleanName.length < 2) {
      onNotify('error', 'Enter a subject name (at least 2 characters).');
      return;
    }
    setCreatingSubject(true);
    try {
      const res = await api.createCustomSubject({
        name: cleanName,
        description: newSubjectDesc.trim() || undefined,
      });
      onWorkspaceUpdated(res.workspace);
      setNewSubjectName('');
      setNewSubjectDesc('');
      setExpandedSubjectIds((prev) => ({ ...prev, [res.subject.id]: true }));
      void syncCustomSubjectToFirestore(res.subject, 0).catch(() => undefined);
      onNotify(
        'success',
        `Added "${res.subject.name}" with ${res.subject.topics.length} AI-structured topics.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to analyze custom subject.');
    } finally {
      setCreatingSubject(false);
    }
  }

  async function handleSaveSubjectEdit(subj: CustomSubject) {
    const cleanName = editSubjectName.trim();
    if (cleanName.length < 2) {
      onNotify('error', 'Subject name must be at least 2 characters.');
      return;
    }
    try {
      const res = await api.updateCustomSubject(subj.id, {
        name: cleanName,
        description: editSubjectDesc.trim(),
      });
      onWorkspaceUpdated(res.workspace);
      setEditingSubjectId(null);
      void syncCustomSubjectToFirestore(res.subject, subj.diagnosticScore || 0).catch(() => undefined);
      onNotify('success', `Updated "${res.subject.name}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update subject.');
    }
  }

  async function handleToggleArchiveSubject(subj: CustomSubject) {
    const nextStatus = subj.status === 'archived' ? 'active' : 'archived';
    try {
      const res = await api.updateCustomSubject(subj.id, { status: nextStatus });
      onWorkspaceUpdated(res.workspace);
      void syncCustomSubjectToFirestore(res.subject, subj.diagnosticScore || 0).catch(() => undefined);
      onNotify(
        'info',
        nextStatus === 'archived'
          ? `Archived "${subj.name}".`
          : `Restored "${subj.name}" to active subjects.`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update subject status.');
    }
  }

  async function handleDeleteCustomSubject(subj: CustomSubject) {
    try {
      const res = await api.deleteCustomSubject(subj.id);
      onWorkspaceUpdated(res.workspace);
      void deleteCustomSubjectFromFirestore(subj.id).catch(() => undefined);
      onNotify('info', `Deleted custom subject "${subj.name}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete custom subject.');
    }
  }

  const filteredCatalog = curated.filter((c) => {
    const matchCat = catalogFilter === 'all' || c.category === catalogFilter;
    const q = catalogSearch.trim().toLowerCase();
    const matchQ =
      !q ||
      c.title.toLowerCase().includes(q) ||
      c.subject.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {subTab === 'paths' ? 'Learning Paths' : 'AI Course Studio & Discovery'}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Generate complete structured courses incrementally in the background, or personalise
            open-licensed curricula around your prerequisites.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] self-start">
          {(
            [
              ['my_courses', `My Courses (${workspace.courses.length})`],
              ['subjects', `My Subjects (${activeCustomSubjects.length})`],
              ['explore', 'Explore Catalog'],
              ['paths', 'Learning Paths'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === id
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Prominent Course Creation Input Interface (Non-Blocking Background Engine) */}
      <Card className="p-6 sm:p-7 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--accent-primary)]">
              Independent AI Course Generation Engine
            </p>
            <h2 className="mt-1 text-xl font-bold text-[var(--text-primary)]">
              What would you like to learn today?
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Courses build incrementally in the background—your syllabus opens as soon as planning
              finishes while opening lessons pre-warm automatically.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerateCourse();
          }}
          className="space-y-4"
        >
          <div className="flex flex-col md:flex-row gap-3">
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="What would you like to learn today?"
              className="text-base py-3"
            />
            <div className="flex flex-wrap sm:flex-nowrap gap-2.5 shrink-0">
              <Button type="submit" variant="primary" size="lg" loading={submittingJob}>
                <Sparkles className="w-4 h-4" />
                Generate My Course
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => setSubTab('explore')}
              >
                Explore Existing Courses
              </Button>
            </div>
          </div>

          {formError && <p className="text-xs text-[var(--semantic-error)]">{formError}</p>}

          {/* Example Topic Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--text-muted)]">Try:</span>
            {EXAMPLE_PROMPTS.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setTopic(ex)}
                className="px-2.5 py-1 rounded-md text-xs bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)]/50 transition-colors cursor-pointer"
              >
                {ex}
              </button>
            ))}
          </div>

          {/* Optional Preferences Accordion */}
          <div>
            <button
              type="button"
              onClick={() => setShowOptions((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              Optional personalisation preferences (objective, depth, deadline, language)
            </button>

            {showOptions && (
              <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[var(--border-subtle)]">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Learning Objective
                  </label>
                  <Input
                    value={objective}
                    onChange={(e) => setObjective(e.target.value)}
                    placeholder="e.g., Build intuition and solve calculus-based mechanics problems"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Desired Depth
                  </label>
                  <Select
                    value={desiredDepth}
                    onChange={(e) =>
                      setDesiredDepth(
                        e.target.value as 'foundational' | 'comprehensive' | 'advanced' | 'research'
                      )
                    }
                  >
                    <option value="foundational">Foundational & Intuitive</option>
                    <option value="comprehensive">Comprehensive (Foundations to Advanced)</option>
                    <option value="advanced">Advanced & Derivations</option>
                    <option value="research">Research-Oriented Exploration</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Available Study Time
                  </label>
                  <Input
                    value={availableStudyTime}
                    onChange={(e) => setAvailableStudyTime(e.target.value)}
                    placeholder="45 min/day"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Exam or Project Deadline
                  </label>
                  <Input
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    placeholder="e.g., 6 weeks, Self-paced"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Preferred Language
                  </label>
                  <Input
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Real Server-Driven Background Course Job Panel */}
        {activeJob && (
          <div className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2">
                {isJobRunning && (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)] shrink-0" />
                )}
                {activeJob.status === 'completed' && (
                  <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
                )}
                <span>
                  {activeJob.courseTitle || activeJob.topic}:{' '}
                  <span className="text-[var(--accent-cyan)]">{activeJob.stageLabel}</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                {activeJob.courseId && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onOpenCourse(activeJob.courseId!)}
                  >
                    Open Course Now <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                )}
                {isJobRunning && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={jobActionBusy}
                    onClick={() => void handleCancelJob(activeJob.id)}
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Cancel
                  </Button>
                )}
                {(activeJob.status === 'failed' || activeJob.status === 'cancelled') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={jobActionBusy}
                    onClick={() => void handleResumeJob(activeJob.id)}
                  >
                    <Play className="w-3 h-3" />
                    Resume
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                <span>
                  {activeJob.totalLessons > 0
                    ? `${activeJob.readyLessons} / ${activeJob.totalLessons} lessons ready`
                    : 'Planning curriculum structure…'}
                </span>
                <span>{activeJob.progressPercent}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--bg-card)] overflow-hidden">
                <div
                  className="h-full rounded-full edunova-gradient transition-all duration-300"
                  style={{ width: `${activeJob.progressPercent}%` }}
                />
              </div>
            </div>

            {activeJob.error && (
              <p className="text-xs text-[var(--semantic-error)]">
                {activeJob.error}
                {activeJob.courseId
                  ? ' Your saved curriculum was preserved—you can open it now or click Resume.'
                  : ''}
              </p>
            )}
          </div>
        )}
      </Card>

      {/* SUB-TAB 1: MY COURSES */}
      {subTab === 'my_courses' && (
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Your Enrolled & Generated Courses
          </h2>
          {workspace.courses.length === 0 ? (
            <Card className="p-8 text-center space-y-3">
              <BookOpen className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Your personal course library is empty
              </h3>
              <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
                Enter any subject above to generate a complete personalised curriculum, or browse
                curated open-licensed courses.
              </p>
            </Card>
          ) : (
            <div className="grid md:grid-cols-2 gap-5">
              {workspace.courses.map((course) => {
                const prog = getCourseProgress(course);
                const readyLessons = course.modules
                  .flatMap((m) => m.chapters.flatMap((ch) => ch.lessons))
                  .filter((l) => l.contentStatus === 'ready').length;
                return (
                  <Card key={course.id} className="p-6 flex flex-col justify-between gap-5">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                          <span className="font-semibold text-[var(--accent-cyan)]">
                            {course.subject}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {course.type === 'ai_generated'
                              ? 'Type A · AI-Generated'
                              : `Type B · ${course.externalSource?.publisher || 'Curated OER'}`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCourse(course);
                              setEditCourseTitle(course.title);
                              setEditCourseSubject(course.subject);
                              setEditCourseDescription(course.description);
                              setEditCourseObjectives((course.learningObjectives || []).join('\n'));
                              setEditCourseLessons(
                                course.modules.flatMap((m) =>
                                  m.chapters.flatMap((ch) =>
                                    ch.lessons.map((l) => ({
                                      id: l.id,
                                      title: l.title,
                                      objective: l.objective,
                                    }))
                                  )
                                )
                              );
                            }}
                            aria-label={`Edit ${course.title}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCourse(course)}
                            aria-label={`Remove ${course.title}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-error)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <h3 className="text-lg font-bold text-[var(--text-primary)]">
                        {course.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                        {course.description}
                      </p>

                      <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums pt-1">
                        <span>{course.modules.length} modules</span>
                        <span>·</span>
                        <span>{prog.total} lessons ({readyLessons} ready)</span>
                        <span>·</span>
                        <span>~{course.estimatedTotalHours}h</span>
                        {course.qualityReport && (
                          <>
                            <span>·</span>
                            <span
                              title={course.qualityReport.checks
                                .map((c) => `${c.passed ? '✓' : '!'} ${c.name}: ${c.detail}`)
                                .join('\n')}
                              className={
                                course.qualityReport.passed
                                  ? 'text-[var(--semantic-success)] font-semibold'
                                  : 'text-[var(--semantic-warning)] font-semibold'
                              }
                            >
                              Quality Verified {course.qualityReport.score}%
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[var(--text-secondary)]">
                            {prog.completed} of {prog.total} completed
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                            {prog.percent}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                          <div
                            className="h-full rounded-full edunova-gradient"
                            style={{ width: `${prog.percent}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusLabel
                          tone={prog.percent === 100 ? 'success' : 'info'}
                          label={prog.percent === 100 ? 'Completed' : 'In progress'}
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAdaptingCourse(course);
                              setAdaptGoal('inject_prerequisites');
                              setAdaptTopic(course.subject);
                            }}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Adapt
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => onOpenCourse(course.id, prog.nextLessonId)}
                          >
                            {prog.completed > 0 ? 'Continue Course' : 'Start Learning'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 1B: USER-ADDED CUSTOM SUBJECTS INTELLIGENCE */}
      {subTab === 'subjects' && (
        <div className="space-y-6">
          <Card className="p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-[var(--accent-cyan)]" />
                Add Any Subject (AI Curriculum Intelligence)
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Add any academic, technical, or niche subject — EduNova analyses its pedagogy,
                prerequisites, and structures 6–8 progressive topics adapted to your class and
                curriculum.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleCreateCustomSubject(e)}
              className="grid sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-4">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Subject Name
                </label>
                <Input
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="e.g., Quantum Computing, Organic Chemistry, Arabic Grammar"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Focus / Exam Goal (Optional)
                </label>
                <Input
                  value={newSubjectDesc}
                  onChange={(e) => setNewSubjectDesc(e.target.value)}
                  placeholder="e.g., Grade 12 CBSE syllabus or practical lab mastery"
                />
              </div>
              <div className="sm:col-span-3">
                <Button
                  type="submit"
                  variant="primary"
                  loading={creatingSubject}
                  className="w-full"
                >
                  <Sparkles className="w-4 h-4" />
                  Analyse &amp; Add Subject
                </Button>
              </div>
            </form>
          </Card>

          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Your Custom Subjects ({activeCustomSubjects.length})
            </h2>
            {archivedCustomSubjects.length > 0 && (
              <button
                type="button"
                onClick={() => setShowArchivedSubjects((v) => !v)}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showArchivedSubjects
                  ? 'Hide archived subjects'
                  : `Show archived (${archivedCustomSubjects.length})`}
              </button>
            )}
          </div>

          {activeCustomSubjects.length === 0 ? (
            <Card className="p-8 text-center space-y-3">
              <Layers className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                No custom subjects added yet
              </h3>
              <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
                Add any subject above to generate an AI-structured topic map, detect prerequisites,
                launch tailored courses, and track measured mastery.
              </p>
            </Card>
          ) : (
            <div className="space-y-4">
              {activeCustomSubjects.map((subj) => {
                const isExpanded = Boolean(expandedSubjectIds[subj.id]);
                const isEditing = editingSubjectId === subj.id;
                const measured = user.profile.knowledgeProfile.topicMastery.filter(
                  (t) => t.subject.toLowerCase() === subj.name.toLowerCase()
                );
                const avgMastery =
                  measured.length > 0
                    ? Math.round(measured.reduce((s, t) => s + t.score, 0) / measured.length)
                    : null;

                return (
                  <Card key={subj.id} className="p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5 flex-1 min-w-[240px]">
                        {isEditing ? (
                          <div className="grid sm:grid-cols-2 gap-2.5 max-w-xl">
                            <Input
                              value={editSubjectName}
                              onChange={(e) => setEditSubjectName(e.target.value)}
                              placeholder="Subject name"
                            />
                            <Input
                              value={editSubjectDesc}
                              onChange={(e) => setEditSubjectDesc(e.target.value)}
                              placeholder="Description / focus"
                            />
                            <div className="sm:col-span-2 flex gap-2">
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => void handleSaveSubjectEdit(subj)}
                              >
                                Save Changes
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingSubjectId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-lg font-bold text-[var(--text-primary)]">
                                {subj.name}
                              </h3>
                              <StatusLabel
                                tone={
                                  avgMastery === null
                                    ? 'neutral'
                                    : avgMastery >= 80
                                      ? 'success'
                                      : avgMastery >= 55
                                        ? 'info'
                                        : 'warning'
                                }
                                label={
                                  avgMastery !== null
                                    ? `Measured Mastery: ${avgMastery}%`
                                    : 'Not yet assessed'
                                }
                              />
                            </div>
                            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                              {subj.scopeSummary || subj.description}
                            </p>
                            <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                              <span>
                                <strong className="text-[var(--text-secondary)]">Pedagogy:</strong>{' '}
                                {subj.pedagogyProfile}
                              </span>
                              <span>·</span>
                              <span>{subj.topics.length} structured topics</span>
                              {subj.prerequisites.length > 0 && (
                                <>
                                  <span>·</span>
                                  <span>Prerequisites: {subj.prerequisites.join(', ')}</span>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() =>
                              void handleGenerateCourse(
                                subj.description
                                  ? `${subj.name} (${subj.description})`
                                  : subj.name
                              )
                            }
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Generate Course
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setExpandedSubjectIds((prev) => ({
                                ...prev,
                                [subj.id]: !prev[subj.id],
                              }))
                            }
                          >
                            {isExpanded ? (
                              <>
                                Hide Topics <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                View Topics ({subj.topics.length}) <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </Button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubjectId(subj.id);
                              setEditSubjectName(subj.name);
                              setEditSubjectDesc(subj.description || '');
                            }}
                            aria-label={`Rename ${subj.name}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchiveSubject(subj)}
                            aria-label={`Archive ${subj.name}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-warning)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomSubject(subj)}
                            aria-label={`Delete ${subj.name}`}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-error)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isExpanded && subj.topics.length > 0 && (
                      <div className="pt-4 border-t border-[var(--border-subtle)] grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {subj.topics.map((t, idx) => (
                          <div
                            key={t.id}
                            className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                              <span>Topic {idx + 1}</span>
                              <span className="text-[var(--accent-cyan)]">
                                Stage {t.difficultyStage}/7 · ~{t.estimatedMinutes}m
                              </span>
                            </div>
                            <div className="text-xs font-bold text-[var(--text-primary)]">
                              {t.title}
                            </div>
                            {t.subtopics.length > 0 && (
                              <ul className="text-[11px] text-[var(--text-secondary)] space-y-0.5 list-disc list-inside">
                                {t.subtopics.slice(0, 4).map((st) => (
                                  <li key={st}>{st}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}

          {showArchivedSubjects && archivedCustomSubjects.length > 0 && (
            <Card className="p-5 space-y-3 opacity-80">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Archived Subjects ({archivedCustomSubjects.length})
              </h3>
              <div className="divide-y divide-[var(--border-subtle)]">
                {archivedCustomSubjects.map((subj) => (
                  <div
                    key={subj.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">{subj.name}</span>
                      <span className="text-[var(--text-muted)] ml-2">
                        ({subj.topics.length} topics)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleToggleArchiveSubject(subj)}
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" /> Restore
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleDeleteCustomSubject(subj)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* SUB-TAB 2: EXPLORE CURATED OER CATALOG */}
      {subTab === 'explore' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                Type B — AI-Personalised Open Educational Resources
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Verified open-licensed curricula with transparent publisher attribution, supplemented
                by EduNova AI lessons and exercises.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Filter catalog..."
                className="pl-10"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCatalogFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                catalogFilter === 'all'
                  ? 'edunova-gradient text-white'
                  : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              All ({curated.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCatalogFilter(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  catalogFilter === cat.id
                    ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] border border-[var(--accent-primary)]/40'
                    : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {filteredCatalog.length === 0 ? (
            <Card className="p-7 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  No pre-curated course matches this filter
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  EduNova’s AI Course Engine can build a complete structured curriculum on this
                  exact subject right now.
                </p>
              </div>
              <Button
                variant="primary"
                onClick={() => {
                  const catName =
                    categories.find((c) => c.id === catalogFilter)?.name ||
                    catalogSearch ||
                    'Interdisciplinary Science';
                  void handleGenerateCourse(`Complete ${catName} from foundations to advanced concepts`);
                }}
              >
                <Sparkles className="w-4 h-4" />
                Generate AI Course
              </Button>
            </Card>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredCatalog.map((item) => (
                <Card key={item.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="text-xs text-[var(--text-muted)]">
                      <span className="font-semibold text-[var(--accent-cyan)]">{item.subject}</span>{' '}
                      · {item.publisher} · {item.license}
                    </div>
                    <h3 className="text-base font-bold text-[var(--text-primary)]">{item.title}</h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {item.description}
                    </p>
                    <div className="text-[11px] text-[var(--text-muted)] pt-1">
                      Prerequisites: {item.prerequisites.join(', ')}
                    </div>
                  </div>
                  <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Source <ExternalLink className="w-3 h-3" />
                    </a>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={enrollingId === item.id}
                      onClick={() => void handleEnrollCurated(item.id)}
                    >
                      Personalise & Enroll
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: LEARNING PATHS */}
      {subTab === 'paths' && (
        <div className="space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Personalised Mastery Paths
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Structured progressions mapped to your interests ({user.profile.interests.join(', ') || 'General'})
              and measured topic mastery.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            {(user.profile.interests.length > 0
              ? user.profile.interests
              : ['Physics', 'Programming', 'Mathematics']
            ).map((interest) => {
              const relatedCourses = workspace.courses.filter(
                (c) =>
                  c.subject.toLowerCase().includes(interest.toLowerCase()) ||
                  c.title.toLowerCase().includes(interest.toLowerCase())
              );
              const measuredTopics = user.profile.knowledgeProfile.topicMastery.filter(
                (t) => t.subject.toLowerCase() === interest.toLowerCase()
              );
              const avgScore =
                measuredTopics.length > 0
                  ? Math.round(
                      measuredTopics.reduce((s, t) => s + t.score, 0) / measuredTopics.length
                    )
                  : null;

              return (
                <Card key={interest} className="p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] inline-flex items-center justify-center">
                        <Route className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[var(--text-primary)]">
                          {interest} Mastery Track
                        </h3>
                        <p className="text-xs text-[var(--text-muted)]">
                          {avgScore !== null
                            ? `Measured mastery: ${avgScore}% across ${measuredTopics.length} topic(s)`
                            : 'Not yet assessed — generate a foundational-to-advanced course'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    {[
                      `Stage 1: Core Foundations & Prerequisites of ${interest}`,
                      `Stage 2: Applied Problem Solving in ${interest}`,
                      `Stage 3: Deep Theory & Synthesis in ${interest}`,
                    ].map((stage, i) => (
                      <div
                        key={stage}
                        className="px-3 py-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                      >
                        <span className="text-[var(--text-primary)]">{stage}</span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          0{i + 1}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--text-muted)]">
                      {relatedCourses.length} active course{relatedCourses.length === 1 ? '' : 's'}
                    </span>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        void handleGenerateCourse(
                          `${interest}: Structured path from foundational prerequisites to advanced concepts`
                        )
                      }
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Generate Track Course
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}
      {/* Edit Course Modal */}
      <Modal
        open={Boolean(editingCourse)}
        onClose={() => !savingCourseEdit && setEditingCourse(null)}
        title="Edit Course Details & Syllabus"
      >
        {editingCourse && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (editCourseTitle.trim().length < 3) {
                onNotify('error', 'Course title must be at least 3 characters.');
                return;
              }
              setSavingCourseEdit(true);
              try {
                const objectives = editCourseObjectives
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean);
                const res = await api.updateCourse(editingCourse.id, {
                  title: editCourseTitle.trim(),
                  subject: editCourseSubject.trim(),
                  description: editCourseDescription.trim(),
                  learningObjectives: objectives,
                  lessons: editCourseLessons,
                });
                onWorkspaceUpdated(res.workspace);
                setEditingCourse(null);
                onNotify('success', `Updated "${res.course.title}" and re-verified curriculum quality.`);
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'Unable to save course edits.');
              } finally {
                setSavingCourseEdit(false);
              }
            }}
            className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
          >
            <div className="grid sm:grid-cols-2 gap-3">
              <Input
                label="Course Title"
                value={editCourseTitle}
                onChange={(e) => setEditCourseTitle(e.target.value)}
                required
              />
              <Input
                label="Subject"
                value={editCourseSubject}
                onChange={(e) => setEditCourseSubject(e.target.value)}
                required
              />
            </div>
            <Textarea
              label="Course Description"
              rows={3}
              value={editCourseDescription}
              onChange={(e) => setEditCourseDescription(e.target.value)}
              required
            />
            <Textarea
              label="Learning Objectives (one per line)"
              rows={3}
              value={editCourseObjectives}
              onChange={(e) => setEditCourseObjectives(e.target.value)}
              placeholder="List measurable outcomes for this course..."
            />
            {editCourseLessons.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">
                  Lesson Titles ({editCourseLessons.length})
                </div>
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {editCourseLessons.map((lesson, idx) => (
                    <Input
                      key={lesson.id}
                      aria-label={`Lesson ${idx + 1} title`}
                      value={lesson.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditCourseLessons((prev) =>
                          prev.map((item) => (item.id === lesson.id ? { ...item, title: val } : item))
                        );
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Button
                type="button"
                variant="ghost"
                disabled={savingCourseEdit}
                onClick={() => setEditingCourse(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={savingCourseEdit}>
                Save Changes
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Adaptive Course In-Place Adapter Modal */}
      <Modal
        open={Boolean(adaptingCourse)}
        onClose={() => !adaptingBusy && setAdaptingCourse(null)}
        title="Adapt Course to Your Learning Evidence"
        subtitle="Only uncompleted lessons are adjusted — completed lessons and quiz scores stay preserved."
      >
        {adaptingCourse && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAdaptingBusy(true);
              try {
                const res = await api.adaptCourseInPlace(adaptingCourse.id, {
                  goal: adaptGoal,
                  focusTopic: adaptTopic.trim() || undefined,
                });
                onWorkspaceUpdated(res.workspace);
                setAdaptingCourse(null);
                setAdaptTopic('');
                onNotify('success', res.adaptationSummary || `Adapted "${res.course.title}".`);
              } catch (err) {
                onNotify(
                  'error',
                  err instanceof Error ? err.message : 'Unable to adapt course right now.'
                );
              } finally {
                setAdaptingBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
              Target course:{' '}
              <strong className="text-[var(--text-primary)]">{adaptingCourse.title}</strong>
            </div>

            <Select
              label="Adaptation Strategy"
              value={adaptGoal}
              onChange={(e) =>
                setAdaptGoal(
                  e.target.value as
                    | 'simplify_struggling'
                    | 'inject_prerequisites'
                    | 'add_practice'
                    | 'accelerate_advanced'
                )
              }
            >
              <option value="inject_prerequisites">Inject missing prerequisite bridge lessons</option>
              <option value="simplify_struggling">Simplify upcoming explanations & examples</option>
              <option value="add_practice">Add extra worked practice checks</option>
              <option value="accelerate_advanced">Accelerate with deeper advanced challenges</option>
            </Select>

            <Input
              label="Focus Topic (Optional)"
              value={adaptTopic}
              onChange={(e) => setAdaptTopic(e.target.value)}
              placeholder="e.g., Pressure in Liquids or Loops & Recursion"
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Button
                type="button"
                variant="ghost"
                disabled={adaptingBusy}
                onClick={() => setAdaptingCourse(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={adaptingBusy}>
                <Sparkles className="w-4 h-4" />
                Apply Adaptation
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
