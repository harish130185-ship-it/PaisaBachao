import { describe, expect, it } from 'vitest';
import {
  executeVoiceBatchSave,
  executeVoiceBatchUndo,
  VoiceSessionGuard,
  type SavedVoiceRecord,
} from '@/lib/voiceBatchManager';
import type { VoiceTransactionDraft } from '@/lib/voiceParser';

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
});
