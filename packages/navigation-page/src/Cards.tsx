/* A card of the map: what it is called, what kind of screen it is and where it leads (spec:flows/navigation-map#nav-r10). */
import { Fragment, memo } from 'react';
import { WORDS, type Archetype, type Block } from './archetype.ts';
import { Drawing } from './Drawing.tsx';
import type { EdgeKind } from './types.ts';
import { waysShown, type Way } from './ways.ts';
import { piecesOf } from './words.ts';

export function Name({ text }: { text: string }) {
  return <>{piecesOf(text).map((piece, index) => <Fragment key={index}>{index > 0 && <wbr />}{piece}</Fragment>)}</>;
}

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
  /** The last one that was opened or asked for. */
  isMarked: boolean;
  /** The one in the order of the tab key, with its buttons. */
  tabbable: boolean;
  x: number;
  y: number;
  onOpen(id: string): void;
}

const MARKS: Record<EdgeKind, string | undefined> = { action: undefined, success: '✓', failure: '✕', open: '→', next: '→' };

export const Card = memo(function Card({ facts: { id, kind, origin, archetype, blocks, title, note, ways }, isMarked, tabbable, x, y, onOpen }: CardProps) {
  const { shown, more } = waysShown(ways);
  const tab = tabbable ? 0 : -1;
  return (
    <article
      className="nm-card" data-id={id} data-kind={kind} data-origin={origin} data-archetype={archetype} data-current={isMarked || undefined}
      role="group" aria-label={`${WORDS[archetype]}: ${title}`} aria-current={isMarked || undefined} tabIndex={tab} style={{ left: x, top: y }}
    >
      <h3 title={title}><Name text={title} /></h3>
      <p className="nm-word"><b>{WORDS[archetype]}</b>{note && <small>{note}</small>}</p>
      <Drawing archetype={archetype} blocks={blocks} />
      <div className="nm-ways-on">
        {shown.map((way) => (
          <button key={`${way.kind} ${way.to}`} type="button" className="nm-button" data-kind={way.kind} data-to={way.to} title={way.how} aria-label={way.how} tabIndex={tab} onClick={() => onOpen(way.to)}>
            {MARKS[way.kind] && <span className="nm-mark" aria-hidden="true">{MARKS[way.kind]}</span>}{way.title}
          </button>
        ))}
        {more > 0 && <button type="button" className="nm-button nm-more-ways" title={ways.slice(-more).map((way) => way.how).join(', ')} aria-label={`${more} more, open ${title}`} tabIndex={tab} onClick={() => onOpen(id)}>+{more} more</button>}
      </div>
    </article>
  );
});
