import type { CurrencyCode } from '@/types/domain';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function formatMoney(amount: number, currency: CurrencyCode = 'INR'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return num.toLocaleString(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatMoneyClean(amount: number, currency: CurrencyCode = 'INR'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const hasDecimals = Math.abs(num - Math.round(num)) >= 0.005;
  return num.toLocaleString(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
}

export function formatIndianDate(isoDate: string, timeZone = DEFAULT_TIMEZONE): string {
  if (!isoDate) return '';
  try {
    const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]) - 1;
      const d = Number(match[3]);
      const dt = new Date(Date.UTC(y, m, d, 12, 0, 0));
      return dt.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone,
      });
    }
    const dt = new Date(isoDate);
    if (Number.isNaN(dt.getTime())) return isoDate;
    return dt.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone,
    });
  } catch {
    return isoDate;
  }
}

export function formatShortIndianDate(isoDate: string, timeZone = DEFAULT_TIMEZONE): string {
  if (!isoDate) return '';
  try {
    const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]) - 1;
      const d = Number(match[3]);
      const dt = new Date(Date.UTC(y, m, d, 12, 0, 0));
      return dt.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        timeZone,
      });
    }
    return formatIndianDate(isoDate, timeZone);
  } catch {
    return isoDate;
  }
}

export function formatMonthHeading(monthPrefix: string, locale = 'en-IN'): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return monthPrefix;
  const dt = new Date(Date.UTC(y, m - 1, 15));
  return dt.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function formatShortMonthHeading(monthPrefix: string, locale = 'en-IN'): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return monthPrefix;
  const dt = new Date(Date.UTC(y, m - 1, 15));
  return dt.toLocaleDateString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Formats an ISO calendar date (YYYY-MM-DD) strictly as DD/MM/YYYY
 * regardless of device OS locale (never shifts across timezones).
 */
export function formatDateDDMMYYYY(isoDate: string): string {
  if (!isoDate) return '';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const y = dt.getFullYear();
  return `${d}/${m}/${y}`;
}

const INTERNAL_LEDGER_MARKER_SRC =
  '\\[(?:udhar|rep|mut|sync|client_mut)[^\\]]*\\]|\\b(?:mut|udhar-init|udhar-rep|rep):[A-Za-z0-9._:-]+|\\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\b';

/**
 * Strips internal ledger/sync markers and standalone UUIDs from user-facing display notes
 * (PDF, Print, CSV, XLSX, statements) without altering stored database records.
 */
export function stripInternalLedgerMarkers(raw: string | null | undefined): string {
  if (!raw) return '';
  const hasMarker = new RegExp(INTERNAL_LEDGER_MARKER_SRC, 'i').test(raw);
  if (!hasMarker) return raw.trim();
  return raw
    .replace(new RegExp(INTERNAL_LEDGER_MARKER_SRC, 'gi'), ' ')
    .replace(/\s*[•|·]+\s*(?=[•|·]|$)/g, ' ')
    .replace(/(?:^|\s)[•|·;,:-]+(?=\s|$)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s•|·;,:-]+|[\s•|·;,:-]+$/g, '')
    .trim();
}

export function todayIso(timeZone = DEFAULT_TIMEZONE): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString('en-CA');
  }
}

export function currentMonthPrefix(timeZone = DEFAULT_TIMEZONE): string {
  return todayIso(timeZone).slice(0, 7);
}

export interface ExpenseSortKey {
  date?: string | null;
  time?: string | null;
  createdAt?: string | null;
}

export interface NormalizedTime {
  hours: number;
  minutesOfDay: number;
  seconds: number | null;
  hhmm: string;
  canonical: string;
}

function getLocalDateAndTimeFromIso(
  iso: string,
  timeZone = DEFAULT_TIMEZONE,
): { date: string; minutesOfDay: number; seconds: number; hhmm: string } | null {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(dt);
    const map = new Map(parts.map((p) => [p.type, p.value]));
    const year = map.get('year');
    const month = map.get('month');
    const day = map.get('day');
    const rawHour = Number(map.get('hour'));
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(map.get('minute'));
    const second = Number(map.get('second'));
    if (
      !year ||
      !month ||
      !day ||
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      !Number.isInteger(second)
    ) {
      return null;
    }
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    return {
      date: `${year}-${month}-${day}`,
      minutesOfDay: hour * 60 + minute,
      seconds: second,
      hhmm: `${hh}:${mm}`,
    };
  } catch {
    return null;
  }
}

export function currentTimeHHmm(timeZone = DEFAULT_TIMEZONE, now = new Date()): string {
  const local = getLocalDateAndTimeFromIso(now.toISOString(), timeZone);
  if (local) return local.hhmm;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function normalizeTimeString(raw?: string | null): NormalizedTime | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 12-hour format: e.g. "8:30 am", "7:45:12 PM"
  const m12 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)$/i);
  if (m12) {
    let hour = Number(m12[1]);
    const minute = Number(m12[2]);
    const seconds = m12[3] !== undefined ? Number(m12[3]) : null;
    const period = m12[4].toLowerCase().replace(/\./g, '');
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    if (seconds !== null && (seconds < 0 || seconds > 59)) return null;
    if (period === 'am') {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    const hhmm = `${hh}:${mm}`;
    const canonical =
      seconds !== null ? `${hhmm}:${String(seconds).padStart(2, '0')}` : hhmm;
    return { hours: hour, minutesOfDay: hour * 60 + minute, seconds, hhmm, canonical };
  }

  // 24-hour format: e.g. "08:30", "19:45", "20:15:30"
  const m24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m24) {
    const hour = Number(m24[1]);
    const minute = Number(m24[2]);
    const seconds = m24[3] !== undefined ? Number(m24[3]) : null;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    if (seconds !== null && (seconds < 0 || seconds > 59)) return null;
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    const hhmm = `${hh}:${mm}`;
    const canonical =
      seconds !== null ? `${hhmm}:${String(seconds).padStart(2, '0')}` : hhmm;
    return { hours: hour, minutesOfDay: hour * 60 + minute, seconds, hhmm, canonical };
  }

  return null;
}

function getEffectiveExpenseTimeKey(
  item: ExpenseSortKey,
  timeZone: string,
): { minutesOfDay: number; explicitSeconds: number | null; createdMs: number | null } {
  const createdMs = item.createdAt ? Date.parse(item.createdAt) : NaN;
  const validCreatedMs = Number.isFinite(createdMs) ? createdMs : null;

  const parsedTime = normalizeTimeString(item.time);
  if (parsedTime) {
    return {
      minutesOfDay: parsedTime.minutesOfDay,
      explicitSeconds: parsedTime.seconds,
      createdMs: validCreatedMs,
    };
  }

  if (validCreatedMs !== null && item.date) {
    const local = getLocalDateAndTimeFromIso(item.createdAt!, timeZone);
    if (local && local.date === item.date) {
      return {
        minutesOfDay: local.minutesOfDay,
        explicitSeconds: null,
        createdMs: validCreatedMs,
      };
    }
  }

  return {
    minutesOfDay: -1,
    explicitSeconds: null,
    createdMs: validCreatedMs,
  };
}

/**
 * Sorts expenses latest-first:
 * 1. Date descending (newer day first)
 * 2. Effective time-of-day descending (evening before morning on the same day)
 * 3. Explicit seconds descending (when both entries include seconds)
 * 4. Creation timestamp descending (when entries share the same minute or lack time)
 */
export function compareExpensesLatestFirst(
  a: ExpenseSortKey,
  b: ExpenseSortKey,
  timeZone = DEFAULT_TIMEZONE,
): number {
  const dateA = a.date ?? '';
  const dateB = b.date ?? '';
  const dateCmp = dateB.localeCompare(dateA);
  if (dateCmp !== 0) return dateCmp;

  const timeA = getEffectiveExpenseTimeKey(a, timeZone);
  const timeB = getEffectiveExpenseTimeKey(b, timeZone);

  if (timeA.minutesOfDay !== timeB.minutesOfDay) {
    return timeB.minutesOfDay - timeA.minutesOfDay;
  }

  if (
    timeA.explicitSeconds !== null &&
    timeB.explicitSeconds !== null &&
    timeA.explicitSeconds !== timeB.explicitSeconds
  ) {
    return timeB.explicitSeconds - timeA.explicitSeconds;
  }

  if (timeA.createdMs !== null && timeB.createdMs !== null && timeA.createdMs !== timeB.createdMs) {
    return timeB.createdMs - timeA.createdMs;
  }

  return 0;
}

export function sortExpensesLatestFirst<T extends ExpenseSortKey>(
  expenses: readonly T[],
  timeZone = DEFAULT_TIMEZONE,
): T[] {
  return [...expenses].sort((a, b) => compareExpensesLatestFirst(a, b, timeZone));
}

export function formatExpenseTime(
  expense: ExpenseSortKey,
  timeZone = DEFAULT_TIMEZONE,
): string {
  const parsed = normalizeTimeString(expense.time);
  let hour: number | null = null;
  let minute: number | null = null;

  if (parsed) {
    hour = parsed.hours;
    minute = parsed.minutesOfDay % 60;
  } else if (expense.createdAt && expense.date) {
    const local = getLocalDateAndTimeFromIso(expense.createdAt, timeZone);
    if (local && local.date === expense.date) {
      hour = Math.floor(local.minutesOfDay / 60);
      minute = local.minutesOfDay % 60;
    }
  }

  if (hour === null || minute === null) return '';
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Escapes CSV values safely, including neutralizing spreadsheet formula injection
 * (=, +, -, @, tab, CR, even after leading whitespace) as well as quotes/commas/newlines.
 */
export function csvEscape(value: unknown): string {
  let str = String(value ?? '');
  if (/^\s*[=+\-@\t\r]/.test(str) || /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const isCsv = /text\/csv/i.test(mimeType);
  const finalContent = isCsv && !content.startsWith('\uFEFF') ? `\uFEFF${content}` : content;
  const blob = new Blob([finalContent], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
