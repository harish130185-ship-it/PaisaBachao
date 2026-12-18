import { describe, expect, it } from 'vitest';
import { buildV4LocalImportPreview } from '@/lib/cloudSyncHelpers';
import { fromPaise, toPaise } from '@/lib/finance';
import {
  deterministicImportUuid,
  executeV4LocalImport,
  type V4ImportDbAdapter,
  type V4ImportTable,
} from '@/lib/v4LocalImport';
import type { BillReminder, FinanceAccount, RecurringRule, UdharEntry } from '@/types/domain';

function createSyntheticDb(opts?: {
  failInsertWhen?: (table: V4ImportTable, payload: Record<string, unknown>, callNum: number) => { message: string; code?: string } | null;
  failSelectWhen?: (table: V4ImportTable, callNum: number) => { message: string; code?: string } | null;
  mutateInsertedRow?: (table: V4ImportTable, row: Record<string, unknown>) => Record<string, unknown>;
  stripColumnMissing?: string;
}) {
  const tables: Record<V4ImportTable, Array<Record<string, unknown>>> = {
    finance_accounts: [],
    udhar_entries: [],
    recurring_rules: [],
    bill_reminders: [],
  };
  const insertLog: Array<{ table: V4ImportTable; payload: Record<string, unknown> }> = [];
  let insertCall = 0;
  let selectCall = 0;

  const adapter: V4ImportDbAdapter = {
    selectRows: async (table, userId) => {
      selectCall += 1;
      const injected = opts?.failSelectWhen?.(table, selectCall);
      if (injected) return { data: null, error: injected };
      return {
        data: tables[table]
          .filter((r) => r.user_id === userId)
          .map((r) => JSON.parse(JSON.stringify(r))),
        error: null,
      };
    },
    insertRow: async (table, payload) => {
      insertCall += 1;
      insertLog.push({ table, payload: JSON.parse(JSON.stringify(payload)) });

      if (opts?.stripColumnMissing && opts.stripColumnMissing in payload) {
        return {
          data: null,
          error: {
            code: 'PGRST204',
            message: `Could not find the '${opts.stripColumnMissing}' column of '${table}' in the schema cache`,
          },
        };
      }

      const injected = opts?.failInsertWhen?.(table, payload, insertCall);
      if (injected) return { data: null, error: injected };

      const existsId = tables[table].some((r) => r.id === payload.id);
      const existsMut =
        payload.client_mutation_id &&
        tables[table].some(
          (r) =>
            r.user_id === payload.user_id &&
            r.client_mutation_id === payload.client_mutation_id,
        );
      if (existsId || existsMut) {
        return {
          data: null,
          error: { code: '23505', message: 'duplicate key value violates unique constraint' },
        };
      }

      let stored = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
      if (opts?.mutateInsertedRow) {
        stored = opts.mutateInsertedRow(table, stored);
      }
      tables[table].push(stored);
      return { data: JSON.parse(JSON.stringify(stored)), error: null };
    },
  };

  return { tables, insertLog, adapter };
}

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('V4 local import dedicated path (Udhar preservation, account mapping & read-back)', () => {
  it('preserves ₹1,250 loan with ₹500 repaid (₹750 outstanding), history, notes, dates & mapped account ID', async () => {
    const db = createSyntheticDb();
    const localAccounts: FinanceAccount[] = [
      {
        id: 'acc-local-sbi',
        name: 'SBI Savings',
        kind: 'savings',
        openingBalance: 15000,
        upiEnabled: true,
      },
    ];
    const localUdhar: UdharEntry[] = [
      {
        id: 'udhar-partial-1',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        interestAmount: 0,
        entryDate: '2026-12-01',
        dueDate: '2026-12-31',
        status: 'partial',
        accountId: 'acc-local-sbi',
        paymentMethod: 'upi',
        notes: 'Shop inventory help',
        repayments: [{ id: 'rep-1', amount: 500, date: '2026-12-10', note: 'GPay partial' }],
      },
    ];
    const localRecurring: RecurringRule[] = [
      {
        id: 'rec-emi-1',
        description: 'Phone EMI',
        amount: 2499,
        category: 'EMI',
        transactionType: 'expense',
        paymentMethod: 'netbanking',
        accountId: 'acc-local-sbi',
        frequency: 'monthly',
        dayOfMonth: 5,
        nextDueDate: '2027-01-05',
        active: true,
      },
    ];

    const preview = buildV4LocalImportPreview({
      localAccounts,
      localUdhar,
      localRecurring,
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });

    const outcome = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: db.adapter,
    });

    expect(outcome.status).toBe('verified');
    expect(outcome.snapshotSafeToClear).toBe(true);
    expect(outcome.verifiedCounts).toEqual({ accounts: 1, udhar: 1, recurring: 1, bills: 0 });
    expect(db.tables.finance_accounts).toHaveLength(1);
    expect(db.tables.udhar_entries).toHaveLength(1);

    const expectedMappedAccId = outcome.accountIdMap['acc-local-sbi'];
    expect(expectedMappedAccId).toBe(db.tables.finance_accounts[0]?.id);
    expect(expectedMappedAccId).not.toBe('acc-local-sbi');

    const storedUdhar = db.tables.udhar_entries[0]!;
    expect(storedUdhar.principal_amount).toBe(1250);
    expect(storedUdhar.repaid_amount).toBe(500);
    expect(fromPaise(toPaise(Number(storedUdhar.principal_amount) - Number(storedUdhar.repaid_amount)))).toBe(750);
    expect(storedUdhar.status).toBe('partial');
    expect(storedUdhar.entry_date).toBe('2026-12-01');
    expect(storedUdhar.due_date).toBe('2026-12-31');
    expect(storedUdhar.notes).toBe('Shop inventory help');
    expect(storedUdhar.account_id).toBe(expectedMappedAccId);
    expect(storedUdhar.repayments).toEqual([
      { id: 'rep-1', amount: 500, date: '2026-12-10', note: 'GPay partial' },
    ]);

    expect(db.tables.recurring_rules[0]?.account_id).toBe(expectedMappedAccId);
  });

  it('preserves a fully settled loan and bill reminder payment history verbatim', async () => {
    const db = createSyntheticDb();
    const localUdhar: UdharEntry[] = [
      {
        id: 'udhar-settled-1',
        personName: 'Suresh',
        direction: 'received',
        principalAmount: 2000,
        repaidAmount: 2000,
        entryDate: '2026-11-01',
        dueDate: '2026-11-20',
        status: 'settled',
        paymentMethod: 'cash',
        notes: 'Settled fully',
        repayments: [
          { id: 'r1', amount: 1200, date: '2026-11-10', note: 'First cash' },
          { id: 'r2', amount: 800, date: '2026-11-18', note: 'Full settlement' },
        ],
      },
    ];
    const localBills: BillReminder[] = [
      {
        id: 'bill-paid-1',
        title: 'Broadband',
        category: 'Internet',
        amount: 799,
        dueDate: '2026-12-05',
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: true,
        lastPaidDate: '2026-12-04',
        paymentHistory: [{ id: 'bp1', paidDate: '2026-12-04', amount: 799 }],
      },
    ];

    const preview = buildV4LocalImportPreview({
      localUdhar,
      localBills,
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });

    const outcome = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      isOnline: true,
      adapter: db.adapter,
    });

    expect(outcome.status).toBe('verified');
    expect(outcome.snapshotSafeToClear).toBe(true);
    expect(db.tables.udhar_entries[0]?.repaid_amount).toBe(2000);
    expect(db.tables.udhar_entries[0]?.status).toBe('settled');
    expect(db.tables.udhar_entries[0]?.repayments).toHaveLength(2);
    expect(db.tables.bill_reminders[0]?.is_paid).toBe(true);
    expect(db.tables.bill_reminders[0]?.payment_history).toEqual([
      { id: 'bp1', paidDate: '2026-12-04', amount: 799 },
    ]);
  });

  it('keeps snapshot on partial failure and retries ONLY unconfirmed items without duplicates or lost account mapping', async () => {
    let failLoan2 = true;
    const db = createSyntheticDb({
      failInsertWhen: (table, payload) => {
        if (failLoan2 && table === 'udhar_entries' && payload.person_name === 'Vikram') {
          return { code: '500', message: 'Temporary database error' };
        }
        return null;
      },
    });

    const localAccounts: FinanceAccount[] = [
      { id: 'acc-local-hdfc', name: 'HDFC Bank', kind: 'savings', openingBalance: 8000, upiEnabled: true },
    ];
    const localUdhar: UdharEntry[] = [
      {
        id: 'u-ramesh',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-12-02',
        status: 'partial',
        accountId: 'acc-local-hdfc',
        repayments: [{ id: 'rp1', amount: 500, date: '2026-12-09' }],
      },
      {
        id: 'u-vikram',
        personName: 'Vikram',
        direction: 'given',
        principalAmount: 900,
        repaidAmount: 300,
        entryDate: '2026-12-04',
        status: 'partial',
        accountId: 'acc-local-hdfc',
        repayments: [{ id: 'rp2', amount: 300, date: '2026-12-11' }],
      },
    ];

    const preview = buildV4LocalImportPreview({
      localAccounts,
      localUdhar,
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });

    // Run 1: Vikram fails -> snapshot MUST stay safe, only Vikram remains unconfirmed
    const run1 = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(run1.status).toBe('partial_failure');
    expect(run1.snapshotSafeToClear).toBe(false);
    expect(run1.unconfirmed.accountsToImport).toHaveLength(0);
    expect(run1.unconfirmed.udharToImport.map((u) => u.personName)).toEqual(['Vikram']);
    expect(db.tables.finance_accounts).toHaveLength(1);
    expect(db.tables.udhar_entries).toHaveLength(1);

    // Run 2 (retry with unconfirmed preview): inserts ONLY Vikram, still maps accountId properly!
    failLoan2 = false;
    db.insertLog.length = 0;
    const run2 = await executeV4LocalImport({
      userId: USER_ID,
      preview: run1.unconfirmed,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(run2.status).toBe('verified');
    expect(run2.snapshotSafeToClear).toBe(true);
    expect(db.insertLog).toHaveLength(1);
    expect(db.insertLog[0]?.table).toBe('udhar_entries');
    expect(db.insertLog[0]?.payload.person_name).toBe('Vikram');
    expect(db.insertLog[0]?.payload.account_id).toBe(db.tables.finance_accounts[0]?.id);
    expect(db.insertLog[0]?.payload.repaid_amount).toBe(300);

    // Run 3 (idempotent re-run of full original preview): 0 inserts, 0 duplicates!
    db.insertLog.length = 0;
    const run3 = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(run3.status).toBe('verified');
    expect(run3.snapshotSafeToClear).toBe(true);
    expect(db.insertLog).toHaveLength(0);
    expect(db.tables.finance_accounts).toHaveLength(1);
    expect(db.tables.udhar_entries).toHaveLength(2);
  });

  it('keeps snapshot safe when offline, missing schema, read-back mismatches, or linked account fails', async () => {
    const localAccounts: FinanceAccount[] = [
      { id: 'acc-1', name: 'Cash', kind: 'cash', openingBalance: 1000, upiEnabled: false },
    ];
    const localUdhar: UdharEntry[] = [
      {
        id: 'u-1',
        personName: 'Anita',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-12-03',
        status: 'partial',
        accountId: 'acc-1',
        repayments: [{ id: 'r1', amount: 500, date: '2026-12-08' }],
      },
    ];
    const preview = buildV4LocalImportPreview({
      localAccounts,
      localUdhar,
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });

    // Offline
    const offlineDb = createSyntheticDb();
    const offRes = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: false,
      adapter: offlineDb.adapter,
    });
    expect(offRes.status).toBe('offline');
    expect(offRes.snapshotSafeToClear).toBe(false);
    expect(offlineDb.insertLog).toHaveLength(0);

    // Missing table
    const missingDb = createSyntheticDb({
      failSelectWhen: (t) =>
        t === 'udhar_entries' ? { code: '42P01', message: 'relation "public.udhar_entries" does not exist' } : null,
    });
    const missRes = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: missingDb.adapter,
    });
    expect(missRes.status).toBe('missing_schema');
    expect(missRes.snapshotSafeToClear).toBe(false);

    // Cloud read-back mismatch (repaid_amount corrupted to 0)
    const corruptDb = createSyntheticDb({
      mutateInsertedRow: (table, row) =>
        table === 'udhar_entries' ? { ...row, repaid_amount: 0, status: 'open', repayments: [] } : row,
    });
    const mismatchRes = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: corruptDb.adapter,
    });
    expect(mismatchRes.status).toBe('verification_failed');
    expect(mismatchRes.snapshotSafeToClear).toBe(false);
    expect(mismatchRes.unconfirmed.udharToImport).toHaveLength(1);

    // Account insert fails -> dependent Udhar deferred (NEVER inserted with dropped account_id=null!)
    const failedAccDb = createSyntheticDb({
      failInsertWhen: (table) =>
        table === 'finance_accounts' ? { code: '500', message: 'Account write failed' } : null,
    });
    const depRes = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      allLocalAccounts: localAccounts,
      isOnline: true,
      adapter: failedAccDb.adapter,
    });
    expect(depRes.status).toBe('partial_failure');
    expect(depRes.snapshotSafeToClear).toBe(false);
    expect(failedAccDb.tables.udhar_entries).toHaveLength(0);
    expect(depRes.unconfirmed.udharToImport).toHaveLength(1);
  });

  it('flags cloud ₹800 vs local ₹200 repayment mismatch as needs_review without overwriting cloud', async () => {
    const db = createSyntheticDb();
    db.tables.udhar_entries.push({
      id: '99999999-9999-4999-8999-999999999999',
      user_id: USER_ID,
      person_name: 'Ramesh',
      direction: 'given',
      principal_amount: 1250,
      repaid_amount: 800, // newer cloud state MUST NOT be overwritten!
      interest_amount: 0,
      entry_date: '2026-12-01',
      due_date: null,
      status: 'partial',
      account_id: null,
      payment_method: 'upi',
      notes: 'Cloud updated note',
      repayments: [{ id: 'cloud-r1', amount: 800, date: '2026-12-12' }],
      client_mutation_id: 'other-device-mut',
    });

    const preview = buildV4LocalImportPreview({
      localUdhar: [
        {
          id: 'local-stale-id',
          personName: 'Ramesh',
          direction: 'given',
          principalAmount: 1250,
          repaidAmount: 200,
          entryDate: '2026-12-01',
          status: 'partial',
          repayments: [{ id: 'old-r1', amount: 200, date: '2026-12-05' }],
        },
      ],
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });

    const res = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(res.status).toBe('needs_review');
    expect(res.snapshotSafeToClear).toBe(false);
    expect(res.unconfirmed.hasData).toBe(true);
    expect(res.unconfirmed.udharConflicts).toHaveLength(1);
    expect(res.unconfirmed.udharConflicts[0]?.local.repaidAmount).toBe(200);
    expect(res.unconfirmed.udharConflicts[0]?.cloud.repaidAmount).toBe(800);
    expect(res.skippedExistingCounts.udhar).toBe(0);
    expect(db.insertLog).toHaveLength(0);
    expect(db.tables.udhar_entries).toHaveLength(1);
    expect(db.tables.udhar_entries[0]?.repaid_amount).toBe(800);
    expect(db.tables.udhar_entries[0]?.notes).toBe('Cloud updated note');

    // Deterministic UUID is stable across calls
    const uuid1 = deterministicImportUuid(USER_ID, 'udhar', 'local-udhar:abc');
    const uuid2 = deterministicImportUuid(USER_ID, 'udhar', 'local-udhar:abc');
    expect(uuid1).toBe(uuid2);
    expect(uuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('regression 1: cloud ₹0 repaid vs local ₹500 repaid + unrelated item imports unrelated once, keeps conflict visible & snapshot intact', async () => {
    const db = createSyntheticDb();
    db.tables.udhar_entries.push({
      id: '88888888-8888-4888-8888-888888888888',
      user_id: USER_ID,
      person_name: 'Ramesh',
      direction: 'given',
      principal_amount: 1250,
      repaid_amount: 0,
      interest_amount: 0,
      entry_date: '2026-12-01',
      due_date: '2026-12-31',
      status: 'open',
      account_id: null,
      payment_method: 'upi',
      notes: null,
      repayments: [],
      client_mutation_id: 'cloud-orig-ramesh',
    });

    const localUdhar: UdharEntry[] = [
      {
        id: 'local-ramesh-500',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-12-01',
        dueDate: '2026-12-31',
        status: 'partial',
        repayments: [{ id: 'rep-500', amount: 500, date: '2026-12-10', note: 'UPI repaid' }],
      },
    ];
    const unrelatedRecurring: RecurringRule[] = [
      {
        id: 'rec-unrelated-1',
        description: 'Gym Fee',
        amount: 999,
        category: 'Other',
        transactionType: 'expense',
        paymentMethod: 'upi',
        frequency: 'monthly',
        dayOfMonth: 1,
        nextDueDate: '2027-01-01',
        active: true,
      },
    ];

    // Preview check must surface conflict (NOT silently skip as duplicate!)
    const preview = buildV4LocalImportPreview({
      localUdhar,
      localRecurring: unrelatedRecurring,
      cloudState: {
        accounts: [],
        udharEntries: [
          {
            id: '88888888-8888-4888-8888-888888888888',
            personName: 'Ramesh',
            direction: 'given',
            principalAmount: 1250,
            repaidAmount: 0,
            entryDate: '2026-12-01',
            dueDate: '2026-12-31',
            status: 'open',
            repayments: [],
          },
        ],
        recurringRules: [],
        billReminders: [],
      },
    });
    expect(preview.hasData).toBe(true);
    expect(preview.udharToImport).toHaveLength(0);
    expect(preview.udharConflicts).toHaveLength(1);
    expect(preview.udharConflicts[0]?.local.repaidAmount).toBe(500);
    expect(preview.udharConflicts[0]?.cloud.repaidAmount).toBe(0);
    expect(preview.skippedDuplicates).toBe(0);
    expect(preview.recurringToImport).toHaveLength(1);

    // Import execution imports unrelated recurring once, keeps conflict visible, leaves cloud untouched & snapshot intact
    const run = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(run.status).toBe('needs_review');
    expect(run.snapshotSafeToClear).toBe(false);
    expect(run.verifiedCounts.recurring).toBe(1);
    expect(run.unconfirmed.hasData).toBe(true);
    expect(run.unconfirmed.recurringToImport).toHaveLength(0);
    expect(run.unconfirmed.udharConflicts).toHaveLength(1);
    expect(run.unconfirmed.udharConflicts[0]?.local.repaidAmount).toBe(500);
    expect(run.unconfirmed.udharConflicts[0]?.cloud.repaidAmount).toBe(0);
    expect(db.tables.recurring_rules).toHaveLength(1);
    expect(db.tables.udhar_entries).toHaveLength(1);
    expect(db.tables.udhar_entries[0]?.repaid_amount).toBe(0);
    expect(db.tables.udhar_entries[0]?.repayments).toEqual([]);
  });

  it('regression 2: exact duplicate with matching repayment amount, history & status skips without duplicate row', async () => {
    const db = createSyntheticDb();
    db.tables.udhar_entries.push({
      id: '77777777-7777-4777-8777-777777777777',
      user_id: USER_ID,
      person_name: 'Ramesh',
      direction: 'given',
      principal_amount: 1250,
      repaid_amount: 500,
      interest_amount: 0,
      entry_date: '2026-12-01',
      due_date: '2026-12-31',
      status: 'partial',
      account_id: null,
      payment_method: 'upi',
      notes: null,
      repayments: [{ id: 'rep-500', amount: 500, date: '2026-12-10', note: 'UPI' }],
      client_mutation_id: 'other-mut',
    });

    const localUdhar: UdharEntry[] = [
      {
        id: 'local-exact-dup',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-12-01',
        dueDate: '2026-12-31',
        status: 'partial',
        repayments: [{ id: 'rep-500', amount: 500, date: '2026-12-10', note: 'UPI' }],
      },
    ];

    const preview = buildV4LocalImportPreview({
      localUdhar,
      cloudState: {
        accounts: [],
        udharEntries: [
          {
            id: '77777777-7777-4777-8777-777777777777',
            personName: 'Ramesh',
            direction: 'given',
            principalAmount: 1250,
            repaidAmount: 500,
            entryDate: '2026-12-01',
            dueDate: '2026-12-31',
            status: 'partial',
            repayments: [{ id: 'rep-500', amount: 500, date: '2026-12-10', note: 'UPI' }],
          },
        ],
        recurringRules: [],
        billReminders: [],
      },
    });
    expect(preview.udharConflicts).toHaveLength(0);
    expect(preview.udharToImport).toHaveLength(0);
    expect(preview.skippedDuplicates).toBe(1);
    expect(preview.hasData).toBe(false);

    // Even if passed directly into executeV4LocalImport with an empty cloud preview, it safely skips without duplicating
    const directRes = await executeV4LocalImport({
      userId: USER_ID,
      preview: {
        hasData: true,
        accountsToImport: [],
        udharToImport: localUdhar,
        udharConflicts: [],
        recurringToImport: [],
        billsToImport: [],
        skippedDuplicates: 0,
      },
      isOnline: true,
      adapter: db.adapter,
    });
    expect(directRes.status).toBe('verified');
    expect(directRes.snapshotSafeToClear).toBe(true);
    expect(directRes.skippedExistingCounts.udhar).toBe(1);
    expect(db.insertLog).toHaveLength(0);
    expect(db.tables.udhar_entries).toHaveLength(1);
  });

  it('regression 4: retry after partial import never re-inserts verified records and keeps unresolved conflicts in review', async () => {
    let failBill = true;
    const db = createSyntheticDb({
      failInsertWhen: (table) =>
        failBill && table === 'bill_reminders' ? { code: '500', message: 'Temporary error' } : null,
    });
    db.tables.udhar_entries.push({
      id: '66666666-6666-4666-8666-666666666666',
      user_id: USER_ID,
      person_name: 'Ramesh',
      direction: 'given',
      principal_amount: 1250,
      repaid_amount: 0,
      interest_amount: 0,
      entry_date: '2026-12-01',
      due_date: null,
      status: 'open',
      account_id: null,
      payment_method: 'upi',
      notes: null,
      repayments: [],
      client_mutation_id: 'cloud-ramesh',
    });

    const preview = buildV4LocalImportPreview({
      localUdhar: [
        {
          id: 'local-ramesh-conflict',
          personName: 'Ramesh',
          direction: 'given',
          principalAmount: 1250,
          repaidAmount: 500,
          entryDate: '2026-12-01',
          status: 'partial',
          repayments: [{ id: 'rp-500', amount: 500, date: '2026-12-10' }],
        },
      ],
      localRecurring: [
        {
          id: 'rec-ok-1',
          description: 'Internet Plan',
          amount: 799,
          category: 'Internet',
          transactionType: 'expense',
          paymentMethod: 'upi',
          frequency: 'monthly',
          dayOfMonth: 5,
          nextDueDate: '2027-01-05',
          active: true,
        },
      ],
      localBills: [
        {
          id: 'bill-retry-1',
          title: 'Water Bill',
          category: 'Water',
          amount: 350,
          dueDate: '2027-01-12',
          frequency: 'monthly',
          reminderDaysBefore: 3,
          isPaid: false,
          paymentHistory: [],
        },
      ],
      cloudState: { accounts: [], udharEntries: [], recurringRules: [], billReminders: [] },
    });

    // Run 1: recurring succeeds, bill fails, Ramesh conflict detected directly from cloud
    const run1 = await executeV4LocalImport({
      userId: USER_ID,
      preview,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(run1.status).toBe('needs_review');
    expect(run1.snapshotSafeToClear).toBe(false);
    expect(run1.verifiedCounts.recurring).toBe(1);
    expect(run1.unconfirmed.recurringToImport).toHaveLength(0);
    expect(run1.unconfirmed.billsToImport).toHaveLength(1);
    expect(run1.unconfirmed.udharConflicts).toHaveLength(1);

    // Run 2: bill now succeeds -> recurring is NOT re-inserted; Ramesh conflict stays in needs_review!
    failBill = false;
    db.insertLog.length = 0;
    const run2 = await executeV4LocalImport({
      userId: USER_ID,
      preview: run1.unconfirmed,
      isOnline: true,
      adapter: db.adapter,
    });
    expect(run2.status).toBe('needs_review');
    expect(run2.snapshotSafeToClear).toBe(false);
    expect(db.insertLog).toHaveLength(1);
    expect(db.insertLog[0]?.table).toBe('bill_reminders');
    expect(db.tables.recurring_rules).toHaveLength(1);
    expect(db.tables.bill_reminders).toHaveLength(1);
    expect(db.tables.udhar_entries).toHaveLength(1);
    expect(db.tables.udhar_entries[0]?.repaid_amount).toBe(0);
    expect(run2.unconfirmed.udharConflicts).toHaveLength(1);
  });
});
