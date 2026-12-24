export type BrandThemeId =
  | 'paisabachao'
  | 'corporate_blue'
  | 'royal_purple'
  | 'sunrise_orange'
  | 'ruby_red'
  | 'black_gold'
  | 'ocean_teal'
  | 'custom';

export interface BrandThemePreset {
  id: BrandThemeId;
  label: string;
  description: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  /** Optional dark-mode primary override (e.g., Gold on dark for Black & Gold theme). */
  darkPrimaryColor?: string;
  darkSecondaryColor?: string;
  darkAccentColor?: string;
  lightBg: string;
  lightSurface: string;
  lightSurfaceMuted: string;
  lightBorder: string;
  darkBg: string;
  darkSurface: string;
  darkSurfaceMuted: string;
  darkBorder: string;
}

export interface ResolvedThemeTokens {
  themeId: BrandThemeId;
  resolvedMode: 'light' | 'dark';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  cssVars: Record<string, string>;
  contrastOnPrimary: number;
  contrastPrimaryOnSurface: number;
  usedFallbackColors: boolean;
}

const HEX_SHORT_RE = /^#?([0-9a-f]{3})$/i;
const HEX_FULL_RE = /^#?([0-9a-f]{6})$/i;

export const FALLBACK_PRIMARY_COLOR = '#087F5B';
export const FALLBACK_SECONDARY_COLOR = '#065F46';
export const FALLBACK_ACCENT_COLOR = '#0F9A6E';

export const BRAND_THEME_PRESETS: Record<BrandThemeId, BrandThemePreset> = {
  paisabachao: {
    id: 'paisabachao',
    label: 'PaisaBachao Original',
    description: 'Signature emerald savings palette (default)',
    primaryColor: '#087F5B',
    secondaryColor: '#065F46',
    accentColor: '#0F9A6E',
    darkPrimaryColor: '#12A376',
    darkSecondaryColor: '#087F5B',
    darkAccentColor: '#34D399',
    lightBg: '#F7F9F8',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#EFF4F1',
    lightBorder: '#DCE6E0',
    darkBg: '#09110E',
    darkSurface: '#111D18',
    darkSurfaceMuted: '#172720',
    darkBorder: '#243830',
  },
  corporate_blue: {
    id: 'corporate_blue',
    label: 'Corporate Blue',
    description: 'Trusted enterprise blue for corporate portals',
    primaryColor: '#1D4ED8',
    secondaryColor: '#1E3A8A',
    accentColor: '#2563EB',
    darkPrimaryColor: '#3B82F6',
    darkSecondaryColor: '#1D4ED8',
    darkAccentColor: '#60A5FA',
    lightBg: '#F4F7FC',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#EBF1FA',
    lightBorder: '#D4DFEE',
    darkBg: '#080E1A',
    darkSurface: '#0F1829',
    darkSurfaceMuted: '#162238',
    darkBorder: '#243554',
  },
  royal_purple: {
    id: 'royal_purple',
    label: 'Royal Purple',
    description: 'Refined violet palette for modern SaaS teams',
    primaryColor: '#6D28D9',
    secondaryColor: '#4C1D95',
    accentColor: '#7C3AED',
    darkPrimaryColor: '#7C3AED',
    darkSecondaryColor: '#5B21B6',
    darkAccentColor: '#A78BFA',
    lightBg: '#F7F5FC',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#F0ECFA',
    lightBorder: '#DDD5EE',
    darkBg: '#0E091A',
    darkSurface: '#171029',
    darkSurfaceMuted: '#201638',
    darkBorder: '#342554',
  },
  sunrise_orange: {
    id: 'sunrise_orange',
    label: 'Sunrise Orange',
    description: 'Warm energetic amber-orange with strong contrast',
    primaryColor: '#C2410C',
    secondaryColor: '#9A3412',
    accentColor: '#EA580C',
    darkPrimaryColor: '#EA580C',
    darkSecondaryColor: '#C2410C',
    darkAccentColor: '#FB923C',
    lightBg: '#FCF8F5',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#F7EFE9',
    lightBorder: '#EBDCD0',
    darkBg: '#170E09',
    darkSurface: '#21150F',
    darkSurfaceMuted: '#2D1D15',
    darkBorder: '#442D20',
  },
  ruby_red: {
    id: 'ruby_red',
    label: 'Ruby Red',
    description: 'Crisp crimson brand identity (distinct from error alerts)',
    primaryColor: '#BE123C',
    secondaryColor: '#881337',
    accentColor: '#E11D48',
    darkPrimaryColor: '#E11D48',
    darkSecondaryColor: '#BE123C',
    darkAccentColor: '#FB7185',
    lightBg: '#FCF5F7',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#F8ECF0',
    lightBorder: '#EBD4DC',
    darkBg: '#170A0F',
    darkSurface: '#221017',
    darkSurfaceMuted: '#2F1620',
    darkBorder: '#4A2332',
  },
  black_gold: {
    id: 'black_gold',
    label: 'Premium Black and Gold',
    description: 'Executive charcoal and metallic gold accents',
    primaryColor: '#18181B',
    secondaryColor: '#92400E',
    accentColor: '#B45309',
    darkPrimaryColor: '#D4AF37',
    darkSecondaryColor: '#B45309',
    darkAccentColor: '#F3C969',
    lightBg: '#F9F8F4',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#F2EFE6',
    lightBorder: '#E2DCCB',
    darkBg: '#0B0B0D',
    darkSurface: '#151518',
    darkSurfaceMuted: '#1E1D1A',
    darkBorder: '#332E22',
  },
  ocean_teal: {
    id: 'ocean_teal',
    label: 'Ocean Teal',
    description: 'Balanced coastal teal for calm financial workflows',
    primaryColor: '#0F766E',
    secondaryColor: '#115E59',
    accentColor: '#0D9488',
    darkPrimaryColor: '#14B8A6',
    darkSecondaryColor: '#0F766E',
    darkAccentColor: '#2DD4BF',
    lightBg: '#F4F9F9',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#E8F3F2',
    lightBorder: '#CFE2E0',
    darkBg: '#071212',
    darkSurface: '#0E1E1E',
    darkSurfaceMuted: '#142929',
    darkBorder: '#213F3F',
  },
  custom: {
    id: 'custom',
    label: 'Custom Theme',
    description: 'Custom validated primary, secondary, and accent colors',
    primaryColor: FALLBACK_PRIMARY_COLOR,
    secondaryColor: FALLBACK_SECONDARY_COLOR,
    accentColor: FALLBACK_ACCENT_COLOR,
    lightBg: '#F7F9F8',
    lightSurface: '#FFFFFF',
    lightSurfaceMuted: '#EFF4F1',
    lightBorder: '#DCE6E0',
    darkBg: '#09110E',
    darkSurface: '#111D18',
    darkSurfaceMuted: '#172720',
    darkBorder: '#243830',
  },
};

export const BRAND_THEME_LIST: BrandThemePreset[] = [
  BRAND_THEME_PRESETS.paisabachao,
  BRAND_THEME_PRESETS.corporate_blue,
  BRAND_THEME_PRESETS.royal_purple,
  BRAND_THEME_PRESETS.sunrise_orange,
  BRAND_THEME_PRESETS.ruby_red,
  BRAND_THEME_PRESETS.black_gold,
  BRAND_THEME_PRESETS.ocean_teal,
  BRAND_THEME_PRESETS.custom,
];

export function isValidHexColor(input: string | null | undefined): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  return HEX_SHORT_RE.test(trimmed) || HEX_FULL_RE.test(trimmed);
}

/**
 * Validates and normalizes a CSS hex color (#RGB or #RRGGBB -> #RRGGBB).
 * Returns the provided safe fallback on invalid inputs.
 */
export function normalizeHexColor(
  input: string | null | undefined,
  fallback: string = FALLBACK_PRIMARY_COLOR,
): string {
  const safeFallback = HEX_FULL_RE.test((fallback || '').trim())
    ? `#${fallback.trim().replace(/^#/, '').toUpperCase()}`
    : FALLBACK_PRIMARY_COLOR;
  if (!input || typeof input !== 'string') return safeFallback;
  const trimmed = input.trim();
  const shortMatch = trimmed.match(HEX_SHORT_RE);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1]!.toUpperCase().split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const fullMatch = trimmed.match(HEX_FULL_RE);
  if (fullMatch) {
    return `#${fullMatch[1]!.toUpperCase()}`;
  }
  return safeFallback;
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHexColor(hex, FALLBACK_PRIMARY_COLOR).slice(1);
  return [
    parseInt(norm.slice(0, 2), 16),
    parseInt(norm.slice(2, 4), 16),
    parseInt(norm.slice(4, 6), 16),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function rgbTriplet(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${r} ${g} ${b}`;
}

export function mixHex(hexA: string, hexB: string, weightA: number): string {
  const w = Math.max(0, Math.min(1, weightA));
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHex(
    r1 * w + r2 * (1 - w),
    g1 * w + g2 * (1 - w),
    b1 * w + b2 * (1 - w),
  );
}

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function pickReadableForeground(backgroundHex: string): string {
  const whiteContrast = contrastRatio('#FFFFFF', backgroundHex);
  const darkContrast = contrastRatio('#0F172A', backgroundHex);
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#0F172A';
}

/**
 * Adjusts a brand color toward dark/light ink until it meets minimum readable contrast
 * against the target surface (light card or dark card).
 */
export function ensureContrastOnSurface(
  colorHex: string,
  surfaceHex: string,
  minRatio = 4.5,
): string {
  const start = normalizeHexColor(colorHex, FALLBACK_PRIMARY_COLOR);
  if (contrastRatio(start, surfaceHex) >= minRatio) return start;
  const surfaceIsDark = relativeLuminance(surfaceHex) < 0.35;
  const target = surfaceIsDark ? '#FFFFFF' : '#090D0B';
  for (let step = 1; step <= 18; step += 1) {
    const candidate = mixHex(target, start, step / 20);
    if (contrastRatio(candidate, surfaceHex) >= minRatio) {
      return candidate;
    }
  }
  return target;
}

function buildShadeScale(baseHex: string): Record<string, string> {
  return {
    50: mixHex(baseHex, '#FFFFFF', 0.09),
    100: mixHex(baseHex, '#FFFFFF', 0.18),
    200: mixHex(baseHex, '#FFFFFF', 0.34),
    300: mixHex(baseHex, '#FFFFFF', 0.54),
    400: mixHex(baseHex, '#FFFFFF', 0.74),
    500: mixHex(baseHex, '#FFFFFF', 0.88),
    600: baseHex,
    700: mixHex(baseHex, '#000000', 0.8),
    800: mixHex(baseHex, '#000000', 0.64),
    900: mixHex(baseHex, '#000000', 0.48),
    950: mixHex(baseHex, '#000000', 0.3),
  };
}

const PAISABACHAO_ORIGINAL_SHADES: Record<string, string> = {
  50: '#E8F8F0',
  100: '#D1F2E1',
  200: '#A3E4C4',
  300: '#6ECFA2',
  400: '#35B37C',
  500: '#0F9A6E',
  600: '#087F5B',
  700: '#065F46',
  800: '#054B37',
  900: '#043A2B',
  950: '#02241B',
};

export function resolveThemeTokens(params: {
  themeId: BrandThemeId;
  resolvedMode: 'light' | 'dark';
  primaryColor?: string | null;
  secondaryColor?: string | null;
  accentColor?: string | null;
}): ResolvedThemeTokens {
  const preset = BRAND_THEME_PRESETS[params.themeId] ?? BRAND_THEME_PRESETS.paisabachao;
  const isCustom = params.themeId === 'custom';
  const isDark = params.resolvedMode === 'dark';

  let usedFallbackColors = false;
  if (isCustom) {
    if (params.primaryColor && !isValidHexColor(params.primaryColor)) usedFallbackColors = true;
    if (params.secondaryColor && !isValidHexColor(params.secondaryColor)) usedFallbackColors = true;
    if (params.accentColor && !isValidHexColor(params.accentColor)) usedFallbackColors = true;
  }

  const basePrimary = isCustom
    ? normalizeHexColor(params.primaryColor, FALLBACK_PRIMARY_COLOR)
    : preset.primaryColor;
  const baseSecondary = isCustom
    ? normalizeHexColor(params.secondaryColor, mixHex(basePrimary, '#000000', 0.78))
    : preset.secondaryColor;
  const baseAccent = isCustom
    ? normalizeHexColor(params.accentColor, mixHex(basePrimary, '#FFFFFF', 0.85))
    : preset.accentColor;

  const activePrimary = isDark
    ? isCustom
      ? ensureContrastOnSurface(basePrimary, preset.darkSurface, 3.2)
      : (preset.darkPrimaryColor ?? basePrimary)
    : basePrimary;
  const activeSecondary = isDark
    ? isCustom
      ? baseSecondary
      : (preset.darkSecondaryColor ?? baseSecondary)
    : baseSecondary;
  const activeAccent = isDark
    ? isCustom
      ? ensureContrastOnSurface(baseAccent, preset.darkSurface, 4.5)
      : (preset.darkAccentColor ?? baseAccent)
    : baseAccent;

  const bg = isDark
    ? isCustom
      ? mixHex(basePrimary, '#090D0F', 0.06)
      : preset.darkBg
    : isCustom
      ? mixHex(basePrimary, '#F8F9FA', 0.03)
      : preset.lightBg;
  const surface = isDark
    ? isCustom
      ? mixHex(basePrimary, '#11161A', 0.07)
      : preset.darkSurface
    : preset.lightSurface;
  const surfaceMuted = isDark
    ? isCustom
      ? mixHex(basePrimary, '#192127', 0.1)
      : preset.darkSurfaceMuted
    : isCustom
      ? mixHex(basePrimary, '#F1F4F6', 0.07)
      : preset.lightSurfaceMuted;
  const border = isDark
    ? isCustom
      ? mixHex(basePrimary, '#28343C', 0.12)
      : preset.darkBorder
    : isCustom
      ? mixHex(basePrimary, '#DCE3E8', 0.11)
      : preset.lightBorder;

  const onPrimary = pickReadableForeground(activePrimary);
  const onSecondary = pickReadableForeground(activeSecondary);
  const onAccent = pickReadableForeground(activeAccent);
  const primaryText = isDark
    ? params.themeId === 'paisabachao'
      ? '#34D399'
      : ensureContrastOnSurface(activeAccent, surface, 4.5)
    : ensureContrastOnSurface(activePrimary, surface, 4.5);
  const primaryLight = isDark
    ? mixHex(activePrimary, surface, 0.22)
    : mixHex(activePrimary, '#FFFFFF', 0.11);
  const primaryDark = isDark
    ? activeSecondary
    : params.themeId === 'paisabachao'
      ? '#065F46'
      : mixHex(activePrimary, '#000000', 0.8);

  const shades =
    params.themeId === 'paisabachao'
      ? PAISABACHAO_ORIGINAL_SHADES
      : buildShadeScale(basePrimary);

  const cssVars: Record<string, string> = {
    '--pb-primary': activePrimary,
    '--pb-primary-dark': primaryDark,
    '--pb-primary-light': primaryLight,
    '--pb-secondary': activeSecondary,
    '--pb-accent': activeAccent,
    '--pb-on-primary': onPrimary,
    '--pb-on-secondary': onSecondary,
    '--pb-on-accent': onAccent,
    '--pb-primary-text': primaryText,
    '--pb-header-bg': surface,
    '--pb-header-border': border,
    '--pb-nav-active-bg': activePrimary,
    '--pb-nav-active-text': onPrimary,
    '--pb-focus-ring': isDark ? ensureContrastOnSurface(activePrimary, surface, 3.0) : activePrimary,
    '--pb-bg': bg,
    '--pb-surface': surface,
    '--pb-surface-muted': surfaceMuted,
    '--pb-border': border,
    '--pb-brand-50-rgb': rgbTriplet(shades[50]!),
    '--pb-brand-100-rgb': rgbTriplet(shades[100]!),
    '--pb-brand-200-rgb': rgbTriplet(shades[200]!),
    '--pb-brand-300-rgb': rgbTriplet(shades[300]!),
    '--pb-brand-400-rgb': rgbTriplet(shades[400]!),
    '--pb-brand-500-rgb': rgbTriplet(shades[500]!),
    '--pb-brand-600-rgb': rgbTriplet(shades[600]!),
    '--pb-brand-700-rgb': rgbTriplet(shades[700]!),
    '--pb-brand-800-rgb': rgbTriplet(shades[800]!),
    '--pb-brand-900-rgb': rgbTriplet(shades[900]!),
    '--pb-brand-950-rgb': rgbTriplet(shades[950]!),
  };

  return {
    themeId: preset.id,
    resolvedMode: params.resolvedMode,
    primaryColor: activePrimary,
    secondaryColor: activeSecondary,
    accentColor: activeAccent,
    cssVars,
    contrastOnPrimary: contrastRatio(onPrimary, activePrimary),
    contrastPrimaryOnSurface: contrastRatio(primaryText, surface),
    usedFallbackColors,
  };
}

export const BRAND_CSS_VAR_KEYS = [
  '--pb-primary',
  '--pb-primary-dark',
  '--pb-primary-light',
  '--pb-secondary',
  '--pb-accent',
  '--pb-on-primary',
  '--pb-on-secondary',
  '--pb-on-accent',
  '--pb-primary-text',
  '--pb-header-bg',
  '--pb-header-border',
  '--pb-nav-active-bg',
  '--pb-nav-active-text',
  '--pb-focus-ring',
  '--pb-bg',
  '--pb-surface',
  '--pb-surface-muted',
  '--pb-border',
  '--pb-brand-50-rgb',
  '--pb-brand-100-rgb',
  '--pb-brand-200-rgb',
  '--pb-brand-300-rgb',
  '--pb-brand-400-rgb',
  '--pb-brand-500-rgb',
  '--pb-brand-600-rgb',
  '--pb-brand-700-rgb',
  '--pb-brand-800-rgb',
  '--pb-brand-900-rgb',
  '--pb-brand-950-rgb',
] as const;

export function applyBrandThemeTokens(target: HTMLElement, tokens: ResolvedThemeTokens): void {
  for (const [key, value] of Object.entries(tokens.cssVars)) {
    target.style.setProperty(key, value);
  }
}

export function clearBrandThemeTokens(target: HTMLElement): void {
  for (const key of BRAND_CSS_VAR_KEYS) {
    target.style.removeProperty(key);
  }
}
