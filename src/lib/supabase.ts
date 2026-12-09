import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type SupabaseKeyFormat = 'publishable' | 'legacy_jwt' | 'other' | 'none';

export interface SupabaseFrontendConfig {
  url: string;
  key: string;
  keyFormat: SupabaseKeyFormat;
  configured: boolean;
  error: string | null;
}

export function resolveSupabaseFrontendConfig(rawEnv: {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_SECRET_KEY?: string;
  VITE_SUPABASE_SERVICE_ROLE_KEY?: string;
}): SupabaseFrontendConfig {
  const url = (rawEnv.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableRaw = (rawEnv.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  const legacyAnonRaw = (rawEnv.VITE_SUPABASE_ANON_KEY || '').trim();
  const secretLeakRaw = (
    rawEnv.VITE_SUPABASE_SECRET_KEY ||
    rawEnv.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const key = publishableRaw || legacyAnonRaw;

  if (
    publishableRaw.startsWith('sb_secret_') ||
    legacyAnonRaw.startsWith('sb_secret_') ||
    Boolean(secretLeakRaw)
  ) {
    return {
      url,
      key: '',
      keyFormat: 'none',
      configured: false,
      error:
        'Security error: Supabase Secret Key (sb_secret_... / service_role) must NEVER be used in frontend VITE_* variables. Use VITE_SUPABASE_PUBLISHABLE_KEY (sb_publishable_...).',
    };
  }

  const keyFormat: SupabaseKeyFormat = !key
    ? 'none'
    : key.startsWith('sb_publishable_')
      ? 'publishable'
      : key.startsWith('eyJ')
        ? 'legacy_jwt'
        : 'other';

  const configured = Boolean(url && key);
  return {
    url,
    key,
    keyFormat,
    configured,
    error: null,
  };
}

export const supabaseConfig = resolveSupabaseFrontendConfig({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  VITE_SUPABASE_SECRET_KEY: import.meta.env.VITE_SUPABASE_SECRET_KEY as string | undefined,
  VITE_SUPABASE_SERVICE_ROLE_KEY: import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY as string | undefined,
});

if (supabaseConfig.error) {
  console.error(supabaseConfig.error);
}

export const isSupabaseConfigured = supabaseConfig.configured;

export const supabase: SupabaseClient | null = supabaseConfig.configured
  ? createClient(supabaseConfig.url, supabaseConfig.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;
