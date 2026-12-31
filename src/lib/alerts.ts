import type { AppDataState, CurrencyCode } from '@/types/domain';
import { currentMonthPrefix, formatMoney, todayIso } from './format';

export type AppAlertKind = 'budget' | 'bill' | 'wishlist';

export interface AppAlert {
  id: string;
  kind: AppAlertKind;
  dedupeKey: string;
  stableIdKey: string;
  title: string;
  detail: string;
  systemDetail: string;
  to: string;
}

export interface ScheduledBillPayload {
  id: string;
  title: string;
  detail: string;
  dueDate: string;
  reminderDaysBefore: number;
  timezone: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(raw?: string | null): boolean {
  if (!raw || !ISO_DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isSafeAppRoute(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '/app';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/app')) return '/app';
  if (trimmed.startsWith('//') || trimmed.includes('://') || /[\r\n]/.test(trimmed)) return '/app';
  return trimmed;
}

export function diffCalendarDays(targetIso: string, todayIsoStr: string): number {
  const targetMs = Date.parse(`${targetIso}T12:00:00Z`);
  const todayMs = Date.parse(`${todayIsoStr}T12:00:00Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return Number.NaN;
  return Math.ceil((targetMs - todayMs) / (1000 * 60 * 60 * 24));
}

/**
 * Single source of truth for both the in-app bell dropdown and mobile/system notifications.
 * Respects budgetAlerts, billReminders, and hideAmounts privacy preference.
 */
export function computeInAppAlerts(
  data: AppDataState,
  currencyOverride?: CurrencyCode,
): AppAlert[] {
  const alerts: AppAlert[] = [];
  const currency = currencyOverride ?? data.profile.currency ?? 'INR';
  const timezone = data.profile.timezone || 'Asia/Kolkata';
  const hideAmounts = Boolean(data.profile.hideAmounts);
  const budgetAlertsEnabled = data.profile.notifications?.budgetAlerts !== false;
  const billRemindersEnabled = data.profile.notifications?.billReminders !== false;
  const today = todayIso(timezone);
  const month = currentMonthPrefix(timezone);

  if (budgetAlertsEnabled && data.profile.monthlyBudget > 0) {
    const totalSpent = data.expenses
      .filter((e) => e.date.startsWith(month))
      .reduce((s, e) => {
        const txType = e.transactionType ?? 'expense';
        if (txType === 'refund') return s - e.amount;
        if (txType === 'expense') return s + e.amount;
        return s;
      }, 0);
    const netSpent = Math.max(0, Math.round(totalSpent * 100) / 100);

    if (netSpent > data.profile.monthlyBudget) {
      alerts.push({
        id: 'budget-over',
        kind: 'budget',
        dedupeKey: `budget-over:${month}`,
        stableIdKey: 'budget-over',
        title: 'Monthly budget exceeded',
        detail: `Spent ${formatMoney(netSpent, currency)} vs budget ${formatMoney(data.profile.monthlyBudget, currency)}.`,
        systemDetail: hideAmounts
          ? 'Monthly budget limit exceeded — tap to review.'
          : `Spent ${formatMoney(netSpent, currency)} vs budget ${formatMoney(data.profile.monthlyBudget, currency)}.`,
        to: '/app/expenses',
      });
    } else if (netSpent >= data.profile.monthlyBudget * 0.85) {
      const pct = Math.round((netSpent / data.profile.monthlyBudget) * 100);
      alerts.push({
        id: 'budget-near',
        kind: 'budget',
        dedupeKey: `budget-near:${month}`,
        stableIdKey: 'budget-near',
        title: 'Approaching monthly budget limit',
        detail: `${pct}% of budget used.`,
        systemDetail: hideAmounts
          ? 'Approaching your monthly budget limit — tap to review.'
          : `${pct}% of budget used.`,
        to: '/app/expenses',
      });
    }
  }

  if (billRemindersEnabled) {
    for (const rem of data.billReminders) {
      if (rem.isPaid || !isValidIsoDate(rem.dueDate)) continue;
      const diffDays = diffCalendarDays(rem.dueDate, today);
      if (!Number.isFinite(diffDays)) continue;
      if (diffDays <= rem.reminderDaysBefore && diffDays >= -2) {
        const titlePrefix = diffDays < 0 ? 'Bill overdue' : 'Bill due';
        const dueLabel =
          diffDays < 0
            ? `Overdue (${rem.dueDate})`
            : diffDays === 0
              ? `Due today (${rem.dueDate})`
              : diffDays === 1
                ? `Due tomorrow (${rem.dueDate})`
                : `Due ${rem.dueDate}`;
        alerts.push({
          id: `rem-${rem.id}`,
          kind: 'bill',
          dedupeKey: `bill:${rem.id}:${today}`,
          stableIdKey: `bill:${rem.id}`,
          title: `${titlePrefix}: ${rem.title}`,
          detail: `${dueLabel} (${formatMoney(rem.amount, currency)})`,
          systemDetail: hideAmounts
            ? `${dueLabel} — tap to review.`
            : `${dueLabel} • ${formatMoney(rem.amount, currency)}`,
          to: '/app/bills',
        });
      }
    }
  }

  for (const w of data.wishlist) {
    if (!w.isPaused && w.currentPrice <= w.targetPrice) {
      alerts.push({
        id: `wish-${w.id}`,
        kind: 'wishlist',
        dedupeKey: `wish:${w.id}:${today}`,
        stableIdKey: `wish:${w.id}`,
        title: `Target price reached: ${w.name}`,
        detail: `${formatMoney(w.currentPrice, currency)} <= ${formatMoney(w.targetPrice, currency)}`,
        systemDetail: hideAmounts
          ? 'Your wishlist target price has been reached — tap to view.'
          : `${formatMoney(w.currentPrice, currency)} <= ${formatMoney(w.targetPrice, currency)}`,
        to: '/app/wishlist',
      });
    }
  }

  return alerts;
}

/**
 * Builds the unpaid bill reminder schedule synced to Android for background/closed-app alarms.
 * Returns an empty array when billReminders preference is turned OFF.
 */
export function buildScheduledBillPayloads(
  data: AppDataState,
  currencyOverride?: CurrencyCode,
): ScheduledBillPayload[] {
  if (data.profile.notifications?.billReminders === false) return [];
  const currency = currencyOverride ?? data.profile.currency ?? 'INR';
  const timezone = data.profile.timezone || 'Asia/Kolkata';
  const hideAmounts = Boolean(data.profile.hideAmounts);

  return data.billReminders
    .filter((rem) => !rem.isPaid && isValidIsoDate(rem.dueDate) && rem.title.trim().length > 0)
    .slice(0, 100)
    .map((rem) => ({
      id: rem.id,
      title: rem.title.trim().slice(0, 80),
      detail: hideAmounts
        ? `Due ${rem.dueDate} — tap to review.`
        : `Due ${rem.dueDate} • ${formatMoney(rem.amount, currency)}`,
      dueDate: rem.dueDate,
      reminderDaysBefore: Math.max(0, Math.min(30, Math.trunc(Number(rem.reminderDaysBefore) || 0))),
      timezone,
    }));
}
