import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Mail } from 'lucide-react';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

const SupabaseNotice: React.FC = () => {
  const { isSupabaseReady, enterGuestMode } = useAuth();
  const navigate = useNavigate();
  if (isSupabaseReady) return null;

  return (
    <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
      <div className="font-semibold">Supabase environment keys not configured yet</div>
      <p className="mt-1 text-xs">
        Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
        <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> (<code className="font-mono">sb_publishable_...</code>) in <code className="font-mono">.env</code> to enable Google Sign-In and cloud sync. Meanwhile, all features work locally in Guest Mode.
      </p>
      <button
        type="button"
        onClick={() => {
          enterGuestMode();
          navigate('/app');
        }}
        className="pb-btn-primary mt-3 text-xs"
      >
        Continue in Guest Mode
      </button>
    </div>
  );
};

export const LoginPage: React.FC = () => {
  const { signInWithEmail, signInWithGoogle, resendVerificationEmail, enterGuestMode, isSupabaseReady } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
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
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="pb-card p-6 sm:p-8">
          <h1 className="text-2xl font-bold">Welcome back</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Sign in to access your PaisaBachao household workspace.
          </p>

          <div className="mt-5">
            <SupabaseNotice />
          </div>

          {error ? (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {needsVerify ? (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
              <p>Please verify your email address before signing in.</p>
              <button
                type="button"
                onClick={() => resendVerificationEmail(email)}
                className="mt-2 font-semibold underline"
              >
                Resend verification link
              </button>
            </div>
          ) : null}

          <button
            type="button"
            disabled={!isSupabaseReady || busy}
            onClick={() => signInWithGoogle().catch((e) => setError(e.message))}
            className="pb-btn-secondary w-full"
          >
            Continue with Google
          </button>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>OR WITH EMAIL</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium">Email</label>
              <input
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
                <label className="text-sm font-medium">Password</label>
                <Link to="/forgot-password" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
                  Forgot password?
                </Link>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pb-input"
                placeholder="••••••••"
              />
            </div>

            <button type="submit" disabled={!isSupabaseReady || busy} className="pb-btn-primary w-full">
              {busy ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 text-center text-sm dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                enterGuestMode();
                navigate('/app');
              }}
              className="pb-btn-secondary w-full"
            >
              Continue as Guest (Local Device)
            </button>
            <p className="text-slate-600 dark:text-slate-400">
              New to PaisaBachao?{' '}
              <Link to="/register" className="font-semibold text-brand-700 hover:underline dark:text-brand-300">
                Create account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};

export const RegisterPage: React.FC = () => {
  const { signUpWithEmail, signInWithGoogle, enterGuestMode, isSupabaseReady } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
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

  return (
    <PublicLayout>
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="pb-card p-6 sm:p-8">
          <h1 className="text-2xl font-bold">Create your account</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Start managing family budgets and grocery savings securely.
          </p>

          <div className="mt-5">
            <SupabaseNotice />
          </div>

          {verificationSent ? (
            <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
              <div className="flex items-center gap-2 font-bold">
                <Mail className="h-5 w-5" /> Check your inbox
              </div>
              <p>
                We sent a verification link to <strong>{email}</strong>. Click it to confirm your email and begin your personalized onboarding.
              </p>
              <Link to="/login" className="pb-btn-primary w-full">
                Go to Sign In
              </Link>
            </div>
          ) : (
            <>
              {error ? (
                <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">
                  {error}
                </div>
              ) : null}

              <button
                type="button"
                disabled={!isSupabaseReady || busy}
                onClick={() => signInWithGoogle().catch((e) => setError(e.message))}
                className="pb-btn-secondary w-full"
              >
                Sign up with Google
              </button>

              <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span>OR WITH EMAIL</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium">Full Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="pb-input"
                    placeholder="e.g. Priya Verma"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pb-input"
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium">Password (min 8 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pb-input"
                    placeholder="Create a strong password"
                  />
                </div>
                <button type="submit" disabled={!isSupabaseReady || busy} className="pb-btn-primary w-full">
                  {busy ? 'Creating account...' : 'Create Account'}
                </button>
              </form>

              <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 text-center text-sm dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    enterGuestMode();
                    navigate('/app/onboarding');
                  }}
                  className="pb-btn-secondary w-full"
                >
                  Try Guest Mode First
                </button>
                <p className="text-slate-600 dark:text-slate-400">
                  Already have an account?{' '}
                  <Link to="/login" className="font-semibold text-brand-700 hover:underline dark:text-brand-300">
                    Log In
                  </Link>
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </PublicLayout>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { sendPasswordReset, isSupabaseReady } = useAuth();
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
    <PublicLayout>
      <div className="mx-auto max-w-md px-4 py-14">
        <div className="pb-card p-6 sm:p-8 space-y-4">
          <h1 className="text-2xl font-bold">Reset your password</h1>
          <SupabaseNotice />
          {sent ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" /> Password reset link sent
              </div>
              <p className="mt-1">Check {email} for your recovery link.</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <div>
                <label className="mb-1 block text-sm font-medium">Account Email</label>
                <input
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
          <Link to="/login" className="block text-center text-sm font-semibold text-brand-700 hover:underline">
            Back to Sign In
          </Link>
        </div>
      </div>
    </PublicLayout>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const { updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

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
    <PublicLayout>
      <div className="mx-auto max-w-md px-4 py-14">
        <div className="pb-card p-6 sm:p-8 space-y-4">
          <h1 className="text-2xl font-bold">Choose a new password</h1>
          {done ? (
            <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
              Password updated! Redirecting to dashboard...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <div>
                <label className="mb-1 block text-sm font-medium">New Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pb-input"
                />
              </div>
              <button type="submit" className="pb-btn-primary w-full">
                Update Password
              </button>
            </form>
          )}
        </div>
      </div>
    </PublicLayout>
  );
};

export const AuthCallbackPage: React.FC = () => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!supabase) {
      navigate('/login');
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        navigate('/app');
      } else {
        navigate('/login');
      }
    });
  }, [navigate]);

  return (
    <PublicLayout>
      <div className="flex min-h-[50vh] items-center justify-center p-8 text-sm text-slate-600">
        Completing secure sign-in...
      </div>
    </PublicLayout>
  );
};
