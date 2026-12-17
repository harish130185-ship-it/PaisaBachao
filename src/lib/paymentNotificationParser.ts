import type { ExpenseEntry, PaymentMethod } from '@/types/domain';
import { DEFAULT_TIMEZONE, todayIso } from './format';
import { toPaise } from './finance';

export interface SupportedPaymentSource {
  id: string;
  label: string;
  packageNames: string[];
  defaultMethod: PaymentMethod;
}

/**
 * Explicit allowlist of supported Indian payment & bank apps.
 * Messaging, SMS/OTP, email, and arbitrary apps are strictly excluded.
 */
export const SUPPORTED_PAYMENT_SOURCES: SupportedPaymentSource[] = [
  {
    id: 'gpay',
    label: 'Google Pay',
    packageNames: ['com.google.android.apps.nbu.paisa.user'],
    defaultMethod: 'upi',
  },
  {
    id: 'phonepe',
    label: 'PhonePe',
    packageNames: ['com.phonepe.app'],
    defaultMethod: 'upi',
  },
  {
    id: 'paytm',
    label: 'Paytm',
    packageNames: ['net.one97.paytm'],
    defaultMethod: 'upi',
  },
  {
    id: 'bhim',
    label: 'BHIM UPI',
    packageNames: ['in.org.npci.upiapp'],
    defaultMethod: 'upi',
  },
  {
    id: 'amazonpay',
    label: 'Amazon Pay',
    packageNames: ['in.amazon.mShop.android.shopping'],
    defaultMethod: 'upi',
  },
  {
    id: 'cred',
    label: 'CRED',
    packageNames: ['com.dreamplug.androidapp'],
    defaultMethod: 'card',
  },
  {
    id: 'hdfc',
    label: 'HDFC Bank',
    packageNames: ['com.snapwork.hdfc'],
    defaultMethod: 'netbanking',
  },
  {
    id: 'icici',
    label: 'ICICI Bank',
    packageNames: ['com.csam.icici.bank.imobile'],
    defaultMethod: 'netbanking',
  },
  {
    id: 'sbi',
    label: 'SBI',
    packageNames: ['com.sbi.lotusintouch', 'com.sbi.upi'],
    defaultMethod: 'netbanking',
  },
  {
    id: 'axis',
    label: 'Axis Bank',
    packageNames: ['com.axis.mobile'],
    defaultMethod: 'netbanking',
  },
  {
    id: 'kotak',
    label: 'Kotak Bank',
    packageNames: [
      'com.msf.kbank.mobile',
      'com.kotak811mobilebankingapp.instantsavingsupiscanandpay',
    ],
    defaultMethod: 'netbanking',
  },
  {
    id: 'bob',
    label: 'Bank of Baroda',
    packageNames: [
      'com.bankofbaroda.mconnect',
      'com.bob.bobworld',
    ],
    defaultMethod: 'netbanking',
  },
];

export interface ReviewTransactionDraft {
  id: string;
  amount: number;
  merchant: string; // Empty string '' when unknown or redacted — never guessed
  sourceAppId: string;
  sourceLabel: string;
  mergedSources: string[];
  paymentMethod: PaymentMethod;
  category: string;
  occurredAt: string; // ISO string (alert receive/paste time — NOT used as display transaction date)
  date: string; // YYYY-MM-DD (Asia/Kolkata), or '' when missing/unclear
  dateNeedsConfirmation?: boolean;
  dateSource?: 'alert_text' | 'notification_time' | 'inferred_year' | 'user_confirmed' | 'missing';
  refHash: string | null; // SHA-256 prefix digest of verified UTR/Ref ONLY
  mergedRefHashes: string[];
  possibleDuplicate: boolean;
  duplicateGroupId: string | null;
  duplicateReason: 'pending_match' | 'existing_expense' | null;
  duplicateResolution?: 'separate' | null;
  approvalClientMutationId: string;
  notes?: string;
  status: 'pending';
}

export interface DuplicateComparisonItem {
  kind: 'pending_alert' | 'existing_expense';
  id: string;
  amount: number;
  date: string;
  merchant: string;
  sourceLabel: string;
  paymentMethod?: PaymentMethod;
}

export interface NotificationAlertInput {
  packageName: string;
  title?: string | null;
  text?: string | null;
  timestampMs?: number;
  enabledSourceIds: string[];
  availableCategories?: string[];
  timeZone?: string;
}

export const DUPLICATE_WINDOW_MS = 15 * 60 * 1000;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Pure synchronous SHA-256 hex digest (UTF-8) matching JVM MessageDigest("SHA-256").
 * Used strictly on normalized payment reference IDs so raw references are never stored.
 */
export function sha256HexPrefix(input: string, length = 24): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const high = Math.floor(bitLen / 0x100000000);
  const low = bitLen >>> 0;
  view.setUint32(paddedLen - 8, high, false);
  view.setUint32(paddedLen - 4, low, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const hex = [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
  return hex.slice(0, length);
}

const OTP_BLOCK_RE =
  /\b(otp|one[\s-]?time[\s-]?password|verification\s+code|login\s+code|security\s+code|mpin|upi\s*pin|cvv|2fa|passcode|do\s+not\s+share|secret\s+code|reset\s+password|enter\s+code)\b/i;

const INCOMING_BLOCK_RE =
  /\b(received|credited|deposited|sent\s+you|paid\s+you|added\s+to\s+your|credit\s+alert|cashback|reward|won\s+₹|won\s+rs)\b/i;

const REFUND_BLOCK_RE =
  /\b(refund|refunded|reversal|reversed|auto[\s-]?reversal|chargeback|money\s+back)\b/i;

const REQUEST_BLOCK_RE =
  /\b(request(?:ed|ing)?|collect\s+request|approve\s+payment|mandate\s+created|autopay\s+scheduled|payment\s+reminder|bill\s+generated|due\s+on|will\s+be\s+debited|to\s+pay\s+click)\b/i;

const FAILED_OR_PENDING_BLOCK_RE =
  /\b(failed|declined|unsuccessful|pending|processing|initiated|in\s+progress|cancelled|canceled|timed?\s*out|expired|not\s+completed|could\s+not|unable\s+to|insufficient|rejected|on\s+hold)\b/i;

const OUTGOING_SUCCESS_RE =
  /\b(paid|debited|spent|sent|transferred|purchase\s+of|payment\s+successful|txn\s+successful|completed)\b/i;

const CURRENCY_AMOUNT_RE =
  /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;

const VERIFIED_REF_RE =
  /\b(?:utr(?:\s*no\.?)?|upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?|\s*id)?|reference(?:\s*no\.?|\s*id)?|rrn|txn\s*id|transaction\s*id)\s*[:#\-]?\s*([a-z0-9]{8,24})\b/i;

const MERCHANT_EXTRACT_PATTERNS: RegExp[] = [
  /\bpaid\s+(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+to\s+([^,|\n]{2,80})/i,
  /\bsent\s+(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+to\s+([^,|\n]{2,80})/i,
  /\bspent\s+(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+(?:at|on)\s+([^,|\n]{2,80})/i,
  /\bdebited.*?\b(?:to|at|towards|info:?)\s+([^,|\n]{2,80})/i,
  /\bto\s+([^,|\n]{2,80})/i,
  /\bat\s+([^,|\n]{2,80})/i,
];

const MERCHANT_STOP_RE =
  /\b(on|via|ref|utr|rrn|txn|transaction|using|from|a\/c|acct|account|card|upi|bal|avl|available|if\s+not|not\s+you|successful|successfully|completed|ending)\b/i;

const CATEGORY_KEYWORD_MAP: Array<{ category: string; pattern: RegExp }> = [
  { category: 'Grocery', pattern: /\b(blinkit|zepto|instamart|bigbasket|dmart|jiomart|grocer|kirana|mart|supermarket)\b/i },
  { category: 'Food', pattern: /\b(swiggy|zomato|restaurant|cafe|coffee|bakery|hotel|dhaba|pizza|burger|starbucks)\b/i },
  { category: 'Petrol', pattern: /\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian\s*oil|shell|bharat\s*petro)\b/i },
  { category: 'Travel', pattern: /\b(uber|ola|rapido|irctc|metro|indigo|makemytrip|redbus|toll|fastag)\b/i },
  { category: 'Medicine', pattern: /\b(apollo|pharmeasy|1mg|medplus|pharmacy|chemist|hospital|clinic|medical)\b/i },
  { category: 'Electricity', pattern: /\b(bescom|mahavitaran|tata\s*power|electricity|power\s*bill|bses|adani\s*elec)\b/i },
  { category: 'Mobile', pattern: /\b(jio|airtel|vodafone|bsnl|recharge|broadband|fibernet)\b/i },
  { category: 'Shopping', pattern: /\b(amazon|flipkart|myntra|ajio|meesho|nykaa|croma|reliance\s*digital)\b/i },
  { category: 'Entertainment', pattern: /\b(netflix|spotify|hotstar|prime\s*video|bookmyshow|pvr|inox|youtube)\b/i },
];

export function findSupportedSourceByPackage(packageName: string): SupportedPaymentSource | null {
  const pkg = (packageName || '').trim();
  if (!pkg) return null;
  return SUPPORTED_PAYMENT_SOURCES.find((src) => src.packageNames.includes(pkg)) ?? null;
}

/**
 * Removes UPI IDs, account/card numbers, phone numbers, and OTP-like digit strings.
 * If merchant is unknown or fully sensitive, returns '' (editable blank).
 */
export function sanitizeMerchantName(raw?: string | null): string {
  if (!raw) return '';
  let cleaned = raw.trim();

  // Strip full UPI IDs before sentence-period splitting so "name.12@okbank" is completely removed
  cleaned = cleaned.replace(/\S+@\S+/g, ' ');

  // Truncate at sentence boundary (period followed by space or end)
  const sentIdx = cleaned.search(/\.(?:\s|$)/);
  if (sentIdx !== -1) {
    cleaned = cleaned.slice(0, sentIdx).trim();
  }

  // Truncate at metadata delimiters (ref, utr, on date, from a/c, etc.)
  const stopMatch = cleaned.match(MERCHANT_STOP_RE);
  if (stopMatch && typeof stopMatch.index === 'number') {
    cleaned = cleaned.slice(0, stopMatch.index).trim();
  }

  // Strip masked account/card fragments and long digit sequences
  cleaned = cleaned
    .replace(/\b(?:x+|\*{2,})\s*\d{2,6}\b/gi, '')
    .replace(/\b\+?\d[\d\s\-]{5,}\d\b/g, '')
    .replace(/[^\p{L}\p{N}\s&'.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:;,./]+|[\s\-–—:;,./]+$/g, '')
    .trim();

  if (cleaned.length < 2) return '';
  // Reject generic placeholders
  if (/^(your|account|bank|a\/c|card|upi|merchant|payment|user|self|wallet|inr|rs)$/i.test(cleaned)) {
    return '';
  }
  return cleaned.slice(0, 48);
}

export function extractVerifiedReferenceHash(text: string): string | null {
  const match = text.match(VERIFIED_REF_RE);
  const rawRef = match?.[1]?.trim().toUpperCase();
  if (!rawRef || rawRef.length < 8) return null;
  return sha256HexPrefix(rawRef, 24);
}

export function suggestCategoryForMerchant(
  merchant: string,
  availableCategories?: string[],
): string {
  const fallback =
    availableCategories?.includes('Other')
      ? 'Other'
      : availableCategories?.[0] || 'Other';

  if (!merchant) return fallback;
  for (const rule of CATEGORY_KEYWORD_MAP) {
    if (rule.pattern.test(merchant)) {
      if (!availableCategories || availableCategories.includes(rule.category)) {
        return rule.category;
      }
    }
  }
  return fallback;
}

function formatDateInTz(ms: number, timeZone = DEFAULT_TIMEZONE): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return todayIso(timeZone);
  }
}

const BALANCE_CLAUSE_RE =
  /\b(?:avl\.?|available|closing|updated|current|rem\.?|remaining|total)\s+(?:bal(?:ance)?|limit)\s*[:\-]?\s*(?:is\s*)?(?:₹|rs\.?|inr)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/gi;

function parseSingleOutgoingAmount(combinedText: string): number | null {
  // Remove balance/limit snippets first so only transaction amount(s) remain
  const withoutBalances = combinedText.replace(BALANCE_CLAUSE_RE, ' ');
  CURRENCY_AMOUNT_RE.lastIndex = 0;
  const values: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = CURRENCY_AMOUNT_RE.exec(withoutBalances)) !== null) {
    const rawNum = match[1].replace(/,/g, '');
    const parsed = Number(rawNum);
    if (Number.isFinite(parsed) && parsed > 0) {
      values.push(Math.round((parsed + Number.EPSILON) * 100) / 100);
    }
  }
  if (values.length === 0) return null;

  const uniquePaise = new Set(values.map((v) => toPaise(v)));
  // Ambiguous multiple distinct amounts (not balance): never guess!
  if (uniquePaise.size !== 1) return null;

  return values[0];
}

function extractPaymentMethodFromText(combinedText: string, defaultMethod: PaymentMethod): PaymentMethod {
  if (/\bupi\b/i.test(combinedText)) return 'upi';
  if (/\b(?:credit\s+card|debit\s+card|card\s+ending|pos)\b/i.test(combinedText)) return 'card';
  return defaultMethod;
}

let unrefDraftCounter = 0;

function nextUnrefDraftNonce(): string {
  unrefDraftCounter += 1;
  const rand =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  return `${unrefDraftCounter}-${rand}`;
}

/**
 * Parses a notification alert strictly in memory and returns ONLY sanitized metadata.
 * Raw notification text, OTPs, account/card numbers, and full UPI IDs are discarded.
 */
export function parsePaymentNotificationAlert(
  input: NotificationAlertInput,
): ReviewTransactionDraft | null {
  const source = findSupportedSourceByPackage(input.packageName);
  if (!source) return null;
  if (!input.enabledSourceIds.includes(source.id)) return null;

  const combined = `${input.title ?? ''} ${input.text ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!combined) return null;

  // Strict privacy & status exclusions
  if (OTP_BLOCK_RE.test(combined)) return null;
  if (REFUND_BLOCK_RE.test(combined)) return null;
  if (REQUEST_BLOCK_RE.test(combined)) return null;
  if (FAILED_OR_PENDING_BLOCK_RE.test(combined)) return null;
  if (INCOMING_BLOCK_RE.test(combined)) return null;

  // Require clear outgoing payment verb/status
  if (!OUTGOING_SUCCESS_RE.test(combined)) return null;

  const amount = parseSingleOutgoingAmount(combined);
  if (amount === null || amount <= 0) return null;

  let rawMerchant = '';
  for (const pat of MERCHANT_EXTRACT_PATTERNS) {
    const m = combined.match(pat);
    if (m?.[1]) {
      rawMerchant = m[1];
      break;
    }
  }
  const merchant = sanitizeMerchantName(rawMerchant);
  const refHash = extractVerifiedReferenceHash(combined);
  const timestampMs =
    typeof input.timestampMs === 'number' && Number.isFinite(input.timestampMs)
      ? input.timestampMs
      : Date.now();
  const tz = input.timeZone ?? DEFAULT_TIMEZONE;
  const occurredAt = new Date(timestampMs).toISOString();
  const notifDate = formatDateInTz(timestampMs, tz);
  const extractedDate = extractAlertDateResult(combined, timestampMs, tz);
  let date = notifDate;
  let dateNeedsConfirmation = false;
  let dateSource: ReviewTransactionDraft['dateSource'] = 'notification_time';
  if (extractedDate.source === 'alert_text' && extractedDate.date) {
    date = extractedDate.date;
    dateSource = 'alert_text';
  } else if (extractedDate.source === 'inferred_year' && extractedDate.date) {
    date = extractedDate.date;
    if (extractedDate.date !== notifDate) {
      dateNeedsConfirmation = true;
      dateSource = 'inferred_year';
    }
  }
  const paymentMethod = extractPaymentMethodFromText(combined, source.defaultMethod);
  const category = suggestCategoryForMerchant(merchant, input.availableCategories);

  // Deterministic id ONLY when a verified refHash exists; otherwise unique per occurrence
  // so two same-second, same-amount, same-merchant alerts never auto-merge by id.
  const draftId = refHash
    ? `rev-ref-${refHash}`
    : `rev-${source.id}-${sha256HexPrefix(`${source.id}|${toPaise(amount)}|${timestampMs}|${merchant}|${nextUnrefDraftNonce()}`, 16)}`;

  return {
    id: draftId,
    amount,
    merchant,
    sourceAppId: source.id,
    sourceLabel: source.label,
    mergedSources: [source.label],
    paymentMethod,
    category,
    occurredAt,
    date,
    dateNeedsConfirmation,
    dateSource,
    refHash,
    mergedRefHashes: refHash ? [refHash] : [],
    possibleDuplicate: false,
    duplicateGroupId: null,
    duplicateReason: null,
    approvalClientMutationId: `review-draft-${draftId}`,
    status: 'pending',
  };
}

export type PastedAlertRejectReason =
  | 'empty'
  | 'otp_ignored'
  | 'refund_ignored'
  | 'request_ignored'
  | 'failed_or_pending'
  | 'incoming_ignored'
  | 'not_outgoing'
  | 'unclear_amount';

export type PastedAlertParseResult =
  | { ok: true; draft: ReviewTransactionDraft }
  | { ok: false; reason: PastedAlertRejectReason; message: string };

const SMS_MONTH_MAP: Record<string, number> = {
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

function normalizeTwoDigitYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidIsoCalendarDate(iso?: string | null): boolean {
  if (!iso || typeof iso !== 'string') return false;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  return isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

export interface ExtractedAlertDateResult {
  date: string | null;
  needsConfirmation: boolean;
  source: 'alert_text' | 'inferred_year' | 'missing';
}

function getDatePartsInTz(ms: number, timeZone = DEFAULT_TIMEZONE): { year: number; month: number; day: number } {
  const iso = formatDateInTz(ms, timeZone);
  const [y, m, d] = iso.split('-').map(Number);
  return { year: y, month: m, day: d };
}

/**
 * Extracts common Indian bank SMS/alert transaction dates using Asia/Kolkata timezone.
 * - Full dates (2026-12-12, 12-Dec-2026, 12 Dec 26, Dec 12 2026, 12/12/2026) -> confirmed.
 * - Yearless dates (12 Dec, 12-Dec) -> inferred nearest non-future year, flagged needsConfirmation.
 * - Missing or invalid dates (32-13-2026, 31-Feb-2026) -> date: null, needsConfirmation: true.
 */
export function extractAlertDateResult(
  text: string,
  referenceTimestampMs?: number,
  timeZone = DEFAULT_TIMEZONE,
): ExtractedAlertDateResult {
  const isoMatch = text.match(/\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return {
        date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        needsConfirmation: false,
        source: 'alert_text',
      };
    }
  }

  const alphaMatch = text.match(
    /\b(0?[1-9]|[12]\d|3[01])[\s\-/](jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s\-/](\d{2,4})\b/i,
  );
  if (alphaMatch) {
    const d = Number(alphaMatch[1]);
    const m = SMS_MONTH_MAP[alphaMatch[2].toLowerCase()];
    const y = normalizeTwoDigitYear(Number(alphaMatch[3]));
    if (m && isValidCalendarDate(y, m, d)) {
      return {
        date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        needsConfirmation: false,
        source: 'alert_text',
      };
    }
  }

  const monthFirstMatch = text.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(0?[1-9]|[12]\d|3[01]),?\s+(\d{4})\b/i,
  );
  if (monthFirstMatch) {
    const m = SMS_MONTH_MAP[monthFirstMatch[1].toLowerCase()];
    const d = Number(monthFirstMatch[2]);
    const y = Number(monthFirstMatch[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return {
        date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        needsConfirmation: false,
        source: 'alert_text',
      };
    }
  }

  const numericMatch = text.match(/\b(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](\d{2,4})\b/);
  if (numericMatch) {
    const d = Number(numericMatch[1]);
    const m = Number(numericMatch[2]);
    const y = normalizeTwoDigitYear(Number(numericMatch[3]));
    if (isValidCalendarDate(y, m, d)) {
      return {
        date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        needsConfirmation: false,
        source: 'alert_text',
      };
    }
  }

  // Yearless Indian bank SMS date like "on 12-Dec." or "12 Dec"
  const yearlessMatch = text.match(
    /\b(0?[1-9]|[12]\d|3[01])[\s\-/](jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![\s\-/]\d|\w)/i,
  );
  if (yearlessMatch) {
    const d = Number(yearlessMatch[1]);
    const m = SMS_MONTH_MAP[yearlessMatch[2].toLowerCase()];
    const refMs =
      typeof referenceTimestampMs === 'number' && Number.isFinite(referenceTimestampMs)
        ? referenceTimestampMs
        : Date.now();
    const ref = getDatePartsInTz(refMs, timeZone);
    const inferredYear =
      m > ref.month || (m === ref.month && d > ref.day) ? ref.year - 1 : ref.year;
    if (m && isValidCalendarDate(inferredYear, m, d)) {
      return {
        date: `${inferredYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        needsConfirmation: true,
        source: 'inferred_year',
      };
    }
  }

  return { date: null, needsConfirmation: true, source: 'missing' };
}

/**
 * Extracts unambiguous full Indian bank SMS dates (e.g. 2026-12-16, 16-Dec-2026, 16 Dec 26, 16/12/2026).
 * Returns null if no unambiguous full valid date is found.
 */
export function extractAlertDateIso(text: string): string | null {
  const res = extractAlertDateResult(text);
  return res.source === 'alert_text' ? res.date : null;
}

/**
 * Safely parses user-pasted bank SMS / payment alert text strictly on-device without
 * requesting READ_SMS or RECEIVE_SMS permissions. Raw text, OTPs, account/card numbers,
 * and full UPI IDs are NEVER stored, logged, or uploaded.
 */
export function parsePastedBankAlertText(params: {
  text: string;
  availableCategories?: string[];
  timestampMs?: number;
  timeZone?: string;
}): PastedAlertParseResult {
  const combined = (params.text ?? '').replace(/\s+/g, ' ').trim();
  if (!combined) {
    return {
      ok: false,
      reason: 'empty',
      message: 'Please paste a bank debit SMS or payment alert first.',
    };
  }

  if (OTP_BLOCK_RE.test(combined)) {
    return {
      ok: false,
      reason: 'otp_ignored',
      message: 'Ignored: This looks like an OTP / verification message, not a payment expense.',
    };
  }
  if (REFUND_BLOCK_RE.test(combined)) {
    return {
      ok: false,
      reason: 'refund_ignored',
      message: 'Ignored: Refund / reversal messages are not added as expenses.',
    };
  }
  if (REQUEST_BLOCK_RE.test(combined)) {
    return {
      ok: false,
      reason: 'request_ignored',
      message: 'Ignored: Payment requests, mandates, or bill reminders are not completed expenses.',
    };
  }
  if (FAILED_OR_PENDING_BLOCK_RE.test(combined)) {
    return {
      ok: false,
      reason: 'failed_or_pending',
      message: 'Ignored: Failed, declined, or pending alerts are not added as expenses.',
    };
  }
  if (INCOMING_BLOCK_RE.test(combined)) {
    return {
      ok: false,
      reason: 'incoming_ignored',
      message: 'Ignored: Incoming credit, received, or cashback alerts are not expenses.',
    };
  }
  if (!OUTGOING_SUCCESS_RE.test(combined)) {
    return {
      ok: false,
      reason: 'not_outgoing',
      message: 'Could not detect a clear successful outgoing payment. Use Add Expense for manual entry.',
    };
  }

  const amount = parseSingleOutgoingAmount(combined);
  if (amount === null || amount <= 0) {
    return {
      ok: false,
      reason: 'unclear_amount',
      message: 'Amount is missing or ambiguous. Please check the alert or add it manually.',
    };
  }

  let rawMerchant = '';
  for (const pat of MERCHANT_EXTRACT_PATTERNS) {
    const m = combined.match(pat);
    if (m?.[1]) {
      rawMerchant = m[1];
      break;
    }
  }

  const merchant = sanitizeMerchantName(rawMerchant);
  const refHash = extractVerifiedReferenceHash(combined);
  const timestampMs =
    typeof params.timestampMs === 'number' && Number.isFinite(params.timestampMs)
      ? params.timestampMs
      : Date.now();
  const tz = params.timeZone ?? DEFAULT_TIMEZONE;
  const extractedDate = extractAlertDateResult(combined, timestampMs, tz);
  // NEVER substitute paste/receive time when the SMS transaction date is missing or invalid
  const date = extractedDate.date ?? '';
  const dateNeedsConfirmation = extractedDate.needsConfirmation || !extractedDate.date;
  const dateSource: ReviewTransactionDraft['dateSource'] = extractedDate.source;
  const occurredAt = new Date(timestampMs).toISOString();
  const paymentMethod = extractPaymentMethodFromText(combined, 'netbanking');
  const category = suggestCategoryForMerchant(merchant, params.availableCategories);

  const draftId = refHash
    ? `rev-ref-${refHash}`
    : `rev-manual-${sha256HexPrefix(`manual|${toPaise(amount)}|${date}|${timestampMs}|${merchant}|${nextUnrefDraftNonce()}`, 16)}`;

  return {
    ok: true,
    draft: {
      id: draftId,
      amount,
      merchant,
      sourceAppId: 'manual_alert',
      sourceLabel: 'Pasted Alert',
      mergedSources: ['Pasted Alert'],
      paymentMethod,
      category,
      occurredAt,
      date,
      dateNeedsConfirmation,
      dateSource,
      refHash,
      mergedRefHashes: refHash ? [refHash] : [],
      possibleDuplicate: false,
      duplicateGroupId: null,
      duplicateReason: null,
      approvalClientMutationId: `review-draft-${draftId}`,
      status: 'pending',
    },
  };
}

export type MergeDraftOutcome =
  | 'added'
  | 'added_possible_duplicate'
  | 'merged_verified_ref'
  | 'already_approved';

function isLikelySameWindowDuplicate(
  existing: ReviewTransactionDraft,
  incoming: ReviewTransactionDraft,
  duplicateWindowMs: number,
): boolean {
  if (toPaise(existing.amount) !== toPaise(incoming.amount)) return false;

  // Two distinct verified references prove two separate transactions
  if (existing.refHash && incoming.refHash && existing.refHash !== incoming.refHash) {
    return false;
  }

  // Pasted alerts are often pasted back-to-back on a later day, so compare transaction dates
  // rather than paste timestamps when both dates are known.
  if (existing.sourceAppId === 'manual_alert' || incoming.sourceAppId === 'manual_alert') {
    if (existing.date && incoming.date) {
      return existing.date === incoming.date;
    }
  }

  const incomingMs = Date.parse(incoming.occurredAt);
  const existingMs = Date.parse(existing.occurredAt);
  if (Number.isFinite(incomingMs) && Number.isFinite(existingMs)) {
    return Math.abs(incomingMs - existingMs) <= duplicateWindowMs;
  }
  return Boolean(existing.date && incoming.date && existing.date === incoming.date);
}

/**
 * Merges UPI + bank alerts ONLY on exact verified reference hash match.
 * Without a matching reference, keeps entries separate and flags possible duplicate
 * when amount + time window/date match. Two distinct verified refs are treated as distinct payments.
 */
export function mergeOrFlagReviewDraft(
  existingDrafts: ReviewTransactionDraft[],
  approvedRefHashes: string[],
  incoming: ReviewTransactionDraft,
  duplicateWindowMs = DUPLICATE_WINDOW_MS,
): { drafts: ReviewTransactionDraft[]; outcome: MergeDraftOutcome } {
  const approvedSet = new Set(approvedRefHashes);
  if (incoming.refHash && approvedSet.has(incoming.refHash)) {
    return { drafts: existingDrafts, outcome: 'already_approved' };
  }

  // Exact verified reference match -> merge into a single suggestion
  if (incoming.refHash) {
    const matchIdx = existingDrafts.findIndex(
      (d) =>
        d.refHash === incoming.refHash ||
        (d.mergedRefHashes && d.mergedRefHashes.includes(incoming.refHash!)),
    );
    if (matchIdx !== -1) {
      const target = existingDrafts[matchIdx];
      const mergedSources = Array.from(
        new Set([...(target.mergedSources ?? [target.sourceLabel]), ...(incoming.mergedSources ?? [incoming.sourceLabel])]),
      );
      const mergedRefHashes = Array.from(
        new Set([...(target.mergedRefHashes ?? []), ...(incoming.mergedRefHashes ?? [])]),
      );
      const bestMerchant = target.merchant || incoming.merchant || '';
      const targetHasConfirmedDate =
        !target.dateNeedsConfirmation && isValidIsoCalendarDate(target.date);
      const incomingHasConfirmedDate =
        !incoming.dateNeedsConfirmation && isValidIsoCalendarDate(incoming.date);
      const adoptIncomingDate =
        !targetHasConfirmedDate && (incomingHasConfirmedDate || (!target.date && Boolean(incoming.date)));
      const updated: ReviewTransactionDraft = {
        ...target,
        merchant: bestMerchant,
        sourceLabel: mergedSources.join(' + '),
        mergedSources,
        mergedRefHashes,
        ...(adoptIncomingDate
          ? {
              date: incoming.date,
              dateNeedsConfirmation: Boolean(incoming.dateNeedsConfirmation),
              dateSource: incoming.dateSource,
            }
          : {}),
        // Prefer UPI label/method when merging bank + UPI alert
        paymentMethod: target.paymentMethod === 'upi' || incoming.paymentMethod === 'upi' ? 'upi' : target.paymentMethod,
      };
      const copy = [...existingDrafts];
      copy[matchIdx] = updated;
      return { drafts: copy, outcome: 'merged_verified_ref' };
    }
  }

  // NEVER treat draft ID as transaction identity without a verified refHash.
  // Exact verified reference matches already merged above.
  // If an unreferenced draft happens to share an ID with an existing row, give it a
  // distinct copy ID so it stays separate and is evaluated for possible-duplicate flagging.
  let safeIncoming = incoming;
  if (!incoming.refHash && existingDrafts.some((d) => d.id === incoming.id)) {
    const uniqueId = `${incoming.id}-${nextUnrefDraftNonce()}`;
    safeIncoming = {
      ...incoming,
      id: uniqueId,
      approvalClientMutationId: `review-draft-${uniqueId}`,
    };
  }

  // Check for possible duplicate (NO merging!): same paise amount within window/date unless BOTH have different verified refs
  const potentialMatchIdx = existingDrafts.findIndex((d) =>
    isLikelySameWindowDuplicate(d, safeIncoming, duplicateWindowMs),
  );

  if (potentialMatchIdx !== -1) {
    const existing = existingDrafts[potentialMatchIdx];
    const groupId = existing.duplicateGroupId || `dup-${existing.id}`;
    const flaggedIncoming: ReviewTransactionDraft = {
      ...safeIncoming,
      possibleDuplicate: true,
      duplicateGroupId: groupId,
      duplicateReason: 'pending_match',
      duplicateResolution: null,
    };
    const flaggedExisting: ReviewTransactionDraft = {
      ...existing,
      possibleDuplicate: true,
      duplicateGroupId: groupId,
      duplicateReason: existing.duplicateReason ?? 'pending_match',
      duplicateResolution: existing.duplicateResolution === 'separate' ? null : existing.duplicateResolution,
    };
    const copy = [...existingDrafts];
    copy[potentialMatchIdx] = flaggedExisting;
    return {
      drafts: [flaggedIncoming, ...copy],
      outcome: 'added_possible_duplicate',
    };
  }

  return { drafts: [safeIncoming, ...existingDrafts], outcome: 'added' };
}

/**
 * Flags pending drafts that match an already-saved expense (same date + exact paise amount,
 * different mutation id) or another pending alert in the same duplicate group.
 * Clears stale flags when a matching expense/sibling no longer exists.
 * Never auto-merges or removes drafts; respects explicit 'separate' resolution.
 */
export function flagDraftsAgainstExistingExpenses(
  drafts: ReviewTransactionDraft[],
  expenses: ExpenseEntry[],
  duplicateWindowMs = DUPLICATE_WINDOW_MS,
): ReviewTransactionDraft[] {
  const groupCounts = new Map<string, number>();
  for (const d of drafts) {
    if (d.duplicateGroupId) {
      groupCounts.set(d.duplicateGroupId, (groupCounts.get(d.duplicateGroupId) ?? 0) + 1);
    }
  }

  return drafts.map((d) => {
    // User explicitly marked this row as a separate expense
    if (d.duplicateResolution === 'separate') {
      return {
        ...d,
        possibleDuplicate: false,
        duplicateReason: null,
      };
    }

    const paise = toPaise(d.amount);
    const matchesExisting =
      Boolean(d.date) &&
      expenses.some(
        (e) =>
          e.clientMutationId !== d.approvalClientMutationId &&
          (e.transactionType ?? 'expense') === 'expense' &&
          e.date === d.date &&
          toPaise(e.amount) === paise,
      );

    const hasPendingSibling =
      drafts.some(
        (other) =>
          other.id !== d.id &&
          ((Boolean(d.duplicateGroupId) &&
            other.duplicateGroupId === d.duplicateGroupId &&
            toPaise(other.amount) === paise &&
            !(d.refHash && other.refHash && d.refHash !== other.refHash)) ||
            isLikelySameWindowDuplicate(d, other, duplicateWindowMs)),
      ) && (d.possibleDuplicate || (d.duplicateGroupId !== null && (groupCounts.get(d.duplicateGroupId) ?? 0) > 1));

    if (matchesExisting) {
      return {
        ...d,
        possibleDuplicate: true,
        duplicateGroupId: d.duplicateGroupId ?? `exp-${d.date}-${paise}`,
        duplicateReason: d.duplicateReason === 'pending_match' && hasPendingSibling ? 'pending_match' : 'existing_expense',
      };
    }

    if (hasPendingSibling) {
      return {
        ...d,
        possibleDuplicate: true,
        duplicateReason: d.duplicateReason ?? 'pending_match',
      };
    }

    // Clear stale duplicate warning when no matching pending alert or existing expense remains
    if (d.possibleDuplicate || d.duplicateReason || d.duplicateGroupId) {
      return {
        ...d,
        possibleDuplicate: false,
        duplicateGroupId: null,
        duplicateReason: null,
      };
    }

    return d;
  });
}

/**
 * Returns sanitized comparison entries for the "Review duplicate" dialog:
 * related pending alerts and/or already-saved expenses matching this draft.
 */
export function findDuplicateMatchesForDraft(
  draft: ReviewTransactionDraft,
  allDrafts: ReviewTransactionDraft[],
  expenses: ExpenseEntry[],
  duplicateWindowMs = DUPLICATE_WINDOW_MS,
): DuplicateComparisonItem[] {
  const paise = toPaise(draft.amount);
  const items: DuplicateComparisonItem[] = [];

  for (const other of allDrafts) {
    if (other.id === draft.id) continue;
    const sameGroup =
      Boolean(draft.duplicateGroupId) &&
      other.duplicateGroupId === draft.duplicateGroupId &&
      toPaise(other.amount) === paise &&
      !(draft.refHash && other.refHash && draft.refHash !== other.refHash);
    if (sameGroup || isLikelySameWindowDuplicate(draft, other, duplicateWindowMs)) {
      items.push({
        kind: 'pending_alert',
        id: other.id,
        amount: other.amount,
        date: other.date,
        merchant: other.merchant,
        sourceLabel: other.sourceLabel,
        paymentMethod: other.paymentMethod,
      });
    }
  }

  if (draft.date) {
    for (const exp of expenses) {
      if (exp.clientMutationId === draft.approvalClientMutationId) continue;
      if ((exp.transactionType ?? 'expense') !== 'expense') continue;
      if (exp.date === draft.date && toPaise(exp.amount) === paise) {
        items.push({
          kind: 'existing_expense',
          id: exp.id,
          amount: exp.amount,
          date: exp.date,
          merchant: exp.description,
          sourceLabel: exp.notes?.startsWith('Detected from ')
            ? exp.notes.split(' • ')[0].replace(/^Detected from\s+/, '')
            : 'Saved expense',
          paymentMethod: exp.paymentMethod,
        });
      }
    }
  }

  return items;
}
