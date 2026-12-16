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

const TOOLBAR_BUTTONS: Array<{ label: string; token: string; ariaLabel: string }> = [
  { label: '+', token: '+', ariaLabel: 'Add (+)' },
  { label: '−', token: '-', ariaLabel: 'Subtract (−)' },
  { label: '×', token: '×', ariaLabel: 'Multiply (×)' },
  { label: '÷', token: '÷', ariaLabel: 'Divide (÷)' },
  { label: '(', token: '(', ariaLabel: 'Open bracket' },
  { label: ')', token: ')', ariaLabel: 'Close bracket' },
];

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

  const isSheet = variant === 'sheet';
  const currencySymbol = currency === 'USD' ? '$' : '₹';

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
    evaluateInPlace(e.currentTarget.value);
  };

  const handleInsertToken = (token: string) => {
    const el = elRef.current;
    const current = rawValueRef ? rawValueRef.current : value;
    const { value: next, caret } = insertCalculatorToken(
      current,
      token,
      el?.selectionStart,
      el?.selectionEnd,
    );
    applyValue(next);
    if (error) onChangeError(null);
    if (el) {
      el.focus();
      requestAnimationFrame(() => {
        try {
          el.setSelectionRange(caret, caret);
        } catch {
          // ignore selection range errors on unsupported inputs
        }
      });
    }
  };

  const handleEqualsTap = () => {
    const current = rawValueRef ? rawValueRef.current : value;
    evaluateInPlace(current);
    elRef.current?.focus();
  };

  return (
    <div className="space-y-1.5">
      <div
        className={`flex items-center gap-2 bg-[var(--pb-surface)] focus-within:border-[#087F5B] ${
          isSheet
            ? 'rounded-2xl border-2 px-4 py-2'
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
              ? 'text-3xl font-extrabold text-[#087F5B]'
              : 'text-xl font-extrabold text-[#087F5B]'
          }
        >
          {currencySymbol}
        </span>
        <input
          ref={elRef}
          id={id}
          type="text"
          inputMode="decimal"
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
            if (error) onChangeError(null);
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onKeyPress={handleKeyPress}
          placeholder={placeholder}
          className={
            isSheet
              ? 'w-full min-w-0 bg-transparent text-3xl sm:text-4xl font-extrabold tabular-nums focus:outline-none'
              : 'min-h-[48px] w-full min-w-0 bg-transparent text-xl font-extrabold tabular-nums focus:outline-none'
          }
        />
        {livePreview ? (
          <span
            id={`${id}-preview`}
            className="shrink-0 rounded-lg bg-[#E8F8F0] px-2 py-1 text-xs font-extrabold text-[#065F46] tabular-nums dark:bg-emerald-950/70 dark:text-emerald-200"
          >
            = {livePreview}
          </span>
        ) : null}
      </div>

      {/* Compact operator toolbar for mobile numeric keypads (keeps focus inside input) */}
      <div
        role="group"
        aria-label="Calculator operators"
        className="flex items-center gap-1.5"
      >
        {TOOLBAR_BUTTONS.map((btn) => (
          <button
            key={btn.token}
            type="button"
            aria-label={btn.ariaLabel}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInsertToken(btn.token)}
            className="flex h-9 min-w-[38px] flex-1 items-center justify-center rounded-lg border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] text-base font-extrabold text-[var(--pb-text-primary)] hover:border-[#087F5B] active:bg-[#E8F8F0] dark:active:bg-emerald-950/60"
          >
            {btn.label}
          </button>
        ))}
        <button
          type="button"
          aria-label="Calculate amount (=)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleEqualsTap}
          className="flex h-9 min-w-[42px] items-center justify-center rounded-lg border border-[#087F5B] bg-[#087F5B] px-2.5 text-base font-extrabold text-white hover:bg-[#065F46]"
        >
          =
        </button>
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
