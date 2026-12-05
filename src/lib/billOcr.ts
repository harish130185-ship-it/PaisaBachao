export interface ExtractedBillLine {
  name: string;
  quantity: number;
  price: number;
  confidence: number;
}

export interface ParsedBillResult {
  storeName: string;
  billDate: string | null;
  totalAmount: number | null;
  suggestedCategory: string;
  overallConfidence: number;
  lowConfidence: boolean;
  items: ExtractedBillLine[];
  rawText: string;
}

const CATEGORY_HINTS: Array<{ category: string; keywords: RegExp }> = [
  {
    category: 'Grocery',
    keywords: /\b(mart|supermarket|kirana|dmart|reliance|bigbasket|blinkit|zepto|jiomart|atta|rice|milk|dal|oil|sugar|bread|paneer|sabzi|grocery)\b/i,
  },
  {
    category: 'Health',
    keywords: /\b(pharmacy|chemist|medplus|apollo|pharmeasy|1mg|clinic|hospital|tablet|capsule|syrup|medical)\b/i,
  },
  {
    category: 'Electricity',
    keywords: /\b(electricity|power|bescom|msedcl|tata power|adani electricity|kwh|meter|billdesk)\b/i,
  },
  {
    category: 'Travel',
    keywords: /\b(petrol|diesel|fuel|hpcl|bpcl|iocl|uber|ola|rapido|metro|irctc|toll|parking)\b/i,
  },
  {
    category: 'Shopping',
    keywords: /\b(fashion|apparel|trends|max|westside|electronics|croma|amazon|flipkart|myntra)\b/i,
  },
];

function normalizeIndianDate(raw: string): string | null {
  const slashOrDash = raw.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/);
  if (slashOrDash) {
    const day = Number(slashOrDash[1]);
    const month = Number(slashOrDash[2]);
    let year = Number(slashOrDash[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2099) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const iso = raw.match(/\b(20\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const monthNames: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  };
  const named = raw.match(/\b(\d{1,2})[\s\-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,\-]+(20\d{2})\b/i);
  if (named) {
    const day = Number(named[1]);
    const month = monthNames[named[2].toLowerCase().slice(0, 3)];
    const year = Number(named[3]);
    if (month && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseBillOcrText(
  rawText: string,
  lineConfidences: number[] = [],
  overallConfidence = 80,
): ParsedBillResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Store name: first line that isn't a GSTIN, phone, or generic invoice header
  let storeName = '';
  for (const line of lines.slice(0, 5)) {
    if (
      /^(tax\s*invoice|invoice|receipt|cash\s*memo|gstin|gst\s*no|phone|tel|date)/i.test(line) ||
      line.length < 3
    ) {
      continue;
    }
    storeName = line.replace(/[^a-zA-Z0-9\s&.'\-]/g, '').trim();
    if (storeName.length >= 3) break;
  }

  let billDate: string | null = null;
  for (const line of lines) {
    const parsedDate = normalizeIndianDate(line);
    if (parsedDate) {
      billDate = parsedDate;
      break;
    }
  }

  // Total amount extraction
  let totalAmount: number | null = null;
  const totalRegex =
    /(?:grand\s*total|net\s*payable|net\s*amount|total\s*payable|bill\s*amount|total)\s*[:=\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i;

  for (let i = lines.length - 1; i >= 0; i--) {
    const match = lines[i].match(totalRegex);
    if (match) {
      const val = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0) {
        totalAmount = val;
        break;
      }
    }
  }

  // Line items extraction: "<name> <optional qty> <price>"
  const items: ExtractedBillLine[] = [];
  const skipLineRegex =
    /(total|subtotal|sub-total|gst|cgst|sgst|discount|round\s*off|cash|upi|card|change|thank\s*you|invoice|gstin|date)/i;

  lines.forEach((line, idx) => {
    if (skipLineRegex.test(line)) return;
    const match = line.match(/^([A-Za-z][A-Za-z0-9\s.&'/\-]{2,40}?)\s+(?:(\d+(?:\.\d+)?)\s*(?:x|pcs|kg|g|l|ml|pk)?\s+)?(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d{1,2})?)$/i);
    if (!match) return;
    const name = match[1].trim();
    const qty = match[2] ? Math.max(1, Number(match[2])) : 1;
    const price = Number(match[3]);
    if (!Number.isFinite(price) || price <= 0 || price > 100000) return;

    const conf =
      lineConfidences[idx] !== undefined ? Math.round(lineConfidences[idx]) : Math.round(overallConfidence);

    items.push({
      name,
      quantity: qty,
      price,
      confidence: conf,
    });
  });

  if (totalAmount === null && items.length > 0) {
    totalAmount = Math.round(items.reduce((s, it) => s + it.price, 0) * 100) / 100;
  }

  let suggestedCategory = 'Other';
  for (const hint of CATEGORY_HINTS) {
    if (hint.keywords.test(rawText)) {
      suggestedCategory = hint.category;
      break;
    }
  }

  const normalizedOverall = Math.round(Math.max(0, Math.min(100, overallConfidence)));
  return {
    storeName: storeName || 'Local Store',
    billDate,
    totalAmount,
    suggestedCategory,
    overallConfidence: normalizedOverall,
    lowConfidence: normalizedOverall < 70 || items.some((it) => it.confidence < 70),
    items,
    rawText,
  };
}

export async function runLocalBillOcr(
  file: File,
  onProgress?: (progress: number) => void,
): Promise<ParsedBillResult> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
        onProgress(Math.round(m.progress * 100));
      }
    },
  });

  try {
    const result = await worker.recognize(file);
    const data = result.data as unknown as {
      text: string;
      confidence: number;
      lines?: Array<{ confidence: number }>;
    };
    const lineConfidences = Array.isArray(data.lines)
      ? data.lines.map((l) => l.confidence ?? data.confidence)
      : [];
    return parseBillOcrText(data.text || '', lineConfidences, data.confidence ?? 0);
  } finally {
    await worker.terminate();
  }
}
