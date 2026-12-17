import { describe, expect, it } from 'vitest';
import {
  getApproveErrorMessage,
  getCategoryLabel,
  getPastedAlertRejectMessage,
  getTimeGreeting,
  t,
  type TranslationKey,
} from '@/lib/i18n';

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
      'reviewTabLabel',
      'reviewPasteInputLabel',
      'reviewCheckBtn',
      'reviewApproveBtn',
      'reviewEditBtn',
      'reviewIgnoreBtn',
      'reviewDupBtn',
      'reviewPossibleDupBadge',
      'reviewDupExistingHint',
      'reviewDupPendingHint',
      'reviewConfirmDateBtn',
      'reviewEmptyTitle',
      'reviewEmptyDescWeb',
      'reviewSaveSeparateBtn',
      'reviewIgnoreDupBtn',
      'reviewSaveFailedFallback',
    ];

    for (const k of keys) {
      expect(t('en', k).length, `en:${k}`).toBeGreaterThan(0);
      expect(t('hi', k).length, `hi:${k}`).toBeGreaterThan(0);
      expect(t('hg', k).length, `hg:${k}`).toBeGreaterThan(0);
    }

    expect(t('hi', 'addExpenseAction')).toBe('खर्च जोड़ें');
    expect(t('hg', 'addExpenseAction')).toBe('Kharcha Jodein');
    expect(t('hi', 'reviewApproveBtn')).toBe('मंज़ूर करें');
    expect(t('hg', 'reviewDupBtn')).toBe('Duplicate review karein');
    expect(getPastedAlertRejectMessage('otp_ignored', 'hi')).toContain('OTP');
    expect(getPastedAlertRejectMessage('otp_ignored', 'hg')).toContain('clear');
    expect(getApproveErrorMessage('duplicate_review_required', undefined, 'hi')).toContain('डुप्लीकेट');
    expect(getApproveErrorMessage('date_confirmation_required', undefined, 'hg')).toContain('date');
    expect(getCategoryLabel('Grocery', 'hi')).toBe('राशन');
    expect(getTimeGreeting('hg', 'Harish Kumar').title).toContain('Namaste Harish');
  });
});
