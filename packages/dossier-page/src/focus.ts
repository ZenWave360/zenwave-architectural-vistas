import { useLayoutEffect, type RefObject } from 'react';

/**
 * Keeps the keyboard in the page: when a render takes away the element that has the focus, `next` gives the one that gets it. The browser
 * would leave it on the body. A focus the user moved, also to nothing, is left alone.
 */
export function useKeptFocus(container: RefObject<HTMLElement>, next: () => HTMLElement | null | undefined): void {
  // Read while rendering, before the change: the element is not there after it, and not every browser says it lost the focus.
  const focused = document.activeElement;
  const inside = focused !== null && focused !== document.body && container.current?.contains(focused);
  useLayoutEffect(() => {
    if (inside && !focused.isConnected && (document.activeElement === document.body || !document.activeElement)) next()?.focus({ preventScroll: true });
  });
}
