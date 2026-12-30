import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { syncAddExpense } from '@/lib/expenseSync';
import {
  createVoiceBatchId,
  executeVoiceBatchSave,
  executeVoiceBatchUndo,
  VoiceSessionGuard,
  type SavedVoiceRecord,
} from '@/lib/voiceBatchManager';
import { parseVoiceUtterance, type VoiceTransactionDraft } from '@/lib/voiceParser';
import type { ExpenseEntry } from '@/types/domain';

function makeDraft(id: string, kind: VoiceTransactionDraft['kind'], amount: number, description: string): VoiceTransactionDraft {
  return {
    id,
    kind,
    amount,
    description,
    category: kind === 'income' ? 'Salary' : 'Fuel',
    date: '2026-12-17',
    paymentMethod: 'cash',
    confidence: 0.95,
    confidenceLevel: 'high',
    requiresConfirmation: false,
  };
}

describe('Voice batch save, retry, mixed/income Undo, and late callback guard', () => {
  it('reverses BOTH income and expense on mixed batch Undo ("Salary 35000 aayi, aaj petrol 500")', async () => {
    const records: SavedVoiceRecord[] = [
      { draftId: 'd1', clientMutationId: 'mut-d1', kind: 'income', createdId: 'inc-1', amount: 35000, label: 'Salary' },
      { draftId: 'd2', clientMutationId: 'mut-d2', kind: 'expense', createdId: 'exp-1', amount: 500, label: 'Petrol' },
    ];
    const deleted: Array<{ kind: string; id: string }> = [];
    const undo = await executeVoiceBatchUndo({
      records,
      deleteRecord: async (rec) => {
        deleted.push({ kind: rec.kind, id: rec.createdId });
        return { ok: true };
      },
    });
    expect(undo.undoneCount).toBe(2);
    expect(undo.failedRecords).toEqual([]);
    expect(deleted).toEqual([
      { kind: 'income', id: 'inc-1' },
      { kind: 'expense', id: 'exp-1' },
    ]);
  });

  it('reverses income-only Undo and reports partial Undo failure honestly for retry', async () => {
    const incomeOnly: SavedVoiceRecord[] = [
      { draftId: 'i1', clientMutationId: 'mut-i1', kind: 'income', createdId: 'inc-42', amount: 15000, label: 'Bonus' },
    ];
    const okUndo = await executeVoiceBatchUndo({
      records: incomeOnly,
      deleteRecord: async () => ({ ok: true }),
    });
    expect(okUndo.undoneCount).toBe(1);
    expect(okUndo.failedRecords).toHaveLength(0);

    const mixed: SavedVoiceRecord[] = [
      { draftId: 'd1', clientMutationId: 'mut-d1', kind: 'income', createdId: 'inc-1', amount: 35000, label: 'Salary' },
      { draftId: 'd2', clientMutationId: 'mut-d2', kind: 'expense', createdId: 'exp-1', amount: 500, label: 'Petrol' },
    ];
    const partial = await executeVoiceBatchUndo({
      records: mixed,
      deleteRecord: async (rec) =>
        rec.kind === 'income' ? { ok: false, error: 'Network timeout' } : { ok: true },
    });
    expect(partial.undoneCount).toBe(1);
    expect(partial.failedRecords).toHaveLength(1);
    expect(partial.failedRecords[0]?.createdId).toBe('inc-1');
    expect(partial.errors[0]).toContain('Salary');
    expect(partial.errors[0]).toContain('Network timeout');
  });

  it('never re-saves item 1 when item 2 fails and retries ONLY unsaved items with stable mutation ID', async () => {
    const d1 = makeDraft('d-sal', 'income', 35000, 'Salary');
    const d2 = makeDraft('d-pet', 'expense', 500, 'Petrol');
    const calls: Array<{ id: string; mut: string }> = [];

    const first = await executeVoiceBatchSave({
      drafts: [d1, d2],
      handlers: {
        saveDraft: async (draft, mutId) => {
          calls.push({ id: draft.id, mut: mutId });
          if (draft.id === 'd-pet') {
            return { ok: false, error: 'Offline write failed' };
          }
          return {
            ok: true,
            record: {
              draftId: draft.id,
              clientMutationId: mutId,
              kind: 'income',
              createdId: 'inc-1',
              amount: draft.amount,
              label: draft.description,
            },
          };
        },
      },
    });

    expect(first.savedCount).toBe(1);
    expect(first.failedCount).toBe(1);
    expect(first.skippedAlreadySavedCount).toBe(0);
    expect(calls).toEqual([
      { id: 'd-sal', mut: 'voice-mut-d-sal' },
      { id: 'd-pet', mut: 'voice-mut-d-pet' },
    ]);

    // Retry with previousStates -> d-sal MUST be skipped, d-pet retried with identical mutation ID
    const retryCalls: Array<{ id: string; mut: string }> = [];
    const second = await executeVoiceBatchSave({
      drafts: [d1, d2],
      previousStates: first.itemStates,
      handlers: {
        saveDraft: async (draft, mutId) => {
          retryCalls.push({ id: draft.id, mut: mutId });
          return {
            ok: true,
            record: {
              draftId: draft.id,
              clientMutationId: mutId,
              kind: 'expense',
              createdId: 'exp-2',
              amount: draft.amount,
              label: draft.description,
            },
          };
        },
      },
    });

    expect(retryCalls).toEqual([{ id: 'd-pet', mut: 'voice-mut-d-pet' }]);
    expect(second.skippedAlreadySavedCount).toBe(1);
    expect(second.savedCount).toBe(1);
    expect(second.failedCount).toBe(0);
    expect(second.savedRecords).toHaveLength(2);
  });

  it('drops late speech callbacks after Close/Cancel/Escape or sheet reopen', () => {
    const guard = new VoiceSessionGuard();
    const s1 = guard.openSession();
    const token1 = guard.capture();
    expect(guard.isActive(token1)).toBe(true);

    // Close / Cancel / Escape cancels active session
    guard.cancelSession();
    expect(guard.isActive(token1)).toBe(false);

    // Reopen mints a brand-new session token; stale callback from s1 stays rejected
    const s2 = guard.openSession();
    expect(s2).not.toBe(s1);
    expect(guard.isActive(token1)).toBe(false);
    expect(guard.isActive(s2)).toBe(true);
  });

  it('REGRESSION: generates unique batch/item IDs across reload and Undo deletes only the new entry', async () => {
    let expenses: ExpenseEntry[] = [];
    let cloudSeq = 0;
    const cloud = {
      insertExpense: async () => {
        cloudSeq += 1;
        return { id: `cloud-exp-${cloudSeq}`, error: null };
      },
      updateExpense: async () => ({ updated: true, error: null }),
      deleteExpense: async () => ({ deleted: true, error: null }),
    };

    const saveDraftToLedger = async (draft: VoiceTransactionDraft, mutId: string) => {
      const res = await syncAddExpense({
        entry: {
          id: `offline-${draft.id}`,
          clientMutationId: mutId,
          description: draft.description,
          amount: draft.amount,
          category: draft.category,
          memberLabel: 'Me',
          date: draft.date,
          visibility: 'private',
          isRecurring: false,
          paymentMethod: draft.paymentMethod,
          transactionType: 'expense',
        },
        userId: 'user-1',
        familyGroupId: null,
        cloud,
        applyState: (updater) => {
          expenses = updater(expenses);
        },
        persistGuest: () => {},
      });
      if (!res.ok || !res.createdId) return { ok: false, error: res.error };
      return {
        ok: true,
        record: {
          draftId: draft.id,
          batchId: draft.batchId,
          clientMutationId: mutId,
          kind: 'expense' as const,
          createdId: res.createdId,
          amount: draft.amount,
          label: draft.description,
          category: draft.category,
          wasDeduplicated: Boolean(res.deduplicated),
        },
      };
    };

    // Session before reload (sessionToken resets to 1 -> 2 on reload!)
    const guardBeforeReload = new VoiceSessionGuard();
    guardBeforeReload.openSession(); // 1
    const preToken = guardBeforeReload.openSession(); // 2
    expect(preToken).toBe(2);

    const parsedBefore = parseVoiceUtterance({
      transcript: '62 nashta',
      referenceToday: '2026-12-30',
      idPrefix: createVoiceBatchId(),
    });
    expect(parsedBefore.status).toBe('ok');
    if (parsedBefore.status !== 'ok') return;

    const batchBefore = await executeVoiceBatchSave({
      drafts: parsedBefore.drafts,
      handlers: { saveDraft: saveDraftToLedger },
    });
    expect(batchBefore.savedCount).toBe(1);
    expect(expenses).toHaveLength(1);
    const oldEntryId = expenses[0]!.id;

    // Simulate FULL PAGE RELOAD: brand-new VoiceSessionGuard resets sessionToken to 0 -> 1 -> 2
    const guardAfterReload = new VoiceSessionGuard();
    guardAfterReload.openSession(); // 1
    const postToken = guardAfterReload.openSession(); // 2 (SAME numeric token as pre-reload!)
    expect(postToken).toBe(preToken);

    const parsedAfter = parseVoiceUtterance({
      transcript: '500 petrol',
      referenceToday: '2026-12-30',
      idPrefix: createVoiceBatchId(),
    });
    expect(parsedAfter.status).toBe('ok');
    if (parsedAfter.status !== 'ok') return;

    // Unique batchId, draft.id, and clientMutationId even though sessionToken repeated!
    expect(parsedAfter.drafts[0]!.batchId).toBeTruthy();
    expect(parsedAfter.drafts[0]!.batchId).not.toBe(parsedBefore.drafts[0]!.batchId);
    expect(parsedAfter.drafts[0]!.id).not.toBe(parsedBefore.drafts[0]!.id);
    expect(parsedAfter.drafts[0]!.clientMutationId).not.toBe(
      parsedBefore.drafts[0]!.clientMutationId,
    );

    const batchAfter = await executeVoiceBatchSave({
      drafts: parsedAfter.drafts,
      handlers: { saveDraft: saveDraftToLedger },
    });
    expect(batchAfter.batchId).not.toBe(batchBefore.batchId);
    expect(batchAfter.savedCount).toBe(1);
    expect(batchAfter.savedRecords[0]!.wasDeduplicated).toBe(false);
    expect(batchAfter.savedRecords[0]!.createdId).not.toBe(oldEntryId);
    expect(expenses).toHaveLength(2);
    expect(cloudSeq).toBe(2);

    // Undo post-reload batch deletes ONLY the new ₹500 Petrol entry — pre-reload ₹62 Nashta stays intact!
    const undoRes = await executeVoiceBatchUndo({
      records: batchAfter.savedRecords,
      deleteRecord: async (rec) => {
        expenses = expenses.filter((e) => e.id !== rec.createdId);
        return { ok: true };
      },
    });
    expect(undoRes.undoneCount).toBe(1);
    expect(undoRes.skippedDeduplicatedCount).toBe(0);
    expect(expenses).toHaveLength(1);
    expect(expenses[0]!.id).toBe(oldEntryId);
    expect(expenses[0]!.description).toBe('Nashta');
    expect(expenses[0]!.amount).toBe(62);

    // Repeating an identical mutationId marks deduplicated and Undo MUST NOT delete the existing record
    const dupRetry = await saveDraftToLedger(
      parsedBefore.drafts[0]!,
      parsedBefore.drafts[0]!.clientMutationId!,
    );
    expect(dupRetry.ok).toBe(true);
    expect(dupRetry.record?.wasDeduplicated).toBe(true);
    const deletedOnDup: string[] = [];
    const dupUndo = await executeVoiceBatchUndo({
      records: [dupRetry.record!],
      deleteRecord: async (rec) => {
        deletedOnDup.push(rec.createdId);
        return { ok: true };
      },
    });
    expect(dupUndo.undoneCount).toBe(0);
    expect(dupUndo.skippedDeduplicatedCount).toBe(1);
    expect(deletedOnDup).toEqual([]);
    expect(expenses).toHaveLength(1);

    // Special draft kinds also get unique batchId, id, and clientMutationId on every parse
    const specialTranscripts = [
      'Har mahine 5 tarikh ko 12000 rent',
      'ATM se 3000 nikale',
      'SBI se HDFC mein 5000 transfer kiye',
      'Ramesh ko 2000 udhar diye',
      'Rajesh se 5000 udhar liye',
      'Ramesh ne 500 wapas diye',
    ];
    const seenIds = new Set<string>();
    const seenMutIds = new Set<string>();
    const seenBatchIds = new Set<string>();
    for (const phrase of specialTranscripts) {
      const r1 = parseVoiceUtterance({ transcript: phrase, referenceToday: '2026-12-30' });
      const r2 = parseVoiceUtterance({ transcript: phrase, referenceToday: '2026-12-30' });
      expect(r1.status).toBe('ok');
      expect(r2.status).toBe('ok');
      if (r1.status !== 'ok' || r2.status !== 'ok') continue;
      for (const d of [...r1.drafts, ...r2.drafts]) {
        expect(d.batchId).toBeTruthy();
        expect(d.clientMutationId).toBeTruthy();
        expect(seenBatchIds.has(d.batchId!)).toBe(false);
        expect(seenIds.has(d.id)).toBe(false);
        expect(seenMutIds.has(d.clientMutationId!)).toBe(false);
        seenBatchIds.add(d.batchId!);
        seenIds.add(d.id);
        seenMutIds.add(d.clientMutationId!);
      }
    }

    // Verify VoiceEntrySheet no longer derives idPrefix from resettable sessionToken
    const sheetSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/voice/VoiceEntrySheet.tsx'),
      'utf8',
    );
    expect(sheetSrc).not.toContain('u-${opts.sessionToken}');
    expect(sheetSrc).toContain('idPrefix: createVoiceBatchId()');
    expect(sheetSrc).toContain('wasDeduplicated');
    expect(sheetSrc).toContain('lastSavedBatchIdRef');
  });
});
