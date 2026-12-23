import type { VoiceTransactionDraft } from './voiceParser';

export type SavedRecordKind = 'expense' | 'income' | 'udhar' | 'udhar_repayment' | 'recurring';

export interface SavedVoiceRecord {
  draftId: string;
  clientMutationId: string;
  kind: SavedRecordKind;
  createdId: string;
  amount: number;
  label: string;
  category?: string;
  savedOffline?: boolean;
  // Used to revert partial Udhar repayments accurately if Undo runs
  previousUdharId?: string;
  previousRepaidAmount?: number;
}

export interface BatchItemState {
  draftId: string;
  clientMutationId: string;
  status: 'pending' | 'saved' | 'failed';
  error?: string;
  savedRecord?: SavedVoiceRecord;
}

export interface VoiceBatchResult {
  savedRecords: SavedVoiceRecord[];
  failedDrafts: VoiceTransactionDraft[];
  itemStates: Record<string, BatchItemState>;
  savedCount: number;
  failedCount: number;
  skippedAlreadySavedCount: number;
}

export interface VoiceSaveHandlers {
  saveDraft: (
    draft: VoiceTransactionDraft,
    clientMutationId: string,
  ) => Promise<{ ok: boolean; record?: SavedVoiceRecord; error?: string }>;
}

/**
 * Executes a voice draft batch safely:
 * - Assigns stable per-item clientMutationId.
 * - Never re-saves drafts that already succeeded in an earlier attempt.
 * - Continues/reports exact per-item saved/failed status so Retry runs ONLY unsaved items.
 */
export async function executeVoiceBatchSave(params: {
  drafts: VoiceTransactionDraft[];
  previousStates?: Record<string, BatchItemState>;
  handlers: VoiceSaveHandlers;
}): Promise<VoiceBatchResult> {
  const itemStates: Record<string, BatchItemState> = { ...(params.previousStates ?? {}) };
  const savedRecords: SavedVoiceRecord[] = [];
  const failedDrafts: VoiceTransactionDraft[] = [];
  let savedCount = 0;
  let failedCount = 0;
  let skippedAlreadySavedCount = 0;

  for (const draft of params.drafts) {
    const prev = itemStates[draft.id];
    const clientMutationId = prev?.clientMutationId || draft.clientMutationId || `voice-mut-${draft.id}`;

    if (prev?.status === 'saved' && prev.savedRecord) {
      skippedAlreadySavedCount += 1;
      savedRecords.push(prev.savedRecord);
      continue;
    }

    const res = await params.handlers.saveDraft(draft, clientMutationId);
    if (res.ok && res.record) {
      savedCount += 1;
      savedRecords.push(res.record);
      itemStates[draft.id] = {
        draftId: draft.id,
        clientMutationId,
        status: 'saved',
        savedRecord: res.record,
      };
    } else {
      failedCount += 1;
      failedDrafts.push(draft);
      itemStates[draft.id] = {
        draftId: draft.id,
        clientMutationId,
        status: 'failed',
        error: res.error || 'Could not save entry.',
      };
    }
  }

  return {
    savedRecords,
    failedDrafts,
    itemStates,
    savedCount,
    failedCount,
    skippedAlreadySavedCount,
  };
}

export interface VoiceUndoResult {
  undoneCount: number;
  failedRecords: SavedVoiceRecord[];
  errors: string[];
}

/**
 * Reverses ALL saved voice records (expenses, incomes, transfers, Udhar entries,
 * recurring rules) honestly. Any record whose reversal fails is returned for retry;
 * never reports false success.
 */
export async function executeVoiceBatchUndo(params: {
  records: SavedVoiceRecord[];
  deleteRecord: (record: SavedVoiceRecord) => Promise<{ ok: boolean; error?: string }>;
}): Promise<VoiceUndoResult> {
  let undoneCount = 0;
  const failedRecords: SavedVoiceRecord[] = [];
  const errors: string[] = [];

  for (const rec of params.records) {
    try {
      const res = await params.deleteRecord(rec);
      if (res.ok) {
        undoneCount += 1;
      } else {
        failedRecords.push(rec);
        errors.push(`${rec.label}: ${res.error || 'Undo failed'}`);
      }
    } catch (err) {
      failedRecords.push(rec);
      errors.push(`${rec.label}: ${err instanceof Error ? err.message : 'Undo failed'}`);
    }
  }

  return { undoneCount, failedRecords, errors };
}

/**
 * Guards asynchronous voice callbacks (native SpeechRecognizer / Web Speech API)
 * so late transcripts arriving after Close, Cancel, Escape, or sheet reopen are dropped
 * and never populate previews or trigger Quick Voice Save.
 */
export class VoiceSessionGuard {
  private sessionId = 0;
  private active = false;

  openSession(): number {
    this.sessionId += 1;
    this.active = true;
    return this.sessionId;
  }

  cancelSession(): void {
    this.sessionId += 1;
    this.active = false;
  }

  capture(): number {
    return this.sessionId;
  }

  isActive(token: number): boolean {
    return this.active && token === this.sessionId;
  }
}
