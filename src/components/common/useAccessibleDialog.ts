import { useEffect, useRef, useState, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.offsetParent !== null,
  );
}

interface UseAccessibleDialogOptions {
  open: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
}

/**
 * Accessible dialog / mobile bottom-sheet controller:
 * - Moves focus inside when opened (to initialFocusRef or first focusable element).
 * - Traps Tab / Shift+Tab focus strictly inside the dialog.
 * - Closes on Escape without leaking the keypress to parent handlers.
 * - Restores focus to the trigger button when closed.
 * - Locks background scrolling and tracks visualViewport height so fields, Close,
 *   Cancel, and Save remain reachable when a mobile software keyboard opens.
 */
export function useAccessibleDialog({
  open,
  dialogRef,
  initialFocusRef,
  returnFocusRef,
  onClose,
}: UseAccessibleDialogOptions): { maxHeightPx: number | null } {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const fallbackReturnRef = useRef<HTMLElement | null>(null);
  const [maxHeightPx, setMaxHeightPx] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;

    const activeBefore =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    fallbackReturnRef.current = activeBefore;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const updateViewportHeight = () => {
      const vv = window.visualViewport;
      const available = vv ? vv.height : window.innerHeight;
      if (Number.isFinite(available) && available > 0) {
        setMaxHeightPx(Math.max(240, Math.floor(available - 16)));
      }
    };
    updateViewportHeight();
    window.addEventListener('resize', updateViewportHeight);
    window.visualViewport?.addEventListener('resize', updateViewportHeight);
    window.visualViewport?.addEventListener('scroll', updateViewportHeight);

    const focusTimer = requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      const target =
        initialFocusRef?.current ??
        getFocusableElements(container)[0] ??
        container;
      target.focus({ preventScroll: true });
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const container = dialogRef.current;
      if (!container) return;
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement as HTMLElement | null;

      if (!current || !container.contains(current)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && current === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', updateViewportHeight);
      window.visualViewport?.removeEventListener('resize', updateViewportHeight);
      window.visualViewport?.removeEventListener('scroll', updateViewportHeight);
      document.body.style.overflow = prevOverflow;
      setMaxHeightPx(null);

      const returnTarget = returnFocusRef?.current ?? fallbackReturnRef.current;
      if (returnTarget && returnTarget.isConnected) {
        requestAnimationFrame(() => {
          returnTarget.focus({ preventScroll: true });
        });
      }
    };
  }, [open, dialogRef, initialFocusRef, returnFocusRef]);

  return { maxHeightPx };
}
