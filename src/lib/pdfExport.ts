import type { CurrencyCode, LanguageCode } from '@/types/domain';
import {
  exportBinaryFile,
  getAndroidFileBridge,
  sanitizeDownloadFileName,
  waitForAndroidFileResult,
  type ExportAction,
  type FileExportResult,
} from './fileExport';
import { formatMoney } from './format';
import type { ReconciledReportExport } from './reportExports';

export interface PrintableReportModel {
  brandName: string;
  title: string;
  dateRangeLabel: string;
  startDate: string;
  endDate: string;
  generatedAtLabel: string;
  filterLabel: string | null;
  currency: CurrencyCode;
  lang: LanguageCode;
  bundle: ReconciledReportExport;
}

export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSignedMoney(amount: number, currency: CurrencyCode): string {
  if (amount < 0) {
    return `−${formatMoney(Math.abs(amount), currency)}`;
  }
  return formatMoney(amount, currency);
}

function formatRefundDisplay(refundTotal: number, currency: CurrencyCode): string {
  return refundTotal > 0 ? `−${formatMoney(refundTotal, currency)}` : formatMoney(0, currency);
}

/**
 * Generates a self-contained, print-optimized A4 HTML document for Print Preview & Android PrintManager.
 * Preserves Hindi (Devanagari), Gujarati, English, currency symbols, multi-page repeating headers,
 * and wrapped long descriptions with zero clipping.
 */
export function buildPrintableReportHtml(model: PrintableReportModel): string {
  const { bundle, currency } = model;
  const s = bundle.summary;
  const htmlLang = model.lang === 'hi' ? 'hi' : model.lang === 'gu' ? 'gu' : 'en';

  const kpis: Array<{ label: string; value: string; tone?: 'pos' | 'neg' | 'neutral' }> = bundle.filteredMode
    ? [
        { label: 'Records', value: String(s.recordCount), tone: 'neutral' },
        { label: 'Gross Expenses', value: formatMoney(s.grossExpenses, currency), tone: 'neutral' },
        { label: 'Refunds', value: formatRefundDisplay(s.refundsTotal, currency), tone: s.refundsTotal > 0 ? 'pos' : 'neutral' },
        {
          label: 'Net Expense (Signed)',
          value: formatSignedMoney(s.netExpenses, currency),
          tone: s.netExpenses < 0 ? 'pos' : 'neg',
        },
      ]
    : [
        { label: 'Actual Income', value: formatMoney(s.totalIncome, currency), tone: 'pos' },
        { label: 'Gross Expenses', value: formatMoney(s.grossExpenses, currency), tone: 'neutral' },
        { label: 'Refunds', value: formatRefundDisplay(s.refundsTotal, currency), tone: s.refundsTotal > 0 ? 'pos' : 'neutral' },
        {
          label: 'Net Expense (Signed)',
          value: formatSignedMoney(s.netExpenses, currency),
          tone: s.netExpenses < 0 ? 'pos' : 'neg',
        },
        {
          label: 'Net Cash Flow',
          value: formatSignedMoney(s.netSavings, currency),
          tone: s.netSavings < 0 ? 'neg' : 'pos',
        },
      ];

  const kpiHtml = kpis
    .map((k) => {
      const cls = k.tone === 'pos' ? 'pos' : k.tone === 'neg' ? 'neg' : 'neu';
      return `<div class="kpi"><div class="kpi-label">${escapeHtml(k.label)}</div><div class="kpi-value ${cls}">${escapeHtml(k.value)}</div></div>`;
    })
    .join('');

  const catRows = bundle.categoryTotals
    .map(
      (c) => `<tr>
        <td>${escapeHtml(c.category)}</td>
        <td class="num">${escapeHtml(formatMoney(c.grossAmount, currency))}</td>
        <td class="num pos">${escapeHtml(formatMoney(c.refundAmount, currency))}</td>
        <td class="num ${c.netAmount < 0 ? 'pos' : ''}">${escapeHtml(formatSignedMoney(c.netAmount, currency))}</td>
        <td class="num">${c.netAmount < 0 ? 'Credit' : `${c.pct}%`}</td>
      </tr>`,
    )
    .join('');

  const pmRows = bundle.paymentMethodTotals
    .map(
      (pm) => `<tr>
        <td>${escapeHtml(pm.method.toUpperCase())}</td>
        <td class="num">${escapeHtml(formatMoney(pm.grossAmount, currency))}</td>
        <td class="num pos">${escapeHtml(formatMoney(pm.refundAmount, currency))}</td>
        <td class="num ${pm.netAmount < 0 ? 'pos' : ''}">${escapeHtml(formatSignedMoney(pm.netAmount, currency))}</td>
      </tr>`,
    )
    .join('');

  const txRows = bundle.rows
    .map((r) => {
      const signCls = r.signedAmount > 0 ? 'pos' : r.signedAmount < 0 ? 'neg' : 'neu';
      const noteText = r.notes ? `<div class="sub-note">${escapeHtml(r.notes)}</div>` : '';
      return `<tr>
        <td class="nowrap">${escapeHtml(r.date)}</td>
        <td class="wrap-cell"><div class="desc">${escapeHtml(r.description)}</div>${noteText}</td>
        <td class="wrap-cell">${escapeHtml(r.category)}</td>
        <td class="nowrap">${escapeHtml(r.type.replace(/_/g, ' '))}</td>
        <td class="nowrap">${escapeHtml(r.method)}</td>
        <td class="num nowrap ${signCls}">${escapeHtml(formatSignedMoney(r.signedAmount !== 0 ? r.signedAmount : r.originalAmount, currency))}</td>
        <td class="nowrap">${escapeHtml(r.countsAsSpending)}</td>
      </tr>`;
    })
    .join('');

  const budgetLine =
    !bundle.filteredMode && s.budgetAmount !== null && s.budgetVariance !== null
      ? `<div class="meta-note">Budget: <strong>${escapeHtml(formatMoney(s.budgetAmount, currency))}</strong> · Spending limit used (zero floor): <strong>${escapeHtml(formatMoney(s.spendingLimitUsed, currency))}</strong> · Variance: <strong>${escapeHtml(s.budgetVariance < 0 ? `Over by ${formatMoney(Math.abs(s.budgetVariance), currency)}` : `Remaining ${formatMoney(s.budgetVariance, currency)}`)}</strong></div>`
      : s.netExpenses < 0 && !bundle.filteredMode
        ? `<div class="meta-note">Refund credit exceeds spending: Actual net expense is <strong>${escapeHtml(formatSignedMoney(s.netExpenses, currency))}</strong> (cash surplus <strong>${escapeHtml(formatMoney(s.netSavings, currency))}</strong>). Spending-limit floor is <strong>${escapeHtml(formatMoney(s.spendingLimitUsed, currency))}</strong>.</div>`
        : '';

  const excludedNote = !bundle.filteredMode
    ? `<div class="meta-note">Excluded from spending/income: Transfers ${escapeHtml(formatMoney(s.transfersTotal, currency))} · CC Payments ${escapeHtml(formatMoney(s.ccPaymentsTotal, currency))} · Udhar Given ${escapeHtml(formatMoney(s.loansGivenTotal, currency))} · Udhar Received ${escapeHtml(formatMoney(s.loansReceivedTotal, currency))} · Udhar Repayments ${escapeHtml(formatMoney(s.loanRepaymentsTotal, currency))}</div>`
    : `<div class="filter-banner">Filtered Export: ${escapeHtml(model.filterLabel || 'Selected filter')} — Unrelated categories and income are excluded.</div>`;

  return `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(model.title)} — ${escapeHtml(model.brandName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 10mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Noto Sans Devanagari', 'Noto Sans Gujarati', 'Plus Jakarta Sans', 'Nirmala UI', 'Shruti', system-ui, -apple-system, sans-serif;
      font-size: 10px;
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      border-bottom: 2px solid #087f5b;
      padding-bottom: 8px;
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .brand { font-size: 11px; font-weight: 800; color: #087f5b; letter-spacing: 0.04em; text-transform: uppercase; }
    h1 { font-size: 18px; margin: 2px 0 0; color: #0f172a; }
    .header-meta { text-align: right; font-size: 9.5px; color: #475569; }
    .filter-banner {
      margin: 8px 0;
      padding: 6px 8px;
      background: #fef3c7;
      border: 1px solid #f59e0b;
      border-radius: 6px;
      font-weight: 700;
      color: #78350f;
      font-size: 9.5px;
    }
    .meta-note {
      margin: 6px 0;
      padding: 6px 8px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 9px;
      color: #334155;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(${kpis.length}, 1fr);
      gap: 6px;
      margin: 10px 0;
    }
    .kpi {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 6px 8px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .kpi-label { font-size: 8.5px; font-weight: 700; color: #475569; text-transform: uppercase; }
    .kpi-value { font-size: 13px; font-weight: 800; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .pos { color: #065f46; }
    .neg { color: #b91c1c; }
    .neu { color: #0f172a; }
    h2 {
      font-size: 11.5px;
      font-weight: 800;
      color: #065f46;
      margin: 12px 0 4px;
      border-left: 3px solid #087f5b;
      padding-left: 6px;
      page-break-after: avoid;
      break-after: avoid;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: 9px;
      table-layout: fixed;
    }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th {
      background: #e8f8f0;
      color: #065f46;
      font-weight: 800;
      text-align: left;
      padding: 5px 5px;
      border-top: 1px solid #087f5b;
      border-bottom: 1px solid #087f5b;
    }
    td {
      padding: 4px 5px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      word-wrap: break-word;
      overflow-wrap: anywhere;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .wrap-cell { word-break: break-word; overflow-wrap: anywhere; }
    .desc { font-weight: 600; color: #0f172a; }
    .sub-note { font-size: 8px; color: #64748b; margin-top: 1px; }
    .empty { padding: 14px; text-align: center; color: #64748b; border: 1px dashed #cbd5e1; border-radius: 6px; }
    .footer {
      margin-top: 14px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      font-size: 8.5px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${escapeHtml(model.brandName)}</div>
      <h1>${escapeHtml(model.title)}</h1>
    </div>
    <div class="header-meta">
      <div><strong>Period:</strong> ${escapeHtml(model.dateRangeLabel)}</div>
      <div><strong>Range:</strong> ${escapeHtml(model.startDate)} to ${escapeHtml(model.endDate)}</div>
      <div><strong>Generated:</strong> ${escapeHtml(model.generatedAtLabel)}</div>
    </div>
  </div>

  ${excludedNote}
  <div class="kpis">${kpiHtml}</div>
  ${budgetLine}

  ${
    bundle.categoryTotals.length > 0
      ? `<h2>Category Breakdown</h2>
  <table>
    <thead><tr><th style="width:36%">Category</th><th class="num" style="width:18%">Gross</th><th class="num" style="width:18%">Refunds</th><th class="num" style="width:18%">Net (Signed)</th><th class="num" style="width:10%">Share</th></tr></thead>
    <tbody>${catRows}</tbody>
  </table>`
      : ''
  }

  ${
    bundle.paymentMethodTotals.length > 0
      ? `<h2>Payment Method Breakdown</h2>
  <table>
    <thead><tr><th style="width:40%">Method</th><th class="num" style="width:20%">Gross</th><th class="num" style="width:20%">Refunds</th><th class="num" style="width:20%">Net (Signed)</th></tr></thead>
    <tbody>${pmRows}</tbody>
  </table>`
      : ''
  }

  <h2>Transactions (${bundle.rows.length})</h2>
  ${
    bundle.rows.length === 0
      ? `<div class="empty">No matching transactions for the selected date range and filters.</div>`
      : `<table>
    <thead>
      <tr>
        <th style="width:11%">Date</th>
        <th style="width:31%">Description & Notes</th>
        <th style="width:13%">Category</th>
        <th style="width:11%">Type</th>
        <th style="width:8%">Method</th>
        <th class="num" style="width:13%">Signed Amt</th>
        <th style="width:13%">Spend Status</th>
      </tr>
    </thead>
    <tbody>${txRows}</tbody>
  </table>`
  }

  <div class="footer">
    <span>${escapeHtml(model.brandName)} — Reconciled Financial Report</span>
    <span>Total records: ${bundle.rows.length}</span>
  </div>
</body>
</html>`;
}

/**
 * Serializes compact structured report JSON for the Android native PdfDocument + StaticLayout renderer.
 */
export function buildNativePdfPayload(model: PrintableReportModel): Record<string, unknown> {
  const { bundle, currency } = model;
  const s = bundle.summary;
  return {
    brandName: model.brandName,
    title: model.title,
    dateRangeLabel: model.dateRangeLabel,
    startDate: model.startDate,
    endDate: model.endDate,
    generatedAtLabel: model.generatedAtLabel,
    filterLabel: model.filterLabel,
    filteredMode: bundle.filteredMode,
    currency,
    summary: bundle.filteredMode
      ? [
          ['Records', String(s.recordCount)],
          ['Gross Expenses', formatMoney(s.grossExpenses, currency)],
          ['Refunds', formatRefundDisplay(s.refundsTotal, currency)],
          ['Net Expense (Signed)', formatSignedMoney(s.netExpenses, currency)],
        ]
      : [
          ['Actual Income', formatMoney(s.totalIncome, currency)],
          ['Gross Expenses', formatMoney(s.grossExpenses, currency)],
          ['Refunds', formatRefundDisplay(s.refundsTotal, currency)],
          ['Net Expense (Signed)', formatSignedMoney(s.netExpenses, currency)],
          ['Spending Limit Floor', formatMoney(s.spendingLimitUsed, currency)],
          ['Net Cash Flow', formatSignedMoney(s.netSavings, currency)],
        ],
    categories: bundle.categoryTotals.map((c) => ({
      category: c.category,
      gross: formatMoney(c.grossAmount, currency),
      refund: formatMoney(c.refundAmount, currency),
      net: formatSignedMoney(c.netAmount, currency),
      share: c.netAmount < 0 ? 'Credit' : `${c.pct}%`,
    })),
    paymentMethods: bundle.paymentMethodTotals.map((pm) => ({
      method: pm.method.toUpperCase(),
      gross: formatMoney(pm.grossAmount, currency),
      refund: formatMoney(pm.refundAmount, currency),
      net: formatSignedMoney(pm.netAmount, currency),
    })),
    rows: bundle.rows.map((r) => ({
      date: r.date,
      description: r.notes ? `${r.description} (${r.notes})` : r.description,
      category: r.category,
      type: r.type.replace(/_/g, ' '),
      method: r.method,
      amount: formatSignedMoney(r.signedAmount !== 0 ? r.signedAmount : r.originalAmount, currency),
      status: r.countsAsSpending,
    })),
  };
}

/**
 * Opens a working Print Preview for the selected report.
 * - On Android APK: uses native PrintManager on a dedicated offscreen WebView.
 * - On Web/PWA: loads report HTML inside a hidden same-origin iframe and invokes iframe print().
 */
export async function printReportDocument(
  model: PrintableReportModel,
): Promise<{ ok: boolean; method: 'android_print' | 'web_print'; error?: string }> {
  const html = buildPrintableReportHtml(model);
  const jobName = sanitizeDownloadFileName(`${model.brandName}-${model.startDate}-to-${model.endDate}`);

  const bridge = getAndroidFileBridge();
  if (bridge?.printHtmlDocument) {
    try {
      const ok = Boolean(bridge.printHtmlDocument(jobName, html));
      return ok
        ? { ok: true, method: 'android_print' }
        : { ok: false, method: 'android_print', error: 'Could not open Android print preview.' };
    } catch (err) {
      return {
        ok: false,
        method: 'android_print',
        error: err instanceof Error ? err.message : 'Android print failed.',
      };
    }
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { ok: false, method: 'web_print', error: 'Print is unavailable in this environment.' };
  }

  return new Promise((resolve) => {
    try {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.title = 'PaisaBachao Print Preview';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.opacity = '0';
      iframe.style.pointerEvents = 'none';
      document.body.appendChild(iframe);

      const cleanup = () => {
        window.setTimeout(() => {
          iframe.remove();
        }, 1500);
      };

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        iframe.remove();
        resolve({ ok: false, method: 'web_print', error: 'Could not initialize print preview.' });
        return;
      }

      doc.open();
      doc.write(html);
      doc.close();

      let printed = false;
      const runPrint = async () => {
        if (printed) return;
        printed = true;
        try {
          const fonts = (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
          if (fonts?.ready) {
            await Promise.race([
              fonts.ready,
              new Promise((r) => window.setTimeout(r, 400)),
            ]);
          }
          iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          window.setTimeout(cleanup, 60_000);
          resolve({ ok: true, method: 'web_print' });
        } catch (err) {
          cleanup();
          resolve({
            ok: false,
            method: 'web_print',
            error: err instanceof Error ? err.message : 'Print dialog failed to open.',
          });
        }
      };

      window.setTimeout(() => void runPrint(), 120);
    } catch (err) {
      resolve({
        ok: false,
        method: 'web_print',
        error: err instanceof Error ? err.message : 'Could not open print preview.',
      });
    }
  });
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/**
 * Pure-JS standards-compliant PDF 1.4 assembler wrapping one or more JPEG-encoded A4 pages.
 * Computes exact byte offsets for the xref table so Adobe, Chrome, Edge, Preview, and Android PDF
 * viewers open the file cleanly with zero warnings.
 */
export function assemblePdfFromJpegPages(pages: PdfJpegPage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot assemble PDF with zero pages.');
  }
  const enc = new TextEncoder();
  const PAGE_W = 595.28; // A4 pt
  const PAGE_H = 841.89; // A4 pt

  const objects: Uint8Array[] = [];
  const offsets: number[] = [0]; // obj 0 unused

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For each page i (0-based):
  //   imgObjNum     = 3 + i * 3
  //   contentObjNum = 4 + i * 3
  //   pageObjNum    = 5 + i * 3
  const pageObjNums = pages.map((_, i) => 5 + i * 3);

  const header = enc.encode('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  let cursor = header.length;

  const pushObj = (num: number, bodyChunks: Uint8Array[]) => {
    offsets[num] = cursor;
    const prefix = enc.encode(`${num} 0 obj\n`);
    const suffix = enc.encode('\nendobj\n');
    const full = concatBytes([prefix, ...bodyChunks, suffix]);
    objects.push(full);
    cursor += full.length;
  };

  pushObj(1, [enc.encode('<< /Type /Catalog /Pages 2 0 R >>')]);
  pushObj(2, [
    enc.encode(
      `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ),
  ]);

  pages.forEach((p, idx) => {
    const imgNum = 3 + idx * 3;
    const contentNum = 4 + idx * 3;
    const pageNum = 5 + idx * 3;

    const imgDict = enc.encode(
      `<< /Type /XObject /Subtype /Image /Width ${Math.round(p.widthPx)} /Height ${Math.round(p.heightPx)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    );
    const imgEnd = enc.encode('\nendstream');
    pushObj(imgNum, [imgDict, p.jpegBytes, imgEnd]);

    const streamStr = `q ${PAGE_W.toFixed(2)} 0 0 ${PAGE_H.toFixed(2)} 0 0 cm /Im${idx} Do Q`;
    const streamBytes = enc.encode(streamStr);
    pushObj(contentNum, [
      enc.encode(`<< /Length ${streamBytes.length} >>\nstream\n`),
      streamBytes,
      enc.encode('\nendstream'),
    ]);

    pushObj(pageNum, [
      enc.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /XObject << /Im${idx} ${imgNum} 0 R >> >> /Contents ${contentNum} 0 R >>`,
      ),
    ]);
  });

  const totalObjs = 2 + pages.length * 3 + 1;
  const xrefOffset = cursor;
  const xrefLines: string[] = [`xref`, `0 ${totalObjs}`, `0000000000 65535 f `];
  for (let i = 1; i < totalObjs; i += 1) {
    const off = offsets[i] ?? 0;
    xrefLines.push(`${String(off).padStart(10, '0')} 00000 n `);
  }
  const trailer =
    `${xrefLines.join('\n')}\n` +
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  return concatBytes([header, ...objects, enc.encode(trailer)]);
}

function pdfAsciiEscape(raw: string): string {
  // Strictly for Node/no-canvas fallback PDF text stream
  return String(raw ?? '')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Pure-JS fallback PDF 1.4 generator for non-browser environments (unit tests only).
 * Real browser/PWA downloads use `renderReportCanvasPages` (HarfBuzz Unicode shaping for HI/GU/EN/₹).
 */
export function buildFallbackTextPdfBytes(model: PrintableReportModel): Uint8Array {
  const enc = new TextEncoder();
  const lines: string[] = [
    `${model.brandName} - ${model.title}`,
    `Period: ${model.dateRangeLabel} (${model.startDate} to ${model.endDate})`,
    ...(model.filterLabel ? [`Filter: ${model.filterLabel}`] : []),
    `Income: ${model.bundle.summary.totalIncome.toFixed(2)} | Gross: ${model.bundle.summary.grossExpenses.toFixed(2)} | Refunds: ${model.bundle.summary.refundsTotal.toFixed(2)} | Net: ${model.bundle.summary.netExpenses.toFixed(2)}`,
    '---',
    ...model.bundle.rows.map(
      (r) =>
        `${r.date} | ${r.description} | ${r.category} | ${r.type} | ${(r.signedAmount !== 0 ? r.signedAmount : r.originalAmount).toFixed(2)}`,
    ),
  ];

  const linesPerPage = 48;
  const pageChunks: string[][] = [];
  for (let i = 0; i < Math.max(1, lines.length); i += linesPerPage) {
    pageChunks.push(lines.slice(i, i + linesPerPage));
  }

  const header = enc.encode('%PDF-1.4\n');
  const objects: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = header.length;

  const pushObj = (num: number, str: string) => {
    offsets[num] = cursor;
    const b = enc.encode(`${num} 0 obj\n${str}\nendobj\n`);
    objects.push(b);
    cursor += b.length;
  };

  const pageObjNums = pageChunks.map((_, i) => 4 + i * 2);
  pushObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  pushObj(
    2,
    `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageChunks.length} >>`,
  );
  pushObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  pageChunks.forEach((chunk, idx) => {
    const contentNum = 4 + idx * 2;
    const pageNum = 5 + idx * 2;
    // Shift kids to match pageNum
    const textCmds = chunk
      .map((line, li) => `1 0 0 1 36 ${800 - li * 15} Tm (${pdfAsciiEscape(line)}) Tj`)
      .join('\n');
    const stream = `BT\n/F1 10 Tf\n${textCmds}\nET`;
    const streamBytes = enc.encode(stream);
    pushObj(contentNum, `<< /Length ${streamBytes.length} >>\nstream\n${stream}\nendstream`);
    pushObj(
      pageNum,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNum} 0 R >>`,
    );
  });

  // Rebuild object 2 with exact pageObjNums
  const exactPageNums = pageChunks.map((_, i) => 5 + i * 2);
  const p2Idx = 1;
  const newP2 = enc.encode(
    `2 0 obj\n<< /Type /Pages /Kids [${exactPageNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageChunks.length} >>\nendobj\n`,
  );
  const delta = newP2.length - objects[p2Idx]!.length;
  objects[p2Idx] = newP2;
  for (let k = 3; k < offsets.length; k += 1) {
    if (offsets[k] !== undefined) offsets[k]! += delta;
  }
  cursor += delta;

  const totalObjs = 3 + pageChunks.length * 2 + 1;
  const xrefLines = ['xref', `0 ${totalObjs}`, '0000000000 65535 f '];
  for (let i = 1; i < totalObjs; i += 1) {
    xrefLines.push(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n `);
  }
  const trailer = `${xrefLines.join('\n')}\ntrailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`;
  return concatBytes([header, ...objects, enc.encode(trailer)]);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const clean = String(text ?? '').replace(/\r\n/g, '\n');
  const paragraphs = clean.split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        out.push(current);
        current = '';
      }
      // Break ultra-long unbroken tokens safely using grapheme/codepoint slices
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        let piece = '';
        for (const ch of Array.from(word)) {
          if (ctx.measureText(piece + ch).width > maxWidth && piece) {
            out.push(piece);
            piece = ch;
          } else {
            piece += ch;
          }
        }
        current = piece;
      }
    }
    if (current) out.push(current);
  }
  return out.length > 0 ? out : [''];
}

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.88): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode PDF page image.'));
          return;
        }
        blob
          .arrayBuffer()
          .then((buf) => resolve(new Uint8Array(buf)))
          .catch(reject);
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Renders the full report onto crisp A4 canvas pages using the browser's native
 * HarfBuzz text shaper (perfect Hindi/Devanagari, Gujarati, English & ₹ rendering)
 * with exact line wrapping, zero clipping, repeating headers, and page numbers.
 */
async function renderReportCanvasPages(model: PrintableReportModel): Promise<PdfJpegPage[]> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas PDF rendering requires a browser document.');
  }
  const fonts = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
  if (fonts?.ready) {
    await Promise.race([fonts.ready, new Promise((r) => window.setTimeout(r, 600))]);
  }

  const W = 1240; // A4 @ 150 DPI
  const H = 1754;
  const M = 56;
  const contentW = W - M * 2;
  const footerY = H - 36;
  const maxContentY = footerY - 26;
  const fontStack =
    "'Noto Sans Devanagari', 'Noto Sans Gujarati', 'Plus Jakarta Sans', 'Nirmala UI', 'Shruti', 'Segoe UI', system-ui, sans-serif";

  const canvases: HTMLCanvasElement[] = [];
  let canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  let ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for PDF generation.');

  const startNewPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const nextCtx = canvas.getContext('2d');
    if (!nextCtx) throw new Error('Canvas 2D context unavailable.');
    ctx = nextCtx;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    canvases.push(canvas);
    return M;
  };

  let y = startNewPage();
  const { bundle, currency } = model;
  const s = bundle.summary;

  // Report Header
  ctx!.fillStyle = '#087F5B';
  ctx!.font = `800 18px ${fontStack}`;
  ctx!.fillText(model.brandName.toUpperCase(), M, y);
  ctx!.fillStyle = '#475569';
  ctx!.font = `500 16px ${fontStack}`;
  ctx!.textAlign = 'right';
  ctx!.fillText(`Period: ${model.dateRangeLabel}`, W - M, y);
  ctx!.textAlign = 'left';
  y += 28;

  ctx!.fillStyle = '#0F172A';
  ctx!.font = `800 32px ${fontStack}`;
  ctx!.fillText(model.title, M, y);
  ctx!.fillStyle = '#475569';
  ctx!.font = `500 15px ${fontStack}`;
  ctx!.textAlign = 'right';
  ctx!.fillText(`${model.startDate} to ${model.endDate}`, W - M, y + 6);
  ctx!.fillText(`Generated: ${model.generatedAtLabel}`, W - M, y + 26);
  ctx!.textAlign = 'left';
  y += 50;

  ctx!.strokeStyle = '#087F5B';
  ctx!.lineWidth = 3;
  ctx!.beginPath();
  ctx!.moveTo(M, y);
  ctx!.lineTo(W - M, y);
  ctx!.stroke();
  y += 16;

  // Filter / privacy banner
  if (bundle.filteredMode) {
    ctx!.font = `700 16px ${fontStack}`;
    const bannerLines = wrapCanvasText(
      ctx!,
      `Filtered Export: ${model.filterLabel || 'Selected filter'} — Unrelated categories and income excluded.`,
      contentW - 24,
    );
    const bh = bannerLines.length * 22 + 16;
    ctx!.fillStyle = '#FEF3C7';
    ctx!.fillRect(M, y, contentW, bh);
    ctx!.strokeStyle = '#F59E0B';
    ctx!.lineWidth = 1.5;
    ctx!.strokeRect(M, y, contentW, bh);
    ctx!.fillStyle = '#78350F';
    bannerLines.forEach((line, i) => ctx!.fillText(line, M + 12, y + 8 + i * 22));
    y += bh + 14;
  }

  // Summary KPI Boxes
  const kpis: Array<{ label: string; value: string; color: string }> = bundle.filteredMode
    ? [
        { label: 'RECORDS', value: String(s.recordCount), color: '#0F172A' },
        { label: 'GROSS EXPENSE', value: formatMoney(s.grossExpenses, currency), color: '#0F172A' },
        { label: 'REFUNDS', value: `−${formatMoney(s.refundsTotal, currency)}`, color: '#065F46' },
        {
          label: 'NET EXPENSE',
          value: formatSignedMoney(s.netExpenses, currency),
          color: s.netExpenses < 0 ? '#065F46' : '#B91C1C',
        },
      ]
    : [
        { label: 'ACTUAL INCOME', value: formatMoney(s.totalIncome, currency), color: '#065F46' },
        { label: 'GROSS EXPENSE', value: formatMoney(s.grossExpenses, currency), color: '#0F172A' },
        { label: 'REFUNDS', value: `−${formatMoney(s.refundsTotal, currency)}`, color: '#065F46' },
        {
          label: 'NET EXPENSE',
          value: formatSignedMoney(s.netExpenses, currency),
          color: s.netExpenses < 0 ? '#065F46' : '#B91C1C',
        },
        {
          label: 'NET CASH FLOW',
          value: formatSignedMoney(s.netSavings, currency),
          color: s.netSavings < 0 ? '#B91C1C' : '#065F46',
        },
      ];

  const kpiGap = 10;
  const kpiW = (contentW - kpiGap * (kpis.length - 1)) / kpis.length;
  const kpiH = 74;
  kpis.forEach((k, idx) => {
    const x = M + idx * (kpiW + kpiGap);
    ctx!.fillStyle = '#F8FAFC';
    ctx!.fillRect(x, y, kpiW, kpiH);
    ctx!.strokeStyle = '#CBD5E1';
    ctx!.lineWidth = 1.2;
    ctx!.strokeRect(x, y, kpiW, kpiH);
    ctx!.fillStyle = '#475569';
    ctx!.font = `700 13px ${fontStack}`;
    ctx!.fillText(k.label, x + 10, y + 12);
    ctx!.fillStyle = k.color;
    ctx!.font = `800 21px ${fontStack}`;
    const valLines = wrapCanvasText(ctx!, k.value, kpiW - 18);
    ctx!.fillText(valLines[0] ?? k.value, x + 10, y + 36);
  });
  y += kpiH + 14;

  // Budget / zero-floor / excluded notes
  const noteParts: string[] = [];
  if (!bundle.filteredMode && s.budgetAmount !== null && s.budgetVariance !== null) {
    noteParts.push(
      `Budget: ${formatMoney(s.budgetAmount, currency)} · Limit used (zero floor): ${formatMoney(s.spendingLimitUsed, currency)} · ${s.budgetVariance < 0 ? `Over by ${formatMoney(Math.abs(s.budgetVariance), currency)}` : `Remaining ${formatMoney(s.budgetVariance, currency)}`}`,
    );
  } else if (!bundle.filteredMode && s.netExpenses < 0) {
    noteParts.push(
      `Refund credit exceeds gross spending: actual net expense ${formatSignedMoney(s.netExpenses, currency)}, cash surplus ${formatMoney(s.netSavings, currency)}, spending-limit floor ${formatMoney(s.spendingLimitUsed, currency)}.`,
    );
  }
  if (!bundle.filteredMode) {
    noteParts.push(
      `Excluded: Transfers ${formatMoney(s.transfersTotal, currency)} · CC Pay ${formatMoney(s.ccPaymentsTotal, currency)} · Udhar Given ${formatMoney(s.loansGivenTotal, currency)} · Udhar Recv ${formatMoney(s.loansReceivedTotal, currency)} · Repay ${formatMoney(s.loanRepaymentsTotal, currency)}`,
    );
  }
  if (noteParts.length > 0) {
    ctx!.font = `500 14px ${fontStack}`;
    const nLines = wrapCanvasText(ctx!, noteParts.join('\n'), contentW - 20);
    const nh = nLines.length * 20 + 14;
    ctx!.fillStyle = '#F1F5F9';
    ctx!.fillRect(M, y, contentW, nh);
    ctx!.strokeStyle = '#CBD5E1';
    ctx!.lineWidth = 1;
    ctx!.strokeRect(M, y, contentW, nh);
    ctx!.fillStyle = '#334155';
    nLines.forEach((line, i) => ctx!.fillText(line, M + 10, y + 7 + i * 20));
    y += nh + 16;
  }

  const drawSectionHeading = (title: string) => {
    if (y + 64 > maxContentY) y = startNewPage();
    ctx!.fillStyle = '#087F5B';
    ctx!.fillRect(M, y + 2, 5, 22);
    ctx!.fillStyle = '#065F46';
    ctx!.font = `800 20px ${fontStack}`;
    ctx!.fillText(title, M + 14, y);
    y += 32;
  };

  // Generic table renderer with repeating headers & wrapped text
  const drawTable = (
    cols: Array<{ label: string; width: number; align?: 'left' | 'right' }>,
    rowsData: Array<Array<{ text: string; color?: string; bold?: boolean }>>,
  ) => {
    const drawHeader = () => {
      ctx!.fillStyle = '#E8F8F0';
      ctx!.fillRect(M, y, contentW, 32);
      ctx!.strokeStyle = '#087F5B';
      ctx!.lineWidth = 1.5;
      ctx!.beginPath();
      ctx!.moveTo(M, y);
      ctx!.lineTo(W - M, y);
      ctx!.moveTo(M, y + 32);
      ctx!.lineTo(W - M, y + 32);
      ctx!.stroke();
      ctx!.fillStyle = '#065F46';
      ctx!.font = `800 14px ${fontStack}`;
      let cx = M;
      cols.forEach((col) => {
        if (col.align === 'right') {
          ctx!.textAlign = 'right';
          ctx!.fillText(col.label, cx + col.width - 8, y + 8);
          ctx!.textAlign = 'left';
        } else {
          ctx!.fillText(col.label, cx + 8, y + 8);
        }
        cx += col.width;
      });
      y += 32;
    };

    drawHeader();

    rowsData.forEach((row, rIdx) => {
      ctx!.font = `500 14px ${fontStack}`;
      const wrappedCols = row.map((cell, cIdx) => {
        const col = cols[cIdx]!;
        ctx!.font = `${cell.bold ? 700 : 500} 14px ${fontStack}`;
        return wrapCanvasText(ctx!, cell.text, col.width - 16);
      });
      const maxLines = wrappedCols.reduce((m, ls) => Math.max(m, ls.length), 1);
      const rowH = Math.max(28, maxLines * 20 + 12);

      if (y + rowH > maxContentY) {
        y = startNewPage();
        drawHeader();
      }

      if (rIdx % 2 === 1) {
        ctx!.fillStyle = '#F8FAFC';
        ctx!.fillRect(M, y, contentW, rowH);
      }

      let cx = M;
      wrappedCols.forEach((linesArr, cIdx) => {
        const col = cols[cIdx]!;
        const cell = row[cIdx]!;
        ctx!.font = `${cell.bold ? 700 : 500} 14px ${fontStack}`;
        ctx!.fillStyle = cell.color || '#0F172A';
        linesArr.forEach((line, li) => {
          if (col.align === 'right') {
            ctx!.textAlign = 'right';
            ctx!.fillText(line, cx + col.width - 8, y + 6 + li * 20);
            ctx!.textAlign = 'left';
          } else {
            ctx!.fillText(line, cx + 8, y + 6 + li * 20);
          }
        });
        cx += col.width;
      });

      ctx!.strokeStyle = '#E2E8F0';
      ctx!.lineWidth = 1;
      ctx!.beginPath();
      ctx!.moveTo(M, y + rowH);
      ctx!.lineTo(W - M, y + rowH);
      ctx!.stroke();
      y += rowH;
    });
    y += 14;
  };

  if (bundle.categoryTotals.length > 0) {
    drawSectionHeading('Category Breakdown');
    drawTable(
      [
        { label: 'Category', width: contentW * 0.36 },
        { label: 'Gross', width: contentW * 0.18, align: 'right' },
        { label: 'Refunds', width: contentW * 0.18, align: 'right' },
        { label: 'Net (Signed)', width: contentW * 0.18, align: 'right' },
        { label: 'Share', width: contentW * 0.1, align: 'right' },
      ],
      bundle.categoryTotals.map((c) => [
        { text: c.category, bold: true },
        { text: formatMoney(c.grossAmount, currency) },
        { text: formatMoney(c.refundAmount, currency), color: '#065F46' },
        {
          text: formatSignedMoney(c.netAmount, currency),
          color: c.netAmount < 0 ? '#065F46' : '#0F172A',
          bold: true,
        },
        { text: c.netAmount < 0 ? 'Credit' : `${c.pct}%` },
      ]),
    );
  }

  if (bundle.paymentMethodTotals.length > 0) {
    drawSectionHeading('Payment Method Breakdown');
    drawTable(
      [
        { label: 'Method', width: contentW * 0.4 },
        { label: 'Gross', width: contentW * 0.2, align: 'right' },
        { label: 'Refunds', width: contentW * 0.2, align: 'right' },
        { label: 'Net (Signed)', width: contentW * 0.2, align: 'right' },
      ],
      bundle.paymentMethodTotals.map((pm) => [
        { text: pm.method.toUpperCase(), bold: true },
        { text: formatMoney(pm.grossAmount, currency) },
        { text: formatMoney(pm.refundAmount, currency), color: '#065F46' },
        {
          text: formatSignedMoney(pm.netAmount, currency),
          color: pm.netAmount < 0 ? '#065F46' : '#0F172A',
          bold: true,
        },
      ]),
    );
  }

  drawSectionHeading(`Transactions (${bundle.rows.length})`);
  if (bundle.rows.length === 0) {
    ctx!.fillStyle = '#64748B';
    ctx!.font = `500 16px ${fontStack}`;
    ctx!.fillText('No matching transactions for the selected date range and filters.', M, y + 8);
  } else {
    drawTable(
      [
        { label: 'Date', width: contentW * 0.11 },
        { label: 'Description & Notes', width: contentW * 0.32 },
        { label: 'Category', width: contentW * 0.14 },
        { label: 'Type', width: contentW * 0.11 },
        { label: 'Method', width: contentW * 0.08 },
        { label: 'Signed Amt', width: contentW * 0.12, align: 'right' },
        { label: 'Status', width: contentW * 0.12 },
      ],
      bundle.rows.map((r) => [
        { text: r.date },
        { text: r.notes ? `${r.description}\n${r.notes}` : r.description, bold: true },
        { text: r.category },
        { text: r.type.replace(/_/g, ' ') },
        { text: r.method },
        {
          text: formatSignedMoney(r.signedAmount !== 0 ? r.signedAmount : r.originalAmount, currency),
          color: r.signedAmount > 0 ? '#065F46' : r.signedAmount < 0 ? '#B91C1C' : '#334155',
          bold: true,
        },
        { text: r.countsAsSpending },
      ]),
    );
  }

  // Stamp footers with exact page numbers
  const totalPages = canvases.length;
  canvases.forEach((c, idx) => {
    const cCtx = c.getContext('2d')!;
    cCtx.strokeStyle = '#CBD5E1';
    cCtx.lineWidth = 1;
    cCtx.beginPath();
    cCtx.moveTo(M, footerY - 10);
    cCtx.lineTo(W - M, footerY - 10);
    cCtx.stroke();
    cCtx.fillStyle = '#64748B';
    cCtx.font = `500 13px ${fontStack}`;
    cCtx.fillText(`${model.brandName} — Reconciled Financial Report`, M, footerY);
    cCtx.textAlign = 'right';
    cCtx.fillText(`Page ${idx + 1} of ${totalPages}`, W - M, footerY);
    cCtx.textAlign = 'left';
  });

  const pages: PdfJpegPage[] = [];
  for (const c of canvases) {
    pages.push({
      jpegBytes: await canvasToJpegBytes(c, 0.88),
      widthPx: c.width,
      heightPx: c.height,
    });
  }
  return pages;
}

export async function generateReportPdfBytes(model: PrintableReportModel): Promise<Uint8Array> {
  if (typeof document !== 'undefined') {
    const pages = await renderReportCanvasPages(model);
    return assemblePdfFromJpegPages(pages);
  }
  return buildFallbackTextPdfBytes(model);
}

/**
 * Downloads (or shares) a real valid PDF file across Web/PWA and Android APK.
 * - On Android APK: uses native PdfDocument + StaticLayout (true selectable HI/GU/EN/₹ vector text)
 *   and waits for the actual Save/Share callback before returning success.
 * - On Web/PWA: renders crisp multi-page A4 canvas pages (HarfBuzz HI/GU/EN/₹ shaping) into %PDF-1.4.
 */
export async function exportReportPdfFile(params: {
  fileName: string;
  model: PrintableReportModel;
  action?: ExportAction;
}): Promise<FileExportResult> {
  const action = params.action ?? 'save';
  const safeName = sanitizeDownloadFileName(params.fileName, '.pdf');

  const bridge = getAndroidFileBridge();
  if (bridge?.exportPdfFromReport) {
    try {
      const requestId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const waitPromise = waitForAndroidFileResult(requestId);
      const started = bridge.exportPdfFromReport(
        requestId,
        safeName,
        JSON.stringify(buildNativePdfPayload(params.model)),
        action,
      );
      if (!started) {
        return {
          ok: false,
          method: action === 'share' ? 'android_share' : 'android_save',
          fileName: safeName,
          error: 'Could not start Android PDF export.',
        };
      }
      const outcome = await waitPromise;
      return {
        ok: outcome.ok,
        cancelled: outcome.cancelled,
        method: action === 'share' ? 'android_share' : 'android_save',
        fileName: safeName,
        error: outcome.error,
      };
    } catch (err) {
      return {
        ok: false,
        method: action === 'share' ? 'android_share' : 'android_save',
        fileName: safeName,
        error: err instanceof Error ? err.message : 'Android PDF export failed.',
      };
    }
  }

  try {
    const bytes = await generateReportPdfBytes(params.model);
    return await exportBinaryFile({
      fileName: safeName,
      mimeType: 'application/pdf',
      bytes,
      action,
    });
  } catch (err) {
    return {
      ok: false,
      method: 'web_download',
      fileName: safeName,
      error: err instanceof Error ? err.message : 'PDF generation failed.',
    };
  }
}
