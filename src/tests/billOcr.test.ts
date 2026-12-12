import { describe, expect, it } from 'vitest';
import { computeBillHash, parseBillOcrText } from '@/lib/billOcr';

describe('parseBillOcrText', () => {
  it('extracts Indian retail bill store, date, items, GST, discount, total, and category', () => {
    const sample = `
      DMART SUPERMARKET
      GSTIN: 27AABCA1234F1Z5
      Date: 04/12/2026
      Aashirvaad Atta 1 310.00
      Tata Salt 2 56.00
      Amul Milk 1 66.00
      Total GST: Rs. 18.00
      Total Discount: Rs. 20.00
      Grand Total: Rs. 432.00
    `;

    const parsed = parseBillOcrText(sample, [], 88);
    expect(parsed.storeName).toContain('DMART SUPERMARKET');
    expect(parsed.billDate).toBe('2026-12-04');
    expect(parsed.totalAmount).toBe(432);
    expect(parsed.gstAmount).toBe(18);
    expect(parsed.discountAmount).toBe(20);
    expect(parsed.suggestedCategory).toBe('Grocery');
    expect(parsed.items.length).toBe(3);
    expect(parsed.lowConfidence).toBe(false);

    expect(computeBillHash('DMart  Supermarket', '2026-12-04', 432)).toBe(
      computeBillHash('dmart supermarket', '2026-12-04', 432.0),
    );
  });

  it('flags low confidence OCR results when confidence is below 70', () => {
    const parsed = parseBillOcrText('APOLLO PHARMACY\nDolo 650 1 32.00\nTotal 32.00', [52, 60, 80], 62);
    expect(parsed.suggestedCategory).toBe('Medicine');
    expect(parsed.lowConfidence).toBe(true);
  });
});
