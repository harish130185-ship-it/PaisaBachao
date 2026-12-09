import { describe, expect, it } from 'vitest';
import { resolveSupabaseFrontendConfig } from '@/lib/supabase';

describe('resolveSupabaseFrontendConfig', () => {
  it('accepts modern sb_publishable_ API keys cleanly', () => {
    const cfg = resolveSupabaseFrontendConfig({
      VITE_SUPABASE_URL: 'https://demo-project.supabase.co/',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key_12345',
    });

    expect(cfg.configured).toBe(true);
    expect(cfg.url).toBe('https://demo-project.supabase.co');
    expect(cfg.keyFormat).toBe('publishable');
    expect(cfg.error).toBeNull();
  });

  it('blocks sb_secret_ keys from ever initializing in frontend code', () => {
    const cfg = resolveSupabaseFrontendConfig({
      VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_never_expose_this',
    });

    expect(cfg.configured).toBe(false);
    expect(cfg.key).toBe('');
    expect(cfg.error).toContain('sb_secret_');
  });

  it('stays unconfigured gracefully when env vars are empty', () => {
    const cfg = resolveSupabaseFrontendConfig({});
    expect(cfg.configured).toBe(false);
    expect(cfg.keyFormat).toBe('none');
    expect(cfg.error).toBeNull();
  });

  it('supports legacy VITE_SUPABASE_ANON_KEY fallback for existing setups while blocking secrets', () => {
    const legacy = resolveSupabaseFrontendConfig({
      VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.demo',
    });
    expect(legacy.configured).toBe(true);
    expect(legacy.keyFormat).toBe('legacy_jwt');
    expect(legacy.error).toBeNull();

    const leakedSecretInLegacy = resolveSupabaseFrontendConfig({
      VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_secret_leaked_key',
    });
    expect(leakedSecretInLegacy.configured).toBe(false);
    expect(leakedSecretInLegacy.error).toContain('sb_secret_');

    const leakedSecretVar = resolveSupabaseFrontendConfig({
      VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo_key',
      VITE_SUPABASE_SERVICE_ROLE_KEY: 'secret_value',
    });
    expect(leakedSecretVar.configured).toBe(false);
    expect(leakedSecretVar.key).toBe('');
  });
});
