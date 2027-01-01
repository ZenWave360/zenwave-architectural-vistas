/* Where does this come from? (spec:flows/navigation-map#nav-r19) The small buttons to the diagram, to the ZDL and to the event models. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import type { DiagramTarget, Place } from './types.ts';
import { placeName } from './words.ts';

export type Origin = 'model' | 'zdl';

/** Another place, and what is there when the places are of several things. */
export interface Source {
  place: Place;
  what?: string;
}

export const ORIGIN_NAMES: Record<Origin, string> = { model: 'Event model', zdl: 'ZDL' };

/** A diagram, and what it is of when there are several. */
export interface Drawn {
  target: DiagramTarget;
  what: string;
}

/** Opens a diagram beside the page. None when the host cannot. */
export type OpenDiagram = ((target: DiagramTarget) => void) | undefined;

/** Two classes and their relation. */
export const DiagramIcon = () => (
  <svg className="nm-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M1.5 1.5h7v6h-7zM1.5 3.8h7M8.5 9.5h6v5h-6zM8.5 11.5h6M5 7.5V12h3.5" />
  </svg>
);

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

/** One of the places of a button: one press when it is alone, and else one line of its menu. */
interface Choice {
  key: string;
  what?: string;
  name: string;
  title: string;
  choose(): void;
}

export interface SourceButtonsProps {
  /** What they are the sources of. */
  title: string;
  model?: Source[];
  zdl?: Source[];
  diagrams?: Drawn[];
  onOpen(place: Place): void;
  onDiagram?: OpenDiagram;
}

/** One button for each origin that has a place, and one for the diagram when the host opens it. */
export function SourceButtons({ title, model = [], zdl = [], diagrams = [], onOpen, onDiagram }: SourceButtonsProps) {
  const places = (sources: Source[]): Choice[] => sources.map(({ place, what }) => ({ key: `${place.file} ${place.line} ${place.column}`, what, name: placeName(place), title: place.file, choose: () => onOpen(place) }));
  const drawn: Choice[] = onDiagram ? diagrams.map(({ target, what }) => ({ key: `${target.file} ${target.kind} ${target.name}`, name: target.name, title: what, choose: () => onDiagram(target) })) : [];
  const all = ([['diagram', drawn], ['model', places(model)], ['zdl', places(zdl)]] as [Origin | 'diagram', Choice[]][])
    .map(([origin, choices]) => [origin, [...new Map(choices.map((choice) => [choice.key, choice])).values()]] as [Origin | 'diagram', Choice[]]).filter(([, choices]) => choices.length > 0);
  if (all.length === 0) return null;
  return <span className="nm-sources" data-count={all.length}>{all.map(([origin, choices]) => <SourceButton key={origin} origin={origin} title={title} choices={choices} />)}</span>;
}

function SourceButton({ origin, title, choices }: { origin: Origin | 'diagram'; title: string; choices: Choice[] }) {
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const isMenu = choices.length > 1;
  const names = choices.map(({ name }) => name).join(', ');
  const isDiagram = origin === 'diagram';
  const kind = isDiagram ? 'Diagram' : ORIGIN_NAMES[origin];
  const close = (returnsFocus: boolean) => {
    setOpen(false);
    if (returnsFocus) button.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={button} type="button" className="nm-source" data-origin={origin} aria-label={isDiagram ? `Open the diagram of ${title} to the side, ${names}` : `Open the ${origin === 'zdl' ? 'ZDL' : 'event model'} of ${title}, ${names}`} title={`${isDiagram ? 'Diagram, to the side' : kind}: ${names}`}
        aria-haspopup={isMenu ? 'menu' : undefined} aria-expanded={isMenu ? isOpen : undefined} onClick={() => (isMenu ? setOpen(!isOpen) : choices[0]!.choose())}
      >
        {isDiagram ? <DiagramIcon /> : <OriginIcon origin={origin} />}
      </button>
      {isMenu && isOpen && <SourceMenu button={button.current!} label={`${kind} of ${title}`} choices={choices} onClose={close} />}
    </>
  );
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** The places to choose from. It is out of what scrolls, which would cut it. */
function SourceMenu({ button, label, choices, onClose }: { button: HTMLElement; label: string; choices: Choice[]; onClose(returnsFocus: boolean): void }) {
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
    // Its keys are not those of the overlay: Escape here does not close it.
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
      {choices.map(({ key, what, name, title, choose }) => (
        <button key={key} type="button" role="menuitem" tabIndex={-1} title={title} onClick={() => { onClose(true); choose(); }}>
          {what && <span className="nm-what">{what}</span>}{name}
        </button>
      ))}
    </div>,
    // Out of a modal dialog it could not be pressed.
    button.closest('dialog, .nm-page')!,
  );
}
