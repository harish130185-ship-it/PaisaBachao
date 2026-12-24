import type { LanguageCode } from '@/types/domain';
import {
  BRAND_THEME_PRESETS,
  FALLBACK_ACCENT_COLOR,
  FALLBACK_PRIMARY_COLOR,
  FALLBACK_SECONDARY_COLOR,
  normalizeHexColor,
  type BrandThemeId,
} from './themes';

export type BrandingMode = 'PERSONAL' | 'CO_BRANDED' | 'WHITE_LABEL';

export interface BrandConfig {
  companyId: string | null;
  companyCode: string | null;
  companyName: string;
  displayName: string;
  appName: string;
  logoUrl: string | null;
  appIconUrl: string | null;
  welcomeMessage: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  themeId: BrandThemeId;
  supportEmail: string | null;
  supportPhone: string | null;
  websiteUrl: string | null;
  defaultLanguage: LanguageCode;
  showPoweredBy: boolean;
  brandingMode: BrandingMode;
  tagline?: string | null;
}

/**
 * Future integration seam for loading verified company branding from Supabase.
 * In Step 1 this interface is intentionally not backed by any DB queries or migrations.
 * Never use URL query params or localStorage values as authorization for company membership.
 */
export interface VerifiedCompanyBrandSource {
  loadCompanyBrandForUser: (params: {
    userId: string;
    signal?: AbortSignal;
  }) => Promise<Partial<BrandConfig> | null>;
}

export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  companyId: null,
  companyCode: null,
  companyName: 'PaisaBachao',
  displayName: 'PaisaBachao',
  appName: 'PaisaBachao',
  logoUrl: null,
  appIconUrl: '/icon.svg',
  welcomeMessage: null,
  primaryColor: FALLBACK_PRIMARY_COLOR,
  secondaryColor: FALLBACK_SECONDARY_COLOR,
  accentColor: FALLBACK_ACCENT_COLOR,
  themeId: 'paisabachao',
  supportEmail: null,
  supportPhone: null,
  websiteUrl: null,
  defaultLanguage: 'en',
  showPoweredBy: false,
  brandingMode: 'PERSONAL',
  tagline: null,
};

const VALID_MODES = new Set<BrandingMode>(['PERSONAL', 'CO_BRANDED', 'WHITE_LABEL']);
const VALID_LANGS = new Set<LanguageCode>(['en', 'hi', 'hg', 'gu']);

function sanitizeText(raw: string | null | undefined, fallback: string, maxLen = 120): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function sanitizeOptionalText(raw: string | null | undefined, maxLen = 180): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

/**
 * Validates URLs for logos, icons, and support websites.
 * Blocks javascript:, vbscript:, and HTML data URIs; allows https/http, safe relative paths,
 * and image data URIs (for offline/preview SVG/PNG assets rendered strictly inside <img>).
 */
export function sanitizeBrandUrl(
  raw: string | null | undefined,
  opts?: { allowImageDataUri?: boolean },
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (opts?.allowImageDataUri) {
    if (/^data:image\/(?:svg\+xml|png|jpeg|jpg|webp|gif)(?:;charset=[^;,]+)?(?:;base64)?,/i.test(trimmed)) {
      return trimmed;
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeThemeId(raw: string | null | undefined): BrandThemeId {
  if (raw && raw in BRAND_THEME_PRESETS) {
    return raw as BrandThemeId;
  }
  return 'paisabachao';
}

export function normalizeBrandConfig(raw: Partial<BrandConfig> | null | undefined): BrandConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BRAND_CONFIG };
  }

  const themeId = sanitizeThemeId(raw.themeId);
  const preset = BRAND_THEME_PRESETS[themeId];
  const brandingMode: BrandingMode =
    raw.brandingMode && VALID_MODES.has(raw.brandingMode) ? raw.brandingMode : 'PERSONAL';
  const defaultLanguage: LanguageCode =
    raw.defaultLanguage && VALID_LANGS.has(raw.defaultLanguage) ? raw.defaultLanguage : 'en';

  const companyName = sanitizeText(raw.companyName, DEFAULT_BRAND_CONFIG.companyName, 100);
  const displayName = sanitizeText(raw.displayName, companyName, 80);
  const appName = sanitizeText(raw.appName, displayName, 80);

  return {
    companyId: sanitizeOptionalText(raw.companyId, 64),
    companyCode: sanitizeOptionalText(raw.companyCode, 40),
    companyName,
    displayName,
    appName,
    logoUrl: sanitizeBrandUrl(raw.logoUrl, { allowImageDataUri: true }),
    appIconUrl: sanitizeBrandUrl(raw.appIconUrl, { allowImageDataUri: true }) ?? DEFAULT_BRAND_CONFIG.appIconUrl,
    welcomeMessage: sanitizeOptionalText(raw.welcomeMessage, 180),
    primaryColor: normalizeHexColor(raw.primaryColor, preset.primaryColor),
    secondaryColor: normalizeHexColor(raw.secondaryColor, preset.secondaryColor),
    accentColor: normalizeHexColor(raw.accentColor, preset.accentColor),
    themeId,
    supportEmail: sanitizeOptionalText(raw.supportEmail, 120),
    supportPhone: sanitizeOptionalText(raw.supportPhone, 40),
    websiteUrl: sanitizeBrandUrl(raw.websiteUrl),
    defaultLanguage,
    showPoweredBy:
      brandingMode === 'PERSONAL'
        ? false
        : typeof raw.showPoweredBy === 'boolean'
          ? raw.showPoweredBy
          : brandingMode === 'CO_BRANDED',
    brandingMode,
    tagline: sanitizeOptionalText(raw.tagline, 100),
  };
}

export function shouldShowPoweredBy(brand: BrandConfig): boolean {
  if (brand.brandingMode === 'PERSONAL') return false;
  if (brand.brandingMode === 'CO_BRANDED') return true;
  return Boolean(brand.showPoweredBy);
}

export function isDefaultPersonalBrand(brand: BrandConfig): boolean {
  return (
    brand.brandingMode === 'PERSONAL' &&
    brand.themeId === 'paisabachao' &&
    !brand.companyId &&
    !brand.logoUrl &&
    brand.displayName === DEFAULT_BRAND_CONFIG.displayName
  );
}

export function getBrandInitials(name: string): string {
  const words = (name || '')
    .trim()
    .split(/[\s\-_]+/)
    .filter(Boolean);
  if (words.length === 0) return '₹';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}

export function buildBrandExportPrefix(brand: BrandConfig): string {
  const slug = (brand.appName || brand.displayName || 'paisabachao')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || 'paisabachao';
}

export function getBrandDocumentTitle(brand: BrandConfig): string {
  if (isDefaultPersonalBrand(brand)) {
    return 'PaisaBachao – Har Kharch Mein Bachat';
  }
  const suffix =
    brand.tagline ||
    (brand.companyName && brand.companyName !== brand.appName ? brand.companyName : '');
  return suffix ? `${brand.appName} – ${suffix}` : brand.appName;
}
