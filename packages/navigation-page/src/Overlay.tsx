/* A screen that opens over the map, and is walked there (spec:flows/navigation-map#nav-r19). */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useKeptFocus } from '@zenwave360/vistas-webview-bridge/react';
import { noteOf } from './behind.ts';
import { SHEET_TITLE, SheetOf, type SheetActions } from './Sheet.tsx';
import type { Graph } from './types.ts';

export interface OverlayProps {
  graph: Graph;
  /** What was walked since it was opened: the last one is what is seen. Never empty. */
  trail: string[];
  titles: ReadonlyMap<string, string>;
  /** The most of the trail that is written. The rest is behind Back. */
  crumbs: number;
  /** What the last button did, when it goes to no other card. */
  said: string;
  /** An error of the host: with the map out of reach, it is here. */
  error: ReactNode;
  actions: SheetActions;
  /** With a tour beside it: what is out of it still works, and it does not take the keyboard. */
  isBeside: boolean;
  onBack(): void;
  onBackTo(index: number): void;
  onClose(): void;
}

export function Overlay({ graph, trail, titles, crumbs, said, error, actions, isBeside, onBack, onBackTo, onClose }: OverlayProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const current = trail.at(-1)!;
  const heading = () => sheet.current?.querySelector<HTMLElement>(`#${SHEET_TITLE}`);

  // Everything out of a modal dialog is inert: the browser does it.
  useLayoutEffect(() => {
    if (isBeside) dialog.current!.setAttribute('open', '');
    else dialog.current!.showModal();
  }, [isBeside]);
  // Another card is read from its title.
  useLayoutEffect(() => {
    sheet.current!.scrollTop = 0;
    if (!isBeside || dialog.current!.contains(document.activeElement)) heading()?.focus({ preventScroll: true });
  }, [current, isBeside]);
  useKeptFocus(dialog, heading);

  /** The press and the release are out of the box. With a menu open, the click only closes the menu. */
  const isOutside = useRef(false);
  useEffect(() => {
    // Before the menu, which goes away with the press.
    const onPress = (event: PointerEvent) => { isOutside.current = event.button === 0 && event.target === dialog.current && !dialog.current!.querySelector('.nm-menu'); };
    const onRelease = (event: PointerEvent) => { if (event.target !== dialog.current) isOutside.current = false; };
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('pointerup', onRelease, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('pointerup', onRelease, true);
    };
  }, []);
  const onClick = (event: MouseEvent) => { if (event.target === dialog.current && isOutside.current) onClose(); };

  const onKeyDown = (event: KeyboardEvent) => {
    // They are not keys of the map.
    event.stopPropagation();
    if (event.key === 'Tab') {
      if (isBeside) return;
      // Round and round: without this the focus goes on to the window around.
      const stops = [...dialog.current!.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')];
      const [first, last] = [stops[0], stops.at(-1)];
      const now = document.activeElement;
      const next = event.shiftKey && now === first ? last : !event.shiftKey && now === last ? first : undefined;
      if (!next) return;
      next.focus();
    } else if (event.key === 'Escape') onClose();
    else if ((event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey) || (event.key === 'ArrowLeft' && event.altKey)) onBack();
    else return;
    event.preventDefault();
  };

  const hidden = Math.max(0, trail.length - crumbs);
  return (
    <dialog ref={dialog} className="nm-overlay" aria-modal={!isBeside} data-beside={isBeside || undefined} aria-labelledby={SHEET_TITLE} onClick={onClick} onKeyDown={onKeyDown} onCancel={(event) => { event.preventDefault(); onClose(); }} onClose={onClose}>
      <div className="nm-over" data-wide={noteOf(current) !== undefined || undefined}>
        <div className="nm-walk">
          <button type="button" className="nm-tool" title={trail.length > 1 ? 'Back (Backspace)' : 'Back to the map (Backspace)'} onClick={onBack}>Back</button>
          <nav className="nm-crumbs" aria-label="What was walked">
            <ol>
              {hidden > 0 && <li aria-hidden="true">…</li>}
              {trail.slice(hidden).map((id, index) => {
                const at = hidden + index;
                return <li key={`${at} ${id}`}><button type="button" className="nm-link" aria-current={at === trail.length - 1 ? 'step' : undefined} title={titles.get(id)} onClick={() => onBackTo(at)}>{titles.get(id)}</button></li>;
              })}
            </ol>
          </nav>
          <button type="button" className="nm-tool nm-close" aria-label="Close" title="Close (Esc)" onClick={onClose}><span aria-hidden="true">✕</span></button>
        </div>
        {error}
        <p className="nm-said" role="status">{said}</p>
        <div ref={sheet} className="nm-scroll"><SheetOf key={current} id={current} graph={graph} actions={actions} /></div>
      </div>
    </dialog>
  );
}
