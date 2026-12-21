import type { CuratedCatalogCourse, ExternalResource } from '../shared/types.ts';

export const LEARNING_CATEGORIES = [
  { id: 'mathematics', name: 'Mathematics', description: 'Algebra, calculus, linear algebra, probability, and proof-based reasoning.' },
  { id: 'physics', name: 'Physics', description: 'Classical mechanics, electromagnetism, thermodynamics, waves, and quantum foundations.' },
  { id: 'chemistry', name: 'Chemistry', description: 'Atomic structure, bonding, stoichiometry, organic synthesis, and thermodynamics.' },
  { id: 'biology', name: 'Biology', description: 'Cellular machinery, genetics, physiology, ecology, and molecular biology.' },
  { id: 'computer-science', name: 'Computer Science', description: 'Algorithms, data structures, operating systems, networks, and theory of computation.' },
  { id: 'artificial-intelligence', name: 'Artificial Intelligence', description: 'Machine learning, neural networks, probability, search, and ethical AI systems.' },
  { id: 'programming', name: 'Programming', description: 'Python, TypeScript, systems engineering, web architecture, and clean software design.' },
  { id: 'english', name: 'English', description: 'Academic writing, rhetoric, critical reading, grammar mastery, and literature.' },
  { id: 'history', name: 'History', description: 'World civilizations, modern geopolitics, economic transitions, and primary sources.' },
  { id: 'geography', name: 'Geography', description: 'Earth systems, climate patterns, cartography, demographics, and urban systems.' },
  { id: 'economics', name: 'Economics', description: 'Microeconomics, macroeconomics, game theory, policy, and market dynamics.' },
  { id: 'business', name: 'Business', description: 'Strategy, operations, organizational behaviour, product thinking, and marketing.' },
  { id: 'finance', name: 'Finance', description: 'Personal finance, accounting fundamentals, valuation, markets, and risk analysis.' },
  { id: 'psychology', name: 'Psychology', description: 'Cognitive science, memory, human development, perception, and behavioural research.' },
  { id: 'philosophy', name: 'Philosophy', description: 'Formal logic, epistemology, ethics, scientific method, and history of ideas.' },
  { id: 'engineering', name: 'Engineering', description: 'Statics, circuits, thermodynamics, materials science, and systems engineering.' },
  { id: 'astronomy', name: 'Astronomy', description: 'Orbital mechanics, stellar evolution, exoplanets, and observational cosmology.' },
  { id: 'environmental-science', name: 'Environmental Science', description: 'Ecosystems, atmospheric chemistry, renewable energy, and sustainability.' },
  { id: 'design', name: 'Arts and Design', description: 'Visual systems, interaction design, typography, architecture, and creative workflows.' },
  { id: 'general-knowledge', name: 'General Knowledge', description: 'Interdisciplinary reasoning, scientific literacy, civic systems, and critical thinking.' },
] as const;

export const VERIFIED_EXTERNAL_RESOURCES: ExternalResource[] = [
  {
    id: 'res-phet-sims',
    title: 'PhET Interactive Science & Math Simulations',
    provider: 'University of Colorado Boulder',
    description: 'Research-backed interactive simulations for physics, chemistry, biology, earth science, and mathematics concepts.',
    category: 'interactive_simulation',
    subject: 'Physics',
    language: 'English',
    accessType: 'open_free',
    license: 'CC BY 4.0',
    url: 'https://phet.colorado.edu/',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-openstax-library',
    title: 'OpenStax Peer-Reviewed Open Textbooks',
    provider: 'Rice University',
    description: 'Complete peer-reviewed college and high-school textbooks covering Physics, Calculus, Biology, Chemistry, Astronomy, and Economics.',
    category: 'open_textbook',
    subject: 'Mathematics',
    language: 'English',
    accessType: 'open_free',
    license: 'CC BY 4.0',
    url: 'https://openstax.org/subjects',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-mit-ocw',
    title: 'MIT OpenCourseWare',
    provider: 'Massachusetts Institute of Technology',
    description: 'Full university syllabi, lecture notes, problem sets, and exams across Computer Science, Engineering, Physics, and Humanities.',
    category: 'video_course',
    subject: 'Computer Science',
    language: 'English',
    accessType: 'open_free',
    license: 'CC BY-NC-SA 4.0',
    url: 'https://ocw.mit.edu/',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-mdn-web',
    title: 'MDN Web Docs — JavaScript, HTML & Web Standards',
    provider: 'Mozilla',
    description: 'Authoritative, continuously maintained developer documentation and structured tutorials for modern web programming.',
    category: 'documentation',
    subject: 'Programming',
    language: 'English',
    accessType: 'open_free',
    license: 'CC BY-SA 2.5',
    url: 'https://developer.mozilla.org/',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-python-docs',
    title: 'Official Python Tutorial & Standard Library Docs',
    provider: 'Python Software Foundation',
    description: 'Canonical interactive reference and step-by-step introduction to Python data structures, modules, and clean programming.',
    category: 'documentation',
    subject: 'Programming',
    language: 'English',
    accessType: 'open_free',
    license: 'PSF License',
    url: 'https://docs.python.org/3/tutorial/',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-desmos',
    title: 'Desmos Graphing & Geometry Explorer',
    provider: 'Desmos Studio',
    description: 'Interactive graphing calculator for building visual intuition around functions, derivatives, integrals, and parametric curves.',
    category: 'interactive_simulation',
    subject: 'Mathematics',
    language: 'English',
    accessType: 'free_to_access',
    license: 'Free Web Tool',
    url: 'https://www.desmos.com/calculator',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-stanford-phil',
    title: 'Stanford Encyclopedia of Philosophy',
    provider: 'Stanford University',
    description: 'Peer-reviewed dynamic reference covering logic, epistemology, ethics, philosophy of science, and cognitive foundations.',
    category: 'reference',
    subject: 'Philosophy',
    language: 'English',
    accessType: 'open_free',
    license: 'Open Access Academic Reference',
    url: 'https://plato.stanford.edu/',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-nasa-eyes',
    title: 'NASA Science & Solar System Exploration',
    provider: 'NASA',
    description: 'Public-domain mission data, planetary visualizations, astrophysics explainers, and exoplanet catalogs.',
    category: 'interactive_simulation',
    subject: 'Astronomy',
    language: 'English',
    accessType: 'open_free',
    license: 'Public Domain (U.S. Gov)',
    url: 'https://science.nasa.gov/',
    verificationStatus: 'verified_public_oer',
  },
  {
    id: 'res-khan-academy',
    title: 'Khan Academy Practice & Mastery Exercises',
    provider: 'Khan Academy (Nonprofit)',
    description: 'Free structured exercises and explanations spanning arithmetic, algebra, calculus, biology, economics, and history.',
    category: 'practice_platform',
    subject: 'Mathematics',
    language: 'English',
    accessType: 'free_to_access',
    license: 'Nonprofit Free Access',
    url: 'https://www.khanacademy.org/',
    verificationStatus: 'verified_public_oer',
  },
];

export const CURATED_OER_COURSES: CuratedCatalogCourse[] = [
  {
    id: 'oer-openstax-physics',
    title: 'University Physics: Mechanics to Waves',
    subject: 'Physics',
    category: 'physics',
    description:
      'Structured open-licensed physics sequence adapted from OpenStax University Physics Volume 1, sequenced around your mathematical prerequisites with AI-generated worked examples and practice.',
    publisher: 'OpenStax (Rice University)',
    url: 'https://openstax.org/details/books/university-physics-volume-1',
    license: 'CC BY 4.0',
    attribution: 'Curriculum reference adapted from OpenStax University Physics Volume 1 under CC BY 4.0. Lesson explanations and exercises generated independently by EduNova.',
    estimatedTotalHours: 24,
    prerequisites: ['Algebraic Manipulation', 'Right-Triangle Trigonometry', 'Vector Components'],
    modules: [
      {
        title: 'Module 1: Measurement, Vectors & Kinematics',
        description: 'Build physical intuition for units, coordinate frames, and motion in one and two dimensions.',
        chapters: [
          {
            title: 'Chapter 1: Units, Dimensions & Vectors',
            description: 'Dimensional consistency and vector decomposition.',
            lessons: [
              { title: 'Physical Quantities, Units & Dimensional Analysis', objective: 'Check physical equations for dimensional validity and convert units accurately.', estimatedMinutes: 25, difficulty: 'foundational' },
              { title: 'Vectors, Components & Coordinate Systems', objective: 'Resolve vectors into orthogonal components and compute vector sums.', estimatedMinutes: 30, difficulty: 'foundational' },
            ],
          },
          {
            title: 'Chapter 2: Kinematics in One & Two Dimensions',
            description: 'Relating position, velocity, and acceleration.',
            lessons: [
              { title: 'Position, Velocity & Constant Acceleration', objective: 'Derive and apply kinematic equations for linear motion.', estimatedMinutes: 30, difficulty: 'intermediate' },
              { title: 'Projectile & Relative Motion', objective: 'Analyze independent horizontal and vertical components in 2D motion.', estimatedMinutes: 35, difficulty: 'intermediate' },
            ],
          },
        ],
      },
      {
        title: 'Module 2: Forces, Energy & Momentum',
        description: 'Newtonian dynamics, work-energy equivalence, and conservation laws.',
        chapters: [
          {
            title: 'Chapter 3: Newton’s Laws of Motion',
            description: 'Free-body diagrams, friction, and circular motion.',
            lessons: [
              { title: 'Inertia, Net Force & Free-Body Diagrams', objective: 'Construct accurate free-body diagrams and solve for unknown forces.', estimatedMinutes: 35, difficulty: 'intermediate' },
              { title: 'Work, Kinetic Energy & Conservation of Energy', objective: 'Solve mechanical systems using energy conservation instead of force integration.', estimatedMinutes: 40, difficulty: 'advanced' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'oer-mit-python-cs',
    title: 'Introduction to Computer Science & Programming in Python',
    subject: 'Programming',
    category: 'programming',
    description:
      'A structured pathway referencing MIT OpenCourseWare 6.0001 topics—from computational thinking and branching to recursion, abstraction, and algorithmic complexity.',
    publisher: 'MIT OpenCourseWare',
    url: 'https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/',
    license: 'CC BY-NC-SA 4.0',
    attribution: 'Topic sequence inspired by MIT OCW 6.0001 syllabus. EduNova provides original AI explanations, code walkthroughs, and interactive practice.',
    estimatedTotalHours: 20,
    prerequisites: ['Basic Arithmetic & Logic', 'Problem Decomposition'],
    modules: [
      {
        title: 'Module 1: Computational Thinking & Core Python',
        description: 'Variables, control flow, string manipulation, and iterative approximation.',
        chapters: [
          {
            title: 'Chapter 1: Expressions, Types & Control Flow',
            description: 'How programs represent state and branch on conditions.',
            lessons: [
              { title: 'Values, Types, Bindings & Branching', objective: 'Trace execution flow and predict variable bindings in Python.', estimatedMinutes: 25, difficulty: 'foundational' },
              { title: 'Iteration, Loops & Bisection Search', objective: 'Use loops and bisection search to solve numerical problems efficiently.', estimatedMinutes: 35, difficulty: 'intermediate' },
            ],
          },
        ],
      },
      {
        title: 'Module 2: Decomposition, Recursion & Complexity',
        description: 'Functions, structured data, recursive thinking, and Big-O efficiency.',
        chapters: [
          {
            title: 'Chapter 2: Functions, Recursion & Dictionaries',
            description: 'Modularizing programs cleanly and solving self-similar problems.',
            lessons: [
              { title: 'Scope, Abstraction & Recursive Problem Solving', objective: 'Design base cases and recursive steps without infinite recursion.', estimatedMinutes: 35, difficulty: 'intermediate' },
              { title: 'Analyzing Program Efficiency with Big-O Notation', objective: 'Classify constant, logarithmic, linear, and quadratic runtime growth.', estimatedMinutes: 40, difficulty: 'advanced' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'oer-openstax-calculus',
    title: 'Calculus Foundations: Limits, Derivatives & Integrals',
    subject: 'Mathematics',
    category: 'mathematics',
    description:
      'Concept-first calculus sequence adapted from OpenStax Calculus Volume 1, bridging algebra and functions smoothly into rates of change and accumulation.',
    publisher: 'OpenStax (Rice University)',
    url: 'https://openstax.org/details/books/calculus-volume-1',
    license: 'CC BY-NC-SA 4.0',
    attribution: 'Curriculum reference adapted from OpenStax Calculus Volume 1. Explanations, derivations, and assessments generated independently by EduNova.',
    estimatedTotalHours: 28,
    prerequisites: ['Functions & Graphs', 'Polynomial & Rational Algebra', 'Trigonometric Identities'],
    modules: [
      {
        title: 'Module 1: Limits & Continuity',
        description: 'Understanding local behavior and rigorous limit evaluation.',
        chapters: [
          {
            title: 'Chapter 1: Approaching Limits Visually & Algebraically',
            description: 'One-sided limits, limit laws, and continuity.',
            lessons: [
              { title: 'Intuitive & Algebraic Limits', objective: 'Evaluate limits using factoring, conjugates, and limit laws.', estimatedMinutes: 30, difficulty: 'foundational' },
              { title: 'Continuity & the Intermediate Value Theorem', objective: 'Identify removable, jump, and infinite discontinuities.', estimatedMinutes: 30, difficulty: 'intermediate' },
            ],
          },
        ],
      },
      {
        title: 'Module 2: Differentiation & Accumulation',
        description: 'Derivatives as instantaneous rate of change and integrals as signed area.',
        chapters: [
          {
            title: 'Chapter 2: Rules of Differentiation & Optimization',
            description: 'Product, quotient, chain rules, and real-world optimization.',
            lessons: [
              { title: 'The Derivative Definition & Chain Rule', objective: 'Differentiate composite functions reliably using the chain rule.', estimatedMinutes: 35, difficulty: 'intermediate' },
              { title: 'Riemann Sums & the Fundamental Theorem of Calculus', objective: 'Connect antiderivatives to definite integrals and total change.', estimatedMinutes: 40, difficulty: 'advanced' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'oer-openstax-biology',
    title: 'Modern Biology: Cells, Genetics & Molecular Systems',
    subject: 'Biology',
    category: 'biology',
    description:
      'Systems-oriented life science curriculum mapped from OpenStax Biology 2e, guiding learners from macromolecules and cell membranes to DNA replication and gene regulation.',
    publisher: 'OpenStax (Rice University)',
    url: 'https://openstax.org/details/books/biology-2e',
    license: 'CC BY 4.0',
    attribution: 'Topic structure referenced from OpenStax Biology 2e under CC BY 4.0. EduNova produces custom lessons, analogies, and assessments.',
    estimatedTotalHours: 22,
    prerequisites: ['Basic Atomic Structure', 'Chemical Bonds & pH'],
    modules: [
      {
        title: 'Module 1: Cellular Architecture & Energy',
        description: 'How living cells maintain homeostasis and harvest chemical energy.',
        chapters: [
          {
            title: 'Chapter 1: Membranes, Organelles & Cellular Respiration',
            description: 'Selective transport and ATP production.',
            lessons: [
              { title: 'Cell Structure & Selective Membrane Transport', objective: 'Compare passive diffusion, osmosis, and active transport mechanisms.', estimatedMinutes: 25, difficulty: 'foundational' },
              { title: 'Glycolysis, the Citric Acid Cycle & Oxidative Phosphorylation', objective: 'Trace electron carriers and proton gradients in ATP synthesis.', estimatedMinutes: 35, difficulty: 'intermediate' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'oer-openstax-astronomy',
    title: 'Astronomy: Orbits, Stars & the Expanding Universe',
    subject: 'Astronomy',
    category: 'astronomy',
    description:
      'Observational and physical astronomy sequence referencing OpenStax Astronomy 2e—exploring gravity, light spectra, stellar lifecycles, and modern cosmology.',
    publisher: 'OpenStax (Rice University)',
    url: 'https://openstax.org/details/books/astronomy-2e',
    license: 'CC BY 4.0',
    attribution: 'Curriculum reference adapted from OpenStax Astronomy 2e under CC BY 4.0.',
    estimatedTotalHours: 18,
    prerequisites: ['Scientific Notation', 'Basic Proportions & Ratios'],
    modules: [
      {
        title: 'Module 1: Gravity, Light & Telescopes',
        description: 'How astronomers decode the universe using gravity and electromagnetic spectra.',
        chapters: [
          {
            title: 'Chapter 1: Orbital Mechanics & Spectroscopy',
            description: 'Kepler’s laws, Newton’s gravitation, and spectral fingerprints.',
            lessons: [
              { title: 'Kepler’s Laws & Orbital Dynamics', objective: 'Relate orbital period, semi-major axis, and gravitational attraction.', estimatedMinutes: 30, difficulty: 'foundational' },
              { title: 'Reading Starlight: Spectra & the Doppler Shift', objective: 'Determine stellar composition, temperature, and radial velocity from light.', estimatedMinutes: 35, difficulty: 'intermediate' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'oer-openstax-philosophy',
    title: 'Foundations of Philosophy, Logic & Critical Reasoning',
    subject: 'Philosophy',
    category: 'philosophy',
    description:
      'Structured introduction to formal reasoning, epistemology, ethics, and philosophy of science mapped from OpenStax Introduction to Philosophy.',
    publisher: 'OpenStax (Rice University)',
    url: 'https://openstax.org/details/books/introduction-philosophy',
    license: 'CC BY 4.0',
    attribution: 'Curriculum reference adapted from OpenStax Introduction to Philosophy under CC BY 4.0.',
    estimatedTotalHours: 16,
    prerequisites: ['Reading Comprehension'],
    modules: [
      {
        title: 'Module 1: Arguments, Logic & Knowledge',
        description: 'Evaluating deductive validity, inductive strength, and scientific evidence.',
        chapters: [
          {
            title: 'Chapter 1: Formal Logic & Epistemology',
            description: 'Distinguishing sound arguments from cognitive fallacies.',
            lessons: [
              { title: 'Deductive Validity, Soundness & Common Fallacies', objective: 'Reconstruct premises and evaluate logical validity step by step.', estimatedMinutes: 25, difficulty: 'foundational' },
              { title: 'Epistemology: What Counts as Justified Knowledge?', objective: 'Compare rationalist, empiricist, and scientific standards of evidence.', estimatedMinutes: 30, difficulty: 'intermediate' },
            ],
          },
        ],
      },
    ],
  },
];
