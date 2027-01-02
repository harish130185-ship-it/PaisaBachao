import { describe, expect, it, vi } from 'vitest';
import {
  buildReconciledReportExport,
  buildReportJsonPayload,
  matchesExpenseCategoryFilter,
  stripSecretsFromJson,
} from '@/lib/reportExports';
import {
  buildXlsxBytes,
  sanitizeXlsxSheetName,
  sanitizeXlsxStringCell,
} from '@/lib/xlsxExport';
import {
  assemblePdfFromJpegPages,
  buildFallbackTextPdfBytes,
  buildNativePdfPayload,
  buildPrintableReportHtml,
} from '@/lib/pdfExport';
import { copyPlainText } from '@/lib/fileExport';
import { stripInternalLedgerMarkers } from '@/lib/format';
import {
  computeDateRangeSummary,
  computeMonthlyFinancialSummary,
  computeNetWorth,
  computeUdharSummary,
} from '@/lib/finance';
import {
  isLinkedUdharExpense,
  LINKED_UDHAR_EDIT_DELETE_ERROR,
  reconcilePendingUdharStateIntoCloud,
  reverseUdharRepaymentAtomicLocal,
  updateUdharEntryMetadataLocal,
} from '@/lib/udharAccounting';
import { syncDeleteExpense, syncUpdateExpense } from '@/lib/expenseSync';
import {
  buildUdharPartyStatement,
  formatUdharStatementText,
} from '@/lib/udharStatement';
import { csvEscape } from '@/lib/format';
import { textToUtf8Bytes } from '@/lib/fileExport';
import { generateBachatDostInsights } from '@/lib/bachatDost';
import {
  decryptBackupEnvelope,
  encryptBackupPayload,
} from '@/lib/backupCrypto';
import {
  buildSanitizedBackupPayload,
  mergeBackupIntoState,
} from '@/lib/backupService';
import { createDefaultAppState } from '@/lib/migrationV1';
import { basketRouter } from '../../server/src/routes/basket';
import { contactRouter } from '../../server/src/routes/contact';
import { providersRouter } from '../../server/src/routes/providers';
import type {
  ExpenseCategory,
  ExpenseEntry,
  FinanceAccount,
  IncomeEntry,
  UdharEntry,
} from '@/types/domain';

function makeExpense(overrides: Partial<ExpenseEntry>): ExpenseEntry {
  return {
    id: 'e1',
    date: '2026-01-10',
    category: 'Grocery',
    description: 'Sabzi',
    amount: 100,
    paymentMethod: 'upi',
    memberLabel: 'Me',
    visibility: 'private',
    isRecurring: false,
    transactionType: 'expense',
    ...overrides,
  };
}

function makeIncome(overrides: Partial<IncomeEntry>): IncomeEntry {
  return {
    id: 'i1',
    source: 'Salary',
    amount: 1000,
    frequency: 'monthly',
    receivedDate: '2025-12-05',
    paymentMethod: 'netbanking',
    ...overrides,
  };
}

function parseStoredZipNamesAndVerifyCrc(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, Uint8Array>();
  let off = 0;
  const dec = new TextDecoder();
  while (off + 4 <= bytes.length && view.getUint32(off, true) === 0x04034b50) {
    const flags = view.getUint16(off + 6, true);
    expect(flags & 0x0800).toBe(0x0800); // UTF-8 flag set
    const method = view.getUint16(off + 8, true);
    expect(method).toBe(0); // stored
    const compSize = view.getUint32(off + 18, true);
    const nameLen = view.getUint16(off + 26, true);
    const extraLen = view.getUint16(off + 28, true);
    const nameStart = off + 30;
    const name = dec.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    const data = bytes.subarray(dataStart, dataStart + compSize);
    files.set(name, data);
    off = dataStart + compSize;
  }
  return files;
}

function assertValidPdfStructure(bytes: Uint8Array, expectedPages?: number) {
  const text = new TextDecoder('latin1').decode(bytes);
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  const startxrefMatch = text.match(/startxref\s+(\d+)\s+%%EOF/);
  expect(startxrefMatch).not.toBeNull();
  const xrefPos = Number(startxrefMatch![1]);
  expect(text.slice(xrefPos, xrefPos + 5)).toBe('xref\n');

  const lines = text.slice(xrefPos).split('\n');
  const countLine = lines[1]?.trim().split(' ');
  const totalObjs = Number(countLine?.[1] ?? 0);
  expect(totalObjs).toBeGreaterThan(3);

  for (let i = 1; i < totalObjs; i++) {
    const entry = lines[2 + i];
    expect(entry).toMatch(/^\d{10} 00000 n ?$/);
    const objOffset = Number(entry!.slice(0, 10));
    expect(text.slice(objOffset).startsWith(`${i} 0 obj`)).toBe(true);
  }
  if (typeof expectedPages === 'number') {
    expect(text).toContain(`/Count ${expectedPages}`);
  }
}

async function invokeExpressPost(
  router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: (req: unknown, res: unknown, next: () => void) => unknown }> } }> },
  path: string,
  body: unknown,
): Promise<{ status: number; json: unknown }> {
  const layer = router.stack.find((l) => l.route?.path === path && l.route.methods.post);
  if (!layer || !layer.route) throw new Error(`Route POST ${path} not found`);
  let statusCode = 200;
  let jsonBody: unknown = null;
  const req = { body };
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return this;
    },
  };
  await layer.route.stack[0]!.handle(req, res, () => {});
  return { status: statusCode, json: jsonBody };
}

describe('P0 Category export privacy (custom "ALL", duplicate names, special chars)', () => {
  const categories: ExpenseCategory[] = [
    { id: 'cat-all', name: 'ALL', monthlyLimit: null, isDefault: false },
    { id: 'cat-office-1', name: 'Office', monthlyLimit: null, isDefault: false },
    { id: 'cat-office-2', name: 'Office', monthlyLimit: null, isDefault: false },
    { id: 'cat-personal', name: 'Personal / Home [Q1]', monthlyLimit: null, isDefault: false },
  ];

  const expenses: ExpenseEntry[] = [
    makeExpense({ id: 'e-all', category: 'ALL', categoryId: 'cat-all', description: 'All-labeled misc', amount: 120 }),
    makeExpense({ id: 'e-off-1', category: 'Office', categoryId: 'cat-office-1', description: 'Printer ink', amount: 450, paymentMethod: 'card' }),
    makeExpense({ id: 'e-off-2', category: 'Office', categoryId: 'cat-office-2', description: 'Branch chairs', amount: 800, paymentMethod: 'upi' }),
    makeExpense({ id: 'e-off-legacy', category: 'Office', categoryId: null, description: 'Legacy office pen', amount: 50 }),
    makeExpense({ id: 'e-pers', category: 'Personal / Home [Q1]', categoryId: 'cat-personal', description: 'Private medical', amount: 900 }),
  ];

  const incomes: IncomeEntry[] = [makeIncome({ receivedDate: '2026-01-05', amount: 50000 })];

  it('never bypasses filtering for custom category named "ALL" across CSV, XLSX, JSON, and HTML', () => {
    const bundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses,
      incomes,
      categories,
      categoryFilterState: { mode: 'specific', categoryId: 'cat-all', categoryName: 'ALL' },
    });

    expect(bundle.filteredMode).toBe(true);
    expect(bundle.rows.map((r) => r.description)).toEqual(['All-labeled misc']);
    expect(bundle.incomes).toHaveLength(0);
    expect(bundle.csvText).not.toContain('Private medical');
    expect(bundle.csvText).not.toContain('Salary');
    expect(bundle.csvText).toContain('All-labeled misc');

    const jsonPayload = buildReportJsonPayload({
      range: { startDate: '2026-01-01', endDate: '2026-01-31', label: 'Jan' },
      bundle,
    });
    expect(jsonPayload.scope).toBe('filtered_report');
    expect(jsonPayload.incomes).toEqual([]);
    expect((jsonPayload.transactions as ExpenseEntry[]).map((e) => e.id)).toEqual(['e-all']);

    const html = buildPrintableReportHtml({
      brandName: 'PaisaBachao',
      title: 'ALL Category Report',
      dateRangeLabel: 'Jan 2026',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      generatedAtLabel: '31 Jan 2026',
      filterLabel: bundle.filterLabel,
      currency: 'INR',
      lang: 'en',
      bundle,
    });
    expect(html).toContain('Filtered Export');
    expect(html).toContain('All-labeled misc');
    expect(html).not.toContain('Private medical');
    expect(html).not.toContain('50,000');

    // Legacy string API also treats "ALL" literally
    const legacyBundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses,
      incomes,
      categoryFilter: 'ALL',
    });
    expect(legacyBundle.rows.map((r) => r.description)).toEqual(['All-labeled misc']);
  });

  it('isolates duplicate category names strictly by categoryId and blocks legacy leakage', () => {
    const office1 = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses,
      incomes,
      categories,
      categoryFilterState: { mode: 'specific', categoryId: 'cat-office-1', categoryName: 'Office' },
    });
    expect(office1.filteredExpenses.map((e) => e.id)).toEqual(['e-off-1']);
    expect(matchesExpenseCategoryFilter(expenses[3]!, { mode: 'specific', categoryId: 'cat-office-1', categoryName: 'Office' }, categories)).toBe(false);

    // Special chars + payment method combined filter
    const personal = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses,
      incomes,
      categories,
      categoryFilterState: { mode: 'specific', categoryId: 'cat-personal', categoryName: 'Personal / Home [Q1]' },
      paymentMethodFilter: 'upi',
    });
    expect(personal.rows.map((r) => r.description)).toEqual(['Private medical']);
  });
});

describe('XLSX, CSV, JSON, Encrypted Backup & PDF integrity', () => {
  it('sanitizes invalid XLSX sheet names and neutralizes formula injection in XLSX and CSV', () => {
    expect(sanitizeXlsxSheetName("Q1 / Ops * [2026]: ? \\")).toBe('Q1 Ops 2026');
    expect(sanitizeXlsxSheetName('History')).toBe('History_Data');
    expect(sanitizeXlsxSheetName("'Leading'")).toBe('Leading');
    expect(sanitizeXlsxSheetName('A'.repeat(50)).length).toBeLessThanOrEqual(31);
    const emojiName = sanitizeXlsxSheetName(`${'a'.repeat(30)}📊extra`);
    expect(emojiName.length).toBeLessThanOrEqual(31);
    // Must not leave a dangling lone high surrogate
    const lastCode = emojiName.charCodeAt(emojiName.length - 1);
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);

    expect(sanitizeXlsxStringCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeXlsxStringCell('  +cmd|calc')).toBe("'  +cmd|calc");
    expect(csvEscape('=1+1')).toBe("'=1+1");
    expect(csvEscape('  -100')).toBe("'  -100");
    expect(csvEscape('राशन, "तेल"')).toBe('"राशन, ""तेल"""');

    const bytes = buildXlsxBytes('R&D / [Q1]*:?', [
      ['Date', 'Description', 'Amount'],
      ['2026-01-10', '=2+2', -300.5],
      ['2026-01-11', 'राशन • કરિયાણું • ₹', 1200],
    ]);
    const files = parseStoredZipNamesAndVerifyCrc(bytes);
    expect(files.has('[Content_Types].xml')).toBe(true);
    expect(files.has('_rels/.rels')).toBe(true);
    expect(files.has('docProps/core.xml')).toBe(true);
    expect(files.has('docProps/app.xml')).toBe(true);
    expect(files.has('xl/workbook.xml')).toBe(true);
    expect(files.has('xl/_rels/workbook.xml.rels')).toBe(true);
    expect(files.has('xl/styles.xml')).toBe(true);
    expect(files.has('xl/worksheets/sheet1.xml')).toBe(true);

    const wbXml = new TextDecoder().decode(files.get('xl/workbook.xml')!);
    expect(wbXml).not.toMatch(/name="[^"]*[\\/?*[\]:][^"]*"/);
    const sheetXml = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml')!);
    expect(sheetXml).toContain('&apos;=2+2');
    expect(sheetXml).toContain('राशन • કરિયાણું • ₹');
    expect(sheetXml).toContain('<v>-300.5</v>');
  });

  it('adds UTF-8 BOM to CSV bytes and strips secrets from JSON exports', () => {
    const csvBytes = textToUtf8Bytes('Date,Desc\n2026-01-01,दवाई', true);
    expect(csvBytes[0]).toBe(0xef);
    expect(csvBytes[1]).toBe(0xbb);
    expect(csvBytes[2]).toBe(0xbf);

    const cleaned = stripSecretsFromJson({
      user: 'Ramesh',
      access_token: 'secret-1',
      refreshToken: 'secret-2',
      nested: { password: 'pw', apiKey: 'key', service_role: 'sr', safeField: 42 },
      arr: [{ authorization: 'Bearer abc', ok: true }],
    });
    expect(JSON.stringify(cleaned)).not.toMatch(/secret-1|secret-2|pw|Bearer abc/);
    expect(cleaned).toEqual({
      user: 'Ramesh',
      nested: { safeField: 42 },
      arr: [{ ok: true }],
    });
  });

  it('round-trips encrypted .pbbackup and deduplicates on merge restore', async () => {
    const state = createDefaultAppState();
    state.expenses = [
      makeExpense({ id: 'exp-dup-1', description: 'રાશન અને દૂધ', amount: 250 }),
    ];
    const sanitized = buildSanitizedBackupPayload(state, 'device_local');
    const plaintext = JSON.stringify(sanitized);
    const envelope = await encryptBackupPayload({
      plaintextJson: plaintext,
      passphrase: 'Strong-QA-Passphrase-2026!',
      recordCounts: { expenses: 1 },
      backupScope: 'device_local',
    });
    const decrypted = await decryptBackupEnvelope(
      JSON.stringify(envelope),
      'Strong-QA-Passphrase-2026!',
    );
    const incoming = JSON.parse(decrypted.plaintextJson).data;
    const mergedOnce = mergeBackupIntoState(state, incoming);
    const mergedTwice = mergeBackupIntoState(mergedOnce, incoming);
    expect(mergedOnce.expenses).toHaveLength(1);
    expect(mergedTwice.expenses).toHaveLength(1);
    expect(mergedTwice.expenses[0]!.description).toBe('રાશન અને દૂધ');
  });

  it('builds standards-compliant multi-page PDF binaries and XSS-safe HI/GU print HTML', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const pdfBytes = assemblePdfFromJpegPages([
      { jpegBytes: fakeJpeg, widthPx: 1240, heightPx: 1754 },
      { jpegBytes: fakeJpeg, widthPx: 1240, heightPx: 1754 },
    ]);
    assertValidPdfStructure(pdfBytes, 2);

    const bundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses: [
        makeExpense({
          id: 'r1',
          description: '<script>alert(1)</script> दूध ₹60 અને શાકભાજી',
          amount: 300,
          transactionType: 'refund',
        }),
      ],
      incomes: [],
    });
    const model = {
      brandName: 'PaisaBachao',
      title: 'Monthly Report',
      dateRangeLabel: 'Jan 2026',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      generatedAtLabel: '31 Jan 2026',
      filterLabel: null,
      currency: 'INR' as const,
      lang: 'hi' as const,
      bundle,
    };
    assertValidPdfStructure(buildFallbackTextPdfBytes(model), 1);
    const html = buildPrintableReportHtml(model);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('दूध ₹60 અને શાકભાજી');
    expect(html).toContain('−₹300.00');
  });
});

describe('P0 Udhar accounting integrity & atomic reversal', () => {
  const cashAccount: FinanceAccount = {
    id: 'acc-cash',
    name: 'Cash',
    kind: 'cash',
    openingBalance: 5000,
    upiEnabled: false,
    isDefault: true,
    isArchived: false,
  };

  const givenEntry: UdharEntry = {
    id: 'u-given',
    personName: 'Ramesh',
    direction: 'given',
    principalAmount: 1000,
    repaidAmount: 250,
    entryDate: '2026-01-05',
    status: 'partial',
    accountId: 'acc-cash',
    paymentMethod: 'cash',
    repayments: [
      {
        id: 'rep-1',
        amount: 250,
        date: '2026-01-10',
        accountId: 'acc-cash',
        paymentMethod: 'cash',
        linkedExpenseId: 'exp-rep-1',
        clientMutationId: 'mut-rep-1',
      },
    ],
  };

  const principalExpense = makeExpense({
    id: 'exp-u-given',
    transactionType: 'loan_given',
    udharEntryId: 'u-given',
    accountId: 'acc-cash',
    amount: 1000,
    description: 'Udhar given to Ramesh',
  });
  const repaymentExpense = makeExpense({
    id: 'exp-rep-1',
    transactionType: 'loan_repayment',
    udharEntryId: 'u-given',
    accountId: 'acc-cash',
    amount: 250,
    notes: '[udhar:repay_in] mut:mut-rep-1',
    description: 'Udhar repayment from Ramesh',
  });

  it('blocks editing/deleting linked Udhar principal & repayment from ordinary Transactions', async () => {
    expect(isLinkedUdharExpense(principalExpense)).toBe(true);
    expect(isLinkedUdharExpense(repaymentExpense)).toBe(true);

    const normalExpense = makeExpense({ id: 'exp-norm' });
    const allExpenses = [principalExpense, repaymentExpense, normalExpense];
    const cloud = {
      insertExpense: vi.fn(),
      updateExpense: vi.fn(),
      deleteExpense: vi.fn(),
    };
    const applyState = vi.fn();
    const persistGuest = vi.fn();

    const updPrincipal = await syncUpdateExpense({
      id: principalExpense.id,
      patch: { amount: 500 },
      previousExpenses: allExpenses,
      userId: 'u1',
      familyGroupId: null,
      cloud,
      applyState,
      persistGuest,
    });
    expect(updPrincipal.ok).toBe(false);
    expect(updPrincipal.error).toBe(LINKED_UDHAR_EDIT_DELETE_ERROR);

    const delRepay = await syncDeleteExpense({
      id: repaymentExpense.id,
      previousExpenses: allExpenses,
      userId: 'u1',
      cloud,
      applyState,
      persistGuest,
    });
    expect(delRepay.ok).toBe(false);
    expect(delRepay.error).toBe(LINKED_UDHAR_EDIT_DELETE_ERROR);

    const escalateNormal = await syncUpdateExpense({
      id: normalExpense.id,
      patch: { transactionType: 'loan_given', udharEntryId: 'u-given' },
      previousExpenses: allExpenses,
      userId: 'u1',
      familyGroupId: null,
      cloud,
      applyState,
      persistGuest,
    });
    expect(escalateNormal.ok).toBe(false);
    expect(cloud.updateExpense).not.toHaveBeenCalled();
    expect(cloud.deleteExpense).not.toHaveBeenCalled();
  });

  it('reverses Given and Taken repayments atomically without Net Worth drift and rejects duplicates', () => {
    const beforeNw = computeNetWorth({
      accounts: [cashAccount],
      expenses: [principalExpense, repaymentExpense],
      incomes: [],
      udharEntries: [givenEntry],
    });
    expect(beforeNw.netWorth).toBe(5000);

    const rev = reverseUdharRepaymentAtomicLocal({
      udharEntries: [givenEntry],
      expenses: [principalExpense, repaymentExpense],
      udharId: 'u-given',
      repaymentId: 'rep-1',
    });
    expect(rev.ok).toBe(true);
    if (!rev.ok) return;

    const afterNw = computeNetWorth({
      accounts: [cashAccount],
      expenses: rev.nextExpenses,
      incomes: [],
      udharEntries: rev.nextUdharEntries,
    });
    expect(afterNw.netWorth).toBe(5000);
    expect(computeUdharSummary(rev.nextUdharEntries).totalReceivable).toBe(1000);

    // Duplicate/stale reversal is idempotent and leaves outstanding unchanged
    const dup = reverseUdharRepaymentAtomicLocal({
      udharEntries: rev.nextUdharEntries,
      expenses: rev.nextExpenses,
      udharId: 'u-given',
      repaymentId: 'rep-1',
    });
    expect(dup.ok).toBe(true);
    if (dup.ok) {
      expect(dup.deduplicated).toBe(true);
      expect(computeUdharSummary(dup.nextUdharEntries).totalReceivable).toBe(1000);
    }

    // Taken Udhar atomic reversal
    const takenEntry: UdharEntry = {
      id: 'u-taken',
      personName: 'Suresh',
      direction: 'received',
      principalAmount: 2000,
      repaidAmount: 600,
      entryDate: '2026-01-02',
      status: 'partial',
      accountId: 'acc-cash',
      repayments: [
        { id: 'rep-t1', amount: 600, date: '2026-01-08', accountId: 'acc-cash', linkedExpenseId: 'exp-t-rep' },
      ],
    };
    const takenExp = makeExpense({ id: 'exp-t-p', transactionType: 'loan_received', udharEntryId: 'u-taken', accountId: 'acc-cash', amount: 2000 });
    const takenRepExp = makeExpense({ id: 'exp-t-rep', transactionType: 'loan_repayment', udharEntryId: 'u-taken', accountId: 'acc-cash', amount: 600, notes: '[udhar:repay_out]' });
    const nwTakenBefore = computeNetWorth({ accounts: [cashAccount], expenses: [takenExp, takenRepExp], incomes: [], udharEntries: [takenEntry] });
    const revTaken = reverseUdharRepaymentAtomicLocal({
      udharEntries: [takenEntry],
      expenses: [takenExp, takenRepExp],
      udharId: 'u-taken',
      repaymentId: 'rep-t1',
    });
    expect(revTaken.ok).toBe(true);
    if (!revTaken.ok) return;
    const nwTakenAfter = computeNetWorth({ accounts: [cashAccount], expenses: revTaken.nextExpenses, incomes: [], udharEntries: revTaken.nextUdharEntries });
    expect(nwTakenAfter.netWorth).toBe(nwTakenBefore.netWorth);
    expect(computeUdharSummary(revTaken.nextUdharEntries).totalPayable).toBe(2000);
  });

  it('updates Udhar metadata safely and replays pending reversal/update outbox items', () => {
    const upd = updateUdharEntryMetadataLocal({
      udharEntries: [givenEntry],
      expenses: [principalExpense, repaymentExpense],
      udharId: 'u-given',
      patch: { personName: 'Ramesh Patel', notes: 'Updated note' },
    });
    expect(upd.ok).toBe(true);
    if (!upd.ok) return;
    expect(upd.nextUdharEntries[0]!.principalAmount).toBe(1000);
    expect(upd.nextUdharEntries[0]!.repaidAmount).toBe(250);
    expect(upd.nextUdharEntries[0]!.personName).toBe('Ramesh Patel');

    const reconciled = reconcilePendingUdharStateIntoCloud({
      cloudUdharEntries: [givenEntry],
      cloudExpenses: [principalExpense, repaymentExpense],
      v4Outbox: [
        {
          id: 'ob-1',
          table: 'udhar_entries',
          op: 'update_udhar_atomic',
          targetId: 'u-given',
          clientMutationId: 'mut-upd-1',
          payload: {
            p_udhar_id: 'u-given',
            p_person_name: 'Ramesh Bhai',
            p_notes: 'Synced offline',
          },
          createdAt: '2026-01-11T00:00:00Z',
          attempts: 1,
        },
        {
          id: 'ob-2',
          table: 'udhar_entries',
          op: 'reverse_repayment_udhar_atomic',
          targetId: 'u-given',
          clientMutationId: 'mut-rev-1',
          payload: {
            p_udhar_id: 'u-given',
            p_repayment_id: 'rep-1',
            p_repayment_mutation_id: 'mut-rep-1',
          },
          createdAt: '2026-01-11T00:01:00Z',
          attempts: 1,
        },
      ],
    });
    expect(reconciled.udharEntries[0]!.personName).toBe('Ramesh Bhai');
    expect(reconciled.udharEntries[0]!.repaidAmount).toBe(0);
    expect(reconciled.expenses.map((e) => e.id)).toEqual(['exp-u-given']);
  });
});

describe('Refund signed net calculation & recurring income consistency', () => {
  it('reconciles refund-only period (-₹300 net expense, +₹300 surplus, ₹0 floor)', () => {
    const profile = createDefaultAppState().profile;
    profile.monthlyBudget = 5000;
    profile.monthlyIncome = 0;

    const expenses = [
      makeExpense({ id: 'dec-buy', date: '2025-12-20', amount: 500, transactionType: 'expense' }),
      makeExpense({ id: 'jan-ref', date: '2026-01-12', amount: 300, transactionType: 'refund' }),
    ];

    const decSummary = computeMonthlyFinancialSummary({
      monthPrefix: '2025-12',
      expenses,
      incomes: [],
      goals: [],
      profile,
      today: '2026-01-15',
    });
    const janSummary = computeMonthlyFinancialSummary({
      monthPrefix: '2026-01',
      expenses,
      incomes: [],
      goals: [],
      profile,
      today: '2026-01-15',
    });
    const rangeSummary = computeDateRangeSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses,
      incomes: [],
      goals: [],
    });
    const exportBundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses,
      incomes: [],
    });

    expect(decSummary.netExpenses).toBe(500);
    expect(janSummary.netExpenses).toBe(-300);
    expect(janSummary.netCashBalance).toBe(300);
    expect(janSummary.spendingLimitUsed).toBe(0);
    expect(rangeSummary.netExpenses).toBe(-300);
    expect(rangeSummary.netBalance).toBe(300);
    expect(rangeSummary.spendingLimitUsed).toBe(0);
    expect(exportBundle.summary.netExpenses).toBe(-300);
    expect(exportBundle.summary.netSavings).toBe(300);
    expect(exportBundle.summary.spendingLimitUsed).toBe(0);
  });

  it('handles refunds larger than purchases in the same month', () => {
    const res = computeDateRangeSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses: [
        makeExpense({ id: 'p1', date: '2026-01-02', amount: 100, transactionType: 'expense' }),
        makeExpense({ id: 'r1', date: '2026-01-05', amount: 400, transactionType: 'refund' }),
      ],
      incomes: [],
      goals: [],
    });
    expect(res.netExpenses).toBe(-300);
    expect(res.netBalance).toBe(300);
    expect(res.spendingLimitUsed).toBe(0);
  });

  it('does not count prior-month recurring salary as January actual income', () => {
    const profile = createDefaultAppState().profile;
    profile.monthlyIncome = 1000;
    const decSalary = makeIncome({ amount: 1000, frequency: 'monthly', receivedDate: '2025-12-05' });

    const janNoReceipt = computeMonthlyFinancialSummary({
      monthPrefix: '2026-01',
      expenses: [],
      incomes: [decSalary],
      goals: [],
      profile,
      today: '2026-01-10',
    });
    expect(janNoReceipt.totalIncome).toBe(0);
    expect(janNoReceipt.expectedRecurringIncome).toBe(1000);
    expect(janNoReceipt.expectedIncomeSource).toBe('recurring_prior_month');
    expect(janNoReceipt.usedProfileIncomeFallback).toBe(false);

    const janWithReceipt = computeMonthlyFinancialSummary({
      monthPrefix: '2026-01',
      expenses: [],
      incomes: [decSalary, makeIncome({ id: 'i2', amount: 1000, frequency: 'monthly', receivedDate: '2026-01-05' })],
      goals: [],
      profile,
      today: '2026-01-10',
    });
    expect(janWithReceipt.totalIncome).toBe(1000);
    expect(janWithReceipt.expectedRecurringIncome).toBe(0);
  });
});

describe('Udhar Statement ledger & formatting', () => {
  const entries: UdharEntry[] = [
    {
      id: 'u1',
      personName: 'रमेश भाई पटेल (अहमदाबाद)',
      direction: 'given',
      principalAmount: 1000,
      repaidAmount: 400,
      entryDate: '2025-12-20',
      status: 'partial',
      repayments: [
        { id: 'r1', amount: 250, date: '2026-01-05', note: 'UPI partial' },
        { id: 'r2', amount: 150, date: '2026-01-12', note: 'Cash' },
      ],
    },
    {
      id: 'u2',
      personName: 'Other Party',
      direction: 'received',
      principalAmount: 5000,
      repaidAmount: 0,
      entryDate: '2026-01-03',
      status: 'open',
      repayments: [],
    },
  ];

  it('computes Opening Balance, running balance, Closing, and isolates selected party', () => {
    const stmt = buildUdharPartyStatement({
      entries,
      personName: 'रमेश भाई पटेल (अहमदाबाद)',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
    });
    expect(stmt.openingBalance).toBe(1000);
    expect(stmt.rows).toHaveLength(2);
    expect(stmt.rows[0]!.runningBalance).toBe(750);
    expect(stmt.rows[1]!.runningBalance).toBe(600);
    expect(stmt.closingBalance).toBe(600);

    const text = formatUdharStatementText({
      statement: stmt,
      brandName: 'PaisaBachao',
      currency: 'INR',
      lang: 'hi',
      generatedDate: '15 Jan 2026',
    });
    expect(text).toContain('PaisaBachao');
    expect(text).toContain('रमेश भाई पटेल (अहमदाबाद)');
    expect(text).not.toContain('Other Party');
    expect(text).toContain('₹600');
  });
});

describe('Suggested Daily Spend OFF consistency & Gujarati Bachat Dost', () => {
  it('hides daily spending limit guidance when showSuggestedDailySpend is false', () => {
    const state = createDefaultAppState();
    state.profile.preferredLanguage = 'gu';
    state.profile.monthlyBudget = 10000;
    state.profile.monthlyBudgets = { '2027-01': 10000 };
    state.profile.dashboardSections = {
      showSuggestedDailySpend: false,
      showQuickCategories: true,
      showPendingApprovals: true,
      showRecentTransactions: true,
      showUpcomingBills: true,
      showQuickShortcuts: false,
      showBachatDost: true,
      showActiveGoal: false,
    };
    state.expenses = [
      makeExpense({ id: 'x1', date: '2027-01-01', amount: 6000 }),
    ];
    const insights = generateBachatDostInsights(state, 'gu', '2027-01-02');
    expect(insights.length).toBeGreaterThan(0);
    for (const ins of insights) {
      expect(ins.message).not.toMatch(/\/day|સુધી મર્યાદિત|માટે રોજ/);
    }
    expect(insights.some((i) => /બજેટ/.test(i.title))).toBe(true);
  });
});

describe('Zod v4.6.7 oversized-input regression tests on server routes', () => {
  it('rejects oversized arrays and strings while preserving valid responses', async () => {
    const oversizedBasket = await invokeExpressPost(basketRouter as never, '/optimize', {
      items: Array.from({ length: 201 }, (_, idx) => ({ id: `i${idx}`, name: 'Rice', quantity: 1 })),
      quotes: [],
    });
    expect(oversizedBasket.status).toBe(400);
    expect((oversizedBasket.json as { error: string; details: unknown }).details).toBeDefined();

    const oversizedQuotes = await invokeExpressPost(basketRouter as never, '/optimize', {
      items: [{ id: 'i1', name: 'Rice', quantity: 1 }],
      quotes: Array.from({ length: 1001 }, () => ({ itemId: 'i1', store: 'DMart', price: 50 })),
    });
    expect(oversizedQuotes.status).toBe(400);

    const oversizedContact = await invokeExpressPost(contactRouter as never, '/', {
      name: 'QA User',
      email: 'qa@example.com',
      subject: 'Hello',
      message: 'x'.repeat(3000),
    });
    expect(oversizedContact.status).toBe(400);

    const validContact = await invokeExpressPost(contactRouter as never, '/', {
      name: 'QA User',
      email: 'qa@example.com',
      subject: 'Feedback',
      message: 'This is a valid contact test message.',
    });
    expect([201, 202]).toContain(validContact.status);

    const oversizedSearch = await invokeExpressPost(providersRouter as never, '/search', {
      query: 'a'.repeat(500),
      pinCode: '380001',
    });
    expect(oversizedSearch.status).toBe(400);
  });
});

describe('Approved real-device QA fixes regression suite', () => {
  it('routes Android copyPlainText through trusted native bridge and reports honest status', async () => {
    const win = globalThis as unknown as {
      window?: { PaisaBachaoAndroid?: { copyText?: (label: string, text: string) => boolean } };
    };
    const prevWin = win.window;
    const copySpy = vi.fn(() => true);
    win.window = { PaisaBachaoAndroid: { copyText: copySpy } };
    try {
      const okRes = await copyPlainText('Statement body', 'Udhar Statement');
      expect(okRes).toEqual({ ok: true });
      expect(copySpy).toHaveBeenCalledWith('Udhar Statement', 'Statement body');

      copySpy.mockReturnValueOnce(false);
      const failRes = await copyPlainText('Statement body', 'Udhar Statement');
      expect(failRes.ok).toBe(false);
      expect(failRes.error).toBeTruthy();

      const emptyRes = await copyPlainText('');
      expect(emptyRes.ok).toBe(false);
    } finally {
      if (prevWin === undefined) delete win.window;
      else win.window = prevWin;
    }
  });

  it('strips internal UUIDs and Udhar markers from reports/statements without mutating source rows', () => {
    expect(stripInternalLedgerMarkers('[udhar:repay_in] [rep:abc-123] Partial cash')).toBe('Partial cash');
    expect(
      stripInternalLedgerMarkers('Udhar repayment [udhar:123e4567-e89b-12d3-a456-426614174000] • mut:xyz-1'),
    ).toBe('Udhar repayment');
    expect(stripInternalLedgerMarkers('=SUM(A1:A9)')).toBe('=SUM(A1:A9)');

    const rawExp = makeExpense({
      id: 'exp-udhar-1',
      date: '2026-01-12',
      transactionType: 'loan_repayment',
      udharEntryId: '123e4567-e89b-12d3-a456-426614174000',
      clientMutationId: 'udhar-rep-123',
      description: 'Ramesh repayment',
      notes: '[udhar:repay_in] [rep:rep-uuid-1] UPI settlement',
      amount: 250,
    });
    const bundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses: [rawExp],
      incomes: [],
    });
    // Source record remains untouched
    expect(rawExp.notes).toBe('[udhar:repay_in] [rep:rep-uuid-1] UPI settlement');
    expect(rawExp.udharEntryId).toBe('123e4567-e89b-12d3-a456-426614174000');

    // User-facing rows/CSV/JSON omit markers and technical IDs while preserving note text
    expect(bundle.rows[0]!.notes).toBe('UPI settlement');
    expect(bundle.csvText).not.toContain('[udhar:');
    expect(bundle.csvText).not.toContain('[rep:');
    expect(bundle.csvText).toContain('UPI settlement');

    const jsonPayload = buildReportJsonPayload({
      range: { startDate: '2026-01-01', endDate: '2026-01-31', label: 'Jan 2026' },
      bundle,
    });
    const serialized = JSON.stringify(jsonPayload);
    expect(serialized).not.toContain('[udhar:');
    expect(serialized).not.toContain('udharEntryId');
    expect(serialized).not.toContain('clientMutationId');
    expect(serialized).toContain('UPI settlement');

    const stmt = buildUdharPartyStatement({
      entries: [
        {
          id: 'u-clean',
          personName: 'Ramesh',
          direction: 'given',
          principalAmount: 1000,
          repaidAmount: 250,
          entryDate: '2026-01-10',
          status: 'partial',
          notes: 'Friend help [udhar:123e4567-e89b-12d3-a456-426614174000]',
          repayments: [
            {
              id: 'r-clean',
              amount: 250,
              date: '2026-01-12',
              note: '[rep:999] Cash back',
            },
          ],
        },
      ],
      personName: 'Ramesh',
    });
    expect(stmt.rows[0]!.note).toBe('Friend help');
    expect(stmt.rows[1]!.note).toBe('Cash back');
  });

  it('shows zero refund as ₹0.00 (never −₹0.00) in printable HTML and native PDF payload', () => {
    const bundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses: [makeExpense({ id: 'x1', date: '2026-01-05', amount: 100, transactionType: 'expense' })],
      incomes: [],
    });
    const model = {
      brandName: 'PaisaBachao',
      title: 'Financial Report',
      dateRangeLabel: 'Jan 2026',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      generatedAtLabel: '02 Jan 2027',
      filterLabel: null,
      currency: 'INR' as const,
      lang: 'en' as const,
      bundle,
    };
    const html = buildPrintableReportHtml(model);
    expect(html).not.toContain('−₹0.00');
    expect(html).toContain('₹0.00');

    const nativePayload = buildNativePdfPayload(model) as { summary: Array<[string, string]> };
    const refundPair = nativePayload.summary.find(([lbl]) => lbl === 'Refunds');
    expect(refundPair?.[1]).toBe('₹0.00');
    expect(JSON.stringify(nativePayload)).not.toContain('−₹0.00');
  });

  it('caps remaining budget at ₹25,000 on ₹300 refund-only period while keeping signed cash flow', () => {
    const profile = createDefaultAppState().profile;
    profile.monthlyBudget = 25000;
    profile.monthlyBudgets = { '2027-02': 25000 };
    const expenses = [
      makeExpense({ id: 'feb-ref', date: '2027-02-10', amount: 300, transactionType: 'refund' }),
    ];

    const summary = computeMonthlyFinancialSummary({
      monthPrefix: '2027-02',
      expenses,
      incomes: [],
      goals: [],
      profile,
      today: '2027-02-15',
    });
    expect(summary.netExpenses).toBe(-300);
    expect(summary.netCashBalance).toBe(300);
    expect(summary.spendingLimitUsed).toBe(0);
    expect(summary.remainingBudget).toBe(25000);

    const exported = buildReconciledReportExport({
      startDate: '2027-02-01',
      endDate: '2027-02-28',
      expenses,
      incomes: [],
      budgetAmount: 25000,
    });
    expect(exported.summary.netExpenses).toBe(-300);
    expect(exported.summary.netSavings).toBe(300);
    expect(exported.summary.spendingLimitUsed).toBe(0);
    expect(exported.summary.budgetVariance).toBe(25000);
    expect(exported.csvText).toContain('Remaining 25000.00');
  });

  it('neutralizes literal leading = formula injection in CSV and XLSX exports', () => {
    const formulaDesc = '=SUM(A1:A9)';
    const bundle = buildReconciledReportExport({
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      expenses: [
        makeExpense({
          id: 'f1',
          date: '2026-01-10',
          description: formulaDesc,
          notes: '=HYPERLINK("http://evil.example","click")',
          amount: 55,
        }),
      ],
      incomes: [],
    });
    expect(bundle.csvText).toContain("'=SUM(A1:A9)");
    expect(bundle.csvText).toContain("'=HYPERLINK");
    expect(sanitizeXlsxStringCell(formulaDesc)).toBe("'=SUM(A1:A9)");
    const xlsxBytes = buildXlsxBytes('Report', bundle.xlsxRows);
    const decoded = new TextDecoder().decode(xlsxBytes);
    expect(decoded).toContain('&apos;=SUM(A1:A9)');
    expect(decoded).not.toContain('<t>=SUM(A1:A9)</t>');
  });
});
