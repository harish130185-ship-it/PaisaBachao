import { describe, expect, it } from 'vitest';
import { parseNaturalLanguageTransactions } from '@/lib/nlExpenseParser';
import { generateBachatDostInsights } from '@/lib/bachatDost';
import { createDefaultAppState } from '@/lib/migrationV1';

describe('natural language expense parser (local rule-based)', () => {
  it('parses Hinglish, Hindi, English, relative dates, multiple items, and payment methods', () => {
    const single = parseNaturalLanguageTransactions('Aaj petrol mein 500 kharch kiye', '2026-12-12');
    expect(single.status).toBe('ok');
    expect(single.drafts).toHaveLength(1);
    expect(single.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 500,
      category: 'Petrol',
      date: '2026-12-12',
    });

    const multi = parseNaturalLanguageTransactions('Kal doodh 60 aur sabji 120', '2026-12-12');
    expect(multi.status).toBe('ok');
    expect(multi.drafts).toHaveLength(2);
    expect(multi.drafts[0]?.amount).toBe(60);
    expect(multi.drafts[0]?.date).toBe('2026-12-11');
    expect(multi.drafts[1]?.amount).toBe(120);
    expect(multi.drafts[1]?.category).toBe('Grocery');

    const explicitDateUpi = parseNaturalLanguageTransactions(
      '12 December ko medicine 450 UPI',
      '2026-12-15',
    );
    expect(explicitDateUpi.status).toBe('ok');
    expect(explicitDateUpi.drafts[0]).toMatchObject({
      amount: 450,
      category: 'Medicine',
      paymentMethod: 'upi',
      date: '2026-12-12',
    });

    const cashAuto = parseNaturalLanguageTransactions('Auto ka 80 cash diya', '2026-12-12');
    expect(cashAuto.status).toBe('ok');
    expect(cashAuto.drafts[0]).toMatchObject({
      amount: 80,
      category: 'Travel',
      paymentMethod: 'cash',
    });

    const income = parseNaturalLanguageTransactions('Salary 35000 receive hui', '2026-12-12');
    expect(income.status).toBe('ok');
    expect(income.drafts[0]).toMatchObject({
      kind: 'income',
      amount: 35000,
    });

    const compactK = parseNaturalLanguageTransactions('Salary 50k received', '2026-12-12');
    expect(compactK.status).toBe('ok');
    expect(compactK.drafts[0]).toMatchObject({
      kind: 'income',
      amount: 50000,
    });
  });

  it('asks for clarification instead of silently guessing ambiguous multi-number text', () => {
    const ambiguous = parseNaturalLanguageTransactions('Milk 60 eggs 90 without separator', '2026-12-12');
    expect(ambiguous.status).toBe('needs_clarification');
    expect(ambiguous.drafts).toHaveLength(0);
    expect(ambiguous.clarificationPrompt).toBeTruthy();

    const noNumber = parseNaturalLanguageTransactions('Bought vegetables today', '2026-12-12');
    expect(noNumber.status).toBe('needs_clarification');
  });
});

describe('Bachat Dost smart saving advisor', () => {
  it('detects duplicate expenses, budget pace, equivalent-period category changes, and bills honestly', () => {
    const state = createDefaultAppState();
    state.profile.monthlyBudget = 10000;
    state.profile.monthlyBudgets = { '2026-12': 10000, '2026-11': 10000 };
    state.expenses = [
      {
        id: 'e1',
        description: 'Chai',
        amount: 50,
        category: 'Food',
        memberLabel: 'Me',
        date: '2026-12-12',
        visibility: 'private',
        isRecurring: false,
      },
      {
        id: 'e2',
        description: 'Chai',
        amount: 50,
        category: 'Food',
        memberLabel: 'Me',
        date: '2026-12-12',
        visibility: 'private',
        isRecurring: false,
      },
      {
        id: 'e3',
        description: 'Rent',
        amount: 8400,
        category: 'Rent',
        memberLabel: 'Me',
        date: '2026-12-05',
        visibility: 'private',
        isRecurring: false,
      },
      // Previous month day 1..12 had ₹1000 Grocery; Dec 1..12 has ₹200 -> ₹800 saved in equivalent period
      {
        id: 'e4',
        description: 'Nov Ration',
        amount: 1000,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-11-10',
        visibility: 'private',
        isRecurring: false,
      },
      {
        id: 'e5',
        description: 'Dec Ration',
        amount: 200,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-10',
        visibility: 'private',
        isRecurring: false,
      },
      // Nov 25 is AFTER day 12 so equivalent period Dec 1..12 vs Nov 1..12 MUST ignore it!
      {
        id: 'e6',
        description: 'Late Nov Ration',
        amount: 5000,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-11-25',
        visibility: 'private',
        isRecurring: false,
      },
    ];
    state.billReminders = [
      {
        id: 'b1',
        title: 'Electricity Bill',
        category: 'Electricity',
        amount: 1200,
        dueDate: '2026-12-14',
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: false,
        paymentHistory: [],
      },
    ];

    const insights = generateBachatDostInsights(state, 'en', '2026-12-12');
    expect(insights.some((i) => i.id.startsWith('dup-'))).toBe(true);
    expect(insights.some((i) => i.id.startsWith('budget-pct-'))).toBe(true);
    expect(insights.some((i) => i.id.startsWith('bill-due-'))).toBe(true);

    const catSaving = insights.find((i) => i.id === 'cat-down-2026-12-Grocery');
    expect(catSaving?.message).toContain('800');
    expect(catSaving?.message).not.toContain('5,800'); // Confirms late-Nov expense wasn't falsely compared!
  });
});
