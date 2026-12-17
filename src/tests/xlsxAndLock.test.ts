import { describe, expect, it } from 'vitest';
import { buildXlsxBytes } from '@/lib/xlsxExport';
import {
  disableAppPinLock,
  enableAppPinLock,
  loadAppLockConfig,
  verifyAppPin,
} from '@/lib/appLock';

function makeMemStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('xlsxExport minimal OOXML writer', () => {
  it('generates a valid ZIP-header XLSX workbook with worksheet XML', () => {
    const bytes = buildXlsxBytes('Expenses', [
      ['Date', 'Description', 'Amount'],
      ['2026-12-17', 'Petrol', 500],
      ['2026-12-17', 'Chai & Samosa', 50],
    ]);
    // PK\x03\x04 local file header magic bytes
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain('xl/worksheets/sheet1.xml');
    expect(decoded).toContain('Chai &amp; Samosa');
    expect(decoded).toContain('<v>500</v>');
  });
});

describe('appLock salted SHA-256 PIN', () => {
  it('stores only salted hash, verifies correct/wrong PINs, and disables cleanly', async () => {
    const storage = makeMemStorage();
    const cfg = await enableAppPinLock('2580', 5, storage);
    expect(cfg.pinHashHex).not.toContain('2580');
    expect(await verifyAppPin('2580', cfg)).toBe(true);
    expect(await verifyAppPin('1234', cfg)).toBe(false);
    expect(loadAppLockConfig(storage)?.autoLockMinutes).toBe(5);
    disableAppPinLock(storage);
    expect(loadAppLockConfig(storage)).toBeNull();
  });
});
