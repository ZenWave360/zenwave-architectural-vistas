/* Where does this come from? (spec:flows/navigation-map#nav-r10) The small buttons to the ZDL and to the event models. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Place } from './types.ts';
import { placeName } from './words.ts';

export type Origin = 'model' | 'zdl';

/** Another place, and what is there when the places are of several things. */
export interface Source {
  place: Place;
  what?: string;
}

export const ORIGIN_NAMES: Record<Origin, string> = { model: 'Event model', zdl: 'ZDL' };

/** The steps of an event model along its lanes, from a screen to an event, and the hexagon with the wave of the ZDL files. Told apart by their shape. */
export function OriginIcon({ origin }: { origin: Origin }) {
  return (
    <svg className="nm-icon" data-origin={origin} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      {origin === 'model'
        ? <><path d="M0 1h5v4H0zM5 6h6v4H5zM11 11h5v4h-5z" fill="currentColor" /><path d="M5 3.5h3.5V6M11 8.5h2.5V11" fill="none" stroke="currentColor" /></>
        : <path d="M.2 8 4.1 1.2h7.8l3.4 5.9c-1.3 2.3-2.4 3.5-3.4 3.5-2.5 0-2.7-5.4-6.3-5.4C3.4 5.2 1.8 6.6.5 8.5zM2.1 11.3c1.1-1.9 1.9-3.85 3.8-3.85 2.4 0 3.1 4.45 5.9 4.45 1.6 0 2.8-1.7 3.9-4.2l.1.3-3.9 6.7H4.1z" fill="currentColor" />}
    </svg>
  );
}

const keyOf = ({ place }: Source) => `${place.file} ${place.line} ${place.column}`;
const unique = (sources: Source[]) => [...new Map(sources.map((source) => [keyOf(source), source])).values()];

export interface SourceButtonsProps {
  /** What they are the sources of. */
  title: string;
  model?: Source[];
  zdl?: Source[];
  onOpen(place: Place): void;
}

/** One button for each origin that has a place. */
export function SourceButtons({ title, model = [], zdl = [], onOpen }: SourceButtonsProps) {
  const all = ([['model', unique(model)], ['zdl', unique(zdl)]] as const).filter(([, sources]) => sources.length > 0);
  if (all.length === 0) return null;
  return <span className="nm-sources">{all.map(([origin, sources]) => <SourceButton key={origin} origin={origin} title={title} sources={sources} onOpen={onOpen} />)}</span>;
}

function SourceButton({ origin, title, sources, onOpen }: { origin: Origin; title: string; sources: Source[]; onOpen(place: Place): void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const isMenu = sources.length > 1;
  const places = sources.map(({ place }) => placeName(place)).join(', ');
  const close = (returnsFocus: boolean) => {
    setOpen(false);
    if (returnsFocus) button.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={button} type="button" className="nm-source" data-origin={origin} aria-label={`Open the ${origin === 'zdl' ? 'ZDL' : 'event model'} of ${title}, ${places}`} title={`${ORIGIN_NAMES[origin]}: ${places}`}
        aria-haspopup={isMenu ? 'menu' : undefined} aria-expanded={isMenu ? isOpen : undefined} onClick={() => (isMenu ? setOpen(!isOpen) : onOpen(sources[0]!.place))}
      >
        <OriginIcon origin={origin} />
      </button>
      {isMenu && isOpen && <SourceMenu button={button.current!} label={`${ORIGIN_NAMES[origin]} of ${title}`} sources={sources} onOpen={onOpen} onClose={close} />}
    </>
  );
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** The places to choose from. It is out of the map, which would make it larger and smaller and cut it. */
function SourceMenu({ button, label, sources, onOpen, onClose }: { button: HTMLElement; label: string; sources: Source[]; onOpen(place: Place): void; onClose(returnsFocus: boolean): void }) {
  const menu = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    const { style, offsetWidth, offsetHeight } = menu.current!;
    const at = button.getBoundingClientRect();
    const below = at.bottom + 4;
    style.left = `${Math.max(4, Math.min(at.left, window.innerWidth - offsetWidth - 4))}px`;
    style.top = `${Math.max(4, below + offsetHeight > window.innerHeight - 4 ? at.top - offsetHeight - 4 : below)}px`;
    menu.current!.querySelector('button')?.focus({ preventScroll: true });
  }, [button]);
  useEffect(() => {
    // What the map does with the pointer goes on: a click out of the menu only closes it on its way.
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && (menu.current?.contains(event.target) || button.contains(event.target))) return;
      latest.current(false);
    };
    const onAway = () => latest.current(false);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('wheel', onOutside, true);
    window.addEventListener('resize', onAway);
    window.addEventListener('blur', onAway);
    return () => {
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('wheel', onOutside, true);
      window.removeEventListener('resize', onAway);
      window.removeEventListener('blur', onAway);
    };
  }, [button]);
  const onKeyDown = (event: KeyboardEvent) => {
    // Its keys are not those of the map: Escape here does not go to the whole of it.
    event.stopPropagation();
    const items = [...menu.current!.querySelectorAll('button')];
    const now = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = (index: number) => items[(index + items.length) % items.length]!.focus();
    if (event.key === 'Escape' || event.key === 'Tab') onClose(true);
    else if (event.key === 'ArrowDown') go(now + 1);
    else if (event.key === 'ArrowUp') go(now - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(-1);
    else return;
    event.preventDefault();
  };
  return createPortal(
    <div ref={menu} className="nm-menu" role="menu" aria-label={label} onKeyDown={onKeyDown} onPointerDown={stop} onClick={stop} onFocus={stop}>
      {sources.map((source) => (
        <button key={keyOf(source)} type="button" role="menuitem" tabIndex={-1} title={source.place.file} onClick={() => { onClose(true); onOpen(source.place); }}>
          {source.what && <span className="nm-what">{source.what}</span>}{placeName(source.place)}
        </button>
      ))}
    </div>,
    button.closest('.nm-page')!,
  );
}
