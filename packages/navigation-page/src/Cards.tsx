import { Fragment, memo, useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Action, Edge, Field, Place, Result, Screen, Unused, View } from './types.ts';
import { CARD } from './layout.ts';
import { SourceButtons, type Source } from './Sources.tsx';
import { fittingName, hintOf, listType, piecesOf, shownFields } from './words.ts';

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
  /** Where it is in the event models and in the ZDLs. */
  model?: Source[];
  zdl?: Source[];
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

const placesOf = (places: (Place | undefined)[]): Source[] => places.flatMap((place) => (place ? [{ place }] : []));

/** The room of a name in a card from afar, inside its border and its padding. */
const NAME_ROOM = CARD - 30;
/** Three lines of the largest letters: a card with nothing else is not higher than that for its name. */
const NAME_HEIGHT = 202;
/** The border and the padding above and below it. */
const AROUND_NAME = 20;
const LEAST = 130;

function Card({ id, kind, origin, label, note, title, model, zdl, current, tabbable, position, actions, children }: CardProps) {
  const name = useMemo(() => fittingName(title, NAME_ROOM, NAME_HEIGHT), [title]);
  const minHeight = Math.max(LEAST, name.height + AROUND_NAME);
  return (
    <article
      className="nm-card" data-id={id} data-kind={kind} data-origin={origin} data-current={current || undefined}
      role="group" aria-label={`${label}: ${title}`} aria-current={current || undefined} tabIndex={tabbable ? 0 : -1}
      style={position ? { left: position.x, top: position.y, minHeight } : { visibility: 'hidden', minHeight }}
    >
      <header className="nm-bar">
        <span className="nm-kind">{label}{note && <span className="nm-note"> · {note}</span>}</span>
        <h3><Name text={title} /></h3>
        {current && <SourceButtons title={title} model={model} zdl={zdl} onOpen={actions.openSource} />}
      </header>
      <div className="nm-body">{children}</div>
      <div className="nm-far" style={{ '--nm-fitting': `${name.size}px` } as CSSProperties} aria-hidden="true"><span><Name text={title} /></span></div>
    </article>
  );
}

// ---- a screen

const Bar = ({ size }: { size: number }) => <i className="nm-grey" style={{ width: `${size}%` }} />;
const names = (fields: Field[]) => fields.map((field) => field.title).join(', ');

const More = ({ fields }: { fields: Field[] }) => (fields.length > 0 ? <p className="nm-more" title={names(fields)}>and {fields.length} more</p> : null);

/** A few of the columns, and grey bars: there are no example values. */
function Rows({ of, count }: { of: Field[]; count: number }) {
  const { fields, rest } = shownFields({ output: of }, 4);
  return (
    <>
      <table>
        <thead><tr>{fields.map((field) => <th key={field.name} title={field.description ?? field.title}>{field.title}</th>)}</tr></thead>
        <tbody aria-hidden="true">
          {Array.from({ length: count }, (_, row) => <tr key={row}>{fields.map((field, column) => <td key={field.name}><Bar size={45 + ((row * 3 + column * 5) % 5) * 11} /></td>)}</tr>)}
        </tbody>
      </table>
      <More fields={rest} />
    </>
  );
}

/** A datum that is a list and whose fields are known is a table (spec:flows/navigation-map#nav-r16). */
const isTable = (field: Field) => field.isList && field.fields.length > 0;

const NOT_WRITTEN = 'Its data are not written.';
const FROM_MODEL = <p className="nm-by nm-said-by">data as the event model writes them</p>;

function nothingIn(view: View): string {
  if (view.fieldsFrom === null || view.fieldsFrom === 'model') return NOT_WRITTEN;
  return view.kind ? 'Nothing is known of its data.' : 'It is in no ZDL: its data are not known.';
}

/** A list is a table, a detail its fields, with a table for each one that is a list. */
function Wireframe({ view, current, actions }: { view: View; current: boolean; actions: CardActions }) {
  const isList = view.kind === 'list';
  const tables = isList ? [] : view.output.filter(isTable);
  const { fields, rest } = shownFields({ output: view.output.filter((field) => !tables.includes(field)) }, 8);
  return (
    <section className="nm-view">
      <header>
        <h4 title={view.description}>{view.title}</h4>
        {current && <SourceButtons title={view.title} model={placesOf(view.sources)} zdl={placesOf([view.zdl])} onOpen={actions.openSource} />}
      </header>
      {isList && view.input.length > 0 && <p className="nm-by" title={names(view.input)}>by {names(view.input)}</p>}
      {view.output.length === 0 && <p className="nm-empty">{nothingIn(view)}</p>}
      {isList && view.output.length > 0 && <Rows of={view.output} count={3} />}
      {!isList && fields.length > 0 && (
        <dl>
          {fields.map((field, index) => (
            <div key={field.name}>
              <dt title={field.description ?? field.title}>{field.title}</dt>
              {field.isList ? <dd className="nm-type" title={listType(field)}>{listType(field)}</dd> : <dd aria-hidden="true"><Bar size={40 + ((index * 7) % 5) * 12} /></dd>}
            </div>
          ))}
        </dl>
      )}
      {!isList && <More fields={rest} />}
      {tables.map((field) => <div key={field.name} className="nm-table"><h5 title={field.description ?? listType(field)}>{field.title}</h5><Rows of={field.fields} count={2} /></div>)}
      {view.fieldsFrom === 'model' && view.output.length > 0 && FROM_MODEL}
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
      model={placesOf(screen.sources)} zdl={views.flatMap((view) => (view.zdl ? [{ place: view.zdl, what: view.title }] : []))} current={current} tabbable={tabbable} position={positionOf(x, y)} actions={actions}
    >
      {views.map((view) => <Wireframe key={view.id} view={view} current={current} actions={actions} />)}
      {views.length === 0 && <p className="nm-empty">No view goes to this screen.</p>}
      {(own.length > 0 || onwards.length > 0) && (
        <div className="nm-buttons">
          {own.map((action) => (
            <button key={action.id} type="button" className="nm-button" tabIndex={tab} onClick={() => actions.walk(screen.id, action.id)}>
              {action.title}{(action.aggregate || action.states.length > 0) && <small>{[action.aggregate, action.states.length > 0 && `if ${action.states.join(' or ')}`].filter(Boolean).join(', ')}</small>}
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
  const hasTable = isTable(field);
  return (
    <div className="nm-field" data-origin={field.origin}>
      <span className="nm-label" title={field.description}>{field.title}{!field.required && <small> optional</small>}</span>
      {(known || !hasTable) && <span className="nm-box" title={hint}>{known ? <><b aria-hidden="true">{known.mark}</b> {known.text}</> : hint}</span>}
      {hasTable && <div className="nm-table"><Rows of={field.fields} count={1} /></div>}
    </div>
  );
}

function nothingAsked({ fieldsFrom, isInZdl }: Action): string {
  if (fieldsFrom === null || fieldsFrom === 'model') return NOT_WRITTEN;
  return isInZdl ? 'It asks for no data.' : 'It is in no ZDL: its data and its errors are not known.';
}

/** One of a kind that the page does not know is neither good nor bad. */
const RESULTS: ReadonlyMap<string, { look: string; mark: string }> = new Map([['event', { look: 'success', mark: '✓' }], ['view', { look: 'success', mark: '✓' }], ['error', { look: 'failure', mark: '✕' }]]);

/** How the screen after a result has its data (spec:flows/navigation-map#nav-r18). */
const ARRIVALS: ReadonlyMap<string | undefined, { text: string; title: string }> = new Map([
  ['response', { text: 'shows the answer', title: 'The command returns what the screen shows: there is no other call.' }],
  ['redirect', { text: 'loads its data', title: 'A redirect: the screen loads its data with a query.' }],
]);

function leads(result: Result, title: string | undefined): { text: string; does: 'go' | 'stay' | 'nothing' } {
  if (result.to !== undefined && title !== undefined) {
    const arrival = ARRIVALS.get(result.arrival);
    return { text: `→ ${title}${arrival ? `, ${arrival.text}` : ''}`, does: 'go' };
  }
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
    <Card id={action.id} kind="form" label="Form" note={[`on ${screenTitle}`, action.aggregate].filter(Boolean).join(' · ')} title={action.title} model={placesOf(action.sources)} zdl={placesOf([action.zdl])} current={current} tabbable={tabbable} position={positionOf(x, y)} actions={actions}>
      {action.states.length > 0 && <p className="nm-empty">Only if {action.states.join(' or ')}.</p>}
      {action.input.map((field) => <Datum key={field.name} field={field} />)}
      {action.input.length === 0 && <p className="nm-empty">{nothingAsked(action)}</p>}
      {action.fieldsFrom === 'model' && action.input.length > 0 && FROM_MODEL}
      <div className="nm-buttons">
        {action.results.map((result, index) => {
          const { text, does } = leads(result, titles[index]);
          const known = RESULTS.get(result.kind);
          return (
            <button
              key={`${result.kind} ${result.name}`} type="button" className="nm-button" data-kind={known?.look ?? 'other'} aria-disabled={does === 'nothing' || undefined} tabIndex={tab} title={result.description ?? ARRIVALS.get(result.arrival)?.title}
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
    <Card id={unused.id} kind="unused" label="Service" note={unused.module} title={unused.service} zdl={placesOf([unused.zdl])} current={current} tabbable={tabbable} position={positionOf(x, y)} actions={actions}>
      {[{ title: 'Shows', all: shows }, { title: 'Does', all: does }].map(({ title, all }) => all.length > 0 && (
        <p key={title} className="nm-operations"><b>{title}</b> {all.map((one, index) => <span key={one.name} title={one.description}>{index > 0 && ', '}{one.title}</span>)}</p>
      ))}
    </Card>
  );
});
