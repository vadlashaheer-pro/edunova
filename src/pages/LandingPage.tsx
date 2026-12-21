import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ClipboardCheck,
  Compass,
  Files,
  Layers,
  Menu,
  Moon,
  NotebookPen,
  Route,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { CuratedCatalogCourse, ThemeMode } from '../../shared/types';
import { api, type LandingCoursePreview } from '../lib/api';
import { Button, Card, EduNovaLogo, Input, Modal, StatusLabel } from '../components/ui/Primitives';

interface LandingPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenAuth: (mode: 'login' | 'register', prefillTopic?: string) => void;
}

const SAMPLE_TOPICS = [
  'Learn physics from the basics to advanced concepts',
  'Python programming for data structures & algorithms',
  'Foundations of human molecular biology',
  'Linear algebra with geometric intuition',
];

const FAQ_ITEMS = [
  {
    q: 'What is EduNova?',
    a: 'EduNova is an AI-powered personalised learning ecosystem. Instead of giving every student the same static syllabus, EduNova assesses what you actually understand, identifies prerequisites, generates complete structured courses on demand, and supports you with an adaptive AI tutor, quizzes, flashcards, notes, and study planning.',
  },
  {
    q: 'Is EduNova free?',
    a: 'Yes. EduNova is designed as a free-first learning platform. Core learning capabilities—adaptive assessment, AI course generation, tutoring, quizzes, flashcards, notes, document analysis, and progress tracking—are available without requiring a subscription.',
  },
  {
    q: 'Can I learn subjects outside my school curriculum?',
    a: 'Absolutely. Your grade, degree, or age only helps provide initial context—it never sets a ceiling on what you can explore. An eighth-grade student interested in astrophysics or a professional learning philosophy can study any topic with prerequisite bridges automatically included.',
  },
  {
    q: 'Can EduNova create complete courses?',
    a: 'Yes. When you enter a topic, EduNova interprets your learning objective, analyzes prerequisites against your Knowledge Profile, plans a multi-module curriculum (Modules → Chapters → Lessons), and generates substantive lessons with worked examples, practice checks, and summaries persisted to your account.',
  },
  {
    q: 'How does student-level detection work?',
    a: 'Rather than asking you to pick a vague label like beginner or advanced, EduNova runs an adaptive diagnostic assessment that adjusts question difficulty up or down based on your answers. Every topic in your Knowledge Profile distinguishes measured evidence from topics not yet assessed.',
  },
  {
    q: 'Can I use EduNova for programming?',
    a: 'Yes. EduNova generates structured computer science and programming courses (Python, TypeScript, algorithms, systems) with annotated code walkthroughs, debugging examples, and conceptual exercises.',
  },
  {
    q: 'Can I upload study documents?',
    a: 'Yes. Inside your workspace, you can upload or paste study notes, lecture transcripts, or Markdown/text documents. EduNova extracts structured summaries, key concepts, prerequisite links, and turns them into quizzes or spaced-repetition flashcards.',
  },
  {
    q: 'Does EduNova support mobile devices?',
    a: 'Yes. Every view—including the landing experience, course reader, AI tutor, quizzes, and flashcard review—is engineered responsively for desktops, tablets, and mobile screens.',
  },
  {
    q: 'Can I track my learning progress?',
    a: 'Yes. Your Analytics and Knowledge Profile track real completed lessons, quiz accuracy, detected knowledge gaps, flashcard retention reviews, and logged study time. EduNova never invents placeholder scores.',
  },
];

const PLATFORM_FEATURES = [
  {
    icon: Compass,
    title: 'Adaptive Learning',
    desc: 'Diagnostic questioning adapts in real time to uncover what you truly know and what prerequisites to bridge first.',
  },
  {
    icon: BookOpen,
    title: 'Independent AI Course Generation',
    desc: 'Turn any learning goal into a structured hierarchy of modules, chapters, substantive lessons, examples, and assessments.',
  },
  {
    icon: Bot,
    title: 'Contextual AI Tutoring',
    desc: 'Switch between Adaptive Explanations, Socratic Hints, Worked Examples, Prerequisite Bridges, and Exam Coaching.',
  },
  {
    icon: ClipboardCheck,
    title: 'Evidence-Based Quizzes',
    desc: 'Mixed-format diagnostic quizzes with post-submission reasoning, misconception identification, and mastery updates.',
  },
  {
    icon: ChartNoAxesCombined,
    title: 'Knowledge Gap Detection',
    desc: 'Pinpoint exact conceptual weaknesses from assessment and quiz performance and launch targeted remediation immediately.',
  },
  {
    icon: Layers,
    title: 'Spaced-Repetition Flashcards',
    desc: 'Convert lessons, notes, or documents into active-recall decks scheduled with adaptive SM-2 review intervals.',
  },
  {
    icon: NotebookPen,
    title: 'Connected Study Notes',
    desc: 'Capture structured markdown notes linked directly to courses and lessons, searchable across your library.',
  },
  {
    icon: Files,
    title: 'Study Document Analysis',
    desc: 'Upload text or lecture notes to extract concise summaries, key concepts, prerequisites, and review questions.',
  },
  {
    icon: CalendarDays,
    title: 'Intelligent Study Planning',
    desc: 'Generate realistic study schedules calibrated to your daily availability, active courses, and priority knowledge gaps.',
  },
  {
    icon: Route,
    title: 'Verified Learning Analytics',
    desc: 'Inspect real topic mastery, quiz progression, and study consistency grounded strictly in your completed learning activity.',
  },
];

export function LandingPage({ theme, onToggleTheme, onOpenAuth }: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroTab, setHeroTab] = useState<'course' | 'tutor' | 'mastery'>('course');

  // Live AI Course Generator Demo state
  const [demoTopic, setDemoTopic] = useState('Learn physics from the basics to advanced concepts');
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<LandingCoursePreview | null>(null);

  // Catalog discovery state
  const [categories, setCategories] = useState<{ id: string; name: string; description: string }[]>([]);
  const [curatedCourses, setCuratedCourses] = useState<CuratedCatalogCourse[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [catalogSearch, setCatalogSearch] = useState('');

  // FAQ & Legal modal state
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [infoModal, setInfoModal] = useState<'privacy' | 'terms' | 'contact' | 'help' | null>(null);

  useEffect(() => {
    api
      .getCatalog()
      .then((res) => {
        setCategories(res.categories);
        setCuratedCourses(res.curatedCourses);
      })
      .catch(() => {
        // Silently keep empty until retried
      });
  }, []);

  async function handleRunDemo(topicToRun?: string) {
    const query = (topicToRun ?? demoTopic).trim();
    if (query.length < 2) return;
    setDemoTopic(query);
    setDemoLoading(true);
    setDemoError(null);
    try {
      const res = await api.demoPreview(query);
      setDemoResult(res.preview);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Unable to generate preview right now.');
    } finally {
      setDemoLoading(false);
    }
  }

  const filteredCurated = curatedCourses.filter((c) => {
    const matchesCat = selectedCategory === 'all' || c.category === selectedCategory;
    const q = catalogSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      c.title.toLowerCase().includes(q) ||
      c.subject.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div id="home" className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Sticky Navigation Header */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)]/85 backdrop-blur-xl">
        <div className="max-w-[1240px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="#home" className="shrink-0">
            <EduNovaLogo size="md" subtitle="AI-Powered Learning Hub" />
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[var(--text-secondary)]">
            <a href="#home" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              Home
            </a>
            <a href="#explore" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              Explore Courses
            </a>
            <a href="#tutor" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              AI Tutor
            </a>
            <a href="#features" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#about" className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0">
              About
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button variant="ghost" size="sm" onClick={() => onOpenAuth('login')}>
              Log in
            </Button>
            <Button variant="primary" size="sm" onClick={() => onOpenAuth('register')}>
              Get Started
            </Button>
          </div>

          <button
            type="button"
            className="md:hidden p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-6 py-4 space-y-3">
            <div className="flex flex-col gap-2 text-sm font-medium text-[var(--text-secondary)]">
              <a href="#home" onClick={() => setMobileMenuOpen(false)} className="py-1.5">Home</a>
              <a href="#explore" onClick={() => setMobileMenuOpen(false)} className="py-1.5">Explore Courses</a>
              <a href="#tutor" onClick={() => setMobileMenuOpen(false)} className="py-1.5">AI Tutor</a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5">Features</a>
              <a href="#about" onClick={() => setMobileMenuOpen(false)} className="py-1.5">About</a>
            </div>
            <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <Button variant="outline" size="sm" onClick={onToggleTheme}>
                {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onOpenAuth('login')}>
                Log in
              </Button>
              <Button variant="primary" size="sm" className="flex-1" onClick={() => onOpenAuth('register')}>
                Get Started
              </Button>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-[var(--border-subtle)]">
        <div
          className="pointer-events-none absolute inset-x-0 -top-40 h-[420px] opacity-25 dark:opacity-30 blur-3xl"
          style={{
            background:
              'radial-gradient(ellipse 65% 55% at 50% 10%, rgba(128,101,242,0.45), rgba(90,140,255,0.22) 55%, transparent 80%)',
          }}
        />
        <div className="relative max-w-[1240px] mx-auto px-6 py-16 lg:py-24 grid lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-semibold text-[var(--accent-primary)] mb-4">
              Your Personal AI Learning Universe
            </p>
            <h1 className="text-4xl sm:text-5xl lg:text-[58px] font-extrabold tracking-tight leading-[1.08] text-[var(--text-primary)]">
              Learning Without Limits.
            </h1>
            <p className="mt-6 text-base sm:text-lg leading-relaxed text-[var(--text-secondary)] max-w-xl">
              Discover a smarter way to learn. Explore any subject, build personalised courses with
              AI, understand difficult concepts, and grow your knowledge at your own pace.
            </p>
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              Learn Smarter. Understand Deeper. Achieve More.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Button size="lg" variant="primary" onClick={() => onOpenAuth('register')}>
                Start Learning Free
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button
                size="lg"
                variant="secondary"
                onClick={() => {
                  document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                Explore Courses
              </Button>
            </div>

            <div className="mt-8 pt-6 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-muted)]">
              <span>Adaptive Knowledge Assessment</span>
              <span aria-hidden="true">·</span>
              <span>Independent AI Course Engine</span>
              <span aria-hidden="true">·</span>
              <span>Free-First Access</span>
            </div>
          </div>

          {/* Interactive Illustrative Workspace Preview */}
          <div className="lg:col-span-6 flex flex-col">
            <Card className="flex-1 flex flex-col overflow-hidden shadow-xl shadow-black/10">
              <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] flex items-center justify-between gap-4">
                <div className="text-xs text-[var(--text-secondary)] font-medium truncate">
                  Illustrative Workspace Preview · Complete Physics
                </div>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                  {(
                    [
                      ['course', 'Lesson'],
                      ['tutor', 'AI Tutor'],
                      ['mastery', 'Mastery'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setHeroTab(id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        heroTab === id
                          ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                {/* Course Progress Header */}
                <div>
                  <div className="flex items-center justify-between gap-4 text-xs text-[var(--text-secondary)] mb-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      AI-Generated Course · Module 2: Mechanics
                    </span>
                    <span className="font-mono tabular-nums text-[var(--accent-cyan)]">
                      Sample progress: 42%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                    <div className="h-full w-[42%] edunova-gradient rounded-full" />
                  </div>
                </div>

                {heroTab === 'course' && (
                  <div className="space-y-4">
                    <div>
                      <p className="text-xs text-[var(--text-muted)]">
                        Chapter 2 · Lesson 3 · 25 min · Prerequisite bridge included
                      </p>
                      <h3 className="text-lg font-bold text-[var(--text-primary)] mt-1">
                        Newton’s Second Law & Free-Body Analysis
                      </h3>
                      <p className="text-sm text-[var(--text-secondary)] mt-2 leading-relaxed">
                        Net force does not maintain velocity—it causes acceleration inversely
                        proportional to inertia. Before summing vectors, isolate every contact and
                        field force acting on the body.
                      </p>
                    </div>

                    <div className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] space-y-1">
                      <div className="text-[var(--accent-cyan)]">ΣF = m · a</div>
                      <div className="text-[var(--text-secondary)]">
                        Horizontal: F_applied − f_k = m · a_x
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        Vertical: N − m · g = 0
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                        <div className="font-semibold text-[var(--text-primary)]">Worked Example</div>
                        <p className="text-[var(--text-secondary)] mt-1">
                          Step-by-step inclined plane tension solved with vector decomposition.
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                        <div className="font-semibold text-[var(--text-primary)]">Practice Check</div>
                        <p className="text-[var(--text-secondary)] mt-1">
                          3 diagnostic problems that feed directly into your Knowledge Profile.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {heroTab === 'tutor' && (
                  <div className="space-y-3.5 text-sm">
                    <div className="p-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
                      <div className="text-xs text-[var(--text-muted)] mb-1">Student Question</div>
                      <p className="text-[var(--text-primary)]">
                        If a satellite is moving at constant speed in a circular orbit, why is there
                        still a net force acting on it?
                      </p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/25">
                      <div className="text-xs font-semibold text-[var(--accent-primary)] mb-1">
                        EduNova AI Tutor · Adaptive Explanation
                      </div>
                      <p className="text-[var(--text-primary)] leading-relaxed">
                        Velocity includes both speed and direction. Even when orbital speed stays
                        constant, the velocity vector rotates continuously inward toward Earth.
                        Changing direction requires centripetal acceleration a = v²/r, supplied by
                        gravity.
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-2.5">
                        Follow-up check: If gravity suddenly vanished, what path would the satellite
                        follow?
                      </p>
                    </div>
                  </div>
                )}

                {heroTab === 'mastery' && (
                  <div className="space-y-3.5">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Illustrative topic-level evidence (real workspaces compute this solely from
                      your verified assessments and quizzes):
                    </p>
                    {[
                      { topic: 'Vector Components', pct: 88, tone: 'success' as const, state: 'Strong' },
                      { topic: 'Kinematics Equations', pct: 76, tone: 'success' as const, state: 'Strong' },
                      { topic: 'Friction & Inclined Planes', pct: 54, tone: 'warning' as const, state: 'Needs practice' },
                      { topic: 'Rotational Dynamics', pct: 0, tone: 'neutral' as const, state: 'Not yet assessed' },
                    ].map((row) => (
                      <div key={row.topic} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[var(--text-primary)]">{row.topic}</span>
                          <div className="flex items-center gap-3">
                            <StatusLabel tone={row.tone} label={row.state} />
                            <span className="font-mono tabular-nums text-[var(--text-secondary)] w-9 text-right">
                              {row.pct > 0 ? `${row.pct}%` : '—'}
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                          <div
                            className="h-full rounded-full edunova-gradient-cyan"
                            style={{ width: `${row.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>Illustrative sample content — sign in to build your live profile</span>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Create your course →
                  </button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Product Introduction: Education That Adapts to You */}
      <section id="about" className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="max-w-2xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
            Education That Adapts to You.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-[var(--text-secondary)]">
            Conventional classrooms deliver identical lessons to learners with completely different
            foundations and curiosities. EduNova uses evidence-based assessments and your evolving
            learning history to remove artificial ceilings and guide you through the exact
            prerequisites you need.
          </p>
        </div>

        <div className="mt-12 grid md:grid-cols-3 gap-6">
          {[
            {
              num: '01.',
              title: 'Understand your level',
              body: 'Adaptive diagnostic assessments evaluate your actual conceptual understanding across topics—never boxing you in by grade, age, or a single quiz score.',
            },
            {
              num: '02.',
              title: 'Learn through personalised courses',
              body: 'Generate complete multi-module courses or study curated open-licensed curricula sequenced around your prerequisites, goals, and available study time.',
            },
            {
              num: '03.',
              title: 'Improve through continuous feedback',
              body: 'Every lesson check, quiz, flashcard review, and tutor conversation updates your Knowledge Profile so gaps are spotted early and closed permanently.',
            },
          ].map((block) => (
            <Card key={block.num} className="p-6 flex flex-col justify-between">
              <div>
                <div className="font-mono text-sm font-semibold text-[var(--accent-primary)]">
                  {block.num}
                </div>
                <h3 className="mt-3 text-lg font-bold text-[var(--text-primary)]">{block.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {block.body}
                </p>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* AI Course Generation Showcase (Live Gemini Preview) */}
      <section className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold text-[var(--accent-cyan)] mb-2">
              Independent AI Course Generation Engine
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
              Your Curiosity. An Entire Course.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[var(--text-secondary)]">
              Enter virtually any educational subject or learning goal. EduNova analyzes required
              prerequisites, structures modules, chapters, and lessons, and builds worked examples,
              practice problems, and assessments tailored to you.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunDemo();
              }}
              className="mt-6 space-y-3"
            >
              <label htmlFor="landing-demo-topic" className="block text-xs font-medium text-[var(--text-secondary)]">
                Try a live AI curriculum preview powered by Gemini
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <Input
                  id="landing-demo-topic"
                  value={demoTopic}
                  onChange={(e) => setDemoTopic(e.target.value)}
                  placeholder="What would you like to learn today?"
                />
                <Button type="submit" loading={demoLoading} variant="primary">
                  <Sparkles className="w-4 h-4" />
                  Preview
                </Button>
              </div>
            </form>

            <div className="mt-4 flex flex-wrap gap-2">
              {SAMPLE_TOPICS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleRunDemo(t)}
                  className="text-left text-xs px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)]/60 transition-colors cursor-pointer"
                >
                  {t}
                </button>
              ))}
            </div>

            {demoError && (
              <div className="mt-4 p-3.5 rounded-lg bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 text-xs text-[var(--semantic-error)]">
                {demoError}
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            <Card className="p-6">
              {demoLoading ? (
                <div className="space-y-4 py-6">
                  <div className="text-sm font-medium text-[var(--accent-primary)]">
                    Analyzing prerequisites and planning structured curriculum with Gemini...
                  </div>
                  <div className="space-y-2.5 animate-pulse">
                    <div className="h-5 w-2/3 rounded bg-[var(--bg-elevated)]" />
                    <div className="h-4 w-full rounded bg-[var(--bg-elevated)]" />
                    <div className="grid sm:grid-cols-2 gap-3 pt-2">
                      <div className="h-24 rounded-lg bg-[var(--bg-elevated)]" />
                      <div className="h-24 rounded-lg bg-[var(--bg-elevated)]" />
                      <div className="h-24 rounded-lg bg-[var(--bg-elevated)]" />
                      <div className="h-24 rounded-lg bg-[var(--bg-elevated)]" />
                    </div>
                  </div>
                </div>
              ) : demoResult ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
                    <div>
                      <div className="text-xs text-[var(--accent-cyan)] font-medium">
                        Live AI Curriculum Preview · {demoResult.subject} · Est.{' '}
                        <span className="font-mono tabular-nums">{demoResult.estimatedHours}h</span>
                      </div>
                      <h3 className="text-xl font-bold text-[var(--text-primary)] mt-1">
                        {demoResult.courseTitle}
                      </h3>
                      <p className="text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                        {demoResult.summary}
                      </p>
                    </div>
                  </div>

                  {demoResult.prerequisites.length > 0 && (
                    <div className="text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">Prerequisites checked: </span>
                      {demoResult.prerequisites.join(' · ')}
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 gap-4">
                    {demoResult.modules.map((mod, idx) => (
                      <div
                        key={mod.title}
                        className="p-4 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]"
                      >
                        <div className="text-xs font-mono text-[var(--accent-primary)]">
                          Module {idx + 1}
                        </div>
                        <div className="text-sm font-bold text-[var(--text-primary)] mt-1">
                          {mod.title}
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">{mod.focus}</p>
                        <ul className="mt-2.5 space-y-1 text-xs text-[var(--text-muted)]">
                          {mod.sampleLessons.slice(0, 3).map((les) => (
                            <li key={les} className="truncate">
                              – {les}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[var(--text-muted)]">
                      Sign up to generate full lessons, worked examples, and diagnostic quizzes for this course.
                    </span>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onOpenAuth('register', demoTopic)}
                    >
                      Generate Full Course
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="pb-4 border-b border-[var(--border-subtle)]">
                    <div className="text-xs text-[var(--text-muted)]">
                      Illustrative Example · Complete Physics Curriculum
                    </div>
                    <h3 className="text-xl font-bold text-[var(--text-primary)] mt-1">
                      Learn Physics from the Basics to Advanced Concepts
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                      Click “Preview” to run a real live Gemini curriculum plan on this topic or any
                      subject you type.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3.5">
                    {[
                      ['01. Foundations', 'Scientific observation, units, algebraic & graphical tools'],
                      ['02. Mechanics', 'Kinematics, Newton’s laws, energy, and momentum conservation'],
                      ['03. Waves', 'Oscillations, acoustics, interference, and geometric optics'],
                      ['04. Electricity & Magnetism', 'Fields, circuits, induction, and Maxwell’s synthesis'],
                      ['05. Thermodynamics', 'Temperature, heat engines, entropy, and statistical view'],
                      ['06. Modern Physics', 'Special relativity, wave-particle duality, and quantum states'],
                    ].map(([title, desc]) => (
                      <div
                        key={title}
                        className="p-3.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]"
                      >
                        <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">{desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      </section>

      {/* Course Discovery Showcase (15 Categories + Curated Open Resources) */}
      <section id="explore" className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
              Explore 15 Disciplines—Or Invent Your Own.
            </h2>
            <p className="mt-3 text-base text-[var(--text-secondary)]">
              Browse open-licensed curated courses with verified publisher attributions, or select
              any category to generate a personalised AI curriculum.
            </p>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search subjects or courses..."
              className="pl-10"
            />
          </div>
        </div>

        {/* Interactive Category Filter Buttons */}
        <div className="mt-8 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              selectedCategory === 'all'
                ? 'edunova-gradient text-white'
                : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            All Subjects ({categories.length || 15})
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                selectedCategory === cat.id
                  ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] border border-[var(--accent-primary)]/40'
                  : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Curated & Category Cards */}
        <div className="mt-8 grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredCurated.map((course) => (
            <Card key={course.id} className="p-5 flex flex-col justify-between">
              <div>
                <div className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                  <span className="text-[var(--accent-cyan)] font-medium">{course.subject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{course.publisher}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{course.estimatedTotalHours}h</span>
                </div>
                <h3 className="mt-2 text-base font-bold text-[var(--text-primary)]">
                  {course.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {course.description}
                </p>
              </div>
              <div className="mt-5 pt-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <span className="text-[11px] text-[var(--text-muted)]">
                  License: {course.license}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenAuth('register', course.title)}
                >
                  Start Sequence
                </Button>
              </div>
            </Card>
          ))}

          {/* Always offer instant AI Course Generation for the active category/search */}
          <Card className="p-5 flex flex-col justify-between bg-[var(--bg-elevated)]">
            <div>
              <div className="text-xs font-semibold text-[var(--accent-primary)]">
                Independent AI Course Engine
              </div>
              <h3 className="mt-2 text-base font-bold text-[var(--text-primary)]">
                {selectedCategory === 'all'
                  ? 'Generate a Custom Course on Any Topic'
                  : `Generate a Personalised ${
                      categories.find((c) => c.id === selectedCategory)?.name ?? ''
                    } Course`}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                Don’t see your exact topic? EduNova builds a structured curriculum with prerequisite
                analysis, complete lessons, worked examples, and assessments tailored to your profile.
              </p>
            </div>
            <div className="mt-5 pt-3.5 border-t border-[var(--border-subtle)]">
              <Button
                size="sm"
                variant="primary"
                className="w-full"
                onClick={() =>
                  onOpenAuth(
                    'register',
                    catalogSearch.trim() ||
                      categories.find((c) => c.id === selectedCategory)?.name ||
                      'Complete Physics'
                  )
                }
              >
                Generate My Course
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </Card>
        </div>
      </section>

      {/* AI Tutor Showcase */}
      <section id="tutor" className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold text-[var(--accent-primary)] mb-2">
              Adaptive AI Tutoring
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
              An Educator Who Meets You Where You Are.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[var(--text-secondary)]">
              Unlike generic chat tools, EduNova’s AI Tutor reads your active lesson and measured
              Knowledge Profile. Ask for a Socratic hint, a step-by-step derivation, or a
              prerequisite bridge whenever a concept feels unclear.
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-[var(--text-secondary)]">
              {[
                'Adapts depth and analogies to your demonstrated understanding',
                'Walks through worked examples line by line before testing recall',
                'Supports Socratic mode so you discover solutions rather than copy answers',
              ].map((pt) => (
                <li key={pt} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
            <div className="mt-7">
              <Button variant="primary" onClick={() => onOpenAuth('register')}>
                Open AI Tutor Workspace
              </Button>
            </div>
          </div>

          <div className="lg:col-span-7">
            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pb-3 border-b border-[var(--border-subtle)]">
                <span>Illustrative Tutor Dialogue · Calculus & Derivatives</span>
                <span>Mode: Worked Example</span>
              </div>

              <div className="p-4 rounded-lg bg-[var(--bg-secondary)] text-sm text-[var(--text-primary)]">
                <div className="text-xs text-[var(--text-muted)] mb-1">Student</div>
                Why do we multiply by the inner derivative when using the Chain Rule on sin(3x²)?
              </div>

              <div className="p-4 rounded-lg bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/20 text-sm space-y-3">
                <div className="text-xs font-semibold text-[var(--accent-primary)]">
                  EduNova AI Tutor
                </div>
                <p className="text-[var(--text-primary)] leading-relaxed">
                  Think of linked gears. When x changes slightly, the inner expression u = 3x²
                  changes at rate du/dx = 6x. Then the outer function sin(u) reacts to u at rate
                  cos(u). The total sensitivity is the product of both rates.
                </p>
                <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono text-xs space-y-1 text-[var(--text-primary)]">
                  <div>1. Let u = 3x² → du/dx = 6x</div>
                  <div>2. Outer derivative: d/du [sin(u)] = cos(u)</div>
                  <div>3. Multiply rates: d/dx [sin(3x²)] = cos(3x²) · 6x = 6x cos(3x²)</div>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Quick check: Using the same two-step split, what is the derivative of (2x + 1)⁴?
                </p>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Feature Showcase */}
      <section id="features" className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="max-w-2xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
            One Integrated Ecosystem for Deep Mastery.
          </h2>
          <p className="mt-3 text-base text-[var(--text-secondary)]">
            Every tool shares the same learner model so your assessments, lessons, notes,
            flashcards, and study schedule reinforce each other.
          </p>
        </div>

        <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-5 gap-5">
          {PLATFORM_FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <Card key={feat.title} className="p-5 flex flex-col gap-3">
                <div className="w-9 h-9 rounded-lg bg-[var(--accent-primary)]/12 text-[var(--accent-primary)] inline-flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">{feat.title}</h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{feat.desc}</p>
              </Card>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
          How EduNova Works
        </h2>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            ['01', 'Create your account', 'Set up your personal learning workspace in seconds with secure account persistence.'],
            ['02', 'Complete your learning assessment', 'Share your background, goals, and take a short adaptive check to map topic mastery.'],
            ['03', 'Discover or generate a course', 'Enroll in a curated open curriculum or ask EduNova to build a bespoke course from scratch.'],
            ['04', 'Learn, practise, and improve', 'Study lessons, consult the AI tutor, close detected knowledge gaps, and review flashcards.'],
          ].map(([step, title, desc]) => (
            <Card key={step} className="p-6">
              <div className="font-mono text-2xl font-bold edunova-gradient-text">{step}</div>
              <h3 className="mt-3 text-base font-bold text-[var(--text-primary)]">{title}</h3>
              <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">{desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* Pricing Section (Honest Free-First) */}
      <section id="pricing" className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="max-w-2xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
            Free-First Education. Transparent From Day One.
          </h2>
          <p className="mt-3 text-base text-[var(--text-secondary)]">
            Core learning should never be locked behind a paywall. Optional future premium capacity
            is not active yet—everything built into EduNova today is free to use.
          </p>
        </div>

        <div className="mt-10 grid md:grid-cols-2 gap-6 max-w-4xl">
          <Card className="p-7 flex flex-col justify-between border-[var(--accent-primary)]/40">
            <div>
              <div className="text-xs font-semibold text-[var(--semantic-success)]">
                Available Now · For Every Learner
              </div>
              <h3 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">EduNova Core</h3>
              <p className="mt-1 text-3xl font-extrabold text-[var(--text-primary)] tabular-nums">
                Free
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-[var(--text-secondary)]">
                {[
                  'Adaptive Knowledge Assessment & Learner Profile',
                  'Independent AI Course Generation & Curated OER Library',
                  'Interactive Lesson Reader with Worked Examples & Practice',
                  'Contextual AI Tutor with 5 Pedagogical Modes',
                  'Quizzes, Knowledge Gap Detection, Flashcards, Notes & Study Planner',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-8">
              <Button variant="primary" className="w-full" onClick={() => onOpenAuth('register')}>
                Start Learning Free
              </Button>
            </div>
          </Card>

          <Card className="p-7 flex flex-col justify-between bg-[var(--bg-secondary)]">
            <div>
              <div className="text-xs font-semibold text-[var(--text-muted)]">
                Future Optional Tier · Coming Later
              </div>
              <h3 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                EduNova Extended
              </h3>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Not yet accepting payments or subscriptions.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-[var(--text-secondary)]">
                {[
                  'Higher AI generation quotas for massive multi-month curricula',
                  'Expanded multi-document upload & deep synthesis allowances',
                  'Extended longitudinal cohort & exam-readiness analytics',
                  'Additional personalisation & priority tutoring throughput',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-8">
              <Button variant="outline" className="w-full" disabled>
                Coming Later
              </Button>
            </div>
          </Card>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="max-w-[1240px] mx-auto px-6 py-20 border-b border-[var(--border-subtle)]">
        <div className="max-w-3xl">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
            Frequently Asked Questions
          </h2>
          <div className="mt-8 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
                    aria-expanded={isOpen}
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] pr-8">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[var(--bg-secondary)]">
        <div className="max-w-[1240px] mx-auto px-6 py-14 grid sm:grid-cols-2 lg:grid-cols-4 gap-10">
          <div className="space-y-3">
            <EduNovaLogo />
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Your Personal AI Learning Universe. Learn Smarter. Understand Deeper. Achieve More.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-bold text-[var(--text-primary)] mb-3">Product</h3>
            <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
              <li><a href="#home" className="hover:text-[var(--text-primary)]">Home</a></li>
              <li><a href="#explore" className="hover:text-[var(--text-primary)]">Explore Courses</a></li>
              <li><a href="#tutor" className="hover:text-[var(--text-primary)]">AI Tutor</a></li>
              <li><a href="#features" className="hover:text-[var(--text-primary)]">Features</a></li>
              <li><a href="#pricing" className="hover:text-[var(--text-primary)]">Free-First Access</a></li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold text-[var(--text-primary)] mb-3">Learning Categories</h3>
            <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
              {['Mathematics', 'Physics', 'Programming', 'Biology', 'Astronomy', 'Philosophy'].map(
                (cat) => (
                  <li key={cat}>
                    <button
                      type="button"
                      onClick={() => {
                        const found = categories.find((c) => c.name === cat);
                        if (found) setSelectedCategory(found.id);
                        document.getElementById('explore')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {cat}
                    </button>
                  </li>
                )
              )}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold text-[var(--text-primary)] mb-3">Trust & Support</h3>
            <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
              <li>
                <button type="button" onClick={() => setInfoModal('privacy')} className="hover:text-[var(--text-primary)] cursor-pointer">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setInfoModal('terms')} className="hover:text-[var(--text-primary)] cursor-pointer">
                  Terms of Service
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setInfoModal('contact')} className="hover:text-[var(--text-primary)] cursor-pointer">
                  Contact
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setInfoModal('help')} className="hover:text-[var(--text-primary)] cursor-pointer">
                  Help & Support
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[var(--border-subtle)] py-5 px-6">
          <div className="max-w-[1240px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            <span>© {new Date().getFullYear()} EduNova. All rights reserved.</span>
            <span>Transparent AI learning · Always verify critical scientific & exam references</span>
          </div>
        </div>
      </footer>

      {/* Footer Info Modals */}
      <Modal
        open={infoModal !== null}
        onClose={() => setInfoModal(null)}
        title={
          infoModal === 'privacy'
            ? 'Privacy Policy'
            : infoModal === 'terms'
              ? 'Terms of Service'
              : infoModal === 'contact'
                ? 'Contact EduNova'
                : 'Help & Support'
        }
      >
        <div className="space-y-3 text-sm text-[var(--text-secondary)] leading-relaxed">
          {infoModal === 'privacy' && (
            <>
              <p>
                EduNova isolates every student’s account, knowledge profile, generated courses,
                notes, uploaded study documents, and quiz history strictly by authenticated user ID.
              </p>
              <p>
                Passwords are salted and hashed with scrypt on the server—plaintext passwords are
                never stored. AI requests are routed securely through server-side Gemini endpoints.
              </p>
            </>
          )}
          {infoModal === 'terms' && (
            <>
              <p>
                EduNova provides AI-generated educational content and references to openly licensed
                curricula (such as OpenStax CC BY 4.0 and MIT OCW). External publishers retain full
                attribution for referenced curricula.
              </p>
              <p>
                AI explanations are designed to maximize conceptual clarity and accuracy, but
                learners should cross-verify critical academic, medical, legal, or exam specifications.
              </p>
            </>
          )}
          {infoModal === 'contact' && (
            <>
              <p>
                Questions about curricula, accessibility, or institutional partnerships? Sign in to
                your EduNova workspace to export your learning data or manage account preferences.
              </p>
              <p className="font-mono text-xs text-[var(--text-primary)]">
                support@edunova.learning
              </p>
            </>
          )}
          {infoModal === 'help' && (
            <>
              <p>
                Start by creating an account and completing the short onboarding + adaptive
                knowledge check. Once inside your workspace, open Course Studio to generate a
                personalised course or enroll in a curated open-licensed pathway.
              </p>
              <p>
                If an AI lesson generation encounters a transient network error, all previously
                saved modules remain intact and you can retry that lesson with one click.
              </p>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
