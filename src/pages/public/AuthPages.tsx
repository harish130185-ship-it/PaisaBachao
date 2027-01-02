import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  RotateCw,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { BrandLogo, PoweredByBadge } from '@/components/common/BrandLogo';
import { hasOAuthCallbackParams, resolveAuthCallback } from '@/lib/authCallback';
import {
  NativeGoogleAuthBusyError,
  NativeGoogleAuthCancelledError,
} from '@/lib/nativeGoogleAuth';
import { getHtmlLangTag, t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import type { LanguageCode } from '@/types/domain';

const GoogleMark: React.FC = () => (
  <span
    aria-hidden="true"
    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-extrabold text-slate-800 shadow-sm"
  >
    G
  </span>
);

const AuthCardShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { brand } = useBranding();
  const { data, updateProfile } = useData();
  const lang = data.profile.preferredLanguage;

  useEffect(() => {
    document.documentElement.lang = getHtmlLangTag(lang);
  }, [lang]);

  return (
    <div className="min-h-screen flex flex-col justify-center bg-[var(--pb-bg)] px-4 py-6 text-[var(--pb-text-primary)]">
      <div className="mx-auto w-full max-w-md space-y-3">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl px-2 text-xs font-bold text-[var(--pb-text-secondary)] hover:text-[var(--pb-primary-text)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t(lang, 'homeTab')}</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              const order: LanguageCode[] = ['en', 'hi', 'hg', 'gu'];
              const nextLang = order[(order.indexOf(lang) + 1) % order.length];
              void updateProfile({ preferredLanguage: nextLang });
            }}
            aria-label="Switch language"
            className="min-h-[48px] rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-3.5 text-xs font-bold"
          >
            {lang === 'hi' ? 'हिंदी' : lang === 'hg' ? 'Hinglish' : lang === 'gu' ? 'ગુજરાતી' : 'EN'}
          </button>
        </div>

        <div className="pb-card p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <BrandLogo brand={brand} sizeClass="h-11 w-11" textClass="text-xl" roundedClass="rounded-2xl" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-xl font-extrabold tracking-tight">{brand.displayName}</div>
              <div className="truncate text-xs font-semibold text-[var(--pb-primary-text)]">
                {brand.tagline || t(lang, 'tagline')}
              </div>
            </div>
          </div>

          {brand.welcomeMessage ? (
            <p className="rounded-xl bg-[var(--pb-primary-light)] px-3 py-2 text-xs font-medium text-[var(--pb-primary-text)]">
              {brand.welcomeMessage}
            </p>
          ) : null}

          {children}

          <PoweredByBadge brand={brand} className="pt-1 text-center" />
        </div>
      </div>
    </div>
  );
};

const GoogleUnavailableMessage: React.FC<{ visible: boolean; lang: LanguageCode }> = ({
  visible,
  lang,
}) => {
  if (!visible) return null;
  const text =
    lang === 'hi'
      ? 'गूगल साइन-इन अभी उपलब्ध नहीं है। आप नीचे गेस्ट के रूप में जारी रख सकते हैं।'
      : lang === 'hg'
        ? 'Google sign-in abhi available nahi hai. Neeche Guest Mode try karein.'
        : 'Google sign-in is currently unavailable. Try Guest Mode below.';

  return (
    <div
      role="status"
      className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
    >
      {text}
    </div>
  );
};

const GoogleAuthFeedback: React.FC<{
  error: string;
  cancelledMessage: string;
  disabled: boolean;
  onRetry: () => void;
  lang: LanguageCode;
}> = ({ error, cancelledMessage, disabled, onRetry, lang }) => {
  if (error) {
    return (
      <div
        role="alert"
        className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm text-[#C2413B] dark:border-red-800 dark:bg-red-950"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onRetry}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 text-xs font-bold text-[#C2413B] hover:bg-red-100 disabled:opacity-60 dark:border-red-700 dark:bg-red-950/60"
        >
          <RotateCw className="h-3.5 w-3.5" />
          <span>{t(lang, 'retry')}</span>
        </button>
      </div>
    );
  }
  if (cancelledMessage) {
    return (
      <div
        role="status"
        className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
      >
        {cancelledMessage}
      </div>
    );
  }
  return null;
};

export const LoginPage: React.FC = () => {
  const {
    signInWithEmail,
    signInWithGoogle,
    resendVerificationEmail,
    enterGuestMode,
    isSupabaseReady,
  } = useAuth();
  const { brand } = useBranding();
  const { data } = useData();
  const navigate = useNavigate();

  const lang = data.profile.preferredLanguage;
  const [emailOpen, setEmailOpen] = useState(import.meta.env.VITE_APP_ENV === 'staging');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [googleError, setGoogleError] = useState('');
  const [googleCancelled, setGoogleCancelled] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const googleInFlightRef = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setGoogleError('');
    setGoogleCancelled('');
    setNeedsVerify(false);
    setBusy(true);
    try {
      const res = await signInWithEmail(email, password);
      if (res.needsVerification) {
        setNeedsVerify(true);
      } else {
        navigate('/app');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleClick = async () => {
    if (googleInFlightRef.current || busy) return;
    googleInFlightRef.current = true;
    setError('');
    setGoogleError('');
    setGoogleCancelled('');
    setNeedsVerify(false);
    setGoogleBusy(true);
    try {
      const outcome = await signInWithGoogle();
      if (outcome === 'signed_in') {
        setGoogleBusy(false);
        navigate('/app', { replace: true });
      } else if (outcome === 'cancelled') {
        setGoogleCancelled(t(lang, 'googleSignInCancelled'));
        setGoogleBusy(false);
      }
    } catch (err) {
      if (err instanceof NativeGoogleAuthCancelledError) {
        setGoogleCancelled(t(lang, 'googleSignInCancelled'));
        setGoogleBusy(false);
      } else if (err instanceof NativeGoogleAuthBusyError) {
        setGoogleBusy(false);
      } else {
        setGoogleError(
          err instanceof Error ? err.message : 'Google sign-in failed. Please try again.',
        );
        setGoogleBusy(false);
      }
    } finally {
      googleInFlightRef.current = false;
    }
  };

  return (
    <AuthCardShell>
      <div className="space-y-4">
        <h1 className="text-lg font-extrabold tracking-tight">{t(lang, 'signInHeading')}</h1>
        <GoogleUnavailableMessage visible={!isSupabaseReady} lang={lang} />

        <GoogleAuthFeedback
          error={googleError}
          cancelledMessage={googleCancelled}
          disabled={!isSupabaseReady || googleBusy || busy}
          onRetry={() => void handleGoogleClick()}
          lang={lang}
        />

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm text-[#C2413B] dark:border-red-800 dark:bg-red-950"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {needsVerify ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs sm:text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            <p>Please verify your email address before signing in.</p>
            <button
              type="button"
              onClick={() => void resendVerificationEmail(email).catch((e) => setError(e.message))}
              className="mt-2 min-h-[44px] font-semibold underline"
            >
              Resend verification link
            </button>
          </div>
        ) : null}

        <button
          type="button"
          disabled={!isSupabaseReady || busy || googleBusy}
          aria-busy={googleBusy}
          onClick={() => void handleGoogleClick()}
          className="pb-btn-primary w-full text-base"
        >
          {googleBusy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : <GoogleMark />}
          <span>{googleBusy ? t(lang, 'signingInGoogle') : t(lang, 'continueGoogle')}</span>
        </button>

        <div className="space-y-3">
          <button
            type="button"
            aria-expanded={emailOpen}
            onClick={() => setEmailOpen((v) => !v)}
            className="pb-btn-secondary w-full justify-between px-4"
          >
            <span className="inline-flex items-center gap-2">
              <Mail className="h-4 w-4 text-[var(--pb-primary-text)]" />
              <span>{t(lang, 'continueEmail')}</span>
            </span>
            {emailOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {emailOpen ? (
            <form
              onSubmit={handleSubmit}
              className="space-y-3 rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-4"
            >
              <div>
                <label htmlFor="login-email" className="mb-1 block text-xs font-semibold">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pb-input"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="login-password" className="text-xs font-semibold">
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-bold text-[var(--pb-primary-text)] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pb-input pr-12"
                    placeholder="••••••••"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t(lang, 'hidePassword') : t(lang, 'showPassword')}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={!isSupabaseReady || busy || googleBusy}
                className="pb-btn-primary w-full"
              >
                {busy ? 'Signing in...' : t(lang, 'login')}
              </button>
              <p className="text-center text-xs text-[var(--pb-text-secondary)]">
                New to {brand.displayName}?{' '}
                <Link to="/register" className="font-bold text-[var(--pb-primary-text)] hover:underline">
                  Create account
                </Link>
              </p>
            </form>
          ) : null}
        </div>

        <div className="flex items-center gap-3 text-xs text-[var(--pb-text-secondary)]">
          <div className="h-px flex-1 bg-[var(--pb-border)]" />
          <span>or</span>
          <div className="h-px flex-1 bg-[var(--pb-border)]" />
        </div>

        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              enterGuestMode();
              navigate('/app');
            }}
            className="pb-btn-secondary w-full"
          >
            {t(lang, 'continueGuest')}
          </button>
          <p className="mt-2 text-xs text-[var(--pb-text-secondary)]">
            {t(lang, 'guestLocalNote')}
          </p>
        </div>
      </div>
    </AuthCardShell>
  );
};

export const RegisterPage: React.FC = () => {
  const { signUpWithEmail, signInWithGoogle, enterGuestMode, isSupabaseReady } = useAuth();
  const { data } = useData();
  const navigate = useNavigate();

  const lang = data.profile.preferredLanguage;
  const [emailOpen, setEmailOpen] = useState(import.meta.env.VITE_APP_ENV === 'staging');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [googleError, setGoogleError] = useState('');
  const [googleCancelled, setGoogleCancelled] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const googleInFlightRef = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setGoogleError('');
    setGoogleCancelled('');
    setBusy(true);
    try {
      const res = await signUpWithEmail(name, email, password);
      if (res.needsVerification) {
        setVerificationSent(true);
      } else {
        navigate('/app/onboarding');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleClick = async () => {
    if (googleInFlightRef.current || busy) return;
    googleInFlightRef.current = true;
    setError('');
    setGoogleError('');
    setGoogleCancelled('');
    setGoogleBusy(true);
    try {
      const outcome = await signInWithGoogle();
      if (outcome === 'signed_in') {
        setGoogleBusy(false);
        navigate('/app', { replace: true });
      } else if (outcome === 'cancelled') {
        setGoogleCancelled(t(lang, 'googleSignInCancelled'));
        setGoogleBusy(false);
      }
    } catch (err) {
      if (err instanceof NativeGoogleAuthCancelledError) {
        setGoogleCancelled(t(lang, 'googleSignInCancelled'));
        setGoogleBusy(false);
      } else if (err instanceof NativeGoogleAuthBusyError) {
        setGoogleBusy(false);
      } else {
        setGoogleError(
          err instanceof Error ? err.message : 'Google sign-in failed. Please try again.',
        );
        setGoogleBusy(false);
      }
    } finally {
      googleInFlightRef.current = false;
    }
  };

  return (
    <AuthCardShell>
      <div className="space-y-4">
        <h1 className="text-lg font-extrabold tracking-tight">{t(lang, 'createAccountHeading')}</h1>
        <GoogleUnavailableMessage visible={!isSupabaseReady} lang={lang} />

        {verificationSent ? (
          <div className="space-y-4 rounded-2xl border border-emerald-200 bg-[#E8F8F0] p-5 text-sm text-[#065F46]">
            <div className="flex items-center gap-2 font-bold">
              <Mail className="h-5 w-5" /> Check your inbox
            </div>
            <p>
              We sent a verification link to <strong>{email}</strong>. Click it to confirm your email and continue.
            </p>
            <Link to="/login" className="pb-btn-primary w-full">
              Go to Sign In
            </Link>
          </div>
        ) : (
          <>
            <GoogleAuthFeedback
              error={googleError}
              cancelledMessage={googleCancelled}
              disabled={!isSupabaseReady || googleBusy || busy}
              onRetry={() => void handleGoogleClick()}
              lang={lang}
            />

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm text-[#C2413B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <button
              type="button"
              disabled={!isSupabaseReady || busy || googleBusy}
              aria-busy={googleBusy}
              onClick={() => void handleGoogleClick()}
              className="pb-btn-primary w-full text-base"
            >
              {googleBusy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> : <GoogleMark />}
              <span>{googleBusy ? t(lang, 'signingInGoogle') : t(lang, 'continueGoogle')}</span>
            </button>

            <div className="space-y-3">
              <button
                type="button"
                aria-expanded={emailOpen}
                onClick={() => setEmailOpen((v) => !v)}
                className="pb-btn-secondary w-full justify-between px-4"
              >
                <span className="inline-flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[var(--pb-primary-text)]" />
                  <span>Sign up with Email</span>
                </span>
                {emailOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {emailOpen ? (
                <form
                  onSubmit={handleSubmit}
                  className="space-y-3 rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-4"
                >
                  <div>
                    <label htmlFor="register-name" className="mb-1 block text-xs font-semibold">Full Name</label>
                    <input
                      id="register-name"
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="pb-input"
                      placeholder="e.g. Priya Verma"
                      autoComplete="name"
                    />
                  </div>
                  <div>
                    <label htmlFor="register-email" className="mb-1 block text-xs font-semibold">Email</label>
                    <input
                      id="register-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pb-input"
                      placeholder="you@example.com"
                      autoComplete="email"
                    />
                  </div>
                  <div>
                    <label htmlFor="register-password" className="mb-1 block text-xs font-semibold">
                      Password (min 8 chars)
                    </label>
                    <div className="relative">
                      <input
                        id="register-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pb-input pr-12"
                        placeholder="Create a strong password"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? t(lang, 'hidePassword') : t(lang, 'showPassword')}
                        aria-pressed={showPassword}
                        className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!isSupabaseReady || busy || googleBusy}
                    className="pb-btn-primary w-full"
                  >
                    {busy ? 'Creating account...' : 'Create Account'}
                  </button>
                </form>
              ) : null}
            </div>

            <div className="flex items-center gap-3 text-xs text-[var(--pb-text-secondary)]">
              <div className="h-px flex-1 bg-[var(--pb-border)]" />
              <span>or</span>
              <div className="h-px flex-1 bg-[var(--pb-border)]" />
            </div>

            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  enterGuestMode();
                  navigate('/app/onboarding');
                }}
                className="pb-btn-secondary w-full"
              >
                {t(lang, 'continueGuest')}
              </button>
              <p className="mt-2 text-xs text-[var(--pb-text-secondary)]">
                {t(lang, 'guestLocalNote')}
              </p>
            </div>

            <p className="text-center text-xs text-[var(--pb-text-secondary)]">
              Already have an account?{' '}
              <Link to="/login" className="font-bold text-[var(--pb-primary-text)] hover:underline">
                {t(lang, 'login')}
              </Link>
            </p>
          </>
        )}
      </div>
    </AuthCardShell>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { sendPasswordReset, isSupabaseReady } = useAuth();
  const { data } = useData();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email');
    }
  };

  return (
    <AuthCardShell>
      <div className="space-y-4">
        <h1 className="text-lg font-bold">Reset your password</h1>
        <GoogleUnavailableMessage visible={!isSupabaseReady} lang={data.profile.preferredLanguage} />
        {sent ? (
          <div className="rounded-xl border border-emerald-200 bg-[#E8F8F0] p-4 text-sm text-[#065F46]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4" /> Password reset link sent
            </div>
            <p className="mt-1">Check {email} for your recovery link.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? <p className="text-sm text-[#C2413B]">{error}</p> : null}
            <div>
              <label htmlFor="forgot-email" className="mb-1 block text-xs font-semibold">Account Email</label>
              <input
                id="forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pb-input"
                placeholder="you@example.com"
              />
            </div>
            <button type="submit" disabled={!isSupabaseReady} className="pb-btn-primary w-full">
              Send Reset Link
            </button>
          </form>
        )}
        <Link
          to="/login"
          className="inline-flex min-h-[48px] w-full items-center justify-center text-sm font-bold text-[var(--pb-primary-text)] hover:underline"
        >
          Back to Sign In
        </Link>
      </div>
    </AuthCardShell>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const { updatePassword, syncSession } = useAuth();
  const { data } = useData();
  const lang = data.profile.preferredLanguage;
  const location = useLocation();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [verifyingLink, setVerifyingLink] = useState(() =>
    hasOAuthCallbackParams(location.search, location.hash),
  );

  useEffect(() => {
    if (!hasOAuthCallbackParams(location.search, location.hash)) {
      setVerifyingLink(false);
      return;
    }
    let active = true;
    setVerifyingLink(true);
    setError('');
    resolveAuthCallback({
      client: supabase ? supabase.auth : null,
      search: location.search,
      hash: location.hash,
    })
      .then(async (outcome) => {
        if (!active) return;
        if (outcome.status === 'authenticated') {
          await syncSession();
        } else {
          setError(outcome.message);
        }
        setVerifyingLink(false);
      })
      .catch(() => {
        if (active) {
          setError('Could not verify your password reset link. Please request a fresh link.');
          setVerifyingLink(false);
        }
      });
    return () => {
      active = false;
    };
  }, [location.hash, location.search, syncSession]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await updatePassword(password);
      setDone(true);
      setTimeout(() => navigate('/app'), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password update failed');
    }
  };

  return (
    <AuthCardShell>
      <div className="space-y-4">
        <h1 className="text-lg font-bold">Choose a new password</h1>
        {verifyingLink ? (
          <div className="flex items-center gap-2 text-sm text-[var(--pb-text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--pb-primary-text)]" />
            <span>Verifying reset link...</span>
          </div>
        ) : done ? (
          <div className="rounded-xl bg-[#E8F8F0] p-4 text-sm text-[#065F46]">
            Password updated! Redirecting to app...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#C2413B]">
                {error}
              </div>
            ) : null}
            <div>
              <label htmlFor="reset-new-password" className="mb-1 block text-xs font-semibold">
                New Password (min 8 chars)
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pb-input pr-12"
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t(lang, 'hidePassword') : t(lang, 'showPassword')}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <button type="submit" className="pb-btn-primary w-full">
              Update Password
            </button>
          </form>
        )}
      </div>
    </AuthCardShell>
  );
};

export const AuthCallbackPage: React.FC = () => {
  const { syncSession, enterGuestMode } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [checking, setChecking] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const verifyCallback = useCallback(async () => {
    setChecking(true);
    setErrorMessage(null);

    const outcome = await resolveAuthCallback({
      client: supabase ? supabase.auth : null,
      search: location.search,
      hash: location.hash,
    });

    if (outcome.status === 'authenticated') {
      await syncSession();
      navigate(outcome.redirectTo, { replace: true });
      return;
    }

    setErrorMessage(outcome.message);
    setChecking(false);
  }, [location.hash, location.search, navigate, syncSession]);

  useEffect(() => {
    void verifyCallback();
  }, [verifyCallback]);

  return (
    <AuthCardShell>
      {checking ? (
        <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--pb-primary-text)]" />
          <div className="text-sm font-semibold">Completing secure sign-in...</div>
          <p className="text-xs text-[var(--pb-text-secondary)]">Please wait a moment.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-[#C2413B]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1">
              <div className="font-bold">Sign-in could not be completed</div>
              <p className="text-xs leading-relaxed">{errorMessage}</p>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void verifyCallback()}
              className="pb-btn-primary w-full"
            >
              <RotateCw className="h-4 w-4" />
              Retry
            </button>

            <Link to="/login" className="pb-btn-secondary w-full">
              Back to Login
            </Link>

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => {
                  enterGuestMode();
                  navigate('/app', { replace: true });
                }}
                className="pb-btn-secondary w-full"
              >
                Continue as Guest
              </button>
            </div>
          </div>
        </div>
      )}
    </AuthCardShell>
  );
};
