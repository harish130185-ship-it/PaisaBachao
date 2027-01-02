import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api';
import { activeSessionGuard } from '@/lib/accountIsolation';
import { clearAuthenticatedCachesOnSignOut } from '@/lib/offlineSync';
import {
  clearAndroidPendingSuggestionsForScope,
  getAndroidBridgeStatus,
  isAndroidNotificationBridgeAvailable,
  resolveNativeCaptureScope,
  setAndroidActiveProfileScope,
} from '@/lib/androidBridge';
import {
  clearNativeGoogleCredentialState,
  isNativeGoogleAuthBridgeAvailable,
  NativeGoogleAuthBusyError,
  NativeGoogleAuthCancelledError,
  requestNativeGoogleIdToken,
  toReadableNativeGoogleSupabaseError,
} from '@/lib/nativeGoogleAuth';
import { clearGuestLocalData } from '@/lib/accountDeletion';
import { clearDeviceNotificationState } from '@/lib/deviceNotifications';
import { resolveAuthRedirectUrls } from '@/lib/authRedirect';

const GUEST_MODE_KEY = 'paisabachao-guest-active';

export type GoogleSignInOutcome = 'signed_in' | 'redirecting' | 'cancelled';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  isGuest: boolean;
  loading: boolean;
  isSupabaseReady: boolean;
  enterGuestMode: () => void;
  exitGuestMode: () => void;
  syncSession: () => Promise<Session | null>;
  signInWithGoogle: () => Promise<GoogleSignInOutcome>;
  signInWithEmail: (email: string, password: string) => Promise<{ needsVerification?: boolean }>;
  signUpWithEmail: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ needsVerification: boolean }>;
  resendVerificationEmail: (email: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  signOut: (opts?: { forceLocalCleanup?: boolean }) => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const UNAVAILABLE_ERROR =
  'Google & email sign-in is unavailable right now. Please continue as Guest below.';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isGuest, setIsGuest] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GUEST_MODE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const prevUserIdRef = useRef<string | null>(null);
  const signOutInFlightRef = useRef<Promise<void> | null>(null);
  const isGuestRef = useRef<boolean>(isGuest);
  isGuestRef.current = isGuest;

  useEffect(() => {
    prevUserIdRef.current = user?.id ?? null;
  }, [user?.id]);

  const getRedirectUrls = () =>
    resolveAuthRedirectUrls({
      isAndroidApp: isAndroidNotificationBridgeAvailable(),
      webOrigin: window.location.origin,
      hostedAndroidOrigin: getAndroidBridgeStatus()?.hostedOrigin ?? null,
      envPublicAppUrl: import.meta.env.VITE_PUBLIC_APP_URL as string | undefined,
    });

  useEffect(() => {
    if (!supabase) {
      setAndroidActiveProfileScope(resolveNativeCaptureScope(null, isGuestRef.current));
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const nextUserId = data.session?.user?.id ?? null;
        if (activeSessionGuard.state.signingOut) {
          setLoading(false);
          return;
        }
        if (prevUserIdRef.current && !nextUserId) {
          activeSessionGuard.beginSignOut(prevUserIdRef.current);
          clearAuthenticatedCachesOnSignOut();
          clearAndroidPendingSuggestionsForScope(prevUserIdRef.current);
          clearDeviceNotificationState(prevUserIdRef.current);
          activeSessionGuard.completeSignOut();
          clearAuthenticatedCachesOnSignOut();
        } else if (prevUserIdRef.current && nextUserId && prevUserIdRef.current !== nextUserId) {
          activeSessionGuard.setScope(nextUserId);
          clearAndroidPendingSuggestionsForScope(prevUserIdRef.current);
          clearDeviceNotificationState(prevUserIdRef.current);
        } else {
          activeSessionGuard.setScope(nextUserId ?? 'guest');
        }
        prevUserIdRef.current = nextUserId;
        setSession(data.session ?? null);
        setUser(data.session?.user ?? null);
        if (data.session?.user) {
          isGuestRef.current = false;
          setIsGuest(false);
          try {
            localStorage.removeItem(GUEST_MODE_KEY);
          } catch {
            // ignore
          }
          setAndroidActiveProfileScope(data.session.user.id);
        } else {
          // Strictly pause native capture when logged out and Guest Mode is OFF
          setAndroidActiveProfileScope(resolveNativeCaptureScope(null, isGuestRef.current));
        }
        setLoading(false);
      })
      .catch(() => {
        if (mounted) {
          setAndroidActiveProfileScope(resolveNativeCaptureScope(null, isGuestRef.current));
          setLoading(false);
        }
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user?.id ?? null;
      if (activeSessionGuard.state.signingOut) {
        // Ignore concurrent token refreshes for the outgoing session while sign-out is in flight.
        if (!nextUserId) {
          clearAuthenticatedCachesOnSignOut();
        }
        return;
      }
      if (prevUserIdRef.current && !nextUserId) {
        activeSessionGuard.beginSignOut(prevUserIdRef.current);
        clearAuthenticatedCachesOnSignOut();
        clearAndroidPendingSuggestionsForScope(prevUserIdRef.current);
        clearDeviceNotificationState(prevUserIdRef.current);
        prevUserIdRef.current = null;
        setSession(null);
        setUser(null);
        setAndroidActiveProfileScope(resolveNativeCaptureScope(null, isGuestRef.current));
        activeSessionGuard.completeSignOut();
        clearAuthenticatedCachesOnSignOut();
        return;
      } else if (prevUserIdRef.current && nextUserId && prevUserIdRef.current !== nextUserId) {
        activeSessionGuard.setScope(nextUserId);
        clearAndroidPendingSuggestionsForScope(prevUserIdRef.current);
        clearDeviceNotificationState(prevUserIdRef.current);
      } else {
        activeSessionGuard.setScope(nextUserId ?? 'guest');
      }
      prevUserIdRef.current = nextUserId;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        isGuestRef.current = false;
        setIsGuest(false);
        try {
          localStorage.removeItem(GUEST_MODE_KEY);
        } catch {
          // ignore
        }
        setAndroidActiveProfileScope(nextSession.user.id);
      } else {
        setAndroidActiveProfileScope(resolveNativeCaptureScope(null, isGuestRef.current));
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const enterGuestMode = () => {
    isGuestRef.current = true;
    setIsGuest(true);
    try {
      localStorage.setItem(GUEST_MODE_KEY, 'true');
    } catch {
      // ignore
    }
    setAndroidActiveProfileScope(resolveNativeCaptureScope(prevUserIdRef.current, true));
  };

  const exitGuestMode = () => {
    isGuestRef.current = false;
    setIsGuest(false);
    try {
      localStorage.removeItem(GUEST_MODE_KEY);
    } catch {
      // ignore
    }
    setAndroidActiveProfileScope(resolveNativeCaptureScope(prevUserIdRef.current, false));
    if (!prevUserIdRef.current) {
      clearDeviceNotificationState('guest');
    }
  };

  const syncSession = useCallback(async (): Promise<Session | null> => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    const nextSession = data.session ?? null;
    const nextUserId = nextSession?.user?.id ?? null;
    if (activeSessionGuard.state.signingOut) {
      return null;
    }
    if (prevUserIdRef.current && nextUserId && prevUserIdRef.current !== nextUserId) {
      activeSessionGuard.setScope(nextUserId);
      clearAndroidPendingSuggestionsForScope(prevUserIdRef.current);
      clearDeviceNotificationState(prevUserIdRef.current);
    } else {
      activeSessionGuard.setScope(nextUserId ?? 'guest');
    }
    prevUserIdRef.current = nextUserId;
    setSession(nextSession);
    setUser(nextSession?.user ?? null);
    if (nextSession?.user) {
      isGuestRef.current = false;
      setIsGuest(false);
      try {
        localStorage.removeItem(GUEST_MODE_KEY);
      } catch {
        // ignore
      }
      setAndroidActiveProfileScope(nextSession.user.id);
    } else {
      setAndroidActiveProfileScope(resolveNativeCaptureScope(null, isGuestRef.current));
    }
    return nextSession;
  }, []);

  const signInWithGoogle = async (): Promise<GoogleSignInOutcome> => {
    if (!supabase) {
      throw new Error(UNAVAILABLE_ERROR);
    }

    if (isAndroidNotificationBridgeAvailable()) {
      const bridgeStatus = getAndroidBridgeStatus();
      if (!isNativeGoogleAuthBridgeAvailable() || bridgeStatus?.nativeGoogleAuthAvailable === false) {
        throw new Error(
          'Native Google sign-in requires an updated Android System WebView. Please update it or continue with Email or Guest Mode.',
        );
      }
      if (bridgeStatus?.nativeGoogleAuthConfigured === false) {
        throw new Error(
          'Native Google sign-in is not configured for this build yet. Please use Email sign-in or Guest Mode.',
        );
      }

      // Strictly use Android Credential Manager (never launch external Chrome for normal APK sign-in).
      const nativeResult = await requestNativeGoogleIdToken();
      if (nativeResult.status === 'cancelled') {
        throw new NativeGoogleAuthCancelledError(nativeResult.message);
      }
      if (nativeResult.status === 'busy') {
        throw new NativeGoogleAuthBusyError(nativeResult.message);
      }
      if (nativeResult.status === 'error') {
        throw new Error(nativeResult.message);
      }

      const { data, error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: nativeResult.idToken,
        nonce: nativeResult.nonce,
      });
      if (error) {
        throw new Error(toReadableNativeGoogleSupabaseError(error.message));
      }

      const nextSession = data.session ?? null;
      const nextUser = data.user ?? nextSession?.user ?? null;
      if (!nextSession || !nextUser) {
        throw new Error('Could not start your session. Please tap Retry.');
      }

      if (prevUserIdRef.current && prevUserIdRef.current !== nextUser.id) {
        clearAndroidPendingSuggestionsForScope(prevUserIdRef.current);
        clearDeviceNotificationState(prevUserIdRef.current);
      }
      activeSessionGuard.setScope(nextUser.id);
      prevUserIdRef.current = nextUser.id;
      isGuestRef.current = false;
      setIsGuest(false);
      try {
        localStorage.removeItem(GUEST_MODE_KEY);
      } catch {
        // ignore
      }
      setSession(nextSession);
      setUser(nextUser);
      setAndroidActiveProfileScope(nextUser.id);
      return 'signed_in';
    }

    const redirect = getRedirectUrls();
    if (!redirect.ok) {
      throw new Error(redirect.error);
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirect.callbackUrl,
      },
    });
    if (error) throw error;
    return 'redirecting';
  };

  const signInWithEmail = async (email: string, password: string) => {
    if (!supabase) {
      throw new Error(UNAVAILABLE_ERROR);
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      if (/email not confirmed/i.test(error.message)) {
        return { needsVerification: true };
      }
      throw error;
    }
    if (!data.user?.email_confirmed_at) {
      return { needsVerification: true };
    }
    if (data.user?.id) {
      activeSessionGuard.setScope(data.user.id);
      prevUserIdRef.current = data.user.id;
    }
    setSession(data.session ?? null);
    setUser(data.user ?? null);
    return { needsVerification: false };
  };

  const signUpWithEmail = async (name: string, email: string, password: string) => {
    if (!supabase) {
      throw new Error(UNAVAILABLE_ERROR);
    }
    const redirect = getRedirectUrls();
    if (!redirect.ok) {
      throw new Error(redirect.error);
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirect.callbackUrl,
        data: { full_name: name },
      },
    });
    if (error) throw error;
    if (data.session) {
      if (data.user?.id) {
        activeSessionGuard.setScope(data.user.id);
        prevUserIdRef.current = data.user.id;
      }
      setSession(data.session);
      setUser(data.user ?? null);
    }
    return { needsVerification: !data.session };
  };

  const resendVerificationEmail = async (email: string) => {
    if (!supabase) throw new Error(UNAVAILABLE_ERROR);
    const redirect = getRedirectUrls();
    if (!redirect.ok) {
      throw new Error(redirect.error);
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: redirect.callbackUrl },
    });
    if (error) throw error;
  };

  const sendPasswordReset = async (email: string) => {
    if (!supabase) throw new Error(UNAVAILABLE_ERROR);
    const redirect = getRedirectUrls();
    if (!redirect.ok) {
      throw new Error(redirect.error);
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: redirect.resetPasswordUrl,
    });
    if (error) throw error;
  };

  const updatePassword = async (newPassword: string) => {
    if (!supabase) throw new Error(UNAVAILABLE_ERROR);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  };

  const signOut = async (opts?: { forceLocalCleanup?: boolean }) => {
    if (signOutInFlightRef.current) {
      await signOutInFlightRef.current;
      return;
    }

    const run = (async () => {
      const prevId = user?.id ?? prevUserIdRef.current ?? null;
      const forceLocal = Boolean(opts?.forceLocalCleanup);

      // 1. Synchronously invalidate the outgoing session generation BEFORE any async work.
      //    DataContext immediately stops Realtime subscriptions, debounce timers, polling,
      //    and rejects any late in-flight cache or outbox writes for the outgoing account.
      activeSessionGuard.beginSignOut(prevId);

      // 2. Perform async auth logout BEFORE deleting local outbox/caches so a failed logout
      //    never wipes unsynced records or leaves the user falsely signed out.
      let signOutErr: Error | null = null;
      if (supabase) {
        try {
          const { error } = forceLocal
            ? await supabase.auth.signOut({ scope: 'local' })
            : await supabase.auth.signOut();
          if (error) {
            signOutErr = error;
          }
        } catch (err) {
          signOutErr = err instanceof Error ? err : new Error('Sign out failed');
        }
      }

      if (signOutErr && !forceLocal && supabase) {
        // Re-check whether the Supabase session is still active; if so, roll back safely
        // with a fresh generation so user data, outboxes, and sync stay intact.
        let sessionStillActive = true;
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          sessionStillActive = Boolean(sessionData.session?.user?.id && (!prevId || sessionData.session.user.id === prevId));
        } catch {
          sessionStillActive = true;
        }
        if (sessionStillActive) {
          activeSessionGuard.cancelSignOut(prevId);
          throw signOutErr;
        }
      }

      if (isAndroidNotificationBridgeAvailable()) {
        try {
          await clearNativeGoogleCredentialState();
        } catch {
          // Best-effort credential clearing; do not block completed Supabase sign-out.
        }
      }

      // 3. Logout succeeded (or forced local cleanup after account deletion): scrub ONLY
      //    authenticated account state while preserving Guest Mode data intact.
      prevUserIdRef.current = null;
      isGuestRef.current = false;
      setIsGuest(false);
      try {
        localStorage.removeItem(GUEST_MODE_KEY);
      } catch {
        // ignore
      }
      if (prevId) {
        clearAndroidPendingSuggestionsForScope(prevId);
        clearDeviceNotificationState(prevId);
      } else {
        clearDeviceNotificationState('');
      }
      setAndroidActiveProfileScope('');
      clearAuthenticatedCachesOnSignOut();
      setSession(null);
      setUser(null);
      activeSessionGuard.completeSignOut();
      clearAuthenticatedCachesOnSignOut();
    })();

    signOutInFlightRef.current = run;
    try {
      await run;
    } finally {
      signOutInFlightRef.current = null;
    }
  };

  const deleteAccount = async () => {
    if (!supabase || !session?.access_token) {
      clearGuestLocalData();
      exitGuestMode();
      return;
    }

    try {
      await apiFetch('/api/account', {
        method: 'DELETE',
        token: session.access_token,
      });
    } catch {
      const { error } = await supabase.functions.invoke('delete-account');
      if (error) throw error;
    }
    await signOut({ forceLocalCleanup: true });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isGuest,
        loading,
        isSupabaseReady: isSupabaseConfigured,
        enterGuestMode,
        exitGuestMode,
        syncSession,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resendVerificationEmail,
        sendPasswordReset,
        updatePassword,
        signOut,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
