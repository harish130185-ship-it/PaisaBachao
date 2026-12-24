import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BRAND_CONFIG } from '@/config/branding';
import {
  COMPANY_BRANDING_ENABLED_BY_DEFAULT,
  COMPANY_INVITATION_SAFE_COLUMNS,
  createVerifiedCompanyBrandSource,
  mapCompanyBrandingPayloadToBrandConfig,
} from '@/lib/companyBrandingLoader';
import {
  COMPANY_FEATURE_KEYS,
  type CompanyMemberRole,
  type CompanyMemberStatus,
  type CompanyStatus,
  type SubscriptionStatus,
  type VerifiedCompanyBrandingRpcPayload,
} from '@/types/company';

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  'supabase/migrations/0011_multi_tenant_companies.sql',
);
const ROLLBACK_PATH = path.resolve(
  process.cwd(),
  'supabase/rollbacks/0011_multi_tenant_companies_rollback.sql',
);
const SQL_TEST_PATH = path.resolve(
  process.cwd(),
  'supabase/tests/0011_multi_tenant_rls_security.sql',
);

const SAMPLE_RPC_PAYLOAD: VerifiedCompanyBrandingRpcPayload = {
  companyId: '20000000-0000-4000-8000-000000000001',
  companyCode: 'ACME_IN',
  companyName: 'Acme Corp India Pvt Ltd',
  displayName: 'Acme Corp',
  appName: 'Acme SpendDesk',
  logoUrl: 'https://cdn.acme.example/logo.png',
  appIconUrl: null,
  tagline: 'Employee Expense Companion',
  welcomeMessage: 'Welcome to Acme SpendDesk',
  themeId: 'corporate_blue',
  primaryColor: '#1D4ED8',
  secondaryColor: '#1E3A8A',
  accentColor: '#2563EB',
  brandingMode: 'CO_BRANDED',
  showPoweredBy: true,
  supportEmail: 'support@acme.example',
  supportPhone: '+91 22 4000 0000',
  websiteUrl: 'https://acme.example',
  defaultLanguage: 'en',
  companyStatus: 'active',
  subscriptionActive: true,
  customBrandingEnabled: true,
};

describe('Step 2 Multi-Tenant Company SQL Migration & Security Invariants', () => {
  const migrationSql = fs.readFileSync(MIGRATION_PATH, 'utf8');
  const rollbackSql = fs.readFileSync(ROLLBACK_PATH, 'utf8');
  const sqlTest = fs.readFileSync(SQL_TEST_PATH, 'utf8');

  it('creates all 8 required tables with RLS enabled and deny-by-default grants', () => {
    const tables = [
      'platform_admins',
      'companies',
      'company_branding',
      'company_members',
      'company_subscriptions',
      'company_features',
      'company_invitations',
      'company_audit_logs',
    ];
    for (const tbl of tables) {
      expect(migrationSql).toContain(`create table if not exists public.${tbl}`);
      expect(migrationSql).toContain(`alter table public.${tbl} enable row level security;`);
    }
    expect(migrationSql).toContain('from public, anon, authenticated;');
    expect(migrationSql).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(migrationSql).not.toMatch(/grant\s+.*\s+to\s+anon\b/i);
  });

  it('never alters, drops, or truncates existing personal or family financial tables', () => {
    const existingTables = [
      'profiles',
      'expenses',
      'incomes',
      'finance_accounts',
      'udhar_entries',
      'bill_reminders',
      'savings_goals',
      'family_groups',
      'family_members',
      'family_invites',
      'shopping_lists',
      'shopping_items',
      'backup_oauth_tokens',
    ];
    for (const tbl of existingTables) {
      expect(migrationSql).not.toMatch(new RegExp(`alter\\s+table\\s+public\\.${tbl}\\b`, 'i'));
      expect(migrationSql).not.toMatch(new RegExp(`drop\\s+table\\s+.*${tbl}\\b`, 'i'));
      expect(migrationSql).not.toMatch(new RegExp(`create\\s+policy\\s+.*\\s+on\\s+public\\.${tbl}\\b`, 'i'));
    }
    expect(migrationSql).not.toMatch(/truncate\s+/i);
  });

  it('seeds all 10 corporate feature keys, supports all 8 Step 1 themes, and validates colors/URLs', () => {
    expect(COMPANY_FEATURE_KEYS).toHaveLength(10);
    for (const key of COMPANY_FEATURE_KEYS) {
      expect(migrationSql).toContain(`'${key}'`);
    }
    const themes = [
      'paisabachao',
      'corporate_blue',
      'royal_purple',
      'sunrise_orange',
      'ruby_red',
      'black_gold',
      'ocean_teal',
      'custom',
    ];
    for (const theme of themes) {
      expect(migrationSql).toContain(`'${theme}'`);
    }
    expect(migrationSql).toContain('is_valid_hex_color');
    expect(migrationSql).toContain('is_valid_brand_image_url');
  });

  it('enforces hashed single-use invites, seat-limit locking, non-recursive helpers, and immutable audit logs', () => {
    expect(migrationSql).toContain('invitation_token_hash text not null unique');
    expect(migrationSql).toContain("encode(digest(v_raw_token, 'sha256'), 'hex')");
    expect(migrationSql).toContain('set search_path = public, extensions');
    expect(migrationSql).toContain('for update;');
    expect(migrationSql).toContain('tg_company_members_role_guard');
    expect(migrationSql).toMatch(/tg_company_members_role_guard[\s\S]*?security invoker/i);
    expect(migrationSql).toContain('prevent_audit_log_mutation');
    expect(migrationSql).toContain('before update or delete on public.company_audit_logs');
    // Column-level exclusion of invitation_token_hash for authenticated role
    expect(COMPANY_INVITATION_SAFE_COLUMNS).not.toContain('invitation_token_hash');
    expect(migrationSql).toContain('Exclude invitation_token_hash from client-readable columns');
    // No company_code self-join RPC
    expect(migrationSql).not.toMatch(/join_company_by_code/i);
  });

  it('ships rollback script limited strictly to Step 2 objects and isolated BEGIN/ROLLBACK SQL test', () => {
    expect(rollbackSql).toContain('begin;');
    expect(rollbackSql).toContain('commit;');
    expect(rollbackSql).toContain('drop table if exists public.company_audit_logs cascade;');
    expect(rollbackSql).not.toMatch(/drop\s+table\s+.*(expenses|incomes|profiles|family_groups)\b/i);

    expect(sqlTest).toContain('begin;');
    expect(sqlTest).toContain('rollback;');
    expect(sqlTest).toContain('TEST_A');
    expect(sqlTest).toContain('TEST_B');
    expect(sqlTest).toContain('suspended@test.invalid');
    expect(sqlTest).toContain('former@test.invalid');
    expect(sqlTest).toContain('personal@test.invalid');
    expect(sqlTest).toContain('platform-admin@test.invalid');
  });
});

describe('Step 2 Verified Company Branding Loader (disabled by default)', () => {
  it('stays disabled by default and falls back to null (personal branding)', async () => {
    expect(COMPANY_BRANDING_ENABLED_BY_DEFAULT).toBe(false);
    const rpc = vi.fn().mockResolvedValue({ data: SAMPLE_RPC_PAYLOAD, error: null });
    const source = createVerifiedCompanyBrandSource({ client: { rpc } });
    const result = await source.loadCompanyBrandForUser({ userId: 'u-1' });
    expect(result).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('maps active verified payload cleanly when explicitly enabled and rejects inactive/expired states', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: SAMPLE_RPC_PAYLOAD, error: null });
    const source = createVerifiedCompanyBrandSource({
      client: { rpc },
      enabled: true,
      companyId: SAMPLE_RPC_PAYLOAD.companyId,
    });

    const loaded = await source.loadCompanyBrandForUser({ userId: 'u-1' });
    expect(rpc).toHaveBeenCalledWith('get_my_active_company_branding', {
      p_company_id: SAMPLE_RPC_PAYLOAD.companyId,
    });
    expect(loaded?.companyId).toBe(SAMPLE_RPC_PAYLOAD.companyId);
    expect(loaded?.themeId).toBe('corporate_blue');
    expect(loaded?.displayName).toBe('Acme Corp');

    expect(
      mapCompanyBrandingPayloadToBrandConfig({ ...SAMPLE_RPC_PAYLOAD, companyStatus: 'suspended' }),
    ).toBeNull();
    expect(
      mapCompanyBrandingPayloadToBrandConfig({ ...SAMPLE_RPC_PAYLOAD, subscriptionActive: false }),
    ).toBeNull();
    expect(
      mapCompanyBrandingPayloadToBrandConfig({
        ...SAMPLE_RPC_PAYLOAD,
        customBrandingEnabled: false,
      }),
    ).toBeNull();
    expect(mapCompanyBrandingPayloadToBrandConfig(null)).toBeNull();
    expect(DEFAULT_BRAND_CONFIG.brandingMode).toBe('PERSONAL');
  });

  it('falls back safely on RPC error, thrown exception, abort signal, or missing client', async () => {
    const errorSource = createVerifiedCompanyBrandSource({
      client: { rpc: vi.fn().mockResolvedValue({ data: null, error: { message: 'boom' } }) },
      enabled: true,
    });
    expect(await errorSource.loadCompanyBrandForUser({ userId: 'u-1' })).toBeNull();

    const throwSource = createVerifiedCompanyBrandSource({
      client: { rpc: vi.fn().mockRejectedValue(new Error('offline')) },
      enabled: true,
    });
    expect(await throwSource.loadCompanyBrandForUser({ userId: 'u-1' })).toBeNull();

    const controller = new AbortController();
    controller.abort();
    const rpc = vi.fn();
    const abortedSource = createVerifiedCompanyBrandSource({ client: { rpc }, enabled: true });
    expect(
      await abortedSource.loadCompanyBrandForUser({ userId: 'u-1', signal: controller.signal }),
    ).toBeNull();
    expect(rpc).not.toHaveBeenCalled();

    const loaderSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/companyBrandingLoader.ts'),
      'utf8',
    );
    expect(loaderSrc).not.toMatch(/URLSearchParams|localStorage\.|service_role/i);
  });
});

describe('Step 2 Ten-Actor Enterprise Isolation Policy Matrix (in-memory simulation)', () => {
  interface SimCompany {
    id: string;
    status: CompanyStatus;
    subscriptionStatus: SubscriptionStatus;
    employeeLimit: number;
    customBrandingEnabled: boolean;
  }
  interface SimMember {
    companyId: string;
    userId: string;
    role: CompanyMemberRole;
    status: CompanyMemberStatus;
    employeeCode?: string;
  }
  interface SimExpense {
    id: string;
    ownerId: string;
    familyId?: string;
    visibility: 'private' | 'family';
  }
  interface SimActor {
    id: string | null; // null = anon
    isPlatformAdmin: boolean;
    familyIds: string[];
  }

  const companies: SimCompany[] = [
    { id: 'A', status: 'active', subscriptionStatus: 'active', employeeLimit: 2, customBrandingEnabled: true },
    { id: 'B', status: 'active', subscriptionStatus: 'active', employeeLimit: 5, customBrandingEnabled: true },
  ];
  const members: SimMember[] = [
    { companyId: 'A', userId: 'adminA', role: 'company_admin', status: 'active', employeeCode: 'A-1' },
    { companyId: 'A', userId: 'empA', role: 'employee', status: 'active', employeeCode: 'A-2' },
    { companyId: 'A', userId: 'suspA', role: 'employee', status: 'suspended', employeeCode: 'A-3' },
    { companyId: 'A', userId: 'formerA', role: 'employee', status: 'left', employeeCode: 'A-4' },
    { companyId: 'B', userId: 'adminB', role: 'company_admin', status: 'active', employeeCode: 'B-1' },
    { companyId: 'B', userId: 'empB', role: 'employee', status: 'active', employeeCode: 'B-2' },
  ];
  const expenses: SimExpense[] = [
    { id: 'e-priv-a', ownerId: 'empA', visibility: 'private' },
    { id: 'e-fam-a', ownerId: 'empA', familyId: 'fam-1', visibility: 'family' },
  ];

  const canReadCompany = (actor: SimActor, comp: SimCompany) => {
    if (!actor.id) return false;
    if (actor.isPlatformAdmin) return true;
    const m = members.find((r) => r.companyId === comp.id && r.userId === actor.id);
    if (!m || m.status !== 'active') return false;
    return m.role === 'company_admin'
      ? ['draft', 'active', 'suspended'].includes(comp.status)
      : comp.status === 'active';
  };
  const canWriteSubscription = (actor: SimActor) => Boolean(actor.id && actor.isPlatformAdmin);
  const canReadExpense = (actor: SimActor, exp: SimExpense) => {
    if (!actor.id) return false;
    return (
      exp.ownerId === actor.id ||
      (exp.visibility === 'family' && Boolean(exp.familyId && actor.familyIds.includes(exp.familyId)))
    );
  };
  const getBranding = (actor: SimActor, comp: SimCompany) => {
    if (!canReadCompany(actor, comp)) return null;
    if (comp.status !== 'active' || comp.subscriptionStatus !== 'active' || !comp.customBrandingEnabled) {
      return null;
    }
    return comp.id;
  };
  const canAddSeat = (comp: SimCompany) => {
    const activeCount = members.filter((m) => m.companyId === comp.id && m.status === 'active').length;
    return activeCount < comp.employeeLimit;
  };

  const actors: Record<string, SimActor> = {
    anon: { id: null, isPlatformAdmin: false, familyIds: [] },
    platformAdmin: { id: 'plat', isPlatformAdmin: true, familyIds: [] },
    adminA: { id: 'adminA', isPlatformAdmin: false, familyIds: [] },
    adminB: { id: 'adminB', isPlatformAdmin: false, familyIds: [] },
    empA: { id: 'empA', isPlatformAdmin: false, familyIds: ['fam-1'] },
    empB: { id: 'empB', isPlatformAdmin: false, familyIds: [] },
    personal: { id: 'personal', isPlatformAdmin: false, familyIds: [] },
    suspendedA: { id: 'suspA', isPlatformAdmin: false, familyIds: [] },
    formerA: { id: 'formerA', isPlatformAdmin: false, familyIds: [] },
    spouse: { id: 'spouse', isPlatformAdmin: false, familyIds: ['fam-1'] },
  };

  it('enforces cross-company isolation, personal/family privacy, seat caps, and expiry fallback', () => {
    const [compA, compB] = companies as [SimCompany, SimCompany];
    const [privExp, famExp] = expenses as [SimExpense, SimExpense];

    // Cross-company isolation
    expect(canReadCompany(actors.anon!, compA)).toBe(false);
    expect(canReadCompany(actors.adminA!, compA)).toBe(true);
    expect(canReadCompany(actors.adminA!, compB)).toBe(false);
    expect(canReadCompany(actors.adminB!, compA)).toBe(false);
    expect(canReadCompany(actors.empA!, compA)).toBe(true);
    expect(canReadCompany(actors.empA!, compB)).toBe(false);
    expect(canReadCompany(actors.empB!, compA)).toBe(false);
    expect(canReadCompany(actors.personal!, compA)).toBe(false);
    expect(canReadCompany(actors.suspendedA!, compA)).toBe(false);
    expect(canReadCompany(actors.formerA!, compA)).toBe(false);
    expect(canReadCompany(actors.platformAdmin!, compA)).toBe(true);
    expect(canReadCompany(actors.platformAdmin!, compB)).toBe(true);

    // Subscription write restricted strictly to Platform Admin
    expect(canWriteSubscription(actors.adminA!)).toBe(false);
    expect(canWriteSubscription(actors.empA!)).toBe(false);
    expect(canWriteSubscription(actors.platformAdmin!)).toBe(true);

    // Personal & family financial privacy (neither company admin nor platform admin sees employee records!)
    expect(canReadExpense(actors.empA!, privExp)).toBe(true);
    expect(canReadExpense(actors.spouse!, famExp)).toBe(true);
    expect(canReadExpense(actors.spouse!, privExp)).toBe(false);
    expect(canReadExpense(actors.adminA!, privExp)).toBe(false);
    expect(canReadExpense(actors.adminA!, famExp)).toBe(false);
    expect(canReadExpense(actors.platformAdmin!, privExp)).toBe(false);
    expect(canReadExpense(actors.platformAdmin!, famExp)).toBe(false);

    // Employee limit reached on Company A (2/2 active)
    expect(canAddSeat(compA)).toBe(false);
    expect(canAddSeat(compB)).toBe(true);

    // Suspended/former get null branding; expired subscription falls back without blocking personal expenses
    expect(getBranding(actors.suspendedA!, compA)).toBeNull();
    expect(getBranding(actors.formerA!, compA)).toBeNull();
    expect(getBranding(actors.empA!, { ...compA, subscriptionStatus: 'expired' })).toBeNull();
    expect(canReadExpense(actors.empA!, privExp)).toBe(true);
  });
});
