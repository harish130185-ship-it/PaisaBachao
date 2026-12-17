import { describe, expect, it } from 'vitest';
import {
  extractAlertDateIso,
  extractAlertDateResult,
  findDuplicateMatchesForDraft,
  flagDraftsAgainstExistingExpenses,
  isValidIsoCalendarDate,
  mergeOrFlagReviewDraft,
  parsePastedBankAlertText,
  parsePaymentNotificationAlert,
  sanitizeMerchantName,
} from '@/lib/paymentNotificationParser';
import {
  approveBulkReviewDrafts,
  approveReviewDraft,
  clearAuthenticatedReviewDataOnSignOut,
  clearReviewDataForScope,
  getBulkSelectableDrafts,
  ignoreDraftInStore,
  ingestSanitizedDraftsForScope,
  ingestSingleDraftWithOutcome,
  isDraftBulkSelectable,
  loadReviewDrafts,
  updateDraftInStore,
} from '@/lib/reviewTransactionsStore';
import { formatIndianDate } from '@/lib/format';
import { computeMonthlyFinancialSummary } from '@/lib/finance';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { ExpenseEntry } from '@/types/domain';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('payment notification parser & review transactions safety', () => {
  const baseTime = Date.parse('2026-12-16T09:30:00.000Z');

  it('ignores OTPs, chats/SMS apps, unselected apps, and non-outgoing/unclear alerts', () => {
    const enabled = ['gpay', 'hdfc'];

    // Unselected supported app (PhonePe not enabled)
    expect(
      parsePaymentNotificationAlert({
        packageName: 'com.phonepe.app',
        title: 'Paid ₹250.00 to Zomato',
        text: 'UPI Ref 123456789012',
        timestampMs: baseTime,
        enabledSourceIds: enabled,
      }),
    ).toBeNull();

    // Chat / SMS / OTP apps never allowed even if text looks like payment
    expect(
      parsePaymentNotificationAlert({
        packageName: 'com.whatsapp',
        title: 'Mom',
        text: 'Paid ₹500 to Ravi',
        timestampMs: baseTime,
        enabledSourceIds: [...enabled, 'whatsapp'],
      }),
    ).toBeNull();

    expect(
      parsePaymentNotificationAlert({
        packageName: 'com.google.android.apps.messaging',
        title: 'VM-HDFCBK',
        text: 'Rs. 500 debited towards Swiggy. OTP 482910',
        timestampMs: baseTime,
        enabledSourceIds: enabled,
      }),
    ).toBeNull();

    // OTP inside an enabled bank app -> strictly ignored
    expect(
      parsePaymentNotificationAlert({
        packageName: 'com.snapwork.hdfc',
        title: 'HDFC Bank Alert',
        text: 'Your OTP for transaction of Rs. 1,200 is 839201. Do not share.',
        timestampMs: baseTime,
        enabledSourceIds: enabled,
      }),
    ).toBeNull();

    // Incoming / credit / cashback / refund / request / failed / pending / ambiguous
    const blockedTexts = [
      'You received ₹500 from Rahul via UPI',
      'Rs. 2000 credited to A/c XXXX1234 on 16-Dec',
      'Refund of ₹349 processed for Amazon order',
      'Your payment of ₹250 to Swiggy has been reversed',
      'Payment of ₹400 to Blinkit failed. No money deducted.',
      'Payment of ₹600 to Zomato is pending confirmation',
      'Rahul requested ₹1500 from you. Approve payment.',
      'Cashback of ₹25 won on your last payment',
      'Autopay mandate created for ₹499',
      'Bill generated for ₹1200 due on 20 Dec',
      'Paid ₹100 or ₹200 unclear alert',
    ];

    for (const text of blockedTexts) {
      expect(
        parsePaymentNotificationAlert({
          packageName: 'com.google.android.apps.nbu.paisa.user',
          title: 'Google Pay',
          text,
          timestampMs: baseTime,
          enabledSourceIds: enabled,
        }),
        `should ignore: ${text}`,
      ).toBeNull();
    }
  });

  it('parses clear outgoing payments while scrubbing UPI IDs, account/card numbers, and raw text', () => {
    const rawUpi = 'ramesh.store99@okhdfcbank';
    const rawCard = '4111 2222 3333 4444';
    const rawAcct = 'XXXX9876';
    const rawRef = '435012345678';

    const parsed = parsePaymentNotificationAlert({
      packageName: 'com.snapwork.hdfc',
      title: 'HDFC Bank Debit Alert',
      text: `Alert: Rs. 245.50 debited from A/c ${rawAcct} card ${rawCard} to ${rawUpi} on 16-Dec. UPI Ref ${rawRef}. Avl Bal Rs. 12,400.00`,
      timestampMs: baseTime,
      enabledSourceIds: ['hdfc'],
      availableCategories: ['Grocery', 'Food', 'Other'],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.amount).toBe(245.5);
    expect(parsed?.sourceAppId).toBe('hdfc');
    expect(parsed?.paymentMethod).toBe('upi');
    // UPI ID merchant scrubbed to blank '' (never guessed or exposed)
    expect(parsed?.merchant).toBe('');
    expect(parsed?.refHash).toMatch(/^[a-f0-9]{24}$/);

    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain(rawUpi);
    expect(serialized).not.toContain(rawCard);
    expect(serialized).not.toContain(rawAcct);
    expect(serialized).not.toContain(rawRef);
    expect(serialized).not.toContain('Avl Bal');
    expect(serialized).not.toContain('12,400');

    expect(sanitizeMerchantName('Swiggy via upi@okicici')).toBe('Swiggy');
    expect(sanitizeMerchantName('9876543210')).toBe('');
  });

  it('merges duplicate UPI + bank alerts on verified reference match and flags possible duplicates without reference', () => {
    const gpayWithRef = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹320.00 to Blinkit',
      text: 'UPI Ref No 435099887766 successful',
      timestampMs: baseTime,
      enabledSourceIds: ['gpay', 'hdfc'],
      availableCategories: ['Grocery', 'Other'],
    })!;

    const hdfcSameRef = parsePaymentNotificationAlert({
      packageName: 'com.snapwork.hdfc',
      title: 'HDFC Bank',
      text: 'Rs. 320.00 debited from A/c XX4321 on 16-Dec. UTR: 435099887766',
      timestampMs: baseTime + 30_000,
      enabledSourceIds: ['gpay', 'hdfc'],
      availableCategories: ['Grocery', 'Other'],
    })!;

    let res = mergeOrFlagReviewDraft([], [], gpayWithRef);
    expect(res.outcome).toBe('added');
    res = mergeOrFlagReviewDraft(res.drafts, [], hdfcSameRef);
    expect(res.outcome).toBe('merged_verified_ref');
    expect(res.drafts).toHaveLength(1);
    expect(res.drafts[0]?.mergedSources).toEqual(['Google Pay', 'HDFC Bank']);
    expect(res.drafts[0]?.merchant).toBe('Blinkit');
    expect(res.drafts[0]?.category).toBe('Grocery');
    expect(res.drafts[0]?.possibleDuplicate).toBe(false);

    // Same amount WITHOUT reference within 15 min -> DO NOT merge; flag both!
    const noRefUpi = parsePaymentNotificationAlert({
      packageName: 'com.phonepe.app',
      title: 'Paid ₹150.00 to Chai Point',
      text: 'Payment successful',
      timestampMs: baseTime,
      enabledSourceIds: ['phonepe', 'icici'],
    })!;
    const noRefBank = parsePaymentNotificationAlert({
      packageName: 'com.csam.icici.bank.imobile',
      title: 'ICICI Bank',
      text: 'Rs. 150.00 debited from your A/c XX1111 via UPI',
      timestampMs: baseTime + 120_000,
      enabledSourceIds: ['phonepe', 'icici'],
    })!;

    let dupRes = mergeOrFlagReviewDraft([], [], noRefUpi);
    dupRes = mergeOrFlagReviewDraft(dupRes.drafts, [], noRefBank);
    expect(dupRes.outcome).toBe('added_possible_duplicate');
    expect(dupRes.drafts).toHaveLength(2);
    expect(dupRes.drafts[0]?.possibleDuplicate).toBe(true);
    expect(dupRes.drafts[1]?.possibleDuplicate).toBe(true);
    expect(dupRes.drafts[0]?.duplicateGroupId).toBe(dupRes.drafts[1]?.duplicateGroupId);

    // Same amount WITH two DIFFERENT verified references -> distinct payments, NOT flagged
    const distinctRef1 = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹100.00 to Metro',
      text: 'UPI Ref 111122223333',
      timestampMs: baseTime,
      enabledSourceIds: ['gpay'],
    })!;
    const distinctRef2 = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹100.00 to Metro',
      text: 'UPI Ref 444455556666',
      timestampMs: baseTime + 60_000,
      enabledSourceIds: ['gpay'],
    })!;

    let distRes = mergeOrFlagReviewDraft([], [], distinctRef1);
    distRes = mergeOrFlagReviewDraft(distRes.drafts, [], distinctRef2);
    expect(distRes.outcome).toBe('added');
    expect(distRes.drafts).toHaveLength(2);
    expect(distRes.drafts[0]?.possibleDuplicate).toBe(false);
    expect(distRes.drafts[1]?.possibleDuplicate).toBe(false);
  });

  it('creates zero expenses before approval, isolates profiles, keeps failed saves, and prevents duplicate approval', async () => {
    const storage = createMemoryStorage();
    const state = createDefaultAppState();
    const expenses: ExpenseEntry[] = [];

    const draft = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹500.00 to Apollo Pharmacy',
      text: 'UPI Ref 998877665544',
      timestampMs: baseTime,
      enabledSourceIds: ['gpay'],
      availableCategories: ['Medicine', 'Other'],
    })!;

    ingestSanitizedDraftsForScope({
      scopeId: 'user-a',
      incoming: [draft],
      existingExpenses: expenses,
      storage,
    });

    // Zero expense entries & zero impact on budgets/reports before approval
    expect(expenses).toHaveLength(0);
    const preSummary = computeMonthlyFinancialSummary({
      monthPrefix: '2026-12',
      expenses,
      incomes: [],
      goals: [],
      profile: state.profile,
      today: '2026-12-16',
    });
    expect(preSummary.netExpenses).toBe(0);

    // Profile isolation: user-b and guest cannot see user-a drafts
    expect(loadReviewDrafts('user-a', storage)).toHaveLength(1);
    expect(loadReviewDrafts('user-b', storage)).toHaveLength(0);
    expect(loadReviewDrafts('guest', storage)).toHaveLength(0);

    // Failed save keeps entry in review list for retry
    const inFlight = new Set<string>();
    const failApprove = await approveReviewDraft({
      draft,
      scopeId: 'user-a',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense: async () => ({ ok: false, error: 'Network error' }),
      inFlightIds: inFlight,
      storage,
    });
    expect(failApprove.ok).toBe(false);
    expect(failApprove.remainingDrafts).toHaveLength(1);
    expect(expenses).toHaveLength(0);

    // Concurrent / repeated approve produces only ONE expense entry
    let addCalls = 0;
    const mockAddExpense = async (entry: Omit<ExpenseEntry, 'id'>) => {
      addCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      const created: ExpenseEntry = { ...entry, id: `saved-${addCalls}` };
      expenses.push(created);
      return { ok: true, createdId: created.id };
    };

    const [r1, r2] = await Promise.all([
      approveReviewDraft({
        draft,
        scopeId: 'user-a',
        memberLabel: 'Me',
        existingExpenses: expenses,
        addExpense: mockAddExpense,
        inFlightIds: inFlight,
        storage,
      }),
      approveReviewDraft({
        draft,
        scopeId: 'user-a',
        memberLabel: 'Me',
        existingExpenses: expenses,
        addExpense: mockAddExpense,
        inFlightIds: inFlight,
        storage,
      }),
    ]);

    expect(r1.ok || r2.ok).toBe(true);
    expect(addCalls).toBe(1);
    expect(expenses).toHaveLength(1);
    expect(expenses[0]?.clientMutationId).toBe(draft.approvalClientMutationId);
    expect(loadReviewDrafts('user-a', storage)).toHaveLength(0);

    // Retry with existing expenses containing clientMutationId does not duplicate
    const retryApprove = await approveReviewDraft({
      draft,
      scopeId: 'user-a',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense: mockAddExpense,
      inFlightIds: inFlight,
      storage,
    });
    expect(retryApprove.ok).toBe(true);
    expect(retryApprove.alreadySaved).toBe(true);
    expect(addCalls).toBe(1);

    // Delayed bank alert with same verified UTR after approval does NOT recreate a draft
    const delayedBank = parsePaymentNotificationAlert({
      packageName: 'com.snapwork.hdfc',
      title: 'HDFC Bank',
      text: 'Rs. 500.00 debited via UPI Ref 998877665544',
      timestampMs: baseTime + 60_000,
      enabledSourceIds: ['hdfc'],
    })!;
    ingestSanitizedDraftsForScope({
      scopeId: 'user-a',
      incoming: [delayedBank],
      existingExpenses: expenses,
      storage,
    });
    expect(loadReviewDrafts('user-a', storage)).toHaveLength(0);

    // Sign-out clears authenticated drafts while preserving guest drafts
    ingestSanitizedDraftsForScope({
      scopeId: 'user-a',
      incoming: [
        parsePaymentNotificationAlert({
          packageName: 'com.phonepe.app',
          title: 'Paid ₹75.00 to Cafe',
          text: 'Payment successful',
          timestampMs: baseTime,
          enabledSourceIds: ['phonepe'],
        })!,
      ],
      existingExpenses: [],
      storage,
    });
    ingestSanitizedDraftsForScope({
      scopeId: 'guest',
      incoming: [
        parsePaymentNotificationAlert({
          packageName: 'com.phonepe.app',
          title: 'Paid ₹40.00 to Tea Stall',
          text: 'Payment successful',
          timestampMs: baseTime,
          enabledSourceIds: ['phonepe'],
        })!,
      ],
      existingExpenses: [],
      storage,
    });
    clearAuthenticatedReviewDataOnSignOut(storage);
    expect(loadReviewDrafts('user-a', storage)).toHaveLength(0);
    expect(loadReviewDrafts('guest', storage)).toHaveLength(1);
    clearReviewDataForScope('guest', storage);
    expect(loadReviewDrafts('guest', storage)).toHaveLength(0);
  });

  it('parses user-pasted bank SMS alerts safely without SMS permissions, scrubs PII, merges by verified ref, and rejects non-expense alerts', () => {
    const storage = createMemoryStorage();

    // Date extraction across common Indian bank SMS formats
    expect(extractAlertDateIso('on 16-Dec-2026')).toBe('2026-12-16');
    expect(extractAlertDateIso('debited on 05/03/26 via UPI')).toBe('2026-03-05');
    expect(extractAlertDateIso('2026-11-09 paid')).toBe('2026-11-09');
    expect(extractAlertDateIso('invalid 32-13-2026')).toBeNull();

    // Clear debit SMS with balance, masked account, card, UPI ID, and verified ref
    const smsRes = parsePastedBankAlertText({
      text: 'Rs. 450.00 debited from A/c XXXX5678 card 4111-2222-3333-4444 to merchant.pay@okaxis on 14-Dec-2026. UPI Ref 435011223344. Avl Bal Rs. 19,200.50',
      availableCategories: ['Food', 'Grocery', 'Other'],
      timestampMs: baseTime,
    });
    expect(smsRes.ok).toBe(true);
    if (!smsRes.ok) return;
    expect(smsRes.draft.amount).toBe(450);
    expect(smsRes.draft.date).toBe('2026-12-14');
    expect(smsRes.draft.merchant).toBe('');
    expect(smsRes.draft.paymentMethod).toBe('upi');
    expect(smsRes.draft.sourceLabel).toBe('Pasted Alert');

    const serialized = JSON.stringify(smsRes.draft);
    expect(serialized).not.toContain('merchant.pay@okaxis');
    expect(serialized).not.toContain('XXXX5678');
    expect(serialized).not.toContain('4111-2222');
    expect(serialized).not.toContain('435011223344');
    expect(serialized).not.toContain('19,200.50');

    // Merges with Android UPI notification sharing the same verified reference
    const gpayAlert = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹450.00 to Swiggy',
      text: 'UPI Ref 435011223344 successful',
      timestampMs: baseTime,
      enabledSourceIds: ['gpay'],
      availableCategories: ['Food', 'Other'],
    })!;
    ingestSingleDraftWithOutcome({
      scopeId: 'guest',
      incoming: gpayAlert,
      existingExpenses: [],
      storage,
    });
    const mergedRes = ingestSingleDraftWithOutcome({
      scopeId: 'guest',
      incoming: smsRes.draft,
      existingExpenses: [],
      storage,
    });
    expect(mergedRes.outcome).toBe('merged_verified_ref');
    expect(mergedRes.drafts).toHaveLength(1);
    expect(mergedRes.drafts[0]?.mergedSources).toEqual(['Google Pay', 'Pasted Alert']);
    expect(mergedRes.drafts[0]?.merchant).toBe('Swiggy');
    expect(mergedRes.drafts[0]?.category).toBe('Food');

    // Rejects OTP, incoming credit, refund, failed, pending, request, empty, unclear amount
    const cases: Array<[string, string]> = [
      ['   ', 'empty'],
      ['Your OTP for Rs. 500 is 123456. Do not share.', 'otp_ignored'],
      ['Rs. 3,000 credited to A/c XX1234 on 16-Dec', 'incoming_ignored'],
      ['Refund of Rs. 299 processed for your order', 'refund_ignored'],
      ['Payment of Rs. 500 failed at Zomato', 'failed_or_pending'],
      ['Rahul requested Rs. 900. Approve payment.', 'request_ignored'],
      ['Paid Rs. 100 or Rs. 200 to shop', 'unclear_amount'],
      ['Hello this is a normal message', 'not_outgoing'],
    ];
    for (const [text, expectedReason] of cases) {
      const r = parsePastedBankAlertText({ text, timestampMs: baseTime });
      expect(r.ok, `expected rejection for: ${text}`).toBe(false);
      if (!r.ok) expect(r.reason).toBe(expectedReason);
    }
  });

  it('excludes flagged duplicates from Select All and bulk approval while letting distinct same-amount payments save separately', async () => {
    const storage = createMemoryStorage();
    const expenses: ExpenseEntry[] = [];
    const inFlight = new Set<string>();
    const succeededMutationIds = new Set<string>();

    // One clean alert + two same-amount alerts without matching ref
    const clean = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹750.00 to BigBasket',
      text: 'UPI Ref 555566667777',
      timestampMs: baseTime,
      enabledSourceIds: ['gpay'],
    })!;
    const dupA = parsePaymentNotificationAlert({
      packageName: 'com.phonepe.app',
      title: 'Paid ₹200.00 to Auto',
      text: 'Payment successful',
      timestampMs: baseTime,
      enabledSourceIds: ['phonepe'],
    })!;
    const dupB = parsePaymentNotificationAlert({
      packageName: 'com.snapwork.hdfc',
      title: 'HDFC Bank',
      text: 'Rs. 200.00 debited via UPI',
      timestampMs: baseTime + 30_000,
      enabledSourceIds: ['hdfc'],
    })!;

    const ingested = ingestSanitizedDraftsForScope({
      scopeId: 'guest',
      incoming: [clean, dupA, dupB],
      existingExpenses: expenses,
      storage,
    });
    expect(ingested).toHaveLength(3);

    // Select All helper excludes both flagged duplicate rows
    const selectable = getBulkSelectableDrafts(ingested);
    expect(selectable.map((d) => d.id)).toEqual([clean.id]);
    const storedDupA = ingested.find((d) => d.id === dupA.id)!;
    const storedDupB = ingested.find((d) => d.id === dupB.id)!;
    expect(isDraftBulkSelectable(storedDupA)).toBe(false);
    expect(isDraftBulkSelectable(storedDupB)).toBe(false);

    // Comparison helper exposes amount, date, merchant, source for Review duplicate
    const matchesForA = findDuplicateMatchesForDraft(storedDupA, ingested, expenses);
    expect(matchesForA).toHaveLength(1);
    expect(matchesForA[0]).toMatchObject({
      kind: 'pending_alert',
      amount: 200,
      date: storedDupB.date,
      sourceLabel: 'HDFC Bank',
    });

    // Approval logic itself blocks bulk approval even if flagged IDs are forced in
    let calls = 0;
    const addExpense = async (entry: Omit<ExpenseEntry, 'id'>) => {
      calls += 1;
      const saved: ExpenseEntry = { ...entry, id: `exp-${calls}` };
      expenses.push(saved);
      return { ok: true, createdId: saved.id };
    };

    const bulkRes = await approveBulkReviewDrafts({
      drafts: ingested,
      selectedIds: ingested.map((d) => d.id),
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      storage,
    });
    expect(bulkRes.approvedIds).toEqual([clean.id]);
    expect(bulkRes.skippedDuplicateIds.sort()).toEqual([dupA.id, dupB.id].sort());
    expect(expenses).toHaveLength(1);
    expect(calls).toBe(1);

    // Direct single-approve without explicit confirmation is also refused
    const blockedSingle = await approveReviewDraft({
      draft: storedDupA,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      mode: 'single',
      confirmSeparateExpense: false,
      storage,
    });
    expect(blockedSingle.ok).toBe(false);
    expect(blockedSingle.errorCode).toBe('duplicate_review_required');
    expect(expenses).toHaveLength(1);

    // Explicit "Save as separate expense" succeeds for dupA, then dupB matches existing expense
    const saveA = await approveReviewDraft({
      draft: storedDupA,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      mode: 'single',
      confirmSeparateExpense: true,
      storage,
    });
    expect(saveA.ok).toBe(true);
    expect(expenses).toHaveLength(2);
    const updatedB = saveA.remainingDrafts.find((d) => d.id === dupB.id)!;
    expect(updatedB.possibleDuplicate).toBe(true);
    expect(updatedB.duplicateReason).toBe('existing_expense');

    const matchesForB = findDuplicateMatchesForDraft(updatedB, saveA.remainingDrafts, expenses);
    expect(matchesForB).toHaveLength(1);
    expect(matchesForB[0]).toMatchObject({
      kind: 'existing_expense',
      amount: 200,
      date: storedDupA.date,
      merchant: storedDupA.merchant,
    });

    // User explicitly confirms dupB is a distinct payment -> saved separately too!
    const saveB = await approveReviewDraft({
      draft: updatedB,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      mode: 'single',
      confirmSeparateExpense: true,
      storage,
    });
    expect(saveB.ok).toBe(true);
    expect(expenses).toHaveLength(3);
    expect(saveB.remainingDrafts).toHaveLength(0);
  });

  it('handles partial batch failure with safe retry and unflags sole remaining sibling when ignored', async () => {
    const storage = createMemoryStorage();
    const expenses: ExpenseEntry[] = [];
    const inFlight = new Set<string>();
    const succeededMutationIds = new Set<string>();

    const first = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹120.00 to Chai',
      text: 'UPI Ref 123400001111',
      timestampMs: baseTime,
      enabledSourceIds: ['gpay'],
    })!;
    const second = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹340.00 to Swiggy',
      text: 'UPI Ref 123400002222',
      timestampMs: baseTime + 10_000,
      enabledSourceIds: ['gpay'],
    })!;

    const list = ingestSanitizedDraftsForScope({
      scopeId: 'guest',
      incoming: [first, second],
      existingExpenses: expenses,
      storage,
    });

    let shouldFailSwiggy = true;
    let insertCount = 0;
    const flakyAddExpense = async (entry: Omit<ExpenseEntry, 'id'>) => {
      if (shouldFailSwiggy && entry.amount === 340) {
        return { ok: false, error: 'Temporary failure' };
      }
      insertCount += 1;
      const saved: ExpenseEntry = { ...entry, id: `ok-${insertCount}` };
      expenses.push(saved);
      return { ok: true, createdId: saved.id };
    };

    const batch = await approveBulkReviewDrafts({
      drafts: list,
      selectedIds: [first.id, second.id],
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense: flakyAddExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      storage,
    });
    expect(batch.approvedIds).toEqual([first.id]);
    expect(batch.failed.map((f) => f.id)).toEqual([second.id]);
    expect(batch.remainingDrafts.map((d) => d.id)).toEqual([second.id]);
    expect(expenses).toHaveLength(1);

    // Retry saves second item; retrying first mutation ID does not duplicate
    shouldFailSwiggy = false;
    const retrySecond = await approveReviewDraft({
      draft: batch.remainingDrafts[0]!,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense: flakyAddExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      storage,
    });
    expect(retrySecond.ok).toBe(true);
    expect(expenses).toHaveLength(2);

    const dupRetryFirst = await approveReviewDraft({
      draft: first,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: [],
      addExpense: flakyAddExpense,
      inFlightIds: inFlight,
      succeededMutationIds,
      storage,
    });
    expect(dupRetryFirst.ok).toBe(true);
    expect(dupRetryFirst.alreadySaved).toBe(true);
    expect(insertCount).toBe(2);

    // Ignoring one of two pending duplicates unflags the remaining sole sibling
    const noRef1 = parsePaymentNotificationAlert({
      packageName: 'com.phonepe.app',
      title: 'Paid ₹90.00 to Juice Shop',
      text: 'Payment successful',
      timestampMs: baseTime,
      enabledSourceIds: ['phonepe'],
    })!;
    const noRef2 = parsePaymentNotificationAlert({
      packageName: 'com.snapwork.hdfc',
      title: 'HDFC Bank',
      text: 'Rs. 90.00 debited via UPI',
      timestampMs: baseTime + 5_000,
      enabledSourceIds: ['hdfc'],
    })!;
    const dupList = ingestSanitizedDraftsForScope({
      scopeId: 'guest',
      incoming: [noRef1, noRef2],
      existingExpenses: expenses,
      storage,
    });
    expect(dupList.every((d) => d.possibleDuplicate)).toBe(true);
    const afterIgnore = ignoreDraftInStore('guest', noRef1.id, storage, expenses);
    expect(afterIgnore).toHaveLength(1);
    expect(afterIgnore[0]?.possibleDuplicate).toBe(false);
    expect(flagDraftsAgainstExistingExpenses(afterIgnore, expenses)[0]?.possibleDuplicate).toBe(false);

    // Pasting two ₹500 SMS alerts from different dates back-to-back must NOT flag as duplicate
    const sms10 = parsePastedBankAlertText({
      text: 'Rs. 500.00 debited to Shop A on 10-Dec-2026.',
      timestampMs: baseTime,
    });
    const sms12 = parsePastedBankAlertText({
      text: 'Rs. 500.00 debited to Shop B on 12-Dec-2026.',
      timestampMs: baseTime + 10_000,
    });
    expect(sms10.ok && sms12.ok).toBe(true);
    if (sms10.ok && sms12.ok) {
      const m1 = mergeOrFlagReviewDraft([], [], sms10.draft);
      const m2 = mergeOrFlagReviewDraft(m1.drafts, [], sms12.draft);
      expect(m2.outcome).toBe('added');
      expect(m2.drafts).toHaveLength(2);
      expect(m2.drafts.every((d) => !d.possibleDuplicate)).toBe(true);
    }
  });

  it('preserves India-timezone transaction date for pasted alerts and requires Confirm date when missing or unclear', async () => {
    const storage = createMemoryStorage();
    const pasteTimeDec16 = Date.parse('2026-12-16T12:40:00.000Z'); // 16 Dec 2026 18:10 IST

    // 12 Dec SMS pasted on 16 Dec -> preview date AND saved expense date BOTH 12 Dec 2026
    const smsDec12 = parsePastedBankAlertText({
      text: 'Rs. 640.00 debited from A/c XXXX1234 to BigBasket on 12-Dec-2026. UPI Ref 435012121212.',
      timestampMs: pasteTimeDec16,
      timeZone: 'Asia/Kolkata',
    });
    expect(smsDec12.ok).toBe(true);
    if (!smsDec12.ok) return;
    expect(smsDec12.draft.date).toBe('2026-12-12');
    expect(smsDec12.draft.dateNeedsConfirmation).toBe(false);
    expect(formatIndianDate(smsDec12.draft.date, 'Asia/Kolkata')).toContain('12 Dec 2026');

    const expenses: ExpenseEntry[] = [];
    ingestSingleDraftWithOutcome({
      scopeId: 'guest',
      incoming: smsDec12.draft,
      existingExpenses: expenses,
      storage,
    });
    const approvedDec12 = await approveReviewDraft({
      draft: smsDec12.draft,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense: async (entry) => {
        const created: ExpenseEntry = { ...entry, id: 'saved-dec12' };
        expenses.push(created);
        return { ok: true, createdId: created.id };
      },
      inFlightIds: new Set(),
      storage,
    });
    expect(approvedDec12.ok).toBe(true);
    expect(expenses[0]?.date).toBe('2026-12-12');
    expect(formatIndianDate(expenses[0]!.date, 'Asia/Kolkata')).toContain('12 Dec 2026');

    // IST timezone rollover check: 15 Dec 2026 20:00 UTC = 16 Dec 2026 01:30 IST
    const istMidnightRollover = Date.parse('2026-12-15T20:00:00.000Z');
    const liveNotif = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹80.00 to Metro',
      text: 'UPI Ref 777788889999',
      timestampMs: istMidnightRollover,
      enabledSourceIds: ['gpay'],
      timeZone: 'Asia/Kolkata',
    })!;
    expect(liveNotif.date).toBe('2026-12-16');

    // Yearless "12 Dec" -> infers 2026-12-12 and asks user to confirm year
    const yearless = extractAlertDateResult('debited on 12 Dec', pasteTimeDec16, 'Asia/Kolkata');
    expect(yearless).toEqual({
      date: '2026-12-12',
      needsConfirmation: true,
      source: 'inferred_year',
    });
    // Yearless in January for December SMS -> infers previous year
    const janRef = Date.parse('2027-01-02T05:00:00.000Z');
    expect(extractAlertDateResult('debited on 30 Dec', janRef, 'Asia/Kolkata')).toEqual({
      date: '2026-12-30',
      needsConfirmation: true,
      source: 'inferred_year',
    });
    // Month-first full date
    expect(extractAlertDateIso('Paid on Dec 12, 2026')).toBe('2026-12-12');
    expect(isValidIsoCalendarDate('2026-02-30')).toBe(false);

    // Missing date in pasted alert -> date is '', NOT paste date, blocked from approval until confirmed
    const noDateSms = parsePastedBankAlertText({
      text: 'Rs. 310.00 debited to Zomato. Payment successful.',
      timestampMs: pasteTimeDec16,
      timeZone: 'Asia/Kolkata',
    });
    expect(noDateSms.ok).toBe(true);
    if (!noDateSms.ok) return;
    expect(noDateSms.draft.date).toBe('');
    expect(noDateSms.draft.dateNeedsConfirmation).toBe(true);
    expect(noDateSms.draft.dateSource).toBe('missing');
    expect(isDraftBulkSelectable(noDateSms.draft)).toBe(false);

    ingestSingleDraftWithOutcome({
      scopeId: 'guest',
      incoming: noDateSms.draft,
      existingExpenses: expenses,
      storage,
    });
    const blockedNoDate = await approveReviewDraft({
      draft: noDateSms.draft,
      scopeId: 'guest',
      memberLabel: 'Me',
      existingExpenses: expenses,
      addExpense: async () => ({ ok: true, createdId: 'should-not-happen' }),
      inFlightIds: new Set(),
      storage,
    });
    expect(blockedNoDate.ok).toBe(false);
    expect(blockedNoDate.errorCode).toBe('date_confirmation_required');

    // User confirms date -> now selectable & approvable with confirmed date
    const afterConfirm = updateDraftInStore(
      'guest',
      noDateSms.draft.id,
      { date: '2026-12-12' },
      storage,
      expenses,
    );
    const confirmedDraft = afterConfirm.find((d) => d.id === noDateSms.draft.id)!;
    expect(confirmedDraft.date).toBe('2026-12-12');
    expect(confirmedDraft.dateNeedsConfirmation).toBe(false);
    expect(isDraftBulkSelectable(confirmedDraft)).toBe(true);
  });

  it('never auto-merges same-second, same-amount, same-merchant alerts without a verified reference', () => {
    const sameSecond = Date.parse('2026-12-16T11:20:30.000Z');

    // Two pasted alerts at the exact same timestamp, amount, and merchant with NO UTR/ref
    const p1 = parsePastedBankAlertText({
      text: 'Rs. 250.00 debited to Chai Point on 16-Dec-2026.',
      timestampMs: sameSecond,
      timeZone: 'Asia/Kolkata',
    });
    const p2 = parsePastedBankAlertText({
      text: 'Rs. 250.00 debited to Chai Point on 16-Dec-2026.',
      timestampMs: sameSecond,
      timeZone: 'Asia/Kolkata',
    });
    expect(p1.ok && p2.ok).toBe(true);
    if (!p1.ok || !p2.ok) return;
    expect(p1.draft.refHash).toBeNull();
    expect(p2.draft.refHash).toBeNull();
    expect(p1.draft.id).not.toBe(p2.draft.id);

    let merged = mergeOrFlagReviewDraft([], [], p1.draft);
    merged = mergeOrFlagReviewDraft(merged.drafts, [], p2.draft);
    expect(merged.outcome).toBe('added_possible_duplicate');
    expect(merged.drafts).toHaveLength(2);
    expect(merged.drafts.every((d) => d.possibleDuplicate)).toBe(true);
    expect(getBulkSelectableDrafts(merged.drafts)).toHaveLength(0);

    // Even if a caller forces an identical draft id with refHash=null, draft id is NOT transaction identity
    const forcedCollision = { ...p1.draft };
    const collisionRes = mergeOrFlagReviewDraft([p1.draft], [], forcedCollision);
    expect(collisionRes.outcome).toBe('added_possible_duplicate');
    expect(collisionRes.drafts).toHaveLength(2);
    expect(collisionRes.drafts[0]?.id).not.toBe(collisionRes.drafts[1]?.id);
    expect(collisionRes.drafts.every((d) => d.possibleDuplicate)).toBe(true);

    // Two notification alerts at the exact same second without ref also remain separate & flagged
    const n1 = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹250.00 to Chai Point',
      text: 'Payment successful',
      timestampMs: sameSecond,
      enabledSourceIds: ['gpay'],
    })!;
    const n2 = parsePaymentNotificationAlert({
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Paid ₹250.00 to Chai Point',
      text: 'Payment successful',
      timestampMs: sameSecond,
      enabledSourceIds: ['gpay'],
    })!;
    expect(n1.id).not.toBe(n2.id);
    let nMerged = mergeOrFlagReviewDraft([], [], n1);
    nMerged = mergeOrFlagReviewDraft(nMerged.drafts, [], n2);
    expect(nMerged.outcome).toBe('added_possible_duplicate');
    expect(nMerged.drafts).toHaveLength(2);
  });
});
