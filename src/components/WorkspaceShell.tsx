import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Bot,
  Brain,
  CalendarDays,
  ChartNoAxesCombined,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Compass,
  Files,
  HelpCircle,
  House,
  Layers,
  Library,
  Loader2,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  Route,
  Search,
  Settings,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  TriangleAlert,
  Trophy,
  X,
} from 'lucide-react';
import type { ThemeMode, UserPublic, UserWorkspaceData } from '../../shared/types';
import { api, type PortableAccountBackup } from '../lib/api';
import type { CloudSyncStatus } from '../lib/firestoreSync';
import { EduNovaLogo } from './ui/Primitives';
import { DashboardView, type WorkspaceTab } from './workspace/DashboardView';

const CoursesStudioView = lazy(() =>
  import('./workspace/CoursesStudioView').then((m) => ({ default: m.CoursesStudioView }))
);
const FocusModeView = lazy(() =>
  import('./workspace/FocusModeView').then((m) => ({ default: m.FocusModeView }))
);
const HelpSupportView = lazy(() =>
  import('./workspace/HelpSupportView').then((m) => ({ default: m.HelpSupportView }))
);
const LearningPathsView = lazy(() =>
  import('./workspace/LearningPathsView').then((m) => ({ default: m.LearningPathsView }))
);
const LearningTwinView = lazy(() =>
  import('./workspace/LearningTwinView').then((m) => ({ default: m.LearningTwinView }))
);
const LessonEnvironmentView = lazy(() =>
  import('./workspace/LessonEnvironmentView').then((m) => ({ default: m.LessonEnvironmentView }))
);
const PlannerAnalyticsSettingsView = lazy(() =>
  import('./workspace/PlannerAnalyticsSettingsView').then((m) => ({
    default: m.PlannerAnalyticsSettingsView,
  }))
);
const QuizzesAndGapsView = lazy(() =>
  import('./workspace/QuizzesAndGapsView').then((m) => ({ default: m.QuizzesAndGapsView }))
);
const ResourceDiscoveryView = lazy(() =>
  import('./workspace/ResourceDiscoveryView').then((m) => ({ default: m.ResourceDiscoveryView }))
);
const StudyToolsView = lazy(() =>
  import('./workspace/StudyToolsView').then((m) => ({ default: m.StudyToolsView }))
);
const TutorView = lazy(() =>
  import('./workspace/TutorView').then((m) => ({ default: m.TutorView }))
);

interface WorkspaceShellProps {
  user: UserPublic;
  workspace: UserWorkspaceData;
  theme: ThemeMode;
  cloudSyncStatus?: CloudSyncStatus;
  onForceCloudSync?: () => Promise<void>;
  onCreateCloudBackup?: (label?: string) => Promise<void>;
  onRestoreAccountBackup?: (backup: PortableAccountBackup) => Promise<void>;
  initialTab?: WorkspaceTab;
  initialCourseId?: string | null;
  initialLessonId?: string;
  initialCourseTopic?: string;
  onLocationChange?: (tab: WorkspaceTab, courseId?: string | null, lessonId?: string) => void;
  onClearInitialTopic: () => void;
  onToggleTheme: () => void;
  onUserUpdated: (user: UserPublic) => void;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onRetakeAssessment: () => void;
  onSignOut: () => void;
  onAccountDeleted: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const NAV_GROUPS: {
  label: string;
  items: {
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tag?: string;
    showGapCount?: boolean;
  }[];
}[] = [
  {
    label: 'LEARN',
    items: [
      { id: 'home', label: 'Home', icon: House },
      { id: 'courses', label: 'Courses', icon: BookOpen },
      { id: 'paths', label: 'Learning Paths', icon: Route },
      { id: 'tutor', label: 'AI Tutor', icon: Sparkles, tag: '+AI' },
      { id: 'resources', label: 'Resources', icon: Compass },
    ],
  },
  {
    label: 'ASSESS & RETAIN',
    items: [
      { id: 'quizzes', label: 'Quizzes', icon: ClipboardCheck },
      { id: 'gaps', label: 'Knowledge Gaps', icon: TriangleAlert, showGapCount: true },
      { id: 'flashcards', label: 'Flashcards', icon: Layers },
    ],
  },
  {
    label: 'STUDY WORKSPACE',
    items: [
      { id: 'notes', label: 'Notes', icon: NotebookPen },
      { id: 'documents', label: 'Documents', icon: Files },
      { id: 'planner', label: 'Planner', icon: CalendarDays },
      { id: 'focus', label: 'Focus Mode', icon: Timer },
      { id: 'library', label: 'Library', icon: Library },
    ],
  },
  {
    label: 'INTELLIGENCE',
    items: [
      { id: 'twin', label: 'Learning Twin', icon: Brain },
      { id: 'analytics', label: 'Analytics', icon: ChartNoAxesCombined },
      { id: 'achievements', label: 'Achievements', icon: Trophy },
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'help', label: 'Help & Support', icon: HelpCircle },
    ],
  },
];

const TAB_TITLES: Record<WorkspaceTab, string> = {
  home: 'Home',
  tutor: 'AI Tutor',
  courses: 'Courses',
  paths: 'Learning Paths',
  lesson: 'Lesson Environment',
  quizzes: 'Quizzes',
  gaps: 'Knowledge Gaps',
  flashcards: 'Flashcards',
  notes: 'Notes',
  documents: 'Documents',
  planner: 'Planner',
  focus: 'Focus Mode',
  resources: 'Resources',
  twin: 'Learning Twin',
  analytics: 'Analytics',
  library: 'Library',
  achievements: 'Achievements',
  settings: 'Settings',
  help: 'Help & Support',
};

interface SearchHit {
  id: string;
  type: 'Course' | 'Lesson' | 'Path' | 'Note' | 'Document' | 'Flashcard';
  title: string;
  subtitle: string;
  action: () => void;
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

function getLearnerStageLabel(user: UserPublic): string {
  const stage =
    user.profile.classOrGrade ||
    user.profile.currentStageLabel ||
    user.profile.educationBackground.replace(/_/g, ' ');
  const sys = user.profile.educationSystem;
  return sys ? `${stage} · ${sys}` : stage;
}

export function WorkspaceShell({
  user,
  workspace,
  theme,
  cloudSyncStatus,
  onForceCloudSync,
  onCreateCloudBackup,
  onRestoreAccountBackup,
  initialTab,
  initialCourseId,
  initialLessonId,
  initialCourseTopic,
  onLocationChange,
  onClearInitialTopic,
  onToggleTheme,
  onUserUpdated,
  onWorkspaceUpdated,
  onRetakeAssessment,
  onSignOut,
  onAccountDeleted,
  onNotify,
}: WorkspaceShellProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    initialCourseTopic ? 'courses' : initialTab || 'home'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const stageLabel = useMemo(() => getLearnerStageLabel(user), [user]);
  const openGapsCount = useMemo(
    () => (workspace.knowledgeGaps || []).filter((g) => g.severity !== 'resolved').length,
    [workspace.knowledgeGaps]
  );

  // Ctrl+K / Cmd+K focuses global workspace search
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen && !notifOpen && !searchFocused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (notifOpen) setNotifOpen(false);
        if (mobileNavOpen) setMobileNavOpen(false);
        if (searchFocused) setSearchFocused(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        notifOpen &&
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [mobileNavOpen, notifOpen, searchFocused]);

  // Contextual navigation payloads
  const [activeCourseId, setActiveCourseId] = useState<string | null>(initialCourseId || null);
  const [activeLessonId, setActiveLessonId] = useState<string | undefined>(initialLessonId);
  const [coursePrefill, setCoursePrefill] = useState<string>(initialCourseTopic || '');
  const [tutorPrefill, setTutorPrefill] = useState<string>('');
  const [quizPrefill, setQuizPrefill] = useState<{
    topic: string;
    subject: string;
    sourceContext?: string;
  } | null>(null);

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTab(initialTab);
    }
    if (initialCourseId !== undefined && initialCourseId !== activeCourseId) {
      setActiveCourseId(initialCourseId);
    }
    if (initialLessonId !== activeLessonId) {
      setActiveLessonId(initialLessonId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab, initialCourseId, initialLessonId]);

  const activeCourse = workspace.courses.find((c) => c.id === activeCourseId) || null;
  const notifications = workspace.notifications || [];
  const unreadCount = notifications.filter((n) => !n.read).length;

  function openCourse(courseId: string, lessonId?: string) {
    setActiveCourseId(courseId);
    setActiveLessonId(lessonId);
    setActiveTab('lesson');
    onLocationChange?.('lesson', courseId, lessonId);
  }

  function handleNavigate(tab: WorkspaceTab) {
    setActiveTab(tab);
    setMobileNavOpen(false);
    setNotifOpen(false);
    onLocationChange?.(
      tab,
      tab === 'lesson' ? activeCourseId : null,
      tab === 'lesson' ? activeLessonId : undefined
    );
  }

  const searchHits = useMemo<SearchHit[]>(() => {
    const q = globalQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits: SearchHit[] = [];

    for (const c of workspace.courses) {
      if (c.title.toLowerCase().includes(q) || c.subject.toLowerCase().includes(q)) {
        hits.push({
          id: `c_${c.id}`,
          type: 'Course',
          title: c.title,
          subtitle: c.subject,
          action: () => openCourse(c.id),
        });
      }
      for (const m of c.modules) {
        for (const ch of m.chapters) {
          for (const l of ch.lessons) {
            if (l.title.toLowerCase().includes(q)) {
              hits.push({
                id: `l_${l.id}`,
                type: 'Lesson',
                title: l.title,
                subtitle: c.title,
                action: () => openCourse(c.id, l.id),
              });
            }
          }
        }
      }
    }

    for (const p of workspace.learningPaths || []) {
      if (p.title.toLowerCase().includes(q) || p.subjectDomain.toLowerCase().includes(q)) {
        hits.push({
          id: `p_${p.id}`,
          type: 'Path',
          title: p.title,
          subtitle: p.subjectDomain,
          action: () => handleNavigate('paths'),
        });
      }
    }

    for (const n of workspace.notes) {
      if (n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)) {
        hits.push({
          id: `n_${n.id}`,
          type: 'Note',
          title: n.title,
          subtitle: n.subject,
          action: () => handleNavigate('notes'),
        });
      }
    }

    for (const d of workspace.documents) {
      if (d.title.toLowerCase().includes(q) || d.summary.toLowerCase().includes(q)) {
        hits.push({
          id: `d_${d.id}`,
          type: 'Document',
          title: d.title,
          subtitle: d.subject,
          action: () => handleNavigate('documents'),
        });
      }
    }

    for (const f of workspace.flashcards) {
      if (f.front.toLowerCase().includes(q) || f.deck.toLowerCase().includes(q)) {
        hits.push({
          id: `f_${f.id}`,
          type: 'Flashcard',
          title: f.front,
          subtitle: f.deck,
          action: () => handleNavigate('flashcards'),
        });
      }
    }

    return hits.slice(0, 8);
  }, [globalQuery, workspace]);

  async function handleReadNotif(notifId: string, destinationTab?: string) {
    try {
      const res = await api.markNotificationRead(notifId);
      onWorkspaceUpdated(res.workspace);
    } catch {
      // Ignore quietly
    }
    if (destinationTab) {
      handleNavigate(destinationTab as WorkspaceTab);
    }
  }

  async function handleReadAllNotifs() {
    try {
      const res = await api.markAllNotificationsRead();
      onWorkspaceUpdated(res.workspace);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to clear notifications.');
    }
  }

  async function handleDeleteNotif(notifId: string) {
    try {
      const res = await api.deleteNotification(notifId);
      onWorkspaceUpdated(res.workspace);
    } catch {
      // Ignore
    }
  }

  const renderSidebar = (collapsed: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div
        className={`pt-5 pb-4 ${
          collapsed ? 'px-2 flex flex-col items-center gap-2' : 'px-4 space-y-3'
        }`}
      >
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2'}`}>
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="cursor-pointer min-w-0"
            title="EduNova Home"
          >
            {collapsed ? (
              <EduNovaLogo size="sm" showWordmark={false} />
            ) : (
              <EduNovaLogo size="md" subtitle="AI-Powered Learning Hub" />
            )}
          </button>

          {!collapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!collapsed && stageLabel && (
          <div className="px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)]/70 border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] truncate w-fit max-w-full">
            {stageLabel}
          </div>
        )}
      </div>

      {collapsed && (
        <div className="hidden lg:flex justify-center pb-2">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Groups */}
      <nav
        className="flex-1 overflow-y-auto px-3 py-2 space-y-3.5 border-t border-[var(--border-subtle)]/70 pt-3"
        aria-label="Workspace navigation"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-0.5">
            {!collapsed && (
              <div className="px-3 text-[10px] font-bold tracking-[0.09em] text-[var(--text-muted)] mb-1">
                {group.label}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isSelected =
                activeTab === item.id || (activeTab === 'lesson' && item.id === 'courses');
              return (
                <button
                  key={item.id}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-current={isSelected ? 'page' : undefined}
                  onClick={() => handleNavigate(item.id)}
                  className={`relative w-full flex items-center ${
                    collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-3'
                  } py-2 rounded-xl text-[13px] transition-all duration-150 whitespace-nowrap cursor-pointer ${
                    isSelected
                      ? 'edunova-sidebar-active text-white font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/80 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 ${
                        isSelected ? 'text-white' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!collapsed && item.tag && !isSelected && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold tracking-tight text-white edunova-gradient shrink-0">
                      {item.tag}
                    </span>
                  )}

                  {!collapsed && item.showGapCount && openGapsCount > 0 && (
                    <span
                      className={`min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-mono font-bold tabular-nums inline-flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-white/25 text-white'
                          : 'bg-[#F3737C]/20 text-[#F68B82]'
                      }`}
                    >
                      {openGapsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom User Profile Card + Sign Out */}
      <div className="p-3 border-t border-[var(--border-subtle)] space-y-2.5 bg-[var(--bg-sidebar)]">
        {!collapsed && (
          <button
            type="button"
            onClick={() => handleNavigate('settings')}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[var(--bg-elevated)]/80 transition-colors cursor-pointer text-left"
          >
            <div className="w-9 h-9 rounded-full edunova-gradient text-white text-xs font-extrabold inline-flex items-center justify-center shrink-0 shadow-sm">
              {getInitials(user.profile.fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-bold text-[var(--text-primary)] truncate leading-tight">
                {user.profile.fullName}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {user.email}
              </div>
            </div>
          </button>
        )}
        <button
          type="button"
          onClick={onSignOut}
          title={collapsed ? 'Sign Out' : undefined}
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-center gap-2 px-3'
          } py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--semantic-error)]/45 hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/8 transition-colors cursor-pointer`}
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && 'Sign Out'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[var(--bg-card)] focus:text-[var(--text-primary)] focus:border focus:border-[var(--accent-primary)] focus:shadow-lg text-xs font-semibold"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[244px]'
        }`}
      >
        {renderSidebar(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation"
          className="fixed inset-0 z-50 lg:hidden bg-black/65 backdrop-blur-xs flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileNavOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] h-full shadow-2xl">
            {renderSidebar(false)}
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Context Header matching reference */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-7 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)]/85 backdrop-blur-xl flex items-center justify-between gap-4">
          {/* Left: Mobile Trigger + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                className="font-medium hover:text-[var(--text-primary)] transition-colors cursor-pointer whitespace-nowrap"
              >
                EduNova
              </button>
              <span aria-hidden="true" className="opacity-50">/</span>
              <span className="font-semibold text-[var(--text-primary)] whitespace-nowrap">
                {TAB_TITLES[activeTab]}
              </span>
              {stageLabel && (
                <>
                  <span aria-hidden="true" className="opacity-50 hidden xl:inline">/</span>
                  <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] whitespace-nowrap">
                    {stageLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Center: Sleek Global Search with Ctrl+K */}
          <div className="relative flex-1 max-w-lg mx-auto">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={globalQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setGlobalQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setSearchFocused(false);
                }}
                placeholder="Search courses, lessons, notes, documents..."
                aria-label="Global workspace search"
                aria-expanded={searchFocused && globalQuery.trim().length >= 2}
                className="w-full pl-10 pr-3 sm:pr-16 py-2 rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15 transition-all"
              />
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)] absolute right-2.5 pointer-events-none">
                Ctrl + K
              </kbd>
            </div>

            {searchFocused && globalQuery.trim().length >= 2 && (
              <div className="absolute left-0 right-0 mt-2 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-strong)] shadow-2xl overflow-hidden z-50">
                {searchHits.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-[var(--text-muted)]">
                    No matching workspace items for &ldquo;{globalQuery.trim()}&rdquo;.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
                    {searchHits.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          hit.action();
                          setGlobalQuery('');
                          setSearchFocused(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-[var(--bg-elevated)] flex items-center justify-between gap-3 cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {hit.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {hit.subtitle}
                          </div>
                        </div>
                        <span className="text-[10px] font-mono font-semibold uppercase text-[var(--accent-cyan)] shrink-0">
                          {hit.type}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Primary AI Tutor CTA, Notifications, Theme Toggle, Avatar */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('tutor')}
              title="Open AI Tutor"
              className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white edunova-gradient edunova-cta-glow hover:brightness-105 transition-all whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Tutor
            </button>

            {/* Notifications Bell */}
            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                aria-label="Open notifications"
                aria-expanded={notifOpen}
                aria-haspopup="true"
                className="relative p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#F16063] text-[10px] font-mono font-bold text-white flex items-center justify-center shadow-sm">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-strong)] shadow-2xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleReadAllNotifs()}
                        className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                      No notifications yet. Completed courses, quiz results, and roadmaps will appear here.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
                      {notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 flex items-start justify-between gap-3 ${
                            n.read ? 'opacity-70' : 'bg-[var(--accent-primary)]/8'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleReadNotif(n.id, n.destinationTab)}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <div className="text-xs font-bold text-[var(--text-primary)]">
                              {n.title}
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                              {n.message}
                            </p>
                            <div className="text-[10px] text-[var(--text-muted)] mt-1 font-mono">
                              {new Date(n.createdAt).toLocaleString()}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteNotif(n.id)}
                            aria-label="Delete notification"
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-error)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              title={`${user.profile.fullName} — Account & Settings`}
              className="hidden sm:inline-flex w-8 h-8 rounded-full edunova-gradient text-white text-[11px] font-extrabold items-center justify-center ring-2 ring-[var(--accent-primary)]/30 hover:ring-[var(--accent-primary)]/60 transition-all cursor-pointer shrink-0"
            >
              {getInitials(user.profile.fullName)}
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-7 py-6 sm:py-7 focus:outline-none"
        >
          <Suspense
            fallback={
              <div
                role="status"
                aria-live="polite"
                className="min-h-[320px] flex flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]"
              >
                <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
                <span>Loading learning module...</span>
              </div>
            }
          >
            {activeTab === 'home' && (
              <DashboardView
                user={user}
                workspace={workspace}
                onNavigate={handleNavigate}
                onOpenCourse={openCourse}
                onQuickGenerateCourse={(topic) => {
                  setCoursePrefill(topic);
                  setActiveTab('courses');
                }}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onNotify={onNotify}
                onToggleTask={async (taskId, completed) => {
                  try {
                    const res = await api.toggleStudyTask(taskId, completed);
                    onWorkspaceUpdated(res.workspace);
                  } catch (err) {
                    onNotify('error', err instanceof Error ? err.message : 'Unable to update task.');
                  }
                }}
              />
            )}

            {activeTab === 'courses' && (
              <CoursesStudioView
                user={user}
                workspace={workspace}
                initialSubTab="my_courses"
                prefillTopic={coursePrefill}
                onClearPrefill={() => {
                  setCoursePrefill('');
                  onClearInitialTopic();
                }}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onOpenCourse={openCourse}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'paths' && (
              <LearningPathsView
                user={user}
                workspace={workspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onGenerateCourseForMilestone={(topic) => {
                  setCoursePrefill(topic);
                  setActiveTab('courses');
                }}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'twin' && (
              <LearningTwinView
                user={user}
                workspace={workspace}
                onUserUpdated={onUserUpdated}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onNavigateTab={(tab) => handleNavigate(tab as WorkspaceTab)}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'focus' && (
              <FocusModeView
                workspace={workspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'resources' && (
              <ResourceDiscoveryView
                workspace={workspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'lesson' && activeCourse && (
              <LessonEnvironmentView
                course={activeCourse}
                initialLessonId={activeLessonId}
                onLessonChange={(lessonId) => {
                  setActiveLessonId(lessonId);
                  onLocationChange?.('lesson', activeCourse.id, lessonId);
                }}
                onBackToCourses={() => handleNavigate('courses')}
                onWorkspaceUpdated={(ws, updatedUser) => {
                  onWorkspaceUpdated(ws);
                  if (updatedUser) onUserUpdated(updatedUser as UserPublic);
                }}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'lesson' && !activeCourse && (
              <CoursesStudioView
                user={user}
                workspace={workspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onOpenCourse={openCourse}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'tutor' && (
              <TutorView
                workspace={workspace}
                prefillPrompt={tutorPrefill}
                onClearPrefill={() => setTutorPrefill('')}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onNotify={onNotify}
              />
            )}

            {(activeTab === 'quizzes' || activeTab === 'gaps') && (
              <QuizzesAndGapsView
                mode={activeTab}
                user={user}
                workspace={workspace}
                prefillTopic={quizPrefill}
                onClearPrefill={() => setQuizPrefill(null)}
                onWorkspaceUpdated={(ws, updatedUser) => {
                  onWorkspaceUpdated(ws);
                  if (updatedUser) onUserUpdated(updatedUser);
                }}
                onLaunchRemediationCourse={(topic) => {
                  setCoursePrefill(topic);
                  setActiveTab('courses');
                }}
                onAskTutorAboutGap={(prompt) => {
                  setTutorPrefill(prompt);
                  setActiveTab('tutor');
                }}
                onNotify={onNotify}
              />
            )}

            {(activeTab === 'flashcards' ||
              activeTab === 'notes' ||
              activeTab === 'documents') && (
              <StudyToolsView
                mode={activeTab}
                workspace={workspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onLaunchQuizFromContext={(topic, subject, sourceContext) => {
                  setQuizPrefill({ topic, subject, sourceContext });
                  setActiveTab('quizzes');
                }}
                onLaunchCourseFromDocument={(topic) => {
                  setCoursePrefill(topic);
                  setActiveTab('courses');
                }}
                onNotify={onNotify}
              />
            )}

            {(activeTab === 'planner' ||
              activeTab === 'analytics' ||
              activeTab === 'library' ||
              activeTab === 'achievements' ||
              activeTab === 'settings') && (
              <PlannerAnalyticsSettingsView
                mode={activeTab}
                user={user}
                workspace={workspace}
                theme={theme}
                cloudSyncStatus={cloudSyncStatus}
                onForceCloudSync={onForceCloudSync}
                onCreateCloudBackup={onCreateCloudBackup}
                onRestoreAccountBackup={onRestoreAccountBackup}
                onToggleTheme={onToggleTheme}
                onUserUpdated={onUserUpdated}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onOpenCourse={(courseId) => openCourse(courseId)}
                onNavigate={handleNavigate}
                onRetakeAssessment={onRetakeAssessment}
                onAccountDeleted={onAccountDeleted}
                onNotify={onNotify}
              />
            )}

            {activeTab === 'help' && (
              <HelpSupportView
                user={user}
                workspace={workspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onNotify={onNotify}
              />
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
