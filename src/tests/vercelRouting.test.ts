import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function vercelPatternToRegex(source: string): RegExp {
  // Vercel rewrite pattern starts with `/` and uses standard regex groups
  return new RegExp(`^${source}$`);
}

describe('vercel.json SPA routing configuration', () => {
  const raw = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
  const config = JSON.parse(raw) as {
    rewrites: Array<{ source: string; destination: string }>;
  };
  const spaRule = config.rewrites.find((r) => r.destination === '/index.html');

  it('defines SPA rewrite to /index.html for direct app and auth routes', () => {
    expect(spaRule).toBeDefined();
    const regex = vercelPatternToRegex(spaRule!.source);

    const spaRoutes = [
      '/',
      '/login',
      '/register',
      '/forgot-password',
      '/reset-password',
      '/auth/callback',
      '/app',
      '/app/',
      '/app/onboarding',
      '/app/expenses',
      '/app/goals',
      '/app/bills',
      '/app/reports',
      '/app/help',
      '/app/grocery',
      '/app/compare',
      '/app/scanner',
      '/app/offers',
      '/app/recharge',
      '/app/wishlist',
      '/app/family',
      '/app/settings',
    ];

    for (const route of spaRoutes) {
      expect(regex.test(route), `Expected ${route} to match SPA rewrite`).toBe(true);
    }
  });

  it('never rewrites /api/* or static assets to HTML fallback', () => {
    expect(spaRule).toBeDefined();
    const regex = vercelPatternToRegex(spaRule!.source);

    const excludedPaths = [
      '/api',
      '/api/health',
      '/api/providers/status',
      '/api/basket/optimize',
      '/assets/index-BlQbfv3V.js',
      '/assets/index-NdDHXXLF.css',
      '/icon.svg',
      '/manifest.json',
      '/sw.js',
      '/favicon.ico',
      '/.well-known/assetlinks.json',
    ];

    for (const excluded of excludedPaths) {
      expect(regex.test(excluded), `Expected ${excluded} to NOT rewrite to /index.html`).toBe(
        false,
      );
    }
  });
});
