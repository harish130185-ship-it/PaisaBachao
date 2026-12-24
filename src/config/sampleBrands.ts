import { DEFAULT_BRAND_CONFIG, type BrandConfig } from './branding';

function makeSvgLogoDataUri(bg: string, fg: string, initials: string, accent: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">` +
    `<rect width="96" height="96" rx="20" fill="${bg}"/>` +
    `<circle cx="76" cy="20" r="10" fill="${accent}"/>` +
    `<text x="48" y="58" text-anchor="middle" font-family="system-ui,Segoe UI,Arial,sans-serif" font-size="34" font-weight="800" fill="${fg}">${initials}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Temporary development-only sample brands for testing the Step 1 White Label engine.
 * Never used for authorization or persisted to production databases.
 */
export const SAMPLE_BRANDS: BrandConfig[] = [
  {
    ...DEFAULT_BRAND_CONFIG,
  },
  {
    companyId: 'sample-abc-textiles',
    companyCode: 'ABC_TEX',
    companyName: 'ABC Textiles Pvt. Ltd.',
    displayName: 'ABC Textiles',
    appName: 'ABC Textiles Finance',
    logoUrl: makeSvgLogoDataUri('#1D4ED8', '#FFFFFF', 'AT', '#60A5FA'),
    appIconUrl: null,
    welcomeMessage: 'Track daily expenses and budgets for ABC Textiles.',
    primaryColor: '#1D4ED8',
    secondaryColor: '#1E3A8A',
    accentColor: '#2563EB',
    themeId: 'corporate_blue',
    supportEmail: 'support@abctextiles.example',
    supportPhone: '+91 22 4000 1001',
    websiteUrl: 'https://abctextiles.example',
    defaultLanguage: 'en',
    showPoweredBy: true,
    brandingMode: 'CO_BRANDED',
    tagline: 'Employee & Household Spend Companion',
  },
  {
    companyId: 'sample-xyz-industries',
    companyCode: 'XYZ_IND',
    companyName: 'XYZ Industries Limited',
    displayName: 'XYZ Industries',
    appName: 'XYZ SpendDesk',
    logoUrl: makeSvgLogoDataUri('#C2410C', '#FFFFFF', 'XI', '#FDBA74'),
    appIconUrl: null,
    welcomeMessage: 'Simple daily expense tracking by XYZ Industries.',
    primaryColor: '#C2410C',
    secondaryColor: '#9A3412',
    accentColor: '#EA580C',
    themeId: 'sunrise_orange',
    supportEmail: 'helpdesk@xyzindustries.example',
    supportPhone: '+91 80 5000 2002',
    websiteUrl: 'https://xyzindustries.example',
    defaultLanguage: 'en',
    showPoweredBy: false,
    brandingMode: 'WHITE_LABEL',
    tagline: 'Daily Expense & Budget Workspace',
  },
];
