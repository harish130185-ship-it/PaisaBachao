import type { SupabaseClient } from '@supabase/supabase-js';
import {
  normalizeBrandConfig,
  type BrandConfig,
  type VerifiedCompanyBrandSource,
} from '@/config/branding';
import type { VerifiedCompanyBrandingRpcPayload } from '@/types/company';

/**
 * Disabled by default in Step 2 until migration 0011_multi_tenant_companies.sql
 * has been applied, verified in staging, and explicitly opted in via environment flag.
 */
export const COMPANY_BRANDING_ENABLED_BY_DEFAULT = false;

export const COMPANY_INVITATION_SAFE_COLUMNS = [
  'id',
  'company_id',
  'invited_email',
  'invited_role',
  'employee_code',
  'expires_at',
  'status',
  'invited_by',
  'accepted_by',
  'accepted_at',
  'revoked_by',
  'revoked_at',
  'created_at',
  'updated_at',
].join(',');

export function mapCompanyBrandingPayloadToBrandConfig(
  payload: VerifiedCompanyBrandingRpcPayload | null | undefined,
): BrandConfig | null {
  if (!payload || typeof payload !== 'object') return null;
  if (!payload.companyId || !payload.companyName) return null;
  // Server enforces these too; double-guard client side so personal fallback is guaranteed.
  if (payload.companyStatus !== 'active') return null;
  if (payload.subscriptionActive !== true) return null;
  if (payload.customBrandingEnabled !== true) return null;

  return normalizeBrandConfig({
    companyId: payload.companyId,
    companyCode: payload.companyCode,
    companyName: payload.companyName,
    displayName: payload.displayName,
    appName: payload.appName,
    logoUrl: payload.logoUrl,
    appIconUrl: payload.appIconUrl,
    tagline: payload.tagline,
    welcomeMessage: payload.welcomeMessage,
    themeId: payload.themeId,
    primaryColor: payload.primaryColor,
    secondaryColor: payload.secondaryColor,
    accentColor: payload.accentColor,
    brandingMode: payload.brandingMode,
    showPoweredBy: payload.showPoweredBy,
    supportEmail: payload.supportEmail,
    supportPhone: payload.supportPhone,
    websiteUrl: payload.websiteUrl,
    defaultLanguage: payload.defaultLanguage,
  });
}

export interface CompanyBrandingLoaderOptions {
  client: Pick<SupabaseClient, 'rpc'> | null;
  /** Must be explicitly true after migration 0011 is applied & verified. Defaults to false. */
  enabled?: boolean;
  /** Optional explicit company UUID for multi-company users; never sourced from URL/localStorage auth. */
  companyId?: string | null;
}

/**
 * Step 1-compatible VerifiedCompanyBrandSource backed by the authenticated RPC
 * `public.get_my_active_company_branding`.
 *
 * Security guarantees:
 *  - Disabled by default (`enabled = false`).
 *  - Never reads URL query params, localStorage, or company_code as authorization.
 *  - Always returns null on error, abort, missing client, inactive subscription,
 *    disabled custom_branding feature, suspended/left membership, or non-active company,
 *    forcing clean fallback to PaisaBachao personal branding.
 */
export function createVerifiedCompanyBrandSource(
  options: CompanyBrandingLoaderOptions,
): VerifiedCompanyBrandSource {
  const isEnabled = options.enabled ?? COMPANY_BRANDING_ENABLED_BY_DEFAULT;
  const targetCompanyId = options.companyId ?? null;

  return {
    async loadCompanyBrandForUser({ userId, signal }) {
      if (!isEnabled || !options.client || !userId) {
        return null;
      }
      if (signal?.aborted) {
        return null;
      }

      try {
        const { data, error } = await options.client.rpc('get_my_active_company_branding', {
          p_company_id: targetCompanyId,
        });
        if (error || signal?.aborted) {
          return null;
        }
        return mapCompanyBrandingPayloadToBrandConfig(
          data as VerifiedCompanyBrandingRpcPayload | null,
        );
      } catch {
        return null;
      }
    },
  };
}
