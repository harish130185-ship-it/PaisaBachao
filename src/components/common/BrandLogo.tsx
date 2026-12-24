import React, { useEffect, useState } from 'react';
import { getBrandInitials, isDefaultPersonalBrand, shouldShowPoweredBy, type BrandConfig } from '@/config/branding';

interface BrandLogoProps {
  brand: BrandConfig;
  sizeClass?: string;
  textClass?: string;
  roundedClass?: string;
  showShadow?: boolean;
}

/**
 * Renders the company logo image when available, with automatic fallback to the
 * PaisaBachao ₹ mark (PERSONAL default) or company initials monogram on missing/failed images.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  brand,
  sizeClass = 'h-10 w-10',
  textClass = 'text-lg',
  roundedClass = 'rounded-xl',
  showShadow = true,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
  }, [brand.logoUrl]);

  const canRenderImg = Boolean(brand.logoUrl && failedUrl !== brand.logoUrl);

  if (canRenderImg && brand.logoUrl) {
    return (
      <span
        className={`flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden ${roundedClass} border border-[var(--pb-border)] bg-[var(--pb-surface)] ${showShadow ? 'shadow-sm' : ''}`}
      >
        <img
          src={brand.logoUrl}
          alt={`${brand.displayName} logo`}
          className="h-full w-full object-contain p-0.5"
          onError={() => setFailedUrl(brand.logoUrl)}
        />
      </span>
    );
  }

  const useRupeeMark = isDefaultPersonalBrand(brand) || (!brand.companyId && brand.brandingMode === 'PERSONAL');
  const mark = useRupeeMark ? '₹' : getBrandInitials(brand.displayName || brand.companyName);

  return (
    <span
      aria-hidden="true"
      className={`flex ${sizeClass} shrink-0 items-center justify-center ${roundedClass} bg-[var(--pb-primary)] ${textClass} font-extrabold text-[var(--pb-on-primary)] ${showShadow ? 'shadow-sm' : ''}`}
    >
      {mark}
    </span>
  );
};

export const PoweredByBadge: React.FC<{ brand: BrandConfig; className?: string }> = ({
  brand,
  className = '',
}) => {
  if (!shouldShowPoweredBy(brand)) return null;
  return (
    <div
      className={`text-[10px] font-semibold tracking-wide text-[var(--pb-text-secondary)] ${className}`}
    >
      Powered by <span className="font-bold text-[var(--pb-text-primary)]">PaisaBachao</span>
    </div>
  );
};
