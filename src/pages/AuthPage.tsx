import React, { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import type { UserPublic, UserWorkspaceData } from '../../shared/types';
import { validateEmailStrict } from '../../shared/validation';
import { api, setAuthToken } from '../lib/api';
import {
  isFirebaseConfigured,
  loginWithEmailFirebase,
  registerWithEmailFirebase,
  sendFirebasePasswordReset,
  signInWithGooglePopup,
  syncUserProfileToFirestore,
} from '../lib/firebase';
import { LegalModal, type LegalDocType } from '../components/ui/LegalModal';
import { Button, Card, EduNovaLogo, Input } from '../components/ui/Primitives';

interface AuthPageProps {
  initialMode: 'login' | 'register';
  onBack: () => void;
  onAuthSuccess: (user: UserPublic, workspace: UserWorkspaceData, notice?: string) => void;
}

function getPasswordStrength(password: string): { score: number; label: string; color: string } {
  if (!password) return { score: 0, label: 'Enter at least 8 characters', color: 'var(--border-subtle)' };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  const map = [
    { label: 'Too short', color: 'var(--semantic-error)' },
    { label: 'Weak', color: 'var(--semantic-error)' },
    { label: 'Fair', color: 'var(--semantic-warning)' },
    { label: 'Good', color: 'var(--semantic-info)' },
    { label: 'Strong', color: 'var(--semantic-success)' },
  ];
  return { score, ...map[score] };
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return '';
}

export function AuthPage({ initialMode, onBack, onAuthSuccess }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);
  const emailValidation = useMemo(
    () => (email.trim() ? validateEmailStrict(email) : null),
    [email]
  );

  async function handleGoogleSignIn() {
    if (!isFirebaseConfigured) return;
    setError(null);
    setInfoMessage(null);
    setGoogleLoading(true);
    try {
      const { user: fbUser, idToken } = await signInWithGooglePopup();
      const synced = await api.syncFirebaseSession(idToken, fbUser.displayName || undefined);
      setAuthToken(synced.token);
      syncUserProfileToFirestore(synced.user.profile).catch(() => undefined);
      onAuthSuccess(synced.user, synced.workspace, 'Signed in with Google.');
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in popup was closed before finishing. Try again anytime.');
      } else if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the sign-in popup. Please allow popups for EduNova and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const checkedEmail = validateEmailStrict(email);
    if (!checkedEmail.valid) {
      setError(checkedEmail.error || 'Please enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      setLoading(true);
      try {
        if (isFirebaseConfigured) {
          try {
            await sendFirebasePasswordReset(checkedEmail.normalized);
            setInfoMessage(
              `Password reset email sent to ${checkedEmail.normalized}. Check your inbox and spam folder.`
            );
            setLoading(false);
            return;
          } catch (fbErr) {
            const code = getFirebaseErrorCode(fbErr);
            if (code !== 'auth/operation-not-allowed' && code !== 'auth/user-not-found') {
              throw fbErr;
            }
          }
        }
        const res = await api.forgotPassword(checkedEmail.normalized);
        setInfoMessage(res.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to process recovery request.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please accept the Terms of Service and Privacy Policy to continue.');
        return;
      }

      setLoading(true);
      try {
        if (isFirebaseConfigured) {
          try {
            const { idToken, verificationSent } = await registerWithEmailFirebase(
              fullName.trim(),
              checkedEmail.normalized,
              password
            );
            const synced = await api.syncFirebaseSession(idToken, fullName.trim());
            setAuthToken(synced.token);
            onAuthSuccess(
              synced.user,
              synced.workspace,
              verificationSent
                ? `Verification email sent to ${checkedEmail.normalized}. Verify your inbox to unlock cloud sync.`
                : undefined
            );
            return;
          } catch (fbErr) {
            const code = getFirebaseErrorCode(fbErr);
            if (code === 'auth/email-already-in-use') {
              setError('An account with this email already exists. Please sign in instead.');
              return;
            }
            if (code === 'auth/weak-password') {
              setError('Please choose a stronger password (at least 8 characters).');
              return;
            }
            // If Firebase Email/Password provider is not enabled yet in Firebase Console,
            // fall back cleanly to our secure scrypt server auth so signup still works.
            if (code !== 'auth/operation-not-allowed') {
              throw fbErr;
            }
          }
        }

        const { token } = await api.register(fullName.trim(), checkedEmail.normalized, password);
        setAuthToken(token);
        const me = await api.me();
        onAuthSuccess(me.user, me.workspace);
      } catch (err) {
        setAuthToken(null);
        setError(err instanceof Error ? err.message : 'Registration failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    // Login
    setLoading(true);
    try {
      if (isFirebaseConfigured) {
        try {
          const { idToken } = await loginWithEmailFirebase(checkedEmail.normalized, password);
          const synced = await api.syncFirebaseSession(idToken);
          setAuthToken(synced.token);
          if (synced.user.emailVerified) {
            syncUserProfileToFirestore(synced.user.profile).catch(() => undefined);
          }
          onAuthSuccess(synced.user, synced.workspace);
          return;
        } catch (fbErr) {
          const code = getFirebaseErrorCode(fbErr);
          // Fall back to local Express account if user registered via scrypt auth or Email/Password provider is off
          if (
            code !== 'auth/operation-not-allowed' &&
            code !== 'auth/user-not-found' &&
            code !== 'auth/invalid-credential'
          ) {
            throw fbErr;
          }
        }
      }

      const { token } = await api.login(checkedEmail.normalized, password);
      setAuthToken(token);
      const me = await api.me();
      onAuthSuccess(me.user, me.workspace);
    } catch (err) {
      setAuthToken(null);
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col">
      <div className="max-w-[1200px] w-full mx-auto px-6 py-5 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to EduNova
        </button>
        <EduNovaLogo size="sm" />
      </div>

      <div className="flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-[960px] grid lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Context Column */}
          <div className="hidden lg:flex lg:col-span-5 flex-col justify-between p-8 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)]">
            <div>
              <EduNovaLogo size="md" />
              <h1 className="mt-8 text-2xl font-bold tracking-tight text-[var(--text-primary)] leading-snug">
                Learn Smarter. Understand Deeper. Achieve More.
              </h1>
              <p className="mt-3 text-sm text-[var(--text-secondary)] leading-relaxed">
                Your Personal AI Teacher remembers your exact lesson step, class level, custom
                subjects, and evidence-based mastery across sessions.
              </p>
            </div>

            <div className="space-y-3 pt-8 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
                <span>Firebase Authentication + persistent HttpOnly sessions keep you signed in across refreshes.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[var(--accent-cyan)] shrink-0 mt-0.5" />
                <span>Verified-owner Firestore security rules isolate every student’s data strictly.</span>
              </div>
            </div>
          </div>

          {/* Right Form Column */}
          <Card className="lg:col-span-7 p-7 sm:p-9">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                {mode === 'register'
                  ? 'Create your EduNova account'
                  : mode === 'login'
                    ? 'Welcome back'
                    : 'Reset your password'}
              </h2>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                {mode === 'register'
                  ? 'Start with free core access and your personal AI Teacher.'
                  : mode === 'login'
                    ? 'Sign in to resume right where you left off.'
                    : 'Enter your account email to receive a password reset link.'}
              </p>
            </div>

            {error && (
              <div className="mb-5 p-3.5 rounded-lg bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 text-sm text-[var(--semantic-error)]">
                {error}
              </div>
            )}

            {infoMessage && (
              <div className="mb-5 p-3.5 rounded-lg bg-[var(--semantic-info)]/10 border border-[var(--semantic-info)]/30 text-sm text-[var(--semantic-info)]">
                {infoMessage}
              </div>
            )}

            {mode !== 'forgot' && isFirebaseConfigured && (
              <div className="mb-5">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  loading={googleLoading}
                  onClick={handleGoogleSignIn}
                  className="w-full"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1H12v2.92h5.35c-.23 1.5-1.74 4.4-5.35 4.4-3.22 0-5.85-2.67-5.85-5.96S8.78 6.5 12 6.5c1.83 0 3.06.78 3.76 1.45l2.56-2.48C16.68 3.94 14.56 3 12 3 7.03 3 3 7.03 3 12s4.03 9 9 9c5.19 0 8.64-3.65 8.64-8.79 0-.59-.06-1.04-.14-1.11z"
                    />
                  </svg>
                  Continue with Google (Verified Account)
                </Button>
                <div className="relative my-5 flex items-center">
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                  <span className="px-3 text-xs text-[var(--text-muted)]">or use email</span>
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <Input
                      id="auth-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Aarav Sharma"
                      className="pl-10"
                      autoComplete="name"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="pl-10"
                    autoComplete="email"
                  />
                </div>
                {emailValidation && !emailValidation.valid && (
                  <p className="mt-1 text-xs text-[var(--semantic-error)]">
                    {emailValidation.error}
                  </p>
                )}
              </div>

              {mode !== 'forgot' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--text-secondary)]">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setError(null);
                        }}
                        className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <Input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="pl-10 pr-10"
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {mode === 'register' && (
                    <div className="mt-2 space-y-1">
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((level) => (
                          <div
                            key={level}
                            className="h-1 rounded-full transition-colors"
                            style={{
                              backgroundColor:
                                strength.score >= level ? strength.color : 'var(--border-subtle)',
                            }}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Password strength: <span className="font-medium text-[var(--text-secondary)]">{strength.label}</span>
                      </p>
                    </div>
                  )}
                </div>
              )}

              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-confirm" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Confirm Password
                    </label>
                    <Input
                      id="auth-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      autoComplete="new-password"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 rounded border-[var(--border-subtle)] accent-[#8065F2]"
                    />
                    <span>
                      I agree to the EduNova{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setLegalDoc('terms');
                        }}
                        className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setLegalDoc('privacy');
                        }}
                        className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                      , and understand the{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setLegalDoc('ai_disclaimer');
                        }}
                        className="font-semibold text-[var(--accent-cyan)] hover:underline cursor-pointer"
                      >
                        AI Educational Accuracy Disclaimer
                      </button>
                      .
                    </span>
                  </label>
                </>
              )}

              <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full mt-2">
                {mode === 'register'
                  ? 'Create Free Account'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Send Password Reset Link'}
              </Button>
            </form>

            {mode !== 'forgot' && (
              <div className="mt-5 pt-5 border-t border-[var(--border-subtle)] text-sm text-[var(--text-secondary)]">
                {mode === 'register' ? (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                      className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Log in
                    </button>
                  </>
                ) : (
                  <>
                    New to EduNova?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError(null);
                      }}
                      className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Create a free account
                    </button>
                  </>
                )}
              </div>
            )}

            {mode === 'forgot' && (
              <div className="mt-5 pt-4 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="text-sm font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            )}
          </Card>
        </div>
      </div>
      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
