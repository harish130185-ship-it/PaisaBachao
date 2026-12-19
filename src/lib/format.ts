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
 * (=, +, -, @, tab, CR) as well as quotes/commas/newlines.
 */
export function csvEscape(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
