import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRAND_CONFIG,
  buildBrandExportPrefix,
  getBrandDocumentTitle,
  getBrandInitials,
  isDefaultPersonalBrand,
  normalizeBrandConfig,
  sanitizeBrandUrl,
  shouldShowPoweredBy,
} from '@/config/branding';
import { SAMPLE_BRANDS } from '@/config/sampleBrands';
import {
  BRAND_CSS_VAR_KEYS,
  BRAND_THEME_LIST,
  FALLBACK_PRIMARY_COLOR,
  contrastRatio,
  isValidHexColor,
  normalizeHexColor,
  resolveThemeTokens,
} from '@/config/themes';

describe('Multi-company white-label branding & theme engine (Step 1)', () => {
  it('preserves exact default PaisaBachao personal branding', () => {
    expect(DEFAULT_BRAND_CONFIG.companyName).toBe('PaisaBachao');
    expect(DEFAULT_BRAND_CONFIG.displayName).toBe('PaisaBachao');
    expect(DEFAULT_BRAND_CONFIG.appName).toBe('PaisaBachao');
    expect(DEFAULT_BRAND_CONFIG.themeId).toBe('paisabachao');
    expect(DEFAULT_BRAND_CONFIG.primaryColor).toBe('#087F5B');
    expect(DEFAULT_BRAND_CONFIG.brandingMode).toBe('PERSONAL');
    expect(DEFAULT_BRAND_CONFIG.showPoweredBy).toBe(false);
    expect(isDefaultPersonalBrand(DEFAULT_BRAND_CONFIG)).toBe(true);
    expect(getBrandDocumentTitle(DEFAULT_BRAND_CONFIG)).toBe(
      'PaisaBachao – Har Kharch Mein Bachat',
    );
    expect(buildBrandExportPrefix(DEFAULT_BRAND_CONFIG)).toBe('paisabachao');
  });

  it('resolves all 8 theme presets with accessible contrast in both Light and Dark modes', () => {
    expect(BRAND_THEME_LIST).toHaveLength(8);
    for (const preset of BRAND_THEME_LIST) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = resolveThemeTokens({
          themeId: preset.id,
          resolvedMode: mode,
          primaryColor: preset.id === 'custom' ? '#0E7490' : undefined,
          secondaryColor: preset.id === 'custom' ? '#155E75' : undefined,
          accentColor: preset.id === 'custom' ? '#06B6D4' : undefined,
        });
        expect(tokens.cssVars['--pb-primary']).toMatch(/^#[0-9A-F]{6}$/);
        expect(tokens.cssVars['--pb-on-primary']).toMatch(/^#[0-9A-F]{6}$/);
        expect(tokens.cssVars['--pb-brand-600-rgb']).toMatch(/^\d+\s\d+\s\d+$/);
        expect(tokens.contrastOnPrimary).toBeGreaterThanOrEqual(4.5);
        expect(tokens.contrastPrimaryOnSurface).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(
            tokens.cssVars['--pb-on-primary']!,
            tokens.cssVars['--pb-primary']!,
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps semantic financial colors separate from brand theme overrides', () => {
    expect(BRAND_CSS_VAR_KEYS).not.toContain('--pb-income');
    expect(BRAND_CSS_VAR_KEYS).not.toContain('--pb-expense');
    expect(BRAND_CSS_VAR_KEYS).not.toContain('--pb-info');
    expect(BRAND_CSS_VAR_KEYS).not.toContain('--pb-warning');
  });

  it('validates custom colors and falls back safely on invalid hex strings', () => {
    expect(isValidHexColor('#087F5B')).toBe(true);
    expect(isValidHexColor('#0af')).toBe(true);
    expect(isValidHexColor('not-a-color')).toBe(false);
    expect(normalizeHexColor('#0af')).toBe('#00AAFF');
    expect(normalizeHexColor('rgb(1,2,3)', FALLBACK_PRIMARY_COLOR)).toBe('#087F5B');
    expect(normalizeHexColor('#GGGGGG', '#1D4ED8')).toBe('#1D4ED8');

    const resolved = resolveThemeTokens({
      themeId: 'custom',
      resolvedMode: 'light',
      primaryColor: 'invalid-color',
      secondaryColor: '#112233',
      accentColor: 'javascript:alert(1)',
    });
    expect(resolved.usedFallbackColors).toBe(true);
    expect(resolved.primaryColor).toBe(FALLBACK_PRIMARY_COLOR);
  });

  it('sanitizes brand URLs, bounds long names, and computes initials/export slugs safely', () => {
    expect(sanitizeBrandUrl('javascript:alert(1)', { allowImageDataUri: true })).toBeNull();
    expect(sanitizeBrandUrl('data:text/html,<script>alert(1)</script>', { allowImageDataUri: true })).toBeNull();
    expect(sanitizeBrandUrl('https://example.com/logo.png', { allowImageDataUri: true })).toBe(
      'https://example.com/logo.png',
    );
    expect(sanitizeBrandUrl('/icon.svg', { allowImageDataUri: true })).toBe('/icon.svg');
    expect(
      sanitizeBrandUrl('data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E', {
        allowImageDataUri: true,
      }),
    ).toBeTruthy();

    const longNormalized = normalizeBrandConfig({
      companyName: 'A'.repeat(180),
      displayName: 'Very Long Enterprise Textile & Manufacturing Group Pvt Ltd',
      brandingMode: 'WHITE_LABEL',
      themeId: 'unknown_theme' as never,
      logoUrl: 'javascript:void(0)',
    });
    expect(longNormalized.companyName.length).toBeLessThanOrEqual(100);
    expect(longNormalized.themeId).toBe('paisabachao');
    expect(longNormalized.logoUrl).toBeNull();

    expect(getBrandInitials('ABC Textiles')).toBe('AT');
    expect(getBrandInitials('Acme')).toBe('AC');
    expect(getBrandInitials('')).toBe('₹');
    expect(buildBrandExportPrefix(SAMPLE_BRANDS[1]!)).toBe('abc-textiles-finance');
  });

  it('applies PoweredBy rules cleanly across PERSONAL, CO_BRANDED, and WHITE_LABEL', () => {
    const [personal, abc, xyz] = SAMPLE_BRANDS;
    expect(shouldShowPoweredBy(personal!)).toBe(false);
    expect(shouldShowPoweredBy(abc!)).toBe(true); // CO_BRANDED
    expect(shouldShowPoweredBy(xyz!)).toBe(false); // WHITE_LABEL with showPoweredBy: false
    expect(
      shouldShowPoweredBy(
        normalizeBrandConfig({
          ...xyz,
          showPoweredBy: true,
        }),
      ),
    ).toBe(true);
  });

  it('guards account-switch/logout clearing, dev-only preview exclusion, and PWA preservation', () => {
    const ctxSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/BrandingContext.tsx'),
      'utf8',
    );
    expect(ctxSrc).toContain('import.meta.env.DEV');
    expect(ctxSrc).toContain('setPreviewBrandState(null)');
    expect(ctxSrc).toContain('setVerifiedCompanyBrand(null)');
    expect(ctxSrc).not.toContain('URLSearchParams');
    expect(ctxSrc).not.toContain('localStorage');

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('<BrandingProvider>');
    expect(appSrc).toContain('import.meta.env.DEV && DevBrandingPreviewPage');

    const previewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/dev/BrandingPreviewPage.tsx'),
      'utf8',
    );
    expect(previewSrc).toContain('if (!import.meta.env.DEV)');
    expect(previewSrc).not.toContain('useData');

    const manifestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'public/manifest.json'),
      'utf8',
    );
    expect(manifestSrc).toContain('"short_name": "PaisaBachao"');
    expect(manifestSrc).toContain('"theme_color": "#087F5B"');
  });

  it('keeps BrandingPreviewPage appearance strictly isolated and responsive (Step 1.1)', () => {
    const previewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/dev/BrandingPreviewPage.tsx'),
      'utf8',
    );

    // Theme persistence isolation: read-only useTheme(), zero mutations or storage writes
    expect(previewSrc).not.toContain('setTheme(');
    expect(previewSrc).not.toContain('toggleTheme(');
    expect(previewSrc).not.toContain('applyRemoteTheme(');
    expect(previewSrc).not.toContain('localStorage.setItem');
    expect(previewSrc).not.toContain('localStorage.removeItem');
    expect(previewSrc).toContain('setPreviewMode(resolvedTheme)');
    expect(previewSrc).not.toContain('dark:bg-emerald-950');

    // Responsive grid/flex guards: minmax(0,1fr), single-column narrow presets, no raw 1fr tracks
    expect(previewSrc).toContain('lg:grid-cols-[360px_minmax(0,1fr)]');
    expect(previewSrc).toContain('sm:grid-cols-[168px_minmax(0,1fr)]');
    expect(previewSrc).not.toContain('grid-cols-[360px_1fr]');
    expect(previewSrc).not.toContain('grid-cols-[176px_1fr]');
    expect(previewSrc).toContain('grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2');
    expect(previewSrc).not.toContain('overflow-x-hidden');
  });
});
