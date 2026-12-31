import { describe, expect, it } from 'vitest';
import {
  buildQuickAddCategories,
  computeTotalAvailableBalance,
  QUICK_ADD_MAX_CATEGORIES,
  resolveDashboardSections,
} from '@/lib/dashboardPrefs';
import { formatDateDDMMYYYY, formatShortMonthHeading } from '@/lib/format';
import { isSafeAvatarUrl } from '@/components/common/UserAvatar';
import type { ExpenseEntry, FinanceAccount, IncomeEntry } from '@/types/domain';

describe('dashboard refinement helpers', () => {
  it('hides Suggested Daily Spend by default for new and existing profiles without preference', () => {
    // New / empty profile
    const empty = resolveDashboardSections(undefined);
    expect(empty.showSuggestedDailySpend).toBe(false);
    expect(empty.showQuickShortcuts).toBe(false);
    expect(empty.showPendingApprovals).toBe(true);
    expect(empty.showQuickCategories).toBe(true);
    expect(empty.showRecentTransactions).toBe(true);
    expect(empty.showUpcomingBills).toBe(true);
    expect(empty.showBachatDost).toBe(true);
    expect(empty.showActiveGoal).toBe(true);

    // Existing profile saved before showSuggestedDailySpend existed
    const legacy = resolveDashboardSections(
      {
        showPendingApprovals: false,
        showQuickCategories: true,
        showRecentTransactions: true,
        showUpcomingBills: false,
        showBachatDost: false,
        showActiveGoal: true,
      },
      true,
    );
    expect(legacy.showSuggestedDailySpend).toBe(false);
    expect(legacy.showPendingApprovals).toBe(false);
    expect(legacy.showUpcomingBills).toBe(false);
    expect(legacy.showBachatDost).toBe(false);
    expect(legacy.showActiveGoal).toBe(true);
    expect(legacy.showQuickShortcuts).toBe(false);

    // Existing Advanced user (simpleMode: false) keeps shortcuts accessible by default
    const legacyAdvanced = resolveDashboardSections(undefined, false);
    expect(legacyAdvanced.showSuggestedDailySpend).toBe(false);
    expect(legacyAdvanced.showQuickShortcuts).toBe(true);

    // Explicit user opt-in ON stays ON
    const optIn = resolveDashboardSections({
      showSuggestedDailySpend: true,
      showQuickShortcuts: false,
      showPendingApprovals: true,
      showQuickCategories: true,
      showRecentTransactions: true,
      showUpcomingBills: true,
      showBachatDost: true,
      showActiveGoal: true,
    });
    expect(optIn.showSuggestedDailySpend).toBe(true);
    expect(optIn.showQuickShortcuts).toBe(false);
  });

  it('computes overall account balance across all dates (independent of selectedMonth)', () => {
    const accounts: FinanceAccount[] = [
      {
        id: 'acc-1',
        name: 'Primary Bank',
        kind: 'savings',
        openingBalance: 10000,
        upiEnabled: true,
        isArchived: false,
      },
    ];
    const incomes: IncomeEntry[] = [
      {
        id: 'inc-nov',
        source: 'Salary',
        amount: 50000,
        frequency: 'monthly',
        receivedDate: '2026-11-01',
      },
      {
        id: 'inc-dec',
        source: 'Salary',
        amount: 50000,
        frequency: 'monthly',
        receivedDate: '2026-12-01',
      },
    ];
    const expenses: ExpenseEntry[] = [
      {
        id: 'exp-nov',
        amount: 20000,
        category: 'Rent',
        description: 'Nov Rent',
        date: '2026-11-05',
        memberLabel: 'Me',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
        accountId: 'acc-1',
        visibility: 'private',
      },
      {
        id: 'exp-dec',
        amount: 1500,
        category: 'Food',
        description: 'Groceries',
        date: '2026-12-10',
        memberLabel: 'Me',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
        accountId: 'acc-1',
        visibility: 'private',
      },
      {
        id: 'ref-dec',
        amount: 500,
        category: 'Food',
        description: 'Cashback refund',
        date: '2026-12-12',
        memberLabel: 'Me',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'refund',
        accountId: 'acc-1',
        visibility: 'private',
      },
    ];

    // With asset account: 10,000 + 100,000 - 20,000 - 1,500 + 500 = 89,000
    expect(computeTotalAvailableBalance({ accounts, expenses, incomes })).toBe(89000);

    // Fallback without asset accounts: all-time 100,000 - 21,000 = 79,000 (not month-scoped!)
    expect(computeTotalAvailableBalance({ accounts: [], expenses, incomes })).toBe(79000);
  });

  it('formats short compact month heading for narrow mobile screens', () => {
    const en = formatShortMonthHeading('2026-12', 'en-IN');
    expect(en).toContain('Dec');
    expect(en).toContain('2026');
    expect(formatShortMonthHeading('2026-01', 'hi-IN')).toContain('2026');
    expect(formatShortMonthHeading('invalid', 'en-IN')).toBe('invalid');
  });

  it('validates Google avatar URLs strictly to HTTPS', () => {
    expect(isSafeAvatarUrl('https://lh3.googleusercontent.com/a/example-photo')).toBe(true);
    expect(isSafeAvatarUrl('http://insecure.example.com/photo.jpg')).toBe(false);
    expect(isSafeAvatarUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAvatarUrl('data:image/svg+xml,<svg/>')).toBe(false);
    expect(isSafeAvatarUrl('')).toBe(false);
    expect(isSafeAvatarUrl(null)).toBe(false);
  });

  it('builds deduplicated 5x3 quick add categories leaving slot 15 for Add More', () => {
    const defaults = [
      'Grocery',
      'Food',
      'Petrol',
      'Travel',
      'Shopping',
      'Electricity',
      'Mobile',
      'Medicine',
      'Education',
      'Rent',
      'Entertainment',
      'Other',
    ];
    const twelve = buildQuickAddCategories({
      favoriteCategories: ['Milk', 'Grocery', 'food'],
      availableCategories: defaults,
    });
    expect(twelve[0]).toBe('Milk');
    expect(twelve[1]).toBe('Grocery');
    expect(twelve[2]).toBe('food');
    expect(twelve).toHaveLength(13); // 12 defaults + Milk, room for Add More as 14th tile

    const many = Array.from({ length: 20 }, (_, i) => `Cat ${i + 1}`);
    const capped = buildQuickAddCategories({
      favoriteCategories: ['cat 1', 'Custom'],
      availableCategories: many,
    });
    expect(capped).toHaveLength(QUICK_ADD_MAX_CATEGORIES); // 14 + Add More = 15 (5 x 3)
    expect(capped[0]).toBe('cat 1');
    expect(capped[1]).toBe('Custom');
    expect(capped).not.toContain('Cat 1');
  });

  it('formats ISO dates strictly as DD/MM/YYYY regardless of OS locale', () => {
    expect(formatDateDDMMYYYY('2026-12-31')).toBe('31/12/2026');
    expect(formatDateDDMMYYYY('2026-01-05')).toBe('05/01/2026');
    expect(formatDateDDMMYYYY('2026-03-09T14:30:00Z')).toBe('09/03/2026');
    expect(formatDateDDMMYYYY('')).toBe('');
  });
});
