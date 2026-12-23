import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import {
  computeDialogMaxHeight,
  computeVisibleViewportBounds,
  type DialogViewportBounds,
} from '@/lib/viewportDialog';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// Global LIFO stack so Escape and Back button ALWAYS close only the topmost open sheet/dialog
const openDialogStack: symbol[] = [];
let dialogHistorySeq = 0;
let pendingProgrammaticBacks = 0;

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
  /** When false, skips focusing any child element and focuses the container instead (e.g. Voice mic sheet). */
  focusContainerFirst?: boolean;
  onClose: () => void;
}

/**
 * Accessible dialog / mobile bottom-sheet controller:
 * - LIFO stack so Escape / browser Back closes ONLY the top open sheet.
 * - Moves focus inside when opened (to initialFocusRef, container, or first focusable element).
 * - Traps Tab / Shift+Tab focus strictly inside the topmost dialog.
 * - Restores focus to the launcher button when closed.
 * - Locks background scrolling and tracks visualViewport height for short/keyboard-open screens.
 */
export function useAccessibleDialog({
  open,
  dialogRef,
  initialFocusRef,
  returnFocusRef,
  focusContainerFirst = false,
  onClose,
}: UseAccessibleDialogOptions): {
  maxHeightPx: number | null;
  viewportBounds: DialogViewportBounds | null;
  backdropStyle: CSSProperties | undefined;
} {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const fallbackReturnRef = useRef<HTMLElement | null>(null);
  const [viewportBounds, setViewportBounds] = useState<DialogViewportBounds | null>(null);
  const [maxHeightPx, setMaxHeightPx] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;

    const dialogId = Symbol('pb-dialog');
    openDialogStack.push(dialogId);
    const isTop = () => openDialogStack[openDialogStack.length - 1] === dialogId;

    const activeBefore =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    fallbackReturnRef.current = activeBefore;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Push a lightweight history entry so mobile Back closes the top sheet instead of leaving the page
    let historyEntryPushed = false;
    let closedViaPopstate = false;
    const dialogHistoryKey = `pb-dlg-${++dialogHistorySeq}`;
    try {
      if (typeof window !== 'undefined' && window.history && typeof window.history.pushState === 'function') {
        const curState = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
        window.history.pushState({ ...curState, __pbDialogId: dialogHistoryKey }, '');
        historyEntryPushed = true;
      }
    } catch {
      historyEntryPushed = false;
    }

    const handlePopState = () => {
      // Ignore asynchronous popstate events triggered by our own programmatic history.back() cleanup
      if (pendingProgrammaticBacks > 0) {
        pendingProgrammaticBacks -= 1;
        return;
      }
      if (!isTop()) return;
      closedViaPopstate = true;
      onCloseRef.current();
    };

    if (historyEntryPushed) {
      window.addEventListener('popstate', handlePopState);
    }

    let orientationTimer: number | null = null;
    const updateViewportBounds = () => {
      const bounds = computeVisibleViewportBounds({
        visualViewport: window.visualViewport,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      });
      setViewportBounds(bounds);
      setMaxHeightPx(computeDialogMaxHeight(bounds.height, bounds.height < 520 ? 8 : 16));
    };
    const handleOrientationChange = () => {
      updateViewportBounds();
      if (orientationTimer !== null) window.clearTimeout(orientationTimer);
      orientationTimer = window.setTimeout(updateViewportBounds, 160);
    };
    updateViewportBounds();
    window.addEventListener('resize', updateViewportBounds);
    window.addEventListener('orientationchange', handleOrientationChange);
    window.visualViewport?.addEventListener('resize', updateViewportBounds);
    window.visualViewport?.addEventListener('scroll', updateViewportBounds);

    const focusTimer = requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      const target = focusContainerFirst
        ? container
        : (initialFocusRef?.current ?? getFocusableElements(container)[0] ?? container);
      target.focus({ preventScroll: true });
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isTop()) return;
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
      if (orientationTimer !== null) window.clearTimeout(orientationTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (historyEntryPushed) {
        window.removeEventListener('popstate', handlePopState);
      }
      window.removeEventListener('resize', updateViewportBounds);
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.visualViewport?.removeEventListener('resize', updateViewportBounds);
      window.visualViewport?.removeEventListener('scroll', updateViewportBounds);

      const idx = openDialogStack.indexOf(dialogId);
      if (idx !== -1) openDialogStack.splice(idx, 1);
      if (openDialogStack.length === 0) {
        document.body.style.overflow = prevOverflow;
      }
      setViewportBounds(null);
      setMaxHeightPx(null);

      // Clean up the pushed history entry only if it is still the active entry (never undo route navigation)
      if (historyEntryPushed && !closedViaPopstate) {
        try {
          if (
            window.history.state &&
            typeof window.history.state === 'object' &&
            (window.history.state as { __pbDialogId?: string }).__pbDialogId === dialogHistoryKey
          ) {
            pendingProgrammaticBacks += 1;
            window.history.back();
            window.setTimeout(() => {
              if (pendingProgrammaticBacks > 0) pendingProgrammaticBacks -= 1;
            }, 300);
          }
        } catch {
          pendingProgrammaticBacks = Math.max(0, pendingProgrammaticBacks - 1);
        }
      }

      const returnTarget = returnFocusRef?.current ?? fallbackReturnRef.current;
      if (returnTarget && returnTarget.isConnected) {
        requestAnimationFrame(() => {
          returnTarget.focus({ preventScroll: true });
        });
      }
    };
  }, [open, dialogRef, initialFocusRef, returnFocusRef, focusContainerFirst]);

  const backdropStyle: CSSProperties | undefined = viewportBounds
    ? {
        top: `${viewportBounds.top}px`,
        left: `${viewportBounds.left}px`,
        width: `${viewportBounds.width}px`,
        height: `${viewportBounds.height}px`,
        right: 'auto',
        bottom: 'auto',
        margin: 0,
      }
    : undefined;

  return { maxHeightPx, viewportBounds, backdropStyle };
}
