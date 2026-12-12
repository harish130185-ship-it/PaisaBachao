import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Camera,
  CheckCircle2,
  Crop,
  FileImage,
  Loader2,
  Plus,
  RotateCcw,
  RotateCw,
  ShoppingBasket,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import {
  computeBillHash,
  runLocalBillOcr,
  transformBillImage,
  type ExtractedBillLine,
} from '@/lib/billOcr';
import { formatIndianDate, formatMoneyClean, todayIso } from '@/lib/format';
import { GROCERY_UNITS } from '@/types/domain';

export const BillScannerPage: React.FC = () => {
  const { user } = useAuth();
  const {
    data,
    addExpense,
    addShoppingItem,
    upsertPriceQuote,
    addBillHistoryRecord,
    findDuplicateBill,
    uploadBillImagePrivately,
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const today = todayIso(tz);

  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [cropInsetPct, setCropInsetPct] = useState(0);

  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [scanning, setScanning] = useState(false);
  const [overallConfidence, setOverallConfidence] = useState<number | null>(null);
  const [lowConfidence, setLowConfidence] = useState(false);
  const [rawText, setRawText] = useState('');

  // Editable Review State
  const [storeName, setStoreName] = useState('');
  const [billDate, setBillDate] = useState(today);
  const [totalAmount, setTotalAmount] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [gstAmount, setGstAmount] = useState('0');
  const [category, setCategory] = useState('Grocery');
  const [memberLabel, setMemberLabel] = useState(data.localFamilyLabels[0] || 'Me');
  const [lines, setLines] = useState<ExtractedBillLine[]>([]);
  const [saveImageOptIn, setSaveImageOptIn] = useState(false);
  const [saving, setSaving] = useState(false);

  const numericTotal = Number(totalAmount) || 0;
  const duplicateBill =
    storeName.trim() && billDate && numericTotal > 0
      ? findDuplicateBill(storeName, billDate, numericTotal)
      : null;

  const runOcrOnFile = async (fileToScan: File) => {
    setScanning(true);
    setOcrProgress(0);
    try {
      const parsed = await runLocalBillOcr(fileToScan, (p) => setOcrProgress(p));
      setStoreName(parsed.storeName);
      setBillDate(parsed.billDate || today);
      setTotalAmount(parsed.totalAmount !== null ? String(parsed.totalAmount) : '');
      setDiscountAmount(String(parsed.discountAmount || 0));
      setGstAmount(String(parsed.gstAmount || 0));
      setCategory(parsed.suggestedCategory);
      setLines(parsed.items);
      setOverallConfidence(parsed.overallConfidence);
      setLowConfidence(parsed.lowConfidence);
      setRawText(parsed.rawText);
      pushToast('Local OCR scan complete. Please review extracted values.', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'OCR failed — you can enter bill details manually.',
        'error',
      );
    } finally {
      setScanning(false);
    }
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    setOriginalFile(file);
    setRotationDeg(0);
    setCropInsetPct(0);

    try {
      const { file: compressed, dataUrl } = await transformBillImage(file, {
        rotationDeg: 0,
        cropInsetPct: 0,
      });
      setSelectedFile(compressed);
      setPreviewUrl(dataUrl);
      await runOcrOnFile(compressed);
    } catch {
      setSelectedFile(file);
      const reader = new FileReader();
      reader.onload = () => setPreviewUrl(String(reader.result));
      reader.readAsDataURL(file);
      await runOcrOnFile(file);
    }
  };

  const handleTransformAndRescan = async (nextRot: number, nextCrop: number) => {
    if (!originalFile) return;
    setRotationDeg(nextRot);
    setCropInsetPct(nextCrop);
    try {
      const { file: updated, dataUrl } = await transformBillImage(originalFile, {
        rotationDeg: nextRot,
        cropInsetPct: nextCrop,
      });
      setSelectedFile(updated);
      setPreviewUrl(dataUrl);
    } catch {
      // keep existing
    }
  };

  const handleRetake = () => {
    setOriginalFile(null);
    setSelectedFile(null);
    setPreviewUrl(null);
    setRawText('');
    setOverallConfidence(null);
    setLowConfidence(false);
    setLines([]);
  };

  const handleSaveAsExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !storeName.trim() || !Number.isFinite(numericTotal) || numericTotal <= 0) return;
    setSaving(true);
    try {
      const billHash = computeBillHash(storeName, billDate || today, numericTotal);
      let storagePath: string | null = null;
      if (saveImageOptIn && selectedFile) {
        storagePath = await uploadBillImagePrivately(selectedFile);
      }

      const expRes = await addExpense({
        description: `${storeName.trim()} Bill`,
        amount: numericTotal,
        category,
        memberLabel,
        date: billDate || today,
        visibility: 'private',
        isRecurring: false,
        paymentMethod: data.profile.lastPaymentMethod || 'upi',
        transactionType: 'expense',
        dealSavedAmount: Number(discountAmount) || 0,
        billHash,
        billStoragePath: storagePath,
        notes: lines.length
          ? lines.map((l) => `${l.name} (${l.quantity} ${l.unit}): ₹${l.price}`).join('; ')
          : undefined,
      });

      if (!expRes.ok) return;

      await addBillHistoryRecord({
        storeName: storeName.trim(),
        billDate: billDate || today,
        totalAmount: numericTotal,
        gstAmount: Number(gstAmount) || 0,
        discountAmount: Number(discountAmount) || 0,
        billHash,
        expenseId: expRes.createdId ?? null,
        items: lines.map((l) => ({
          name: l.name,
          quantity: l.quantity,
          unit: l.unit,
          rate: l.rate,
          price: l.price,
        })),
      });

      pushToast(
        saveImageOptIn && user
          ? 'Bill saved as expense + private image stored.'
          : 'Bill saved as expense (image stayed strictly local).',
        'success',
      );
      setStoreName('');
      setTotalAmount('');
      setLines([]);
      setOverallConfidence(null);
    } finally {
      setSaving(false);
    }
  };

  const handleAddPricesToGrocery = async () => {
    const activeList = data.shoppingLists[0];
    if (!activeList || lines.length === 0) {
      pushToast('Add at least one line item to import into grocery comparison.', 'info');
      return;
    }

    let importedCount = 0;
    for (const line of lines) {
      if (!line.name.trim() || line.price <= 0) continue;
      let existing = data.shoppingItems.find(
        (it) =>
          it.listId === activeList.id &&
          it.name.trim().toLowerCase() === line.name.trim().toLowerCase(),
      );
      let targetItemId = existing?.id;

      if (!targetItemId) {
        const addRes = await addShoppingItem({
          listId: activeList.id,
          name: line.name.trim(),
          quantity: line.quantity || 1,
          unit: GROCERY_UNITS.includes(line.unit as (typeof GROCERY_UNITS)[number])
            ? line.unit
            : 'pack',
          isCustom: true,
          purchased: false,
        });
        targetItemId = addRes.createdId;
      }

      if (targetItemId) {
        await upsertPriceQuote(
          {
            itemId: targetItemId,
            store: storeName.trim() || 'Local shop',
            price: line.rate > 0 ? line.rate : line.price,
            packQuantity: 1,
            packUnit: GROCERY_UNITS.includes(line.unit as (typeof GROCERY_UNITS)[number])
              ? line.unit
              : 'pack',
            discountAmount: 0,
            inStock: true,
            pinCode: data.profile.pinCode || undefined,
            dataSource: 'Previous bill price (OCR)',
            isVerifiedLive: false,
          },
          line.name.trim(),
        );
        importedCount++;
      }
    }

    pushToast(
      `Imported ${importedCount} item prices to Grocery Comparison (no duplicate expense added).`,
      'success',
    );
  };

  const handleSaveToBillHistoryOnly = async () => {
    if (!storeName.trim() || numericTotal <= 0) {
      pushToast('Enter store name and total amount first.', 'error');
      return;
    }
    const billHash = computeBillHash(storeName, billDate || today, numericTotal);
    const res = await addBillHistoryRecord({
      storeName: storeName.trim(),
      billDate: billDate || today,
      totalAmount: numericTotal,
      gstAmount: Number(gstAmount) || 0,
      discountAmount: Number(discountAmount) || 0,
      billHash,
      expenseId: null,
      items: lines.map((l) => ({
        name: l.name,
        quantity: l.quantity,
        unit: l.unit,
        rate: l.rate,
        price: l.price,
      })),
    });
    if (res.ok) {
      pushToast('Saved to Bill History only (no expense added).', 'success');
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="pb-heading-screen">Smart Bill Scanner (Local OCR)</h1>
          <p className="text-sm text-[var(--pb-text-secondary)]">
            Runs 100% locally in your browser. Rotate or trim your receipt, verify uncertain values, and choose how to save without double-counting.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Capture / Upload / Crop & Rotate */}
          <div className="pb-card p-5 space-y-4">
            <h2 className="pb-heading-section">1. Capture or Upload Bill</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="pb-btn-primary cursor-pointer text-center">
                <Camera className="h-4 w-4" />
                Take Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => void handleFilePicked(e.target.files?.[0])}
                />
              </label>

              <label className="pb-btn-secondary cursor-pointer text-center">
                <FileImage className="h-4 w-4" />
                Upload Image
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleFilePicked(e.target.files?.[0])}
                />
              </label>
            </div>

            {scanning ? (
              <div className="rounded-xl border border-[#087F5B]/30 bg-[#E8F8F0] p-4 text-sm text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-100">
                <div className="flex items-center gap-2 font-bold">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reading bill locally... {ocrProgress}%
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-emerald-200 dark:bg-emerald-900">
                  <div className="h-full bg-[#087F5B] transition-all" style={{ width: `${ocrProgress}%` }} />
                </div>
              </div>
            ) : null}

            {previewUrl ? (
              <div className="space-y-3">
                <div className="rounded-2xl border border-[var(--pb-border)] p-3 bg-[var(--pb-surface-muted)]">
                  <img
                    src={previewUrl}
                    alt="Scanned bill preview"
                    className="mx-auto max-h-80 rounded-xl object-contain"
                  />
                </div>

                {/* Crop / Rotate / Retake Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTransformAndRescan((rotationDeg - 90 + 360) % 360, cropInsetPct)}
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                  >
                    <RotateCcw className="h-4 w-4" /> Rotate Left
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTransformAndRescan((rotationDeg + 90) % 360, cropInsetPct)}
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                  >
                    <RotateCw className="h-4 w-4" /> Rotate Right
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleTransformAndRescan(rotationDeg, cropInsetPct >= 15 ? 0 : cropInsetPct + 5)
                    }
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                  >
                    <Crop className="h-4 w-4" /> Crop Edges ({cropInsetPct}%)
                  </button>
                  {selectedFile ? (
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => void runOcrOnFile(selectedFile)}
                      className="pb-btn-primary min-h-[44px] px-3 text-xs"
                    >
                      Re-scan
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleRetake}
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs text-[#C2413B]"
                  >
                    Retake / Clear
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--pb-border)] py-14 text-center text-sm text-[var(--pb-text-secondary)]">
                Capture or upload a receipt photo, or fill the manual entry form on the right.
              </div>
            )}

            {rawText ? (
              <details className="rounded-xl border border-[var(--pb-border)] p-3 text-xs">
                <summary className="cursor-pointer font-semibold">View raw OCR text</summary>
                <pre className="mt-2 whitespace-pre-wrap text-[var(--pb-text-secondary)]">
                  {rawText}
                </pre>
              </details>
            ) : null}
          </div>

          {/* Editable Review Form */}
          <form onSubmit={handleSaveAsExpense} className="pb-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="pb-heading-section">2. Review & Correct</h2>
              {overallConfidence !== null ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                    lowConfidence
                      ? 'bg-amber-100 text-[#B45309]'
                      : 'bg-[#E8F8F0] text-[#065F46]'
                  }`}
                >
                  {lowConfidence ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  OCR: {overallConfidence}%
                </span>
              ) : null}
            </div>

            {duplicateBill ? (
              <div
                role="alert"
                className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950/60 dark:text-amber-100"
              >
                <strong>Possible duplicate bill detected!</strong> A bill for{' '}
                <strong>{duplicateBill.storeName}</strong> on {formatIndianDate(duplicateBill.billDate, tz)} for{' '}
                {formatMoneyClean(duplicateBill.totalAmount, currency)} is already in your Bill History.
              </div>
            ) : null}

            {lowConfidence ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                Highlighted fields/rows had lower OCR confidence. Please verify store name, date, and amount before saving.
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Shop / Store Name</label>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g. DMart / Local Kirana"
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Invoice Date</label>
                <input
                  type="date"
                  required
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Final Amount (₹)</label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  placeholder="0.00"
                  className="pb-input font-extrabold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="pb-input"
                >
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Discount (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">GST (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={gstAmount}
                  onChange={(e) => setGstAmount(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold">Family Member</label>
                <select
                  value={memberLabel}
                  onChange={(e) => setMemberLabel(e.target.value)}
                  className="pb-input"
                >
                  {data.localFamilyLabels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Extracted Line Items */}
            <div className="space-y-2 border-t border-[var(--pb-border)] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-[var(--pb-text-secondary)]">
                  Line Items ({lines.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      { name: '', quantity: 1, unit: 'pack', rate: 0, price: 0, confidence: 100 },
                    ])
                  }
                  className="inline-flex min-h-[40px] items-center gap-1 text-xs font-bold text-[#087F5B] hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Add item
                </button>
              </div>

              {lines.map((line, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={line.name}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l)),
                      )
                    }
                    placeholder="Product"
                    className={`min-h-[42px] flex-1 min-w-[120px] rounded-xl border px-2.5 text-xs dark:bg-slate-950 ${
                      line.confidence < 70
                        ? 'border-amber-400 bg-amber-50/40 dark:border-amber-700'
                        : 'border-[var(--pb-border)]'
                    }`}
                  />
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, quantity: Number(e.target.value) || 1 } : l,
                        ),
                      )
                    }
                    aria-label="Qty"
                    className="min-h-[42px] w-16 rounded-xl border border-[var(--pb-border)] px-2 text-xs dark:bg-slate-950"
                  />
                  <input
                    type="text"
                    value={line.unit}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, unit: e.target.value } : l)),
                      )
                    }
                    aria-label="Unit"
                    className="min-h-[42px] w-14 rounded-xl border border-[var(--pb-border)] px-2 text-xs dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.price}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, price: Number(e.target.value) || 0 } : l,
                        ),
                      )
                    }
                    aria-label="Line price"
                    className="min-h-[42px] w-20 rounded-xl border border-[var(--pb-border)] px-2 text-xs font-bold dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove line"
                    className="p-2 text-[#C2413B]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-[var(--pb-text-secondary)]">
              <input
                type="checkbox"
                checked={saveImageOptIn}
                onChange={(e) => setSaveImageOptIn(e.target.checked)}
                className="h-5 w-5 accent-[#087F5B]"
              />
              Opt-in: save photo privately to my account storage (unchecked = never uploaded)
            </label>

            <div className="space-y-2">
              <button type="submit" disabled={saving} className="pb-btn-primary w-full">
                {saving ? '...' : 'Save Bill as 1 Expense (Recommended)'}
              </button>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void handleAddPricesToGrocery()}
                  className="pb-btn-secondary text-xs"
                >
                  <ShoppingBasket className="h-4 w-4 text-[#087F5B]" /> Add Prices to Grocery Compare
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveToBillHistoryOnly()}
                  className="pb-btn-secondary text-xs"
                >
                  <Archive className="h-4 w-4" /> Save to Bill History Only
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Bill History */}
        {data.billHistory.length > 0 ? (
          <div className="pb-card p-5 space-y-3">
            <h2 className="pb-heading-section">Saved Bill History ({data.billHistory.length})</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.billHistory.slice(0, 9).map((bh) => (
                <div
                  key={bh.id}
                  className="rounded-xl border border-[var(--pb-border)] p-3.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-bold text-sm">
                    <span className="truncate pr-2">{bh.storeName}</span>
                    <span className="tabular-nums text-[#087F5B]">
                      {formatMoneyClean(bh.totalAmount, currency)}
                    </span>
                  </div>
                  <div className="text-[var(--pb-text-secondary)]">
                    {formatIndianDate(bh.billDate, tz)} • {bh.items.length} items
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
};
