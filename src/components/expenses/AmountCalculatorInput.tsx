import React, { useMemo, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import type { CurrencyCode, LanguageCode } from '@/types/domain';
import {
  evaluateAmountExpression,
  insertCalculatorToken,
  isFormulaExpression,
  resolveAmountOnBlurOrDone,
} from '@/lib/amountCalculator';
import { formatMoney } from '@/lib/format';

const OPERATOR_BUTTONS: Array<{ label: string; token: string; ariaLabel: string }> = [
  { label: '+', token: '+', ariaLabel: 'Add (+)' },
  { label: '−', token: '-', ariaLabel: 'Subtract (−)' },
  { label: '×', token: '×', ariaLabel: 'Multiply (×)' },
  { label: '÷', token: '÷', ariaLabel: 'Divide (÷)' },
];

interface AmountCalculatorInputProps {
  id: string;
  value: string;
  onChangeValue: (next: string) => void;
  error: string | null;
  onChangeError: (next: string | null) => void;
  lang: LanguageCode;
  currency?: CurrencyCode;
  variant?: 'sheet' | 'form';
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  placeholder?: string;
  ariaLabel?: string;
  /** Optional ref synced immediately with raw text so blur+Save clicks always read the latest input. */
  rawValueRef?: React.MutableRefObject<string>;
}

export const AmountCalculatorInput: React.FC<AmountCalculatorInputProps> = ({
  id,
  value,
  onChangeValue,
  error,
  onChangeError,
  lang,
  currency = 'INR',
  variant = 'form',
  autoFocus = false,
  inputRef,
  placeholder = '0',
  ariaLabel,
  rawValueRef,
}) => {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const elRef = inputRef ?? internalRef;
  const selectionRef = useRef<{ start: number | null; end: number | null }>({
    start: null,
    end: null,
  });
  const toolbarInteractingRef = useRef(false);

  const isSheet = variant === 'sheet';
  const currencySymbol = currency === 'USD' ? '$' : '₹';

  const recordSelection = (el: HTMLInputElement | null) => {
    if (!el) return;
    try {
      selectionRef.current = { start: el.selectionStart, end: el.selectionEnd };
    } catch {
      // ignore unsupported inputs
    }
  };

  const livePreview = useMemo(() => {
    if (!isFormulaExpression(value)) return null;
    const res = evaluateAmountExpression(value, lang);
    if (!res.ok) return null;
    return formatMoney(res.value, currency);
  }, [value, lang, currency]);

  const applyValue = (next: string) => {
    if (rawValueRef) {
      rawValueRef.current = next;
    }
    onChangeValue(next);
  };

  const evaluateInPlace = (raw: string) => {
    const resolved = resolveAmountOnBlurOrDone(raw, lang);
    applyValue(resolved.nextValue);
    onChangeError(resolved.error);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const isEnter =
      e.key === 'Enter' ||
      e.key === 'enter' ||
      e.code === 'Enter' ||
      e.code === 'NumpadEnter' ||
      e.keyCode === 13;
    if (isEnter) {
      // Done/Enter calculates Amount only; never submits/saves the expense form.
      e.preventDefault();
      e.nativeEvent.preventDefault();
      e.stopPropagation();
      evaluateInPlace(e.currentTarget.value);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.charCode === 13 || e.keyCode === 13) {
      e.preventDefault();
      e.nativeEvent.preventDefault();
      e.stopPropagation();
      evaluateInPlace(e.currentTarget.value);
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    recordSelection(e.currentTarget);
    // Avoid premature evaluation when user taps one of the + − × ÷ operator buttons
    if (toolbarInteractingRef.current) {
      toolbarInteractingRef.current = false;
      return;
    }
    const raw = e.currentTarget.value;
    // Ignore stale empty blur (e.g. dialog focus redirect before a prefilled value flushes to the DOM)
    if (!raw.trim() && (rawValueRef?.current.trim() || value.trim())) {
      return;
    }
    evaluateInPlace(raw);
  };

  const handleInsertOperator = (token: string) => {
    toolbarInteractingRef.current = false;
    const el = elRef.current;
    const current = rawValueRef ? rawValueRef.current : value;
    const selStart =
      el && document.activeElement === el ? el.selectionStart : selectionRef.current.start;
    const selEnd =
      el && document.activeElement === el ? el.selectionEnd : selectionRef.current.end;
    const { value: next, caret } = insertCalculatorToken(current, token, selStart, selEnd);
    selectionRef.current = { start: caret, end: caret };
    applyValue(next);
    if (error) onChangeError(null);
    if (el) {
      el.focus({ preventScroll: true });
      requestAnimationFrame(() => {
        try {
          el.setSelectionRange(caret, caret);
        } catch {
          // ignore selection range errors
        }
      });
    }
  };

  return (
    <div className="space-y-1.5">
      <div
        className={`flex items-center gap-2 bg-[var(--pb-surface)] focus-within:border-[var(--pb-focus-ring)] ${
          isSheet
            ? 'rounded-xl border-2 px-3 py-1'
            : 'rounded-xl border px-3'
        } ${
          error
            ? 'border-[#C2413B] focus-within:border-[#C2413B]'
            : 'border-[var(--pb-border)]'
        }`}
      >
        <span
          className={
            isSheet
              ? 'text-2xl font-extrabold text-[var(--pb-primary-text)]'
              : 'text-xl font-extrabold text-[var(--pb-primary-text)]'
          }
        >
          {currencySymbol}
        </span>
        <input
          ref={elRef}
          id={id}
          type="text"
          inputMode="text"
          enterKeyHint="done"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={value}
          aria-label={ariaLabel}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : livePreview ? `${id}-preview` : undefined}
          onChange={(e) => {
            applyValue(e.target.value);
            recordSelection(e.currentTarget);
            if (error) onChangeError(null);
          }}
          onSelect={(e) => recordSelection(e.currentTarget)}
          onClick={(e) => recordSelection(e.currentTarget)}
          onKeyUp={(e) => recordSelection(e.currentTarget)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onKeyPress={handleKeyPress}
          placeholder={placeholder}
          className={
            isSheet
              ? 'w-full min-w-0 bg-transparent text-2xl sm:text-3xl font-extrabold tabular-nums focus:outline-none'
              : 'min-h-[48px] w-full min-w-0 bg-transparent text-xl font-extrabold tabular-nums focus:outline-none'
          }
        />
        {livePreview ? (
          <span
            id={`${id}-preview`}
            className="shrink-0 rounded-lg bg-[#E8F8F0] px-2 py-1 text-xs font-extrabold text-[#065F46] tabular-nums dark:bg-emerald-950/70 dark:text-emerald-200"
          >
            {livePreview}
          </span>
        ) : null}
      </div>

      {/* Compact + − × ÷ toolbar: inserts at cursor, keeps focus, never evaluates prematurely */}
      <div
        role="group"
        aria-label={
          lang === 'hi'
            ? 'राशि कैलकुलेटर ऑपरेटर'
            : lang === 'hg'
              ? 'Amount calculator operators'
              : 'Calculator operators'
        }
        className="grid grid-cols-4 gap-1.5"
      >
        {OPERATOR_BUTTONS.map((btn) => (
          <button
            key={btn.token}
            type="button"
            aria-label={btn.ariaLabel}
            onPointerDown={() => {
              toolbarInteractingRef.current = true;
            }}
            onPointerCancel={() => {
              toolbarInteractingRef.current = false;
            }}
            onMouseDown={(e) => {
              toolbarInteractingRef.current = true;
              e.preventDefault();
            }}
            onClick={() => handleInsertOperator(btn.token)}
            className={`flex items-center justify-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] font-extrabold text-[var(--pb-text-primary)] hover:border-[var(--pb-primary)] active:bg-[var(--pb-primary-light)] ${
              isSheet ? 'h-9 min-h-[36px] text-base' : 'min-h-[44px] text-lg'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="flex items-start gap-1.5 text-xs font-semibold text-[#C2413B] dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
};
