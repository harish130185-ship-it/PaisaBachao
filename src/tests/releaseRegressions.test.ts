import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateBachatDostInsights } from '@/lib/bachatDost';
import { resolveDashboardSections } from '@/lib/dashboardPrefs';
import { createDefaultAppState } from '@/lib/migrationV1';
import { PAYMENT_METHODS } from '@/types/domain';

describe('Pre-release regressions: Daily Spend default, payment methods & i18n coverage', () => {
  it('keeps Suggested Daily Spend OFF by default and hides daily-pace tips in Bachat Dost when OFF', () => {
    const resolved = resolveDashboardSections(undefined, false);
    expect(resolved.showSuggestedDailySpend).toBe(false);

    const state = createDefaultAppState();
    state.profile.monthlyBudget = 30000;
    state.profile.monthlyBudgets = { '2026-12': 30000 };
    state.profile.dashboardSections = { ...resolved, showSuggestedDailySpend: false };
    // Spend 10% (below 50%) — normally emits daily-pace-* when enabled
    state.expenses = [
      {
        id: 'e1',
        description: 'Milk',
        amount: 3000,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-05',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
      },
    ];
    const tipsOff = generateBachatDostInsights(state, 'en', '2026-12-10');
    expect(tipsOff.some((tip) => tip.id.startsWith('daily-pace-'))).toBe(false);

    // Spend 85% — budget warning must NOT mention per-day limit when OFF
    state.expenses[0]!.amount = 25500;
    const warnOff = generateBachatDostInsights(state, 'en', '2026-12-10');
    const budget80 = warnOff.find((tip) => tip.id.includes('budget-pct-2026-12-80'));
    expect(budget80).toBeDefined();
    expect(budget80?.message.toLowerCase()).not.toContain('daily spend');

    // When user explicitly turns it ON, daily-pace tip appears normally
    state.profile.dashboardSections.showSuggestedDailySpend = true;
    state.expenses[0]!.amount = 3000;
    const tipsOn = generateBachatDostInsights(state, 'en', '2026-12-10');
    expect(tipsOn.some((tip) => tip.id.startsWith('daily-pace-'))).toBe(true);
  });

  it('keeps Other payment method available in PAYMENT_METHODS', () => {
    expect(PAYMENT_METHODS.some((pm) => pm.id === 'other')).toBe(true);
    expect(PAYMENT_METHODS.length).toBeGreaterThanOrEqual(6);
  });

  it('ensures every DICT key in i18n.ts includes en, hi, hg, and gu translations', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../lib/i18n.ts'), 'utf8');
    const dictMatch = src.match(/const DICT[\s\S]*?\n\} satisfies/);
    expect(dictMatch).toBeTruthy();
    const re = /^\s*([a-zA-Z0-9_]+):\s*\{([^}]+)\}/gm;
    const missing: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(dictMatch![0])) !== null) {
      const key = m[1]!;
      const body = m[2]!;
      for (const lang of ['en', 'hi', 'hg', 'gu']) {
        if (!new RegExp(`\\b${lang}:`).test(body)) {
          missing.push(`${key}:${lang}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
