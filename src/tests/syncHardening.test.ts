import { describe, expect, it } from 'vitest';
import {
  advanceDueDateSafe,
  buildPartialProfilePayload,
  mergePendingV4RecordsIntoCloud,
  type GenericSyncOutboxItem,
} from '@/lib/cloudSyncHelpers';
import { getHtmlLangTag } from '@/lib/i18n';
import { mergePendingExpensesIntoCloud, type OutboxMutation } from '@/lib/offlineSync';
import type { ExpenseEntry, UdharEntry } from '@/types/domain';

describe('Sync hardening, partial profile patches & month-end EMI dates', () => {
  it('builds strictly partial profile payloads so two devices changing different settings never overwrite each other', () => {
    const langOnly = buildPartialProfilePayload({ preferredLanguage: 'gu' }, '2026-12-19T10:00:00.000Z');
    expect(langOnly.all).toEqual({
      updated_at: '2026-12-19T10:00:00.000Z',
      preferred_language: 'gu',
    });
    expect(langOnly.all).not.toHaveProperty('theme_mode');
    expect(langOnly.all).not.toHaveProperty('monthly_budget');
    expect(langOnly.all).not.toHaveProperty('easy_mode');

    const themeAndEasy = buildPartialProfilePayload(
      { themeMode: 'dark', easyMode: true },
      '2026-12-19T10:05:00.000Z',
    );
    expect(themeAndEasy.all).toEqual({
      updated_at: '2026-12-19T10:05:00.000Z',
      easy_mode: true,
      theme_mode: 'dark',
    });
    expect(themeAndEasy.all).not.toHaveProperty('preferred_language');
  });

  it('merges pending offline expense adds, updates, and deletes onto freshly pulled cloud rows without losing edits or duplicating', () => {
    const cloud: ExpenseEntry[] = [
      {
        id: 'exp-1',
        description: 'Milk old',
        amount: 60,
        category: 'Grocery',
        memberLabel: 'Me',
        date: '2026-12-18',
        visibility: 'private',
        isRecurring: false,
        syncStatus: 'synced',
      },
      {
        id: 'exp-del',
        description: 'To be deleted',
        amount: 100,
        category: 'Other',
        memberLabel: 'Me',
        date: '2026-12-18',
        visibility: 'private',
        isRecurring: false,
        syncStatus: 'synced',
      },
      {
        id: 'exp-already-synced',
        description: 'Tea',
        amount: 20,
        category: 'Food',
        memberLabel: 'Me',
        date: '2026-12-18',
        visibility: 'private',
        isRecurring: false,
        clientMutationId: 'mut-tea',
        syncStatus: 'synced',
      },
    ];

    const queue: OutboxMutation[] = [
      {
        id: 'q1',
        clientMutationId: 'mut-add-new',
        kind: 'add_expense',
        targetId: 'temp-99',
        createdAt: '2026-12-18T10:00:00.000Z',
        attempts: 1,
        expense: {
          id: 'temp-99',
          description: 'Sabzi offline',
          amount: 240,
          category: 'Grocery',
          memberLabel: 'Me',
          date: '2026-12-18',
          visibility: 'private',
          isRecurring: false,
          clientMutationId: 'mut-add-new',
        },
      },
      {
        id: 'q2',
        clientMutationId: 'mut-tea',
        kind: 'add_expense',
        targetId: 'temp-tea',
        createdAt: '2026-12-18T10:01:00.000Z',
        attempts: 1,
        expense: {
          id: 'temp-tea',
          description: 'Tea',
          amount: 20,
          category: 'Food',
          memberLabel: 'Me',
          date: '2026-12-18',
          visibility: 'private',
          isRecurring: false,
          clientMutationId: 'mut-tea',
        },
      },
      {
        id: 'q3',
        clientMutationId: 'mut-upd',
        kind: 'update_expense',
        targetId: 'exp-1',
        createdAt: '2026-12-18T10:02:00.000Z',
        attempts: 1,
        patch: { description: 'Milk edited offline', amount: 65 },
      },
      {
        id: 'q4',
        clientMutationId: 'mut-del',
        kind: 'delete_expense',
        targetId: 'exp-del',
        createdAt: '2026-12-18T10:03:00.000Z',
        attempts: 1,
      },
    ];

    const merged = mergePendingExpensesIntoCloud(cloud, queue);
    expect(merged.map((e) => e.id)).not.toContain('exp-del');
    expect(merged.filter((e) => e.clientMutationId === 'mut-tea')).toHaveLength(1);
    expect(merged.find((e) => e.id === 'temp-99')?.syncStatus).toBe('pending');
    const edited = merged.find((e) => e.id === 'exp-1');
    expect(edited?.description).toBe('Milk edited offline');
    expect(edited?.amount).toBe(65);
    expect(edited?.syncStatus).toBe('pending');
  });

  it('merges pending V4 outbox mutations onto pulled cloud records without resurrecting deletes', () => {
    const cloudUdhar: UdharEntry[] = [
      {
        id: 'udhar-keep',
        personName: 'Ramesh',
        direction: 'given',
        principalAmount: 1250,
        repaidAmount: 500,
        entryDate: '2026-11-16',
        status: 'partial',
        repayments: [{ id: 'rep-1', amount: 500, date: '2026-11-20', note: 'UPI' }],
        syncStatus: 'synced',
      },
      {
        id: 'udhar-del',
        personName: 'Duplicate',
        direction: 'received',
        principalAmount: 300,
        repaidAmount: 0,
        entryDate: '2026-11-17',
        status: 'open',
        repayments: [],
        syncStatus: 'synced',
      },
    ];
    const localFallback: UdharEntry[] = [
      {
        id: 'udhar-temp',
        personName: 'Suresh',
        direction: 'given',
        principalAmount: 750,
        repaidAmount: 0,
        entryDate: '2026-11-18',
        status: 'open',
        repayments: [],
        syncStatus: 'pending',
      },
    ];
    const v4Outbox: GenericSyncOutboxItem[] = [
      {
        id: 'v1',
        clientMutationId: 'mut-udhar-1',
        table: 'udhar_entries',
        op: 'upsert',
        targetId: 'udhar-temp',
        payload: { person_name: 'Suresh', principal_amount: 750 },
        createdAt: '2026-11-18T10:00:00.000Z',
        attempts: 1,
      },
      {
        id: 'v2',
        clientMutationId: 'mut-udhar-del',
        table: 'udhar_entries',
        op: 'delete',
        targetId: 'udhar-del',
        createdAt: '2026-11-18T10:01:00.000Z',
        attempts: 1,
      },
    ];

    const merged = mergePendingV4RecordsIntoCloud('udhar_entries', cloudUdhar, v4Outbox, localFallback);
    expect(merged.map((x) => x.id)).toEqual(['udhar-temp', 'udhar-keep']);
    expect(merged[0]?.syncStatus).toBe('pending');
  });

  it('preserves 29/30/31 month-end anchor dates across February and shorter months', () => {
    // Non-leap year with anchor 31
    expect(advanceDueDateSafe('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(advanceDueDateSafe('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(advanceDueDateSafe('2026-03-31', 'monthly', 31)).toBe('2026-04-30');
    expect(advanceDueDateSafe('2026-04-30', 'monthly', 31)).toBe('2026-05-31');

    // Leap year 2024 with anchor 31
    expect(advanceDueDateSafe('2024-01-31', 'monthly', 31)).toBe('2024-02-29');
    expect(advanceDueDateSafe('2024-02-29', 'monthly', 31)).toBe('2024-03-31');

    // Anchor 30
    expect(advanceDueDateSafe('2026-01-30', 'monthly', 30)).toBe('2026-02-28');
    expect(advanceDueDateSafe('2026-02-28', 'monthly', 30)).toBe('2026-03-30');
  });

  it('maps supported UI languages to valid BCP-47 html lang tags', () => {
    expect(getHtmlLangTag('en')).toBe('en');
    expect(getHtmlLangTag('hi')).toBe('hi');
    expect(getHtmlLangTag('hg')).toBe('hi-Latn');
    expect(getHtmlLangTag('gu')).toBe('gu');
  });
});
