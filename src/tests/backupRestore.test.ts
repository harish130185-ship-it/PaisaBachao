import { describe, expect, it } from 'vitest';
import {
  buildCloudRestorePreview,
  executeCloudMergeRestore,
  parseBackupJsonToState,
  type CloudRestoreDbAdapter,
  type CloudRestoreTable,
} from '@/lib/backupRestore';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { AppDataState } from '@/types/domain';

function createMemoryCloudAdapter(opts?: {
  failInsertTables?: Set<CloudRestoreTable>;
}): {
  adapter: CloudRestoreDbAdapter;
  tables: Record<CloudRestoreTable, Array<Record<string, unknown>>>;
} {
  const tables: Record<CloudRestoreTable, Array<Record<string, unknown>>> = {
    expense_categories: [],
    finance_accounts: [],
    udhar_entries: [],
    recurring_rules: [],
    incomes: [],
    expenses: [],
    savings_goals: [],
    bill_reminders: [],
    bill_records: [],
    shopping_lists: [],
    shopping_items: [],
    store_configs: [],
    price_quotes: [],
    saved_basket_comparisons: [],
    wishlist_items: [],
    recharge_plans: [],
    offers: [],
  };

  const adapter: CloudRestoreDbAdapter = {
    async selectRows(table, userId) {
      const rows = tables[table].filter(
        (r) => r.user_id === userId || r.owner_id === userId,
      );
      return { data: rows.map((r) => ({ ...r })), error: null };
    },
    async insertRow(table, payload) {
      if (opts?.failInsertTables?.has(table)) {
        return { data: null, error: { message: `Simulated write failure on ${table}` } };
      }
      const existingById = tables[table].find((r) => r.id === payload.id);
      if (existingById) {
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      const row = { ...payload };
      tables[table].push(row);
      return { data: { ...row }, error: null };
    },
    async upsertRow(table, payload, onConflict) {
      if (opts?.failInsertTables?.has(table)) {
        return { data: null, error: { message: `Simulated upsert failure on ${table}` } };
      }
      const cols = onConflict.split(',').map((c) => c.trim());
      const idx = tables[table].findIndex((r) => cols.every((c) => r[c] === payload[c]));
      if (idx >= 0) {
        tables[table][idx] = { ...tables[table][idx], ...payload };
        return { data: { ...tables[table][idx] }, error: null };
      }
      const row = { ...payload };
      tables[table].push(row);
      return { data: { ...row }, error: null };
    },
  };

  return { adapter, tables };
}

function buildSyntheticBackup(): AppDataState {
  const base = createDefaultAppState();
  return {
    ...base,
    accounts: [
      {
        id: 'acc-local-1',
        name: 'HDFC Savings',
        kind: 'savings',
        openingBalance: 10000,
        upiEnabled: true,
        isArchived: false,
      },
    ],
    incomes: [
      {
        id: 'inc-local-1',
        source: 'Freelance Design',
        amount: 1275.5,
        frequency: 'one-time',
        receivedDate: '2026-11-18',
        paymentMethod: 'upi',
      },
    ],
    expenses: [
      {
        id: 'exp-local-1',
        description: 'Sabzi Mandi',
        amount: 240,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-11-18',
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'cash',
        transactionType: 'expense',
        accountId: 'acc-local-1',
      },
    ],
    udharEntries: [
      {
        id: 'udhar-local-1',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-11-16',
        status: 'partial',
        repayments: [{ id: 'rep-1', amount: 500, date: '2026-11-20', note: 'UPI' }],
      },
    ],
    shoppingLists: [
      {
        id: 'list-local-1',
        name: 'Monthly Ration',
        isShared: false,
        createdAt: '2026-11-01T10:00:00.000Z',
      },
    ],
    shoppingItems: [
      {
        id: 'item-local-1',
        listId: 'list-local-1',
        name: 'Toor Dal',
        quantity: 2,
        unit: 'kg',
        purchased: false,
        isCustom: true,
      },
    ],
  };
}

describe('Cloud merge restore', () => {
  const userId = '11111111-1111-4111-8111-111111111111';

  it('parses backup JSON cleanly and never reports success when offline', async () => {
    const incoming = buildSyntheticBackup();
    const parsed = parseBackupJsonToState(JSON.stringify(incoming), userId);
    expect(parsed.state.expenses).toHaveLength(1);
    expect(parsed.state.incomes[0]?.amount).toBe(1275.5);

    const { adapter } = createMemoryCloudAdapter();
    const res = await executeCloudMergeRestore({
      userId,
      incoming: parsed.state,
      isOnline: false,
      adapter,
    });
    expect(res.status).toBe('offline');
    expect(res.totalVerified).toBe(0);
  });

  it('restores owner-scoped records with FK remapping, verifies read-back, and retries with zero duplicates', async () => {
    const incoming = buildSyntheticBackup();
    const { adapter, tables } = createMemoryCloudAdapter();

    const first = await executeCloudMergeRestore({
      userId,
      incoming,
      isOnline: true,
      adapter,
    });

    expect(first.status).toBe('verified');
    expect(first.failedCount).toBe(0);
    expect(first.verifiedCounts.expenses).toBe(1);
    expect(first.verifiedCounts.incomes).toBe(1);
    expect(first.verifiedCounts.accounts).toBe(1);
    expect(first.verifiedCounts.udharEntries).toBe(1);
    expect(first.verifiedCounts.shoppingLists).toBe(1);
    expect(first.verifiedCounts.shoppingItems).toBe(1);

    // FK remapped: expense.account_id points to the newly inserted cloud account UUID
    expect(tables.expenses[0]?.account_id).toBe(tables.finance_accounts[0]?.id);
    // FK remapped: shopping_items.list_id points to the newly inserted cloud list UUID
    expect(tables.shopping_items[0]?.list_id).toBe(tables.shopping_lists[0]?.id);

    // Re-running merge restore on same backup inserts zero duplicates
    const retry = await executeCloudMergeRestore({
      userId,
      incoming,
      isOnline: true,
      adapter,
    });
    expect(retry.status).toBe('verified');
    expect(tables.expenses).toHaveLength(1);
    expect(tables.incomes).toHaveLength(1);
    expect(tables.finance_accounts).toHaveLength(1);
    expect(tables.udhar_entries).toHaveLength(1);
    expect(tables.shopping_lists).toHaveLength(1);
    expect(tables.shopping_items).toHaveLength(1);
  });

  it('returns partial_failure instead of verified when any table write fails', async () => {
    const incoming = buildSyntheticBackup();
    const { adapter } = createMemoryCloudAdapter({
      failInsertTables: new Set(['expenses']),
    });

    const res = await executeCloudMergeRestore({
      userId,
      incoming,
      isOnline: true,
      adapter,
    });
    expect(res.status).toBe('partial_failure');
    expect(res.failedCount).toBeGreaterThanOrEqual(1);
    expect(res.verifiedCounts.expenses).toBe(0);
    expect(res.errors.some((e) => e.includes('Simulated write failure on expenses'))).toBe(true);
  });

  it('surfaces Udhar repayment mismatch as needs_review without overwriting cloud state', async () => {
    const incoming = buildSyntheticBackup();
    const current = createDefaultAppState();
    current.udharEntries = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 0,
        entryDate: '2026-11-16',
        status: 'open',
        repayments: [],
      },
    ];

    const preview = buildCloudRestorePreview(incoming, current, 'v2_v4');
    expect(preview.udharConflicts).toHaveLength(1);
    expect(preview.udharConflicts[0]?.local.repaidAmount).toBe(500);
    expect(preview.udharConflicts[0]?.cloud.repaidAmount).toBe(0);

    const { adapter, tables } = createMemoryCloudAdapter();
    tables.udhar_entries.push({
      id: '22222222-2222-4222-8222-222222222222',
      user_id: userId,
      person_name: 'Ramesh',
      direction: 'given',
      principal_amount: 1250,
      repaid_amount: 0,
      entry_date: '2026-11-16',
      status: 'open',
      repayments: [],
    });

    const res = await executeCloudMergeRestore({
      userId,
      incoming,
      isOnline: true,
      adapter,
    });
    expect(res.status).toBe('needs_review');
    expect(res.udharConflicts).toHaveLength(1);
    // Cloud row remains untouched (₹0 repaid)
    expect(tables.udhar_entries).toHaveLength(1);
    expect(tables.udhar_entries[0]?.repaid_amount).toBe(0);
  });
});
