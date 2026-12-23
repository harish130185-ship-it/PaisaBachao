import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeAnchoredMenuPosition,
  computeDialogMaxHeight,
  computeScrollDeltaToRevealField,
  computeVisibleViewportBounds,
} from '@/lib/viewportDialog';

describe('viewportDialog positioning & focus helpers', () => {
  it('tracks visible viewport when software keyboard shrinks visualViewport without resizing layout viewport', () => {
    const kbdBounds = computeVisibleViewportBounds({
      visualViewport: { width: 390, height: 430, offsetTop: 0, offsetLeft: 0 },
      innerWidth: 390,
      innerHeight: 844,
    });
    expect(kbdBounds).toEqual({ top: 0, left: 0, width: 390, height: 430 });

    const pannedBounds = computeVisibleViewportBounds({
      visualViewport: { width: 360, height: 390, offsetTop: 58, offsetLeft: 0 },
      innerWidth: 360,
      innerHeight: 740,
    });
    expect(pannedBounds).toEqual({ top: 58, left: 0, width: 360, height: 390 });

    const fallbackBounds = computeVisibleViewportBounds({
      visualViewport: null,
      innerWidth: 320,
      innerHeight: 640,
    });
    expect(fallbackBounds).toEqual({ top: 0, left: 0, width: 320, height: 640 });
  });

  it('keeps dialog max-height inside visible height even on rotated short landscape keyboards', () => {
    expect(computeDialogMaxHeight(430, 8)).toBe(422);
    expect(computeDialogMaxHeight(220, 8)).toBe(212);
    expect(computeDialogMaxHeight(180, 8)).toBe(172);
    expect(computeDialogMaxHeight(80, 8)).toBe(120);
  });

  it('computes scroll delta strictly inside the dialog scroll body to reveal focused fields', () => {
    expect(
      computeScrollDeltaToRevealField({
        containerTop: 60,
        containerBottom: 360,
        fieldTop: 120,
        fieldBottom: 170,
        padding: 16,
      }),
    ).toBe(0);

    // Description field partially below visible scroll body
    expect(
      computeScrollDeltaToRevealField({
        containerTop: 60,
        containerBottom: 360,
        fieldTop: 320,
        fieldBottom: 380,
        padding: 16,
      }),
    ).toBe(36);

    // Amount field scrolled above visible scroll body
    expect(
      computeScrollDeltaToRevealField({
        containerTop: 60,
        containerBottom: 360,
        fieldTop: 40,
        fieldBottom: 90,
        padding: 16,
      }),
    ).toBe(-36);
  });

  it('anchors desktop + menus immediately above FAB and just below header at 100% and 125% zoom', () => {
    // 100% zoom (1280x800): floating bottom-right +
    const fab100 = computeAnchoredMenuPosition({
      anchorRect: { top: 722, bottom: 774, left: 1002, right: 1093 },
      menuWidth: 240,
      menuHeight: 248,
      viewportWidth: 1280,
      viewportHeight: 800,
      preferredPlacement: 'above',
    });
    expect(fab100.placement).toBe('above');
    expect(fab100.top + 248).toBe(714);
    expect(fab100.left).toBe(853);
    expect(fab100.left).toBeGreaterThanOrEqual(8);
    expect(fab100.left + 240).toBeLessThanOrEqual(1272);

    // 125% zoom (1024x640): header +
    const hdr125 = computeAnchoredMenuPosition({
      anchorRect: { top: 8, bottom: 56, left: 586, right: 654 },
      menuWidth: 240,
      menuHeight: 248,
      viewportWidth: 1024,
      viewportHeight: 640,
      preferredPlacement: 'below',
    });
    expect(hdr125.placement).toBe('below');
    expect(hdr125.top).toBe(64);
    expect(hdr125.left).toBe(414);
    expect(hdr125.top + 248).toBeLessThanOrEqual(632);

    // Clamps horizontally near left edge and flips when bottom space is insufficient
    const flipped = computeAnchoredMenuPosition({
      anchorRect: { top: 560, bottom: 608, left: 12, right: 80 },
      menuWidth: 240,
      menuHeight: 248,
      viewportWidth: 1024,
      viewportHeight: 620,
      preferredPlacement: 'below',
    });
    expect(flipped.placement).toBe('above');
    expect(flipped.left).toBe(8);
    expect(flipped.top).toBe(304);
  });

  it('guards mobile Add Expense focus, visualViewport binding, pinned Save, and desktop anchored menus', () => {
    const sheetSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/expenses/QuickExpenseSheet.tsx'),
      'utf8',
    );
    const expensesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/app/ExpensesPage.tsx'),
      'utf8',
    );
    const shellSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/layout/AppShell.tsx'),
      'utf8',
    );

    const hookSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/common/useAccessibleDialog.ts'),
      'utf8',
    );
    expect(hookSrc).toContain('margin: 0');
    expect(sheetSrc).toContain('focusContainerFirst: true');
    expect(sheetSrc).toContain('style={backdropStyle}');
    expect(sheetSrc).toContain('revealFieldInScrollContainer');
    expect(sheetSrc).not.toMatch(/initialFocusRef:\s*initialMode\s*===\s*'nl'/);

    expect(expensesSrc).toContain('style={formBackdropStyle}');
    expect(expensesSrc).toContain('initialFocusRef: editingExpense ? formAmountInputRef : formHeadingRef');
    expect(expensesSrc).toContain('autoFocusAmount={Boolean(editingExpense)}');
    expect(expensesSrc).toContain('pinFooter');

    const reportsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/app/ReportsPage.tsx'),
      'utf8',
    );
    expect(reportsSrc).toContain('backdropStyle: formBackdropStyle');
    expect(reportsSrc).toContain('style={formBackdropStyle}');
    expect(reportsSrc).toContain('focusContainerFirst: true');
    expect(reportsSrc).not.toContain('initialFocusRef: formAmountInputRef');
    expect(reportsSrc).toContain('flex min-h-0 flex-1 flex-col overflow-hidden');
    expect(reportsSrc).toContain('autoFocusAmount={false}');
    expect(reportsSrc).toContain('pinFooter');
    expect(reportsSrc).not.toMatch(/\bautoFocusAmount\s*\r?\n/);

    expect(shellSrc).toContain("preferredPlacement: addMenuAnchor === 'fab' ? 'above' : 'below'");
    expect(shellSrc).toContain("role=\"menu\"");
    expect(shellSrc).toContain("e.key === 'Escape'");
    expect(shellSrc).toContain('addExpenseAction');
    expect(shellSrc).toContain('addIncomeAction');
    expect(shellSrc).toContain('scanBillShortcut');
    expect(shellSrc).toContain('addGroceryItemAction');
    expect(shellSrc).toContain('transferGoalAction');
  });
});
