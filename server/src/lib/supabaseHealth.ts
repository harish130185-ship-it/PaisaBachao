import { createClient } from '@supabase/supabase-js';
import { env, getSupabaseKeyFormat, isSupabaseAdminConfigured, isSupabaseServerConfigured } from '../env.js';

export interface SupabaseVerificationReport {
  configured: boolean;
  adminConfigured: boolean;
  urlValid: boolean;
  keyFormat: 'publishable' | 'legacy_jwt' | 'secret' | 'other' | 'none';
  secretKeyExposedInFrontend: boolean;
  authReachable: boolean;
  restReachable: boolean;
  migrationsApplied: boolean;
  checkedTables: Array<{ table: string; exists: boolean; error?: string }>;
  errors: string[];
}

const CORE_TABLES = [
  'profiles',
  'family_groups',
  'expenses',
  'shopping_lists',
  'offers',
  'recharge_plans',
];

export async function verifySupabaseConnection(): Promise<SupabaseVerificationReport> {
  const errors: string[] = [];
  const keyFormat = getSupabaseKeyFormat(env.supabasePublishableKey);
  const urlValid = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(env.supabaseUrl) || /^https?:\/\//i.test(env.supabaseUrl);

  if (env.frontendHasSecretKeyLeak || keyFormat === 'secret') {
    errors.push(
      'Security violation: sb_secret_ key detected in publishable/frontend variable. Use sb_publishable_ instead.',
    );
  }

  if (!isSupabaseServerConfigured()) {
    if (!env.supabaseUrl) errors.push('SUPABASE_URL / VITE_SUPABASE_URL is empty.');
    if (!env.supabasePublishableKey) {
      errors.push('SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_PUBLISHABLE_KEY is empty.');
    }
    return {
      configured: false,
      adminConfigured: isSupabaseAdminConfigured(),
      urlValid,
      keyFormat,
      secretKeyExposedInFrontend: env.frontendHasSecretKeyLeak || keyFormat === 'secret',
      authReachable: false,
      restReachable: false,
      migrationsApplied: false,
      checkedTables: [],
      errors,
    };
  }

  let authReachable = false;
  let restReachable = false;

  try {
    const authRes = await fetch(`${env.supabaseUrl}/auth/v1/health`, {
      headers: { apikey: env.supabasePublishableKey },
    });
    authReachable = authRes.ok;
    if (!authRes.ok) {
      errors.push(`Auth health check returned HTTP ${authRes.status}.`);
    }
  } catch (err) {
    errors.push(`Auth endpoint unreachable: ${err instanceof Error ? err.message : 'network error'}`);
  }

  try {
    const restRes = await fetch(`${env.supabaseUrl}/rest/v1/`, {
      headers: { apikey: env.supabasePublishableKey },
    });
    restReachable = restRes.ok;
    if (!restRes.ok) {
      errors.push(`PostgREST endpoint returned HTTP ${restRes.status}.`);
    }
  } catch (err) {
    errors.push(`PostgREST endpoint unreachable: ${err instanceof Error ? err.message : 'network error'}`);
  }

  const client = createClient(env.supabaseUrl, env.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const checkedTables: Array<{ table: string; exists: boolean; error?: string }> = [];
  for (const table of CORE_TABLES) {
    const { error } = await client.from(table).select('*', { count: 'exact', head: true });
    if (!error) {
      checkedTables.push({ table, exists: true });
    } else {
      const missing =
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /could not find the table/i.test(error.message);
      if (missing) {
        checkedTables.push({ table, exists: false, error: error.message });
      } else {
        // RLS or permission response means the table itself exists in schema
        checkedTables.push({ table, exists: true, error: error.message });
      }
    }
  }

  const migrationsApplied =
    checkedTables.length === CORE_TABLES.length && checkedTables.every((t) => t.exists);

  return {
    configured: true,
    adminConfigured: isSupabaseAdminConfigured(),
    urlValid,
    keyFormat,
    secretKeyExposedInFrontend: false,
    authReachable,
    restReachable,
    migrationsApplied,
    checkedTables,
    errors,
  };
}
