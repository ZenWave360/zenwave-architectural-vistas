/* A card of the map: what it is called, what kind of screen it is and where it leads (spec:flows/navigation-map#nav-r10). */
import { Fragment, memo, type CSSProperties } from 'react';
import { WORDS, type Archetype, type Block } from './archetype.ts';
import { Drawing } from './Drawing.tsx';
import { CARD } from './layout.ts';
import type { NoteKind } from './behind.ts';
import { DiagramIcon, type OpenDiagram } from './Sources.tsx';
import type { DiagramTarget } from './types.ts';
import { waysShown, type Way } from './ways.ts';
import { piecesOf } from './words.ts';

export function Name({ text }: { text: string }) {
  return <>{piecesOf(text).map((piece, index) => <Fragment key={index}>{index > 0 && <wbr />}{piece}</Fragment>)}</>;
}

/** The room of a title in a card: its width without borders nor padding. */
const TITLE_WIDTH = CARD.w - 36;
/** In px of the map. A word that needs less than this is broken instead. */
const SMALLEST_TITLE = 30;
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;

/** The size at which the longest word of a title is whole, which depends on the font of the machine. */
function fitOf(title: string): CSSProperties | undefined {
  pen ??= document.createElement('canvas').getContext('2d');
  if (!pen) return undefined;
  const { fontFamily } = getComputedStyle(document.body);
  const key = `${fontFamily}|${title}`;
  let width = widths.get(key);
  if (width === undefined) {
    pen.font = `600 100px ${fontFamily}`;
    width = Math.max(1, ...piecesOf(title).flatMap((piece) => piece.split(/\s+/)).map((word) => pen!.measureText(word).width));
    widths.set(key, width);
  }
  const size = Math.floor(TITLE_WIDTH / width * 100);
  return size < SMALLEST_TITLE ? undefined : { '--nm-fit': `${size}px` } as CSSProperties;
}

export const NOTE_WORDS: Record<NoteKind, string> = { command: 'Command', view: 'Read model', event: 'Event' };

/** What is said of an event that is published when its command does not end well (spec:flows/navigation-map#nav-r25). */
export const FAILURE = 'failure';

export interface NoteProps {
  noteKey: string;
  kind: NoteKind;
  /** As the model writes it: it is what one looks for in the code. */
  name: string;
  /** Its module or its service. */
  of: string | undefined;
  /** An event of a command that did not end well. */
  isFailure: boolean;
  diagram: DiagramTarget | undefined;
  onDiagram: OpenDiagram;
  isMarked: boolean;
  tabbable: boolean;
  x: number;
  y: number;
  w: number;
}

/** Something behind a screen (spec:flows/navigation-map#nav-r20). In the colours of Event Modeling, and with its word. */
export const NoteCard = memo(function NoteCard({ noteKey, kind, name, of, isFailure, diagram, onDiagram, isMarked, tabbable, x, y, w }: NoteProps) {
  return (
    <article className="nm-piece" data-id={noteKey} data-kind={kind} data-failure={isFailure || undefined} data-current={isMarked || undefined} role="group" aria-label={`${NOTE_WORDS[kind]}${isFailure ? ` ${FAILURE}` : ''}: ${name}`} aria-current={isMarked || undefined} tabIndex={tabbable ? 0 : -1} style={{ left: x, top: y, width: w }}>
      <p><b>{NOTE_WORDS[kind]}{isFailure && <> · {FAILURE}</>}</b>{of && <small>{of}</small>}</p>
      <h4 title={name}>{name}</h4>
      {diagram && onDiagram && <button type="button" className="nm-source" data-origin="diagram" aria-label={`Open the diagram of ${name} to the side`} title="Diagram, to the side" tabIndex={tabbable ? 0 : -1} onClick={() => onDiagram(diagram)}><DiagramIcon /></button>}
    </article>
  );
});

/** What a card has of the graph. It is made once for each graph, so a card is drawn again only when it is another one. */
export interface CardFacts {
  id: string;
  kind: 'screen' | 'form' | 'unused';
  origin?: string;
  archetype: Archetype;
  /** Those of a screen of several views. */
  blocks: Block[];
  title: string;
  /** What is said of where it comes from. */
  note?: string;
  ways: Way[];
}

export interface CardProps {
  facts: CardFacts;
  /** Its own on the map, where a card may be more than once. */
  place: string;
  /** The last one that was opened or asked for. */
  isMarked: boolean;
  /** The one in the order of the tab key, with its buttons. */
  tabbable: boolean;
  x: number;
  y: number;
  onOpen(id: string): void;
}

const isLink = ({ kind }: Way) => kind === 'open' || kind === 'next';

export const Card = memo(function Card({ facts: { id, kind, origin, archetype, blocks, title, note, ways }, place, isMarked, tabbable, x, y, onOpen }: CardProps) {
  const { shown, more } = waysShown(ways);
  const tab = tabbable ? 0 : -1;
  return (
    <article
      className="nm-card" data-id={place} data-kind={kind} data-origin={origin} data-archetype={archetype} data-current={isMarked || undefined}
      role="group" aria-label={`${WORDS[archetype]}: ${title}`} aria-current={isMarked || undefined} tabIndex={tab} style={{ left: x, top: y }}
    >
      <h3 title={title} style={fitOf(title)}><Name text={title} /></h3>
      <p className="nm-word"><b>{WORDS[archetype]}</b>{note && <small>{note}</small>}</p>
      <Drawing archetype={archetype} blocks={blocks} />
      <div className="nm-ways-on">
        {shown.map((way) => (
          <button key={`${way.kind} ${way.to}`} type="button" className={isLink(way) ? 'nm-link' : 'nm-button'} data-kind={way.look ?? way.kind} data-to={way.to} title={way.how} aria-label={way.how} tabIndex={tab} onClick={() => onOpen(way.to)}>
            {(isLink(way) || way.mark) && <span className="nm-mark" aria-hidden="true">{way.mark ?? '→'}</span>}{way.title}
          </button>
        ))}
        {more > 0 && <button type="button" className="nm-button nm-more-ways" title={ways.slice(-more).map((way) => way.how).join(', ')} aria-label={`${more} more, open ${title}`} tabIndex={tab} onClick={() => onOpen(id)}>+{more} more</button>}
      </div>
    </article>
  );
});
