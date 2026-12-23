import type { LanguageCode } from '@/types/domain';
import type { VoiceParseResult, VoiceTransactionDraft } from './voiceParser';
import { formatMoneyClean } from './format';

export type VoiceSaveCommandIntent = 'none' | 'save' | 'negative' | 'question' | 'cancel';

export interface VoiceSaveCommandAnalysis {
  intent: VoiceSaveCommandIntent;
  cleanedText: string;
  isStandaloneCommand: boolean;
  matchedPhrase?: string;
}

export type DirectSaveDecision =
  | { action: 'ignore_interim' }
  | { action: 'cancel_no_save'; message: string }
  | { action: 'direct_save'; reason: 'voice_command' | 'quick_save_opt_in' }
  | { action: 'review'; reason: string }
  | { action: 'clarify'; reason: string };

const NEGATIVE_COMMAND_PATTERNS: RegExp[] = [
  // English negative save/add/entry
  /\b(?:don'?t|do\s+not|never|not|no|skip)\s+(?:auto[\s-]?)?(?:save|add|entry|log|record|commit)\b/i,
  /\breview\s+first\b/i,
  /\bask\s+(?:me\s+)?before\s+saving\b/i,
  /\bconfirm\s+(?:it\s+)?first\b/i,
  // Hinglish negative save/add/entry
  /\b(?:save|add|entry|log)\s+(?:mat|nahi|nahin|na)\s*(?:karo|karna|kardo|kar\s+do|kar\s+dena)?\b/i,
  /\b(?:mat|na)\s+(?:save|add|entry|jodo|jodna|likho|likhna|dalo|daalo)\s*(?:karo|karna)?\b/i,
  /\babhi\s+(?:save|add|entry)\s+mat\b/i,
  /\b(?:mat\s+karo|nahi\s+karna|rehne\s+do|sirf\s+check|bas\s+check|pehle\s+dikhao|review\s+karo)\b/i,
  // Hindi Devanagari negative
  /(?:सेव|ऐड|एड|एंट्री)\s*(?:मत|नहीं|न)\s*(?:करो|करना|करें|कर\s*दो)?/,
  /मत\s*(?:सेव|ऐड|एड|एंट्री|जोड़ो|लिखो|डालो)/,
  /(?:पहले\s*दिखाओ|रहने\s*दो|अभी\s*सेव\s*मत)/,
  // Gujarati negative
  /(?:સેવ|એડ|એન્ટ્રી)\s*(?:ન|ના|નહીં|નથી)\s*(?:કરો|કરવું|કરશો|કરતા)?/,
  /(?:ઉમેરો\s*નહીં|ઉમેરશો\s*નહીં|લખશો\s*નહીં|પહેલા\s*બતાવો)/,
];

const CANCEL_ONLY_PATTERN =
  /^(?:please\s+)?(?:cancel|stop|abort|discard|never\s*mind|cancel\s+karo|band\s+karo|ruko|chhodo|hatao|रद्द\s*करो|बंद\s*करो|रुको|છોડો|રદ\s*કરો|બંધ\s*કરો)[.!,\s]*$/i;

const QUESTION_OR_QUERY_PATTERNS: RegExp[] = [
  /\?\s*$/,
  /\b(?:entry|entries|transaction|kharcha|bill)\s+(?:dikhao|batao|show|list)\b/i,
  /\b(?:dikhao|batao|batana|kitna|kitni|kaun\s*sa|sabse\s*zyada|sabse\s*jyada|how\s+much|which\s+bill|top\s+category|biggest\s+expense|pichhli|pichli|last\s+entry|delete\s+karo|edit\s+karo|hatao|remove)\b/i,
  /\b(?:save|add|entry)\s+(?:karu|karun|karein|karen|kya)\b/i,
  /\b(?:should|shall|can|do)\s+(?:i|we)\s+(?:save|add|log)\b/i,
  /(?:दिखाओ|बताओ|कितना|कितनी|क्या\s+सेव|सेव\s+करूं|सेव\s+करूँ|ડिलीट|બતાવો|કેટલા|કેટલું|શું\s+સેવ)/,
];

// Explicit positive save command phrases (ordered longest-first inside each group)
const POSITIVE_COMMAND_CORE = [
  // Multi-word English
  'please\\s+save\\s+this',
  'please\\s+save\\s+it',
  'please\\s+add\\s+this',
  'please\\s+add\\s+it',
  'save\\s+this\\s+entry',
  'save\\s+transaction',
  'save\\s+entry',
  'save\\s+this',
  'save\\s+it',
  'save\\s+now',
  'add\\s+transaction',
  'add\\s+entry',
  'add\\s+this',
  'add\\s+it',
  'add\\s+now',
  'log\\s+entry',
  'log\\s+this',
  'log\\s+it',
  'record\\s+entry',
  'record\\s+this',
  'record\\s+it',
  'create\\s+entry',
  'make\\s+entry',
  'confirm\\s+save',
  // Multi-word Hinglish
  'save\\s+kar\\s+dena',
  'save\\s+kar\\s+do',
  'save\\s+kar\\s+de',
  'save\\s+kardo',
  'save\\s+karna',
  'save\\s+karo',
  'add\\s+kar\\s+dena',
  'add\\s+kar\\s+do',
  'add\\s+kar\\s+de',
  'add\\s+kardo',
  'add\\s+karna',
  'add\\s+karo',
  'entry\\s+kar\\s+dena',
  'entry\\s+kar\\s+do',
  'entry\\s+kar\\s+de',
  'entry\\s+kardo',
  'entry\\s+karna',
  'entry\\s+karo',
  'entry\\s+daal\\s+do',
  'entry\\s+dal\\s+do',
  'entry\\s+daalo',
  'entry\\s+dalo',
  'entry\\s+laga\\s+do',
  'entry\\s+likh\\s+do',
  'note\\s+kar\\s+lo',
  'note\\s+karo',
  'daal\\s+do',
  'dal\\s+do',
  'likh\\s+do',
  'jod\\s+do',
  // Single-word English (matched strictly at clause boundaries)
  'save',
  'add',
  'entry',
].join('|');

const INDIC_POSITIVE_COMMAND_CORE = [
  // Hindi Devanagari
  'सेव\\s*कर\\s*देना',
  'सेव\\s*कर\\s*दो',
  'सेव\\s*कर\\s*दे',
  'सेव\\s*करना',
  'सेव\\s*करें',
  'सेव\\s*करो',
  'ऐड\\s*कर\\s*देना',
  'ऐड\\s*कर\\s*दो',
  'ऐड\\s*करो',
  'एड\\s*कर\\s*दो',
  'एड\\s*करो',
  'एंट्री\\s*कर\\s*देना',
  'एंट्री\\s*कर\\s*दो',
  'एंट्री\\s*डाल\\s*दो',
  'एंट्री\\s*लिख\\s*दो',
  'एंट्री\\s*करो',
  'दर्ज\\s*कर\\s*दो',
  'दर्ज\\s*करो',
  'जोड़\\s*दो',
  'लिख\\s*दो',
  'डाल\\s*दो',
  'सेव',
  'ऐड',
  'एड',
  'एंट्री',
  'जोड़ो',
  // Gujarati
  'સેવ\\s*કરી\\s*દો',
  'સેવ\\s*કરો',
  'સેવ\\s*કર',
  'એડ\\s*કરી\\s*દો',
  'એડ\\s*કરો',
  'એન્ટ્રી\\s*કરી\\s*દો',
  'એન્ટ્રી\\s*કરો',
  'એન્ટ્રી\\s*પાડો',
  'એન્ટ્રી\\s*લખો',
  'ઉમેરી\\s*દો',
  'નોંધી\\s*લો',
  'લખી\\s*દો',
  'સેવ',
  'એડ',
  'એન્ટ્રી',
  'ઉમેરો',
  'નોંધો',
].join('|');

// Trailing command: optional punctuation/connector + command + optional trailing polite words/punctuation
const TRAILING_LATIN_CMD_RE = new RegExp(
  `(?:[,;.!—–-]+|\\s+)(?:(?:please|pls|bhai|yaar|now|haan|ha|ok|okay)\\s+)*(?:${POSITIVE_COMMAND_CORE})(?:\\s+(?:please|pls|now|bhai|yaar|na|ji))*[\\s.,;!।]*$`,
  'i',
);
const TRAILING_INDIC_CMD_RE = new RegExp(
  `(?:^|[,;.!।—–-]+|\\s+)(?:(?:प्लीज|कृपया|हाँ|हा|भाई|પ્લીઝ|હા|ભાઈ)\\s+)*(?:${INDIC_POSITIVE_COMMAND_CORE})(?:\\s+(?:जी|प्लीज|ना|જી|પ્લીઝ))*[\\s.,;!।]*$`,
);

// Leading command: e.g. "Save, 500 petrol" or "Add 500 petrol" or "सेव करो 500 पेट्रोल"
const LEADING_LATIN_CMD_RE = new RegExp(
  `^[\\s.,;!।]*(?:(?:please|pls|ok|okay|haan|ha)\\s+)*(?:${POSITIVE_COMMAND_CORE})(?:[,;:.—–-]+|\\s+)+`,
  'i',
);
const LEADING_INDIC_CMD_RE = new RegExp(
  `^[\\s.,;!।]*(?:(?:प्लीज|कृपया|हाँ|પ્લીઝ|હા)\\s+)*(?:${INDIC_POSITIVE_COMMAND_CORE})(?:[,;:.—–।-]+|\\s+)+`,
);

// Exact standalone command (may contain polite words / repeated commands like "save save")
const STANDALONE_FILLER_RE =
  /^(?:please|pls|ok|okay|yes|haan|ha|ji|bhai|yaar|now|this|it|karo|kar\s+do|kar\s+dena|aur|and|जी|हाँ|प्लीज|ઓકે|હા|પ્લીઝ|અને|और|[\s.,;!।—–-])*$/i;

const UNCERTAIN_AMOUNT_OR_DETAIL_RE =
  /\b(?:approx|approximately|around|about|roughly|maybe|probably|perhaps|unsure|lagbhag|kareeb|karib|shayad|shaayad|pata\s+nahi|confirm\s+nahi|ya|either)\b|लगभग|करीब|शायद|पता\s+नहीं|आसपास|કદાચ|આશરે|અંદાજે|અથવા/i;

const FUTURE_DATE_CUE_RE =
  /\b(?:tomorrow|next\s+week|next\s+month|dena\s+hai|dunga|bharna\s+hai|bharega|aayega|jayega|lena\s+hai|due|will\s+pay|going\s+to\s+pay)\b|आने\s*वाला\s*कल|देना\s+है|भरना\s+है|आएगा|આવતી\s*કાલે|આવતીકાલે/i;

function tidyResidualText(text: string): string {
  return text
    .replace(/^[\s,.;:!।—–-]+|[\s,.;:!।—–-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Separates explicit voice save/negative/question/cancel commands from the transaction utterance
 * in English, Hinglish, Hindi (Devanagari), and Gujarati.
 * Never includes matched command words inside the returned cleanedText.
 */
export function analyzeVoiceSaveCommand(rawTranscript: string): VoiceSaveCommandAnalysis {
  const raw = (rawTranscript || '').trim();
  if (!raw) {
    return { intent: 'none', cleanedText: '', isStandaloneCommand: false };
  }

  // 1. Negative commands always win over positive words ("save mat karo", "500 petrol save mat karo")
  for (const re of NEGATIVE_COMMAND_PATTERNS) {
    const m = raw.match(re);
    if (m) {
      const stripped = tidyResidualText(raw.replace(re, ' '));
      return {
        intent: 'negative',
        cleanedText: stripped,
        isStandaloneCommand: !stripped || STANDALONE_FILLER_RE.test(stripped),
        matchedPhrase: m[0]?.trim(),
      };
    }
  }

  // 2. Pure cancel / stop utterance
  if (CANCEL_ONLY_PATTERN.test(raw)) {
    return {
      intent: 'cancel',
      cleanedText: '',
      isStandaloneCommand: true,
      matchedPhrase: raw,
    };
  }

  // 3. Questions / queries ("entry dikhao", "Save?", "Aaj kitna kharcha hua?")
  for (const re of QUESTION_OR_QUERY_PATTERNS) {
    const m = raw.match(re);
    if (m) {
      return {
        intent: 'question',
        cleanedText: tidyResidualText(raw),
        isStandaloneCommand: false,
        matchedPhrase: m[0]?.trim(),
      };
    }
  }

  // 4. Strip repeated explicit positive commands at trailing or leading clause boundaries
  let working = raw;
  const matched: string[] = [];

  for (let pass = 0; pass < 3; pass += 1) {
    const tmIndic = working.match(TRAILING_INDIC_CMD_RE);
    if (tmIndic) {
      matched.push(tmIndic[0].trim());
      working = tidyResidualText(working.slice(0, tmIndic.index ?? working.length));
      continue;
    }
    const tmLatin = working.match(TRAILING_LATIN_CMD_RE);
    if (tmLatin) {
      matched.push(tmLatin[0].trim());
      working = tidyResidualText(working.slice(0, tmLatin.index ?? working.length));
      continue;
    }
    // Check standalone exact match (when only command remains, e.g. "Save" or "Save karo")
    if (new RegExp(`^(?:${POSITIVE_COMMAND_CORE}|${INDIC_POSITIVE_COMMAND_CORE})[\\s.,;!।]*$`, 'i').test(working)) {
      matched.push(working.trim());
      working = '';
      break;
    }
    break;
  }

  for (let pass = 0; pass < 2; pass += 1) {
    const lmIndic = working.match(LEADING_INDIC_CMD_RE);
    if (lmIndic) {
      matched.push(lmIndic[0].trim());
      working = tidyResidualText(working.slice(lmIndic[0].length));
      continue;
    }
    const lmLatin = working.match(LEADING_LATIN_CMD_RE);
    if (lmLatin) {
      // Avoid stripping "Add 200 petrol" vs a leading noun phrase: here "Add 200 petrol" IS a valid leading command!
      matched.push(lmLatin[0].trim());
      working = tidyResidualText(working.slice(lmLatin[0].length));
      continue;
    }
    break;
  }

  if (matched.length === 0) {
    return {
      intent: 'none',
      cleanedText: tidyResidualText(raw),
      isStandaloneCommand: false,
    };
  }

  // Drop trailing connectors left after stripping ("62 nashta aur save" -> "62 nashta aur" caught as incomplete if needed)
  const residual = tidyResidualText(working);
  const isStandalone = !residual || STANDALONE_FILLER_RE.test(residual);

  // Guard: if residual ends with a dangling conjunction like "aur" / "and" / "+", keep it so parser flags incomplete item
  return {
    intent: 'save',
    cleanedText: isStandalone ? '' : residual,
    isStandaloneCommand: isStandalone,
    matchedPhrase: matched[0],
  };
}

function isSensitiveKind(kind: VoiceTransactionDraft['kind']): boolean {
  return kind !== 'expense' && kind !== 'income';
}

function isDraftSafeForDirectSave(
  draft: VoiceTransactionDraft,
  viaExplicitSaveCommand: boolean,
): { safe: boolean; reason?: string } {
  if (isSensitiveKind(draft.kind)) {
    return {
      safe: false,
      reason: 'Transfers, Udhar, repayments, and recurring rules require confirmation before saving.',
    };
  }
  if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
    return { safe: false, reason: 'Amount is missing or invalid.' };
  }
  if (!draft.description || draft.description.trim().length < 2) {
    return { safe: false, reason: 'Description is unclear — please review before saving.' };
  }
  if (draft.dateSource === 'ambiguous_future' || draft.dateSource === 'ambiguous_conflict') {
    return {
      safe: false,
      reason: draft.ambiguityReason || 'Date is unclear — please confirm the date before saving.',
    };
  }
  if (draft.confidence < 0.85) {
    return {
      safe: false,
      reason: draft.ambiguityReason || 'Low confidence — please review before saving.',
    };
  }
  if (draft.requiresConfirmation) {
    // Allow explicit "Kal kirana 1250 rupaye, entry karo" -> yesterday when there are NO future/conflicting cues
    if (viaExplicitSaveCommand && draft.dateSource === 'kal_default_yesterday') {
      return { safe: true };
    }
    return {
      safe: false,
      reason: draft.ambiguityReason || 'Please review and confirm before saving.',
    };
  }
  return { safe: true };
}

/**
 * Decides strictly and fail-closed whether a voice utterance may be saved directly
 * without showing the review screen.
 */
export function evaluateDirectSaveEligibility(params: {
  command: VoiceSaveCommandAnalysis;
  parseResult: VoiceParseResult;
  rawText: string;
  voiceSaveOnCommand: boolean;
  quickVoiceSave: boolean;
  isInterim?: boolean;
}): DirectSaveDecision {
  if (params.isInterim) {
    return { action: 'ignore_interim' };
  }

  if (params.command.intent === 'cancel') {
    return { action: 'cancel_no_save', message: 'Cancelled — nothing was saved.' };
  }

  if (params.command.intent === 'negative') {
    return {
      action: 'review',
      reason: 'Save skipped as requested — review and tap Save manually if needed.',
    };
  }

  if (params.command.intent === 'question') {
    return {
      action: 'review',
      reason: 'Questions never save automatically.',
    };
  }

  // Setting OFF: always show the existing review screen before saving
  if (!params.voiceSaveOnCommand) {
    return {
      action: 'review',
      reason: 'Save on Voice Command is OFF — review before saving.',
    };
  }

  if (params.parseResult.status !== 'ok' || params.parseResult.drafts.length === 0) {
    return {
      action: 'clarify',
      reason:
        params.parseResult.status === 'needs_clarification'
          ? params.parseResult.prompt
          : 'Could not understand the entry clearly.',
    };
  }

  // Check uncertainty / hedging / future cues in the utterance text
  const textToCheck = params.command.cleanedText || params.rawText;
  if (UNCERTAIN_AMOUNT_OR_DETAIL_RE.test(textToCheck)) {
    return {
      action: 'review',
      reason: 'Unclear amount or detail detected — please confirm before saving.',
    };
  }
  if (FUTURE_DATE_CUE_RE.test(textToCheck)) {
    return {
      action: 'review',
      reason: 'Date looks future or unclear — please confirm the date before saving.',
    };
  }

  const viaExplicitCommand = params.command.intent === 'save';

  for (const draft of params.parseResult.drafts) {
    const check = isDraftSafeForDirectSave(draft, viaExplicitCommand);
    if (!check.safe) {
      return {
        action: 'review',
        reason: check.reason || 'Please review before saving.',
      };
    }
  }

  if (viaExplicitCommand) {
    return { action: 'direct_save', reason: 'voice_command' };
  }

  // Saving without a spoken command stays strictly opt-in (single high-confidence expense only)
  if (
    params.quickVoiceSave &&
    params.parseResult.drafts.length === 1 &&
    params.parseResult.drafts[0]!.kind === 'expense' &&
    params.parseResult.drafts[0]!.confidence >= 0.9 &&
    !params.parseResult.drafts[0]!.requiresConfirmation
  ) {
    return { action: 'direct_save', reason: 'quick_save_opt_in' };
  }

  return { action: 'review', reason: 'No spoken save command — please review and confirm.' };
}

/**
 * Checks whether an existing active review draft batch is safe to commit via standalone "Save".
 */
export function evaluateActiveDraftVoiceSave(params: {
  drafts: VoiceTransactionDraft[];
  voiceSaveOnCommand: boolean;
}): { allowed: boolean; reason?: string } {
  if (!params.voiceSaveOnCommand) {
    return {
      allowed: false,
      reason: 'Save on Voice Command is OFF — tap Save to confirm.',
    };
  }
  if (params.drafts.length === 0) {
    return {
      allowed: false,
      reason: 'No active voice draft to save.',
    };
  }
  for (const draft of params.drafts) {
    const check = isDraftSafeForDirectSave(draft, true);
    if (!check.safe) {
      return {
        allowed: false,
        reason: check.reason || 'Please tap Save to confirm this entry.',
      };
    }
  }
  return { allowed: true };
}

/**
 * Builds a concise spoken confirmation line (optional, opt-in via voiceGuidance).
 */
export function buildSpokenConfirmationText(params: {
  records: Array<{ amount: number; label: string; category?: string; kind: string }>;
  lang: LanguageCode;
  currency: 'INR' | 'USD';
}): string {
  const { records, lang, currency } = params;
  if (records.length === 0) return '';
  const total = records.reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
  const formattedTotal = formatMoneyClean(total, currency);
  const first = records[0]!;

  if (records.length === 1) {
    const detail = first.category || first.label;
    if (lang === 'hi') return `${formattedTotal} ${detail} सेव हो गया।`;
    if (lang === 'gu') return `${formattedTotal} ${detail} સેવ થઈ ગયું.`;
    if (lang === 'hg') return `${formattedTotal} ${detail} save ho gaya.`;
    return `Saved ${formattedTotal} for ${detail}.`;
  }

  if (lang === 'hi') return `${records.length} एंट्री, कुल ${formattedTotal} सेव हो गई।`;
  if (lang === 'gu') return `${records.length} એન્ટ્રી, કુલ ${formattedTotal} સેવ થઈ ગઈ.`;
  if (lang === 'hg') return `${records.length} entries, total ${formattedTotal} save ho gaya.`;
  return `Saved ${records.length} entries, total ${formattedTotal}.`;
}
