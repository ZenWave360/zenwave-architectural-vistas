import { Fragment, memo, useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Action, Edge, Field, Place, Result, Screen, Unused, View } from './types.ts';
import { CARD } from './layout.ts';
import { fittingSize, hintOf, piecesOf, placeName, shownFields } from './words.ts';

/** What a card can do. They never change, so a card is drawn again only when it is another one. */
export interface CardActions {
  /** From the card where the button is to another one. */
  walk(from: string, to: string): void;
  cancel(action: string, screen: string): void;
  stay(result: Result): void;
  openSource(place: Place): void;
}

interface CardProps {
  id: string;
  kind: 'screen' | 'form' | 'unused';
  origin?: string;
  label: string;
  note: string;
  title: string;
  place: Place | undefined;
  /** In view: its buttons are in the order of the tab key, and the ones of the others are not. */
  current: boolean;
  tabbable: boolean;
  position: { x: number; y: number } | undefined;
  actions: CardActions;
  children: ReactNode;
}

function Name({ text }: { text: string }) {
  return <>{piecesOf(text).map((piece, index) => <Fragment key={index}>{index > 0 && <wbr />}{piece}</Fragment>)}</>;
}

/** The room of a name in a card from afar, inside its border and its padding. */
const NAME_ROOM = CARD - 30;

function Card({ id, kind, origin, label, note, title, place, current, tabbable, position, actions, children }: CardProps) {
  const far = useMemo(() => ({ '--nm-fitting': `${fittingSize(title, NAME_ROOM)}px` }) as CSSProperties, [title]);
  return (
    <article
      className="nm-card" data-id={id} data-kind={kind} data-origin={origin} data-current={current || undefined}
      role="group" aria-label={`${label}: ${title}`} aria-current={current || undefined} tabIndex={tabbable ? 0 : -1}
      style={position ? { left: position.x, top: position.y } : { visibility: 'hidden' }}
    >
      <header className="nm-bar">
        <span className="nm-kind">{label}{note && <span className="nm-note"> · {note}</span>}</span>
        <h3><Name text={title} /></h3>
        {place && (
          <button type="button" className="nm-source" tabIndex={current ? 0 : -1} aria-label={`Open the source of ${title}, ${placeName(place)}`} title={`Open ${placeName(place)}`} onClick={() => actions.openSource(place)}>
            <span aria-hidden="true">↗</span>
          </button>
        )}
      </header>
      <div className="nm-body">{children}</div>
      <div className="nm-far" style={far} aria-hidden="true"><span><Name text={title} /></span></div>
    </article>
  );
}

// ---- a screen

const Bar = ({ size }: { size: number }) => <i className="nm-grey" style={{ width: `${size}%` }} />;
const names = (fields: Field[]) => fields.map((field) => field.title).join(', ');

/** A list is a table with a few of its columns, a detail its fields. Grey bars: there are no example values. */
function Wireframe({ view }: { view: View }) {
  const isList = view.kind === 'list';
  const { fields, rest } = shownFields(view, isList ? 4 : 8);
  return (
    <section className="nm-view">
      <h4 title={view.description}>{view.title}</h4>
      {isList && view.input.length > 0 && <p className="nm-by" title={names(view.input)}>by {names(view.input)}</p>}
      {view.output.length === 0 && <p className="nm-empty">{view.kind ? 'Nothing is known of its data.' : 'It is in no ZDL: its data are not known.'}</p>}
      {fields.length > 0 && isList && (
        <table>
          <thead><tr>{fields.map((field) => <th key={field.name} title={field.description ?? field.title}>{field.title}</th>)}</tr></thead>
          <tbody aria-hidden="true">
            {[0, 1, 2].map((row) => <tr key={row}>{fields.map((field, column) => <td key={field.name}><Bar size={45 + ((row * 3 + column * 5) % 5) * 11} /></td>)}</tr>)}
          </tbody>
        </table>
      )}
      {fields.length > 0 && !isList && (
        <dl>{fields.map((field, index) => <div key={field.name}><dt title={field.description ?? field.title}>{field.title}</dt><dd aria-hidden="true"><Bar size={40 + ((index * 7) % 5) * 12} /></dd></div>)}</dl>
      )}
      {rest.length > 0 && <p className="nm-more" title={names(rest)}>and {rest.length} more</p>}
    </section>
  );
}

/** What is said of an origin. A newer one is a screen like another: the page says nothing of it that it does not know. */
const ORIGIN_NOTES: ReadonlyMap<string, string> = new Map([['unnamed', 'without a name'], ['zdl', 'only in the ZDL']]);

export interface ScreenCardProps {
  screen: Screen;
  views: View[];
  own: Action[];
  /** To the details and to the screens that follow. */
  onwards: { edge: Edge; title: string }[];
  current: boolean;
  tabbable: boolean;
  x: number | undefined;
  y: number | undefined;
  actions: CardActions;
}

const positionOf = (x: number | undefined, y: number | undefined) => (x === undefined || y === undefined ? undefined : { x, y });

export const ScreenCard = memo(function ScreenCard({ screen, views, own, onwards, current, tabbable, x, y, actions }: ScreenCardProps) {
  const note = ORIGIN_NOTES.get(screen.origin);
  const tab = current ? 0 : -1;
  return (
    <Card
      id={screen.id} kind="screen" origin={screen.origin} label="Screen" note={[note, screen.isEntry && 'opens a journey'].filter(Boolean).join(', ')} title={screen.title}
      place={screen.sources[0] ?? views[0]?.zdl} current={current} tabbable={tabbable} position={positionOf(x, y)} actions={actions}
    >
      {views.map((view) => <Wireframe key={view.id} view={view} />)}
      {views.length === 0 && <p className="nm-empty">No view goes to this screen.</p>}
      {(own.length > 0 || onwards.length > 0) && (
        <div className="nm-buttons">
          {own.map((action) => (
            <button key={action.id} type="button" className="nm-button" tabIndex={tab} onClick={() => actions.walk(screen.id, action.id)}>
              {action.title}{action.states.length > 0 && <small>if {action.states.join(' or ')}</small>}
            </button>
          ))}
          {onwards.map(({ edge, title }) => (
            <button key={`${edge.kind} ${edge.to}`} type="button" className="nm-button" data-kind={edge.kind} tabIndex={tab} onClick={() => actions.walk(screen.id, edge.to)}>
              {edge.kind === 'open' ? 'Open one' : 'Go on'}<small>→ {title}</small>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
});

// ---- a form

const DATUM = {
  shown: { mark: '✓', text: 'from what was shown before' },
  missing: { mark: '!', text: 'no screen shows it' },
} as const;

function Datum({ field }: { field: Field }) {
  const known = field.origin === 'shown' || field.origin === 'missing' ? DATUM[field.origin] : undefined;
  const hint = hintOf(field);
  return (
    <div className="nm-field" data-origin={field.origin}>
      <span className="nm-label" title={field.description}>{field.title}{!field.required && <small> optional</small>}</span>
      <span className="nm-box" title={hint}>{known ? <><b aria-hidden="true">{known.mark}</b> {known.text}</> : hint}</span>
    </div>
  );
}

/** One of a kind that the page does not know is neither good nor bad. */
const RESULTS: ReadonlyMap<string, { look: string; mark: string }> = new Map([['event', { look: 'success', mark: '✓' }], ['error', { look: 'failure', mark: '✕' }]]);

function leads(result: Result, title: string | undefined): { text: string; does: 'go' | 'stay' | 'nothing' } {
  if (result.to !== undefined && title !== undefined) return { text: `→ ${title}`, does: 'go' };
  if (result.staysOnForm) return { text: 'stays on this form', does: 'stay' };
  if (result.page) return { text: `to ${result.page}, on no screen`, does: 'nothing' };
  return { text: 'leads to no screen', does: 'nothing' };
}

export interface FormCardProps {
  action: Action;
  screenTitle: string;
  /** The titles of where its results lead, one for each. */
  titles: (string | undefined)[];
  current: boolean;
  tabbable: boolean;
  x: number | undefined;
  y: number | undefined;
  actions: CardActions;
}

export const FormCard = memo(function FormCard({ action, screenTitle, titles, current, tabbable, x, y, actions }: FormCardProps) {
  const tab = current ? 0 : -1;
  return (
    <Card id={action.id} kind="form" label="Form" note={`on ${screenTitle}`} title={action.title} place={action.sources[0] ?? action.zdl} current={current} tabbable={tabbable} position={positionOf(x, y)} actions={actions}>
      {action.states.length > 0 && <p className="nm-empty">Only if {action.states.join(' or ')}.</p>}
      {action.input.map((field) => <Datum key={field.name} field={field} />)}
      {action.input.length === 0 && <p className="nm-empty">{action.isInZdl ? 'It asks for no data.' : 'It is in no ZDL: its data and its errors are not known.'}</p>}
      <div className="nm-buttons">
        {action.results.map((result, index) => {
          const { text, does } = leads(result, titles[index]);
          const known = RESULTS.get(result.kind);
          return (
            <button
              key={`${result.kind} ${result.name}`} type="button" className="nm-button" data-kind={known?.look ?? 'other'} aria-disabled={does === 'nothing' || undefined} tabIndex={tab} title={result.description}
              onClick={() => { if (does === 'go') actions.walk(action.id, result.to!); else if (does === 'stay') actions.stay(result); }}
            >
              {known && <span className="nm-mark" aria-hidden="true">{known.mark}</span>}{result.title}<small>{text}</small>
            </button>
          );
        })}
        <button type="button" className="nm-button" tabIndex={tab} onClick={() => actions.cancel(action.id, action.screen)}>Cancel</button>
      </div>
    </Card>
  );
});

// ---- what no journey uses

export const UnusedCard = memo(function UnusedCard({ unused, current, tabbable, x, y, actions }: { unused: Unused; current: boolean; tabbable: boolean; x: number | undefined; y: number | undefined; actions: CardActions }) {
  const [shows, does] = [unused.operations.filter((one) => one.isQuery), unused.operations.filter((one) => !one.isQuery)];
  return (
    <Card id={unused.id} kind="unused" label="Service" note={unused.module} title={unused.service} place={unused.zdl} current={current} tabbable={tabbable} position={positionOf(x, y)} actions={actions}>
      {[{ title: 'Shows', all: shows }, { title: 'Does', all: does }].map(({ title, all }) => all.length > 0 && (
        <p key={title} className="nm-operations"><b>{title}</b> {all.map((one, index) => <span key={one.name} title={one.description}>{index > 0 && ', '}{one.title}</span>)}</p>
      ))}
    </Card>
  );
});
