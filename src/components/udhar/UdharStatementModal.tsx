import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Copy,
  Share2,
  X,
} from 'lucide-react';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { copyPlainText, sharePlainText } from '@/lib/fileExport';
import { formatDateDDMMYYYY, formatIndianDate, formatMoneyClean } from '@/lib/format';
import { t } from '@/lib/i18n';
import {
  buildUdharPartyStatement,
  formatUdharStatementText,
  getUdharKindLabel,
  type UdharEventKind,
} from '@/lib/udharStatement';
import type { CurrencyCode, LanguageCode, UdharEntry } from '@/types/domain';

type StatementRangePreset = 'all' | 'this_month' | 'last_month' | 'last_30' | 'custom';

function shiftDays(iso: string, delta: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function getMonthBounds(iso: string, offsetMonths = 0): { start: string; end: string } {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + offsetMonths;
  const first = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(y, m + 1, 0));
  return {
    start: first.toISOString().slice(0, 10),
    end: last.toISOString().slice(0, 10),
  };
}

function kindMeta(kind: UdharEventKind): {
  icon: typeof ArrowUpRight;
  badgeCls: string;
  amtCls: string;
} {
  if (kind === 'given') {
    return {
      icon: ArrowUpRight,
      badgeCls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200',
      amtCls: 'text-blue-700 dark:text-blue-300',
    };
  }
  if (kind === 'taken') {
    return {
      icon: ArrowDownLeft,
      badgeCls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
      amtCls: 'text-amber-800 dark:text-amber-300',
    };
  }
  if (kind === 'received') {
    return {
      icon: ArrowDownLeft,
      badgeCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
      amtCls: 'text-[#087F5B] dark:text-emerald-300',
    };
  }
  return {
    icon: ArrowUpRight,
    badgeCls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
    amtCls: 'text-[#C2413B] dark:text-rose-300',
  };
}

interface UdharStatementModalProps {
  open: boolean;
  personName: string | null;
  entries: UdharEntry[];
  brandName: string;
  currency: CurrencyCode;
  lang: LanguageCode;
  timeZone: string;
  today: string;
  onClose: () => void;
  onNotify: (msg: string, tone: 'success' | 'info' | 'error') => void;
}

export const UdharStatementModal: React.FC<UdharStatementModalProps> = ({
  open,
  personName,
  entries,
  brandName,
  currency,
  lang,
  timeZone,
  today,
  onClose,
  onNotify,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const { maxHeightPx, backdropStyle } = useAccessibleDialog({
    open: open && Boolean(personName),
    dialogRef,
    onClose,
  });

  const [preset, setPreset] = useState<StatementRangePreset>('all');
  const [customStart, setCustomStart] = useState(() => getMonthBounds(today, 0).start);
  const [customEnd, setCustomEnd] = useState(today);
  const [busy, setBusy] = useState(false);

  const { startDate, endDate } = useMemo(() => {
    if (preset === 'this_month') {
      const b = getMonthBounds(today, 0);
      return { startDate: b.start, endDate: b.end };
    }
    if (preset === 'last_month') {
      const b = getMonthBounds(today, -1);
      return { startDate: b.start, endDate: b.end };
    }
    if (preset === 'last_30') {
      return { startDate: shiftDays(today, -29), endDate: today };
    }
    if (preset === 'custom') {
      return {
        startDate: customStart || null,
        endDate: customEnd || null,
      };
    }
    return { startDate: null, endDate: null };
  }, [preset, today, customStart, customEnd]);

  const statement = useMemo(() => {
    if (!personName) return null;
    return buildUdharPartyStatement({
      entries,
      personName,
      startDate,
      endDate,
    });
  }, [entries, personName, startDate, endDate]);

  const plainText = useMemo(() => {
    if (!statement) return '';
    return formatUdharStatementText({
      statement,
      brandName,
      currency,
      lang,
      generatedDate: formatIndianDate(today, timeZone),
    });
  }, [statement, brandName, currency, lang, today, timeZone]);

  if (!open || !personName || !statement) return null;

  const handleShare = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await sharePlainText({
        title: `${brandName} — ${personName} Statement`,
        text: plainText,
      });
      if (res.ok) {
        if (res.method === 'clipboard') {
          onNotify(`Statement for ${personName} copied (native share unavailable).`, 'info');
        } else if (res.method === 'android_share') {
          onNotify(`Share sheet opened for ${personName}.`, 'info');
        } else {
          onNotify(`Statement for ${personName} shared.`, 'success');
        }
      } else if (!res.cancelled) {
        onNotify(res.error || 'Could not share statement.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await copyPlainText(plainText, `${brandName} Statement`);
      if (res.ok) {
        onNotify(`Statement for ${personName} copied to clipboard.`, 'success');
      } else {
        onNotify(res.error || 'Could not copy statement.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const formatBalLabel = (val: number) =>
    val > 0
      ? `${formatMoneyClean(val, currency)} (${t(lang, 'udharToCollect')})`
      : val < 0
        ? `${formatMoneyClean(Math.abs(val), currency)} (${t(lang, 'udharToPay')})`
        : formatMoneyClean(0, currency);

  return (
    <div
      style={backdropStyle}
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="udhar-statement-title"
        style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pb-border)] px-4 py-3">
          <div className="min-w-0">
            <h2 id="udhar-statement-title" className="truncate text-base font-extrabold text-[var(--pb-text-primary)]">
              {personName}
            </h2>
            <p className="text-[11px] font-semibold text-[var(--pb-text-secondary)]">
              {t(lang, 'udharStatementBtn')} · {brandName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'closeBtn')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {/* Date-range filter chips */}
          <div className="flex flex-wrap gap-1.5">
            {([
              ['all', lang === 'hi' ? 'सभी' : lang === 'gu' ? 'બધું' : 'All'],
              ['this_month', t(lang, 'reportPresetMonth')],
              ['last_month', t(lang, 'reportPresetLastMonth')],
              ['last_30', lang === 'hi' ? 'पिछले 30 दिन' : lang === 'gu' ? 'છેલ્લા 30 દિવસ' : 'Last 30d'],
              ['custom', t(lang, 'reportPresetCustom')],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPreset(id)}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold ${
                  preset === id
                    ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                    : 'border border-[var(--pb-border)] bg-[var(--pb-bg)] text-[var(--pb-text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'custom' ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="text-[11px] font-semibold text-[var(--pb-text-secondary)]">
                From
                <div className="pb-input relative mt-0.5 flex min-h-[40px] items-center justify-between gap-1 text-xs focus-within:ring-2 focus-within:ring-[#087F5B]">
                  <span className="font-semibold tabular-nums text-[var(--pb-text-primary)]">
                    {formatDateDDMMYYYY(customStart)}
                  </span>
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--pb-text-secondary)]" aria-hidden="true" />
                  <input
                    type="date"
                    aria-label="Statement from date"
                    value={customStart}
                    onChange={(e) => {
                      if (e.target.value) setCustomStart(e.target.value);
                    }}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
              </div>
              <div className="text-[11px] font-semibold text-[var(--pb-text-secondary)]">
                To
                <div className="pb-input relative mt-0.5 flex min-h-[40px] items-center justify-between gap-1 text-xs focus-within:ring-2 focus-within:ring-[#087F5B]">
                  <span className="font-semibold tabular-nums text-[var(--pb-text-primary)]">
                    {formatDateDDMMYYYY(customEnd)}
                  </span>
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--pb-text-secondary)]" aria-hidden="true" />
                  <input
                    type="date"
                    aria-label="Statement to date"
                    value={customEnd}
                    onChange={(e) => {
                      if (e.target.value) setCustomEnd(e.target.value);
                    }}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* Opening & Closing Outstanding strip */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-bg)] px-3 py-2">
              <div className="text-[10.5px] font-bold uppercase text-[var(--pb-text-secondary)]">
                {t(lang, 'udharOpeningBalance')}
              </div>
              <div className="mt-0.5 text-sm font-extrabold tabular-nums">
                {formatBalLabel(statement.openingBalance)}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-bg)] px-3 py-2">
              <div className="text-[10.5px] font-bold uppercase text-[var(--pb-text-secondary)]">
                {t(lang, 'udharClosingBalance')}
              </div>
              <div
                data-testid="udhar-statement-closing"
                className={`mt-0.5 text-sm font-extrabold tabular-nums ${
                  statement.closingBalance > 0
                    ? 'text-[#087F5B] dark:text-emerald-300'
                    : statement.closingBalance < 0
                      ? 'text-[#C2413B] dark:text-rose-300'
                      : 'text-[var(--pb-text-primary)]'
                }`}
              >
                {formatBalLabel(statement.closingBalance)}
              </div>
            </div>
          </div>

          {/* Ledger Table */}
          {statement.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--pb-border)] px-3 py-6 text-center text-xs text-[var(--pb-text-secondary)]">
              {t(lang, 'udharNoHistory')}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[var(--pb-border)]">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2 border-b border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-2.5 py-1.5 text-[10.5px] font-bold uppercase text-[var(--pb-text-secondary)]">
                <span>{t(lang, 'reportDateCol')}</span>
                <span className="text-right">Amount</span>
                <span className="min-w-[68px] text-right">{t(lang, 'udharRunningBalance')}</span>
              </div>
              <ul className="divide-y divide-[var(--pb-border)]">
                {statement.rows.map((r) => {
                  const meta = kindMeta(r.kind);
                  const Icon = meta.icon;
                  return (
                    <li
                      key={r.id}
                      data-testid="udhar-statement-row"
                      className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${meta.badgeCls}`}
                          >
                            <Icon className="h-3 w-3" aria-hidden="true" />
                          </span>
                          <span className="font-bold tabular-nums text-[var(--pb-text-primary)]">
                            {formatIndianDate(r.date, timeZone)}
                          </span>
                          <span className="truncate text-[11px] font-semibold text-[var(--pb-text-secondary)]">
                            {getUdharKindLabel(r.kind, lang)}
                          </span>
                        </div>
                        {r.note && r.note !== 'Opening / Historical' ? (
                          <div className="truncate pl-6.5 text-[10.5px] text-[var(--pb-text-secondary)]">
                            {r.note}
                          </div>
                        ) : null}
                      </div>
                      <span className={`whitespace-nowrap font-extrabold tabular-nums ${meta.amtCls}`}>
                        {formatMoneyClean(r.amount, currency)}
                      </span>
                      <span
                        className={`min-w-[68px] whitespace-nowrap text-right text-[11px] font-bold tabular-nums ${
                          r.runningBalance > 0
                            ? 'text-[#087F5B] dark:text-emerald-300'
                            : r.runningBalance < 0
                              ? 'text-[#C2413B] dark:text-rose-300'
                              : 'text-[var(--pb-text-secondary)]'
                        }`}
                      >
                        {r.runningBalance === 0
                          ? formatMoneyClean(0, currency)
                          : `${formatMoneyClean(Math.abs(r.runningBalance), currency)} ${r.runningBalance > 0 ? 'Dr' : 'Cr'}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Compact Period Totals */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--pb-surface-muted)]/70 p-2.5 text-[11px] sm:grid-cols-4">
            <div>
              <div className="text-[var(--pb-text-secondary)]">{t(lang, 'udharGivenLabel')}</div>
              <div className="font-bold tabular-nums">{formatMoneyClean(statement.totalGiven, currency)}</div>
            </div>
            <div>
              <div className="text-[var(--pb-text-secondary)]">{t(lang, 'udharTakenLabel')}</div>
              <div className="font-bold tabular-nums">{formatMoneyClean(statement.totalTaken, currency)}</div>
            </div>
            <div>
              <div className="text-[var(--pb-text-secondary)]">{t(lang, 'udharReceivedLabel')}</div>
              <div className="font-bold tabular-nums text-[#087F5B] dark:text-emerald-300">
                {formatMoneyClean(statement.totalReceived, currency)}
              </div>
            </div>
            <div>
              <div className="text-[var(--pb-text-secondary)]">{t(lang, 'udharRepaidLabel')}</div>
              <div className="font-bold tabular-nums text-[#C2413B] dark:text-rose-300">
                {formatMoneyClean(statement.totalRepaid, currency)}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer: Separate Share Statement & Copy Text actions */}
        <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-4 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleShare()}
            className="pb-btn-primary min-h-[46px] text-xs sm:text-sm disabled:opacity-60"
          >
            <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t(lang, 'udharShareStatement')}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCopy()}
            className="pb-btn-secondary min-h-[46px] text-xs sm:text-sm disabled:opacity-60"
          >
            <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t(lang, 'udharCopyText')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
