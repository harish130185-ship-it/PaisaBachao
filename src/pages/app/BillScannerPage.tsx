import React, { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileImage,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { runLocalBillOcr, type ExtractedBillLine } from '@/lib/billOcr';
import { todayIso } from '@/lib/format';

export const BillScannerPage: React.FC = () => {
  const { user } = useAuth();
  const { data, addExpense, uploadBillImagePrivately, pushToast } = useData();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [scanning, setScanning] = useState(false);
  const [overallConfidence, setOverallConfidence] = useState<number | null>(null);
  const [lowConfidence, setLowConfidence] = useState(false);
  const [rawText, setRawText] = useState('');

  // Editable review state
  const [storeName, setStoreName] = useState('');
  const [billDate, setBillDate] = useState(todayIso());
  const [totalAmount, setTotalAmount] = useState('');
  const [category, setCategory] = useState('Grocery');
  const [memberLabel, setMemberLabel] = useState(data.localFamilyLabels[0] || 'Me');
  const [lines, setLines] = useState<ExtractedBillLine[]>([]);
  const [saveImageOptIn, setSaveImageOptIn] = useState(false);

  const handleFilePicked = async (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(String(reader.result));
    reader.readAsDataURL(file);

    setScanning(true);
    setOcrProgress(0);
    try {
      const parsed = await runLocalBillOcr(file, (p) => setOcrProgress(p));
      setStoreName(parsed.storeName);
      setBillDate(parsed.billDate || todayIso());
      setTotalAmount(parsed.totalAmount !== null ? String(parsed.totalAmount) : '');
      setCategory(parsed.suggestedCategory);
      setLines(parsed.items);
      setOverallConfidence(parsed.overallConfidence);
      setLowConfidence(parsed.lowConfidence);
      setRawText(parsed.rawText);
      pushToast('Local OCR scan complete. Please review extracted fields.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'OCR scan failed — enter details manually.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericTotal = Number(totalAmount);
    if (!storeName.trim() || !Number.isFinite(numericTotal) || numericTotal < 0) return;

    let storagePath: string | null = null;
    if (saveImageOptIn && selectedFile) {
      storagePath = await uploadBillImagePrivately(selectedFile);
    }

    const res = await addExpense({
      description: `${storeName.trim()} Bill`,
      amount: numericTotal,
      category,
      memberLabel,
      date: billDate || todayIso(),
      visibility: 'private',
      isRecurring: false,
      billStoragePath: storagePath,
      notes: lines.length ? lines.map((l) => `${l.name} (${l.quantity}): ₹${l.price}`).join('; ') : undefined,
    });

    if (!res.ok) return;

    pushToast(
      saveImageOptIn && user
        ? 'Bill expense and private image saved.'
        : 'Bill expense saved (image stayed local).',
      'success',
    );
    setStoreName('');
    setTotalAmount('');
    setLines([]);
    setOverallConfidence(null);
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Smart Bill Scanner (Local Tesseract OCR)</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Scan receipts locally inside your browser. Review extracted store name, date, line items, and totals before saving.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Upload / Camera Capture */}
          <div className="pb-card p-6 space-y-4">
            <h2 className="text-lg font-bold">1. Capture or Upload Bill Image</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="pb-btn-primary cursor-pointer text-center">
                <Camera className="h-4 w-4" />
                Capture Camera Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handleFilePicked(e.target.files?.[0])}
                />
              </label>

              <label className="pb-btn-secondary cursor-pointer text-center">
                <FileImage className="h-4 w-4" />
                Upload Bill Image
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFilePicked(e.target.files?.[0])}
                />
              </label>
            </div>

            {scanning ? (
              <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-100">
                <div className="flex items-center gap-2 font-semibold">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running local OCR on device... {ocrProgress}%
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-brand-200 dark:bg-brand-900">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${ocrProgress}%` }} />
                </div>
              </div>
            ) : null}

            {previewUrl ? (
              <div className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
                <img
                  src={previewUrl}
                  alt="Scanned bill preview"
                  className="mx-auto max-h-80 rounded-xl object-contain"
                />
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 py-14 text-center text-sm text-slate-500 dark:border-slate-700">
                Bill image preview appears here. Processing stays 100% on your device.
              </div>
            )}

            {rawText ? (
              <details className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                <summary className="cursor-pointer font-semibold">View raw OCR text</summary>
                <pre className="mt-2 whitespace-pre-wrap text-slate-600 dark:text-slate-400">
                  {rawText}
                </pre>
              </details>
            ) : null}
          </div>

          {/* Editable Review Form */}
          <form onSubmit={handleSaveExpense} className="pb-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">2. Review & Confirm Extracted Details</h2>
              {overallConfidence !== null ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    lowConfidence
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'
                  }`}
                >
                  {lowConfidence ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  OCR Confidence: {overallConfidence}%
                </span>
              ) : null}
            </div>

            {lowConfidence ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                Low OCR confidence detected on some text. Please double-check store name, date, and amount before saving.
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Store Name</label>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g. DMart / Reliance Smart"
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Bill Date</label>
                <input
                  type="date"
                  required
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Total Amount (₹)</label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  placeholder="0.00"
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Suggested Category</label>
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

            {/* Editable Extracted Line Items */}
            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-slate-500">
                  Extracted Line Items ({lines.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [...prev, { name: '', quantity: 1, price: 0, confidence: 100 }])
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Add line
                </button>
              </div>

              {lines.map((line, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={line.name}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l)),
                      )
                    }
                    placeholder="Item"
                    className={`min-h-[38px] flex-1 rounded-xl border px-2.5 text-xs dark:bg-slate-950 ${
                      line.confidence < 70
                        ? 'border-amber-400 bg-amber-50/40 dark:border-amber-700'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  <input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) || 1 } : l)),
                      )
                    }
                    className="min-h-[38px] w-16 rounded-xl border border-slate-300 px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.price}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, price: Number(e.target.value) || 0 } : l)),
                      )
                    }
                    className="min-h-[38px] w-24 rounded-xl border border-slate-300 px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove line"
                    className="text-red-500 p-1"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={saveImageOptIn}
                onChange={(e) => setSaveImageOptIn(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              Save bill image privately in my account storage (unchecked = keep in browser session only)
            </label>

            <button type="submit" className="pb-btn-primary w-full">
              Save Bill as Expense
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  );
};
