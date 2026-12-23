import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPartialProfilePayload } from '@/lib/cloudSyncHelpers';
import { syncAddExpense } from '@/lib/expenseSync';
import { createDefaultAppState } from '@/lib/migrationV1';
import {
  executeVoiceBatchSave,
  executeVoiceBatchUndo,
  VoiceSessionGuard,
  type SavedVoiceRecord,
} from '@/lib/voiceBatchManager';
import { parseVoiceUtterance } from '@/lib/voiceParser';
import {
  analyzeVoiceSaveCommand,
  buildSpokenConfirmationText,
  evaluateActiveDraftVoiceSave,
  evaluateDirectSaveEligibility,
} from '@/lib/voiceSaveCommand';
import type { ExpenseEntry } from '@/types/domain';

const REF_TODAY = '2026-12-23';

function evaluateFromTranscript(
  rawText: string,
  opts?: {
    voiceSaveOnCommand?: boolean;
    quickVoiceSave?: boolean;
    isInterim?: boolean;
    idPrefix?: string;
  },
) {
  const fixture = createDefaultAppState();
  fixture.accounts = [
    { id: 'acc-cash', name: 'Cash', kind: 'cash', openingBalance: 2000, upiEnabled: false },
    { id: 'acc-sbi', name: 'SBI Savings', kind: 'savings', openingBalance: 25000, upiEnabled: true },
    { id: 'acc-hdfc', name: 'HDFC Savings', kind: 'savings', openingBalance: 15000, upiEnabled: true },
  ];
  fixture.udharEntries = [
    {
      id: 'udhar-ramesh',
      personName: 'Ramesh',
      direction: 'given',
      principalAmount: 2000,
      repaidAmount: 0,
      entryDate: '2026-12-10',
      status: 'open',
      repayments: [],
    },
  ];
  const command = analyzeVoiceSaveCommand(rawText);
  const parseResult = parseVoiceUtterance({
    transcript: command.cleanedText || rawText,
    referenceToday: REF_TODAY,
    accounts: fixture.accounts,
    udharEntries: fixture.udharEntries,
    idPrefix: opts?.idPrefix ?? 'test-u1',
  });
  const decision = evaluateDirectSaveEligibility({
    command,
    parseResult,
    rawText,
    voiceSaveOnCommand: opts?.voiceSaveOnCommand ?? true,
    quickVoiceSave: opts?.quickVoiceSave ?? false,
    isInterim: opts?.isInterim ?? false,
  });
  return { command, parseResult, decision };
}

describe('Voice command-based direct saving', () => {
  it('1. direct-saves valid ₹62 expense with explicit Save and strips command from description', () => {
    const { command, parseResult, decision } = evaluateFromTranscript('62 rupaye nashta kiya, Save');
    expect(command.intent).toBe('save');
    expect(command.cleanedText).toBe('62 rupaye nashta kiya');
    expect(parseResult.status).toBe('ok');
    if (parseResult.status !== 'ok') return;
    expect(parseResult.drafts).toHaveLength(1);
    expect(parseResult.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 62,
      category: 'Food',
      description: 'Nashta',
      date: REF_TODAY,
    });
    expect(decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
  });

  it('2. supports all required EN/HI/HG/GU examples without leaking command words into descriptions', () => {
    const petrol = evaluateFromTranscript('500 petrol add karo');
    expect(petrol.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    expect(petrol.parseResult.status === 'ok' && petrol.parseResult.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 500,
      category: 'Fuel',
      description: 'Petrol',
    });

    const kirana = evaluateFromTranscript('Kal kirana 1250 rupaye, entry karo');
    expect(kirana.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    expect(kirana.parseResult.status === 'ok' && kirana.parseResult.drafts[0]).toMatchObject({
      kind: 'expense',
      amount: 1250,
      category: 'Grocery',
      description: 'Kirana',
      date: '2026-12-22',
    });

    const salary = evaluateFromTranscript('Salary 35000 aayi, Save');
    expect(salary.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    expect(salary.parseResult.status === 'ok' && salary.parseResult.drafts[0]).toMatchObject({
      kind: 'income',
      amount: 35000,
      category: 'Salary',
      description: 'Salary',
    });

    const multi = evaluateFromTranscript('Nashta 62 aur chai 20, Save');
    expect(multi.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    expect(multi.parseResult.status).toBe('ok');
    if (multi.parseResult.status === 'ok') {
      expect(multi.parseResult.drafts).toHaveLength(2);
      expect(multi.parseResult.totalAmount).toBe(82);
      expect(multi.parseResult.drafts.map((d) => d.description)).toEqual(['Nashta', 'Chai']);
    }

    const hindi = evaluateFromTranscript('62 रुपये नाश्ता किया सेव करो');
    expect(hindi.command.intent).toBe('save');
    expect(hindi.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    expect(hindi.parseResult.status === 'ok' && hindi.parseResult.drafts[0]?.description).not.toMatch(/सेव/);

    const gujarati = evaluateFromTranscript('ચા 20 અને સમોસા 30, સેવ કરો');
    expect(gujarati.command.intent).toBe('save');
    expect(gujarati.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    if (gujarati.parseResult.status === 'ok') {
      expect(gujarati.parseResult.drafts).toHaveLength(2);
      expect(gujarati.parseResult.totalAmount).toBe(50);
    }

    const leading = evaluateFromTranscript('Save, 500 petrol');
    expect(leading.decision).toEqual({ action: 'direct_save', reason: 'voice_command' });
    expect(leading.parseResult.status === 'ok' && leading.parseResult.drafts[0]?.description).toBe('Petrol');

    // Middle-of-phrase noun "entry" must NOT trigger a save command
    const midNoun = evaluateFromTranscript('movie entry 300');
    expect(midNoun.command.intent).toBe('none');
    expect(midNoun.decision.action).toBe('review');
  });

  it('3. handles standalone "Save" spoken separately for active voice drafts', () => {
    for (const phrase of ['Save', 'Save karo', 'Add karo', 'Entry karo', 'सेव करो', 'સેવ કરો']) {
      const analysis = analyzeVoiceSaveCommand(phrase);
      expect(analysis.intent).toBe('save');
      expect(analysis.isStandaloneCommand).toBe(true);
      expect(analysis.cleanedText).toBe('');
    }

    const validParsed = parseVoiceUtterance({
      transcript: '62 rupaye nashta kiya',
      referenceToday: REF_TODAY,
      idPrefix: 'active-1',
    });
    expect(validParsed.status).toBe('ok');
    if (validParsed.status !== 'ok') return;

    expect(
      evaluateActiveDraftVoiceSave({ drafts: validParsed.drafts, voiceSaveOnCommand: true }),
    ).toEqual({ allowed: true });

    expect(
      evaluateActiveDraftVoiceSave({ drafts: validParsed.drafts, voiceSaveOnCommand: false }).allowed,
    ).toBe(false);

    expect(
      evaluateActiveDraftVoiceSave({ drafts: [], voiceSaveOnCommand: true }).allowed,
    ).toBe(false);

    const sensitive = parseVoiceUtterance({
      transcript: 'Ramesh ko 2000 udhar diye',
      referenceToday: REF_TODAY,
    });
    expect(sensitive.status).toBe('ok');
    if (sensitive.status === 'ok') {
      expect(
        evaluateActiveDraftVoiceSave({ drafts: sensitive.drafts, voiceSaveOnCommand: true }).allowed,
      ).toBe(false);
    }
  });

  it('4. setting OFF always shows review screen and saving without command stays opt-in only', () => {
    const defaults = createDefaultAppState();
    expect(defaults.profile.voiceSaveOnCommand).toBe(true);
    expect(defaults.profile.quickVoiceSave).toBe(false);

    // Setting OFF blocks explicit spoken command AND Quick Save opt-in
    const offCmd = evaluateFromTranscript('62 rupaye nashta kiya, Save', {
      voiceSaveOnCommand: false,
      quickVoiceSave: true,
    });
    expect(offCmd.decision.action).toBe('review');

    // No spoken command with quickVoiceSave=false stays on review
    const noCmdDefault = evaluateFromTranscript('62 rupaye nashta kiya', {
      voiceSaveOnCommand: true,
      quickVoiceSave: false,
    });
    expect(noCmdDefault.decision.action).toBe('review');

    // No spoken command with quickVoiceSave=true (opt-in) allows single high-confidence expense
    const noCmdOptIn = evaluateFromTranscript('62 rupaye nashta kiya', {
      voiceSaveOnCommand: true,
      quickVoiceSave: true,
    });
    expect(noCmdOptIn.decision).toEqual({ action: 'direct_save', reason: 'quick_save_opt_in' });

    // Partial profile patch sends ONLY updated_at and voice_save_on_command
    const patch = buildPartialProfilePayload(
      { voiceSaveOnCommand: false },
      '2026-12-23T12:00:00.000Z',
    );
    expect(patch.all).toEqual({
      updated_at: '2026-12-23T12:00:00.000Z',
      voice_save_on_command: false,
    });
    expect(patch.all).not.toHaveProperty('quick_voice_save');
    expect(patch.all).not.toHaveProperty('preferred_language');
  });

  it('5. blocks interim speech, unclear amounts, missing multi-item amounts, questions, and negative commands', () => {
    // Interim speech never saves
    expect(
      evaluateFromTranscript('62 rupaye nashta kiya, Save', { isInterim: true }).decision,
    ).toEqual({ action: 'ignore_interim' });

    // Unclear / hedged / missing amounts
    expect(evaluateFromTranscript('Nashta lagbhag 62 rupaye, Save').decision.action).toBe('review');
    expect(evaluateFromTranscript('Nashta, Save').decision.action).toBe('clarify');
    expect(evaluateFromTranscript('500 rupaye, Save').decision.action).toBe('review');
    expect(evaluateFromTranscript('Nashta 62 ya 70, Save').decision.action).toBe('clarify');
    expect(evaluateFromTranscript('Nashta 62 aur chai, Save').decision.action).toBe('clarify');
    expect(evaluateFromTranscript('Nashta 62 aur, Save').decision.action).toBe('clarify');

    // Negative commands never save and strip negative command phrase from preview description
    for (const phrase of [
      'save mat karo',
      '62 rupaye nashta save mat karo',
      'सेव मत करो',
      'સેવ ન કરો',
      "don't save 500 petrol",
    ]) {
      const res = evaluateFromTranscript(phrase);
      expect(res.command.intent).toBe('negative');
      expect(res.decision.action).toBe('review');
    }
    const negDraft = evaluateFromTranscript('62 nashta save mat karo');
    expect(negDraft.command.cleanedText).toBe('62 nashta');
    expect(negDraft.parseResult.status === 'ok' && negDraft.parseResult.drafts[0]?.description).toBe('Nashta');

    // Questions never save
    for (const phrase of ['entry dikhao', 'Save?', 'Save karun?', 'Aaj kitna kharcha hua?']) {
      const res = evaluateFromTranscript(phrase);
      expect(res.command.intent).toBe('question');
      expect(res.decision.action).toBe('review');
    }
  });

  it('6. blocks ambiguous income/expense, unclear/future dates, and sensitive transaction kinds', () => {
    expect(evaluateFromTranscript('Salary 35000 diya, Save').decision.action).toBe('review');
    expect(evaluateFromTranscript('Petrol 500 aaya, Save').decision.action).toBe('review');

    expect(evaluateFromTranscript('Kal dena hai 500 bijli bill, Save').decision.action).toBe('review');
    expect(evaluateFromTranscript('Tomorrow petrol 500, Save').decision.action).toBe('review');
    expect(evaluateFromTranscript('Aaj kal 500 petrol, Save').decision.action).toBe('review');
    expect(evaluateFromTranscript('32 dec petrol 500, Save').decision.action).toBe('review');

    // Sensitive kinds always stay on confirmation flow even with explicit "Save"
    for (const phrase of [
      'Ramesh ko 2000 udhar diye, Save',
      'Rajesh se 5000 udhar liye, Save',
      'Ramesh ne 500 wapas diye, Save',
      'ATM se 3000 nikale, Save',
      'SBI se HDFC mein 5000 transfer kiye, Save',
      'Har mahine 5 tarikh ko 12000 rent, Save',
    ]) {
      const res = evaluateFromTranscript(phrase);
      expect(res.decision.action).toBe('review');
    }
  });

  it('7. deduplicates repeated final callbacks via stable clientMutationId in syncAddExpense', async () => {
    let expenses: ExpenseEntry[] = [];
    let cloudInsertCount = 0;

    const cloud = {
      insertExpense: async () => {
        cloudInsertCount += 1;
        return { id: `cloud-${cloudInsertCount}`, error: null };
      },
      updateExpense: async () => ({ updated: true, error: null }),
      deleteExpense: async () => ({ deleted: true, error: null }),
    };

    const entry: ExpenseEntry = {
      id: 'offline-1',
      clientMutationId: 'voice-mut-u-7-0',
      description: 'Nashta',
      amount: 62,
      category: 'Food',
      memberLabel: 'Me',
      date: REF_TODAY,
      visibility: 'private',
      isRecurring: false,
      paymentMethod: 'cash',
      transactionType: 'expense',
    };

    const r1 = await syncAddExpense({
      entry,
      userId: 'user-1',
      familyGroupId: null,
      cloud,
      applyState: (updater) => {
        expenses = updater(expenses);
      },
      persistGuest: () => {},
    });
    const r2 = await syncAddExpense({
      entry: { ...entry, id: 'offline-2' },
      userId: 'user-1',
      familyGroupId: null,
      cloud,
      applyState: (updater) => {
        expenses = updater(expenses);
      },
      persistGuest: () => {},
    });

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r2.createdId).toBe(r1.createdId);
    expect(cloudInsertCount).toBe(1);
    expect(expenses).toHaveLength(1);
  });

  it('8. handles mixed batch save, failed save/retry with stable mutation IDs, and full batch Undo', async () => {
    const parsed = parseVoiceUtterance({
      transcript: 'Nashta 62 aur chai 20',
      referenceToday: REF_TODAY,
      idPrefix: 'u-batch',
    });
    expect(parsed.status).toBe('ok');
    if (parsed.status !== 'ok') return;

    const attempts: Array<{ draftId: string; mutId: string }> = [];
    const firstTry = await executeVoiceBatchSave({
      drafts: parsed.drafts,
      handlers: {
        saveDraft: async (draft, mutId) => {
          attempts.push({ draftId: draft.id, mutId });
          if (draft.description === 'Chai') {
            return { ok: false, error: 'Database timeout' };
          }
          return {
            ok: true,
            record: {
              draftId: draft.id,
              clientMutationId: mutId,
              kind: 'expense',
              createdId: 'exp-nashta',
              amount: draft.amount,
              label: draft.description,
              category: draft.category,
            },
          };
        },
      },
    });
    expect(firstTry.savedCount).toBe(1);
    expect(firstTry.failedCount).toBe(1);
    expect(firstTry.itemStates['u-batch-1']?.error).toBe('Database timeout');

    // Retry reuses exact same clientMutationId and skips already-saved Nashta
    const retryAttempts: Array<{ draftId: string; mutId: string }> = [];
    const retryTry = await executeVoiceBatchSave({
      drafts: parsed.drafts,
      previousStates: firstTry.itemStates,
      handlers: {
        saveDraft: async (draft, mutId) => {
          retryAttempts.push({ draftId: draft.id, mutId });
          return {
            ok: true,
            record: {
              draftId: draft.id,
              clientMutationId: mutId,
              kind: 'expense',
              createdId: 'exp-chai',
              amount: draft.amount,
              label: draft.description,
              category: draft.category,
            },
          };
        },
      },
    });
    expect(retryAttempts).toEqual([{ draftId: 'u-batch-1', mutId: 'voice-mut-u-batch-1' }]);
    expect(retryTry.skippedAlreadySavedCount).toBe(1);
    expect(retryTry.savedRecords).toHaveLength(2);

    // Undo reverses every saved item in the batch (including income)
    const mixed: SavedVoiceRecord[] = [
      ...retryTry.savedRecords,
      {
        draftId: 'u-inc-0',
        clientMutationId: 'voice-mut-u-inc-0',
        kind: 'income',
        createdId: 'inc-salary',
        amount: 35000,
        label: 'Salary',
        category: 'Income',
      },
    ];
    const deletedIds: string[] = [];
    const undoRes = await executeVoiceBatchUndo({
      records: mixed,
      deleteRecord: async (rec) => {
        deletedIds.push(`${rec.kind}:${rec.createdId}`);
        return { ok: true };
      },
    });
    expect(undoRes.undoneCount).toBe(3);
    expect(undoRes.failedRecords).toHaveLength(0);
    expect(deletedIds).toEqual(['expense:exp-nashta', 'expense:exp-chai', 'income:inc-salary']);
  });

  it('9. blocks cancel spoken command and drops late speech results after stop/cancel', () => {
    const cancel = evaluateFromTranscript('cancel');
    expect(cancel.command.intent).toBe('cancel');
    expect(cancel.decision.action).toBe('cancel_no_save');

    const guard = new VoiceSessionGuard();
    const tok1 = guard.openSession();
    expect(guard.isActive(tok1)).toBe(true);
    guard.cancelSession();
    expect(guard.isActive(tok1)).toBe(false);

    // Repeated/late callback after reopening still rejected
    const tok2 = guard.openSession();
    expect(guard.isActive(tok1)).toBe(false);
    expect(guard.isActive(tok2)).toBe(true);
  });

  it('10. builds localized spoken confirmation text and guards Web & Android anti-echo/session wiring', () => {
    expect(
      buildSpokenConfirmationText({
        records: [{ amount: 62, label: 'Nashta', category: 'Food', kind: 'expense' }],
        lang: 'en',
        currency: 'INR',
      }),
    ).toContain('62');
    expect(
      buildSpokenConfirmationText({
        records: [
          { amount: 62, label: 'Nashta', category: 'Food', kind: 'expense' },
          { amount: 20, label: 'Chai', category: 'Food', kind: 'expense' },
        ],
        lang: 'hi',
        currency: 'INR',
      }),
    ).toContain('82');

    const sheetSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/voice/VoiceEntrySheet.tsx'),
      'utf8',
    );
    expect(sheetSrc).toContain('stopAndCancelListening');
    expect(sheetSrc).toContain('handledSessionTokenRef');
    expect(sheetSrc).toContain('activeNativeTokenRef');
    expect(sheetSrc).toContain('clientMutationId,');
    expect(sheetSrc).toContain('voiceSaveOnCommand');
    expect(sheetSrc).toContain('speakVoiceConfirmation');
    expect(sheetSrc).toContain('isVoiceConfirmationSpeaking');

    const settingsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/app/SettingsPage.tsx'),
      'utf8',
    );
    expect(settingsSrc).toContain('Voice Entry');
    expect(settingsSrc).toContain('Save on Voice Command');
    expect(settingsSrc).toContain('settings-voice-save-on-command');

    const mainKt = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/in/paisabachao/app/MainActivity.kt'),
      'utf8',
    );
    expect(mainKt).toContain('voiceSessionId');
    expect(mainKt).toContain('speakConfirmationText');
    expect(mainKt).toContain('stopSpeakingInternal()');

    const bridgeKt = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/in/paisabachao/app/PaisaBachaoBridge.kt'),
      'utf8',
    );
    expect(bridgeKt).toContain('fun speakText(');
    expect(bridgeKt).toContain('fun stopSpeaking()');
  });
});
