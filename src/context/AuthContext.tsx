import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api';
import { clearAuthenticatedCachesOnSignOut } from '@/lib/offlineSync';
import { setAndroidActiveProfileScope } from '@/lib/androidBridge';

const GUEST_MODE_KEY = 'paisabachao-guest-active';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  isGuest: boolean;
  loading: boolean;
  isSupabaseReady: boolean;
  enterGuestMode: () => void;
  exitGuestMode: () => void;
  syncSession: () => Promise<Session | null>;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<{ needsVerification?: boolean }>;
  signUpWithEmail: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ needsVerification: boolean }>;
  resendVerificationEmail: (email: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  signOut: () => Promise<void>;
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

  useEffect(() => {
    prevUserIdRef.current = user?.id ?? null;
  }, [user?.id]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const nextUserId = data.session?.user?.id ?? null;
        if (prevUserIdRef.current && !nextUserId) {
          clearAuthenticatedCachesOnSignOut();
        }
        prevUserIdRef.current = nextUserId;
        setSession(data.session ?? null);
        setUser(data.session?.user ?? null);
        if (data.session?.user) {
          setIsGuest(false);
          try {
            localStorage.removeItem(GUEST_MODE_KEY);
          } catch {
            // ignore
          }
        }
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user?.id ?? null;
      if (prevUserIdRef.current && !nextUserId) {
        clearAuthenticatedCachesOnSignOut();
      }
      prevUserIdRef.current = nextUserId;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        setIsGuest(false);
        try {
          localStorage.removeItem(GUEST_MODE_KEY);
        } catch {
          // ignore
        }
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const enterGuestMode = () => {
    setIsGuest(true);
    try {
      localStorage.setItem(GUEST_MODE_KEY, 'true');
    } catch {
      // ignore
    }
  };

  const exitGuestMode = () => {
    setIsGuest(false);
    try {
      localStorage.removeItem(GUEST_MODE_KEY);
    } catch {
      // ignore
    }
  };

  const syncSession = useCallback(async (): Promise<Session | null> => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    const nextSession = data.session ?? null;
    setSession(nextSession);
    setUser(nextSession?.user ?? null);
    if (nextSession?.user) {
      setIsGuest(false);
      try {
        localStorage.removeItem(GUEST_MODE_KEY);
      } catch {
        // ignore
      }
    }
    return nextSession;
  }, []);

  const signInWithGoogle = async () => {
    if (!supabase) {
      throw new Error(UNAVAILABLE_ERROR);
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) throw error;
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
    setSession(data.session ?? null);
    setUser(data.user ?? null);
    return { needsVerification: false };
  };

  const signUpWithEmail = async (name: string, email: string, password: string) => {
    if (!supabase) {
      throw new Error(UNAVAILABLE_ERROR);
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: { full_name: name },
      },
    });
    if (error) throw error;
    if (data.session) {
      setSession(data.session);
      setUser(data.user ?? null);
    }
    return { needsVerification: !data.session };
  };

  const resendVerificationEmail = async (email: string) => {
    if (!supabase) throw new Error(UNAVAILABLE_ERROR);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) throw error;
  };

  const sendPasswordReset = async (email: string) => {
    if (!supabase) throw new Error(UNAVAILABLE_ERROR);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  };

  const updatePassword = async (newPassword: string) => {
    if (!supabase) throw new Error(UNAVAILABLE_ERROR);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  };

  const signOut = async () => {
    exitGuestMode();
    setAndroidActiveProfileScope('');
    clearAuthenticatedCachesOnSignOut();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setUser(null);
  };

  const deleteAccount = async () => {
    if (!supabase || !session?.access_token) {
      localStorage.removeItem('paisabachao-v2-guest');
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
    await signOut();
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
