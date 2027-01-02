import type { CurrencyCode, LanguageCode, UdharEntry } from '@/types/domain';
import { fromPaise, toPaise } from './finance';
import { formatMoneyClean, stripInternalLedgerMarkers } from './format';

/**
 * Unified transaction event kinds for Udhar Khata history & party-wise statements:
 * - given: Money lent to party (+receivable)
 * - taken: Money borrowed from party (-receivable / +payable)
 * - received: Repayment collected from party on a 'given' loan (-receivable)
 * - repaid: Repayment paid back to party on a 'received' loan (+receivable / -payable)
 */
export type UdharEventKind = 'given' | 'taken' | 'received' | 'repaid';

export interface UdharLedgerEvent {
  id: string;
  udharId: string;
  repaymentId: string | null;
  repaymentMutationId: string | null;
  personName: string;
  date: string;
  kind: UdharEventKind;
  amount: number;
  /** Signed impact on Net Receivable (+ = party owes you more, - = you owe more / settled). */
  deltaPaise: number;
  runningBalance: number;
  note: string;
  isHistorical: boolean;
  isLegacyAdjustment: boolean;
  entryRef: UdharEntry;
}

export interface UdharPartyStatement {
  personName: string;
  startDate: string | null;
  endDate: string | null;
  openingBalance: number;
  totalGiven: number;
  totalTaken: number;
  totalReceived: number;
  totalRepaid: number;
  closingBalance: number;
  rows: UdharLedgerEvent[];
}

function normalizePartyName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function compareEventsChronological(a: UdharLedgerEvent, b: UdharLedgerEvent): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  // Principals appear before repayments on the same day
  const aIsPrincipal = a.kind === 'given' || a.kind === 'taken' ? 0 : 1;
  const bIsPrincipal = b.kind === 'given' || b.kind === 'taken' ? 0 : 1;
  if (aIsPrincipal !== bIsPrincipal) return aIsPrincipal - bIsPrincipal;
  return a.id.localeCompare(b.id);
}

/**
 * Flattens Udhar entries and their repayments into individual chronological events.
 * Synthesizes a non-reversible adjustment event if a legacy entry has `repaidAmount`
 * exceeding the sum of recorded `repayments` rows, guaranteeing exact reconciliation
 * with `computeUdharSummary`.
 */
export function buildUdharEvents(
  entries: UdharEntry[],
  opts?: { personFilter?: string | null },
): UdharLedgerEvent[] {
  const filterNorm = opts?.personFilter ? normalizePartyName(opts.personFilter) : null;
  const events: UdharLedgerEvent[] = [];

  for (const entry of entries) {
    if (filterNorm && normalizePartyName(entry.personName) !== filterNorm) {
      continue;
    }
    const principalP = Math.max(0, toPaise(entry.principalAmount));
    const isGiven = entry.direction === 'given';
    events.push({
      id: `p-${entry.id}`,
      udharId: entry.id,
      repaymentId: null,
      repaymentMutationId: null,
      personName: entry.personName,
      date: entry.entryDate,
      kind: isGiven ? 'given' : 'taken',
      amount: fromPaise(principalP),
      deltaPaise: isGiven ? principalP : -principalP,
      runningBalance: 0,
      note: stripInternalLedgerMarkers(entry.notes) || (entry.isHistorical ? 'Opening / Historical' : ''),
      isHistorical: Boolean(entry.isHistorical),
      isLegacyAdjustment: false,
      entryRef: entry,
    });

    let repSumP = 0;
    for (const rep of entry.repayments ?? []) {
      const repP = Math.max(0, toPaise(rep.amount));
      if (repP <= 0) continue;
      repSumP += repP;
      events.push({
        id: `r-${entry.id}-${rep.id}`,
        udharId: entry.id,
        repaymentId: rep.id,
        repaymentMutationId: rep.clientMutationId ?? null,
        personName: entry.personName,
        date: rep.date || entry.entryDate,
        kind: isGiven ? 'received' : 'repaid',
        amount: fromPaise(repP),
        deltaPaise: isGiven ? -repP : repP,
        runningBalance: 0,
        note: stripInternalLedgerMarkers(rep.note),
        isHistorical: false,
        isLegacyAdjustment: false,
        entryRef: entry,
      });
    }

    const totalRepaidP = Math.max(0, toPaise(entry.repaidAmount));
    if (totalRepaidP > repSumP) {
      const diffP = totalRepaidP - repSumP;
      events.push({
        id: `l-${entry.id}`,
        udharId: entry.id,
        repaymentId: null,
        repaymentMutationId: null,
        personName: entry.personName,
        date: entry.entryDate,
        kind: isGiven ? 'received' : 'repaid',
        amount: fromPaise(diffP),
        deltaPaise: isGiven ? -diffP : diffP,
        runningBalance: 0,
        note: 'Earlier repayment',
        isHistorical: true,
        isLegacyAdjustment: true,
        entryRef: entry,
      });
    }
  }

  return events.sort(compareEventsChronological);
}

/**
 * Builds a strictly party-scoped, period-filtered Udhar Statement ledger
 * with exact Opening Balance, per-row running balance, totals, and Closing Outstanding.
 */
export function buildUdharPartyStatement(params: {
  entries: UdharEntry[];
  personName: string;
  startDate?: string | null;
  endDate?: string | null;
}): UdharPartyStatement {
  const rawStart = params.startDate?.trim() || null;
  const rawEnd = params.endDate?.trim() || null;
  const startDate = rawStart && rawEnd && rawStart > rawEnd ? rawEnd : rawStart;
  const endDate = rawStart && rawEnd && rawStart > rawEnd ? rawStart : rawEnd;

  const events = buildUdharEvents(params.entries, { personFilter: params.personName });

  let openingP = 0;
  let totalGivenP = 0;
  let totalTakenP = 0;
  let totalReceivedP = 0;
  let totalRepaidP = 0;
  const rows: UdharLedgerEvent[] = [];

  for (const ev of events) {
    if (startDate && ev.date < startDate) {
      openingP += ev.deltaPaise;
      continue;
    }
    if (endDate && ev.date > endDate) {
      continue;
    }
    if (ev.kind === 'given') totalGivenP += toPaise(ev.amount);
    else if (ev.kind === 'taken') totalTakenP += toPaise(ev.amount);
    else if (ev.kind === 'received') totalReceivedP += toPaise(ev.amount);
    else totalRepaidP += toPaise(ev.amount);

    const prevRun = rows.length > 0 ? toPaise(rows[rows.length - 1]!.runningBalance) : openingP;
    const nextRun = prevRun + ev.deltaPaise;
    rows.push({
      ...ev,
      runningBalance: fromPaise(nextRun),
    });
  }

  const closingP = rows.length > 0 ? toPaise(rows[rows.length - 1]!.runningBalance) : openingP;

  return {
    personName: params.personName,
    startDate,
    endDate,
    openingBalance: fromPaise(openingP),
    totalGiven: fromPaise(totalGivenP),
    totalTaken: fromPaise(totalTakenP),
    totalReceived: fromPaise(totalReceivedP),
    totalRepaid: fromPaise(totalRepaidP),
    closingBalance: fromPaise(closingP),
    rows,
  };
}

export function getUdharKindLabel(kind: UdharEventKind, lang: LanguageCode): string {
  if (kind === 'given') {
    return lang === 'hi' ? 'दिया' : lang === 'gu' ? 'આપ્યા' : lang === 'hg' ? 'Diya' : 'Given';
  }
  if (kind === 'taken') {
    return lang === 'hi' ? 'लिया' : lang === 'gu' ? 'લીધા' : lang === 'hg' ? 'Liya' : 'Taken';
  }
  if (kind === 'received') {
    return lang === 'hi' ? 'मिला' : lang === 'gu' ? 'મળ્યા' : lang === 'hg' ? 'Mila' : 'Received';
  }
  return lang === 'hi' ? 'चुकाया' : lang === 'gu' ? 'ચૂકવ્યા' : lang === 'hg' ? 'Chukaya' : 'Repaid';
}

function formatBalShort(amount: number, currency: CurrencyCode, lang: LanguageCode): string {
  if (amount > 0) {
    const tag = lang === 'hi' ? 'लेना' : lang === 'gu' ? 'લેવા' : 'Dr';
    return `${formatMoneyClean(amount, currency)} ${tag}`;
  }
  if (amount < 0) {
    const tag = lang === 'hi' ? 'देना' : lang === 'gu' ? 'દેવા' : 'Cr';
    return `${formatMoneyClean(Math.abs(amount), currency)} ${tag}`;
  }
  return `${formatMoneyClean(0, currency)}`;
}

function padEndCols(str: string, width: number): string {
  // Use code-point length so Hindi/Gujarati combining chars stay readable without negative repeat
  const len = Array.from(str).length;
  return len >= width ? str : `${str}${' '.repeat(width - len)}`;
}

function padStartCols(str: string, width: number): string {
  const len = Array.from(str).length;
  return len >= width ? str : `${' '.repeat(width - len)}${str}`;
}

/**
 * Formats a clean, aligned plain-text Udhar statement scoped strictly to the
 * selected party and date period, with PaisaBachao branding.
 */
export function formatUdharStatementText(params: {
  statement: UdharPartyStatement;
  brandName: string;
  currency: CurrencyCode;
  lang: LanguageCode;
  generatedDate: string;
}): string {
  const { statement, brandName, currency, lang } = params;
  const periodLine =
    statement.startDate && statement.endDate
      ? `${statement.startDate} to ${statement.endDate}`
      : statement.startDate
        ? `From ${statement.startDate}`
        : statement.endDate
          ? `Up to ${statement.endDate}`
          : lang === 'hi'
            ? 'सभी अवधि (All dates)'
            : lang === 'gu'
              ? 'બધો સમયગાળો (All dates)'
              : 'All dates';

  const rule = '----------------------------------------';
  const lines: string[] = [
    `${brandName} — ${lang === 'hi' ? 'उधार खाता स्टेटमेंट' : lang === 'gu' ? 'ઉધાર ખાતા સ્ટેટમેન્ટ' : 'Udhar Statement'}`,
    rule,
    `${lang === 'hi' ? 'नाम' : lang === 'gu' ? 'નામ' : 'Party'}: ${statement.personName}`,
    `${lang === 'hi' ? 'अवधि' : lang === 'gu' ? 'સમયગાળો' : 'Period'}: ${periodLine}`,
    `${lang === 'hi' ? 'तारीख' : lang === 'gu' ? 'તારીખ' : 'Generated'}: ${params.generatedDate}`,
    rule,
    `${padEndCols(lang === 'hi' ? 'प्रारंभिक शेष' : lang === 'gu' ? 'શરૂઆતની બાકી' : 'Opening Balance', 22)} ${padStartCols(formatBalShort(statement.openingBalance, currency, lang), 17)}`,
    rule,
  ];

  if (statement.rows.length === 0) {
    lines.push(
      lang === 'hi'
        ? 'इस अवधि में कोई लेन-देन नहीं है।'
        : lang === 'gu'
          ? 'આ સમયગાળામાં કોઈ વ્યવહાર નથી.'
          : 'No transactions in this period.',
    );
  } else {
    lines.push(
      `${padEndCols('Date', 11)} ${padEndCols('Type', 9)} ${padStartCols('Amount', 9)}  ${padStartCols('Bal', 12)}`,
    );
    for (const r of statement.rows) {
      const kindLbl = getUdharKindLabel(r.kind, lang);
      const amtStr = formatMoneyClean(r.amount, currency);
      const balStr = formatBalShort(r.runningBalance, currency, lang);
      lines.push(
        `${padEndCols(r.date, 11)} ${padEndCols(kindLbl, 9)} ${padStartCols(amtStr, 9)}  ${padStartCols(balStr, 12)}`,
      );
      if (r.note && r.note !== 'Opening / Historical') {
        lines.push(`   ↳ ${r.note}`);
      }
    }
  }

  lines.push(rule);
  if (statement.totalGiven > 0) {
    lines.push(`${padEndCols(lang === 'hi' ? 'कुल दिया' : 'Total Given', 22)} ${padStartCols(formatMoneyClean(statement.totalGiven, currency), 17)}`);
  }
  if (statement.totalTaken > 0) {
    lines.push(`${padEndCols(lang === 'hi' ? 'कुल लिया' : 'Total Taken', 22)} ${padStartCols(formatMoneyClean(statement.totalTaken, currency), 17)}`);
  }
  if (statement.totalReceived > 0) {
    lines.push(`${padEndCols(lang === 'hi' ? 'कुल मिला (वापसी)' : 'Total Received', 22)} ${padStartCols(formatMoneyClean(statement.totalReceived, currency), 17)}`);
  }
  if (statement.totalRepaid > 0) {
    lines.push(`${padEndCols(lang === 'hi' ? 'कुल चुकाया' : 'Total Repaid', 22)} ${padStartCols(formatMoneyClean(statement.totalRepaid, currency), 17)}`);
  }
  lines.push(rule);

  const closingLabel =
    statement.closingBalance > 0
      ? lang === 'hi'
        ? 'अंतिम शेष (लेना है)'
        : lang === 'gu'
          ? 'અંતિમ બાકી (લેવાના)'
          : 'Closing (To Collect)'
      : statement.closingBalance < 0
        ? lang === 'hi'
          ? 'अंतिम शेष (देना है)'
          : lang === 'gu'
            ? 'અંતિમ બાકી (દેવાના)'
            : 'Closing (To Pay)'
        : lang === 'hi'
          ? 'अंतिम शेष (चुकता)'
          : lang === 'gu'
            ? 'અંતિમ બાકી (પૂર્ણ)'
            : 'Closing (Settled)';

  lines.push(
    `${closingLabel}: ${formatMoneyClean(Math.abs(statement.closingBalance), currency)}`,
  );
  lines.push('');
  lines.push(`Shared via ${brandName}`);

  return lines.join('\n');
}
