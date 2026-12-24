import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_BRAND_CONFIG,
  getBrandDocumentTitle,
  isDefaultPersonalBrand,
  normalizeBrandConfig,
  type BrandConfig,
  type VerifiedCompanyBrandSource,
} from '@/config/branding';
import {
  applyBrandThemeTokens,
  clearBrandThemeTokens,
  resolveThemeTokens,
  type ResolvedThemeTokens,
} from '@/config/themes';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';

interface BrandingContextValue {
  brand: BrandConfig;
  tokens: ResolvedThemeTokens;
  isPreviewActive: boolean;
  isDevPreviewAllowed: boolean;
  setPreviewBrand: (next: Partial<BrandConfig> | null) => void;
  resetBranding: () => void;
}

const BrandingContext = createContext<BrandingContextValue | undefined>(undefined);

let lastAppliedBrandName = DEFAULT_BRAND_CONFIG.appName;

/** Safe non-hook getter for ErrorBoundary fallbacks when rendered outside context. */
export function getLastAppliedBrandName(): string {
  return lastAppliedBrandName;
}

interface BrandingProviderProps {
  children: React.ReactNode;
  /** Optional future Supabase verified company brand source (unused in Step 1). */
  companyBrandSource?: VerifiedCompanyBrandSource;
}

export const BrandingProvider: React.FC<BrandingProviderProps> = ({
  children,
  companyBrandSource,
}) => {
  const { user, isGuest } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDevPreviewAllowed = Boolean(import.meta.env.DEV);

  // Verified account branding (empty/default in Step 1; ready for future Step 2 Supabase loader)
  const [verifiedCompanyBrand, setVerifiedCompanyBrand] = useState<BrandConfig | null>(null);
  // Temporary developer-only preview branding (STRICTLY in-memory; never persisted or used in prod)
  const [previewBrand, setPreviewBrandState] = useState<BrandConfig | null>(null);

  const scopeKey = user?.id ? `user:${user.id}` : isGuest ? 'guest' : 'signed-out';
  const prevScopeKeyRef = useRef<string>(scopeKey);

  // Clear temporary & company branding immediately on logout or account switch (prevent leakage!)
  useEffect(() => {
    if (prevScopeKeyRef.current !== scopeKey) {
      prevScopeKeyRef.current = scopeKey;
      setPreviewBrandState(null);
      setVerifiedCompanyBrand(null);
    }
  }, [scopeKey]);

  // Future Step 2 seam: load verified company brand ONLY for an authenticated user ID
  useEffect(() => {
    if (!companyBrandSource || !user?.id) {
      setVerifiedCompanyBrand(null);
      return undefined;
    }
    const controller = new AbortController();
    void companyBrandSource
      .loadCompanyBrandForUser({ userId: user.id, signal: controller.signal })
      .then((remote) => {
        if (controller.signal.aborted) return;
        setVerifiedCompanyBrand(remote ? normalizeBrandConfig(remote) : null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setVerifiedCompanyBrand(null);
      });
    return () => controller.abort();
  }, [companyBrandSource, user?.id]);

  const brand = useMemo<BrandConfig>(() => {
    if (isDevPreviewAllowed && previewBrand) return previewBrand;
    if (verifiedCompanyBrand) return verifiedCompanyBrand;
    return DEFAULT_BRAND_CONFIG;
  }, [isDevPreviewAllowed, previewBrand, verifiedCompanyBrand]);

  const tokens = useMemo<ResolvedThemeTokens>(
    () =>
      resolveThemeTokens({
        themeId: brand.themeId,
        resolvedMode: resolvedTheme,
        primaryColor: brand.primaryColor,
        secondaryColor: brand.secondaryColor,
        accentColor: brand.accentColor,
      }),
    [brand.accentColor, brand.primaryColor, brand.secondaryColor, brand.themeId, resolvedTheme],
  );

  // Apply dynamic brand tokens, document.title, and theme-color without touching Light/Dark mode
  useEffect(() => {
    if (typeof document === 'undefined') return;
    lastAppliedBrandName = brand.appName;
    const root = document.documentElement;
    if (isDefaultPersonalBrand(brand) && brand.themeId === 'paisabachao') {
      // Preserve existing :root / html.dark / html.pb-high-contrast rules verbatim for default users
      clearBrandThemeTokens(root);
    } else {
      applyBrandThemeTokens(root, tokens);
    }
    document.title = getBrandDocumentTitle(brand);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', tokens.primaryColor);
    }
  }, [brand, tokens]);

  const setPreviewBrand = useCallback(
    (next: Partial<BrandConfig> | null) => {
      if (!isDevPreviewAllowed) return;
      setPreviewBrandState(next ? normalizeBrandConfig(next) : null);
    },
    [isDevPreviewAllowed],
  );

  const resetBranding = useCallback(() => {
    setPreviewBrandState(null);
    if (!user?.id) {
      setVerifiedCompanyBrand(null);
    }
  }, [user?.id]);

  const value = useMemo<BrandingContextValue>(
    () => ({
      brand,
      tokens,
      isPreviewActive: Boolean(isDevPreviewAllowed && previewBrand),
      isDevPreviewAllowed,
      setPreviewBrand,
      resetBranding,
    }),
    [brand, isDevPreviewAllowed, previewBrand, resetBranding, setPreviewBrand, tokens],
  );

  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
};

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) throw new Error('useBranding must be used within BrandingProvider');
  return ctx;
}
