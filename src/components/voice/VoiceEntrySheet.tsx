import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import {
  parseVoiceUtterance,
  type VoiceTransactionDraft,
} from '@/lib/voiceParser';
import { runVoiceCommand, type VoiceCommandResult } from '@/lib/voiceCommands';
import {
  getNativeVoiceBridge,
  getSpeechLocaleTag,
  getVoiceEngineAvailability,
  isVoiceConfirmationSpeaking,
  openNativeAppDetailsSettings,
  speakVoiceConfirmation,
  stopVoiceConfirmation,
} from '@/lib/voiceSpeech';
import {
  analyzeVoiceSaveCommandWithAlternatives,
  buildSpokenConfirmationText,
  evaluateActiveDraftVoiceSave,
  evaluateDirectSaveEligibility,
  type VoiceCommandAutoCorrection,
  type VoiceCommandSuggestion,
  type VoiceSaveCommandAnalysis,
} from '@/lib/voiceSaveCommand';
import {
  createVoiceBatchId,
  executeVoiceBatchSave,
  executeVoiceBatchUndo,
  VoiceSessionGuard,
  type BatchItemState,
  type SavedVoiceRecord,
} from '@/lib/voiceBatchManager';
import { formatMoneyClean, todayIso, DEFAULT_TIMEZONE } from '@/lib/format';
import { getCategoryLabel, getPaymentMethodLabel, t } from '@/lib/i18n';
import type { LanguageCode, PaymentMethod } from '@/types/domain';

export type VoiceUiState = 'ready' | 'listening' | 'processing' | 'review' | 'saved' | 'error';

interface VoiceEntrySheetProps {
  open: boolean;
  onClose: () => void;
  autoStartListening?: boolean;
  onSaveSpecialDraft?: (draft: VoiceTransactionDraft) => Promise<{ ok: boolean; error?: string; undo?: () => Promise<void> }>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

const COPY: Record<LanguageCode, {
  title: string;
  subtitle: string;
  tapSpeak: string;
  stopListening: string;
  listening: string;
  processing: string;
  reviewTitle: string;
  savedTitle: string;
  errorTitle: string;
  typeFallback: string;
  placeholder: string;
  parseBtn: string;
  save: string;
  saveSelected: string;
  selectAll: string;
  speakAgain: string;
  cancel: string;
  edit: string;
  doneEdit: string;
  confirmDelete: string;
  openExpense: string;
  confirmRequired: string;
  totalPreview: string;
  quickSaveHint: string;
  manualOnlyHint: string;
  nativeHint: string;
  webHint: string;
  privacyNote: string;
}> = {
  en: {
    title: 'Bolkar Entry Karein',
    subtitle: 'Bas boliye, hisaab ho jayega',
    tapSpeak: 'Tap to Speak',
    stopListening: 'Stop Listening',
    listening: 'Listening… speak naturally',
    processing: 'Understanding your entry…',
    reviewTitle: 'Review & Confirm',
    savedTitle: 'Saved successfully!',
    errorTitle: 'Could not complete',
    typeFallback: 'Or type what you spent / earned',
    placeholder: 'e.g. Aaj petrol 500, Chai 20 aur samosa 30',
    parseBtn: 'Check',
    save: 'Save',
    saveSelected: 'Save Selected',
    selectAll: 'Select All',
    speakAgain: 'Speak Again',
    cancel: 'Cancel',
    edit: 'Edit',
    doneEdit: 'Done',
    confirmDelete: 'Confirm Delete',
    openExpense: 'Open in Transactions',
    confirmRequired: 'Please confirm before saving',
    totalPreview: 'Total selected',
    quickSaveHint: 'Quick Save ON (high-confidence single expenses save automatically with Undo)',
    manualOnlyHint: 'Voice mic is unavailable on this browser — type below in EN / HI / HG / GU.',
    nativeHint: 'Using Android speech recognition (on-device preferred, not guaranteed — audio may go to your device speech provider if offline pack is unavailable).',
    webHint: 'Using browser speech recognition (audio may be processed by your browser speech service).',
    privacyNote: 'Mic activates only when tapped. Raw audio is not stored.',
  },
  hi: {
    title: 'बोलकर एंट्री करें',
    subtitle: 'बस बोलिए, हिसाब हो जाएगा',
    tapSpeak: 'बोलने के लिए दबाएं',
    stopListening: 'सुनना बंद करें',
    listening: 'सुन रहे हैं… आराम से बोलिए',
    processing: 'आपकी एंट्री समझ रहे हैं…',
    reviewTitle: 'जांचें और सेव करें',
    savedTitle: 'सेव हो गया!',
    errorTitle: 'समझ नहीं आया',
    typeFallback: 'या यहाँ लिखकर एंट्री करें',
    placeholder: 'जैसे: आज पेट्रोल 500, चाय 20 और समोसा 30',
    parseBtn: 'जांचें',
    save: 'सेव करें',
    saveSelected: 'चुने हुए सेव करें',
    selectAll: 'सभी चुनें',
    speakAgain: 'फिर बोलें',
    cancel: 'रद्द करें',
    edit: 'बदलें',
    doneEdit: 'ठीक है',
    confirmDelete: 'हटाने की पुष्टि करें',
    openExpense: 'लेनदेन में खोलें',
    confirmRequired: 'सेव से पहले पुष्टि जरूरी है',
    totalPreview: 'कुल चुनी राशि',
    quickSaveHint: 'त्वरित सेव चालू है (पक्की एकल एंट्री तुरंत सेव + Undo)',
    manualOnlyHint: 'इस ब्राउज़र में माइक उपलब्ध नहीं है — नीचे लिखकर एंट्री करें।',
    nativeHint: 'Android वॉइस पहचान चालू है (ऑफलाइन प्राथमिकता, गारंटी नहीं — ऑफलाइन पैक न होने पर ऑडियो आपके डिवाइस के स्पीच प्रोवाइडर को जा सकता है)।',
    webHint: 'ब्राउज़र वॉइस पहचान उपयोग हो रही है (ऑडियो आपके ब्राउज़र की स्पीच सेवा को जा सकता है)।',
    privacyNote: 'माइक सिर्फ दबाने पर चलता है। कोई ऑडियो सेव नहीं होता।',
  },
  hg: {
    title: 'Bolkar Entry Karein',
    subtitle: 'Bas boliye, hisaab ho jayega',
    tapSpeak: 'Bolne ke liye tap karein',
    stopListening: 'Sunna band karein',
    listening: 'Sun rahe hain… aaram se boliye',
    processing: 'Entry samajh rahe hain…',
    reviewTitle: 'Check aur Save karein',
    savedTitle: 'Save ho gaya!',
    errorTitle: 'Samajh nahi aaya',
    typeFallback: 'Ya neeche type karke entry karein',
    placeholder: 'Jaise: Aaj petrol 500, Chai 20 aur samosa 30',
    parseBtn: 'Check karein',
    save: 'Save',
    saveSelected: 'Selected Save',
    selectAll: 'Select All',
    speakAgain: 'Phir Bolein',
    cancel: 'Cancel',
    edit: 'Edit',
    doneEdit: 'Done',
    confirmDelete: 'Delete Confirm Karein',
    openExpense: 'Transactions mein kholein',
    confirmRequired: 'Save se pehle confirm karein',
    totalPreview: 'Total selected',
    quickSaveHint: 'Quick Save ON (high-confidence single expense auto-save + Undo)',
    manualOnlyHint: 'Is browser mein mic available nahi hai — neeche type karein.',
    nativeHint: 'Android speech recognition active (on-device preferred, guarantee nahi — offline pack na ho toh audio device speech provider ko ja sakta hai).',
    webHint: 'Browser speech recognition use ho raha hai (audio browser speech service par process ho sakta hai).',
    privacyNote: 'Mic sirf tap par on hota hai. Raw audio save nahi hota.',
  },
  gu: {
    title: 'બોલીને એન્ટ્રી કરો',
    subtitle: 'બસ બોલો, હિસાબ થઈ જશે',
    tapSpeak: 'બોલવા માટે દબાવો',
    stopListening: 'સાંભળવાનું બંધ કરો',
    listening: 'સાંભળી રહ્યા છીએ… આરામથી બોલો',
    processing: 'એન્ટ્રી સમજી રહ્યા છીએ…',
    reviewTitle: 'તપાસો અને સેવ કરો',
    savedTitle: 'સેવ થઈ ગયું!',
    errorTitle: 'સમજાયું નહીં',
    typeFallback: 'અથવા નીચે લખીને એન્ટ્રી કરો',
    placeholder: 'જેમ કે: દૂધના સાઠ રૂપિયા, આજે પેટ્રોલ 500',
    parseBtn: 'તપાસો',
    save: 'સેવ કરો',
    saveSelected: 'પસંદ કરેલ સેવ કરો',
    selectAll: 'બધા પસંદ કરો',
    speakAgain: 'ફરી બોલો',
    cancel: 'રદ કરો',
    edit: 'બદલો',
    doneEdit: 'થઈ ગયું',
    confirmDelete: 'કાઢવાની ખાતરી કરો',
    openExpense: 'વ્યવહારોમાં ખોલો',
    confirmRequired: 'સેવ પહેલાં ખાતરી જરૂરી છે',
    totalPreview: 'કુલ પસંદ કરેલ',
    quickSaveHint: 'ઝડપી સેવ ચાલુ છે (Undo સાથે)',
    manualOnlyHint: 'આ બ્રાઉઝરમાં માઇક ઉપલબ્ધ નથી — નીચે લખો.',
    nativeHint: 'Android વૉઇસ ઓળખ સક્રિય છે (ઓફલાઇન પ્રાથમિકતા, ગેરંટી નથી — ઓફલાઇન પેક ન હોય તો ઓડિયો ઉપકરણની સ્પીચ સેવા પર જઈ શકે છે).',
    webHint: 'બ્રાઉઝર વૉઇસ ઓળખ વપરાય છે (ઓડિયો બ્રાઉઝરની સ્પીચ સેવા પર જઈ શકે છે).',
    privacyNote: 'માઇક ફક્ત દબાવવાથી ચાલુ થાય છે. ઓડિયો સેવ થતો નથી.',
  },
};

const QUICK_EXAMPLES = [
  'Aaj petrol mein 500 rupaye gaye',
  'Chai 20 aur samosa 30',
  'Kal sabji 150 ki li thi',
  'Ramesh ko 2000 udhar diye',
  'ATM se 3000 nikale',
  'Aaj kitna kharcha hua?',
];

export const VoiceEntrySheet: React.FC<VoiceEntrySheetProps> = ({
  open,
  onClose,
  autoStartListening = false,
  onSaveSpecialDraft,
}) => {
  const {
    data,
    addExpense,
    addIncome,
    deleteExpense,
    deleteIncome,
    addUdharEntry,
    recordUdharRepayment,
    deleteUdharEntry,
    addRecurringRule,
    deleteRecurringRule,
    pushToast,
  } = useData();
  const navigate = useNavigate();

  const { brand } = useBranding();
  const lang = data.profile.preferredLanguage;
  const copy = COPY[lang] ?? COPY.en;
  const currency = data.profile.currency;
  const tz = data.profile.timezone || DEFAULT_TIMEZONE;
  const voiceSaveOnCommand = data.profile.voiceSaveOnCommand !== false;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const sessionGuardRef = useRef<VoiceSessionGuard>(new VoiceSessionGuard());
  const handledSessionTokenRef = useRef<number | null>(null);
  const activeNativeTokenRef = useRef<number | null>(null);
  const activeNativeClientIdRef = useRef<string | null>(null);
  const ttsResumeTimerRef = useRef<number | null>(null);
  const savingRef = useRef<boolean>(false);
  const undoingRef = useRef<boolean>(false);
  const lastSavedBatchIdRef = useRef<string | null>(null);

  const [uiState, setUiState] = useState<VoiceUiState>('ready');
  const [nativeVoicePhase, setNativeVoicePhase] = useState<string>('');
  const [micPermanentlyDenied, setMicPermanentlyDenied] = useState<boolean>(false);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [drafts, setDrafts] = useState<VoiceTransactionDraft[]>([]);
  const [batchStates, setBatchStates] = useState<Record<string, BatchItemState>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [commandResult, setCommandResult] = useState<Extract<VoiceCommandResult, { matched: true }> | null>(null);
  const [savedSummary, setSavedSummary] = useState('');
  const [autoCorrectedNote, setAutoCorrectedNote] = useState('');
  const [suggestedCmd, setSuggestedCmd] = useState<VoiceCommandSuggestion | null>(null);
  const [lastSavedRecords, setLastSavedRecords] = useState<SavedVoiceRecord[]>([]);
  const [undoing, setUndoing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const draftsRef = useRef<VoiceTransactionDraft[]>(drafts);
  draftsRef.current = drafts;
  const selectedIdsRef = useRef<Set<string>>(selectedIds);
  selectedIdsRef.current = selectedIds;
  const batchStatesRef = useRef<Record<string, BatchItemState>>(batchStates);
  batchStatesRef.current = batchStates;

  const localizedVoiceErr = useCallback(
    (code: 'denied' | 'no_speech' | 'start_fail' | 'other', raw?: string): string => {
      if (code === 'denied') {
        return lang === 'hi'
          ? 'माइक की अनुमति नहीं मिली। अनुमति दें या नीचे लिखकर एंट्री करें।'
          : lang === 'gu'
            ? 'માઇકની પરવાનગી નથી મળી. પરવાનગી આપો અથવા નીચે લખીને એન્ટ્રી કરો.'
            : lang === 'hg'
              ? 'Mic permission deny hui. Permission allow karein ya neeche type karke entry karein.'
              : 'Microphone permission denied. Allow mic access or type your entry below.';
      }
      if (code === 'no_speech') {
        return lang === 'hi'
          ? 'आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें या नीचे लिखें।'
          : lang === 'gu'
            ? 'અવાજ સંભળાયો નહીં. ફરી બોલો અથવા નીચે લખો.'
            : lang === 'hg'
              ? 'Awaaz detect nahi hui. Phir bolein ya neeche type karein.'
              : 'No speech detected. Tap and speak clearly or type below.';
      }
      if (code === 'start_fail') {
        return lang === 'hi'
          ? 'वॉइस सेवा शुरू नहीं हो सकी। नीचे लिखकर एंट्री करें।'
          : lang === 'gu'
            ? 'વૉઇસ સેવા શરૂ થઈ શકી નહીં. નીચે લખો.'
            : lang === 'hg'
              ? 'Voice recognition start nahi hua. Neeche type karein.'
              : 'Could not start speech recognition. Please type below instead.';
      }
      return lang === 'hi'
        ? `वॉइस त्रुटि${raw ? ` (${raw})` : ''}। नीचे लिखकर एंट्री करें।`
        : lang === 'gu'
          ? `વૉઇસ ભૂલ${raw ? ` (${raw})` : ''}. નીચે લખો.`
          : lang === 'hg'
            ? `Voice error${raw ? ` (${raw})` : ''}. Neeche type karke entry karein.`
            : `Voice input error${raw ? ` (${raw})` : ''}. You can type below instead.`;
    },
    [lang],
  );

  const engineKind = useMemo(() => getVoiceEngineAvailability(), [open]);

  const stopAnyRecognition = useCallback(() => {
    if (ttsResumeTimerRef.current !== null) {
      window.clearTimeout(ttsResumeTimerRef.current);
      ttsResumeTimerRef.current = null;
    }
    const activeRec = recognitionRef.current;
    recognitionRef.current = null;
    if (activeRec) {
      try {
        activeRec.onresult = null;
        activeRec.onerror = null;
        activeRec.onend = null;
        if (typeof activeRec.abort === 'function') {
          activeRec.abort();
        } else {
          activeRec.stop();
        }
      } catch {
        // ignore stop/abort errors
      }
    }
    try {
      getNativeVoiceBridge()?.stopVoiceRecognition?.();
    } catch {
      // ignore native stop errors
    }
    stopVoiceConfirmation();
  }, []);

  const stopAndCancelListening = useCallback(() => {
    // Invalidate current listening token BEFORE stopping so late speech callbacks NEVER save
    activeNativeTokenRef.current = null;
    activeNativeClientIdRef.current = null;
    setNativeVoicePhase('');
    sessionGuardRef.current.cancelSession();
    stopAnyRecognition();
    setInterimText('');
    setUiState((prev) =>
      prev === 'listening' || prev === 'processing'
        ? draftsRef.current.length > 0
          ? 'review'
          : 'ready'
        : prev,
    );
  }, [stopAnyRecognition]);

  const hasDirtyDraft = uiState !== 'saved' && (Boolean(transcript.trim()) || drafts.length > 0);

  const handleDiscardAndClose = useCallback(() => {
    setConfirmDiscardOpen(false);
    // Invalidate active session token so late speech callbacks NEVER preview or trigger Quick Save
    activeNativeTokenRef.current = null;
    activeNativeClientIdRef.current = null;
    setNativeVoicePhase('');
    sessionGuardRef.current.cancelSession();
    stopAnyRecognition();
    onClose();
  }, [onClose, stopAnyRecognition]);

  const handleClose = useCallback(() => {
    if (hasDirtyDraft) {
      setConfirmDiscardOpen(true);
      return;
    }
    handleDiscardAndClose();
  }, [handleDiscardAndClose, hasDirtyDraft]);

  const { maxHeightPx } = useAccessibleDialog({
    open,
    dialogRef,
    focusContainerFirst: true,
    onClose: handleClose,
  });

  const categoryOptions = useMemo(() => {
    const names = data.categories.map((c) => c.name);
    for (const fallback of ['Food', 'Grocery', 'Fuel', 'Electricity', 'Medicine', 'Travel', 'Mobile', 'Education', 'Rent', 'Shopping', 'Entertainment', 'Salary', 'Udhar', 'Transfer', 'Other']) {
      if (!names.includes(fallback)) names.push(fallback);
    }
    return names;
  }, [data.categories]);

  const triggerUndoWithRetry = useCallback(
    (recordsToUndo: SavedVoiceRecord[]) => {
      const undoable = recordsToUndo.filter((r) => !r.wasDeduplicated);
      if (undoable.length === 0 || undoingRef.current) {
        if (recordsToUndo.length > 0 && undoable.length === 0) {
          pushToast('Nothing new from this voice batch to undo.', 'info');
        }
        return;
      }
      const targetBatchId = undoable[0]?.batchId ?? null;
      undoingRef.current = true;
      setUndoing(true);
      void (async () => {
        const res = await executeVoiceBatchUndo({
          records: undoable,
          deleteRecord: async (rec) => {
            if (rec.kind === 'income') return deleteIncome(rec.createdId);
            if (rec.kind === 'udhar') return deleteUdharEntry(rec.createdId);
            if (rec.kind === 'recurring') return deleteRecurringRule(rec.createdId);
            if (rec.kind === 'udhar_repayment' && rec.previousUdharId) {
              return {
                ok: false,
                error: 'Partial Udhar repayment must be adjusted manually inside Udhar Khata.',
              };
            }
            return deleteExpense(rec.createdId);
          },
        });
        undoingRef.current = false;
        setUndoing(false);
        const isCurrentBatch =
          !targetBatchId ||
          lastSavedBatchIdRef.current === null ||
          lastSavedBatchIdRef.current === targetBatchId;
        if (res.failedRecords.length === 0) {
          if (isCurrentBatch) {
            lastSavedBatchIdRef.current = null;
            setLastSavedRecords([]);
            setSavedSummary('');
            setAutoCorrectedNote('');
            setSuggestedCmd(null);
            setUiState('ready');
          }
          pushToast(`Undo complete — reversed ${res.undoneCount} entry(s).`, 'info');
        } else {
          if (isCurrentBatch) {
            setLastSavedRecords(res.failedRecords);
          }
          pushToast(
            `Undid ${res.undoneCount}, failed ${res.failedRecords.length}: ${res.errors.join('; ')}`,
            'error',
            {
              label: 'Retry Undo',
              onClick: () => triggerUndoWithRetry(res.failedRecords),
            },
          );
        }
      })();
    },
    [deleteExpense, deleteIncome, deleteRecurringRule, deleteUdharEntry, pushToast],
  );

  const formatAutoCorrectionNote = useCallback(
    (corr?: VoiceCommandAutoCorrection): string => {
      if (!corr) return '';
      if (lang === 'hi') return `ऑटो-करेक्ट: "${corr.heard}" → "${corr.correctedTo}"`;
      if (lang === 'gu') return `ઓટો-કરેક્ટ: "${corr.heard}" → "${corr.correctedTo}"`;
      if (lang === 'hg') return `Auto-correct: "${corr.heard}" → "${corr.correctedTo}"`;
      return `Auto-corrected: "${corr.heard}" → "${corr.correctedTo}"`;
    },
    [lang],
  );

  const saveDraftList = useCallback(
    async (
      items: VoiceTransactionDraft[],
      prevStatesOverride?: Record<string, BatchItemState>,
      opts?: { autoCorrectionNote?: string },
    ) => {
      if (items.length === 0 || savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      setErrorMsg('');
      setNoticeMsg('');
      setSuggestedCmd(null);
      setAutoCorrectedNote(opts?.autoCorrectionNote ?? '');

      const prevStates = prevStatesOverride ?? batchStatesRef.current;
      const batchId =
        items.find((d) => d.batchId)?.batchId ||
        Object.values(prevStates).find((s) => s.batchId)?.batchId ||
        createVoiceBatchId();

      const result = await executeVoiceBatchSave({
        drafts: items,
        batchId,
        previousStates: prevStates,
        handlers: {
          saveDraft: async (draft, clientMutationId) => {
            const itemBatchId = draft.batchId || batchId;
            if (
              draft.kind === 'loan_given' ||
              draft.kind === 'loan_received' ||
              draft.kind === 'loan_repayment' ||
              draft.kind === 'recurring'
            ) {
              if (onSaveSpecialDraft) {
                const special = await onSaveSpecialDraft(draft);
                if (!special.ok) return { ok: false, error: special.error };
                return {
                  ok: true,
                  record: {
                    draftId: draft.id,
                    batchId: itemBatchId,
                    clientMutationId,
                    kind: draft.kind === 'recurring' ? 'recurring' : 'udhar',
                    createdId: draft.id,
                    amount: draft.amount,
                    label: draft.description,
                    category: draft.category,
                  },
                };
              }
              if (draft.kind === 'loan_given' || draft.kind === 'loan_received') {
                const res = await addUdharEntry({
                  personName: draft.personName || draft.description,
                  direction: draft.kind === 'loan_given' ? 'given' : 'received',
                  principalAmount: draft.amount,
                  entryDate: draft.date,
                  accountId: draft.accountId ?? null,
                  paymentMethod: draft.paymentMethod,
                  notes: draft.notes || 'Voice entry',
                  clientMutationId,
                });
                if (!res.ok || !res.createdId) {
                  return { ok: false, error: res.error || 'Could not save Udhar entry.' };
                }
                return {
                  ok: true,
                  record: {
                    draftId: draft.id,
                    batchId: itemBatchId,
                    clientMutationId,
                    kind: 'udhar',
                    createdId: res.createdId,
                    amount: draft.amount,
                    label: draft.description,
                    category: draft.category,
                    savedOffline: Boolean(res.savedOffline),
                    wasDeduplicated: Boolean(res.deduplicated),
                  },
                };
              }
              if (draft.kind === 'loan_repayment') {
                if (draft.matchedUdharId) {
                  const res = await recordUdharRepayment(
                    draft.matchedUdharId,
                    draft.amount,
                    draft.notes || 'Voice repayment',
                    draft.date,
                    {
                      accountId: draft.accountId ?? null,
                      paymentMethod: draft.paymentMethod,
                      clientMutationId,
                    },
                  );
                  if (!res.ok) return { ok: false, error: res.error || 'Could not record repayment.' };
                  return {
                    ok: true,
                    record: {
                      draftId: draft.id,
                      batchId: itemBatchId,
                      clientMutationId,
                      kind: 'udhar_repayment',
                      createdId: res.createdId || draft.matchedUdharId,
                      previousUdharId: draft.matchedUdharId,
                      amount: draft.amount,
                      label: draft.description,
                      category: draft.category,
                      savedOffline: Boolean(res.savedOffline),
                      wasDeduplicated: Boolean(res.deduplicated),
                    },
                  };
                }
                const res = await addExpense({
                  date: draft.date,
                  category: 'Udhar',
                  description: draft.description,
                  amount: draft.amount,
                  paymentMethod: draft.paymentMethod,
                  memberLabel: data.profile.name || 'Self',
                  visibility: 'private',
                  isRecurring: false,
                  transactionType: 'loan_repayment',
                  personName: draft.personName,
                  entrySource: 'voice',
                  notes: draft.notes,
                  clientMutationId,
                });
                if (!res.ok || !res.createdId) {
                  return { ok: false, error: res.error || 'Could not save repayment.' };
                }
                return {
                  ok: true,
                  record: {
                    draftId: draft.id,
                    batchId: itemBatchId,
                    clientMutationId,
                    kind: 'expense',
                    createdId: res.createdId,
                    amount: draft.amount,
                    label: draft.description,
                    category: 'Udhar',
                    savedOffline: Boolean(res.savedOffline),
                    wasDeduplicated: Boolean(res.deduplicated),
                  },
                };
              }
              if (draft.kind === 'recurring') {
                const res = await addRecurringRule({
                  description: draft.description,
                  amount: draft.amount,
                  category: draft.category || 'Other',
                  transactionType: 'expense',
                  paymentMethod: draft.paymentMethod,
                  accountId: draft.accountId ?? null,
                  frequency: draft.recurrenceFrequency ?? 'monthly',
                  dayOfMonth: draft.recurrenceDayOfMonth ?? null,
                  nextDueDate: draft.date,
                  active: true,
                  notes: 'Added via Voice Entry',
                  clientMutationId,
                });
                if (!res.ok || !res.createdId) {
                  return { ok: false, error: res.error || 'Could not save recurring rule.' };
                }
                return {
                  ok: true,
                  record: {
                    draftId: draft.id,
                    batchId: itemBatchId,
                    clientMutationId,
                    kind: 'recurring',
                    createdId: res.createdId,
                    amount: draft.amount,
                    label: draft.description,
                    category: draft.category,
                    savedOffline: Boolean(res.savedOffline),
                    wasDeduplicated: Boolean(res.deduplicated),
                  },
                };
              }
            }

            if (draft.kind === 'income') {
              const res = await addIncome({
                source: draft.description || 'Salary',
                amount: draft.amount,
                frequency: 'one-time',
                receivedDate: draft.date,
                paymentMethod: draft.paymentMethod,
                notes: `Voice entry${draft.notes ? `: ${draft.notes}` : ''}`,
                clientMutationId,
              });
              if (!res.ok || !res.createdId) {
                return { ok: false, error: res.error || 'Could not save income.' };
              }
              return {
                ok: true,
                record: {
                  draftId: draft.id,
                  batchId: itemBatchId,
                  clientMutationId,
                  kind: 'income',
                  createdId: res.createdId,
                  amount: draft.amount,
                  label: draft.description || 'Salary',
                  category: 'Income',
                  savedOffline: Boolean(res.savedOffline),
                  wasDeduplicated: Boolean(res.deduplicated),
                },
              };
            }

            const txType = draft.kind === 'transfer' ? 'transfer' : 'expense';
            const res = await addExpense({
              date: draft.date,
              category: draft.category || 'Other',
              description: draft.description || draft.category,
              amount: draft.amount,
              paymentMethod: draft.paymentMethod,
              memberLabel: data.profile.name || 'Self',
              visibility: 'private',
              isRecurring: false,
              recurrenceInterval: null,
              notes: [
                draft.notes,
                draft.personName ? `Person: ${draft.personName}` : '',
                draft.accountHint && draft.toAccountHint
                  ? `${draft.accountHint} → ${draft.toAccountHint}`
                  : '',
              ]
                .filter(Boolean)
                .join(' • '),
              transactionType: txType,
              accountId: draft.accountId ?? null,
              toAccountId: draft.toAccountId ?? null,
              merchant: draft.merchant ?? undefined,
              personName: draft.personName ?? undefined,
              entrySource: 'voice',
              confidenceScore: draft.confidence,
              udharEntryId: draft.matchedUdharId ?? null,
              time: draft.time ?? undefined,
              clientMutationId,
            });
            if (!res.ok || !res.createdId) {
              return { ok: false, error: res.error || 'Could not save entry.' };
            }
            return {
              ok: true,
              record: {
                draftId: draft.id,
                batchId: itemBatchId,
                clientMutationId,
                kind: 'expense',
                createdId: res.createdId,
                amount: draft.amount,
                label: draft.description || draft.category,
                category: draft.category || 'Other',
                savedOffline: Boolean(res.savedOffline),
                wasDeduplicated: Boolean(res.deduplicated),
              },
            };
          },
        },
      });

      setBatchStates(result.itemStates);
      savingRef.current = false;
      setSaving(false);

      const undoableRecords = result.savedRecords.filter((r) => !r.wasDeduplicated);

      if (result.failedCount > 0) {
        // Keep failed draft(s) in Review with actual error status so Retry uses the same clientMutationId
        setDrafts((prev) => (prev.length > 0 ? prev : items));
        const failedNames = result.failedDrafts.map((d) => d.description).join(', ');
        const firstErr = result.itemStates[result.failedDrafts[0]!.id]?.error;
        setErrorMsg(
          `Saved ${result.savedCount} entry(s); ${result.failedCount} failed (${failedNames})${firstErr ? `: ${firstErr}` : ''}. Tap Save Selected or say "Save" to retry ONLY unsaved items.`,
        );
        setUiState('review');
        // Keep ONLY failed items selected so Retry never touches already-saved items
        setSelectedIds(new Set(result.failedDrafts.map((d) => d.id)));
        if (undoableRecords.length > 0) {
          lastSavedBatchIdRef.current = result.batchId;
          setLastSavedRecords(undoableRecords);
          pushToast(
            `Partially saved ${undoableRecords.length} entry(s). Retry remaining ${result.failedCount}.`,
            'error',
            {
              label: 'Undo saved',
              onClick: () => triggerUndoWithRetry(undoableRecords),
            },
          );
        }
        return;
      }

      const totalSaved =
        result.savedRecords.reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
      const offlineCount = result.savedRecords.filter((r) => r.savedOffline).length;
      const offlineNote = offlineCount > 0 ? ' • Saved offline, waiting for internet' : '';
      const summary =
        result.savedRecords.length === 1
          ? `${formatMoneyClean(totalSaved, currency)} • ${result.savedRecords[0]!.label} (${result.savedRecords[0]!.category || 'Other'})${offlineNote}`
          : `${result.savedRecords.length} entries • ${formatMoneyClean(totalSaved, currency)} (${result.savedRecords.map((r) => r.label).join(', ')})${offlineNote}`;

      setSavedSummary(summary);
      lastSavedBatchIdRef.current = result.batchId;
      setLastSavedRecords(undoableRecords);
      setUiState('saved');
      setDrafts([]);
      setSelectedIds(new Set());
      setBatchStates({});

      const autoSuffix = opts?.autoCorrectionNote ? ` • ${opts.autoCorrectionNote}` : '';
      // Keep a single accessible Undo action inside the saved sheet state (avoid duplicate toast Undo).
      pushToast(`${copy.savedTitle} ${summary}${autoSuffix}`, 'success');

      // Optional brief spoken confirmation (never while mic is listening)
      if (data.profile.voiceGuidance && result.savedRecords.length > 0) {
        stopAnyRecognition();
        const spoken = buildSpokenConfirmationText({
          records: result.savedRecords,
          lang,
          currency,
        });
        void speakVoiceConfirmation(spoken, lang);
      }
    },
    [
      addExpense,
      addIncome,
      addRecurringRule,
      addUdharEntry,
      copy.savedTitle,
      currency,
      data.profile.name,
      data.profile.voiceGuidance,
      lang,
      onSaveSpecialDraft,
      pushToast,
      recordUdharRepayment,
      stopAnyRecognition,
      triggerUndoWithRetry,
    ],
  );

  const processTranscript = useCallback(
    async (
      rawText: string,
      opts?: {
        sessionToken?: number;
        alternatives?: string[];
        forcedCommand?: VoiceSaveCommandAnalysis;
      },
    ) => {
      const cleaned = rawText.trim();
      if (!cleaned && !opts?.forcedCommand) {
        setErrorMsg('Please speak or type an entry first.');
        setUiState('error');
        return;
      }

      setUiState('processing');
      setErrorMsg('');
      setNoticeMsg('');
      setAutoCorrectedNote('');
      setSuggestedCmd(null);
      setCommandResult(null);

      // 0. Analyze explicit or smart auto-corrected save / negative / cancel / question commands FIRST
      const cmdAnalysis =
        opts?.forcedCommand ?? analyzeVoiceSaveCommandWithAlternatives(cleaned, opts?.alternatives);
      const correctionNote = formatAutoCorrectionNote(cmdAnalysis.autoCorrection);

      if (cmdAnalysis.intent === 'cancel') {
        stopAnyRecognition();
        setNoticeMsg('Cancelled — nothing was saved.');
        setUiState(draftsRef.current.length > 0 ? 'review' : 'ready');
        return;
      }

      // 0b. Standalone "Save" / "Save karo" / auto-corrected "sev" commits the active draft if safe
      if (cmdAnalysis.isStandaloneCommand && cmdAnalysis.intent === 'save') {
        const currentDrafts = draftsRef.current;
        const currentSelected = selectedIdsRef.current;
        const currentBatch = batchStatesRef.current;
        const activeUnsaved = currentDrafts.filter(
          (d) => currentSelected.has(d.id) && currentBatch[d.id]?.status !== 'saved',
        );
        const check = evaluateActiveDraftVoiceSave({
          drafts: activeUnsaved,
          voiceSaveOnCommand,
        });
        if (!check.allowed) {
          setNoticeMsg(
            correctionNote
              ? `${correctionNote} — ${check.reason || 'Please tap Save to confirm.'}`
              : check.reason || 'Please tap Save to confirm.',
          );
          setUiState(currentDrafts.length > 0 ? 'review' : 'error');
          if (currentDrafts.length === 0) {
            setErrorMsg(check.reason || 'No active voice draft to save.');
          }
          return;
        }
        await saveDraftList(
          activeUnsaved,
          currentBatch,
          correctionNote ? { autoCorrectionNote: correctionNote } : undefined,
        );
        return;
      }

      // 0c. Negative command ("save mat karo") never saves
      if (cmdAnalysis.intent === 'negative') {
        const notice = 'Save skipped as requested — review and tap Save manually if needed.';
        setNoticeMsg(notice);
        if (draftsRef.current.length > 0) {
          setUiState('review');
          return;
        }
        if (!cmdAnalysis.cleanedText || cmdAnalysis.isStandaloneCommand) {
          setUiState('ready');
          return;
        }
        const negParse = parseVoiceUtterance({
          transcript: cmdAnalysis.cleanedText,
          referenceToday: todayIso(tz),
          accounts: data.accounts,
          udharEntries: data.udharEntries,
          merchantCategoryRules: data.merchantCategoryRules,
          idPrefix: createVoiceBatchId(),
        });
        if (negParse.status === 'ok' && negParse.drafts.length > 0) {
          setDrafts(negParse.drafts);
          setSelectedIds(new Set(negParse.drafts.map((d) => d.id)));
          setBatchStates({});
          lastSavedBatchIdRef.current = null;
          setLastSavedRecords([]);
          setEditingId(null);
          setUiState('review');
          return;
        }
        setUiState('ready');
        return;
      }

      // 1. Check natural language questions & commands first
      const cmd = runVoiceCommand(cleaned, data, todayIso(tz));
      if (cmd.matched) {
        setCommandResult(cmd);
        setDrafts([]);
        setBatchStates({});
        setUiState('review');
        return;
      }

      if (cmdAnalysis.intent === 'question') {
        setNoticeMsg('Questions never save automatically. Say an expense with amount and "Save" to record.');
        setDrafts([]);
        setUiState('ready');
        return;
      }

      // 2. Parse transaction(s) from text WITHOUT the spoken command words
      const textForParser = cmdAnalysis.cleanedText || cleaned;
      const parsed = parseVoiceUtterance({
        transcript: textForParser,
        referenceToday: todayIso(tz),
        accounts: data.accounts,
        udharEntries: data.udharEntries,
        merchantCategoryRules: data.merchantCategoryRules,
        idPrefix: createVoiceBatchId(),
      });

      if (parsed.status === 'empty') {
        setErrorMsg('Could not detect any text. Please try again.');
        setUiState('error');
        return;
      }

      if (parsed.status === 'correction') {
        if (draftsRef.current.length > 0) {
          setDrafts((prev) =>
            prev.map((d, idx) =>
              (parsed.oldAmount !== null && Math.abs(d.amount - parsed.oldAmount) < 0.01) ||
              (parsed.oldAmount === null && idx === 0)
                ? { ...d, amount: parsed.newAmount }
                : d,
            ),
          );
          setUiState('review');
          pushToast(`Updated amount to ${formatMoneyClean(parsed.newAmount, currency)}`, 'info');
          return;
        }
        setErrorMsg(
          `Detected amount correction (${formatMoneyClean(parsed.newAmount, currency)}), but there is no active draft. Please say the full entry first.`,
        );
        setUiState('error');
        return;
      }

      if (parsed.status === 'needs_clarification') {
        setErrorMsg(parsed.prompt);
        setUiState('error');
        return;
      }

      // 3. Fail-closed direct-save check (command-based default ON, Quick Save opt-in only)
      const decision = evaluateDirectSaveEligibility({
        command: cmdAnalysis,
        parseResult: parsed,
        rawText: cleaned,
        voiceSaveOnCommand,
        quickVoiceSave: Boolean(data.profile.quickVoiceSave),
        isInterim: false,
      });

      if (decision.action === 'direct_save') {
        setDrafts(parsed.drafts);
        setSelectedIds(new Set(parsed.drafts.map((d) => d.id)));
        setBatchStates({});
        setEditingId(null);
        await saveDraftList(
          parsed.drafts,
          {},
          correctionNote ? { autoCorrectionNote: correctionNote } : undefined,
        );
        return;
      }

      setDrafts(parsed.drafts);
      setSelectedIds(new Set(parsed.drafts.map((d) => d.id)));
      setBatchStates({});
      lastSavedBatchIdRef.current = null;
      setLastSavedRecords([]);
      setEditingId(null);
      if (cmdAnalysis.suggestedCorrection) {
        setSuggestedCmd(cmdAnalysis.suggestedCorrection);
      }
      if ((cmdAnalysis.intent === 'save' || cmdAnalysis.reviewReason) && decision.action === 'review') {
        setNoticeMsg(
          correctionNote ? `${correctionNote} — ${decision.reason}` : decision.reason,
        );
      }
      setUiState('review');
    },
    [
      currency,
      data,
      formatAutoCorrectionNote,
      pushToast,
      saveDraftList,
      stopAnyRecognition,
      tz,
      voiceSaveOnCommand,
    ],
  );

  // Listen for native Android SpeechRecognizer live state + final result events (session-guarded & deduped!)
  useEffect(() => {
    if (!open) return;
    const onNativeState = (ev: Event) => {
      const tok = activeNativeTokenRef.current;
      if (tok === null || !sessionGuardRef.current.isActive(tok)) return;
      const detail = (
        ev as CustomEvent<{
          state?: string;
          partial?: string;
          clientSessionId?: string;
        }>
      ).detail;
      if (!detail) return;
      if (
        detail.clientSessionId &&
        activeNativeClientIdRef.current &&
        detail.clientSessionId !== activeNativeClientIdRef.current
      ) {
        return;
      }
      if (detail.state === 'partial' && detail.partial) {
        setInterimText(detail.partial);
        setNativeVoicePhase('speaking');
        setUiState('listening');
        return;
      }
      if (detail.state) {
        setNativeVoicePhase(detail.state);
        if (detail.state === 'processing') {
          setUiState('processing');
        } else if (
          detail.state === 'initializing' ||
          detail.state === 'requesting_permission' ||
          detail.state === 'ready' ||
          detail.state === 'speaking' ||
          detail.state === 'retrying_online'
        ) {
          setUiState('listening');
        }
      }
    };

    const onNativeResult = (ev: Event) => {
      const tok = activeNativeTokenRef.current;
      if (tok === null || !sessionGuardRef.current.isActive(tok)) return;
      if (handledSessionTokenRef.current === tok) return;
      const detail = (
        ev as CustomEvent<{
          ok?: boolean;
          transcript?: string;
          alternatives?: string[];
          error?: string;
          errorCode?: number;
          errorCodeName?: string;
          permanentlyDenied?: boolean;
          clientSessionId?: string;
        }>
      ).detail;
      if (!detail) return;
      if (
        detail.clientSessionId &&
        activeNativeClientIdRef.current &&
        detail.clientSessionId !== activeNativeClientIdRef.current
      ) {
        return;
      }
      activeNativeTokenRef.current = null;
      activeNativeClientIdRef.current = null;
      setNativeVoicePhase('');
      handledSessionTokenRef.current = tok;
      if (detail.ok && detail.transcript) {
        setMicPermanentlyDenied(false);
        setTranscript(detail.transcript);
        setInterimText('');
        const alts = Array.isArray(detail.alternatives)
          ? detail.alternatives.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          : undefined;
        void processTranscript(detail.transcript, { sessionToken: tok, alternatives: alts });
      } else {
        setInterimText('');
        setMicPermanentlyDenied(Boolean(detail.permanentlyDenied));
        const isCancelled = detail.errorCodeName === 'PERMISSION_CANCELLED';
        const isTempDenied = detail.errorCodeName === 'PERMISSION_DENIED_TEMPORARY';
        const isPermErr =
          detail.errorCodeName === 'PERMISSION_PERMANENTLY_DENIED' ||
          detail.errorCodeName === 'ERROR_INSUFFICIENT_PERMISSIONS' ||
          isTempDenied ||
          Boolean(detail.error && /permission.*denied/i.test(detail.error));
        const isNoSpeech =
          detail.errorCodeName === 'ERROR_NO_MATCH' ||
          detail.errorCodeName === 'ERROR_SPEECH_TIMEOUT' ||
          Boolean(detail.error && /no speech/i.test(detail.error));
        const errSuffix =
          typeof detail.errorCode === 'number' && detail.errorCode > 0 && !isCancelled
            ? ` (Error ${detail.errorCode})`
            : '';
        const cancelledMsg =
          lang === 'hi'
            ? 'माइक अनुमति रद्द की गई। फिर कोशिश करें या नीचे लिखकर एंट्री करें।'
            : lang === 'gu'
              ? 'માઇક પરવાનગી રદ થઈ. ફરી પ્રયાસ કરો અથવા નીચે લખો.'
              : lang === 'hg'
                ? 'Mic permission cancel hui. Retry karein ya neeche type karke entry karein.'
                : 'Microphone permission prompt was cancelled. Tap Retry to allow mic access, or type below.';
        setErrorMsg(
          detail.permanentlyDenied
            ? detail.error || localizedVoiceErr('denied')
            : isCancelled
              ? cancelledMsg
              : isPermErr
                ? `${localizedVoiceErr('denied')}${errSuffix}`
                : isNoSpeech
                  ? `${localizedVoiceErr('no_speech')}${errSuffix}`
                  : detail.error || localizedVoiceErr('start_fail'),
        );
        setUiState('error');
      }
    };
    window.addEventListener('paisabachao-android-voice-state', onNativeState);
    window.addEventListener('paisabachao-android-voice-result', onNativeResult);
    return () => {
      window.removeEventListener('paisabachao-android-voice-state', onNativeState);
      window.removeEventListener('paisabachao-android-voice-result', onNativeResult);
    };
  }, [localizedVoiceErr, open, processTranscript]);

  const startListening = useCallback(() => {
    if (savingRef.current) return;
    const wasSpeaking = isVoiceConfirmationSpeaking();
    const hadWebRec = Boolean(recognitionRef.current);
    const nativeBridge = getNativeVoiceBridge();
    const useNative =
      nativeBridge &&
      (typeof nativeBridge.isNativeVoiceAvailable !== 'function' ||
        nativeBridge.isNativeVoiceAvailable());

    // Stop any existing Web Speech / TTS cleanly; for native restarts, let MainActivity serialize
    // teardown + start internally without a racing cross-thread stop()+start() pair!
    if (ttsResumeTimerRef.current !== null) {
      window.clearTimeout(ttsResumeTimerRef.current);
      ttsResumeTimerRef.current = null;
    }
    if (hadWebRec || !useNative) {
      stopAnyRecognition();
    } else if (wasSpeaking) {
      stopVoiceConfirmation();
    }

    setErrorMsg('');
    setNoticeMsg('');
    setAutoCorrectedNote('');
    setSuggestedCmd(null);
    setInterimText('');
    setCommandResult(null);
    setMicPermanentlyDenied(false);
    setNativeVoicePhase('');
    const activeToken = sessionGuardRef.current.openSession();
    activeNativeTokenRef.current = null;
    activeNativeClientIdRef.current = null;

    const begin = () => {
      if (!sessionGuardRef.current.isActive(activeToken)) return;

      const locale = getSpeechLocaleTag(lang);
      if (useNative && nativeBridge) {
        const clientSessionId = `pb-voice-${activeToken}-${Date.now()}`;
        activeNativeTokenRef.current = activeToken;
        activeNativeClientIdRef.current = clientSessionId;
        setNativeVoicePhase('initializing');
        setUiState('listening');
        try {
          const started =
            typeof nativeBridge.startVoiceRecognitionSession === 'function'
              ? nativeBridge.startVoiceRecognitionSession(locale, clientSessionId)
              : nativeBridge.startVoiceRecognition?.(locale);
          if (!started && sessionGuardRef.current.isActive(activeToken)) {
            activeNativeTokenRef.current = null;
            activeNativeClientIdRef.current = null;
            setNativeVoicePhase('');
            setErrorMsg(localizedVoiceErr('start_fail'));
            setUiState('error');
          }
        } catch {
          if (sessionGuardRef.current.isActive(activeToken)) {
            activeNativeTokenRef.current = null;
            activeNativeClientIdRef.current = null;
            setNativeVoicePhase('');
            setErrorMsg(localizedVoiceErr('denied'));
            setUiState('error');
          }
        }
        return;
      }

      const w = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Ctor) {
        setErrorMsg(copy.manualOnlyHint);
        setUiState('error');
        return;
      }

      try {
        const rec = new Ctor();
        rec.lang = locale;
        rec.interimResults = true;
        rec.maxAlternatives = 5;
        rec.continuous = false;
        let latestFinal = '';
        let latestFinalAlternatives: string[] = [];

        rec.onresult = (ev) => {
          if (!sessionGuardRef.current.isActive(activeToken)) return;
          let interim = '';
          let finalTxt = '';
          const finalSegments: SpeechRecognitionResultLike[] = [];
          for (let i = 0; i < ev.results.length; i += 1) {
            const item = ev.results[i];
            if (!item) continue;
            const piece = item[0]?.transcript || '';
            if (item.isFinal) {
              finalTxt += `${piece} `;
              finalSegments.push(item);
            } else {
              interim += piece;
            }
          }
          if (finalTxt.trim()) {
            latestFinal = finalTxt.trim();
            const altSet = new Set<string>();
            for (let rank = 0; rank < 5; rank += 1) {
              const joined = finalSegments
                .map((seg) => seg[rank]?.transcript || seg[0]?.transcript || '')
                .join(' ')
                .replace(/\s+/g, ' ')
                .trim();
              if (joined) altSet.add(joined);
            }
            latestFinalAlternatives = Array.from(altSet).slice(0, 5);
            setTranscript(latestFinal);
          }
          setInterimText(interim.trim());
        };

        rec.onerror = (ev) => {
          if (!sessionGuardRef.current.isActive(activeToken)) return;
          setInterimText('');
          recognitionRef.current = null;
          if (ev.error === 'aborted') {
            setUiState((prev) =>
              prev === 'listening'
                ? draftsRef.current.length > 0
                  ? 'review'
                  : 'ready'
                : prev,
            );
            return;
          }
          if (ev.error === 'not-allowed' || ev.error === 'permission-denied') {
            setErrorMsg(localizedVoiceErr('denied'));
          } else if (ev.error === 'no-speech') {
            setErrorMsg(localizedVoiceErr('no_speech'));
          } else {
            setErrorMsg(localizedVoiceErr('other', ev.error));
          }
          setUiState('error');
        };

        rec.onend = () => {
          if (!sessionGuardRef.current.isActive(activeToken)) return;
          if (handledSessionTokenRef.current === activeToken) return;
          recognitionRef.current = null;
          setInterimText('');
          if (latestFinal.trim()) {
            handledSessionTokenRef.current = activeToken;
            void processTranscript(latestFinal.trim(), {
              sessionToken: activeToken,
              alternatives: latestFinalAlternatives,
            });
          } else {
            setUiState((prev) =>
              prev === 'listening'
                ? draftsRef.current.length > 0
                  ? 'review'
                  : 'ready'
                : prev,
            );
          }
        };

        recognitionRef.current = rec;
        setUiState('listening');
        rec.start();
      } catch {
        if (sessionGuardRef.current.isActive(activeToken)) {
          setErrorMsg(localizedVoiceErr('start_fail'));
          setUiState('error');
        }
      }
    };

    if (wasSpeaking) {
      // Allow a brief acoustic tail after cancelling spoken confirmation so the mic never hears itself
      setUiState('processing');
      ttsResumeTimerRef.current = window.setTimeout(() => {
        ttsResumeTimerRef.current = null;
        begin();
      }, 280);
      return;
    }

    begin();
  }, [copy.manualOnlyHint, lang, localizedVoiceErr, processTranscript, stopAnyRecognition]);

  const startListeningRef = useRef(startListening);
  startListeningRef.current = startListening;

  // Reset ONLY when sheet opens/closes (never wipe active drafts on state updates!)
  useEffect(() => {
    if (!open) {
      activeNativeTokenRef.current = null;
      activeNativeClientIdRef.current = null;
      setNativeVoicePhase('');
      sessionGuardRef.current.cancelSession();
      stopAnyRecognition();
      return undefined;
    }
    sessionGuardRef.current.openSession();
    activeNativeTokenRef.current = null;
    activeNativeClientIdRef.current = null;
    handledSessionTokenRef.current = null;
    savingRef.current = false;
    undoingRef.current = false;
    lastSavedBatchIdRef.current = null;
    setNativeVoicePhase('');
    setMicPermanentlyDenied(false);
    setTranscript('');
    setInterimText('');
    setErrorMsg('');
    setNoticeMsg('');
    setAutoCorrectedNote('');
    setSuggestedCmd(null);
    setDrafts([]);
    setBatchStates({});
    setSelectedIds(new Set());
    setEditingId(null);
    setCommandResult(null);
    setSavedSummary('');
    setLastSavedRecords([]);
    setUndoing(false);
    setConfirmDiscardOpen(false);
    setUiState('ready');
    if (autoStartListening && getVoiceEngineAvailability() !== 'manual_only') {
      // Invoke directly so browsers preserve the user gesture chain as closely as possible
      startListeningRef.current();
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const selectedDrafts = drafts.filter((d) => selectedIds.has(d.id));
  const selectedTotal =
    selectedDrafts.reduce((s, d) => s + Math.round(d.amount * 100), 0) / 100;
  const allSelected = drafts.length > 0 && selectedDrafts.length === drafts.length;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(drafts.map((d) => d.id)));
  };

  const patchDraft = (id: string, patch: Partial<VoiceTransactionDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleConfirmDeleteCommand = async () => {
    if (!commandResult?.targetExpense) return;
    const res = await deleteExpense(commandResult.targetExpense.id);
    if (res.ok) {
      pushToast(`Deleted "${commandResult.targetExpense.description}"`, 'info');
      setCommandResult(null);
      setSavedSummary(`Deleted ${commandResult.targetExpense.description}`);
      setUiState('saved');
    } else {
      setErrorMsg(res.error || 'Could not delete entry.');
      setUiState('error');
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 sm:items-center sm:p-4"
      onClick={handleClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pb-voice-sheet-title"
        tabIndex={-1}
        style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text)] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-[var(--pb-border)] px-4 py-2.5">
          <div className="min-w-0">
            <h2 id="pb-voice-sheet-title" className="text-base sm:text-lg font-extrabold leading-tight">
              {copy.title}
            </h2>
            <p className="text-xs font-medium text-[var(--pb-text-secondary)]">
              {copy.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice entry"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--pb-border)] hover:bg-[var(--pb-surface-muted)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {/* Mic hero control + state indicator */}
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-[var(--pb-surface-muted)] px-3.5 py-4 text-center">
            <button
              type="button"
              disabled={uiState === 'processing' || saving}
              onClick={uiState === 'listening' ? stopAndCancelListening : startListening}
              aria-label={uiState === 'listening' ? copy.stopListening : copy.tapSpeak}
              className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-95 disabled:opacity-60 ${
                uiState === 'listening'
                  ? 'bg-rose-600 ring-8 ring-rose-500/20'
                  : 'bg-[var(--pb-mic-accent,#E65100)] hover:opacity-95 ring-4 ring-orange-500/15'
              }`}
            >
              {uiState === 'listening' ? (
                <MicOff className="h-8 w-8" />
              ) : uiState === 'processing' ? (
                <Loader2 className="h-8 w-8 animate-spin" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>

            {/* Subtle animated waveform ONLY while listening */}
            {uiState === 'listening' ? (
              <div className="flex h-6 items-end justify-center gap-1" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((bar) => (
                  <span
                    key={bar}
                    className="w-1.5 rounded-full bg-rose-600 animate-pulse"
                    style={{
                      height: `${10 + ((bar * 7) % 14)}px`,
                      animationDelay: `${bar * 120}ms`,
                      animationDuration: '700ms',
                    }}
                  />
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider">
              <span
                className={`rounded-full px-3 py-1 ${
                  uiState === 'listening'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                    : uiState === 'saved'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                      : uiState === 'error'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                        : 'bg-[var(--pb-surface)] text-[var(--pb-text-secondary)] border border-[var(--pb-border)]'
                }`}
              >
                {uiState === 'ready'
                  ? lang === 'hi' ? 'तैयार' : lang === 'gu' ? 'તૈયાર' : 'Ready'
                  : uiState === 'listening'
                    ? nativeVoicePhase === 'initializing'
                      ? lang === 'hi' ? 'शुरू हो रहा है' : lang === 'gu' ? 'શરૂ થઈ રહ્યું છે' : lang === 'hg' ? 'Start ho raha hai' : 'Starting'
                      : nativeVoicePhase === 'requesting_permission'
                        ? lang === 'hi' ? 'माइक अनुमति' : lang === 'gu' ? 'માઇક પરવાનગી' : 'Permission'
                        : nativeVoicePhase === 'retrying_online'
                          ? lang === 'hi' ? 'फिर कोशिश' : lang === 'gu' ? 'ફરી પ્રયાસ' : 'Retrying'
                          : nativeVoicePhase === 'speaking'
                            ? lang === 'hi' ? 'बोल रहे हैं' : lang === 'gu' ? 'બોલી રહ્યા છો' : 'Hearing'
                            : lang === 'hi' ? 'सुन रहे हैं' : lang === 'gu' ? 'સાંભળી રહ્યા છીએ' : 'Listening'
                    : uiState === 'processing'
                      ? lang === 'hi' ? 'प्रोसेसिंग' : lang === 'gu' ? 'પ્રોસેસિંગ' : 'Processing'
                      : uiState === 'review'
                        ? lang === 'hi' ? 'समीक्षा' : lang === 'gu' ? 'તપાસો' : 'Review'
                        : uiState === 'saved'
                          ? lang === 'hi' ? 'सेव हुआ' : lang === 'gu' ? 'સેવ થયું' : 'Saved'
                          : lang === 'hi' ? 'त्रुटि' : lang === 'gu' ? 'ભૂલ' : 'Error'}
              </span>
            </div>

            <p className="text-sm font-semibold">
              {uiState === 'listening'
                ? interimText ||
                  (nativeVoicePhase === 'initializing'
                    ? lang === 'hi' ? 'माइक तैयार हो रहा है…' : lang === 'gu' ? 'માઇક તૈયાર થઈ રહ્યું છે…' : lang === 'hg' ? 'Mic ready ho raha hai…' : 'Starting microphone…'
                    : nativeVoicePhase === 'requesting_permission'
                      ? lang === 'hi' ? 'कृपया माइक अनुमति स्वीकार करें…' : lang === 'gu' ? 'કૃપા કરીને માઇક પરવાનગી આપો…' : lang === 'hg' ? 'Please mic permission allow karein…' : 'Please allow microphone permission…'
                      : nativeVoicePhase === 'retrying_online'
                        ? lang === 'hi' ? 'ऑनलाइन स्पीच सेवा से कोशिश कर रहे हैं…' : lang === 'gu' ? 'ઓનલાઇન સ્પીચ સેવાથી પ્રયાસ…' : lang === 'hg' ? 'Online speech mode try kar rahe hain…' : 'Switching to online speech recognition…'
                        : nativeVoicePhase === 'speaking'
                          ? lang === 'hi' ? 'सुन रहे हैं… बोलना जारी रखें' : lang === 'gu' ? 'સાંભળી રહ્યા છીએ… બોલતા રહો' : lang === 'hg' ? 'Sun rahe hain… aaram se boliye' : 'Hearing you… keep speaking'
                          : copy.listening)
                : uiState === 'processing'
                  ? copy.processing
                  : uiState === 'saved'
                    ? `${copy.savedTitle} ${savedSummary}`
                    : uiState === 'error'
                      ? errorMsg || copy.errorTitle
                      : engineKind === 'manual_only'
                        ? copy.manualOnlyHint
                        : copy.tapSpeak}
            </p>
            {uiState === 'saved' && autoCorrectedNote ? (
              <p
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-[#065F46] dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{autoCorrectedNote}</span>
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              {uiState === 'listening' ? (
                <button
                  type="button"
                  onClick={stopAndCancelListening}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-rose-700"
                >
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                  <span>{copy.stopListening}</span>
                </button>
              ) : null}
              {uiState === 'saved' && lastSavedRecords.length > 0 ? (
                <button
                  type="button"
                  disabled={undoing}
                  onClick={() => triggerUndoWithRetry(lastSavedRecords)}
                  className="pb-btn-secondary min-h-[44px] px-4 text-xs sm:text-sm text-rose-700 border-rose-300 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-200 dark:hover:bg-rose-950/40"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{undoing ? 'Undoing…' : t(lang, 'undoBtn')}</span>
                </button>
              ) : null}
              {uiState === 'ready' && engineKind !== 'manual_only' ? (
                <button
                  type="button"
                  onClick={startListening}
                  className="pb-btn-primary min-h-[44px] px-4 text-xs sm:text-sm"
                >
                  <Mic className="h-4 w-4" />
                  <span>{t(lang, 'startListening')}</span>
                </button>
              ) : null}
              {uiState === 'error' && micPermanentlyDenied && engineKind === 'native_android' ? (
                <button
                  type="button"
                  onClick={() => openNativeAppDetailsSettings()}
                  className="pb-btn-primary min-h-[44px] px-4 text-xs sm:text-sm"
                >
                  <span>
                    {lang === 'hi'
                      ? 'ऐप सेटिंग्स खोलें'
                      : lang === 'gu'
                        ? 'એપ સેટિંગ્સ ખોલો'
                        : lang === 'hg'
                          ? 'App Settings Kholein'
                          : 'Open App Settings'}
                  </span>
                </button>
              ) : null}
              {uiState === 'error' && engineKind !== 'manual_only' ? (
                <button
                  type="button"
                  onClick={startListening}
                  className="pb-btn-primary min-h-[44px] px-4 text-xs sm:text-sm"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{t(lang, 'retry')}</span>
                </button>
              ) : null}
              {uiState !== 'listening' ? (
                <button
                  type="button"
                  onClick={() => inputRef.current?.focus()}
                  className="pb-btn-secondary min-h-[44px] px-3.5 text-xs sm:text-sm"
                >
                  {t(lang, 'typeInstead')}
                </button>
              ) : null}
            </div>

            <p className="text-[11px] text-[var(--pb-text-secondary)]">
              {engineKind === 'native_android'
                ? copy.nativeHint
                : engineKind === 'web_speech'
                  ? copy.webHint
                  : copy.manualOnlyHint}
              {' '}
              {copy.privacyNote.replace('Raw audio is not stored.', `${brand.appName} does not store raw audio.`)}
            </p>
            {voiceSaveOnCommand ? (
              <p className="text-[11px] font-semibold text-[#087F5B] dark:text-emerald-300">
                <Sparkles className="mr-1 inline h-3 w-3" />
                {data.profile.quickVoiceSave
                  ? copy.quickSaveHint
                  : 'Say "Save", "Add karo", "Entry karo" or "सेव करो" to save valid entries directly (with Undo).'}
              </p>
            ) : (
              <p className="text-[11px] font-medium text-[var(--pb-text-secondary)]">
                Save on Voice Command is OFF — review screen always appears before saving.
              </p>
            )}
          </div>

          {uiState === 'review' && suggestedCmd && drafts.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
              <div className="flex items-center gap-1.5 font-medium">
                <Sparkles className="h-4 w-4 shrink-0 text-[#087F5B] dark:text-emerald-300" aria-hidden="true" />
                <span>
                  {lang === 'hi'
                    ? `क्या आपका मतलब "${suggestedCmd.correctedTo}" था ("${suggestedCmd.heard}")?`
                    : lang === 'gu'
                      ? `શું તમારો મતલબ "${suggestedCmd.correctedTo}" હતો ("${suggestedCmd.heard}")?`
                      : lang === 'hg'
                        ? `Kya aapne "${suggestedCmd.correctedTo}" bola tha ("${suggestedCmd.heard}")?`
                        : `Did you mean "${suggestedCmd.correctedTo}" instead of "${suggestedCmd.heard}"?`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const s = suggestedCmd;
                  setSuggestedCmd(null);
                  setTranscript(s.cleanedText);
                  void processTranscript(s.cleanedText, {
                    forcedCommand: {
                      intent: 'save',
                      cleanedText: s.cleanedText,
                      isStandaloneCommand: s.isStandaloneCommand,
                      matchedPhrase: s.heard,
                      autoCorrection: {
                        heard: s.heard,
                        correctedTo: s.correctedTo,
                        source: s.source,
                        confidence: 'medium',
                      },
                    },
                  });
                }}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-[#087F5B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#065F46]"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {lang === 'hi'
                    ? 'हाँ, ऑटो-करेक्ट और सेव करें'
                    : lang === 'gu'
                      ? 'હા, ઓટો-કરેક્ટ અને સેવ કરો'
                      : lang === 'hg'
                        ? 'Haan, Auto-Correct & Save'
                        : 'Yes, Auto-Correct & Save'}
                </span>
              </button>
            </div>
          ) : null}

          {noticeMsg ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{noticeMsg}</span>
            </div>
          ) : null}

          {uiState === 'review' && errorMsg && drafts.length > 0 ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {/* Text / manual fallback input (also editable after speech) */}
          <div className="space-y-2">
            <label
              htmlFor="pb-voice-text-input"
              className="block text-xs font-bold text-[var(--pb-text-secondary)]"
            >
              {copy.typeFallback}
            </label>
            <div className="flex gap-2">
              <textarea
                id="pb-voice-text-input"
                ref={inputRef}
                rows={2}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void processTranscript(transcript);
                  }
                }}
                placeholder={copy.placeholder}
                className="pb-input min-h-[56px] flex-1 resize-none text-sm"
              />
              <button
                type="button"
                onClick={() => void processTranscript(transcript)}
                disabled={uiState === 'processing' || !transcript.trim()}
                className="pb-btn-primary min-h-[56px] shrink-0 px-4 text-sm"
              >
                <Send className="h-4 w-4" />
                <span>{copy.parseBtn}</span>
              </button>
            </div>
            {uiState === 'ready' || uiState === 'error' ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {QUICK_EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      setTranscript(ex);
                      void processTranscript(ex);
                    }}
                    className="min-h-[40px] rounded-full border border-[var(--pb-border)] bg-[var(--pb-surface)] px-3 py-1.5 text-xs font-medium hover:border-[#087F5B] hover:text-[#087F5B]"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Voice Query / Command result */}
          {commandResult ? (
            <div className="rounded-2xl border border-[#087F5B]/30 bg-emerald-50/70 p-4 dark:border-emerald-800 dark:bg-emerald-950/40 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B] dark:text-emerald-300" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{commandResult.answer}</p>
                  <p className="mt-1 text-xs text-[var(--pb-text-secondary)]">
                    {commandResult.sourceNote}
                  </p>
                </div>
              </div>
              {commandResult.action === 'delete' && commandResult.targetExpense ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleConfirmDeleteCommand()}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700"
                  >
                    <Trash2 className="h-4 w-4" />
                    {copy.confirmDelete}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCommandResult(null);
                      setUiState('ready');
                    }}
                    className="pb-btn-secondary min-h-[48px] px-4 text-sm"
                  >
                    {copy.cancel}
                  </button>
                </div>
              ) : commandResult.action === 'edit' || commandResult.action === 'show' ? (
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    navigate('/app/expenses');
                  }}
                  className="pb-btn-secondary min-h-[48px] px-4 text-sm"
                >
                  {copy.openExpense}
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Review editable transaction draft cards */}
          {drafts.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold">{copy.reviewTitle}</h3>
                {drafts.length > 1 ? (
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--pb-border)] px-3 text-xs font-bold"
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded border ${
                        allSelected
                          ? 'border-[#087F5B] bg-[#087F5B] text-white'
                          : 'border-[var(--pb-text-secondary)]'
                      }`}
                    >
                      {allSelected ? <Check className="h-3 w-3" /> : null}
                    </span>
                    {copy.selectAll} ({selectedDrafts.length}/{drafts.length})
                  </button>
                ) : null}
              </div>

              <div className="space-y-2.5">
                {drafts.map((d) => {
                  const isSelected = selectedIds.has(d.id);
                  const isEditing = editingId === d.id;
                  const batchItem = batchStates[d.id];
                  const isItemSaved = batchItem?.status === 'saved';
                  const isItemFailed = batchItem?.status === 'failed';
                  const kindBadge =
                    d.kind === 'income'
                      ? 'Income'
                      : d.kind === 'transfer'
                        ? 'Transfer (Not Expense)'
                        : d.kind === 'loan_given'
                          ? 'Udhar Given'
                          : d.kind === 'loan_received'
                            ? 'Udhar Received'
                            : d.kind === 'loan_repayment'
                              ? 'Udhar Repayment'
                              : d.kind === 'recurring'
                                ? `Recurring (Monthly day ${d.recurrenceDayOfMonth ?? 1})`
                                : 'Expense';
                  return (
                    <div
                      key={d.id}
                      className={`rounded-2xl border p-3.5 transition-colors ${
                        isItemSaved
                          ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/35'
                          : isItemFailed
                            ? 'border-rose-400 bg-rose-50/50 dark:bg-rose-950/25'
                            : isSelected
                              ? 'border-[#087F5B] bg-emerald-50/40 dark:bg-emerald-950/25'
                              : 'border-[var(--pb-border)] bg-[var(--pb-surface)] opacity-70'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {drafts.length > 1 ? (
                          <label className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${isItemSaved ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-[var(--pb-surface-muted)]'}`}>
                            <input
                              type="checkbox"
                              checked={isItemSaved || isSelected}
                              disabled={isItemSaved}
                              onChange={() => toggleSelect(d.id)}
                              className="h-5 w-5 accent-[#087F5B]"
                              aria-label={`Select ${d.description}`}
                            />
                          </label>
                        ) : null}

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-extrabold">
                                  {d.description}
                                </span>
                                {isItemSaved ? (
                                  <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                                    Saved
                                  </span>
                                ) : isItemFailed ? (
                                  <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-800 dark:bg-rose-900/60 dark:text-rose-200">
                                    Failed — Retry
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--pb-text-secondary)]">
                                <span className="rounded-md bg-[var(--pb-surface-muted)] px-1.5 py-0.5 font-semibold">
                                  {kindBadge}
                                </span>
                                <span>{d.date}</span>
                                <span>•</span>
                                <span>{getCategoryLabel(d.category, lang)}</span>
                                <span>•</span>
                                <span>{getPaymentMethodLabel(d.paymentMethod, lang)}</span>
                              </div>
                            </div>
                            <div className="shrink-0 text-right text-base font-extrabold tabular-nums">
                              {formatMoneyClean(d.amount, currency)}
                            </div>
                          </div>

                          {isItemFailed && batchItem?.error ? (
                            <div className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                              {batchItem.error}
                            </div>
                          ) : null}

                          {d.requiresConfirmation || d.ambiguityReason ? (
                            <div className="flex items-start gap-1.5 rounded-xl bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{d.ambiguityReason || copy.confirmRequired}</span>
                            </div>
                          ) : null}

                          {isEditing ? (
                            <div className="grid gap-2 pt-2 sm:grid-cols-2">
                              <label className="text-xs font-semibold">
                                Description
                                <input
                                  type="text"
                                  value={d.description}
                                  onChange={(e) => patchDraft(d.id, { description: e.target.value })}
                                  className="pb-input mt-1 min-h-[44px] w-full text-sm"
                                />
                              </label>
                              <label className="text-xs font-semibold">
                                Amount
                                <input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  value={d.amount}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    if (Number.isFinite(val) && val >= 0) {
                                      patchDraft(d.id, { amount: val });
                                    }
                                  }}
                                  className="pb-input mt-1 min-h-[44px] w-full text-sm"
                                />
                              </label>
                              <label className="text-xs font-semibold">
                                Category
                                <select
                                  value={d.category}
                                  onChange={(e) => patchDraft(d.id, { category: e.target.value })}
                                  className="pb-input mt-1 min-h-[44px] w-full text-sm"
                                >
                                  {categoryOptions.map((c) => (
                                    <option key={c} value={c}>
                                      {getCategoryLabel(c, lang)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="text-xs font-semibold">
                                Date
                                <input
                                  type="date"
                                  value={d.date}
                                  onChange={(e) =>
                                    patchDraft(d.id, {
                                      date: e.target.value,
                                      ambiguityReason: undefined,
                                    })
                                  }
                                  className="pb-input mt-1 min-h-[44px] w-full text-sm"
                                />
                              </label>
                              <label className="text-xs font-semibold sm:col-span-2">
                                Payment Method
                                <select
                                  value={d.paymentMethod}
                                  onChange={(e) =>
                                    patchDraft(d.id, {
                                      paymentMethod: e.target.value as PaymentMethod,
                                    })
                                  }
                                  className="pb-input mt-1 min-h-[44px] w-full text-sm"
                                >
                                  {(['cash', 'upi', 'card', 'netbanking', 'wallet', 'other'] as PaymentMethod[]).map((pm) => (
                                    <option key={pm} value={pm}>
                                      {getPaymentMethodLabel(pm, lang)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                          ) : null}

                          <div className="flex flex-wrap gap-2 pt-1">
                            {!isItemSaved ? (
                              <button
                                type="button"
                                onClick={() => setEditingId(isEditing ? null : d.id)}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--pb-border)] px-3 text-xs font-bold hover:bg-[var(--pb-surface-muted)]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                {isEditing ? copy.doneEdit : copy.edit}
                              </button>
                            ) : null}
                            {drafts.length > 1 && !isItemSaved ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setDrafts((prev) => prev.filter((x) => x.id !== d.id));
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    next.delete(d.id);
                                    return next;
                                  });
                                }}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--pb-border)] px-3 text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {drafts.length > 1 ? (
                <div className="flex items-center justify-between rounded-xl bg-[var(--pb-surface-muted)] px-3.5 py-2.5 text-sm font-bold">
                  <span>{copy.totalPreview}</span>
                  <span className="tabular-nums text-[#087F5B] dark:text-emerald-300">
                    {formatMoneyClean(selectedTotal, currency)}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Sticky footer actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--pb-border)] px-4 py-2.5 pb-safe-bottom">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setTranscript('');
                setDrafts([]);
                setSelectedIds(new Set());
                setBatchStates({});
                lastSavedBatchIdRef.current = null;
                setLastSavedRecords([]);
                setCommandResult(null);
                setErrorMsg('');
                setNoticeMsg('');
                setAutoCorrectedNote('');
                setSuggestedCmd(null);
                setSavedSummary('');
                if (engineKind !== 'manual_only') startListening();
                else setUiState('ready');
              }}
              className="pb-btn-secondary min-h-[48px] px-3.5 text-sm"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{copy.speakAgain}</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="pb-btn-secondary min-h-[48px] px-3.5 text-sm"
            >
              {copy.cancel}
            </button>
          </div>
          {drafts.length > 0 ? (
            <button
              type="button"
              disabled={selectedDrafts.length === 0 || saving}
              onClick={() => void saveDraftList(selectedDrafts)}
              className="pb-btn-primary min-h-[48px] px-5 text-sm"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              <span>
                {drafts.length > 1
                  ? `${copy.saveSelected} (${selectedDrafts.length})`
                  : copy.save}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscardOpen}
        title={t(lang, 'unsavedDraftTitle')}
        description={t(lang, 'unsavedDraftDesc')}
        confirmLabel={t(lang, 'discardDraft')}
        cancelLabel={t(lang, 'keepEditing')}
        destructive
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={handleDiscardAndClose}
      />
    </div>
  );
};
