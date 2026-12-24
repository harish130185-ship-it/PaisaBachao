import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Home,
  Inbox,
  Monitor,
  Moon,
  Palette,
  ReceiptIndianRupee,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Sun,
  BarChart3,
  LayoutGrid,
} from 'lucide-react';
import {
  DEFAULT_BRAND_CONFIG,
  normalizeBrandConfig,
  type BrandConfig,
  type BrandingMode,
} from '@/config/branding';
import { SAMPLE_BRANDS } from '@/config/sampleBrands';
import {
  BRAND_THEME_LIST,
  BRAND_THEME_PRESETS,
  isValidHexColor,
  resolveThemeTokens,
  type BrandThemeId,
} from '@/config/themes';
import { BrandLogo, PoweredByBadge } from '@/components/common/BrandLogo';
import { useBranding } from '@/context/BrandingContext';
import { useTheme } from '@/context/ThemeContext';

type PreviewDevice = 'desktop' | 'mobile';
type PreviewMode = 'light' | 'dark';

const MockWorkspaceSurface: React.FC<{
  brand: BrandConfig;
  mode: PreviewMode;
  device: PreviewDevice;
}> = ({ brand, mode, device }) => {
  const tokens = useMemo(
    () =>
      resolveThemeTokens({
        themeId: brand.themeId,
        resolvedMode: mode,
        primaryColor: brand.primaryColor,
        secondaryColor: brand.secondaryColor,
        accentColor: brand.accentColor,
      }),
    [brand, mode],
  );

  const isDark = mode === 'dark';
  const styleVars = tokens.cssVars as React.CSSProperties;
  const textPrimary = isDark ? '#F0F6F3' : '#0F1F2E';
  const textSecondary = isDark ? '#A6BDB2' : '#4A5D6A';

  return (
    <div
      style={{
        ...styleVars,
        backgroundColor: tokens.cssVars['--pb-bg'],
        color: textPrimary,
        borderColor: tokens.cssVars['--pb-border'],
      }}
      className={`min-w-0 w-full max-w-full overflow-hidden rounded-2xl border shadow-lg transition-colors ${
        device === 'mobile' ? 'mx-auto max-w-[360px]' : ''
      }`}
      data-testid={`preview-surface-${device}-${mode}`}
    >
      {/* Mock Header */}
      <div
        style={{
          backgroundColor: tokens.cssVars['--pb-header-bg'],
          borderColor: tokens.cssVars['--pb-header-border'],
        }}
        className="flex h-14 min-w-0 items-center justify-between gap-2 border-b px-3"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <BrandLogo brand={brand} sizeClass="h-8 w-8" textClass="text-sm" roundedClass="rounded-lg" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-extrabold" title={brand.displayName}>
              {brand.displayName}
            </div>
            <div
              style={{ color: tokens.cssVars['--pb-primary-text'] }}
              className="truncate text-[10px] font-semibold"
              title={brand.tagline || 'Har Kharch Mein Bachat'}
            >
              {brand.tagline || 'Har Kharch Mein Bachat'}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            style={{
              backgroundColor: tokens.cssVars['--pb-primary'],
              color: tokens.cssVars['--pb-on-primary'],
            }}
            className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold"
          >
            + Add
          </span>
        </div>
      </div>

      {/* Body with responsive desktop sidebar */}
      <div
        className={
          device === 'desktop'
            ? 'grid min-w-0 grid-cols-1 sm:grid-cols-[168px_minmax(0,1fr)]'
            : 'block min-w-0'
        }
      >
        {device === 'desktop' ? (
          <div
            style={{
              backgroundColor: tokens.cssVars['--pb-surface'],
              borderColor: tokens.cssVars['--pb-border'],
            }}
            className="flex min-w-0 flex-col justify-between gap-2 border-b p-2.5 sm:border-b-0 sm:border-r"
          >
            <div className="flex min-w-0 flex-wrap gap-1 sm:flex-col sm:flex-nowrap sm:gap-0 sm:space-y-1">
              <div
                style={{
                  backgroundColor: tokens.cssVars['--pb-nav-active-bg'],
                  color: tokens.cssVars['--pb-nav-active-text'],
                }}
                className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold"
              >
                <Home className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Home</span>
              </div>
              <div
                style={{ color: textPrimary }}
                className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold opacity-80"
              >
                <ReceiptIndianRupee className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Transactions</span>
              </div>
              <div
                style={{ color: textPrimary }}
                className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold opacity-80"
              >
                <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Reports</span>
              </div>
            </div>
            <PoweredByBadge brand={brand} className="min-w-0 break-words pt-1 sm:pt-4" />
          </div>
        ) : null}

        <div className="min-w-0 space-y-3 p-3 sm:p-3.5">
          {/* Welcome banner */}
          <div className="min-w-0">
            <div
              className="min-w-0 break-words [overflow-wrap:anywhere] text-sm font-extrabold"
              title={brand.appName}
            >
              {brand.appName}
            </div>
            <div
              style={{ color: textSecondary }}
              className="line-clamp-2 min-w-0 break-words [overflow-wrap:anywhere] text-xs"
            >
              {brand.welcomeMessage || 'Welcome back — placeholder preview (no real data)'}
            </div>
          </div>

          {/* Tabs */}
          <div className="flex min-w-0 flex-wrap gap-1.5">
            <span
              style={{
                backgroundColor: tokens.cssVars['--pb-primary-light'],
                color: tokens.cssVars['--pb-primary-text'],
                borderColor: tokens.cssVars['--pb-primary'],
              }}
              className="rounded-lg border px-2.5 py-1 text-[11px] font-bold"
            >
              Overview
            </span>
            <span
              style={{
                backgroundColor: tokens.cssVars['--pb-surface'],
                color: textSecondary,
                borderColor: tokens.cssVars['--pb-border'],
              }}
              className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
            >
              Categories
            </span>
          </div>

          {/* Mock Card + Buttons + Input Focus */}
          <div
            style={{
              backgroundColor: tokens.cssVars['--pb-surface'],
              borderColor: tokens.cssVars['--pb-border'],
            }}
            className="min-w-0 space-y-2.5 rounded-xl border p-3"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="min-w-0 break-words text-xs font-bold">Sample Placeholder Card</span>
              <span
                style={{ color: tokens.cssVars['--pb-primary-text'] }}
                className="shrink-0 whitespace-nowrap text-[11px] font-bold"
              >
                Brand link →
              </span>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-2 text-[11px] font-bold min-[380px]:grid-cols-2">
              <div
                style={{
                  backgroundColor: isDark ? '#0D291E' : '#E8F8F0',
                  color: isDark ? '#34D399' : '#087F5B',
                }}
                className="min-w-0 break-words rounded-lg px-2.5 py-1.5"
              >
                Income: ₹0 (sample)
              </div>
              <div
                style={{
                  backgroundColor: isDark ? '#2E1111' : '#FEF2F2',
                  color: isDark ? '#F87171' : '#C2413B',
                }}
                className="min-w-0 break-words rounded-lg px-2.5 py-1.5"
              >
                Expense: ₹0 (sample)
              </div>
            </div>
            {/* Explicit light/dark styles so outer app .dark never leaks into Light preview card */}
            <div className="flex min-w-0 flex-wrap gap-1.5 text-[10px] font-bold">
              <span
                style={{
                  backgroundColor: isDark ? '#022C22' : '#D1FAE5',
                  color: isDark ? '#A7F3D0' : '#065F46',
                }}
                className="rounded px-2 py-0.5"
              >
                Success
              </span>
              <span
                style={{
                  backgroundColor: isDark ? '#451A03' : '#FEF3C7',
                  color: isDark ? '#FDE68A' : '#78350F',
                }}
                className="rounded px-2 py-0.5"
              >
                Warning
              </span>
              <span
                style={{
                  backgroundColor: isDark ? '#4C0519' : '#FFE4E6',
                  color: isDark ? '#FECDD3' : '#9F1239',
                }}
                className="rounded px-2 py-0.5"
              >
                Error
              </span>
            </div>
            <input
              type="text"
              readOnly
              value="Sample focused input"
              style={{
                backgroundColor: tokens.cssVars['--pb-surface'],
                borderColor: tokens.cssVars['--pb-focus-ring'],
                color: textPrimary,
              }}
              className="w-full min-w-0 rounded-lg border-2 px-2.5 py-1.5 text-xs outline-none"
            />
            <div className="flex min-w-0 flex-wrap gap-2">
              <span
                style={{
                  backgroundColor: tokens.cssVars['--pb-primary'],
                  color: tokens.cssVars['--pb-on-primary'],
                }}
                className="inline-flex min-h-[34px] max-w-full items-center rounded-lg px-3 text-xs font-bold"
              >
                Primary Action
              </span>
              <span
                style={{
                  backgroundColor: tokens.cssVars['--pb-surface'],
                  borderColor: tokens.cssVars['--pb-border'],
                  color: textPrimary,
                }}
                className="inline-flex min-h-[34px] max-w-full items-center rounded-lg border px-3 text-xs font-semibold"
              >
                Secondary
              </span>
            </div>
          </div>

          {/* Empty State Preview */}
          <div
            style={{
              backgroundColor: tokens.cssVars['--pb-surface-muted'],
              borderColor: tokens.cssVars['--pb-border'],
            }}
            className="flex min-w-0 items-center gap-2.5 rounded-xl border border-dashed p-2.5"
          >
            <span
              style={{
                backgroundColor: tokens.cssVars['--pb-primary-light'],
                color: tokens.cssVars['--pb-primary-text'],
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            >
              <Inbox className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold">Empty state sample</div>
              <div style={{ color: textSecondary }} className="truncate text-[11px]">
                No records loaded — preview only
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mock Mobile Bottom Nav */}
      {device === 'mobile' ? (
        <div
          style={{
            backgroundColor: tokens.cssVars['--pb-surface'],
            borderColor: tokens.cssVars['--pb-border'],
          }}
          className="min-w-0 space-y-1 border-t px-2 py-2"
        >
          <div className="grid min-w-0 grid-cols-4 gap-0.5 text-center text-[10px] font-bold">
            <div
              style={{ color: tokens.cssVars['--pb-primary-text'] }}
              className="flex min-w-0 flex-col items-center gap-0.5"
            >
              <Home className="h-4 w-4 shrink-0" />
              <span className="w-full truncate">Home</span>
            </div>
            <div
              style={{ color: textSecondary }}
              className="flex min-w-0 flex-col items-center gap-0.5"
            >
              <ReceiptIndianRupee className="h-4 w-4 shrink-0" />
              <span className="w-full truncate">Entries</span>
            </div>
            <div
              style={{ color: textSecondary }}
              className="flex min-w-0 flex-col items-center gap-0.5"
            >
              <BarChart3 className="h-4 w-4 shrink-0" />
              <span className="w-full truncate">Reports</span>
            </div>
            <div
              style={{ color: textSecondary }}
              className="flex min-w-0 flex-col items-center gap-0.5"
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />
              <span className="w-full truncate">More</span>
            </div>
          </div>
          <PoweredByBadge brand={brand} className="min-w-0 break-words text-center" />
        </div>
      ) : null}
    </div>
  );
};

export const BrandingPreviewPage: React.FC = () => {
  // Double-guard: never expose preview screen in production builds
  if (!import.meta.env.DEV) {
    return null;
  }

  const { brand, isPreviewActive, setPreviewBrand, resetBranding } = useBranding();
  // Read-only: preview appearance stays isolated in local state without touching global theme persistence.
  const { theme, resolvedTheme } = useTheme();

  const [draft, setDraft] = useState<BrandConfig>(() => ({ ...brand }));
  const [primaryInput, setPrimaryInput] = useState<string>(brand.primaryColor);
  const [secondaryInput, setSecondaryInput] = useState<string>(brand.secondaryColor);
  const [accentInput, setAccentInput] = useState<string>(brand.accentColor);
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [previewMode, setPreviewMode] = useState<PreviewMode>(resolvedTheme);

  const effectiveDraft = useMemo(
    () =>
      normalizeBrandConfig({
        ...draft,
        primaryColor: primaryInput,
        secondaryColor: secondaryInput,
        accentColor: accentInput,
      }),
    [accentInput, draft, primaryInput, secondaryInput],
  );

  const lightTokens = useMemo(
    () =>
      resolveThemeTokens({
        themeId: effectiveDraft.themeId,
        resolvedMode: 'light',
        primaryColor: primaryInput,
        secondaryColor: secondaryInput,
        accentColor: accentInput,
      }),
    [accentInput, effectiveDraft.themeId, primaryInput, secondaryInput],
  );

  const darkTokens = useMemo(
    () =>
      resolveThemeTokens({
        themeId: effectiveDraft.themeId,
        resolvedMode: 'dark',
        primaryColor: primaryInput,
        secondaryColor: secondaryInput,
        accentColor: accentInput,
      }),
    [accentInput, effectiveDraft.themeId, primaryInput, secondaryInput],
  );

  const selectSampleBrand = (sample: BrandConfig) => {
    setDraft({ ...sample });
    setPrimaryInput(sample.primaryColor);
    setSecondaryInput(sample.secondaryColor);
    setAccentInput(sample.accentColor);
    setPreviewBrand(sample);
  };

  const selectThemePreset = (themeId: BrandThemeId) => {
    const preset = BRAND_THEME_PRESETS[themeId];
    const nextPrimary = themeId === 'custom' ? primaryInput : preset.primaryColor;
    const nextSecondary = themeId === 'custom' ? secondaryInput : preset.secondaryColor;
    const nextAccent = themeId === 'custom' ? accentInput : preset.accentColor;
    const nextDraft = {
      ...draft,
      themeId,
      primaryColor: nextPrimary,
      secondaryColor: nextSecondary,
      accentColor: nextAccent,
    };
    setDraft(nextDraft);
    setPrimaryInput(nextPrimary);
    setSecondaryInput(nextSecondary);
    setAccentInput(nextAccent);
    setPreviewBrand(nextDraft);
  };

  const handleApplyLive = () => {
    setPreviewBrand(effectiveDraft);
  };

  const handleReset = () => {
    setDraft({ ...DEFAULT_BRAND_CONFIG });
    setPrimaryInput(DEFAULT_BRAND_CONFIG.primaryColor);
    setSecondaryInput(DEFAULT_BRAND_CONFIG.secondaryColor);
    setAccentInput(DEFAULT_BRAND_CONFIG.accentColor);
    setPreviewMode(resolvedTheme);
    resetBranding();
  };

  const invalidPrimary = draft.themeId === 'custom' && !isValidHexColor(primaryInput);
  const invalidSecondary = draft.themeId === 'custom' && !isValidHexColor(secondaryInput);
  const invalidAccent = draft.themeId === 'custom' && !isValidHexColor(accentInput);

  return (
    <div className="min-h-screen w-full min-w-0 bg-[var(--pb-bg)] px-3 py-4 text-[var(--pb-text-primary)] sm:px-6 sm:py-6">
      <div className="mx-auto w-full min-w-0 max-w-6xl space-y-5">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
            <Link
              to="/app/settings"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-3 text-xs font-bold hover:bg-[var(--pb-surface-muted)]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Back</span>
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="pb-heading-screen flex min-w-0 items-start gap-2 sm:items-center">
                <Palette className="mt-0.5 h-5 w-5 shrink-0 text-[var(--pb-primary-text)] sm:mt-0" />
                <span className="min-w-0 break-words">White Label Branding Preview (Dev Only)</span>
              </h1>
              <p className="mt-0.5 min-w-0 break-words text-xs text-[var(--pb-text-secondary)]">
                In-memory preview only. No database writes, no financial records exposed, excluded from production builds.
              </p>
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={handleApplyLive}
              className="pb-btn-primary min-h-[44px] max-w-full shrink-0 px-3.5 text-xs"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Apply to Live App</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="pb-btn-secondary min-h-[44px] max-w-full shrink-0 px-3.5 text-xs"
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span>Reset to Default</span>
            </button>
          </div>
        </div>

        <div className="flex min-w-0 items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
            Temporary sample brands only — never persisted to localStorage or Supabase, and automatically cleared on logout or account switch.
            {isPreviewActive ? ` Live app preview active: ${brand.displayName}.` : ''}
          </span>
        </div>

        {/* Sample Brands */}
        <section className="pb-card min-w-0 space-y-3 p-3.5 sm:p-4">
          <h2 className="pb-heading-section min-w-0 break-words">1. Sample Brands</h2>
          <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-3">
            {SAMPLE_BRANDS.map((sample) => {
              const active =
                draft.companyId === sample.companyId && draft.brandingMode === sample.brandingMode;
              return (
                <button
                  key={sample.companyId ?? 'personal'}
                  type="button"
                  onClick={() => selectSampleBrand(sample)}
                  className={`flex min-h-[56px] w-full min-w-0 items-center gap-3 overflow-hidden rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-[var(--pb-primary)] bg-[var(--pb-primary-light)]'
                      : 'border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-[var(--pb-surface-muted)]'
                  }`}
                >
                  <BrandLogo brand={sample} sizeClass="h-9 w-9" textClass="text-sm" roundedClass="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold" title={sample.displayName}>
                      {sample.displayName}
                    </div>
                    <div className="truncate text-[11px] text-[var(--pb-text-secondary)]">
                      {sample.brandingMode} • {BRAND_THEME_PRESETS[sample.themeId].label}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
          {/* Controls */}
          <div className="min-w-0 space-y-4">
            <section className="pb-card min-w-0 space-y-3 p-3.5 sm:p-4">
              <h2 className="pb-heading-section min-w-0 break-words">2. Theme Presets</h2>
              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                {BRAND_THEME_LIST.map((preset) => {
                  const selected = draft.themeId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => selectThemePreset(preset.id)}
                      title={preset.label}
                      className={`flex min-h-[44px] w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border px-2.5 py-2 text-left text-xs font-semibold ${
                        selected
                          ? 'border-[var(--pb-primary)] bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]'
                          : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
                      }`}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-black/15"
                        style={{ backgroundColor: preset.primaryColor }}
                      />
                      <span className="min-w-0 flex-1 break-words leading-tight">{preset.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Custom color inputs */}
              <div className="min-w-0 space-y-2.5 border-t border-[var(--pb-border)] pt-3">
                <div className="text-xs font-bold">Custom Theme Colors</div>
                {(
                  [
                    ['Primary', primaryInput, setPrimaryInput, invalidPrimary],
                    ['Secondary', secondaryInput, setSecondaryInput, invalidSecondary],
                    ['Accent', accentInput, setAccentInput, invalidAccent],
                  ] as const
                ).map(([label, val, setter, invalid]) => {
                  const inputId = `brand-preview-color-${label.toLowerCase()}`;
                  return (
                    <div key={label} className="min-w-0 space-y-1">
                      <div className="flex min-w-0 items-center justify-between gap-2 text-[11px] font-semibold text-[var(--pb-text-secondary)]">
                        <label htmlFor={inputId} className="min-w-0 truncate">
                          {label}
                        </label>
                        {invalid ? (
                          <span className="shrink-0 text-[#B45309]">Invalid hex</span>
                        ) : null}
                      </div>
                      <div className="flex min-w-0 items-center gap-2">
                        <input
                          type="color"
                          aria-label={`${label} color picker`}
                          value={isValidHexColor(val) ? val : '#087F5B'}
                          onChange={(e) => {
                            setter(e.target.value.toUpperCase());
                            setDraft((prev) => ({ ...prev, themeId: 'custom' }));
                          }}
                          className="h-10 w-10 shrink-0 cursor-pointer rounded-lg border border-[var(--pb-border)] bg-transparent p-0.5"
                        />
                        <input
                          id={inputId}
                          type="text"
                          aria-label={`${label} hex color`}
                          value={val}
                          onChange={(e) => {
                            setter(e.target.value);
                            setDraft((prev) => ({ ...prev, themeId: 'custom' }));
                          }}
                          placeholder="#087F5B"
                          className={`pb-input min-h-[40px] w-full min-w-0 flex-1 font-mono text-xs ${
                            invalid ? 'border-[#C2413B]' : ''
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
                {(invalidPrimary || invalidSecondary || invalidAccent) ? (
                  <p className="flex min-w-0 items-start gap-1 text-[11px] font-semibold text-[#B45309]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 break-words">
                      Invalid hex detected — falling back safely.
                    </span>
                  </p>
                ) : null}
                <div className="min-w-0 space-y-1 break-words rounded-lg bg-[var(--pb-surface-muted)] p-2.5 text-[11px] text-[var(--pb-text-secondary)]">
                  <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                    <span>
                      Contrast (Light): on-button <strong>{lightTokens.contrastOnPrimary}:1</strong>
                    </span>
                    <span>
                      • text <strong>{lightTokens.contrastPrimaryOnSurface}:1</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                    <span>
                      Contrast (Dark): on-button <strong>{darkTokens.contrastOnPrimary}:1</strong>
                    </span>
                    <span>
                      • text <strong>{darkTokens.contrastPrimaryOnSurface}:1</strong>
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="pb-card min-w-0 space-y-3 p-3.5 sm:p-4">
              <h2 className="pb-heading-section min-w-0 break-words">3. Identity &amp; Logo</h2>
              <div className="min-w-0 space-y-2.5">
                <label className="block min-w-0 text-xs font-semibold">
                  Company Name
                  <input
                    type="text"
                    value={draft.companyName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, companyName: e.target.value }))}
                    className="pb-input mt-1 min-h-[40px] w-full min-w-0 text-sm"
                  />
                </label>
                <label className="block min-w-0 text-xs font-semibold">
                  Display Name (Header)
                  <input
                    type="text"
                    value={draft.displayName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, displayName: e.target.value }))}
                    className="pb-input mt-1 min-h-[40px] w-full min-w-0 text-sm"
                  />
                </label>
                <label className="block min-w-0 text-xs font-semibold">
                  App Name
                  <input
                    type="text"
                    value={draft.appName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, appName: e.target.value }))}
                    className="pb-input mt-1 min-h-[40px] w-full min-w-0 text-sm"
                  />
                </label>
                <label className="block min-w-0 text-xs font-semibold">
                  Branding Mode
                  <select
                    value={draft.brandingMode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        brandingMode: e.target.value as BrandingMode,
                      }))
                    }
                    className="pb-input mt-1 min-h-[40px] w-full min-w-0 text-sm"
                  >
                    <option value="PERSONAL">PERSONAL</option>
                    <option value="CO_BRANDED">CO_BRANDED</option>
                    <option value="WHITE_LABEL">WHITE_LABEL</option>
                  </select>
                </label>
                <label className="flex min-h-[40px] min-w-0 items-start gap-2 pt-1 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.showPoweredBy)}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, showPoweredBy: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--pb-primary)]"
                  />
                  <span className="min-w-0 flex-1 break-words">
                    Show &ldquo;Powered by PaisaBachao&rdquo;
                  </span>
                </label>
                <label className="block min-w-0 text-xs font-semibold">
                  Logo URL (https or image data URI)
                  <input
                    type="text"
                    value={draft.logoUrl ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, logoUrl: e.target.value || null }))
                    }
                    placeholder="https://example.com/logo.png"
                    className="pb-input mt-1 min-h-[40px] w-full min-w-0 text-xs"
                  />
                </label>
                <div className="flex min-w-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        logoUrl: 'https://invalid.example.invalid/missing-logo.png',
                      }))
                    }
                    className="pb-btn-secondary min-h-[38px] max-w-full px-3 text-xs"
                  >
                    Test Broken Logo
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, logoUrl: null }))}
                    className="pb-btn-secondary min-h-[38px] max-w-full px-3 text-xs"
                  >
                    Clear Logo
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Live Mock Preview Stage */}
          <div className="min-w-0 space-y-4">
            <section className="pb-card min-w-0 space-y-3 p-3.5 sm:p-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h2 className="pb-heading-section min-w-0 break-words">4. Interactive Preview</h2>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <div className="inline-flex max-w-full shrink-0 rounded-xl border border-[var(--pb-border)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        previewDevice === 'desktop'
                          ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                          : 'text-[var(--pb-text-secondary)]'
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5 shrink-0" />
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        previewDevice === 'mobile'
                          ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                          : 'text-[var(--pb-text-secondary)]'
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5 shrink-0" />
                      <span>Mobile</span>
                    </button>
                  </div>

                  <div className="inline-flex max-w-full shrink-0 rounded-xl border border-[var(--pb-border)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('light')}
                      aria-pressed={previewMode === 'light'}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        previewMode === 'light'
                          ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                          : 'text-[var(--pb-text-secondary)]'
                      }`}
                    >
                      <Sun className="h-3.5 w-3.5 shrink-0" />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('dark')}
                      aria-pressed={previewMode === 'dark'}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold ${
                        previewMode === 'dark'
                          ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                          : 'text-[var(--pb-text-secondary)]'
                      }`}
                    >
                      <Moon className="h-3.5 w-3.5 shrink-0" />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>
              </div>
              <p className="min-w-0 break-words text-[11px] text-[var(--pb-text-secondary)]">
                Preview appearance is isolated in local state — your saved app theme (<strong>{theme}</strong>) is unchanged.
              </p>

              <MockWorkspaceSurface
                brand={effectiveDraft}
                mode={previewMode}
                device={previewDevice}
              />
            </section>

            {/* Side-by-side Light vs Dark Comparison */}
            <section className="pb-card min-w-0 space-y-3 p-3.5 sm:p-4">
              <h2 className="pb-heading-section min-w-0 break-words">
                Light vs Dark Mode Side-by-Side
              </h2>
              <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
                <MockWorkspaceSurface brand={effectiveDraft} mode="light" device="mobile" />
                <MockWorkspaceSurface brand={effectiveDraft} mode="dark" device="mobile" />
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
