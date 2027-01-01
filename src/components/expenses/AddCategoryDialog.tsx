import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { useData } from '@/context/DataContext';

interface AddCategoryDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (categoryName: string) => void;
}

/**
 * Compact, accessible modal to create a custom expense category and pin it into
 * favoriteCategories so it appears immediately in 5 x 3 Quick Add grids on both
 * Home and Add Expense (synced across Web and Android APK).
 */
export const AddCategoryDialog: React.FC<AddCategoryDialogProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const { data, addCategory, updateProfile, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setLimit('');
      setError('');
      setSaving(false);
    }
  }, [open]);

  const { maxHeightPx, backdropStyle } = useAccessibleDialog({
    open,
    dialogRef,
    onClose: () => {
      if (!saving) onClose();
    },
  });

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const clean = name.trim();
    if (!clean) {
      setError(
        lang === 'hi'
          ? 'कृपया श्रेणी का नाम लिखें।'
          : lang === 'gu'
            ? 'કૃપા કરીને શ્રેણીનું નામ લખો.'
            : 'Please enter a category name.',
      );
      return;
    }
    const exists = data.categories.some((c) => c.name.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setError(
        lang === 'hi'
          ? 'यह श्रेणी पहले से मौजूद है।'
          : lang === 'gu'
            ? 'આ શ્રેણી પહેલેથી છે.'
            : 'This category already exists.',
      );
      return;
    }

    const parsedLimit =
      limit.trim() !== '' && Number.isFinite(Number(limit))
        ? Math.max(0, Number(limit))
        : null;

    setError('');
    setSaving(true);
    try {
      const res = await addCategory(clean, parsedLimit);
      if (!res.ok) {
        setError(res.error || 'Could not add category.');
        return;
      }
      const prevFavs = data.profile.favoriteCategories ?? [];
      const nextFavs = prevFavs.some((f) => f.toLowerCase() === clean.toLowerCase())
        ? prevFavs
        : [clean, ...prevFavs];
      void updateProfile({ favoriteCategories: nextFavs });
      pushToast(
        lang === 'hi'
          ? `"${clean}" श्रेणी जोड़ी गई।`
          : lang === 'gu'
            ? `"${clean}" શ્રેણી ઉમેરાઈ.`
            : `Category "${clean}" added.`,
        'success',
      );
      onCreated?.(clean);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      style={backdropStyle}
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-quick-cat-title"
        style={{ maxHeight: maxHeightPx ?? undefined }}
        className="pb-card w-full max-w-sm overflow-y-auto p-4 sm:p-5 space-y-3.5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="add-quick-cat-title" className="text-base font-extrabold">
            {lang === 'hi'
              ? 'नई श्रेणी जोड़ें'
              : lang === 'gu'
                ? 'નવી શ્રેણી ઉમેરો'
                : lang === 'hg'
                  ? 'Nayi Category Jodein'
                  : 'Add New Category'}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close add category dialog"
            className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[var(--pb-surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label htmlFor="quick-new-cat-name" className="mb-1 block text-xs font-semibold">
              {lang === 'hi'
                ? 'श्रेणी का नाम'
                : lang === 'gu'
                  ? 'શ્રેણીનું નામ'
                  : 'Category Name'}
            </label>
            <input
              id="quick-new-cat-name"
              type="text"
              required
              maxLength={40}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. Milk, Tea, Gym"
              className="pb-input"
              autoFocus
            />
          </div>
          <div>
            <label htmlFor="quick-new-cat-limit" className="mb-1 block text-xs font-semibold">
              {lang === 'hi'
                ? 'मासिक सीमा (₹, वैकल्पिक)'
                : lang === 'gu'
                  ? 'માસિક મર્યાદા (₹, વૈકલ્પિક)'
                  : 'Monthly Limit (₹, optional)'}
            </label>
            <input
              id="quick-new-cat-limit"
              type="number"
              min={0}
              step="0.01"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              placeholder="Optional"
              className="pb-input"
            />
          </div>
          {error ? (
            <p role="alert" className="text-xs font-semibold text-[#C2413B]">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="pb-btn-secondary min-h-[44px] px-4 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="pb-btn-primary min-h-[44px] px-4 text-xs"
            >
              {saving
                ? 'Saving...'
                : lang === 'hi'
                  ? 'जोड़ें'
                  : lang === 'gu'
                    ? 'ઉમેરો'
                    : 'Add Category'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
