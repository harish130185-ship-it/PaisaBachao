import type { AppDataState, ExpenseEntry } from '@/types/domain';
import {
  compareExpensesLatestFirst,
  currentMonthPrefix,
  DEFAULT_TIMEZONE,
  formatMoneyClean,
  todayIso,
} from './format';
import { fromPaise, isOutgoingLoanRepayment, toPaise } from './finance';

export type VoiceCommandResult =
  | { matched: false }
  | {
      matched: true;
      intent:
        | 'today_expense'
        | 'yesterday_expense'
        | 'month_saving'
        | 'category_expense'
        | 'month_comparison'
        | 'cash_balance'
        | 'person_udhar'
        | 'pending_bills'
        | 'top_category'
        | 'last_entry_show'
        | 'last_entry_edit'
        | 'last_entry_delete';
      answer: string;
      sourceNote: string;
      targetExpense?: ExpenseEntry | null;
      requiresConfirmation?: boolean;
      action?: 'show' | 'edit' | 'delete';
    };

function shiftDate(iso: string, deltaDays: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function shiftMonth(prefix: string, delta: number): string {
  const [y, m] = prefix.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 15));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function isSpendExpense(e: ExpenseEntry): boolean {
  return (e.transactionType ?? 'expense') === 'expense';
}

/**
 * Deterministic local voice query & command engine.
 * Calculates every answer strictly from the user's real authorized data.
 * Never invents financial amounts.
 */
export function runVoiceCommand(
  input: string,
  data: AppDataState,
  referenceToday?: string,
): VoiceCommandResult {
  const q = (input || '').trim();
  if (!q) return { matched: false };

  const tz = data.profile.timezone || DEFAULT_TIMEZONE;
  const today = referenceToday || todayIso(tz);
  const yesterday = shiftDate(today, -1);
  const curMonth = today.slice(0, 7) || currentMonthPrefix(tz);
  const prevMonth = shiftMonth(curMonth, -1);
  const currency = data.profile.currency;

  const isQuestionOrCommand =
    /\?$|kitna|kitni|kaun\s*sa|sabse\s*zyada|sabse\s*jyada|pichhli|pichli|last\s+entry|dikhao|edit\s+karo|delete\s+karo|hatao|how\s+much|which\s+bill|top\s+category|biggest\s+expense/i.test(
      q,
    );
  if (!isQuestionOrCommand) return { matched: false };

  // 1. Last entry show / edit / delete
  if (/(pichhli|pichli|last|latest)\s+(entry|transaction|kharcha)/i.test(q)) {
    const latest =
      [...data.expenses].sort((a, b) =>
        compareExpensesLatestFirst(a, b, data.profile.timezone || DEFAULT_TIMEZONE),
      )[0] ?? null;
    if (!latest) {
      return {
        matched: true,
        intent: 'last_entry_show',
        answer: 'Abhi koi transaction saved nahi hai.',
        sourceNote: 'Expenses ledger (0 records)',
        targetExpense: null,
      };
    }
    if (/(delete|hatao|remove)/i.test(q)) {
      return {
        matched: true,
        intent: 'last_entry_delete',
        answer: `Kya aap "${latest.description}" (${formatMoneyClean(latest.amount, currency)}, ${latest.date}) delete karna chahte hain?`,
        sourceNote: 'Requires explicit confirmation',
        targetExpense: latest,
        requiresConfirmation: true,
        action: 'delete',
      };
    }
    if (/(edit|badlo|change|update)/i.test(q)) {
      return {
        matched: true,
        intent: 'last_entry_edit',
        answer: `Last entry ready to edit: "${latest.description}" (${formatMoneyClean(latest.amount, currency)}, ${latest.date}).`,
        sourceNote: 'Opens Edit Transaction',
        targetExpense: latest,
        action: 'edit',
      };
    }
    return {
      matched: true,
      intent: 'last_entry_show',
      answer: `Aakhiri entry: ${latest.description} — ${formatMoneyClean(latest.amount, currency)} (${latest.category}, ${latest.date}).`,
      sourceNote: 'Latest recorded transaction',
      targetExpense: latest,
      action: 'show',
    };
  }

  // 2. Today's expense
  if (/\b(aaj|today)\b|आज/i.test(q) && /\b(kitna|how\s+much|kharch|kharcha|spend|spent)\b/i.test(q)) {
    const paise = data.expenses
      .filter((e) => e.date === today && isSpendExpense(e))
      .reduce((s, e) => s + toPaise(e.amount), 0);
    return {
      matched: true,
      intent: 'today_expense',
      answer: `Aaj aapka total kharcha ${formatMoneyClean(fromPaise(paise), currency)} hua hai.`,
      sourceNote: `Expenses on ${today}`,
    };
  }

  // 3. Yesterday's expense
  if (/\b(kal|yesterday)\b|कल/i.test(q) && /\b(kitna|how\s+much|kharch|kharcha|spend|spent)\b/i.test(q)) {
    const paise = data.expenses
      .filter((e) => e.date === yesterday && isSpendExpense(e))
      .reduce((s, e) => s + toPaise(e.amount), 0);
    return {
      matched: true,
      intent: 'yesterday_expense',
      answer: `Kal (${yesterday}) aapka total kharcha ${formatMoneyClean(fromPaise(paise), currency)} hua tha.`,
      sourceNote: `Expenses on ${yesterday}`,
    };
  }

  // 4. This month saving
  if (/(saving|bachat|bachaya)/i.test(q)) {
    const incP = data.incomes
      .filter((i) => i.receivedDate.startsWith(curMonth) || (i.frequency === 'monthly' && i.receivedDate.slice(0, 7) <= curMonth))
      .reduce((s, i) => s + toPaise(i.amount), 0);
    const expP = data.expenses
      .filter((e) => e.date.startsWith(curMonth) && isSpendExpense(e))
      .reduce((s, e) => s + toPaise(e.amount), 0);
    const refP = data.expenses
      .filter((e) => e.date.startsWith(curMonth) && e.transactionType === 'refund')
      .reduce((s, e) => s + toPaise(e.amount), 0);
    const netExp = Math.max(0, expP - refP);
    const saving = fromPaise(incP - netExp);
    return {
      matched: true,
      intent: 'month_saving',
      answer:
        incP > 0
          ? `Is mahine aapki net saving ${formatMoneyClean(saving, currency)} hai (Income ${formatMoneyClean(fromPaise(incP), currency)} − Kharcha ${formatMoneyClean(fromPaise(netExp), currency)}).`
          : `Is mahine income record nahi hai. Total net kharcha ${formatMoneyClean(fromPaise(netExp), currency)} hai.`,
      sourceNote: `Month ${curMonth}`,
    };
  }

  // 5. Last month comparison
  if (/(last\s+month|pichhle\s+mahine|pichle\s+mahine)/i.test(q)) {
    const curP = data.expenses
      .filter((e) => e.date.startsWith(curMonth) && isSpendExpense(e))
      .reduce((s, e) => s + toPaise(e.amount), 0);
    const prevP = data.expenses
      .filter((e) => e.date.startsWith(prevMonth) && isSpendExpense(e))
      .reduce((s, e) => s + toPaise(e.amount), 0);
    const diff = fromPaise(curP - prevP);
    const text =
      diff > 0
        ? `Pichhle mahine se ${formatMoneyClean(diff, currency)} zyada kharcha hua hai (${formatMoneyClean(fromPaise(curP), currency)} vs ${formatMoneyClean(fromPaise(prevP), currency)}).`
        : diff < 0
          ? `Pichhle mahine se ${formatMoneyClean(Math.abs(diff), currency)} kam kharcha hua hai (${formatMoneyClean(fromPaise(curP), currency)} vs ${formatMoneyClean(fromPaise(prevP), currency)}).`
          : `Dono mahinon ka kharcha barabar hai (${formatMoneyClean(fromPaise(curP), currency)}).`;
    return {
      matched: true,
      intent: 'month_comparison',
      answer: text,
      sourceNote: `${curMonth} vs ${prevMonth}`,
    };
  }

  // 6. Cash balance
  if (/\bcash\b|नकद|રોકડ/i.test(q) && /\b(kitna|bacha|balance|left)\b/i.test(q)) {
    const cashAccounts = (data.accounts ?? []).filter((a) => !a.isArchived && a.kind === 'cash');
    const cashOpening = cashAccounts.reduce((s, a) => s + toPaise(a.openingBalance), 0);
    const cashIds = new Set(cashAccounts.map((a) => a.id));
    let deltaP = 0;
    for (const e of data.expenses) {
      const txType = e.transactionType ?? 'expense';
      const touchesCashAccount = e.accountId ? cashIds.has(e.accountId) : e.paymentMethod === 'cash';
      if (txType === 'transfer' && e.toAccountId && cashIds.has(e.toAccountId)) {
        deltaP += toPaise(e.amount);
      } else if (touchesCashAccount) {
        if (
          txType === 'expense' ||
          txType === 'loan_given' ||
          txType === 'transfer' ||
          (txType === 'loan_repayment' && isOutgoingLoanRepayment(e, data.udharEntries))
        ) {
          deltaP -= toPaise(e.amount);
        } else if (txType === 'refund' || txType === 'loan_received' || txType === 'loan_repayment') {
          deltaP += toPaise(e.amount);
        }
      }
    }
    const bal = fromPaise(cashOpening + deltaP);
    return {
      matched: true,
      intent: 'cash_balance',
      answer: `Aapke recorded cash entries aur opening balance ke hisaab se cash ${formatMoneyClean(bal, currency)} hai.`,
      sourceNote: 'Cash account opening balance + cash transactions',
    };
  }

  // 7. Pending bills
  if (/\bbill\b/i.test(q) && /(pending|baaki|baki|due|kaun\s*sa|which)/i.test(q)) {
    const pending = data.billReminders
      .filter((b) => !b.isPaid)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    if (pending.length === 0) {
      return {
        matched: true,
        intent: 'pending_bills',
        answer: 'Abhi koi pending bill reminder nahi hai.',
        sourceNote: 'Bills & Reminders',
      };
    }
    const listStr = pending
      .slice(0, 3)
      .map((b) => `${b.title} (${formatMoneyClean(b.amount, currency)}, due ${b.dueDate})`)
      .join(', ');
    return {
      matched: true,
      intent: 'pending_bills',
      answer: `${pending.length} pending bill(s): ${listStr}.`,
      sourceNote: 'Bills & Reminders',
    };
  }

  // 8. Person Udhar balance: "Ramesh se kitna lena hai?"
  const udharQueryMatch = q.match(/([a-z\u0900-\u097F]+)\s+(?:se|ko)\s+kitna\s+(?:lena|dena)/i);
  if (udharQueryMatch) {
    const person = udharQueryMatch[1]!.toLowerCase();
    const entries = (data.udharEntries ?? []).filter(
      (u) => u.personName.trim().toLowerCase() === person && u.status !== 'settled',
    );
    const givenP = entries
      .filter((u) => u.direction === 'given')
      .reduce((s, u) => s + Math.max(0, toPaise(u.principalAmount - u.repaidAmount)), 0);
    const recvP = entries
      .filter((u) => u.direction === 'received')
      .reduce((s, u) => s + Math.max(0, toPaise(u.principalAmount - u.repaidAmount)), 0);
    const netP = givenP - recvP;
    const capPerson = person.charAt(0).toUpperCase() + person.slice(1);
    return {
      matched: true,
      intent: 'person_udhar',
      answer:
        netP > 0
          ? `${capPerson} se ${formatMoneyClean(fromPaise(netP), currency)} lena baaki hai.`
          : netP < 0
            ? `${capPerson} ko ${formatMoneyClean(fromPaise(Math.abs(netP)), currency)} dena baaki hai.`
            : `${capPerson} ke saath koi pending udhar nahi hai.`,
      sourceNote: 'Udhar Khata ledger',
    };
  }

  // 9. Top spending category
  if (/(sabse\s*zyada|sabse\s*jyada|top|highest|biggest)\s*(kharcha|category|spend)/i.test(q)) {
    const map = new Map<string, number>();
    for (const e of data.expenses) {
      if (e.date.startsWith(curMonth) && isSpendExpense(e)) {
        map.set(e.category, (map.get(e.category) ?? 0) + toPaise(e.amount));
      }
    }
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) {
      return {
        matched: true,
        intent: 'top_category',
        answer: 'Is mahine abhi koi expense record nahi hua hai.',
        sourceNote: `Month ${curMonth}`,
      };
    }
    const [topCat, topP] = sorted[0]!;
    return {
      matched: true,
      intent: 'top_category',
      answer: `Is mahine sabse zyada kharcha ${topCat} mein hua hai: ${formatMoneyClean(fromPaise(topP), currency)}.`,
      sourceNote: `Month ${curMonth} category totals`,
    };
  }

  // 10. Specific category expense: "Petrol mein kitna kharcha hua?"
  const catKeywords: Array<{ alias: RegExp; matchCats: string[]; label: string }> = [
    { alias: /\b(petrol|fuel|diesel)\b/i, matchCats: ['Fuel', 'Petrol'], label: 'Petrol / Fuel' },
    { alias: /\b(grocery|ration|sabji|sabzi|doodh|milk)\b/i, matchCats: ['Grocery'], label: 'Grocery' },
    { alias: /\b(food|khana|chai|lunch|dinner)\b/i, matchCats: ['Food'], label: 'Food' },
    { alias: /\b(electricity|bijli)\b/i, matchCats: ['Electricity'], label: 'Electricity' },
    { alias: /\b(medicine|dawai|health|medical)\b/i, matchCats: ['Medicine', 'Health'], label: 'Medicine' },
    { alias: /\b(rent|kiraya)\b/i, matchCats: ['Rent'], label: 'Rent' },
    { alias: /\b(travel|auto|cab|metro)\b/i, matchCats: ['Travel'], label: 'Travel' },
    { alias: /\b(shopping|kapde)\b/i, matchCats: ['Shopping'], label: 'Shopping' },
    { alias: /\b(mobile|recharge|internet)\b/i, matchCats: ['Mobile'], label: 'Mobile' },
  ];
  for (const ck of catKeywords) {
    if (ck.alias.test(q)) {
      const sumP = data.expenses
        .filter((e) => e.date.startsWith(curMonth) && isSpendExpense(e) && ck.matchCats.includes(e.category))
        .reduce((s, e) => s + toPaise(e.amount), 0);
      return {
        matched: true,
        intent: 'category_expense',
        answer: `Is mahine ${ck.label} mein ${formatMoneyClean(fromPaise(sumP), currency)} kharch hue hain.`,
        sourceNote: `Month ${curMonth} • ${ck.label}`,
      };
    }
  }

  return { matched: false };
}
