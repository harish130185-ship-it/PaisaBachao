import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateAmountExpression,
  formatInitialExpenseAmount,
  insertCalculatorToken,
  isAmountValueEqual,
  isFormulaExpression,
  resolveAmountOnBlurOrDone,
} from '@/lib/amountCalculator';

describe('safe amount field calculator', () => {
  it('evaluates all standard examples with exact precedence and paise rounding', () => {
    expect(evaluateAmountExpression('20+30+50')).toEqual({
      ok: true,
      value: 100,
      formatted: '100.00',
    });
    expect(evaluateAmountExpression('100-25')).toEqual({
      ok: true,
      value: 75,
      formatted: '75.00',
    });
    expect(evaluateAmountExpression('20+30*2')).toEqual({
      ok: true,
      value: 80,
      formatted: '80.00',
    });
    expect(evaluateAmountExpression('(20+30)*2')).toEqual({
      ok: true,
      value: 100,
      formatted: '100.00',
    });
    expect(evaluateAmountExpression('100/3')).toEqual({
      ok: true,
      value: 33.33,
      formatted: '33.33',
    });
  });

  it('accepts decimals, spaces, nested brackets, pasted × ÷ − symbols, rupee symbol, and valid grouping commas', () => {
    expect(evaluateAmountExpression('  20 × 3 + 10 ÷ 4 ')).toEqual({
      ok: true,
      value: 62.5,
      formatted: '62.50',
    });
    expect(evaluateAmountExpression('((10 + 5.5) × 2) − 1')).toEqual({
      ok: true,
      value: 30,
      formatted: '30.00',
    });
    expect(evaluateAmountExpression('.5 + .5')).toEqual({
      ok: true,
      value: 1,
      formatted: '1.00',
    });
    expect(evaluateAmountExpression('0.1 + 0.2')).toEqual({
      ok: true,
      value: 0.3,
      formatted: '0.30',
    });
    expect(evaluateAmountExpression('₹1,000 + ₹250.50')).toEqual({
      ok: true,
      value: 1250.5,
      formatted: '1250.50',
    });
    expect(evaluateAmountExpression('1,00,000 / 3')).toEqual({
      ok: true,
      value: 33333.33,
      formatted: '33333.33',
    });
    expect(evaluateAmountExpression('(-20) + 100')).toEqual({
      ok: true,
      value: 80,
      formatted: '80.00',
    });
  });

  it('rounds final result to paise accurately', () => {
    expect(evaluateAmountExpression('20 / 3')).toEqual({
      ok: true,
      value: 6.67,
      formatted: '6.67',
    });
    expect(evaluateAmountExpression('19.99 * 1.18')).toEqual({
      ok: true,
      value: 23.59,
      formatted: '23.59',
    });
    expect(evaluateAmountExpression('1.005')).toEqual({
      ok: true,
      value: 1.01,
      formatted: '1.01',
    });
  });

  it('rejects divide by zero with inline error and never throws', () => {
    const r1 = evaluateAmountExpression('100/0');
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.errorCode).toBe('divide_by_zero');

    const r2 = evaluateAmountExpression('100/(5-5)');
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errorCode).toBe('divide_by_zero');

    const r3 = evaluateAmountExpression('50 ÷ 0');
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.errorCode).toBe('divide_by_zero');
  });

  it('rejects zero and negative results (including rounding down to 0.00)', () => {
    for (const expr of ['0', '50-50', '25-100', '-50', '0.001']) {
      const res = evaluateAmountExpression(expr);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.errorCode).toBe('non_positive');
    }
  });

  it('rejects invalid formulas and code-injection attempts safely', () => {
    const invalidInputs = [
      '',
      '   ',
      '20+',
      '(20+30',
      '20+30)',
      '()',
      '20*/3',
      '20++30',
      '20+-5',
      '1.2.3',
      '.',
      '20 30',
      '1,2',
      'abc',
      '2+alert(1)',
      'Function("return 1")()',
      '1;2',
      '2^3',
      '1'.repeat(205),
      '('.repeat(40) + '1' + ')'.repeat(40),
    ];

    for (const raw of invalidInputs) {
      const res = evaluateAmountExpression(raw);
      expect(res.ok, `expected invalid for: ${raw.slice(0, 30)}`).toBe(false);
    }
  });

  it('preserves raw formula on blur/Done when invalid and formats result when valid', () => {
    expect(resolveAmountOnBlurOrDone('20+30*2')).toEqual({
      nextValue: '80.00',
      error: null,
    });
    expect(resolveAmountOnBlurOrDone('')).toEqual({
      nextValue: '',
      error: null,
    });

    const badFormula = resolveAmountOnBlurOrDone('100/0');
    expect(badFormula.nextValue).toBe('100/0');
    expect(badFormula.error).toMatch(/divide by zero/i);

    const negative = resolveAmountOnBlurOrDone('20-50');
    expect(negative.nextValue).toBe('20-50');
    expect(negative.error).toMatch(/greater than/i);

    const syntaxErr = resolveAmountOnBlurOrDone('(20+30');
    expect(syntaxErr.nextValue).toBe('(20+30');
    expect(syntaxErr.error).toBeTruthy();
  });

  it('detects formulas for live preview and inserts mobile toolbar tokens at caret', () => {
    expect(isFormulaExpression('125.50')).toBe(false);
    expect(isFormulaExpression('20+30')).toBe(true);
    expect(isFormulaExpression('20×3')).toBe(true);
    expect(isFormulaExpression('(10)')).toBe(true);

    expect(insertCalculatorToken('2030', '+', 2, 2)).toEqual({ value: '20+30', caret: 3 });
    expect(insertCalculatorToken('20+30', '×', null, null)).toEqual({ value: '20+30×', caret: 6 });
    expect(insertCalculatorToken('20+99', '÷', 3, 5)).toEqual({ value: '20+÷', caret: 4 });
  });

  it('keeps direct-Save evaluation accurate, leaves divide-by-zero intact without saving, and never uses eval or new Function', () => {
    // Incomplete trailing operator inserted by toolbar is NOT valid yet (and stays raw on blur)
    const afterTap = insertCalculatorToken('20', '+', 2, 2);
    expect(afterTap).toEqual({ value: '20+', caret: 3 });
    expect(resolveAmountOnBlurOrDone(afterTap.value).nextValue).toBe('20+');

    // Direct Save evaluates latest formula without needing prior blur
    const directSave = evaluateAmountExpression('20+30*2');
    expect(directSave).toEqual({ ok: true, value: 80, formatted: '80.00' });

    // Divide-by-zero stays verbatim in input with localized error (no save)
    const divZeroBlur = resolveAmountOnBlurOrDone('250/0', 'hi');
    expect(divZeroBlur.nextValue).toBe('250/0');
    expect(divZeroBlur.error).toContain('शून्य');
    const divZeroSave = evaluateAmountExpression('250÷0', 'hg');
    expect(divZeroSave.ok).toBe(false);
    if (!divZeroSave.ok) {
      expect(divZeroSave.errorCode).toBe('divide_by_zero');
      expect(divZeroSave.error).toContain('0');
    }

    // Security check: parser and input component never use eval or new Function
    const parserSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/amountCalculator.ts'),
      'utf8',
    );
    const inputSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/expenses/AmountCalculatorInput.tsx'),
      'utf8',
    );
    expect(parserSrc).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
    expect(inputSrc).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
  });

  it('prefills and preserves exact saved amounts when editing (₹240 and ₹1,23,456.78)', () => {
    expect(formatInitialExpenseAmount(240)).toBe('240');
    expect(formatInitialExpenseAmount(123456.78)).toBe('123456.78');
    expect(formatInitialExpenseAmount(123456.7)).toBe('123456.70');
    expect(formatInitialExpenseAmount(0)).toBe('');
    expect(formatInitialExpenseAmount(NaN)).toBe('');
    expect(formatInitialExpenseAmount(null)).toBe('');

    expect(evaluateAmountExpression(formatInitialExpenseAmount(240))).toEqual({
      ok: true,
      value: 240,
      formatted: '240.00',
    });
    expect(evaluateAmountExpression(formatInitialExpenseAmount(123456.78))).toEqual({
      ok: true,
      value: 123456.78,
      formatted: '123456.78',
    });
    expect(evaluateAmountExpression('1,23,456.78')).toEqual({
      ok: true,
      value: 123456.78,
      formatted: '123456.78',
    });

    expect(isAmountValueEqual('240', 240)).toBe(true);
    expect(isAmountValueEqual('240.00', 240)).toBe(true);
    expect(isAmountValueEqual('123456.78', 123456.78)).toBe(true);
    expect(isAmountValueEqual('1,23,456.78', 123456.78)).toBe(true);
    expect(isAmountValueEqual('241', 240)).toBe(false);
    expect(isAmountValueEqual('', 240)).toBe(false);

    // Regression guard: QuickExpenseForm must synchronously initialize amount & rawAmountRef
    // from editingExpense, and AmountCalculatorInput must ignore stale empty blur events.
    const formSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/expenses/QuickExpenseForm.tsx'),
      'utf8',
    );
    const inputSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/expenses/AmountCalculatorInput.tsx'),
      'utf8',
    );
    expect(formSrc).toContain('formatInitialExpenseAmount(editingExpense.amount)');
    expect(formSrc).toMatch(/useRef\(initialAmount\)/);
    expect(formSrc).toMatch(/useState\(initialAmount\)/);
    expect(inputSrc).toMatch(/if\s*\(!raw\.trim\(\)\s*&&\s*\(rawValueRef\?\.current\.trim\(\)\s*\|\|\s*value\.trim\(\)\)\)/);
  });
});
