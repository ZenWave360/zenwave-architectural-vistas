import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export type HostTheme = 'light' | 'dark';

/** The theme of the host: the class VS Code gives to `body`, or the preference of the system. */
export function detectTheme(): HostTheme {
  const { classList } = document.body;
  // VS Code gives a light high contrast theme the class of the dark one too.
  if (classList.contains('vscode-light') || classList.contains('vscode-high-contrast-light')) return 'light';
  if (classList.contains('vscode-dark') || classList.contains('vscode-high-contrast')) return 'dark';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useTheme(): HostTheme {
  const [theme, setTheme] = useState(detectTheme);
  useEffect(() => {
    const update = () => setTheme(detectTheme());
    const observer = new MutationObserver(update);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const system = window.matchMedia?.('(prefers-color-scheme: dark)');
    system?.addEventListener('change', update);
    return () => {
      observer.disconnect();
      system?.removeEventListener('change', update);
    };
  }, []);
  return theme;
}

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
