import { describe, expect, it } from 'vitest';
import { getCategoryLabel, getTimeGreeting, t, type TranslationKey } from '@/lib/i18n';

describe('multilingual i18n coverage (en, hi, hg)', () => {
  it('returns non-empty localized strings for all three languages', () => {
    const keys: TranslationKey[] = [
      'homeTab',
      'expensesTab',
      'addTab',
      'compareTab',
      'moreTab',
      'addExpenseAction',
      'remainingBudget',
      'expenseSavedConfirm',
      'noExpensesTitle',
      'easyModeLabel',
      'syncedSuccess',
      'waitingInternet',
    ];

    for (const k of keys) {
      expect(t('en', k).length).toBeGreaterThan(0);
      expect(t('hi', k).length).toBeGreaterThan(0);
      expect(t('hg', k).length).toBeGreaterThan(0);
    }

    expect(t('hi', 'addExpenseAction')).toBe('खर्च जोड़ें');
    expect(t('hg', 'addExpenseAction')).toBe('Kharcha Jodein');
    expect(getCategoryLabel('Grocery', 'hi')).toBe('राशन');
    expect(getTimeGreeting('hg', 'Harish Kumar').title).toContain('Namaste Harish');
  });
});
