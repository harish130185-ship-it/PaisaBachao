import { exportBinaryFile, type ExportAction, type FileExportResult } from './fileExport';

/**
 * Standards-compliant minimal OOXML (.xlsx) workbook writer using uncompressed STORE ZIP records.
 * - Sanitizes worksheet names against Excel illegal chars (\ / ? * [ ] :), control chars,
 *   leading/trailing apostrophes, reserved "History", and >31 UTF-16 code units.
 * - Protects string cells against spreadsheet formula injection (=, +, -, @, tab, CR)
 *   while preserving real numeric values (including negative refunds like -300).
 * - Strips XML 1.0 illegal control characters and sets ZIP UTF-8 flag bit 11 (0x0800).
 * - Includes xl/styles.xml, docProps/core.xml, docProps/app.xml, <dimension>, and <cols>
 *   so Microsoft Excel, LibreOffice Calc, and Google Sheets open cleanly without repair warnings.
 */

const EXCEL_INVALID_SHEET_CHARS = /[\\/?*[\]:\u0000-\u001F\u007F]/g;
const XML_INVALID_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const FORMULA_INJECTION_RE = /^\s*[=+\-@\t\r]/;

export function sanitizeXlsxSheetName(raw: string): string {
  let clean = String(raw ?? '')
    .replace(EXCEL_INVALID_SHEET_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip leading and trailing apostrophes (forbidden by Excel)
  clean = clean.replace(/^'+|'+$/g, '').trim();
  if (!clean) return 'Report';

  // Truncate to 31 UTF-16 code units without splitting a surrogate pair
  if (clean.length > 31) {
    clean = clean.slice(0, 31);
    const lastCode = clean.charCodeAt(clean.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      clean = clean.slice(0, -1);
    }
    clean = clean.replace(/'+$/g, '').trim();
  }
  if (!clean) return 'Report';
  if (clean.toLowerCase() === 'history') return 'History_Data';
  return clean;
}

export function stripInvalidXmlChars(val: string): string {
  return val.replace(XML_INVALID_CONTROL_CHARS, '');
}

export function sanitizeXlsxStringCell(val: string): string {
  const cleaned = stripInvalidXmlChars(val);
  if (FORMULA_INJECTION_RE.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i]!;
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function xmlEscape(val: string): string {
  return stripInvalidXmlChars(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetters(index: number): string {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export type XlsxCell = string | number | boolean | null | undefined;

function buildColsXml(rows: XlsxCell[][]): string {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols <= 0) return '';
  const widths: number[] = new Array(maxCols).fill(10);
  const sampleRows = rows.slice(0, 250);
  for (const row of sampleRows) {
    for (let c = 0; c < row.length; c += 1) {
      const cell = row[c];
      if (cell === null || cell === undefined) continue;
      const len = String(cell).length;
      if (len + 2 > widths[c]!) {
        widths[c] = Math.min(48, Math.max(10, len + 2));
      }
    }
  }
  const colTags = widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`)
    .join('');
  return `<cols>${colTags}</cols>`;
}

function buildSheetXml(rows: XlsxCell[][]): string {
  const maxCols = Math.max(1, rows.reduce((m, r) => Math.max(m, r.length), 0));
  const maxRows = Math.max(1, rows.length);
  const dimensionRef = `A1:${colLetters(maxCols - 1)}${maxRows}`;
  const colsXml = buildColsXml(rows);

  const body = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const isHeader = rIdx === 0;
      const cells = row
        .map((cell, cIdx) => {
          if (cell === null || cell === undefined) return '';
          const ref = `${colLetters(cIdx)}${rNum}`;
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            const styleAttr = isHeader ? ' s="1"' : ' s="2"';
            return `<c r="${ref}"${styleAttr}><v>${cell}</v></c>`;
          }
          if (typeof cell === 'boolean') {
            return `<c r="${ref}" t="b"${isHeader ? ' s="1"' : ''}><v>${cell ? 1 : 0}</v></c>`;
          }
          const safeText = sanitizeXlsxStringCell(String(cell));
          const needsPreserve = /^\s|\s$|\n|\r|\t/.test(safeText);
          const preserveAttr = needsPreserve ? ' xml:space="preserve"' : '';
          const styleAttr = isHeader ? ' s="1"' : safeText.includes('\n') || safeText.length > 42 ? ' s="3"' : '';
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t${preserveAttr}>${xmlEscape(safeText)}</t></is></c>`;
        })
        .join('');
      return cells ? `<row r="${rNum}">${cells}</row>` : `<row r="${rNum}"/>`;
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="${dimensionRef}"/>` +
    `<sheetViews><sheetView workbookViewId="0"/></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    colsXml +
    `<sheetData>${body}</sheetData>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`
  );
}

function buildStylesXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2">` +
    `<font><sz val="11"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF065F46"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="3">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFE8F8F0"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left/><right/><top/><bottom style="thin"><color rgb="FF087F5B"/></bottom><diagonal/></border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="4">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` +
    `<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  );
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function buildStoredZip(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed: 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, entry.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    result.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    result.set(p, pos);
    pos += p.length;
  }
  result.set(eocd, pos);
  return result;
}

export function buildXlsxBytes(sheetName: string, rows: XlsxCell[][]): Uint8Array {
  const enc = new TextEncoder();
  const safeSheetName = sanitizeXlsxSheetName(sheetName);
  const createdIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const entries: ZipEntry[] = [
    {
      name: '[Content_Types].xml',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
          `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
          `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
          `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
          `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
          `</Types>`,
      ),
    },
    {
      name: '_rels/.rels',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
          `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: 'docProps/core.xml',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
          `<dc:title>${xmlEscape(safeSheetName)}</dc:title>` +
          `<dc:creator>PaisaBachao</dc:creator>` +
          `<dcterms:created xsi:type="dcterms:W3CDTF">${createdIso}</dcterms:created>` +
          `<dcterms:modified xsi:type="dcterms:W3CDTF">${createdIso}</dcterms:modified>` +
          `</cp:coreProperties>`,
      ),
    },
    {
      name: 'docProps/app.xml',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
          `<Application>PaisaBachao</Application>` +
          `</Properties>`,
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
          `<sheets><sheet name="${xmlEscape(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
          `</workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: 'xl/styles.xml',
      data: enc.encode(buildStylesXml()),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: enc.encode(buildSheetXml(rows)),
    },
  ];

  return buildStoredZip(entries);
}

export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function exportXlsxFile(
  fileName: string,
  sheetName: string,
  rows: XlsxCell[][],
  action: ExportAction = 'save',
): Promise<FileExportResult> {
  const bytes = buildXlsxBytes(sheetName, rows);
  const safeFileName = fileName.toLowerCase().endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  return exportBinaryFile({
    fileName: safeFileName,
    mimeType: XLSX_MIME_TYPE,
    bytes,
    action,
  });
}

export function downloadXlsxFile(fileName: string, sheetName: string, rows: XlsxCell[][]): void {
  void exportXlsxFile(fileName, sheetName, rows, 'save');
}
