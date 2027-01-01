import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  CreditCard,
  HandCoins,
  Plus,
  Repeat,
  Trash2,
  Wallet,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { getSyncDisplayLabel, type SyncDisplayStatus } from '@/lib/cloudSyncHelpers';
import {
  computeAccountBalances,
  computeNetWorth,
  computeUdharSummary,
  fromPaise,
  toPaise,
} from '@/lib/finance';
import { formatIndianDate, formatMoneyClean, todayIso } from '@/lib/format';
import type { AccountKind, PaymentMethod, SyncStatus } from '@/types/domain';

type TabId = 'accounts' | 'udhar' | 'recurring';

function mapSyncBadge(status: SyncStatus | undefined, isGuest: boolean): SyncDisplayStatus {
  if (isGuest || status === 'saved_device') return 'device_only';
  if (status === 'pending') return 'pending_sync';
  if (status === 'failed') return 'sync_failed';
  return 'synced';
}

const SyncBadge: React.FC<{ status?: SyncStatus; isGuest: boolean; lang: 'en' | 'hi' | 'hg' | 'gu' }> = ({
  status,
  isGuest,
  lang,
}) => {
  const mapped = mapSyncBadge(status, isGuest);
  const label = getSyncDisplayLabel(mapped, lang);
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
      {label}
    </span>
  );
};

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  cash: 'Cash',
  savings: 'Savings Bank',
  current: 'Current Account',
  credit_card: 'Credit Card',
  wallet: 'Wallet',
  asset: 'Asset',
  liability: 'Liability',
};

export const AccountsUdharPage: React.FC = () => {
  const { isGuest } = useAuth();
  const { brand } = useBranding();
  const {
    data,
    addExpense,
    upsertAccount,
    deleteAccount,
    addUdharEntry,
    recordUdharRepayment,
    settleUdharEntry,
    deleteUdharEntry,
    addRecurringRule,
    toggleRecurringRule,
    deleteRecurringRule,
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const lang = data.profile.preferredLanguage;
  const tz = data.profile.timezone;
  const today = todayIso(tz);
  const hideAmounts = Boolean(data.profile.hideAmounts);
  const masked = '₹ •••••';

  const [tab, setTab] = useState<TabId>('accounts');

  // Account creation form
  const [accName, setAccName] = useState('');
  const [accKind, setAccKind] = useState<AccountKind>('savings');
  const [accBalance, setAccBalance] = useState('0');
  const [accCreditLimit, setAccCreditLimit] = useState('');
  const [accUpi, setAccUpi] = useState(true);

  // Transfer / CC bill payment form
  const [txMode, setTxMode] = useState<'transfer' | 'cc_payment'>('transfer');
  const [txFromId, setTxFromId] = useState('');
  const [txToId, setTxToId] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');

  // Udhar form
  const [udharPerson, setUdharPerson] = useState('');
  const [udharDir, setUdharDir] = useState<'given' | 'received'>('given');
  const [udharAmount, setUdharAmount] = useState('');
  const [udharDue, setUdharDue] = useState('');
  const [udharNotes, setUdharNotes] = useState('');
  const [udharAccountId, setUdharAccountId] = useState('');
  const [udharHistorical, setUdharHistorical] = useState(false);
  const [repayAmounts, setRepayAmounts] = useState<Record<string, string>>({});
  const [repayAccountIds, setRepayAccountIds] = useState<Record<string, string>>({});
  const [repayErrors, setRepayErrors] = useState<Record<string, string>>({});

  // Recurring form
  const [recDesc, setRecDesc] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recCategory, setRecCategory] = useState('Rent');
  const [recFreq, setRecFreq] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [recDay, setRecDay] = useState('5');

  const accounts = data.accounts ?? [];
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.kind !== 'credit_card' && a.kind !== 'liability'),
    [accounts],
  );
  const defaultAssetAccountId = useMemo(
    () =>
      activeAccounts.find((a) => a.isDefault && (a.kind === 'savings' || a.kind === 'current'))?.id ??
      activeAccounts.find((a) => a.kind === 'savings' || a.kind === 'current')?.id ??
      activeAccounts[0]?.id ??
      '',
    [activeAccounts],
  );
  const udharEntries = data.udharEntries ?? [];
  const recurringRules = data.recurringRules ?? [];

  const balances = useMemo(
    () => computeAccountBalances(accounts, data.expenses, data.incomes, udharEntries),
    [accounts, data.expenses, data.incomes, udharEntries],
  );
  const udharSummary = useMemo(() => computeUdharSummary(udharEntries), [udharEntries]);
  const netWorth = useMemo(
    () =>
      computeNetWorth({
        accounts,
        expenses: data.expenses,
        incomes: data.incomes,
        udharEntries,
      }),
    [accounts, data.expenses, data.incomes, udharEntries],
  );

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) {
      pushToast('Enter an account name.', 'error');
      return;
    }
    const opening = Number(accBalance);
    if (!Number.isFinite(opening)) {
      pushToast('Enter a valid opening balance.', 'error');
      return;
    }
    const res = await upsertAccount({
      name: accName.trim(),
      kind: accKind,
      openingBalance: Math.max(0, opening),
      creditLimit: accKind === 'credit_card' && Number(accCreditLimit) > 0 ? Number(accCreditLimit) : null,
      upiEnabled: accKind === 'savings' || accKind === 'current' ? accUpi : false,
    });
    if (!res.ok) return;
    setAccName('');
    setAccBalance('0');
    setAccCreditLimit('');
    if (res.savedOffline) {
      pushToast('Account saved offline — pending sync.', 'info');
    } else if (res.savedLocalOnly) {
      pushToast('Account saved on this device only.', 'info');
    } else {
      pushToast('Account synced to cloud.', 'success');
    }
  };

  const handleInternalTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      pushToast('Enter a valid transfer amount.', 'error');
      return;
    }
    if (!txFromId || !txToId || txFromId === txToId) {
      pushToast('Choose two different accounts.', 'error');
      return;
    }
    const fromAcc = accounts.find((a) => a.id === txFromId);
    const toAcc = accounts.find((a) => a.id === txToId);
    const res = await addExpense({
      date: today,
      category: txMode === 'cc_payment' ? 'Credit Card Bill' : 'Transfer',
      description:
        txMode === 'cc_payment'
          ? `CC Bill Payment: ${fromAcc?.name ?? 'Bank'} → ${toAcc?.name ?? 'Card'}`
          : `Transfer: ${fromAcc?.name ?? 'From'} → ${toAcc?.name ?? 'To'}`,
      amount: amt,
      paymentMethod: (txMode === 'cc_payment' ? 'netbanking' : 'netbanking') as PaymentMethod,
      memberLabel: data.profile.name || 'Self',
      visibility: 'private',
      isRecurring: false,
      transactionType: txMode,
      accountId: txFromId,
      toAccountId: txToId,
      notes: txNote.trim() || undefined,
    });
    if (res.ok) {
      setTxAmount('');
      setTxNote('');
      pushToast(
        txMode === 'cc_payment'
          ? 'Credit card bill payment recorded (not double-counted as expense).'
          : 'Internal transfer recorded (excluded from expenses).',
        'success',
      );
    }
  };

  const handleAddUdhar = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(udharAmount);
    if (!udharPerson.trim() || !Number.isFinite(amt) || amt <= 0) {
      pushToast('Enter person name and valid amount.', 'error');
      return;
    }
    const chosenAccountId = udharHistorical ? null : (udharAccountId || defaultAssetAccountId || null);
    const chosenAccount = chosenAccountId ? activeAccounts.find((a) => a.id === chosenAccountId) : null;
    const derivedMethod: PaymentMethod =
      chosenAccount?.kind === 'cash'
        ? 'cash'
        : chosenAccount?.kind === 'wallet'
          ? 'wallet'
          : 'upi';
    const res = await addUdharEntry({
      personName: udharPerson.trim(),
      direction: udharDir,
      principalAmount: amt,
      entryDate: today,
      dueDate: udharDue || null,
      accountId: chosenAccountId,
      paymentMethod: derivedMethod,
      isHistorical: udharHistorical,
      notes: udharNotes.trim() || undefined,
    });
    if (res.ok) {
      setUdharPerson('');
      setUdharAmount('');
      setUdharDue('');
      setUdharNotes('');
      setUdharHistorical(false);
      if (res.savedOffline) {
        pushToast('Udhar saved offline — pending sync.', 'info');
      } else if (res.savedLocalOnly) {
        pushToast(
          udharHistorical
            ? 'Historical Udhar saved locally (account balance unchanged).'
            : 'Udhar saved on this device only (account balance updated, excluded from expenses).',
          'info',
        );
      } else {
        pushToast(
          udharHistorical
            ? 'Historical Udhar synced (account balance unchanged, net worth updated).'
            : 'Udhar entry synced (account balance updated, excluded from monthly expenses).',
          'success',
        );
      }
    } else if (res.error) {
      pushToast(res.error, 'error');
    }
  };

  const handleCopyStatement = async (personName: string, netReceivable: number) => {
    const personEntries = udharEntries.filter(
      (u) => u.personName.trim().toLowerCase() === personName.trim().toLowerCase(),
    );
    const lines = [
      `${brand.appName} Udhar Statement — ${personName}`,
      `Date: ${formatIndianDate(today, tz)}`,
      '',
      ...personEntries.map((u) => {
        const bal = fromPaise(Math.max(0, toPaise(u.principalAmount - u.repaidAmount)));
        return `${u.entryDate} | ${u.direction === 'given' ? 'Given' : 'Taken'} ${formatMoneyClean(u.principalAmount, currency)} | Repaid ${formatMoneyClean(u.repaidAmount, currency)} | Balance ${formatMoneyClean(bal, currency)}`;
      }),
      '',
      netReceivable > 0
        ? `Net Receivable from ${personName}: ${formatMoneyClean(netReceivable, currency)}`
        : netReceivable < 0
          ? `Net Payable to ${personName}: ${formatMoneyClean(Math.abs(netReceivable), currency)}`
          : 'All settled!',
    ];
    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: `Udhar Statement - ${personName}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      pushToast(`Statement for ${personName} copied to clipboard.`, 'success');
    } catch {
      pushToast('Could not share/copy automatically.', 'error');
    }
  };

  const handleAddRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(recAmount);
    if (!recDesc.trim() || !Number.isFinite(amt) || amt <= 0) {
      pushToast('Enter description and valid amount.', 'error');
      return;
    }
    const dayNum = Math.min(31, Math.max(1, Number(recDay) || 1));
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const nextDueDate = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(dayNum, maxDay)).padStart(2, '0')}`;
    const res = await addRecurringRule({
      description: recDesc.trim(),
      amount: amt,
      category: recCategory,
      transactionType: 'expense',
      paymentMethod: data.profile.lastPaymentMethod || 'upi',
      frequency: recFreq,
      dayOfMonth: recFreq === 'monthly' ? dayNum : null,
      nextDueDate,
      active: true,
    });
    if (!res.ok) return;
    setRecDesc('');
    setRecAmount('');
    if (res.savedOffline) {
      pushToast('Recurring rule saved offline — pending sync.', 'info');
    } else if (res.savedLocalOnly) {
      pushToast('Recurring rule saved on this device only.', 'info');
    } else {
      pushToast('Recurring rule synced to cloud.', 'success');
    }
  };

  return (
    <AppShell>
        <div className="space-y-3 sm:space-y-4">
        <div>
          <h1 className="pb-heading-screen">Accounts, Udhar Khata & Recurring</h1>
          <p className="pb-secondary-text">
            Track Cash, Banks, Credit Cards, Wallets, person-wise Udhar loans, and recurring bills without double-counting expenses.
          </p>
        </div>

        {/* Net worth summary cards */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="pb-card p-3 sm:p-4">
            <div className="pb-secondary-text font-bold">Net Worth</div>
            <div className="mt-0.5 text-lg sm:text-xl font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-300">
              {hideAmounts ? masked : formatMoneyClean(netWorth.netWorth, currency)}
            </div>
          </div>
          <div className="pb-card p-3 sm:p-4">
            <div className="pb-secondary-text font-bold">Total Assets</div>
            <div className="mt-0.5 text-lg sm:text-xl font-extrabold tabular-nums">
              {hideAmounts ? masked : formatMoneyClean(netWorth.assetsTotal, currency)}
            </div>
          </div>
          <div className="pb-card p-3 sm:p-4">
            <div className="pb-secondary-text font-bold">Udhar To Collect</div>
            <div className="mt-0.5 text-lg sm:text-xl font-extrabold tabular-nums text-[#087F5B] dark:text-emerald-300">
              {hideAmounts ? masked : formatMoneyClean(udharSummary.totalReceivable, currency)}
            </div>
          </div>
          <div className="pb-card p-3 sm:p-4">
            <div className="pb-secondary-text font-bold">Debt / To Pay</div>
            <div className="mt-0.5 text-lg sm:text-xl font-extrabold tabular-nums text-[#C2413B]">
              {hideAmounts
                ? masked
                : formatMoneyClean(
                    fromPaise(toPaise(netWorth.liabilitiesTotal) + toPaise(udharSummary.totalPayable)),
                    currency,
                  )}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div role="tablist" className="flex flex-wrap gap-2">
          {([
            ['accounts', 'Accounts & Cards', Wallet],
            ['udhar', 'Udhar Khata', HandCoins],
            ['recurring', 'Recurring & EMI', Repeat],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl border px-4 text-sm font-bold ${
                tab === id
                  ? 'border-[#087F5B] bg-[#087F5B] text-white'
                  : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {tab === 'accounts' ? (
          <div className="space-y-5">
            {/* Account Cards */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {balances.map(({ account, balance, isLiability }) => (
                <div key={account.id} className="pb-card p-4 flex flex-col justify-between gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--pb-text-secondary)]">
                        {isLiability ? <CreditCard className="h-3.5 w-3.5" /> : <Wallet className="h-3.5 w-3.5" />}
                        {ACCOUNT_KIND_LABELS[account.kind]}
                        {account.upiEnabled ? ' • UPI' : ''}
                      </div>
                      <div className="mt-0.5 truncate text-base font-extrabold">{account.name}</div>
                    </div>
                    {!account.isDefault ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await deleteAccount(account.id);
                          if (!res.ok) {
                            pushToast(res.error || 'Could not delete account.', 'error');
                          } else if (res.savedOffline) {
                            pushToast('Account deleted offline — pending sync.', 'info');
                          } else if (res.savedLocalOnly) {
                            pushToast('Account removed on this device only.', 'info');
                          } else {
                            pushToast('Account deleted and synced.', 'success');
                          }
                        }}
                        aria-label={`Delete ${account.name}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--pb-text-secondary)] hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className={`text-2xl font-extrabold tabular-nums ${isLiability && balance > 0 ? 'text-[#C2413B]' : 'text-[#087F5B] dark:text-emerald-300'}`}>
                    {hideAmounts ? masked : formatMoneyClean(balance, currency)}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pb-text-secondary)]">
                    <span>
                      {isLiability
                        ? account.creditLimit
                          ? `Outstanding owed • Limit ${formatMoneyClean(account.creditLimit, currency)}`
                          : 'Outstanding owed'
                        : `Opening: ${formatMoneyClean(account.openingBalance, currency)}`}
                    </span>
                    <SyncBadge status={account.syncStatus} isGuest={isGuest} lang={lang} />
                  </div>
                </div>
              ))}
            </div>

            {/* Internal Transfer / Credit Card Bill Payment */}
            <form onSubmit={(e) => void handleInternalTransfer(e)} className="pb-card p-5 space-y-3">
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <ArrowLeftRight className="h-5 w-5 text-[#2563EB]" />
                Internal Transfer / Pay Credit Card Bill
              </h2>
              <p className="text-xs text-[var(--pb-text-secondary)]">
                Moves money between your accounts without counting as an expense (prevents double counting credit card purchases and bill payments).
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <select
                  value={txMode}
                  onChange={(e) => setTxMode(e.target.value as 'transfer' | 'cc_payment')}
                  className="pb-input text-sm"
                  aria-label="Transfer type"
                >
                  <option value="transfer">Internal Transfer</option>
                  <option value="cc_payment">Credit Card Bill Payment</option>
                </select>
                <select
                  value={txFromId}
                  onChange={(e) => setTxFromId(e.target.value)}
                  className="pb-input text-sm"
                  aria-label="From account"
                >
                  <option value="">From account...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
                <select
                  value={txToId}
                  onChange={(e) => setTxToId(e.target.value)}
                  className="pb-input text-sm"
                  aria-label="To account"
                >
                  <option value="">To account...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  aria-label="Transfer amount"
                  placeholder="Amount (₹)"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  className="pb-input text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Optional note (e.g., ATM withdrawal, HDFC Card Bill)"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  className="pb-input flex-1 text-sm"
                />
                <button type="submit" className="pb-btn-primary px-5 text-sm">
                  Record {txMode === 'cc_payment' ? 'Bill Payment' : 'Transfer'}
                </button>
              </div>
            </form>

            {/* Add Account */}
            <form onSubmit={handleAddAccount} className="pb-card p-5 space-y-3">
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <Plus className="h-5 w-5 text-[#087F5B]" />
                Add New Account
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="text"
                  placeholder="Account name (e.g., SBI Savings)"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  className="pb-input text-sm"
                />
                <select
                  value={accKind}
                  onChange={(e) => setAccKind(e.target.value as AccountKind)}
                  className="pb-input text-sm"
                  aria-label="Account type"
                >
                  {(Object.keys(ACCOUNT_KIND_LABELS) as AccountKind[]).map((k) => (
                    <option key={k} value={k}>{ACCOUNT_KIND_LABELS[k]}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label={accKind === 'credit_card' ? 'Opening owed amount' : 'Opening balance amount'}
                  placeholder={accKind === 'credit_card' ? 'Opening owed (₹)' : 'Opening balance (₹)'}
                  value={accBalance}
                  onChange={(e) => setAccBalance(e.target.value)}
                  className="pb-input text-sm"
                />
                {accKind === 'credit_card' ? (
                  <input
                    type="number"
                    min="0"
                    aria-label="Credit limit amount"
                    placeholder="Credit limit (₹)"
                    value={accCreditLimit}
                    onChange={(e) => setAccCreditLimit(e.target.value)}
                    className="pb-input text-sm"
                  />
                ) : (
                  <label className="flex min-h-[48px] items-center gap-2 px-2 text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={accUpi}
                      onChange={(e) => setAccUpi(e.target.checked)}
                      className="h-5 w-5 accent-[#087F5B]"
                    />
                    UPI Linked
                  </label>
                )}
              </div>
              <button type="submit" className="pb-btn-primary text-sm">
                <Plus className="h-4 w-4" /> Save Account
              </button>
            </form>
          </div>
        ) : null}

        {tab === 'udhar' ? (
          <div className="space-y-5">
            {/* Add Udhar Form */}
            <form onSubmit={handleAddUdhar} className="pb-card p-5 space-y-3">
              <h2 className="text-base font-extrabold">Add Udhar / Loan Entry</h2>
              <p className="text-xs text-[var(--pb-text-secondary)]">
                Loan principal given or received is tracked separately and never inflates your monthly expenses or income.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <input
                  type="text"
                  aria-label="Person name"
                  placeholder="Person name (e.g., Ramesh)"
                  value={udharPerson}
                  onChange={(e) => setUdharPerson(e.target.value)}
                  className="pb-input text-sm"
                />
                <select
                  value={udharDir}
                  onChange={(e) => setUdharDir(e.target.value as 'given' | 'received')}
                  className="pb-input text-sm"
                  aria-label="Udhar direction"
                >
                  <option value="given">Money Given (They owe me)</option>
                  <option value="received">Money Received (I owe them)</option>
                </select>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  aria-label="Udhar amount"
                  placeholder="Amount (₹)"
                  value={udharAmount}
                  onChange={(e) => setUdharAmount(e.target.value)}
                  className="pb-input text-sm"
                />
                <select
                  value={udharAccountId || defaultAssetAccountId}
                  disabled={udharHistorical}
                  onChange={(e) => setUdharAccountId(e.target.value)}
                  className="pb-input text-sm disabled:opacity-50"
                  aria-label={udharDir === 'given' ? 'From account' : 'Into account'}
                >
                  <option value="">{udharDir === 'given' ? 'From account...' : 'Into account...'}</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {udharDir === 'given' ? 'From: ' : 'Into: '}
                      {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={udharDue}
                  onChange={(e) => setUdharDue(e.target.value)}
                  aria-label="Due date (optional)"
                  className="pb-input text-sm"
                />
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--pb-text-secondary)]">
                <input
                  type="checkbox"
                  checked={udharHistorical}
                  onChange={(e) => setUdharHistorical(e.target.checked)}
                  className="h-4 w-4 accent-[#087F5B]"
                />
                Historical / opening Udhar (track outstanding balance without changing current account balance)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Optional notes"
                  value={udharNotes}
                  onChange={(e) => setUdharNotes(e.target.value)}
                  className="pb-input flex-1 text-sm"
                />
                <button type="submit" className="pb-btn-primary text-sm">
                  <Plus className="h-4 w-4" /> Save Udhar
                </button>
              </div>
            </form>

            {/* Person-wise summary */}
            {udharSummary.byPerson.length > 0 ? (
              <section className="pb-card p-5 space-y-3">
                <h2 className="text-base font-extrabold">Person-wise Ledger</h2>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {udharSummary.byPerson.map((p) => (
                    <div key={p.personName} className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--pb-border)] p-3.5">
                      <div>
                        <div className="font-extrabold">{p.personName}</div>
                        <div className={`text-xs font-bold ${p.netReceivable >= 0 ? 'text-[#087F5B]' : 'text-[#C2413B]'}`}>
                          {p.netReceivable > 0
                            ? `To collect ${formatMoneyClean(p.netReceivable, currency)}`
                            : p.netReceivable < 0
                              ? `To pay ${formatMoneyClean(Math.abs(p.netReceivable), currency)}`
                              : 'Settled'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyStatement(p.personName, p.netReceivable)}
                        className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                      >
                        <Copy className="h-3.5 w-3.5" /> Statement
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Individual Udhar Entries */}
            {udharEntries.length === 0 ? (
              <EmptyState
                icon={HandCoins}
                title="No Udhar entries yet"
                description='Try voice entry: "Ramesh ko 2000 udhar diye" or add one above.'
              />
            ) : (
              <div className="space-y-2.5">
                {udharEntries.map((u) => {
                  const openBal = fromPaise(Math.max(0, toPaise(u.principalAmount - u.repaidAmount)));
                  return (
                    <div key={u.id} className="pb-card p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-base">{u.personName}</span>
                            <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              u.status === 'settled'
                                ? 'bg-emerald-100 text-emerald-800'
                                : u.direction === 'given'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}>
                              {u.status === 'settled'
                                ? 'Settled'
                                : u.direction === 'given'
                                  ? 'Given'
                                  : 'Received'}
                            </span>
                            {u.isHistorical ? (
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                Historical
                              </span>
                            ) : null}
                            <SyncBadge status={u.syncStatus} isGuest={isGuest} lang={lang} />
                          </div>
                          <div className="text-xs text-[var(--pb-text-secondary)]">
                            {formatIndianDate(u.entryDate, tz)}
                            {u.dueDate ? ` • Due ${formatIndianDate(u.dueDate, tz)}` : ''}
                            {u.notes ? ` • ${u.notes}` : ''}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-extrabold tabular-nums">
                            {formatMoneyClean(openBal, currency)}
                          </div>
                          <div className="text-[11px] text-[var(--pb-text-secondary)]">
                            of {formatMoneyClean(u.principalAmount, currency)} left
                          </div>
                        </div>
                      </div>
                      {u.status !== 'settled' ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              placeholder="Repayment ₹"
                              aria-label={`Repayment amount for ${u.personName}`}
                              value={repayAmounts[u.id] ?? ''}
                              onChange={(e) => {
                                setRepayAmounts((prev) => ({ ...prev, [u.id]: e.target.value }));
                                if (repayErrors[u.id]) {
                                  setRepayErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[u.id];
                                    return next;
                                  });
                                }
                              }}
                              className="pb-input min-h-[44px] max-w-[140px] text-sm"
                            />
                            <select
                              value={repayAccountIds[u.id] ?? u.accountId ?? defaultAssetAccountId}
                              onChange={(e) =>
                                setRepayAccountIds((prev) => ({ ...prev, [u.id]: e.target.value }))
                              }
                              aria-label={
                                u.direction === 'given'
                                  ? `Receiving account for ${u.personName}`
                                  : `Paying account for ${u.personName}`
                              }
                              className="pb-input min-h-[44px] max-w-[170px] text-xs"
                            >
                              {activeAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {u.direction === 'given' ? 'Into: ' : 'From: '}
                                  {a.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                const val = Number(repayAmounts[u.id]);
                                if (!Number.isFinite(val) || val <= 0) {
                                  setRepayErrors((prev) => ({
                                    ...prev,
                                    [u.id]: 'Enter a repayment amount greater than zero.',
                                  }));
                                  return;
                                }
                                const chosenId = repayAccountIds[u.id] ?? u.accountId ?? (defaultAssetAccountId || null);
                                const chosenAcc = chosenId ? activeAccounts.find((a) => a.id === chosenId) : null;
                                const pm: PaymentMethod =
                                  chosenAcc?.kind === 'cash'
                                    ? 'cash'
                                    : chosenAcc?.kind === 'wallet'
                                      ? 'wallet'
                                      : (u.paymentMethod ?? 'upi');
                                const res = await recordUdharRepayment(
                                  u.id,
                                  val,
                                  'Partial repayment',
                                  undefined,
                                  { accountId: chosenId, paymentMethod: pm },
                                );
                                if (!res.ok) {
                                  setRepayErrors((prev) => ({
                                    ...prev,
                                    [u.id]: res.error || 'Repayment rejected.',
                                  }));
                                  return;
                                }
                                setRepayErrors((prev) => {
                                  const next = { ...prev };
                                  delete next[u.id];
                                  return next;
                                });
                                setRepayAmounts((prev) => ({ ...prev, [u.id]: '' }));
                                pushToast(
                                  res.savedOffline
                                    ? `Repayment of ${formatMoneyClean(val, currency)} saved offline — pending sync.`
                                    : res.savedLocalOnly
                                      ? `Repayment of ${formatMoneyClean(val, currency)} saved on this device only.`
                                      : `Repayment of ${formatMoneyClean(val, currency)} synced to cloud.`,
                                  res.savedOffline || res.savedLocalOnly ? 'info' : 'success',
                                );
                              }}
                              className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                            >
                              Record Repayment
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const chosenId = repayAccountIds[u.id] ?? u.accountId ?? (defaultAssetAccountId || null);
                                const chosenAcc = chosenId ? activeAccounts.find((a) => a.id === chosenId) : null;
                                const pm: PaymentMethod =
                                  chosenAcc?.kind === 'cash'
                                    ? 'cash'
                                    : chosenAcc?.kind === 'wallet'
                                      ? 'wallet'
                                      : (u.paymentMethod ?? 'upi');
                                const res = await settleUdharEntry(u.id, {
                                  accountId: chosenId,
                                  paymentMethod: pm,
                                });
                                if (!res.ok) {
                                  setRepayErrors((prev) => ({
                                    ...prev,
                                    [u.id]: res.error || 'Could not settle entry.',
                                  }));
                                  return;
                                }
                                setRepayErrors((prev) => {
                                  const next = { ...prev };
                                  delete next[u.id];
                                  return next;
                                });
                                pushToast(
                                  res.savedOffline
                                    ? `${u.personName} marked settled offline — pending sync.`
                                    : res.savedLocalOnly
                                      ? `${u.personName} marked settled on this device only.`
                                      : `${u.personName} settled and synced to cloud.`,
                                  res.savedOffline || res.savedLocalOnly ? 'info' : 'success',
                                );
                              }}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-[#087F5B] px-3 text-xs font-bold text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Settle Full
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await deleteUdharEntry(u.id);
                                if (!res.ok) {
                                  pushToast(res.error || 'Could not delete Udhar entry.', 'error');
                                } else if (res.savedOffline) {
                                  pushToast('Udhar deleted offline — pending sync.', 'info');
                                } else if (res.savedLocalOnly) {
                                  pushToast('Udhar removed on this device only.', 'info');
                                } else {
                                  pushToast('Udhar deleted and synced.', 'success');
                                }
                              }}
                              aria-label={`Delete Udhar for ${u.personName}`}
                              className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--pb-text-secondary)] hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          {repayErrors[u.id] ? (
                            <p role="alert" className="text-xs font-semibold text-rose-600">
                              {repayErrors[u.id]}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await deleteUdharEntry(u.id);
                              if (!res.ok) {
                                pushToast(res.error || 'Could not delete Udhar entry.', 'error');
                              } else if (res.savedOffline) {
                                pushToast('Udhar deleted offline — pending sync.', 'info');
                              } else if (res.savedLocalOnly) {
                                pushToast('Udhar removed on this device only.', 'info');
                              } else {
                                pushToast('Udhar deleted and synced.', 'success');
                              }
                            }}
                            className="text-xs font-semibold text-rose-600 hover:underline"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {tab === 'recurring' ? (
          <div className="space-y-5">
            <form onSubmit={handleAddRecurring} className="pb-card p-5 space-y-3">
              <h2 className="text-base font-extrabold">Add Recurring Expense / EMI / Subscription</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="text"
                  placeholder="Description (e.g., Flat Rent, Netflix)"
                  value={recDesc}
                  onChange={(e) => setRecDesc(e.target.value)}
                  className="pb-input text-sm"
                />
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  aria-label="Recurring amount"
                  placeholder="Amount (₹)"
                  value={recAmount}
                  onChange={(e) => setRecAmount(e.target.value)}
                  className="pb-input text-sm"
                />
                <select
                  value={recCategory}
                  onChange={(e) => setRecCategory(e.target.value)}
                  className="pb-input text-sm"
                >
                  {['Rent', 'Electricity', 'Mobile', 'EMI', 'Entertainment', 'Education', 'Grocery', 'Other'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <select
                    value={recFreq}
                    onChange={(e) => setRecFreq(e.target.value as 'daily' | 'weekly' | 'monthly' | 'yearly')}
                    className="pb-input flex-1 text-sm"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="yearly">Yearly</option>
                    <option value="daily">Daily</option>
                  </select>
                  {recFreq === 'monthly' ? (
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={recDay}
                      onChange={(e) => setRecDay(e.target.value)}
                      aria-label="Day of month"
                      className="pb-input w-20 text-sm"
                    />
                  ) : null}
                </div>
              </div>
              <button type="submit" className="pb-btn-primary text-sm">
                <Plus className="h-4 w-4" /> Save Rule
              </button>
            </form>

            {recurringRules.length === 0 ? (
              <EmptyState
                icon={Repeat}
                title="No recurring rules yet"
                description='Try voice entry: "Har mahine 5 tarikh ko 12000 rent".'
              />
            ) : (
              <div className="space-y-2.5">
                {recurringRules.map((r) => (
                  <div key={r.id} className="pb-card flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold">{r.description}</span>
                        <SyncBadge status={r.syncStatus} isGuest={isGuest} lang={lang} />
                      </div>
                      <div className="text-xs text-[var(--pb-text-secondary)]">
                        {r.category} • {r.frequency}
                        {r.dayOfMonth ? ` (day ${r.dayOfMonth})` : ''} • Next: {formatIndianDate(r.nextDueDate, tz)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold tabular-nums">{formatMoneyClean(r.amount, currency)}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const nextActive = !r.active;
                          const res = await toggleRecurringRule(r.id, nextActive);
                          if (!res.ok) {
                            pushToast(res.error || 'Could not update recurring rule.', 'error');
                          } else if (res.savedOffline) {
                            pushToast(`Rule ${nextActive ? 'resumed' : 'paused'} offline — pending sync.`, 'info');
                          } else if (res.savedLocalOnly) {
                            pushToast(`Rule ${nextActive ? 'resumed' : 'paused'} on this device only.`, 'info');
                          } else {
                            pushToast(`Rule ${nextActive ? 'resumed' : 'paused'} and synced.`, 'success');
                          }
                        }}
                        className={`min-h-[40px] rounded-xl border px-3 text-xs font-bold ${
                          r.active ? 'border-[#087F5B] text-[#087F5B]' : 'border-[var(--pb-border)] text-[var(--pb-text-secondary)]'
                        }`}
                      >
                        {r.active ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await deleteRecurringRule(r.id);
                          if (!res.ok) {
                            pushToast(res.error || 'Could not delete recurring rule.', 'error');
                          } else if (res.savedOffline) {
                            pushToast('Recurring rule deleted offline — pending sync.', 'info');
                          } else if (res.savedLocalOnly) {
                            pushToast('Recurring rule removed on this device only.', 'info');
                          } else {
                            pushToast('Recurring rule deleted and synced.', 'success');
                          }
                        }}
                        aria-label={`Delete ${r.description}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--pb-text-secondary)] hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </AppShell>
  );
};
