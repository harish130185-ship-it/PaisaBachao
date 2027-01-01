import React, { useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import { getCategoryAccentClass, getCategoryIcon } from '@/lib/categoryIcons';
import { getCategoryLabel } from '@/lib/i18n';
import type { LanguageCode } from '@/types/domain';

interface CategoryPickerSheetProps {
  open: boolean;
  categories: string[];
  selectedCategory?: string | null;
  lang: LanguageCode;
  onClose: () => void;
  onSelect: (categoryName: string) => void;
  onAddNewCategory?: () => void;
}

/**
 * Searchable All Categories modal so Quick Expense grids can stay compact
 * without hiding categories when users have more than 14 categories.
 * Keeps "Add New Category" as a clearly separate action.
 */
export const CategoryPickerSheet: React.FC<CategoryPickerSheetProps> = ({
  open,
  categories,
  selectedCategory = null,
  lang,
  onClose,
  onSelect,
  onAddNewCategory,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');

  const { maxHeightPx, backdropStyle } = useAccessibleDialog({
    open,
    dialogRef,
    onClose: () => {
      setQuery('');
      onClose();
    },
  });

  const uniqueCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of categories) {
      const clean = raw.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(clean);
    }
    return list;
  }, [categories]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return uniqueCategories;
    return uniqueCategories.filter((cat) => {
      const localized = getCategoryLabel(cat, lang).toLowerCase();
      return cat.toLowerCase().includes(q) || localized.includes(q);
    });
  }, [uniqueCategories, query, lang]);

  if (!open) return null;

  const title =
    lang === 'hi'
      ? 'सभी श्रेणियां'
      : lang === 'gu'
        ? 'બધી શ્રેણીઓ'
        : lang === 'hg'
          ? 'Saari Categories'
          : 'All Categories';

  const searchPlaceholder =
    lang === 'hi'
      ? 'श्रेणी खोजें...'
      : lang === 'gu'
        ? 'શ્રેણી શોધો...'
        : lang === 'hg'
          ? 'Category khojein...'
          : 'Search categories...';

  const addNewLabel =
    lang === 'hi'
      ? 'नई श्रेणी जोड़ें'
      : lang === 'gu'
        ? 'નવી શ્રેણી ઉમેરો'
        : lang === 'hg'
          ? 'Nayi Category Jodein'
          : 'Add New Category';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      style={backdropStyle}
      onClick={() => {
        setQuery('');
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pb-border)] px-4 py-3">
          <h2 className="text-base font-extrabold">
            {title}{' '}
            <span className="text-xs font-semibold text-[var(--pb-text-secondary)]">
              ({uniqueCategories.length})
            </span>
          </h2>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              onClose();
            }}
            aria-label={lang === 'hi' ? 'बंद करें' : lang === 'gu' ? 'બંધ કરો' : 'Close'}
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="shrink-0 px-4 pt-3 pb-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pb-text-secondary)]"
              aria-hidden="true"
            />
            <input
              type="search"
              autoFocus
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pb-input pl-9 pr-3 text-sm"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--pb-text-secondary)]">
              {lang === 'hi'
                ? 'कोई श्रेणी नहीं मिली।'
                : lang === 'gu'
                  ? 'કોઈ શ્રેણી મળી નથી.'
                  : 'No matching categories found.'}
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2 min-[390px]:grid-cols-4">
              {filtered.map((cat) => {
                const Icon = getCategoryIcon(cat);
                const active = selectedCategory?.toLowerCase() === cat.toLowerCase();
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setQuery('');
                      onSelect(cat);
                      onClose();
                    }}
                    className={`relative flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center transition-colors ${
                      active
                        ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200'
                        : 'border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-[var(--pb-surface-muted)]'
                    }`}
                  >
                    {active ? (
                      <Check
                        className="absolute right-1 top-1 h-3.5 w-3.5 text-[#087F5B]"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${getCategoryAccentClass(cat)}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="line-clamp-2 break-words text-[11px] font-bold leading-tight">
                      {getCategoryLabel(cat, lang)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {onAddNewCategory ? (
          <div className="shrink-0 border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-4 py-3">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onClose();
                onAddNewCategory();
              }}
              className="pb-btn-secondary flex min-h-[46px] w-full items-center justify-center gap-2 text-sm font-bold text-[var(--pb-primary-text)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{addNewLabel}</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
};
