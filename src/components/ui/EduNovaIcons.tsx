import React from 'react';

/**
 * Bespoke layered gradient vector artwork crafted for EduNova's dark obsidian-indigo aesthetic.
 * Zero external image dependencies, crisp on all HiDPI displays, matches reference iconography.
 */

export function FlameGlyph({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="en-flame-glow" cx="50%" cy="62%" r="48%">
          <stop offset="0%" stopColor="#FF9642" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FF6B4A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="en-flame-outer" x1="24" y1="6" x2="24" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFCA57" />
          <stop offset="48%" stopColor="#FF7A3D" />
          <stop offset="100%" stopColor="#E64A57" />
        </linearGradient>
        <linearGradient id="en-flame-inner" x1="24" y1="18" x2="24" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF2B2" />
          <stop offset="65%" stopColor="#FFAE42" />
          <stop offset="100%" stopColor="#FF6B3D" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="27" r="19" fill="url(#en-flame-glow)" />
      <path
        d="M25.8 6.5c.8 5.2-2.2 8.2-4.6 10.6-3.7 3.7-6.7 7.1-6.7 13.1 0 6.5 4.8 11.3 10.6 11.3 6.2 0 10.9-5 10.9-11.5 0-5.4-3.1-9.7-6.1-13-.4 2.7-1.6 4.4-3 5.2.9-3.9.6-9.5-1.1-15.7z"
        fill="url(#en-flame-outer)"
      />
      <path
        d="M24.8 20.5c.2 2.9-1.2 4.6-2.5 6-1.9 1.9-3.3 3.7-3.3 6.7 0 3.3 2.5 5.9 5.5 5.9 3.2 0 5.6-2.6 5.6-6 0-3.2-1.8-5.7-3.5-7.6-.2 1.4-.9 2.2-1.6 2.6.5-2.1.4-4.8-.2-7.6z"
        fill="url(#en-flame-inner)"
      />
    </svg>
  );
}

export function BookGlowGlyph({ className = 'w-11 h-11' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="en-book-cover" x1="6" y1="12" x2="42" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5D8DFF" />
          <stop offset="55%" stopColor="#8F5DF8" />
          <stop offset="100%" stopColor="#C853F3" />
        </linearGradient>
        <linearGradient id="en-book-page" x1="10" y1="14" x2="38" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5F7FF" />
          <stop offset="100%" stopColor="#D7DCFB" />
        </linearGradient>
      </defs>
      <rect x="6" y="13" width="36" height="26" rx="5" fill="url(#en-book-cover)" opacity="0.26" />
      <path
        d="M8 14.5C8 13.1 9.1 12 10.5 12H19c2.5 0 4.2 1.1 5 2.7.8-1.6 2.5-2.7 5-2.7h8.5c1.4 0 2.5 1.1 2.5 2.5V34c0 1.4-1.1 2.5-2.5 2.5H29c-2.3 0-4 1-5 2.5-1-1.5-2.7-2.5-5-2.5h-8.5C9.1 36.5 8 35.4 8 34V14.5z"
        fill="url(#en-book-cover)"
      />
      <path
        d="M11.5 14.8H19c2.1 0 3.7.9 4.5 2.4v16.1c-.9-1.1-2.6-1.8-4.5-1.8h-7.5V14.8z"
        fill="url(#en-book-page)"
      />
      <path
        d="M36.5 14.8H29c-2.1 0-3.7.9-4.5 2.4v16.1c.9-1.1 2.6-1.8 4.5-1.8h7.5V14.8z"
        fill="#E6EAFF"
      />
      <rect x="14" y="19.5" width="7" height="1.8" rx="0.9" fill="#9AA4DA" opacity="0.7" />
      <rect x="14" y="23.5" width="6" height="1.8" rx="0.9" fill="#9AA4DA" opacity="0.55" />
      <rect x="27" y="19.5" width="7" height="1.8" rx="0.9" fill="#A090E2" opacity="0.65" />
      <rect x="27" y="23.5" width="5.5" height="1.8" rx="0.9" fill="#A090E2" opacity="0.5" />
    </svg>
  );
}

export function AlertCoralGlyph({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="en-alert-glow" cx="50%" cy="55%" r="45%">
          <stop offset="0%" stopColor="#FF7A6B" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#FF7A6B" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="en-alert-tri" x1="24" y1="8" x2="24" y2="39" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF8A7A" />
          <stop offset="100%" stopColor="#E65564" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="25" r="19" fill="url(#en-alert-glow)" />
      <path
        d="M21.4 10.6c1.2-2 4-2 5.2 0l13.2 22.8c1.2 2-.2 4.6-2.6 4.6H10.8c-2.4 0-3.8-2.6-2.6-4.6L21.4 10.6z"
        fill="url(#en-alert-tri)"
      />
      <rect x="22.3" y="19.2" width="3.4" height="9.4" rx="1.7" fill="#FFF7F6" />
      <circle cx="24" cy="32.6" r="2" fill="#FFF7F6" />
    </svg>
  );
}

export function ProgressRing({
  percent,
  size = 54,
  stroke = 5.5,
}: {
  percent: number;
  size?: number;
  stroke?: number;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="en-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4C84FF" />
            <stop offset="52%" stopColor="#8F56F8" />
            <stop offset="100%" stopColor="#D94FF5" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="rgba(148, 163, 224, 0.18)"
          strokeWidth={stroke}
          fill="rgba(76, 132, 255, 0.06)"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="url(#en-ring-grad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          fill="none"
          style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <span className="absolute text-[11px] font-bold font-mono tabular-nums text-[var(--text-primary)]">
        {clamped}%
      </span>
    </div>
  );
}

/**
 * Rich subject illustration matching EduNova's dark-slate card aesthetic (Chemistry flask,
 * Coding window, Physics balance, Math curves, General knowledge cube).
 */
export function SubjectArtwork({
  subject = '',
  className = 'w-14 h-14',
}: {
  subject?: string;
  className?: string;
}) {
  const s = subject.toLowerCase();

  if (s.includes('python') || s.includes('code') || s.includes('program') || s.includes('computer') || s.includes('algo') || s.includes('js') || s.includes('web') || s.includes('data')) {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="en-code-win" x1="8" y1="12" x2="54" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B6FFF" />
            <stop offset="100%" stopColor="#6D4BFF" />
          </linearGradient>
          <linearGradient id="en-code-loop" x1="36" y1="30" x2="58" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#58C4FF" />
            <stop offset="55%" stopColor="#9459F8" />
            <stop offset="100%" stopColor="#E154F5" />
          </linearGradient>
        </defs>
        <rect x="6" y="11" width="44" height="34" rx="6" fill="#232B4A" stroke="url(#en-code-win)" strokeWidth="1.6" />
        <rect x="6" y="11" width="44" height="8" rx="4" fill="#2C3559" />
        <circle cx="12" cy="15" r="1.5" fill="#F3737C" />
        <circle cx="17" cy="15" r="1.5" fill="#F6C358" />
        <circle cx="22" cy="15" r="1.5" fill="#38D292" />
        <path d="M16 29l4 4-4 4M28 29l-4 4 4 4" stroke="#6CE5FF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="33" y="28" width="11" height="2.4" rx="1.2" fill="#8D9BE8" opacity="0.8" />
        <rect x="33" y="34" width="8" height="2.4" rx="1.2" fill="#C478FA" opacity="0.8" />
        <rect x="14" y="40" width="20" height="2.4" rx="1.2" fill="#5D92FF" opacity="0.65" />
        <circle cx="47" cy="44" r="10.5" fill="#171B30" stroke="url(#en-code-loop)" strokeWidth="2.2" />
        <path d="M43 44a4 4 0 016.9-2.7M51 44a4 4 0 01-6.9 2.7" stroke="url(#en-code-loop)" strokeWidth="2" strokeLinecap="round" />
        <path d="M49.5 39l1 3-3-.4M44.5 49l-1-3 3 .4" stroke="#E154F5" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (s.includes('phys') || s.includes('force') || s.includes('mech') || s.includes('motion') || s.includes('energy') || s.includes('liquid') || s.includes('pressure') || s.includes('chem') || s.includes('bio') || s.includes('science')) {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="en-liq-a" x1="12" y1="24" x2="36" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#65D6FF" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
          <linearGradient id="en-liq-b" x1="34" y1="28" x2="54" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A974FF" />
            <stop offset="100%" stopColor="#D94FF5" />
          </linearGradient>
        </defs>
        <path d="M13 18h21v28a5 5 0 01-5 5H18a5 5 0 01-5-5V18z" fill="#222B4A" stroke="#91B2FF" strokeWidth="1.5" />
        <path d="M14.5 31c4-2 8 2 11 0 3-1.8 5.5-.5 7 0v15a3.6 3.6 0 01-3.6 3.6H18.1A3.6 3.6 0 0114.5 46V31z" fill="url(#en-liq-a)" opacity="0.88" />
        <line x1="17" y1="25" x2="21" y2="25" stroke="#BFD1FF" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
        <line x1="17" y1="30" x2="20" y2="30" stroke="#BFD1FF" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
        <path d="M40 16h6v12l8.5 16.2a4.5 4.5 0 01-4 6.6H35.5a4.5 4.5 0 01-4-6.6L40 28V16z" fill="#212744" stroke="#C5B0FF" strokeWidth="1.5" />
        <path d="M37 36.5c3.5-1.6 8 1.8 12 0l4.3 8.1a3 3 0 01-2.6 4.4H35.3a3 3 0 01-2.6-4.4L37 36.5z" fill="url(#en-liq-b)" opacity="0.92" />
        <circle cx="42" cy="43" r="1.8" fill="#FDE6FF" opacity="0.7" />
        <circle cx="46" cy="40" r="1.3" fill="#FDE6FF" opacity="0.55" />
        <circle cx="22" cy="39" r="1.7" fill="#E0F7FF" opacity="0.7" />
      </svg>
    );
  }

  if (s.includes('math') || s.includes('calc') || s.includes('algebra') || s.includes('geom') || s.includes('stat')) {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="en-math-curve" x1="10" y1="46" x2="54" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4E95FF" />
            <stop offset="55%" stopColor="#945CF8" />
            <stop offset="100%" stopColor="#E154F5" />
          </linearGradient>
        </defs>
        <rect x="8" y="10" width="48" height="44" rx="10" fill="#222742" stroke="rgba(160, 178, 244, 0.25)" strokeWidth="1.4" />
        <path d="M18 44h28M18 44V18" stroke="#6E7CA6" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M20 40c5-1 8-14 13-16s7 10 12 4c2-2.5 3.5-6 4.5-8" stroke="url(#en-math-curve)" strokeWidth="2.8" strokeLinecap="round" />
        <circle cx="33" cy="24" r="3" fill="#C973FF" />
        <circle cx="45" cy="28" r="2.6" fill="#5CC5FF" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="en-gen-grad" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4C84FF" />
          <stop offset="55%" stopColor="#8656F7" />
          <stop offset="100%" stopColor="#CB4DF5" />
        </linearGradient>
      </defs>
      <rect x="8" y="10" width="48" height="44" rx="11" fill="#222742" stroke="rgba(160, 178, 244, 0.24)" strokeWidth="1.4" />
      <path d="M32 16l13 7.5v15L32 46l-13-7.5v-15L32 16z" fill="url(#en-gen-grad)" opacity="0.26" stroke="url(#en-gen-grad)" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M32 16v30M19 23.5l13 7.5 13-7.5" stroke="#DDE4FF" strokeWidth="1.5" strokeOpacity="0.65" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="31" r="3.4" fill="#F5F7FF" />
    </svg>
  );
}

export function SparkleStar({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" aria-hidden="true">
      <path
        d="M14 2c.7 6.2 5.8 11.3 12 12-6.2.7-11.3 5.8-12 12-.7-6.2-5.8-11.3-12-12 6.2-.7 11.3-5.8 12-12z"
        fill="currentColor"
      />
    </svg>
  );
}
