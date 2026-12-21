import type { LanguageCode } from '@/types/domain';

export type AmountCalcErrorCode =
  | 'empty'
  | 'invalid_formula'
  | 'divide_by_zero'
  | 'non_positive';

export type AmountCalcResult =
  | {
      ok: true;
      value: number;
      formatted: string;
    }
  | {
      ok: false;
      errorCode: AmountCalcErrorCode;
      error: string;
      /** Defined when expression parsed cleanly to a numeric value <= 0 */
      value?: number;
    };

const MAX_EXPRESSION_LENGTH = 200;
const MAX_NESTING_DEPTH = 32;
const DIV_ZERO_EPSILON = 1e-12;

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' }
  | { kind: 'lparen' }
  | { kind: 'rparen' };

export function getCalcErrorMessage(code: AmountCalcErrorCode, lang: LanguageCode = 'en'): string {
  switch (code) {
    case 'empty':
      return lang === 'hi'
        ? 'कृपया राशि दर्ज करें।'
        : lang === 'gu'
          ? 'કૃપા કરીને રકમ દાખલ કરો.'
          : lang === 'hg'
            ? 'Please amount enter karein.'
            : 'Please enter an amount.';
    case 'divide_by_zero':
      return lang === 'hi'
        ? 'शून्य (0) से भाग नहीं दिया जा सकता। फ़ॉर्मूला सुधारें।'
        : lang === 'gu'
          ? 'શૂન્ય (0) વડે ભાગાકાર કરી શકાતો નથી.'
          : lang === 'hg'
            ? '0 se divide nahi kar sakte. Formula theek karein.'
            : 'Cannot divide by zero. Please fix the formula.';
    case 'non_positive':
      return lang === 'hi'
        ? 'राशि ₹0 से बड़ी होनी चाहिए। फ़ॉर्मूला सुधारें।'
        : lang === 'gu'
          ? 'રકમ ₹0 કરતાં વધારે હોવી જોઈએ.'
          : lang === 'hg'
            ? 'Amount ₹0 se bada hona chahiye. Formula theek karein.'
            : 'Amount must be greater than ₹0.';
    case 'invalid_formula':
    default:
      return lang === 'hi'
        ? 'अमान्य फ़ॉर्मूला। सिर्फ़ नंबर, + − × ÷, दशमलव और ( ) का उपयोग करें।'
        : lang === 'gu'
          ? 'અમાન્ય ફોર્મ્યુલા. ફક્ત નંબર, + − × ÷, દશાંશ અને ( ) વાપરો.'
          : lang === 'hg'
            ? 'Invalid formula. Sirf numbers, + − × ÷, decimal aur ( ) use karein.'
            : 'Invalid formula. Use only numbers, + - × ÷, decimals, and brackets.';
  }
}

/**
 * Rounds a finite numeric value to 2 decimal places (paise/cents).
 */
export function roundToPaise(value: number): number {
  if (!Number.isFinite(value)) return NaN;
  // Scale via epsilon bias matching standard commercial half-up rounding for positive sums
  const sign = value < 0 ? -1 : 1;
  const rounded = (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatCalculatedAmount(value: number): string {
  const rounded = roundToPaise(value);
  return Number.isFinite(rounded) ? rounded.toFixed(2) : '';
}

/**
 * Formats an existing saved numeric amount for prefilling the Edit Expense input
 * (e.g. 240 -> "240", 123456.78 -> "123456.78") without thousands commas or float noise.
 */
export function formatInitialExpenseAmount(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return '';
  const rounded = roundToPaise(amount);
  if (!Number.isFinite(rounded) || rounded <= 0) return '';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/**
 * Checks whether raw input text represents the same rounded numeric amount as target.
 * Prevents false "unsaved changes" prompts when e.g. "240" formats to "240.00" on blur.
 */
export function isAmountValueEqual(
  raw: string,
  target: number,
  lang: LanguageCode = 'en',
): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed === formatInitialExpenseAmount(target)) return true;
  const parsed = evaluateAmountExpression(trimmed, lang);
  return parsed.ok && parsed.value === roundToPaise(target);
}

/**
 * Normalizes pasted Unicode operators and optional rupee symbol safely.
 * Does NOT strip arbitrary characters so invalid input is still rejected.
 */
export function normalizeExpressionInput(raw: string): string {
  return raw
    .replace(/\u00D7/g, '*') // ×
    .replace(/\u00F7/g, '/') // ÷
    .replace(/[\u2212\u2013\u2014]/g, '-') // − – —
    .replace(/₹/g, '')
    .trim();
}

export function isFormulaExpression(raw: string): boolean {
  const normalized = normalizeExpressionInput(raw);
  if (!normalized) return false;
  return /[+\-*/()]/.test(normalized);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function tokenize(input: string): { ok: true; tokens: Token[] } | { ok: false } {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }

    if (isDigit(ch) || ch === '.') {
      let start = i;
      while (i < input.length && (isDigit(input[i]) || input[i] === '.' || input[i] === ',')) {
        i += 1;
      }
      const rawNum = input.slice(start, i);

      // Validate optional thousands grouping commas (Indian 1,25,000 or Western 125,000)
      if (rawNum.includes(',')) {
        if (!/^\d{1,3}(,\d{2,3})+(\.\d*)?$/.test(rawNum)) {
          return { ok: false };
        }
      }

      const cleaned = rawNum.replace(/,/g, '');
      // Reject bare '.', multiple dots '1.2.3'
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) {
        return { ok: false };
      }

      const num = Number(cleaned);
      if (!Number.isFinite(num)) {
        return { ok: false };
      }
      tokens.push({ kind: 'number', value: num });
      continue;
    }

    // Reject any unexpected character (letters, semicolons, quotes, exponents, etc.)
    return { ok: false };
  }

  return { ok: true, tokens };
}

type ParseResult =
  | { ok: true; value: number }
  | { ok: false; errorCode: 'invalid_formula' | 'divide_by_zero' };

/**
 * Safely parses and evaluates a basic arithmetic expression without eval or new Function.
 * Standard precedence: parentheses > unary (+/- at start or after '(') > (*, /) > (+, -).
 */
export function evaluateAmountExpression(raw: string, lang: LanguageCode = 'en'): AmountCalcResult {
  if (typeof raw !== 'string') {
    return { ok: false, errorCode: 'invalid_formula', error: getCalcErrorMessage('invalid_formula', lang) };
  }

  const normalized = normalizeExpressionInput(raw);
  if (!normalized) {
    return { ok: false, errorCode: 'empty', error: getCalcErrorMessage('empty', lang) };
  }

  if (normalized.length > MAX_EXPRESSION_LENGTH) {
    return { ok: false, errorCode: 'invalid_formula', error: getCalcErrorMessage('invalid_formula', lang) };
  }

  const lexed = tokenize(normalized);
  if (!lexed.ok || lexed.tokens.length === 0) {
    return { ok: false, errorCode: 'invalid_formula', error: getCalcErrorMessage('invalid_formula', lang) };
  }

  const { tokens } = lexed;
  let pos = 0;
  let depth = 0;

  const peek = (): Token | undefined => tokens[pos];

  const parseExpression = (allowLeadingUnary: boolean): ParseResult => {
    let left: ParseResult = parseTerm(allowLeadingUnary);
    if (!left.ok) return left;

    while (pos < tokens.length) {
      const tok = peek();
      if (tok && tok.kind === 'op' && (tok.value === '+' || tok.value === '-')) {
        pos += 1;
        const right: ParseResult = parseTerm(false);
        if (!right.ok) return right;
        const nextVal: number = tok.value === '+' ? left.value + right.value : left.value - right.value;
        if (!Number.isFinite(nextVal)) {
          return { ok: false, errorCode: 'invalid_formula' };
        }
        left = { ok: true, value: nextVal };
      } else {
        break;
      }
    }

    return left;
  };

  const parseTerm = (allowUnary: boolean): ParseResult => {
    let left: ParseResult = parseFactor(allowUnary);
    if (!left.ok) return left;

    while (pos < tokens.length) {
      const tok = peek();
      if (tok && tok.kind === 'op' && (tok.value === '*' || tok.value === '/')) {
        pos += 1;
        const right: ParseResult = parseFactor(false);
        if (!right.ok) return right;
        if (tok.value === '/') {
          if (Math.abs(right.value) <= DIV_ZERO_EPSILON) {
            return { ok: false, errorCode: 'divide_by_zero' };
          }
          const nextVal: number = left.value / right.value;
          if (!Number.isFinite(nextVal)) {
            return { ok: false, errorCode: 'invalid_formula' };
          }
          left = { ok: true, value: nextVal };
        } else {
          const nextVal: number = left.value * right.value;
          if (!Number.isFinite(nextVal)) {
            return { ok: false, errorCode: 'invalid_formula' };
          }
          left = { ok: true, value: nextVal };
        }
      } else {
        break;
      }
    }

    return left;
  };

  const parseFactor = (allowUnary: boolean): ParseResult => {
    const tok = peek();
    if (!tok) {
      return { ok: false, errorCode: 'invalid_formula' };
    }

    // Permit unary +/- only at start of expression or immediately after '('
    if (allowUnary && tok.kind === 'op' && (tok.value === '+' || tok.value === '-')) {
      pos += 1;
      const operand = parseFactor(false);
      if (!operand.ok) return operand;
      return { ok: true, value: tok.value === '-' ? -operand.value : operand.value };
    }

    if (tok.kind === 'number') {
      pos += 1;
      return { ok: true, value: tok.value };
    }

    if (tok.kind === 'lparen') {
      depth += 1;
      if (depth > MAX_NESTING_DEPTH) {
        return { ok: false, errorCode: 'invalid_formula' };
      }
      pos += 1;
      const inner = parseExpression(true);
      depth -= 1;
      if (!inner.ok) return inner;
      const close = peek();
      if (!close || close.kind !== 'rparen') {
        return { ok: false, errorCode: 'invalid_formula' };
      }
      pos += 1;
      return inner;
    }

    return { ok: false, errorCode: 'invalid_formula' };
  };

  const parsed = parseExpression(true);
  if (!parsed.ok) {
    return {
      ok: false,
      errorCode: parsed.errorCode,
      error: getCalcErrorMessage(parsed.errorCode, lang),
    };
  }

  // Must consume every token (rejects trailing junk like "20 30" or "20+30)")
  if (pos !== tokens.length) {
    return {
      ok: false,
      errorCode: 'invalid_formula',
      error: getCalcErrorMessage('invalid_formula', lang),
    };
  }

  const rounded = roundToPaise(parsed.value);
  if (!Number.isFinite(rounded)) {
    return {
      ok: false,
      errorCode: 'invalid_formula',
      error: getCalcErrorMessage('invalid_formula', lang),
    };
  }

  if (rounded <= 0) {
    return {
      ok: false,
      errorCode: 'non_positive',
      value: rounded,
      error: getCalcErrorMessage('non_positive', lang),
    };
  }

  return {
    ok: true,
    value: rounded,
    formatted: formatCalculatedAmount(rounded),
  };
}

/**
 * Pure blur/Done handler: returns updated display string + optional inline error.
 * NEVER triggers saving; invalid formulas are always preserved verbatim.
 */
export function resolveAmountOnBlurOrDone(
  raw: string,
  lang: LanguageCode = 'en',
): { nextValue: string; error: string | null } {
  if (!raw.trim()) {
    return { nextValue: raw, error: null };
  }
  const res = evaluateAmountExpression(raw, lang);
  if (!res.ok) {
    return { nextValue: raw, error: res.error };
  }
  return { nextValue: res.formatted, error: null };
}

/**
 * Inserts a calculator operator/bracket token cleanly at the current caret position.
 */
export function insertCalculatorToken(
  current: string,
  token: string,
  selectionStart?: number | null,
  selectionEnd?: number | null,
): { value: string; caret: number } {
  const start =
    typeof selectionStart === 'number' && selectionStart >= 0 && selectionStart <= current.length
      ? selectionStart
      : current.length;
  const end =
    typeof selectionEnd === 'number' && selectionEnd >= start && selectionEnd <= current.length
      ? selectionEnd
      : start;
  const value = `${current.slice(0, start)}${token}${current.slice(end)}`;
  return { value, caret: start + token.length };
}
