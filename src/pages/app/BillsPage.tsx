import React, { useState } from 'react';
import { Bell, CalendarClock, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { getSyncDisplayLabel, type SyncDisplayStatus } from '@/lib/cloudSyncHelpers';
import { isBillPaidOnDate } from '@/lib/billPaymentGuard';
import {
  getDeviceNotificationStatus,
  requestDeviceNotificationPermission,
  syncDeviceNotifications,
} from '@/lib/deviceNotifications';
import { formatIndianDate, formatMoneyClean, todayIso } from '@/lib/format';
import { t } from '@/lib/i18n';
import type { BillCategory } from '@/types/domain';

const BILL_CATEGORIES: BillCategory[] = [
  'Electricity',
  'Water',
  'Gas',
  'Internet',
  'Mobile Recharge',
  'School Fees',
  'Rent',
  'Loan EMI',
  'Insurance',
  'Credit Card',
  'OTT Subscription',
  'Custom Reminder',
];

export const BillsPage: React.FC = () => {
  const { user, isGuest } = useAuth();
  const scopeId = user?.id ?? (isGuest ? 'guest' : '');
  const {
    data,
    addBillReminder,
    markBillReminderPaid,
    payingBillIds,
    pendingPayBillIds,
    deleteBillReminder,
    updateProfile,
    pushToast,
  } = useData();
  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<BillCategory>('Electricity');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [frequency, setFrequency] = useState<'one-time' | 'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [reminderDaysBefore, setReminderDaysBefore] = useState<7 | 3 | 1 | 0>(3);
  const [createExpOnPay, setCreateExpOnPay] = useState(true);

  const [notifStatus, setNotifStatus] = useState(() => getDeviceNotificationStatus());
  const notifSupported = notifStatus.supported;
  const notifGranted = notifStatus.permission === 'granted' && notifStatus.systemEnabled;

  const handleRequestNotifications = async () => {
    if (!notifSupported) return;
    const next = await requestDeviceNotificationPermission();
    setNotifStatus(next);
    const allowed = next.permission === 'granted' && next.systemEnabled;
    if (allowed && scopeId) {
      await updateProfile({
        notifications: {
          ...data.profile.notifications,
          pushPermissionAsked: true,
          pushEnabled: true,
        },
      });
      await syncDeviceNotifications({
        scopeId,
        data: {
          ...data,
          profile: {
            ...data.profile,
            notifications: {
              ...data.profile.notifications,
              pushPermissionAsked: true,
              pushEnabled: true,
            },
          },
        },
        currency,
      });
      pushToast(
        next.platform === 'android'
          ? 'Mobile bill & budget notifications enabled!'
          : 'Browser bill reminders enabled when app is open.',
        'success',
      );
    } else if (next.platform === 'android' && !next.systemEnabled) {
      pushToast('Please turn on notifications for PaisaBachao in Android Settings.', 'info');
    } else {
      pushToast('In-app reminders remain active without notification permission on this device.', 'info');
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(amount);
    if (!title.trim() || !Number.isFinite(val) || val <= 0) return;

    const res = await addBillReminder({
      title: title.trim(),
      category,
      amount: val,
      dueDate: dueDate || today,
      frequency,
      reminderDaysBefore,
      isPaid: false,
    });

    if (res.ok) {
      setTitle('');
      setAmount('');
      if (res.savedOffline) {
        pushToast('Bill reminder saved offline — pending sync.', 'info');
      } else if (res.savedLocalOnly) {
        pushToast('Bill reminder saved on this device only.', 'info');
      } else {
        pushToast('Bill reminder synced to cloud!', 'success');
      }
    } else if (res.error) {
      pushToast(res.error, 'error');
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="pb-heading-screen">{t(lang, 'bills')}</h1>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              Track Electricity, Rent, School Fees, EMIs & subscriptions. In-app reminders are always active.
            </p>
          </div>
          {notifSupported && !notifGranted ? (
            <button
              type="button"
              onClick={() => void handleRequestNotifications()}
              className="pb-btn-secondary shrink-0 text-xs"
            >
              <Bell className="h-4 w-4 text-[#087F5B]" />
              {notifStatus.platform === 'android'
                ? 'Enable Mobile Bill Alerts'
                : 'Enable Browser Bill Alerts'}
            </button>
          ) : null}
        </div>

        {/* Add Reminder Form */}
        <form onSubmit={handleAdd} className="pb-card p-3.5 sm:p-5 space-y-3">
          <h2 className="pb-heading-section">Add Bill / EMI / Subscription Reminder</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="bill-title" className="mb-1 block text-xs font-semibold">
                Bill / EMI Name
              </label>
              <input
                id="bill-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. BESCOM Electricity, Home Loan EMI"
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="bill-category" className="mb-1 block text-xs font-semibold">
                Category
              </label>
              <select
                id="bill-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as BillCategory)}
                className="pb-input"
              >
                {BILL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bill-amount" className="mb-1 block text-xs font-semibold">
                Amount (₹)
              </label>
              <input
                id="bill-amount"
                type="number"
                required
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount ₹"
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="bill-due-date" className="mb-1 block text-xs font-semibold">Due Date</label>
              <input
                id="bill-due-date"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="bill-frequency" className="mb-1 block text-xs font-semibold">Frequency</label>
              <select
                id="bill-frequency"
                value={frequency}
                onChange={(e) =>
                  setFrequency(e.target.value as 'one-time' | 'monthly' | 'quarterly' | 'yearly')
                }
                className="pb-input"
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
                <option value="one-time">One-time</option>
              </select>
            </div>
            <div>
              <label htmlFor="bill-remind-before" className="mb-1 block text-xs font-semibold">Remind Before</label>
              <select
                id="bill-remind-before"
                value={reminderDaysBefore}
                onChange={(e) => setReminderDaysBefore(Number(e.target.value) as 7 | 3 | 1 | 0)}
                className="pb-input"
              >
                <option value={7}>7 days before</option>
                <option value={3}>3 days before</option>
                <option value={1}>1 day before</option>
                <option value={0}>On due date</option>
              </select>
            </div>
          </div>
          <button type="submit" className="pb-btn-primary w-full sm:w-auto">
            <Plus className="h-4 w-4" /> Save Bill Reminder
          </button>
        </form>

        {/* Option for Marking Paid */}
        {data.billReminders.length > 0 ? (
          <div className="pb-card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
            <label className="inline-flex min-h-[44px] items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={createExpOnPay}
                onChange={(e) => setCreateExpOnPay(e.target.checked)}
                className="h-5 w-5 accent-[#087F5B]"
              />
              Also add an expense entry automatically when marking a bill paid (prevents duplicates)
            </label>
          </div>
        ) : null}

        {data.billReminders.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No bills or reminders added yet"
            description="Add your monthly Electricity, Rent, Internet, EMI, or OTT reminders to never miss a due date."
          />
        ) : (
          <div className="space-y-3">
            {data.billReminders.map((b) => {
              const paidToday = isBillPaidOnDate(b, today);
              const isPaying = payingBillIds.includes(b.id);
              const hasPendingPayment = !isGuest && pendingPayBillIds.includes(b.id);
              const overdue = !b.isPaid && !paidToday && b.dueDate < today;
              return (
                <div key={b.id} className="pb-card p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold">{b.title}</span>
                        <span className="rounded-lg bg-[var(--pb-surface-muted)] px-2 py-0.5 text-xs font-bold">
                          {b.category}
                        </span>
                        <span
                          className={`rounded-lg px-2 py-0.5 text-xs font-bold ${
                            b.isPaid || paidToday
                              ? 'bg-[#E8F8F0] text-[#065F46]'
                              : hasPendingPayment
                                ? 'bg-amber-100 text-[#B45309]'
                                : overdue
                                  ? 'bg-red-100 text-[#C2413B]'
                                  : 'bg-amber-100 text-[#B45309]'
                          }`}
                        >
                          {b.isPaid
                            ? 'Paid'
                            : paidToday
                              ? 'Paid today'
                              : hasPendingPayment
                                ? 'Payment pending'
                                : overdue
                                  ? 'Overdue'
                                  : 'Unpaid'}
                        </span>
                        {(() => {
                          const mapped: SyncDisplayStatus =
                            isGuest || b.syncStatus === 'saved_device'
                              ? 'device_only'
                              : b.syncStatus === 'pending' || hasPendingPayment
                                ? 'pending_sync'
                                : b.syncStatus === 'failed'
                                  ? 'sync_failed'
                                  : 'synced';
                          const cls =
                            mapped === 'synced'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                              : mapped === 'pending_sync'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                                : mapped === 'sync_failed'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200';
                          return (
                            <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ${cls}`}>
                              {getSyncDisplayLabel(mapped, lang)}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="mt-1 text-xs text-[var(--pb-text-secondary)]">
                        {paidToday && !b.isPaid
                          ? `Next due: ${formatIndianDate(b.dueDate, tz)} • Paid today`
                          : `Due: ${formatIndianDate(b.dueDate, tz)}`}{' '}
                        • {b.frequency} • Remind {b.reminderDaysBefore}d before
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xl font-extrabold tabular-nums">
                        {formatMoneyClean(b.amount, currency)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pb-border)] pt-3">
                    <div className="flex flex-wrap gap-2">
                      {!b.isPaid ? (
                        paidToday ? (
                          <button
                            type="button"
                            disabled
                            aria-disabled="true"
                            className="pb-btn-secondary min-h-[44px] px-4 text-xs opacity-75 cursor-not-allowed"
                          >
                            <CheckCircle2 className="h-4 w-4 text-[#087F5B]" />
                            Paid today
                          </button>
                        ) : hasPendingPayment ? (
                          <button
                            type="button"
                            disabled
                            aria-disabled="true"
                            className="pb-btn-secondary min-h-[44px] px-4 text-xs opacity-75 cursor-not-allowed"
                          >
                            <CalendarClock className="h-4 w-4 text-[#B45309]" />
                            Payment pending…
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isPaying}
                            aria-busy={isPaying}
                            onClick={async () => {
                              const installmentDateLabel = formatIndianDate(b.dueDate, tz);
                              const r = await markBillReminderPaid(b.id, createExpOnPay);
                              if (r.ok) {
                                if (r.savedLocalOnly) {
                                  pushToast(
                                    b.frequency !== 'one-time'
                                      ? `Paid today (${installmentDateLabel} installment) on this device only.`
                                      : `Marked ${installmentDateLabel} installment paid on this device only.`,
                                    'info',
                                  );
                                } else {
                                  pushToast(
                                    createExpOnPay
                                      ? `Paid today (${installmentDateLabel} installment) and recorded expense.`
                                      : `Paid today (${installmentDateLabel} installment).`,
                                    'success',
                                  );
                                }
                              } else {
                                pushToast(
                                  r.error || 'Could not mark bill paid.',
                                  r.conflict || r.savedOffline ? 'info' : 'error',
                                );
                              }
                            }}
                            className="pb-btn-primary min-h-[44px] px-4 text-xs"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            {isPaying
                              ? `Paying ${formatIndianDate(b.dueDate, tz)}…`
                              : `Mark Paid (${formatIndianDate(b.dueDate, tz)})`}
                          </button>
                        )
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await deleteBillReminder(b.id);
                        if (!r.ok) {
                          pushToast(r.error || 'Could not delete bill reminder.', 'error');
                        } else if (r.savedOffline) {
                          pushToast('Bill reminder deleted offline — pending sync.', 'info');
                        } else if (r.savedLocalOnly) {
                          pushToast('Bill reminder removed on this device only.', 'info');
                        } else {
                          pushToast('Bill reminder deleted and synced.', 'success');
                        }
                      }}
                      aria-label={`Delete ${b.title}`}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-red-200 px-3 text-xs font-bold text-[#C2413B]"
                    >
                      <Trash2 className="h-4 w-4" /> Delete
                    </button>
                  </div>

                  {b.paymentHistory.length > 0 ? (
                    <div className="text-xs text-[var(--pb-text-secondary)]">
                      Last paid: {formatIndianDate(b.paymentHistory[0].paidDate, tz)} (
                      {b.paymentHistory.length} recorded payments)
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
};
