import type { PaymentMethod } from '@/types/domain';
import { DEFAULT_TIMEZONE, todayIso } from './format';

export interface ParsedTransactionDraft {
  id: string;
  kind: 'expense' | 'income';
  description: string;
  amount: number;
  category: string;
  paymentMethod: PaymentMethod;
  date: string;
  confidence: 'high' | 'medium';
}

export interface NlParseResult {
  status: 'ok' | 'needs_clarification' | 'empty';
  drafts: ParsedTransactionDraft[];
  clarificationPrompt?: string;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const CATEGORY_RULES: Array<{ category: string; keywords: RegExp }> = [
  {
    category: 'Petrol',
    keywords: /\b(petrol|diesel|fuel|cng|tanki|pump|hpcl|bpcl|iocl)\b|पेट्रोल|डीज़ल/i,
  },
  {
    category: 'Travel',
    keywords: /\b(auto|rickshaw|cab|uber|ola|rapido|metro|bus|train|ticket|toll|parking|fare|travel|kiraya)\b|ऑटो|मेट्रो|टिकट/i,
  },
  {
    category: 'Grocery',
    keywords: /\b(doodh|dudh|milk|sabji|sabzi|vegetables|atta|rice|chawal|dal|daal|sugar|chini|oil|tel|salt|namak|paneer|curd|dahi|bread|ration|grocery|kirana|fruits|phal)\b|दूध|सब्जी|सब्ज़ी|आटा|चावल|दाल|राशन/i,
  },
  {
    category: 'Food',
    keywords: /\b(chai|tea|coffee|samosa|lunch|dinner|breakfast|nashta|khana|restaurant|hotel|zomato|swiggy|pizza|burger|thali|tiffin|mithai|ice\s*cream)\b|खाना|चाय|नाश्ता/i,
  },
  {
    category: 'Medicine',
    keywords: /\b(medicine|meds|dawai|dawa|tablet|capsule|syrup|pharmacy|chemist|apollo|doctor|clinic|hospital|test|xray)\b|दवाई|दवा|डॉक्टर/i,
  },
  {
    category: 'Electricity',
    keywords: /\b(electricity|bijli|power|meter|light\s*bill|bescom|msedcl)\b|बिजली/i,
  },
  {
    category: 'Mobile',
    keywords: /\b(mobile|recharge|jio|airtel|vi|bsnl|sim|wifi|broadband|internet)\b|रिचार्ज|मोबाइल/i,
  },
  {
    category: 'Education',
    keywords: /\b(school|college|tuition|fees|fee|books|book|copy|pen|stationary|stationery|exam|coaching)\b|फीस|स्कूल|किताब/i,
  },
  {
    category: 'Rent',
    keywords: /\b(rent|makaan|room\s*rent|flat\s*rent|pg|maintenance)\b|किराया/i,
  },
  {
    category: 'Entertainment',
    keywords: /\b(movie|cinema|pvr|inox|netflix|hotstar|prime|spotify|ott|game|outing)\b|फिल्म|मूवी/i,
  },
  {
    category: 'Shopping',
    keywords: /\b(kapde|clothes|shoes|amazon|flipkart|myntra|shopping|gift|bag)\b|कपड़े|शॉपिंग/i,
  },
];

function shiftDateIso(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function extractDateFromText(text: string, referenceToday: string): {
  date: string;
  cleaned: string;
} {
  let working = text;
  let date = referenceToday;

  // Explicit DD Month (e.g. "12 December ko", "5 dec")
  const namedMatch = working.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(20\d{2}))?(?:\s+ko)?\b/i,
  );
  if (namedMatch) {
    const day = Number(namedMatch[1]);
    const month = MONTH_MAP[namedMatch[2].toLowerCase()];
    const year = namedMatch[3] ? Number(namedMatch[3]) : Number(referenceToday.slice(0, 4));
    if (month && day >= 1 && day <= 31) {
      date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      working = working.replace(namedMatch[0], ' ');
      return { date, cleaned: working };
    }
  }

  // Numeric DD/MM or DD-MM-YYYY
  const numericMatch = working.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](20\d{2}))?\b/);
  if (numericMatch) {
    const day = Number(numericMatch[1]);
    const month = Number(numericMatch[2]);
    const year = numericMatch[3] ? Number(numericMatch[3]) : Number(referenceToday.slice(0, 4));
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      working = working.replace(numericMatch[0], ' ');
      return { date, cleaned: working };
    }
  }

  // Relative Hindi/Hinglish/English words
  if (/\b(today|aaj)\b|आज/i.test(working)) {
    date = referenceToday;
    working = working.replace(/\b(today|aaj)\b|आज/gi, ' ');
  } else if (/\b(yesterday|kal)\b|कल/i.test(working)) {
    date = shiftDateIso(referenceToday, -1);
    working = working.replace(/\b(yesterday|kal)\b|कल/gi, ' ');
  } else if (/\b(parso|day before yesterday)\b|परसों/i.test(working)) {
    date = shiftDateIso(referenceToday, -2);
    working = working.replace(/\b(parso|day before yesterday)\b|परसों/gi, ' ');
  }

  return { date, cleaned: working };
}

function extractPaymentMethod(text: string): { method: PaymentMethod; cleaned: string } {
  let method: PaymentMethod = 'upi';
  let cleaned = text;
  let found = false;

  if (/\b(upi|gpay|google\s*pay|phonepe|paytm|bhim)\b|यूपीआई/i.test(cleaned)) {
    method = 'upi';
    found = true;
    cleaned = cleaned.replace(/\b(upi|gpay|google\s*pay|phonepe|paytm|bhim)\b|यूपीआई/gi, ' ');
  } else if (/\b(cash|nakad|naqad)\b|नकद|कैश/i.test(cleaned)) {
    method = 'cash';
    found = true;
    cleaned = cleaned.replace(/\b(cash|nakad|naqad)\b|नकद|कैश/gi, ' ');
  } else if (/\b(card|credit\s*card|debit\s*card|visa|mastercard|rupay)\b|कार्ड/i.test(cleaned)) {
    method = 'card';
    found = true;
    cleaned = cleaned.replace(/\b(card|credit\s*card|debit\s*card|visa|mastercard|rupay)\b|कार्ड/gi, ' ');
  } else if (/\b(netbanking|neft|imps|rtgs|bank\s*transfer)\b/i.test(cleaned)) {
    method = 'netbanking';
    found = true;
    cleaned = cleaned.replace(/\b(netbanking|neft|imps|rtgs|bank\s*transfer)\b/gi, ' ');
  }

  return { method: found ? method : 'other', cleaned };
}

function detectCategory(text: string): string {
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.test(text)) return rule.category;
  }
  return 'Other';
}

function parseIndianNumber(raw: string, suffix?: string): number {
  const num = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(num)) return NaN;
  if (suffix && /^k$/i.test(suffix)) return num * 1000;
  return num;
}

const STOPWORDS_REGEX =
  /\b(mein|me|main|ka|ki|ke|ko|se|par|pe|for|on|in|spent|paid|gave|diya|diye|liya|liye|kiya|kiye|kharch|kharcha|hua|hui|hue|rupees|rupaye|rs|inr|received|receive|aaya|aayi|mila|mili)\b|में|का|की|के|को|से|पर|खर्च|किए|दिया|दिए|हुई|हुआ|मिला|रुपये/gi;

function cleanDescription(raw: string, fallbackCategory: string): string {
  const stripped = raw
    .replace(/(?:₹|rs\.?|inr)\s*/gi, ' ')
    .replace(/\/-/g, ' ')
    .replace(STOPWORDS_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped || stripped.length < 2) return fallbackCategory;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

/**
 * Parses natural language English, Hindi, or Hinglish expense/income text locally
 * without requiring any paid external AI API.
 */
export function parseNaturalLanguageTransactions(
  input: string,
  referenceToday = todayIso(DEFAULT_TIMEZONE),
): NlParseResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { status: 'empty', drafts: [] };
  }

  const { date: globalDate, cleaned: afterDate } = extractDateFromText(trimmed, referenceToday);
  const { method: globalMethod, cleaned: afterMethod } = extractPaymentMethod(afterDate);

  // Split multi-item sentences on "aur", "and", ",", "+", "&", ";"
  const rawSegments = afterMethod
    .split(/\s*(?:,|\+|&|;|\baur\b|\band\b|और)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const drafts: ParsedTransactionDraft[] = [];

  for (let idx = 0; idx < rawSegments.length; idx++) {
    const seg = rawSegments[idx];
    const segMethod = extractPaymentMethod(seg);
    const activeMethod = segMethod.method !== 'other' ? segMethod.method : globalMethod;
    const segText = segMethod.cleaned;

    // Match numbers (supports ₹500, 1,200.50, 50k, 500/- without matching "500 kharch" as 500k)
    const numMatches = Array.from(
      segText.matchAll(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?:\s*(k)\b)?(?:\s*\/-)?/gi),
    );

    if (numMatches.length === 0) {
      // Check if user wrote multiple items with no amount yet
      continue;
    }

    if (numMatches.length > 1) {
      // Never silently guess when multiple ambiguous numbers appear in one clause
      return {
        status: 'needs_clarification',
        drafts: [],
        clarificationPrompt: `Found multiple amounts in "${seg}". Please separate items with "aur" / comma, e.g. "Doodh 60 aur Sabzi 120".`,
      };
    }

    const match = numMatches[0];
    const amount = parseIndianNumber(match[1], match[2]);
    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        status: 'needs_clarification',
        drafts: [],
        clarificationPrompt: `Please enter a valid positive amount in "${seg}".`,
      };
    }

    const isIncome =
      /\b(salary|income|bonus|received|receive|credited|aaya|aayi|mila|mili|earned|refund|cashback)\b|वेतन|सैलरी|आय|मिला|हुई/i.test(
        segText,
      );

    const textWithoutNum = segText.replace(match[0], ' ').trim();
    const category = isIncome ? 'Salary' : detectCategory(textWithoutNum);
    const description = cleanDescription(textWithoutNum, isIncome ? 'Income' : category);

    drafts.push({
      id: `nl-${Date.now()}-${idx}`,
      kind: isIncome ? 'income' : 'expense',
      description,
      amount: Math.round(amount * 100) / 100,
      category,
      paymentMethod: activeMethod === 'other' ? 'upi' : activeMethod,
      date: globalDate,
      confidence: textWithoutNum.length >= 2 ? 'high' : 'medium',
    });
  }

  if (drafts.length === 0) {
    return {
      status: 'needs_clarification',
      drafts: [],
      clarificationPrompt:
        'Could not find an amount. Try typing like: "Petrol 500 UPI" or "Kal doodh 60 aur sabji 120".',
    };
  }

  return { status: 'ok', drafts };
}
