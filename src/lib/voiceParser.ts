import type {
  FinanceAccount,
  PaymentMethod,
  UdharEntry,
} from '@/types/domain';
import { DEFAULT_TIMEZONE, todayIso } from './format';

export type VoiceDraftKind =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'loan_given'
  | 'loan_received'
  | 'loan_repayment'
  | 'recurring';

export type VoiceDateSource =
  | 'explicit'
  | 'default_today'
  | 'kal_default_yesterday'
  | 'ambiguous_future'
  | 'ambiguous_conflict';

export interface VoiceTransactionDraft {
  id: string;
  batchId?: string;
  clientMutationId?: string;
  kind: VoiceDraftKind;
  description: string;
  amount: number;
  category: string;
  subcategory?: string;
  date: string;
  dateSource?: VoiceDateSource;
  time?: string;
  accountHint?: string | null;
  accountId?: string | null;
  toAccountHint?: string | null;
  toAccountId?: string | null;
  paymentMethod: PaymentMethod;
  merchant?: string;
  personName?: string;
  matchedUdharId?: string | null;
  matchedUdharBalance?: number | null;
  notes?: string;
  recurrenceFrequency?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  recurrenceDayOfMonth?: number | null;
  confidence: number; // 0..1
  confidenceLevel: 'high' | 'medium' | 'low';
  requiresConfirmation: boolean;
  ambiguityReason?: string;
}

export type VoiceParseResult =
  | { status: 'empty' }
  | {
      status: 'correction';
      oldAmount: number | null;
      newAmount: number;
      rawText: string;
    }
  | {
      status: 'needs_clarification';
      prompt: string;
      drafts: VoiceTransactionDraft[];
    }
  | {
      status: 'ok';
      drafts: VoiceTransactionDraft[];
      totalAmount: number;
      detectedLanguage: 'en' | 'hi' | 'hg' | 'gu';
    };

const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const GUJARATI_DIGITS = '૦૧૨૩૪૫૬૭૮૯';

let voiceBatchCounter = 0;

/**
 * Generates a collision-resistant, reload-safe ID for a voice utterance batch.
 * Never resets to a colliding value (like `u-1` / `u-2`) after reload or remount.
 */
export function createVoiceBatchId(prefix = 'vb'): string {
  voiceBatchCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${voiceBatchCounter.toString(36)}-${rand}`;
}

function makeDraftIds(idPrefix: string, suffix: string | number): {
  id: string;
  batchId: string;
  clientMutationId: string;
} {
  const id = `${idPrefix}-${suffix}`;
  return {
    id,
    batchId: idPrefix,
    clientMutationId: `voice-mut-${id}`,
  };
}

export function normalizeIndicDigits(input: string): string {
  let out = input;
  for (let i = 0; i < 10; i += 1) {
    out = out.replaceAll(DEVANAGARI_DIGITS[i]!, String(i));
    out = out.replaceAll(GUJARATI_DIGITS[i]!, String(i));
  }
  return out;
}

function detectLanguageHint(text: string): 'en' | 'hi' | 'hg' | 'gu' {
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (
    /\b(aaj|kal|parso|mein|me|aur|rupaye|kharch|gaye|aayi|diye|liye|udhar|wapas|bhara|nikale|mahine|tarikh|saadhe|dedh|dhai|hazar|lakh|nahi|tha|kitna|pichhli|bijli|doodh|sabji|sabzi)\b/i.test(
      text,
    )
  ) {
    return 'hg';
  }
  return 'en';
}

const WORD_UNITS: Record<string, number> = {
  // English / Hinglish
  ek: 1, one: 1,
  do: 2, two: 2,
  teen: 3, tin: 3, three: 3,
  char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5,
  chhe: 6, che: 6, chhah: 6, six: 6,
  saat: 7, sat: 7, seven: 7,
  aath: 8, ath: 8, eight: 8,
  nau: 9, nine: 9,
  das: 10, ten: 10,
  gyarah: 11, eleven: 11,
  barah: 12, twelve: 12,
  terah: 13, thirteen: 13,
  chaudah: 14, fourteen: 14,
  pandrah: 15, fifteen: 15,
  solah: 16, sixteen: 16,
  satrah: 17, seventeen: 17,
  atharah: 18, eighteen: 18,
  unnis: 19, nineteen: 19,
  bees: 20, bis: 20, twenty: 20,
  pachis: 25, pachchis: 25,
  tees: 30, tis: 30, thirty: 30,
  chalis: 40, chaalis: 40, forty: 40,
  pachas: 50, pachaas: 50, fifty: 50,
  saath: 60, sath: 60, sixty: 60,
  sattar: 70, seventy: 70,
  assi: 80, eighty: 80,
  nabbe: 90, ninety: 90,
  // Hindi Devanagari
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90,
  // Gujarati
  'એક': 1, 'બે': 2, 'ત્રણ': 3, 'ચાર': 4, 'પાંચ': 5,
  'છ': 6, 'સાત': 7, 'આઠ': 8, 'નવ': 9, 'દસ': 10,
  'પંદર': 15, 'વીસ': 20, 'પચીસ': 25, 'ત્રીસ': 30, 'ચાલીસ': 40,
  'પચાસ': 50, 'સાઠ': 60, 'સિત્તેર': 70, 'એંસી': 80, 'નેવું': 90,
};

/**
 * Converts common Indian spoken number phrases (Hinglish, Hindi, English, Gujarati)
 * into explicit numeric strings so downstream parsing handles them cleanly.
 */
export function normalizeSpokenIndianNumbers(raw: string): string {
  let text = normalizeIndicDigits(raw);

  // Special fractional multipliers (longest phrases first)
  text = text.replace(/\b(?:saadhe|sadhe|sade)\s+([a-z\u0900-\u097F\u0A80-\u0AFF]+|\d+)\s+(sau|so|hundred|hazar|hazaar|thousand|lakh|lac)\b|साढ़े\s*([a-z\u0900-\u097F]+|\d+)\s*(सौ|हजार|हज़ार|लाख)/gi, (full, n1, u1, n2, u2) => {
    const numRaw = String(n1 || n2 || '').toLowerCase();
    const unitRaw = String(u1 || u2 || '').toLowerCase();
    const base = /^\d+$/.test(numRaw) ? Number(numRaw) : WORD_UNITS[numRaw];
    if (!Number.isFinite(base)) return full;
    const mult =
      /lakh|lac|लाख/.test(unitRaw) ? 100000 : /hazar|hazaar|thousand|हजार|हज़ार/.test(unitRaw) ? 1000 : 100;
    return String(Math.round((base + 0.5) * mult));
  });

  text = text.replace(/\b(?:sawa|sava)\s+([a-z]+|\d+)\s+(sau|so|hundred|hazar|hazaar|thousand|lakh|lac)\b/gi, (full, n, u) => {
    const numRaw = String(n).toLowerCase();
    const base = /^\d+$/.test(numRaw) ? Number(numRaw) : WORD_UNITS[numRaw];
    if (!Number.isFinite(base)) return full;
    const mult = /lakh|lac/.test(u.toLowerCase()) ? 100000 : /hazar|hazaar|thousand/.test(u.toLowerCase()) ? 1000 : 100;
    return String(Math.round((base + 0.25) * mult));
  });

  text = text.replace(/\bpaune\s+([a-z]+|\d+)\s+(sau|so|hundred|hazar|hazaar|thousand|lakh|lac)\b/gi, (full, n, u) => {
    const numRaw = String(n).toLowerCase();
    const base = /^\d+$/.test(numRaw) ? Number(numRaw) : WORD_UNITS[numRaw];
    if (!Number.isFinite(base)) return full;
    const mult = /lakh|lac/.test(u.toLowerCase()) ? 100000 : /hazar|hazaar|thousand/.test(u.toLowerCase()) ? 1000 : 100;
    return String(Math.round((base - 0.25) * mult));
  });

  // Dedh / Dhai / Gujarati Dodh / Adhi
  text = text
    .replace(/\b(?:dedh|dhed)\s+(?:lakh|lac)\b|डेढ़\s*लाख|દોઢ\s*લાખ/gi, '150000')
    .replace(/\b(?:dedh|dhed)\s+(?:hazar|hazaar|thousand)\b|डेढ़\s*(?:हजार|हज़ार)|દોઢ\s*હજાર/gi, '1500')
    .replace(/\b(?:dedh|dhed)\s+(?:sau|so|hundred)\b|डेढ़\s*सौ|દોઢ\s*સો/gi, '150')
    .replace(/\bdhai\s+(?:lakh|lac)\b|ढाई\s*लाख|અઢી\s*લાખ/gi, '250000')
    .replace(/\bdhai\s+(?:hazar|hazaar|thousand)\b|ढाई\s*(?:हजार|हज़ार)|અઢી\s*હજાર/gi, '2500')
    .replace(/\bdhai\s+(?:sau|so|hundred)\b|ढाई\s*सौ|અઢી\s*સો/gi, '250')
    .replace(/\b(?:sawa|sava)\s+(?:hazar|hazaar|thousand)\b/gi, '1250')
    .replace(/\b(?:sawa|sava)\s+(?:sau|so|hundred)\b/gi, '125')
    .replace(/\bsaadhe\s+(?:sau|so|hundred)\b/gi, '150');

  // "<number|word> lakh / hazar / sau" (English, Hindi, Hinglish, Gujarati)
  const unitTokenRe =
    /(?:^|(?<=[\s,]))([a-z\u0900-\u097F\u0A80-\u0AFF]+|\d+(?:\.\d+)?)\s+(crore|cr|lakh|lac|hazar|hazaar|thousand|sau|so|hundred|લાખ|હજાર|સો|लाख|हजार|हज़ार|सौ)(?=$|[\s,.?!])/gi;
  text = text.replace(unitTokenRe, (full, nRaw: string, uRaw: string) => {
    const numStr = nRaw.toLowerCase();
    const base = /^\d+(?:\.\d+)?$/.test(numStr) ? Number(numStr) : WORD_UNITS[numStr];
    if (!Number.isFinite(base)) return full;
    const u = uRaw.toLowerCase();
    const mult =
      /crore|^cr$/.test(u)
        ? 10000000
        : /lakh|lac|લાખ|लाख/.test(u)
          ? 100000
          : /hazar|hazaar|thousand|હજાર|हजार|हज़ार/.test(u)
            ? 1000
            : 100;
    return String(Math.round(base * mult));
  });

  // Standalone spoken words for Gujarati & Hindi/Hinglish numbers (only exact whole tokens)
  const sortedWords = Object.entries(WORD_UNITS).sort((a, b) => b[0].length - a[0].length);
  for (const [word, val] of sortedWords) {
    // Avoid turning English article/pronoun words like "do" (verb) when NOT standalone amount
    if (word === 'do' || word === 'one') continue;
    const isIndic = /[\u0900-\u097F\u0A80-\u0AFF]/.test(word);
    if (isIndic) {
      const re = new RegExp(`(?<=^|[\\s,])${word}(?=$|[\\s,.?!])`, 'g');
      text = text.replace(re, String(val));
    } else if (['pachas', 'saath', 'sattar', 'assi', 'nabbe', 'bees', 'tees', 'chalis', 'pachis', 'pandrah', 'paanch', 'chaar', 'teen'].includes(word)) {
      const re = new RegExp(`\\b${word}\\b`, 'gi');
      text = text.replace(re, String(val));
    }
  }

  return text;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0, ravivar: 0, monday: 1, somvar: 1, tuesday: 2, mangalvar: 2,
  wednesday: 3, budhvar: 3, thursday: 4, guruvar: 4, friday: 5, shukravar: 5,
  saturday: 6, shanivar: 6,
};

function shiftDateIso(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function getLastWeekdayIso(baseIso: string, targetDow: number): string {
  const dt = new Date(`${baseIso}T12:00:00Z`);
  const curDow = dt.getUTCDay();
  let diff = curDow - targetDow;
  if (diff <= 0) diff += 7;
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}

function extractVoiceDate(
  text: string,
  referenceToday: string,
): { date: string; cleaned: string; dateSource: VoiceDateSource; ambiguous?: string } {
  let working = text;

  const hasTodayCue = /\b(?:today|aaj)\b|आज|આજે/i.test(working);
  const hasKalCue = /\bkal\b|कल/i.test(working);
  const hasYesterdayCue = /\b(?:yesterday)\b|ગઈ\s*કાલે|ગઈકાલે/i.test(working);
  const hasParsoCue = /\b(?:parso|day\s+before\s+yesterday)\b|परसों|પરમ\s*દિવસે/i.test(working);
  const hasTomorrowCue = /\btomorrow\b|आने\s*वाला\s*कल|આવતી\s*કાલે|આવતીકાલે/i.test(working);

  // Conflicting date cues (e.g. "Aaj kal 500 petrol") -> never guess silently
  const distinctDateGroups = [hasTodayCue, hasKalCue || hasYesterdayCue, hasParsoCue, hasTomorrowCue].filter(Boolean).length;
  if (distinctDateGroups > 1) {
    return {
      date: referenceToday,
      cleaned: working,
      dateSource: 'ambiguous_conflict',
      ambiguous: 'Multiple dates detected — please confirm the exact date before saving.',
    };
  }

  if (hasTomorrowCue) {
    working = working.replace(/\btomorrow\b|आने\s*वाला\s*कल|આવતી\s*કાલે|આવતીકાલે/gi, ' ');
    return {
      date: shiftDateIso(referenceToday, 1),
      cleaned: working,
      dateSource: 'ambiguous_future',
      ambiguous: 'Future date detected — please confirm whether to log this for tomorrow.',
    };
  }

  const named = working.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?(?:\s+ko)?\b/i,
  );
  if (named) {
    const day = Number(named[1]);
    const month = MONTH_MAP[named[2].toLowerCase()];
    const year = named[3] ? Number(named[3]) : Number(referenceToday.slice(0, 4));
    const maxDay = month ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 0;
    if (month && day >= 1 && day <= maxDay) {
      working = working.replace(named[0], ' ');
      return {
        date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        cleaned: working,
        dateSource: 'explicit',
      };
    }
    if (month) {
      working = working.replace(named[0], ' ');
      return {
        date: referenceToday,
        cleaned: working,
        dateSource: 'ambiguous_conflict',
        ambiguous: `Date "${named[0].trim()}" is invalid — please pick a valid date.`,
      };
    }
  }

  const lastWd = working.match(
    /\b(?:last|pichhle|pichle)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|ravivar|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar)\b/i,
  );
  if (lastWd) {
    const dow = WEEKDAY_MAP[lastWd[1].toLowerCase()];
    if (dow !== undefined) {
      working = working.replace(lastWd[0], ' ');
      return { date: getLastWeekdayIso(referenceToday, dow), cleaned: working, dateSource: 'explicit' };
    }
  }

  if (hasParsoCue) {
    working = working.replace(/\b(?:parso|day\s+before\s+yesterday)\b|परसों|પરમ\s*દિવસે/gi, ' ');
    return { date: shiftDateIso(referenceToday, -2), cleaned: working, dateSource: 'explicit' };
  }

  if (hasYesterdayCue) {
    working = working.replace(/\b(?:yesterday)\b|ગઈ\s*કાલે|ગઈકાલે/gi, ' ');
    return { date: shiftDateIso(referenceToday, -1), cleaned: working, dateSource: 'explicit' };
  }

  if (hasKalCue) {
    const futureCue = /\b(dena\s+hai|dunga|karna\s+hai|bharna\s+hai|bharega|aayega|jayega|lena\s+hai|due|will\s+pay)\b|देना\s+है|आएगा|भरना\s+है/i.test(working);
    const pastCue = /\b(thi|tha|the|li|liya|liye|di|diya|diye|gaya|gaye|gayi|bhara|aaya|aayi|hua|hui|spent|paid|bought)\b|थी|था|लिए|दिए|गए|हुआ|हुई/i.test(working);
    working = working.replace(/\bkal\b|कल/gi, ' ');
    if (futureCue && !pastCue) {
      return {
        date: shiftDateIso(referenceToday, 1),
        cleaned: working,
        dateSource: 'ambiguous_future',
        ambiguous: 'Did you mean tomorrow or yesterday for "kal"? Please confirm the date.',
      };
    }
    return {
      date: shiftDateIso(referenceToday, -1),
      cleaned: working,
      dateSource: pastCue ? 'explicit' : 'kal_default_yesterday',
      ambiguous: !pastCue ? '"kal" can mean yesterday or tomorrow — defaulted to yesterday, please confirm.' : undefined,
    };
  }

  if (hasTodayCue) {
    working = working.replace(/\b(?:today|aaj)\b|आज|આજે/gi, ' ');
    return { date: referenceToday, cleaned: working, dateSource: 'explicit' };
  }

  return { date: referenceToday, cleaned: working, dateSource: 'default_today' };
}

const VOICE_CATEGORY_RULES: Array<{ category: string; subcategory?: string; keywords: RegExp }> = [
  {
    category: 'Fuel',
    subcategory: 'Petrol',
    keywords: /\b(petrol|diesel|fuel|cng|tanki|pump|hpcl|bpcl|iocl)\b|पेट्रोल|डीज़ल|પેટ્રોલ/i,
  },
  {
    category: 'Electricity',
    keywords: /\b(electricity|bijli|power|meter|light\s*bill|bescom|msedcl|torrent\s*power)\b|बिजली|વીજળી/i,
  },
  {
    category: 'Grocery',
    subcategory: 'Milk',
    keywords: /\b(doodh|dudh|milk|amul)\b|दूध|દૂધ(?:ના|નું|નો|ની)?/i,
  },
  {
    category: 'Grocery',
    keywords: /\b(sabji|sabzi|vegetables|atta|rice|chawal|dal|daal|sugar|chini|oil|tel|salt|namak|paneer|curd|dahi|bread|ration|grocery|kirana|fruits|phal)\b|सब्जी|सब्ज़ी|आटा|चावल|दाल|राशन|શાકભાજી|કરિયાણું/i,
  },
  {
    category: 'Food',
    keywords: /\b(chai|tea|coffee|samosa|lunch|dinner|breakfast|nashta|khana|restaurant|hotel|zomato|swiggy|pizza|burger|thali|tiffin|mithai|ice\s*cream)\b|खाना|चाय|नाश्ता|ચા|સમોસા|ખાવાનું/i,
  },
  {
    category: 'Travel',
    keywords: /\b(auto|rickshaw|cab|uber|ola|rapido|metro|bus|train|ticket|toll|parking|fare|travel)\b|ऑटो|मेट्रो|टिकट|રિક્ષા|બસ/i,
  },
  {
    category: 'Medicine',
    keywords: /\b(medicine|meds|dawai|dawa|tablet|capsule|syrup|pharmacy|chemist|apollo|doctor|clinic|hospital|test|xray)\b|दवाई|दवा|डॉक्टर|દવા/i,
  },
  {
    category: 'Mobile',
    keywords: /\b(mobile|recharge|jio|airtel|vi|bsnl|sim|wifi|broadband|internet)\b|रिचार्ज|मोबाइल|રિચાર્જ/i,
  },
  {
    category: 'Education',
    keywords: /\b(school|college|tuition|fees|fee|books|book|copy|pen|stationary|stationery|exam|coaching)\b|फीस|स्कूल|किताब|ફી/i,
  },
  {
    category: 'Rent',
    keywords: /\b(rent|makaan|room\s*rent|flat\s*rent|pg|maintenance)\b|किराया|ભાડું/i,
  },
  {
    category: 'Entertainment',
    keywords: /\b(movie|cinema|pvr|inox|netflix|hotstar|prime|spotify|ott|game|outing)\b|फिल्म|मूवी/i,
  },
  {
    category: 'Shopping',
    keywords: /\b(kapde|clothes|shoes|amazon|flipkart|myntra|shopping|gift|bag)\b|कपड़े|शॉपिंग|ખરીદી/i,
  },
];

function detectCategoryAndSub(
  text: string,
  merchantRules?: Record<string, string>,
): { category: string; subcategory?: string } {
  if (merchantRules) {
    const lower = text.toLowerCase();
    for (const [merchant, cat] of Object.entries(merchantRules)) {
      if (merchant && lower.includes(merchant.toLowerCase())) {
        return { category: cat };
      }
    }
  }
  for (const rule of VOICE_CATEGORY_RULES) {
    if (rule.keywords.test(text)) {
      return { category: rule.category, subcategory: rule.subcategory };
    }
  }
  return { category: 'Other' };
}

function extractPaymentMethod(text: string): { method: PaymentMethod; explicit: boolean; cleaned: string } {
  let cleaned = text;
  if (/\b(gpay|google\s*pay|phonepe|paytm|bhim|upi)\b|यूपीआई|ગુગલ\s*પે/i.test(cleaned)) {
    cleaned = cleaned.replace(/\b(gpay|google\s*pay|phonepe|paytm|bhim|upi)\b|यूपीआई|ગુગલ\s*પે/gi, ' ');
    return { method: 'upi', explicit: true, cleaned };
  }
  if (/\b(credit\s*card|debit\s*card|card|visa|mastercard|rupay)\b|कार्ड|કાર્ડ/i.test(cleaned)) {
    cleaned = cleaned.replace(/\b(credit\s*card|debit\s*card|card|visa|mastercard|rupay)\b|कार्ड|કાર્ડ/gi, ' ');
    return { method: 'card', explicit: true, cleaned };
  }
  if (/\b(cash|nakad|naqad)\b|नकद|कैश|રોકડ/i.test(cleaned)) {
    cleaned = cleaned.replace(/\b(cash|nakad|naqad)\b|नकद|कैश|રોકડ/gi, ' ');
    return { method: 'cash', explicit: true, cleaned };
  }
  if (/\b(netbanking|neft|imps|rtgs)\b/i.test(cleaned)) {
    cleaned = cleaned.replace(/\b(netbanking|neft|imps|rtgs)\b/gi, ' ');
    return { method: 'netbanking', explicit: true, cleaned };
  }
  return { method: 'cash', explicit: false, cleaned };
}

function extractFirstAmount(text: string): { amount: number | null; matchText: string; count: number } {
  const matches = Array.from(
    text.matchAll(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?:\s*(k)\b)?(?:\s*\/-)?/gi),
  );
  if (matches.length === 0) return { amount: null, matchText: '', count: 0 };
  const first = matches[0]!;
  let val = Number(first[1]!.replace(/,/g, ''));
  if (first[2] && /^k$/i.test(first[2])) val *= 1000;
  return {
    amount: Number.isFinite(val) && val > 0 ? Math.round((val + Number.EPSILON) * 100) / 100 : null,
    matchText: first[0],
    count: matches.length,
  };
}

function cleanLabel(raw: string, fallback: string): string {
  const out = raw
    .replace(/(?:₹|rs\.?|inr)\s*/gi, ' ')
    .replace(/\/-/g, ' ')
    .replace(
      /\b(mein|me|main|ka|ki|ke|ko|se|ne|par|pe|for|on|in|spent|paid|gave|diya|diye|liya|liye|kiya|kiye|thi|tha|the|bhara|kharch|kharcha|hua|hui|hue|gaya|gaye|gayi|rupees|rupaye|rupaya|rs|inr|received|receive|aaya|aayi|mila|mili|nikale|bill|udhar|wapas|transfer)\b|में|का|की|के|को|से|ने|पर|खर्च|किया|किए|दिया|दिए|गए|हुई|हुआ|मिला|रुपये|रुपए|રૂપિયા/gi,
      ' ',
    )
    .replace(/[.,;!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out || out.length < 2) return fallback;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function matchAccountId(hint: string | null | undefined, accounts?: FinanceAccount[]): string | null {
  if (!hint || !accounts?.length) return null;
  const h = hint.toLowerCase();
  const found = accounts.find(
    (a) =>
      !a.isArchived &&
      (a.name.toLowerCase().includes(h) || (h === 'cash' && a.kind === 'cash') || (h === 'bank' && (a.kind === 'savings' || a.kind === 'current'))),
  );
  return found?.id ?? null;
}

function matchOpenUdhar(personName: string, udharEntries?: UdharEntry[]): UdharEntry | null {
  if (!personName || !udharEntries?.length) return null;
  const needle = personName.trim().toLowerCase();
  return (
    udharEntries.find(
      (u) =>
        u.status !== 'settled' &&
        u.personName.trim().toLowerCase() === needle &&
        u.principalAmount - u.repaidAmount > 0,
    ) ?? null
  );
}

/**
 * Deterministic, privacy-first, multi-language voice parser (EN, HI, HG, GU).
 * Never sends audio or transcripts to third-party AI services.
 */
export function parseVoiceUtterance(params: {
  transcript: string;
  referenceToday?: string;
  accounts?: FinanceAccount[];
  udharEntries?: UdharEntry[];
  merchantCategoryRules?: Record<string, string>;
  idPrefix?: string;
}): VoiceParseResult {
  const raw = (params.transcript || '').trim();
  if (!raw) return { status: 'empty' };

  const idPrefix = params.idPrefix || createVoiceBatchId();
  const detectedLanguage = detectLanguageHint(raw);
  const referenceToday = params.referenceToday || todayIso(DEFAULT_TIMEZONE);
  const normalized = normalizeSpokenIndianNumbers(raw);

  // 1. Active draft correction: "500 nahi 550 tha"
  const corrMatch = normalized.match(
    /(\d[\d,]*(?:\.\d{1,2})?)\s*(?:nahi|nahin|not|नहीं|નહિ)\s*(?:₹|rs\.?)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i,
  );
  if (corrMatch) {
    const oldAmount = Number(corrMatch[1]!.replace(/,/g, ''));
    const newAmount = Number(corrMatch[2]!.replace(/,/g, ''));
    if (Number.isFinite(newAmount) && newAmount > 0) {
      return {
        status: 'correction',
        oldAmount: Number.isFinite(oldAmount) ? oldAmount : null,
        newAmount,
        rawText: raw,
      };
    }
  }

  // 2. Recurring transaction: "Har mahine 5 tarikh ko 12000 rent"
  const recMatch = normalized.match(
    /\b(?:har\s+mahine|every\s+month|monthly)\b(?:.*?\b(\d{1,2})\s*(?:tarikh|tareekh|date|th|st|nd|rd))?/i,
  );
  if (recMatch) {
    const dayOfMonth = recMatch[1] ? Math.min(31, Math.max(1, Number(recMatch[1]))) : 1;
    const withoutRec = normalized
      .replace(/\b(?:har\s+mahine|every\s+month|monthly)\b/gi, ' ')
      .replace(/\b\d{1,2}\s*(?:tarikh|tareekh|date|th|st|nd|rd)(?:\s+ko)?\b/gi, ' ');
    const amt = extractFirstAmount(withoutRec);
    if (amt.amount) {
      const textNoAmt = withoutRec.replace(amt.matchText, ' ');
      const pm = extractPaymentMethod(textNoAmt);
      const { category, subcategory } = detectCategoryAndSub(pm.cleaned, params.merchantCategoryRules);
      const desc = cleanLabel(pm.cleaned, category);
      const year = Number(referenceToday.slice(0, 4));
      const month = Number(referenceToday.slice(5, 7));
      const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const dateIso = `${year}-${String(month).padStart(2, '0')}-${String(Math.min(dayOfMonth, maxDay)).padStart(2, '0')}`;
      return {
        status: 'ok',
        detectedLanguage,
        totalAmount: amt.amount,
        drafts: [
          {
            ...makeDraftIds(idPrefix, 'rec-0'),
            kind: 'recurring',
            description: desc,
            amount: amt.amount,
            category,
            subcategory,
            date: dateIso,
            paymentMethod: pm.explicit ? pm.method : 'upi',
            recurrenceFrequency: 'monthly',
            recurrenceDayOfMonth: dayOfMonth,
            confidence: 0.9,
            confidenceLevel: 'high',
            requiresConfirmation: true,
          },
        ],
      };
    }
  }

  const {
    date: globalDate,
    cleaned: afterDate,
    dateSource: globalDateSource,
    ambiguous: dateAmbiguous,
  } = extractVoiceDate(
    normalized,
    referenceToday,
  );

  // 3. ATM withdrawal -> Bank to Cash transfer (NOT an expense!)
  if (/\batm\b/i.test(afterDate) && /\b(nikale|nikala|withdrew|withdraw|withdrawal|cash)\b/i.test(afterDate)) {
    const amt = extractFirstAmount(afterDate);
    if (amt.amount) {
      const bankAcc = params.accounts?.find((a) => !a.isArchived && (a.kind === 'savings' || a.kind === 'current'));
      const cashAcc = params.accounts?.find((a) => !a.isArchived && a.kind === 'cash');
      return {
        status: 'ok',
        detectedLanguage,
        totalAmount: amt.amount,
        drafts: [
          {
            ...makeDraftIds(idPrefix, 'atm-0'),
            kind: 'transfer',
            description: 'ATM Cash Withdrawal',
            amount: amt.amount,
            category: 'Transfer',
            date: globalDate,
            accountHint: bankAcc?.name ?? 'Bank',
            accountId: bankAcc?.id ?? null,
            toAccountHint: cashAcc?.name ?? 'Cash',
            toAccountId: cashAcc?.id ?? null,
            paymentMethod: 'cash',
            confidence: 0.94,
            confidenceLevel: 'high',
            requiresConfirmation: true,
            ambiguityReason: dateAmbiguous,
          },
        ],
      };
    }
  }

  // 4. Internal Account Transfer: "SBI se HDFC mein 5000 transfer kiye"
  const transferMatch = afterDate.match(
    /\b([a-z][a-z0-9\s]{1,18}?)\s+se\s+([a-z][a-z0-9\s]{1,18}?)\s+(?:mein|me|to|main)\b.*?\btransfer\b/i,
  );
  if (transferMatch || (/\btransfer\b/i.test(afterDate) && /\bse\b/i.test(afterDate))) {
    const amt = extractFirstAmount(afterDate);
    if (amt.amount) {
      const fromHint = transferMatch?.[1]?.trim() || 'Source Account';
      const toHint = transferMatch?.[2]?.trim() || 'Destination Account';
      return {
        status: 'ok',
        detectedLanguage,
        totalAmount: amt.amount,
        drafts: [
          {
            ...makeDraftIds(idPrefix, 'trf-0'),
            kind: 'transfer',
            description: `Transfer: ${fromHint} → ${toHint}`,
            amount: amt.amount,
            category: 'Transfer',
            date: globalDate,
            accountHint: fromHint,
            accountId: matchAccountId(fromHint, params.accounts),
            toAccountHint: toHint,
            toAccountId: matchAccountId(toHint, params.accounts),
            paymentMethod: 'netbanking',
            confidence: 0.9,
            confidenceLevel: 'high',
            requiresConfirmation: true,
            ambiguityReason: dateAmbiguous,
          },
        ],
      };
    }
  }

  // 5. Loan / Udhar Given: "Ramesh ko 2000 udhar diye"
  const udharGivenMatch = afterDate.match(
    /^\s*([a-z\u0900-\u097F]+)\s+(?:ko|to|को)\s+.*?\b(?:udhar|loan|lent)\b/i,
  );
  if (udharGivenMatch && /\b(diye|diya|given|lent|di)\b|दिए|दिया/i.test(afterDate)) {
    const amt = extractFirstAmount(afterDate);
    if (amt.amount) {
      const person = udharGivenMatch[1]!.charAt(0).toUpperCase() + udharGivenMatch[1]!.slice(1);
      const pm = extractPaymentMethod(afterDate);
      return {
        status: 'ok',
        detectedLanguage,
        totalAmount: amt.amount,
        drafts: [
          {
            ...makeDraftIds(idPrefix, 'loan-g-0'),
            kind: 'loan_given',
            description: `Udhar given to ${person}`,
            amount: amt.amount,
            category: 'Udhar',
            date: globalDate,
            personName: person,
            paymentMethod: pm.explicit ? pm.method : 'cash',
            confidence: 0.92,
            confidenceLevel: 'high',
            requiresConfirmation: true,
            ambiguityReason: dateAmbiguous,
          },
        ],
      };
    }
  }

  // 6. Loan / Udhar Received: "Rajesh se 5000 udhar liye"
  const udharRecvMatch = afterDate.match(
    /^\s*([a-z\u0900-\u097F]+)\s+(?:se|from|से)\s+.*?\b(?:udhar|loan|borrowed)\b/i,
  );
  if (udharRecvMatch && /\b(liye|liya|borrowed|received|li)\b|लिए|लिया/i.test(afterDate)) {
    const amt = extractFirstAmount(afterDate);
    if (amt.amount) {
      const person = udharRecvMatch[1]!.charAt(0).toUpperCase() + udharRecvMatch[1]!.slice(1);
      const pm = extractPaymentMethod(afterDate);
      return {
        status: 'ok',
        detectedLanguage,
        totalAmount: amt.amount,
        drafts: [
          {
            ...makeDraftIds(idPrefix, 'loan-r-0'),
            kind: 'loan_received',
            description: `Udhar received from ${person}`,
            amount: amt.amount,
            category: 'Udhar',
            date: globalDate,
            personName: person,
            paymentMethod: pm.explicit ? pm.method : 'cash',
            confidence: 0.92,
            confidenceLevel: 'high',
            requiresConfirmation: true,
            ambiguityReason: dateAmbiguous,
          },
        ],
      };
    }
  }

  // 7. Loan Repayment: "Ramesh ne 500 wapas diye"
  const repayMatch = afterDate.match(
    /^\s*([a-z\u0900-\u097F]+)\s+(?:ne|ने)\s+.*?\b(?:wapas|vaapas|repaid|returned|return)\b/i,
  );
  if (repayMatch) {
    const amt = extractFirstAmount(afterDate);
    if (amt.amount) {
      const person = repayMatch[1]!.charAt(0).toUpperCase() + repayMatch[1]!.slice(1);
      const matched = matchOpenUdhar(person, params.udharEntries);
      const pm = extractPaymentMethod(afterDate);
      return {
        status: 'ok',
        detectedLanguage,
        totalAmount: amt.amount,
        drafts: [
          {
            ...makeDraftIds(idPrefix, 'repay-0'),
            kind: 'loan_repayment',
            description: matched
              ? `Repayment from ${person} (Udhar balance ₹${(matched.principalAmount - matched.repaidAmount).toLocaleString('en-IN')})`
              : `Loan repayment from ${person}`,
            amount: amt.amount,
            category: 'Udhar',
            date: globalDate,
            personName: person,
            matchedUdharId: matched?.id ?? null,
            matchedUdharBalance: matched
              ? Math.max(0, matched.principalAmount - matched.repaidAmount)
              : null,
            paymentMethod: pm.explicit ? pm.method : 'cash',
            confidence: matched ? 0.95 : 0.85,
            confidenceLevel: matched ? 'high' : 'medium',
            requiresConfirmation: true,
            ambiguityReason: dateAmbiguous,
          },
        ],
      };
    }
  }

  // 8. Multi-transaction Expense / Income parsing
  const pmGlobal = extractPaymentMethod(afterDate);
  // Reject trailing dangling conjunction (e.g. "Nashta 62 aur") instead of dropping an incomplete item
  if (/(?:,|\+|&|;|\baur\b|\band\b|और|અને)\s*$/i.test(pmGlobal.cleaned.trim())) {
    return {
      status: 'needs_clarification',
      prompt: 'Incomplete entry detected. Please repeat all items with their amounts.',
      drafts: [],
    };
  }
  const segments = pmGlobal.cleaned
    .split(/\s*(?:,|\+|&|;|\baur\b|\band\b|और|અને)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const drafts: VoiceTransactionDraft[] = [];
  const missingAmountSegments: string[] = [];

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const segPm = extractPaymentMethod(seg);
    const activeMethod = segPm.explicit
      ? segPm.method
      : pmGlobal.explicit
        ? pmGlobal.method
        : 'cash';
    const amt = extractFirstAmount(segPm.cleaned);
    if (amt.count === 0) {
      const meaningful = cleanLabel(segPm.cleaned, '');
      if (meaningful.length >= 2) {
        missingAmountSegments.push(meaningful);
      }
      continue;
    }
    if (amt.count > 1 || !amt.amount) {
      return {
        status: 'needs_clarification',
        prompt: `Found multiple or unclear amounts in "${seg}". Please say one amount per item.`,
        drafts: [],
      };
    }

    const textNoAmt = segPm.cleaned.replace(amt.matchText, ' ').trim();
    const hasIncomeCue =
      /\b(salary|income|bonus|received|credited|aaya|aayi|mila|mili|earned|pagar)\b|वेतन|सैलरी|आय|मिला|मिली|પગાર|મળ્યા/i.test(
        textNoAmt,
      );
    const hasExpenseCue =
      /\b(spent|paid|kharch|kharcha|gaya|gaye|gayi|diya|diye|bhara|bought|liya|liye)\b|खर्च|दिया|दिए|गए|भरा|ખર્ચ|આપ્યા/i.test(
        textNoAmt,
      );
    const detectedExpenseCat = detectCategoryAndSub(textNoAmt, params.merchantCategoryRules);
    const hasRefundCue = /\b(refund|cashback|reimburs\w*)\b|रिफंड|કેશબેક/i.test(textNoAmt);
    const ambiguousDirection =
      (hasIncomeCue && hasExpenseCue) ||
      (hasIncomeCue && detectedExpenseCat.category !== 'Other' && !hasRefundCue);

    const isIncome = hasIncomeCue && !ambiguousDirection;
    const { category, subcategory } = isIncome
      ? { category: 'Salary', subcategory: undefined }
      : detectedExpenseCat;

    const realDesc = cleanLabel(textNoAmt, '');
    const descFallback = subcategory || category;
    const rawDesc = realDesc || descFallback;
    const description =
      category === 'Grocery' && /દૂધ/i.test(textNoAmt)
        ? 'Milk'
        : rawDesc;

    const directionAmbiguity = ambiguousDirection
      ? 'Unclear whether this is income or an expense — please review before saving.'
      : undefined;
    const ambiguityReason = directionAmbiguity || dateAmbiguous;
    const hasRealDesc = realDesc.length >= 2 || (category === 'Grocery' && /દૂધ/i.test(textNoAmt));
    const confidence =
      ambiguousDirection
        ? 0.55
        : hasRealDesc && !dateAmbiguous
          ? 0.92
          : hasRealDesc && globalDateSource === 'kal_default_yesterday'
            ? 0.88
            : 0.65;
    drafts.push({
      ...makeDraftIds(idPrefix, i),
      kind: isIncome ? 'income' : 'expense',
      description,
      amount: amt.amount,
      category,
      subcategory,
      date: globalDate,
      dateSource: globalDateSource,
      paymentMethod: activeMethod,
      confidence,
      confidenceLevel: confidence >= 0.85 ? 'high' : confidence >= 0.6 ? 'medium' : 'low',
      requiresConfirmation: Boolean(ambiguityReason) || confidence < 0.75,
      ambiguityReason,
    });
  }

  if (drafts.length === 0) {
    return {
      status: 'needs_clarification',
      prompt: 'Could not detect an amount. Try saying "Aaj petrol 500" or "Chai 20 aur samosa 30".',
      drafts: [],
    };
  }

  if (missingAmountSegments.length > 0) {
    return {
      status: 'needs_clarification',
      prompt: `Missing amount for "${missingAmountSegments.join(', ')}". Please repeat clearly with an amount for each item.`,
      drafts,
    };
  }

  const totalAmount = drafts.reduce((s, d) => s + Math.round(d.amount * 100), 0) / 100;
  return { status: 'ok', drafts, totalAmount, detectedLanguage };
}
