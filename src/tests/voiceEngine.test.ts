import { describe, expect, it } from 'vitest';
import {
  normalizeSpokenIndianNumbers,
  parseVoiceUtterance,
} from '@/lib/voiceParser';
import { runVoiceCommand } from '@/lib/voiceCommands';
import { getSpeechLocaleTag, getVoiceEngineAvailability } from '@/lib/voiceSpeech';
import { createDefaultAppState } from '@/lib/migrationV1';

const REF_TODAY = '2026-12-17';

function buildFixtureState() {
  const base = createDefaultAppState();
  base.profile.id = 'test-user';
  base.profile.name = 'Haris';
  base.profile.email = 'test@example.com';
  base.accounts = [
    {
      id: 'acc-cash',
      name: 'Cash',
      kind: 'cash',
      openingBalance: 2000,
      upiEnabled: false,
    },
    {
      id: 'acc-sbi',
      name: 'SBI Savings',
      kind: 'savings',
      openingBalance: 25000,
      upiEnabled: true,
    },
    {
      id: 'acc-hdfc',
      name: 'HDFC Savings',
      kind: 'savings',
      openingBalance: 15000,
      upiEnabled: true,
    },
  ];
  base.incomes = [
    {
      id: 'inc-1',
      source: 'Salary',
      amount: 35000,
      frequency: 'monthly',
      receivedDate: '2026-12-01',
    },
  ];
  base.expenses = [
    {
      id: 'exp-1',
      date: '2026-12-17',
      category: 'Fuel',
      description: 'Petrol',
      amount: 500,
      paymentMethod: 'cash',
      accountId: 'acc-cash',
      transactionType: 'expense',
      memberLabel: 'Haris',
      visibility: 'private',
      isRecurring: false,
    },
    {
      id: 'exp-2',
      date: '2026-12-16',
      category: 'Grocery',
      description: 'Sabji',
      amount: 150,
      paymentMethod: 'cash',
      accountId: 'acc-cash',
      transactionType: 'expense',
      memberLabel: 'Haris',
      visibility: 'private',
      isRecurring: false,
    },
    {
      id: 'exp-3',
      date: '2026-12-10',
      category: 'Rent',
      description: 'Flat rent',
      amount: 12000,
      paymentMethod: 'upi',
      accountId: 'acc-sbi',
      transactionType: 'expense',
      memberLabel: 'Haris',
      visibility: 'private',
      isRecurring: false,
    },
    {
      id: 'exp-prev',
      date: '2026-11-12',
      category: 'Fuel',
      description: 'Petrol Nov',
      amount: 1000,
      paymentMethod: 'upi',
      accountId: 'acc-sbi',
      transactionType: 'expense',
      memberLabel: 'Haris',
      visibility: 'private',
      isRecurring: false,
    },
  ];
  base.udharEntries = [
    {
      id: 'udhar-ramesh',
      personName: 'Ramesh',
      direction: 'given',
      principalAmount: 2000,
      repaidAmount: 0,
      entryDate: '2026-12-05',
      status: 'open',
      repayments: [],
    },
  ];
  base.billReminders = [
    {
      id: 'bill-1',
      title: 'Electricity Bill',
      amount: 1250,
      dueDate: '2026-12-20',
      reminderDaysBefore: 3,
      frequency: 'monthly',
      category: 'Electricity',
      isPaid: false,
      paymentHistory: [],
    },
  ];
  return base;
}

describe('normalizeSpokenIndianNumbers', () => {
  it('converts Hindi/Hinglish/Gujarati spoken amounts accurately', () => {
    expect(normalizeSpokenIndianNumbers('Saadhe paanch sau ka petrol')).toContain('550');
    expect(normalizeSpokenIndianNumbers('Dedh hazar ki shopping')).toContain('1500');
    expect(normalizeSpokenIndianNumbers('Do lakh rupaye salary aayi')).toContain('200000');
    expect(normalizeSpokenIndianNumbers('દૂધના સાઠ રૂપિયા')).toContain('60');
    expect(normalizeSpokenIndianNumbers('Dhai hazar ka bill')).toContain('2500');
    expect(normalizeSpokenIndianNumbers('Sawa sau chai')).toContain('125');
  });
});

describe('parseVoiceUtterance — all 17 mandatory sentences', () => {
  const fixture = buildFixtureState();
  const baseArgs = {
    referenceToday: REF_TODAY,
    accounts: fixture.accounts,
    udharEntries: fixture.udharEntries,
  };

  it('1. "Aaj petrol mein 500 rupaye gaye"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Aaj petrol mein 500 rupaye gaye' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts).toHaveLength(1);
    expect(res.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 500,
      category: 'Fuel',
      date: REF_TODAY,
    });
  });

  it('2. "Chai 20 aur samosa 30"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Chai 20 aur samosa 30' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts).toHaveLength(2);
    expect(res.drafts.map((d) => d.amount)).toEqual([20, 30]);
    expect(res.totalAmount).toBe(50);
  });

  it('3. "Kal sabji 150 ki li thi"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Kal sabji 150 ki li thi' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 150,
      category: 'Grocery',
      date: '2026-12-16',
    });
    expect(res.drafts[0]?.ambiguityReason).toBeUndefined();
  });

  it('4. "Aaj doodh 60, petrol 500 aur lunch 120"', () => {
    const res = parseVoiceUtterance({
      ...baseArgs,
      transcript: 'Aaj doodh 60, petrol 500 aur lunch 120',
    });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts).toHaveLength(3);
    expect(res.totalAmount).toBe(680);
  });

  it('5. "Salary 35000 aayi"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Salary 35000 aayi' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'income',
      amount: 35000,
      category: 'Salary',
    });
  });

  it('6. "Ramesh ko 2000 udhar diye"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Ramesh ko 2000 udhar diye' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'loan_given',
      amount: 2000,
      personName: 'Ramesh',
      requiresConfirmation: true,
    });
  });

  it('7. "Rajesh se 5000 udhar liye"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Rajesh se 5000 udhar liye' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'loan_received',
      amount: 5000,
      personName: 'Rajesh',
      requiresConfirmation: true,
    });
  });

  it('8. "Ramesh ne 500 wapas diye" matches open Udhar entry', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Ramesh ne 500 wapas diye' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'loan_repayment',
      amount: 500,
      personName: 'Ramesh',
      matchedUdharId: 'udhar-ramesh',
      matchedUdharBalance: 2000,
      requiresConfirmation: true,
    });
  });

  it('9. "Bijli ka bill 1250 Google Pay se bhara"', () => {
    const res = parseVoiceUtterance({
      ...baseArgs,
      transcript: 'Bijli ka bill 1250 Google Pay se bhara',
    });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 1250,
      category: 'Electricity',
      paymentMethod: 'upi',
    });
  });

  it('10. "ATM se 3000 nikale" is a transfer Bank -> Cash, NOT expense', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'ATM se 3000 nikale' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'transfer',
      amount: 3000,
      accountId: 'acc-sbi',
      toAccountId: 'acc-cash',
      requiresConfirmation: true,
    });
  });

  it('11. "SBI se HDFC mein 5000 transfer kiye"', () => {
    const res = parseVoiceUtterance({
      ...baseArgs,
      transcript: 'SBI se HDFC mein 5000 transfer kiye',
    });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'transfer',
      amount: 5000,
      accountId: 'acc-sbi',
      toAccountId: 'acc-hdfc',
      requiresConfirmation: true,
    });
  });

  it('12. "Saadhe paanch sau ka petrol"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Saadhe paanch sau ka petrol' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({ kind: 'expense', amount: 550, category: 'Fuel' });
  });

  it('13. "Dedh hazar ki shopping"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Dedh hazar ki shopping' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({ kind: 'expense', amount: 1500, category: 'Shopping' });
  });

  it('14. "Do lakh rupaye salary aayi"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Do lakh rupaye salary aayi' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({ kind: 'income', amount: 200000, category: 'Salary' });
  });

  it('15. "500 nahi 550 tha" emits correction', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: '500 nahi 550 tha' });
    expect(res).toMatchObject({
      status: 'correction',
      oldAmount: 500,
      newAmount: 550,
    });
  });

  it('16. "Har mahine 5 tarikh ko 12000 rent" emits recurring draft', () => {
    const res = parseVoiceUtterance({
      ...baseArgs,
      transcript: 'Har mahine 5 tarikh ko 12000 rent',
    });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]).toMatchObject({
      kind: 'recurring',
      amount: 12000,
      category: 'Rent',
      recurrenceFrequency: 'monthly',
      recurrenceDayOfMonth: 5,
      requiresConfirmation: true,
    });
  });

  it('17. Gujarati "દૂધના સાઠ રૂપિયા"', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'દૂધના સાઠ રૂપિયા' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.detectedLanguage).toBe('gu');
    expect(res.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 60,
      category: 'Grocery',
      subcategory: 'Milk',
      description: 'Milk',
    });
  });

  it('flags ambiguous "kal" when sentence lacks past/future cues', () => {
    const res = parseVoiceUtterance({ ...baseArgs, transcript: 'Kal petrol 500' });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]?.requiresConfirmation).toBe(true);
    expect(res.drafts[0]?.ambiguityReason).toBeTruthy();
  });

  it('applies learned merchantCategoryRules override', () => {
    const res = parseVoiceUtterance({
      ...baseArgs,
      transcript: 'Reliance Fresh 420',
      merchantCategoryRules: { 'reliance fresh': 'Grocery' },
    });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.drafts[0]?.category).toBe('Grocery');
  });
});

describe('runVoiceCommand — all 12 mandatory queries/commands', () => {
  const data = buildFixtureState();

  it('answers all 12 queries strictly from real data', () => {
    const today = runVoiceCommand('Aaj kitna kharcha hua?', data, REF_TODAY);
    expect(today.matched && today.intent === 'today_expense' && today.answer.includes('500')).toBe(true);

    const yest = runVoiceCommand('Kal kitna kharcha hua?', data, REF_TODAY);
    expect(yest.matched && yest.intent === 'yesterday_expense' && yest.answer.includes('150')).toBe(true);

    const sav = runVoiceCommand('Is mahine kitni saving hui?', data, REF_TODAY);
    expect(sav.matched && sav.intent === 'month_saving' && sav.answer.includes('22,350')).toBe(true);

    const petrol = runVoiceCommand('Petrol mein kitna kharcha hua?', data, REF_TODAY);
    expect(petrol.matched && petrol.intent === 'category_expense' && petrol.answer.includes('500')).toBe(true);

    const cmp = runVoiceCommand('Last month se kitna jyada kharcha hua?', data, REF_TODAY);
    expect(cmp.matched && cmp.intent === 'month_comparison' && cmp.answer.includes('11,650')).toBe(true);

    const cash = runVoiceCommand('Cash kitna bacha hai?', data, REF_TODAY);
    expect(cash.matched && cash.intent === 'cash_balance' && cash.answer.includes('1,350')).toBe(true);

    const udhar = runVoiceCommand('Ramesh se kitna lena hai?', data, REF_TODAY);
    expect(udhar.matched && udhar.intent === 'person_udhar' && udhar.answer.includes('2,000')).toBe(true);

    const bill = runVoiceCommand('Kaun sa bill pending hai?', data, REF_TODAY);
    expect(bill.matched && bill.intent === 'pending_bills' && bill.answer.includes('Electricity Bill')).toBe(true);

    const top = runVoiceCommand('Sabse jyada kharcha kis category mein hua?', data, REF_TODAY);
    expect(top.matched && top.intent === 'top_category' && top.answer.includes('Rent')).toBe(true);

    const show = runVoiceCommand('Pichhli entry dikhao.', data, REF_TODAY);
    expect(show.matched && show.intent === 'last_entry_show' && show.targetExpense?.id === 'exp-1').toBe(true);

    const edit = runVoiceCommand('Pichhli entry edit karo.', data, REF_TODAY);
    expect(edit.matched && edit.intent === 'last_entry_edit' && edit.action === 'edit').toBe(true);

    const del = runVoiceCommand('Pichhli entry delete karo.', data, REF_TODAY);
    expect(del.matched && del.intent === 'last_entry_delete' && del.requiresConfirmation === true).toBe(true);
  });
});

describe('voiceSpeech helpers', () => {
  it('maps locales accurately and detects availability', () => {
    expect(getSpeechLocaleTag('hi')).toBe('hi-IN');
    expect(getSpeechLocaleTag('gu')).toBe('gu-IN');
    expect(getSpeechLocaleTag('en')).toBe('en-IN');
    expect(['native_android', 'web_speech', 'manual_only']).toContain(getVoiceEngineAvailability());
  });
});
