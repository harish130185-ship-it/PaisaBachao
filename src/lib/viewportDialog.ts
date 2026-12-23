export interface DialogViewportBounds {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface RawVisualViewport {
  width: number;
  height: number;
  offsetTop?: number;
  offsetLeft?: number;
}

export interface AnchoredMenuRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface AnchoredMenuPosition {
  top: number;
  left: number;
  maxHeight: number;
  placement: 'above' | 'below';
}

/**
 * Computes the visible viewport rectangle in CSS pixels, accounting for software keyboard
 * shrinking and visualViewport panning (e.g., Android Chrome default resizes-visual mode).
 */
export function computeVisibleViewportBounds(params: {
  visualViewport?: RawVisualViewport | null;
  innerWidth: number;
  innerHeight: number;
}): DialogViewportBounds {
  const { visualViewport, innerWidth, innerHeight } = params;
  const fallbackW = Number.isFinite(innerWidth) && innerWidth > 0 ? Math.round(innerWidth) : 360;
  const fallbackH = Number.isFinite(innerHeight) && innerHeight > 0 ? Math.round(innerHeight) : 640;

  if (!visualViewport) {
    return { top: 0, left: 0, width: fallbackW, height: fallbackH };
  }

  const width =
    Number.isFinite(visualViewport.width) && visualViewport.width > 0
      ? Math.round(visualViewport.width)
      : fallbackW;
  const height =
    Number.isFinite(visualViewport.height) && visualViewport.height > 0
      ? Math.round(visualViewport.height)
      : fallbackH;
  const top =
    typeof visualViewport.offsetTop === 'number' && Number.isFinite(visualViewport.offsetTop)
      ? Math.max(0, Math.round(visualViewport.offsetTop))
      : 0;
  const left =
    typeof visualViewport.offsetLeft === 'number' && Number.isFinite(visualViewport.offsetLeft)
      ? Math.max(0, Math.round(visualViewport.offsetLeft))
      : 0;

  return { top, left, width, height };
}

/**
 * Computes a dialog max-height that stays strictly inside the visible viewport height,
 * even on short landscape screens with the software keyboard open.
 */
export function computeDialogMaxHeight(boundsHeight: number, verticalMargin = 8): number {
  if (!Number.isFinite(boundsHeight) || boundsHeight <= 0) return 320;
  const margin = Math.max(0, verticalMargin);
  return Math.max(120, Math.floor(boundsHeight - margin));
}

/**
 * Computes the minimal scrollTop delta needed to reveal a focused field inside a
 * scrollable dialog body without scrolling the outer document window.
 */
export function computeScrollDeltaToRevealField(params: {
  containerTop: number;
  containerBottom: number;
  fieldTop: number;
  fieldBottom: number;
  padding?: number;
}): number {
  const { containerTop, containerBottom, fieldTop, fieldBottom, padding = 16 } = params;
  if (containerBottom <= containerTop) return 0;

  const usableHeight = containerBottom - containerTop;
  const safePad = Math.min(padding, Math.max(4, Math.floor(usableHeight * 0.15)));
  const safeTop = containerTop + safePad;
  const safeBottom = containerBottom - safePad;

  if (fieldTop < safeTop) {
    return Math.round(fieldTop - safeTop);
  }
  if (fieldBottom > safeBottom) {
    // Never push the top of a tall field above safeTop
    const maxDown = Math.max(0, fieldTop - safeTop);
    return Math.round(Math.min(fieldBottom - safeBottom, maxDown));
  }
  return 0;
}

/**
 * Positions a compact anchored menu immediately above a bottom trigger (e.g., floating +)
 * or just below a top trigger (e.g., header +), clamped strictly within the viewport.
 */
export function computeAnchoredMenuPosition(params: {
  anchorRect: AnchoredMenuRect;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  preferredPlacement: 'above' | 'below';
  gap?: number;
  margin?: number;
}): AnchoredMenuPosition {
  const {
    anchorRect,
    menuWidth,
    menuHeight,
    viewportWidth,
    viewportHeight,
    preferredPlacement,
    gap = 8,
    margin = 8,
  } = params;

  const maxAllowedH = Math.max(120, Math.floor(viewportHeight - margin * 2));
  const effectiveW = Math.min(Math.max(160, Math.ceil(menuWidth)), Math.max(160, viewportWidth - margin * 2));
  const effectiveH = Math.min(Math.max(44, Math.ceil(menuHeight)), maxAllowedH);

  const spaceAbove = Math.max(0, Math.floor(anchorRect.top - gap - margin));
  const spaceBelow = Math.max(0, Math.floor(viewportHeight - anchorRect.bottom - gap - margin));

  let placement: 'above' | 'below' = preferredPlacement;
  if (preferredPlacement === 'above' && spaceAbove < effectiveH && spaceBelow > spaceAbove) {
    placement = 'below';
  } else if (preferredPlacement === 'below' && spaceBelow < effectiveH && spaceAbove > spaceBelow) {
    placement = 'above';
  }

  const maxHeight =
    placement === 'above'
      ? Math.max(120, Math.min(maxAllowedH, spaceAbove || maxAllowedH))
      : Math.max(120, Math.min(maxAllowedH, spaceBelow || maxAllowedH));
  const renderedH = Math.min(effectiveH, maxHeight);

  const rawTop =
    placement === 'above'
      ? anchorRect.top - gap - renderedH
      : anchorRect.bottom + gap;
  const maxTop = Math.max(margin, viewportHeight - margin - renderedH);
  const top = Math.min(maxTop, Math.max(margin, Math.round(rawTop)));

  const rawLeft = anchorRect.right - effectiveW;
  const maxLeft = Math.max(margin, viewportWidth - margin - effectiveW);
  const left = Math.min(maxLeft, Math.max(margin, Math.round(rawLeft)));

  return { top, left, maxHeight, placement };
}

/**
 * Scrolls only the provided dialog scroll container so the focused field stays visible
 * above the keyboard. Never calls Element.scrollIntoView() on the outer document window.
 */
export function revealFieldInScrollContainer(
  container: HTMLElement | null,
  field: HTMLElement | null,
  padding = 20,
): void {
  if (!container || !field || !container.contains(field)) return;
  const cr = container.getBoundingClientRect();
  // Prefer wrapping field container when compact so its label stays visible too
  const target = field.closest('label') ?? field;
  const fr = target.getBoundingClientRect();
  const fieldTop = Math.min(fr.top, field.getBoundingClientRect().top);
  const fieldBottom = Math.max(fr.bottom, field.getBoundingClientRect().bottom);
  const delta = computeScrollDeltaToRevealField({
    containerTop: cr.top,
    containerBottom: cr.bottom,
    fieldTop,
    fieldBottom,
    padding,
  });
  if (delta !== 0) {
    container.scrollTop += delta;
  }
}
