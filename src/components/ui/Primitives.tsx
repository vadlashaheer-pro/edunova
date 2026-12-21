import React, { useEffect, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  TriangleAlert,
  X,
} from 'lucide-react';

export function EduNovaLogo({
  size = 'md',
  showWordmark = true,
  subtitle,
}: {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  subtitle?: string;
}) {
  const iconSize = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textSize = size === 'sm' ? 'text-[17px]' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <span
        className={`${iconSize} rounded-xl relative inline-flex items-center justify-center shrink-0`}
        style={{
          background:
            'radial-gradient(circle at 30% 25%, rgba(92, 200, 255, 0.25), rgba(134, 86, 247, 0.22) 55%, rgba(203, 77, 245, 0.24) 100%)',
          border: '1px solid rgba(164, 138, 255, 0.35)',
          boxShadow: '0 0 18px -4px rgba(134, 86, 247, 0.55)',
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="w-[78%] h-[78%]" fill="none">
          <defs>
            <linearGradient id="en-logo-a" x1="4" y1="6" x2="28" y2="26" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#56C4FF" />
              <stop offset="52%" stopColor="#9462FF" />
              <stop offset="100%" stopColor="#E158F6" />
            </linearGradient>
            <linearGradient id="en-logo-b" x1="28" y1="6" x2="4" y2="26" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FF7BE5" />
              <stop offset="50%" stopColor="#7C7BFF" />
              <stop offset="100%" stopColor="#4FE0FF" />
            </linearGradient>
          </defs>
          <ellipse
            cx="16"
            cy="16"
            rx="12.5"
            ry="5.3"
            transform="rotate(-34 16 16)"
            stroke="url(#en-logo-a)"
            strokeWidth="2"
          />
          <ellipse
            cx="16"
            cy="16"
            rx="12.5"
            ry="5.3"
            transform="rotate(34 16 16)"
            stroke="url(#en-logo-b)"
            strokeWidth="2"
          />
          <ellipse
            cx="16"
            cy="16"
            rx="12.5"
            ry="5.3"
            transform="rotate(90 16 16)"
            stroke="url(#en-logo-a)"
            strokeWidth="1.5"
            strokeOpacity="0.72"
          />
          <circle cx="16" cy="16" r="3.4" fill="#F5F7FF" />
        </svg>
      </span>
      {showWordmark && (
        <span className="flex flex-col text-left leading-tight">
          <span
            className={`${textSize} font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap`}
          >
            EduNova
          </span>
          {subtitle && (
            <span className="text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap">
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]';

  const sizeStyles = {
    sm: 'px-3.5 py-2 text-xs min-h-[36px]',
    md: 'px-4 py-2.5 text-sm min-h-[40px]',
    lg: 'px-6 py-3 text-sm min-h-[46px]',
  }[size];

  const variantStyles = {
    primary:
      'edunova-gradient edunova-cta-glow text-white hover:brightness-105',
    secondary:
      'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:brightness-105',
    outline:
      'bg-transparent text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-primary)]/10',
    ghost:
      'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]',
    destructive:
      'bg-[var(--semantic-error)] text-white hover:brightness-110',
  }[variant];

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${base} ${sizeStyles} ${variantStyles} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Card({
  elevated = false,
  interactive = false,
  className = '',
  children,
  onClick,
}: {
  elevated?: boolean;
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  const surface = elevated ? 'bg-[var(--bg-elevated)] border border-[var(--border-strong)]' : 'edunova-surface-card';
  const hover = interactive
    ? 'hover:border-[var(--border-glow)] hover:translate-y-[-1px] transition-all duration-150 cursor-pointer'
    : '';
  return (
    <div
      onClick={onClick}
      className={`${surface} rounded-2xl min-w-0 ${hover} ${className}`}
    >
      {children}
    </div>
  );
}

export function Input({
  label,
  className = '',
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const inputEl = (
    <input
      id={id}
      className={`w-full px-3.5 py-2.5 text-sm rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none transition-colors min-h-[42px] ${className}`}
      {...props}
    />
  );
  if (!label) return inputEl;
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[var(--text-secondary)]">{label}</span>
      {inputEl}
    </label>
  );
}

export function Textarea({
  label,
  className = '',
  id,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  const textareaEl = (
    <textarea
      id={id}
      className={`w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none transition-colors ${className}`}
      {...props}
    />
  );
  if (!label) return textareaEl;
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[var(--text-secondary)]">{label}</span>
      {textareaEl}
    </label>
  );
}

export function Select({
  label,
  className = '',
  id,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const selectEl = (
    <select
      id={id}
      className={`w-full px-3.5 py-2.5 text-sm rounded-lg bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none transition-colors min-h-[42px] ${className}`}
      {...props}
    >
      {children}
    </select>
  );
  if (!label) return selectEl;
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-[var(--text-secondary)]">{label}</span>
      {selectEl}
    </label>
  );
}

export function StatusLabel({
  tone,
  label,
}: {
  tone: 'success' | 'warning' | 'error' | 'info' | 'neutral';
  label: string;
}) {
  const map = {
    success: {
      color: 'text-[var(--semantic-success)]',
      Icon: CheckCircle2,
    },
    warning: {
      color: 'text-[var(--semantic-warning)]',
      Icon: TriangleAlert,
    },
    error: {
      color: 'text-[var(--semantic-error)]',
      Icon: AlertCircle,
    },
    info: {
      color: 'text-[var(--semantic-info)]',
      Icon: Info,
    },
    neutral: {
      color: 'text-[var(--text-muted)]',
      Icon: Info,
    },
  }[tone];

  const Icon = map.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${map.color} whitespace-nowrap`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-lg text-sm text-[var(--text-primary)]"
        >
          {t.tone === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
          )}
          {t.tone === 'error' && (
            <AlertCircle className="w-4 h-4 text-[var(--semantic-error)] shrink-0 mt-0.5" />
          )}
          {t.tone === 'info' && (
            <Info className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.focus();
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edunova-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`w-full ${maxWidth} bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col focus:outline-none`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2
              id="edunova-modal-title"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
