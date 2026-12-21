export type ThemeMode = 'dark' | 'light';

export type EducationBackground =
  | 'elementary_school'
  | 'middle_school'
  | 'high_school'
  | 'undergraduate'
  | 'graduate'
  | 'teacher_educator'
  | 'researcher'
  | 'skill_builder'
  | 'certification_candidate'
  | 'language_learner'
  | 'lifelong_learner'
  | 'self_learner'
  | 'professional'
  | 'exam_prep';

export type TeacherTeachingStyle =
  | 'simple'
  | 'academic'
  | 'visual'
  | 'analogy'
  | 'socratic'
  | 'step_by_step'
  | 'practical'
  | 'exam_prep'
  | 'research';

export type MisconceptionCategory =
  | 'conceptual_misunderstanding'
  | 'calculation_error'
  | 'incorrect_assumption'
  | 'missing_prerequisite'
  | 'question_misinterpretation'
  | 'incomplete_reasoning'
  | 'misapplied_formula'
  | 'language_comprehension';

export interface MisconceptionRecord {
  id: string;
  subject: string;
  topic: string;
  category: MisconceptionCategory;
  whatWentWrong: string;
  whyIncorrect: string;
  prerequisiteLink: string;
  clearerExplanation: string;
  verificationQuestion: string;
  resolved: boolean;
  confidenceAtAttempt?: number;
  evidenceSource: string;
  detectedAt: string;
  resolvedAt?: string;
}

export interface TopicConfidenceCalibration {
  subject: string;
  topic: string;
  selfConfidence: number; // 0-100
  measuredAccuracy: number; // 0-100
  gapDelta: number; // confidence - accuracy (+ = overconfident, - = underconfident)
  calibrationLabel: 'well_calibrated' | 'overconfident_blind_spot' | 'underconfident_strong';
  updatedAt: string;
}

export interface LearningTwinState {
  preferredTeachingStyle: TeacherTeachingStyle;
  preferredPace: 'gentle' | 'balanced' | 'accelerated';
  voiceSpeed: number;
  voiceLanguage: string;
  autoSpeakTeacher: boolean;
  confidenceRatings: TopicConfidenceCalibration[];
  misconceptions: MisconceptionRecord[];
  lastTwinResetAt?: string;
  updatedAt?: string;
}

export type InstitutionType =
  | 'school'
  | 'college'
  | 'university'
  | 'independent'
  | 'professional';

/**
 * 6-state evidence-based Topic Mastery model.
 * Legacy values ('strong', 'needs_practice', 'not_assessed') remain accepted by UI helpers
 * for seamless backward compatibility with existing stored records.
 */
export type TopicMasteryStatus =
  | 'not_started'
  | 'learning'
  | 'developing'
  | 'proficient'
  | 'mastered'
  | 'needs_revision'
  | 'strong'
  | 'needs_practice'
  | 'not_assessed';

export interface TopicMastery {
  topic: string;
  subject: string;
  score: number; // 0-100 measured score
  evidenceCount: number;
  status: TopicMasteryStatus;
  source: 'measured' | 'estimated';
  lastUpdated: string;
  identifiedPrerequisites: string[];
  correctStreak?: number;
  highestDifficultyStage?: number; // 1-7
  lastAssessedAt?: string;
}

export interface LearnerProfile {
  fullName: string;
  ageRange: string;
  country: string;
  preferredLanguage: string;
  educationSystem: string;
  educationBackground: EducationBackground;
  currentStageLabel: string;
  classOrGrade?: string;
  institutionType?: InstitutionType;
  studiedSubjects?: string[];
  examGoals?: string[];
  interests: string[];
  goals: string[];
  dailyMinutes: number;
  customScheduleNote?: string;
  onboardingCompleted: boolean;
  assessmentCompleted: boolean;
  knowledgeProfile: {
    topicMastery: TopicMastery[];
    recommendedPaths: string[];
    summary: string;
    lastAssessedAt: string | null;
    learningTwinState?: LearningTwinState;
  };
}

export interface UserPublic {
  id: string;
  email: string;
  emailVerified?: boolean;
  authProvider?: 'firebase_google' | 'firebase_email' | 'local';
  fullName: string;
  createdAt: string;
  profile: LearnerProfile;
}

export type GenerationState =
  | 'requested'
  | 'analysing'
  | 'planning_curriculum'
  | 'generating_modules'
  | 'generating_lessons'
  | 'validating'
  | 'saving'
  | 'completed'
  | 'failed'
  | 'paused';

export type CourseType = 'ai_generated' | 'curated_personalized';

export type AdaptiveDifficultyStage = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type AdaptiveQuestionType =
  | 'mcq'
  | 'multi_select'
  | 'true_false'
  | 'fill_blank'
  | 'short_answer'
  | 'numerical'
  | 'step_by_step_math'
  | 'code_writing'
  | 'debugging'
  | 'scenario'
  | 'conceptual'
  | 'diagram_interpretation';

export interface PracticeQuestion {
  id: string;
  type: AdaptiveQuestionType;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  misconceptionHint: string;
  difficulty: 'foundational' | 'intermediate' | 'advanced';
  difficultyStage?: AdaptiveDifficultyStage;
  codeSnippet?: string;
  hint?: string;
}

export interface WorkedExample {
  title: string;
  problem: string;
  steps: string[];
  solution: string;
  takeaway: string;
}

export interface LessonContent {
  conceptOverview: string;
  deepExplanation: string[];
  keyFormulasOrCode?: string;
  workedExamples: WorkedExample[];
  practiceQuestions: PracticeQuestion[];
  summaryPoints: string[];
  revisionCheckpoint: string;
  uncertaintyNote?: string;
  generatedAt: string;
}

export type TeacherControlAction =
  | 'explain_differently'
  | 'give_hint'
  | 'another_example'
  | 'make_easier'
  | 'challenge_me'
  | 'ask_question'
  | 'visual_explanation'
  | 'summarise'
  | 'let_me_try';

export interface LessonTeachingCheckQuestion {
  prompt: string;
  type: 'mcq' | 'true_false' | 'short_answer' | 'numerical';
  options?: string[];
  hint: string;
  expectedConcept: string;
}

export interface LessonTeachingFeedback {
  isCorrect: boolean;
  score: number;
  feedback: string;
  misconception?: string | null;
  nextAction: 'advance' | 'reinforce' | 'simplify';
}

export interface WhiteboardNode {
  id: string;
  label: string;
  kind?: 'concept' | 'process' | 'formula' | 'outcome' | 'prerequisite';
  x?: number;
  y?: number;
}

export interface WhiteboardEdge {
  from: string;
  to: string;
  label?: string;
}

export interface WhiteboardPlotCurve {
  label: string;
  expression: string; // Safe math expression in x e.g. "x^2 - 4*x + 3" or "sin(x)"
  color?: string;
}

export interface WhiteboardScene {
  sceneType: 'concept_map' | 'math_plot' | 'equation_steps' | 'timeline_process' | 'diagram';
  title: string;
  subtitle?: string;
  equations?: string[];
  steps?: string[];
  nodes?: WhiteboardNode[];
  edges?: WhiteboardEdge[];
  plotCurves?: WhiteboardPlotCurve[];
  xRange?: [number, number];
  calloutNote?: string;
}

export interface LessonTeachingStep {
  stepIndex: number;
  stepType:
    | 'intro'
    | 'prior_check'
    | 'concept'
    | 'visual'
    | 'worked_example'
    | 'guided_practice'
    | 'mastery_check'
    | 'summary';
  title: string;
  explanation: string;
  teachingStyle?: TeacherTeachingStyle;
  formulaOrCode?: string;
  visualDiagram?: string; // Clean ASCII/text structured diagram or key-value flow
  whiteboardScene?: WhiteboardScene;
  realWorldConnection?: string;
  checkQuestion?: LessonTeachingCheckQuestion;
  studentResponse?: string;
  teacherFeedback?: LessonTeachingFeedback;
  completed: boolean;
  createdAt: string;
}

export interface LessonTeachingInterruption {
  id: string;
  stepIndex: number;
  action?: TeacherControlAction;
  teachingStyle?: TeacherTeachingStyle;
  studentPrompt: string;
  teacherReply: string;
  visualDiagram?: string;
  whiteboardScene?: WhiteboardScene;
  createdAt: string;
}

export interface LessonTeachingState {
  courseId: string;
  lessonId: string;
  subject: string;
  lessonTitle: string;
  pedagogyStyle: string;
  teachingStyle?: TeacherTeachingStyle;
  currentStepIndex: number;
  totalSteps: number;
  difficultyStage: AdaptiveDifficultyStage;
  steps: LessonTeachingStep[];
  interruptions: LessonTeachingInterruption[];
  completed: boolean;
  startedAt: string;
  updatedAt: string;
}

export interface Lesson {
  id: string;
  title: string;
  objective: string;
  estimatedMinutes: number;
  difficulty: 'foundational' | 'intermediate' | 'advanced';
  prerequisiteNote?: string;
  completed: boolean;
  completedAt?: string;
  bookmarked?: boolean;
  contentStatus: 'pending' | 'generating' | 'ready' | 'failed';
  content?: LessonContent;
  teachingState?: LessonTeachingState;
}

export interface Chapter {
  id: string;
  title: string;
  description: string;
  lessons: Lesson[];
}

export interface CourseModule {
  id: string;
  title: string;
  description: string;
  chapters: Chapter[];
}

export interface CourseQualityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface CourseQualityReport {
  score: number; // 0-100
  passed: boolean;
  repairedIssues: string[];
  checks: CourseQualityCheck[];
  validatedAt: string;
}

export interface Course {
  id: string;
  title: string;
  subject: string;
  description: string;
  type: CourseType;
  externalSource?: {
    publisher: string;
    url: string;
    license: string;
    attribution: string;
  };
  learningObjectives: string[];
  prerequisites: {
    topic: string;
    status: 'met' | 'recommended_review' | 'included_in_course';
    rationale: string;
  }[];
  estimatedTotalHours: number;
  completionCriteria: string;
  generationState: GenerationState;
  personalizationNote: string;
  qualityReport?: CourseQualityReport;
  modules: CourseModule[];
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface CustomSubjectTopic {
  id: string;
  title: string;
  subtopics: string[];
  difficultyStage: AdaptiveDifficultyStage;
  estimatedMinutes: number;
}

export interface CustomSubject {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  scopeSummary: string;
  pedagogyProfile: string;
  prerequisites: string[];
  topics: CustomSubjectTopic[];
  diagnosticCompleted: boolean;
  diagnosticScore?: number;
  linkedCourseIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LastLearningPosition {
  courseId: string;
  lessonId: string;
  courseTitle: string;
  lessonTitle: string;
  subject: string;
  stepIndex: number;
  totalSteps: number;
  updatedAt: string;
}

export interface AssessmentQuestion {
  id: string;
  subject: string;
  topic: string;
  difficulty: AdaptiveDifficultyStage;
  stageLabel?: string;
  type: AdaptiveQuestionType;
  prompt: string;
  options?: string[];
  codeSnippet?: string;
  hint?: string;
  prerequisiteConcept: string;
}

export interface AssessmentEvaluation {
  isCorrect: boolean;
  score: number; // 0-100
  correctAnswer: string;
  reasoning: string;
  misconception: string | null;
  example: string;
  recommendedPractice: string;
  nextDifficultyDelta: -1 | 0 | 1;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: TutorMode;
  createdAt: string;
}

export type TutorMode =
  | 'adaptive'
  | 'friendly_teacher'
  | 'exam_coach'
  | 'patient_mentor'
  | 'socratic'
  | 'visual_explainer'
  | 'practical_teacher'
  | 'step_by_step'
  | 'practice'
  | 'deep_dive'
  | 'beginner_friendly'
  | 'code_mentor'
  | 'worked_example'
  | 'prerequisite_bridge';

export interface TutorSession {
  id: string;
  title: string;
  courseId?: string;
  lessonTitle?: string;
  mode: TutorMode;
  messages: TutorMessage[];
  updatedAt: string;
}

export interface QuizAttempt {
  id: string;
  title: string;
  subject: string;
  topic: string;
  courseId?: string;
  questions: PracticeQuestion[];
  userAnswers: Record<string, string>;
  scorePercent: number;
  correctCount: number;
  totalCount: number;
  durationSeconds?: number;
  weakTopics: string[];
  completedAt: string;
}

export interface KnowledgeGap {
  id: string;
  subject: string;
  topic: string;
  severity: 'high' | 'moderate' | 'resolved';
  evidenceSource: string;
  misconceptionSummary: string;
  recommendedPrerequisite: string;
  detectedAt: string;
  resolvedAt?: string;
}

export interface Flashcard {
  id: string;
  deck: string;
  subject: string;
  front: string;
  back: string;
  hint?: string;
  courseId?: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses?: number;
  nextReviewAt: string;
  lastReviewedAt?: string;
}

export interface StudyNote {
  id: string;
  title: string;
  subject: string;
  folder?: string;
  pinned?: boolean;
  favorite?: boolean;
  courseId?: string;
  lessonId?: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StudyDocument {
  id: string;
  title: string;
  fileName: string;
  subject: string;
  rawText: string;
  charCount: number;
  summary: string;
  keyConcepts: string[];
  prerequisites: string[];
  studyQuestions: string[];
  processingStatus?: 'ready' | 'failed';
  uploadedAt: string;
}

export interface StudyTask {
  id: string;
  title: string;
  subject: string;
  courseId?: string;
  scheduledDate: string; // YYYY-MM-DD
  durationMinutes: number;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
  completedAt?: string;
  source: 'manual' | 'ai_plan';
}

export interface LearningPathMilestone {
  id: string;
  title: string;
  description: string;
  prerequisites: string[];
  estimatedHours: number;
  competencies: string[];
  completed: boolean;
  completedAt?: string;
  linkedCourseId?: string;
}

export interface LearningPath {
  id: string;
  title: string;
  goalDescription: string;
  subjectDomain: string;
  adaptationNote: string;
  milestones: LearningPathMilestone[];
  createdAt: string;
  updatedAt: string;
}

export interface FocusSession {
  id: string;
  subject: string;
  taskTitle: string;
  plannedMinutes: number;
  actualFocusedMinutes: number;
  startedAt: string;
  endedAt: string;
  status: 'completed' | 'ended_early';
}

export interface LearningGoal {
  id: string;
  title: string;
  subject: string;
  metric: 'minutes_weekly' | 'lessons_completed' | 'quizzes_completed' | 'flashcards_reviewed';
  targetValue: number;
  deadline?: string;
  paused?: boolean;
  createdAt: string;
}

export interface ExternalResource {
  id: string;
  title: string;
  provider: string;
  description: string;
  category:
    | 'open_textbook'
    | 'interactive_simulation'
    | 'documentation'
    | 'video_course'
    | 'reference'
    | 'practice_platform';
  subject: string;
  language: string;
  accessType: 'open_free' | 'free_to_access';
  license: string;
  url: string;
  verificationStatus: 'verified_public_oer';
}

export interface LibraryCollection {
  id: string;
  name: string;
  description?: string;
  itemRefs: {
    type: 'course' | 'note' | 'document' | 'resource' | 'path';
    refId: string;
    label: string;
    subject: string;
  }[];
  createdAt: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  category:
    | 'study_reminder'
    | 'flashcard_review'
    | 'milestone'
    | 'assessment'
    | 'recommendation'
    | 'account';
  read: boolean;
  destinationTab?: string;
  createdAt: string;
}

export interface AdaptiveRecommendation {
  id: string;
  title: string;
  reason: string;
  actionLabel: string;
  destinationTab: string;
  payload?: string;
  priority: 'high' | 'medium' | 'low';
}

export interface AIUsageStats {
  totalRequests: number;
  tutorRequests: number;
  coursePlans: number;
  lessonsGenerated: number;
  quizzesGenerated: number;
  documentsAnalyzed: number;
  noteAssists: number;
  lastRequestAt: string | null;
  dailyDate?: string;
  dailyCount?: number;
  dailyLimit?: number;
  monthlyKey?: string;
  monthlyCount?: number;
  monthlyLimit?: number;
}

export interface NotificationPreferences {
  studyReminders: boolean;
  revisionReminders: boolean;
  courseUpdates: boolean;
  goalMilestones: boolean;
  accountAlerts: boolean;
}

export interface SupportTicket {
  id: string;
  category: 'bug' | 'feedback' | 'question' | 'account' | 'content';
  subject: string;
  message: string;
  status: 'received' | 'in_review' | 'resolved';
  createdAt: string;
}

export interface SecurityAuditEntry {
  id: string;
  action:
    | 'login'
    | 'logout'
    | 'register'
    | 'firebase_sync'
    | 'profile_updated'
    | 'preferences_updated'
    | 'support_ticket_created'
    | 'password_reset_requested';
  detail: string;
  timestamp: string;
}

export interface KnowledgeGraphNode {
  id: string;
  label: string;
  kind: 'subject' | 'topic' | 'prerequisite';
  subject: string;
  masteryScore: number | null;
  masteryState: TopicMasteryStatus;
  evidenceCount: number;
  hasOpenGap: boolean;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: 'contains' | 'requires';
}

export interface KnowledgeGraphData {
  subjects: string[];
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  summary: {
    subjectCount: number;
    topicCount: number;
    prerequisiteCount: number;
    masteredCount: number;
    needsAttentionCount: number;
  };
  generatedAt: string;
}

export interface ContentReport {
  id: string;
  courseId: string;
  lessonId: string;
  reason: string;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  type:
    | 'lesson_completed'
    | 'teaching_step_completed'
    | 'quiz_completed'
    | 'assessment_completed'
    | 'course_generated'
    | 'subject_created'
    | 'flashcard_reviewed'
    | 'tutor_message'
    | 'note_created'
    | 'document_analyzed'
    | 'focus_completed'
    | 'path_created';
  subject: string;
  title: string;
  minutesSpent: number;
  score?: number;
  timestamp: string;
}

export interface CourseGenerationJob {
  id: string;
  topic: string;
  objective?: string;
  desiredDepth?: 'foundational' | 'comprehensive' | 'advanced' | 'research';
  availableStudyTime?: string;
  deadline?: string;
  preferredLanguage?: string;
  status:
    | 'queued'
    | 'planning'
    | 'generating_opening_lesson'
    | 'enriching_lessons'
    | 'completed'
    | 'failed'
    | 'cancelled';
  progressPercent: number;
  stageLabel: string;
  courseId?: string;
  courseTitle?: string;
  totalLessons: number;
  readyLessons: number;
  error?: string;
  modelUsed?: string;
  planMs?: number;
  openingLessonMs?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProgressReportSubjectRow {
  subject: string;
  isCustomSubject: boolean;
  studyMinutes: number;
  lessonsCompleted: number;
  quizzesCompleted: number;
  averageQuizScore: number | null;
  masteryScore: number | null;
  masteryState: TopicMasteryStatus;
}

export interface ProgressReportData {
  period: 'weekly' | 'monthly';
  periodLabel: string;
  dateRangeStart: string;
  dateRangeEnd: string;
  generatedAt: string;
  student: {
    fullName: string;
    classOrGrade: string;
    educationSystem: string;
    dailyMinutesGoal: number;
    emailVerified: boolean;
  };
  measuredMetrics: {
    studyMinutes: number;
    previousPeriodMinutes: number;
    studyMinutesDeltaPct: number | null;
    lessonsCompleted: number;
    previousLessonsCompleted: number;
    teachingStepsCompleted: number;
    quizzesCompleted: number;
    averageQuizScore: number | null;
    previousAverageQuizScore: number | null;
    activeDays: number;
    totalDaysInPeriod: number;
    consistencyPercent: number;
    currentStreakDays: number;
    focusMinutes: number;
    flashcardsReviewed: number;
  };
  masteryBreakdown: {
    mastered: TopicMastery[];
    proficient: TopicMastery[];
    developing: TopicMastery[];
    learning: TopicMastery[];
    needsRevision: TopicMastery[];
    notStartedCount: number;
  };
  subjectBreakdown: ProgressReportSubjectRow[];
  strengths: string[];
  weakAreas: { topic: string; subject: string; score: number; reason: string }[];
  dailySeries: { date: string; label: string; minutes: number; lessons: number }[];
  recommendations: {
    title: string;
    detail: string;
    source: 'measured_analysis' | 'ai_recommendation';
  }[];
}

export interface RetentionDecayAlert {
  subject: string;
  topic: string;
  currentScore: number;
  daysSinceLastReview: number;
  estimatedRetentionPct: number;
  urgency: 'high' | 'moderate';
  recommendedAction: string;
}

export interface PrerequisiteChainItem {
  targetTopic: string;
  targetSubject: string;
  targetScore: number;
  likelyRootPrerequisite: string;
  rationale: string;
  bridgeActionLabel: string;
}

export interface PersonalLearningTwin {
  generatedAt: string;
  learnerArchetype: string;
  preferredTeachingStyle: TeacherTeachingStyle;
  recommendedTeachingStyle: TeacherTeachingStyle;
  recommendedStyleReason: string;
  preferredPace: 'gentle' | 'balanced' | 'accelerated';
  voiceSpeed: number;
  voiceLanguage: string;
  autoSpeakTeacher: boolean;
  masterySummary: {
    overallMasteryScore: number;
    measuredTopicsCount: number;
    masteredCount: number;
    developingCount: number;
    needsAttentionCount: number;
  };
  learningVelocity: {
    lessonsPerWeek: number;
    minutesLast7Days: number;
    activeDaysLast7: number;
    consistencyPercent: number;
    velocityLabel: 'Steady' | 'Accelerating' | 'Building Momentum' | 'Paused';
  };
  confidenceCalibration: {
    averageSelfConfidence: number | null;
    averageMeasuredAccuracy: number | null;
    overallCalibration: 'well_calibrated' | 'overconfident_trend' | 'underconfident_trend' | 'uncalibrated';
    topics: TopicConfidenceCalibration[];
  };
  retentionDecayAlerts: RetentionDecayAlert[];
  prerequisiteChains: PrerequisiteChainItem[];
  misconceptions: MisconceptionRecord[];
  strengths: string[];
  weakAreas: { subject: string; topic: string; score: number; status: TopicMasteryStatus }[];
}

export type ExamFormatType =
  | 'school_board'
  | 'university_midterm'
  | 'competitive_certification'
  | 'custom_mock';

export interface ExamQuestion {
  id: string;
  type: 'mcq' | 'short_answer' | 'long_structured' | 'numerical' | 'code_debugging';
  topic: string;
  maxMarks: number;
  difficulty: 'foundational' | 'intermediate' | 'advanced';
  prompt: string;
  options?: string[];
  codeSnippet?: string;
  markingScheme: string[];
  referenceAnswer: string;
  hint?: string;
}

export interface ExamSession {
  id: string;
  title: string;
  subject: string;
  examFormat: ExamFormatType;
  durationMinutes: number;
  totalMarks: number;
  disclaimer: string;
  questions: ExamQuestion[];
  createdAt: string;
}

export interface ExamQuestionGrade {
  questionId: string;
  marksAwarded: number;
  maxMarks: number;
  isCorrect: boolean;
  stepFeedback: string[];
  misconceptionCategory?: MisconceptionCategory | null;
  misconceptionSummary?: string | null;
  modelAnswer: string;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  title: string;
  subject: string;
  examFormat: ExamFormatType;
  answers: Record<string, string>;
  durationSecondsSpent: number;
  totalAwarded: number;
  totalMarks: number;
  scorePercent: number;
  grades: ExamQuestionGrade[];
  overallSummary: string;
  weakTopics: string[];
  completedAt: string;
}

export interface DocumentComparisonResult {
  documentTitles: string[];
  sharedThemes: string[];
  keyDifferences: string[];
  potentialContradictions: string[];
  unifiedSynthesis: string;
  citations: { documentTitle: string; note: string }[];
  generatedAt: string;
}

export interface StudyGuideArtifact {
  id: string;
  documentId: string;
  documentTitle: string;
  subject: string;
  markdownContent: string;
  createdAt: string;
}

export interface UserWorkspaceData {
  courses: Course[];
  customSubjects?: CustomSubject[];
  lastLearningPosition?: LastLearningPosition | null;
  courseJobs?: CourseGenerationJob[];
  learningPaths?: LearningPath[];
  tutorSessions: TutorSession[];
  quizAttempts: QuizAttempt[];
  examAttempts?: ExamAttempt[];
  knowledgeGaps: KnowledgeGap[];
  flashcards: Flashcard[];
  notes: StudyNote[];
  documents: StudyDocument[];
  studyGuides?: StudyGuideArtifact[];
  studyTasks: StudyTask[];
  focusSessions?: FocusSession[];
  learningGoals?: LearningGoal[];
  savedResourceIds?: string[];
  libraryCollections?: LibraryCollection[];
  notifications?: AppNotification[];
  notificationPreferences?: NotificationPreferences;
  supportTickets?: SupportTicket[];
  securityAuditLog?: SecurityAuditEntry[];
  dismissedRecommendationIds?: string[];
  contentReports?: ContentReport[];
  aiUsage?: AIUsageStats;
  activityLog: ActivityEvent[];
}

export interface CuratedCatalogCourse {
  id: string;
  title: string;
  subject: string;
  category: string;
  description: string;
  publisher: string;
  url: string;
  license: string;
  attribution: string;
  estimatedTotalHours: number;
  prerequisites: string[];
  modules: {
    title: string;
    description: string;
    chapters: {
      title: string;
      description: string;
      lessons: {
        title: string;
        objective: string;
        estimatedMinutes: number;
        difficulty: 'foundational' | 'intermediate' | 'advanced';
      }[];
    }[];
  }[];
}
