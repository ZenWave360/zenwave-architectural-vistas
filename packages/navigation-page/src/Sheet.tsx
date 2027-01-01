/* What is in a screen, a form or a service: its wireframe (spec:flows/navigation-map#nav-r11), which is read in the overlay. */
import { useRef, type ReactNode } from 'react';
import { actionArchetype, screenArchetype, WORDS, type Archetype } from './archetype.ts';
import { idOf, noteOf, type NoteKind } from './behind.ts';
import { FAILURE, Name, NOTE_WORDS } from './Cards.tsx';
import { SourceButtons, type Drawn, type OpenDiagram, type Source } from './Sources.tsx';
import type { Action, Command, DiagramTarget, DomainEvent, Edge, Field, FieldsFrom, FlowKind, Graph, Place, Reaction, Result, Screen, Unused, View } from './types.ts';
import { asksFor, groupsOf, hintOf, inJourneys, journeysOn, listType, lookOf, noticeOf, ONWARDS, ORIGIN_NOTES, placeName, resultName, resultsOf, shownFields, targetOf, whenOf } from './words.ts';

export interface SheetActions {
  walk(to: string): void;
  cancel(action: string, screen: string): void;
  /** A result of a form, by its name: it goes where it leads, or says that the person stays. */
  end(form: string, result: string, to: string | undefined): void;
  openSource(place: Place): void;
  openDiagram: OpenDiagram;
}

const placesOf = (places: (Place | undefined)[]): Source[] => places.flatMap((place) => (place ? [{ place }] : []));
const drawnOf = (target: DiagramTarget | undefined, what: string): Drawn[] => (target ? [{ target, what }] : []);
const titleOf = (graph: Graph, id: string): string | undefined => (graph.screens.find((one) => one.id === id) ?? graph.actions.find((one) => one.id === id))?.title;

export const SHEET_TITLE = 'nm-sheet-title';

interface SheetProps {
  id: string;
  kind: 'screen' | 'form' | 'unused' | NoteKind;
  origin?: string;
  archetype?: Archetype;
  isFailure?: boolean;
  note: string;
  title: string;
  /** Where it is in the event models and in the ZDLs. */
  model?: Source[];
  zdl?: Source[];
  diagrams?: Drawn[];
  actions: SheetActions;
  children: ReactNode;
}

function Sheet({ id, kind, origin, archetype, isFailure, note, title, model, zdl, diagrams, actions, children }: SheetProps) {
  return (
    <article className="nm-sheet" data-id={id} data-kind={kind} data-origin={origin} data-failure={isFailure || undefined}>
      <header className="nm-bar">
        <span className="nm-kind">{archetype ? WORDS[archetype] : NOTE_WORDS[kind as NoteKind]}{note && <span className="nm-note"> · {note}</span>}</span>
        <h2 id={SHEET_TITLE} tabIndex={-1}><Name text={title} /></h2>
        <SourceButtons title={title} model={model} zdl={zdl} diagrams={diagrams} onOpen={actions.openSource} onDiagram={actions.openDiagram} />
      </header>
      <div className="nm-body">{children}</div>
    </article>
  );
}

/** The aggregate of an action, unless its name says it already. */
const ownerOf = ({ aggregate, title }: Action) => (aggregate !== undefined && !title.startsWith(`${aggregate}.`) ? aggregate : undefined);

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
function Wireframe({ view, actions }: { view: View; actions: SheetActions }) {
  const isList = view.kind === 'list';
  const tables = isList ? [] : view.output.filter(isTable);
  const { fields, rest } = shownFields({ output: view.output.filter((field) => !tables.includes(field)) }, 8);
  return (
    <section className="nm-view">
      <header>
        <h3 title={view.description}>{view.title}</h3>
        <SourceButtons title={view.title} model={placesOf(view.sources)} zdl={placesOf([view.zdl])} diagrams={drawnOf(targetOf(view, 'Command'), view.title)} onOpen={actions.openSource} onDiagram={actions.openDiagram} />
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
      {tables.map((field) => <div key={field.name} className="nm-table"><h4 title={field.description ?? listType(field)}>{field.title}</h4><Rows of={field.fields} count={2} /></div>)}
      {view.fieldsFrom === 'model' && view.output.length > 0 && FROM_MODEL}
    </section>
  );
}

/** The way on without a command (spec:flows/navigation-map#nav-r11): where it goes, and below it what is asked for. */
function Onward({ edge, screen, graph, actions }: { edge: Edge; screen: Screen; graph: Graph; actions: SheetActions }) {
  const asks = asksFor(graph, edge);
  const text = [asks ? `${asks.name}${asks.needs && `, with ${asks.needs}`}` : ONWARDS.get(edge.kind), inJourneys(screen, journeysOn(graph, edge))].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" className="nm-link" data-kind={edge.kind} onClick={() => actions.walk(edge.to)}><span aria-hidden="true">→</span> {titleOf(graph, edge.to)}</button>
      <small>{text}</small>
    </li>
  );
}

/** A command of a screen and, below it, all that it returns. */
function Doing({ action, screen, graph, actions }: { action: Action; screen: Screen; graph: Graph; actions: SheetActions }) {
  // With states, the title of the group has the aggregate.
  const beside = [action.states.length === 0 && ownerOf(action) && `changes ${ownerOf(action)}`, inJourneys(screen, action.journeys)].filter(Boolean).join(', ');
  return (
    <div className="nm-command" data-action={action.id}>
      <button type="button" className="nm-button" data-kind="action" title={action.description} onClick={() => actions.walk(action.id)}>{action.title}</button>
      {beside && <small>{beside}</small>}
      {action.results.length > 0 && (
        <ul aria-label={`What ${action.title} returns`}>
          {resultsOf(action).map((result) => {
            const { does, title, text } = leads(result, graph);
            const { look, mark } = lookOf(result, action);
            // That a failure stays is the usual case, so it is not said (spec:flows/navigation-map#nav-r11).
            const said = does === 'go' ? `→ ${title}` : does === 'stay' && result.isFailure ? '' : text;
            return (
              <li key={`${result.kind} ${result.name}`}>
                <button type="button" className="nm-result" data-kind={look} aria-disabled={does === 'nothing' || undefined} title={result.description ?? result.title} onClick={() => { if (does !== 'nothing') actions.end(action.id, resultName(graph, action, result), does === 'go' ? result.to : undefined); }}>
                  <span className="nm-mark" aria-hidden="true">{mark}</span>{resultName(graph, action, result)}{said && <small> {said}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ScreenSheet({ screen, graph, actions }: { screen: Screen; graph: Graph; actions: SheetActions }) {
  const note = ORIGIN_NOTES.get(screen.origin);
  const views = screen.views.flatMap((id) => graph.views.filter((view) => view.id === id));
  const own = graph.actions.filter((action) => action.screen === screen.id);
  const onwards = graph.edges.filter((edge) => edge.from === screen.id && ONWARDS.has(edge.kind));
  const notice = noticeOf(graph, own);
  return (
    <Sheet
      id={screen.id} kind="screen" origin={screen.origin} note={[note, screen.isEntry && 'opens a journey'].filter(Boolean).join(', ')} title={screen.title}
      model={placesOf(screen.sources)} zdl={views.flatMap((view) => (view.zdl ? [{ place: view.zdl, what: view.title }] : []))} diagrams={views.flatMap((view) => drawnOf(targetOf(view, 'Command'), view.title))} archetype={screenArchetype(views)} actions={actions}
    >
      {views.map((view) => <Wireframe key={view.id} view={view} actions={actions} />)}
      {views.length === 0 && <p className="nm-empty">No view goes to this screen.</p>}
      {onwards.length > 0 && <ul className="nm-on" aria-label="Where it goes on without a command">{onwards.map((edge) => <Onward key={`${edge.kind} ${edge.to}`} edge={edge} screen={screen} graph={graph} actions={actions} />)}</ul>}
      {own.length > 0 && (
        <div className="nm-does">
          {groupsOf(own).map(({ when, actions: group }) => (
            <section key={when ?? ''} className="nm-group" data-when={when}>
              {when && <h3>When {when}</h3>}
              {group.map((action) => <Doing key={action.id} action={action} screen={screen} graph={graph} actions={actions} />)}
            </section>
          ))}
          {notice && <p className="nm-notice">{notice}</p>}
        </div>
      )}
    </Sheet>
  );
}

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
  return isInZdl ? 'It asks for no data.' : 'Its data are not known.';
}

/** How the screen after a result has its data (spec:flows/navigation-map#nav-r18). */
const ARRIVALS: ReadonlyMap<string | undefined, { text: string; title: string }> = new Map([
  ['response', { text: 'shows the answer', title: 'The command returns what the screen shows: there is no other call.' }],
  ['redirect', { text: 'loads its data', title: 'A redirect: the screen loads its data with a query.' }],
]);

function leads(result: Result, graph: Graph): { text: string; title?: string; does: 'go' | 'stay' | 'nothing' } {
  const title = result.to === undefined ? undefined : titleOf(graph, result.to);
  if (title !== undefined) {
    const arrival = ARRIVALS.get(result.arrival);
    return { text: `→ ${title}${arrival ? `, ${arrival.text}` : ''}`, title, does: 'go' };
  }
  if (result.staysOnForm) return { text: 'stays on this form', does: 'stay' };
  if (result.page) return { text: `to ${result.page}, on no screen`, does: 'nothing' };
  return { text: 'leads to no screen', does: 'nothing' };
}

function FormSheet({ action, graph, actions }: { action: Action; graph: Graph; actions: SheetActions }) {
  const command = graph.commands.find(({ id }) => id === action.command);
  const notice = noticeOf(graph, [action]);
  const returns = useRef<HTMLDivElement>(null);
  /** With one way to end well it goes there. With several, one of them has to be chosen. */
  const submit = () => {
    const ends = new Set(action.results.filter(({ isFailure, to }) => !isFailure && to !== undefined).map(({ to }) => to!));
    if (ends.size === 1) actions.walk([...ends][0]!);
    else returns.current?.querySelector('button')?.focus();
  };
  return (
    <Sheet id={action.id} kind="form" note={[`on ${titleOf(graph, action.screen)}`, ownerOf(action)].filter(Boolean).join(' · ')} title={action.title} model={placesOf(action.sources)} zdl={placesOf([action.zdl])} diagrams={drawnOf(targetOf(command, 'Command'), action.title)} archetype={actionArchetype(action)} actions={actions}>
      {whenOf(action) && <p className="nm-empty">Only when {whenOf(action)}.</p>}
      {action.input.map((field) => <Datum key={field.name} field={field} />)}
      {action.input.length === 0 && <p className="nm-empty">{nothingAsked(action)}</p>}
      {action.fieldsFrom === 'model' && action.input.length > 0 && FROM_MODEL}
      <div className="nm-buttons nm-submit">
        <button type="button" className="nm-button" data-kind="submit" onClick={submit}>{action.title}</button>
        <button type="button" className="nm-button" onClick={() => actions.cancel(action.id, action.screen)}>Cancel</button>
      </div>
      {action.results.length > 0 && <h3 className="nm-returns">What it returns</h3>}
      <div ref={returns} className="nm-buttons nm-results">
        {resultsOf(action).map((result) => {
          const { text, does } = leads(result, graph);
          const { look, mark } = lookOf(result, action);
          return (
            <button
              key={`${result.kind} ${result.name}`} type="button" className="nm-button" data-kind={look} aria-disabled={does === 'nothing' || undefined} title={result.description ?? ARRIVALS.get(result.arrival)?.title ?? result.title}
              onClick={() => { if (does !== 'nothing') actions.end(action.id, resultName(graph, action, result), does === 'go' ? result.to : undefined); }}
            >
              {mark && <span className="nm-mark" aria-hidden="true">{mark}</span>}{resultName(graph, action, result)}<small>{text}</small>
            </button>
          );
        })}
      </div>
      {notice && <p className="nm-notice">{notice}</p>}
    </Sheet>
  );
}

// ---- what no journey uses

function UnusedSheet({ unused, actions }: { unused: Unused; actions: SheetActions }) {
  const [shows, does] = [unused.operations.filter((one) => one.isQuery), unused.operations.filter((one) => !one.isQuery)];
  return (
    <Sheet id={unused.id} kind="unused" archetype="service" note={unused.module} title={unused.service} zdl={placesOf([unused.zdl])} actions={actions}>
      {[{ title: 'Shows', all: shows }, { title: 'Does', all: does }].map(({ title, all }) => all.length > 0 && (
        <p key={title} className="nm-operations"><b>{title}</b> {all.map((one, index) => <span key={one.name} title={one.description}>{index > 0 && ', '}{one.title}</span>)}</p>
      ))}
    </Sheet>
  );
}

// ---- what is behind the screens (spec:flows/navigation-map#nav-r20)

/** The fields, as the ZDL or the event model writes them. The diagram is to the side (spec:flows/navigation-map#nav-r20). */
function Fields({ of, fields, title }: { of: { fieldsFrom: FieldsFrom; zdl?: Place }; fields: Field[]; title?: string }) {
  const isInZdl = of.fieldsFrom === 'zdl' || (of.fieldsFrom === undefined && of.zdl !== undefined);
  if (fields.length === 0) return <p className="nm-empty">{isInZdl ? 'It has no data.' : NOT_WRITTEN}</p>;
  return (
    <section className="nm-view">
      {title && <h3>{title}</h3>}
      <dl>{fields.map((field) => <div key={field.name}><dt title={field.description ?? field.title}>{field.name}</dt><dd className="nm-type">{field.isList ? listType(field) : hintOf(field)}</dd></div>)}</dl>
      {!isInZdl && FROM_MODEL}
    </section>
  );
}

interface Way { id: string; name: string; kind?: NoteKind }

/** Where one can go from here, in the words of the arrow. */
function Ways({ title, ways, actions }: { title: string; ways: Way[]; actions: SheetActions }) {
  return ways.length === 0 ? null : (
    <div className="nm-onwards"><h3>{title}</h3>
      {ways.map(({ id, name, kind }) => <button key={id} type="button" className="nm-button" data-note={kind} onClick={() => actions.walk(kind ? idOf(kind, id) : id)}>{name}</button>)}
    </div>
  );
}

/** What is at the other end of the arrows of a kind. */
function endsOf(graph: Graph, flow: FlowKind, end: 'from' | 'to', id: string): Way[] {
  const kind: NoteKind = end === 'from' ? (flow === 'publishes' || flow === 'shows' ? 'command' : 'event') : flow === 'publishes' ? 'event' : flow === 'triggers' ? 'command' : 'view';
  const all: { id: string; name: string }[] = kind === 'command' ? graph.commands : kind === 'event' ? graph.events : graph.views;
  const ids = new Set(graph.flows.filter((one) => one.kind === flow && one[end === 'from' ? 'to' : 'from'] === id).map((one) => one[end]));
  return all.filter((one) => ids.has(one.id)).map(({ id: own, name }) => ({ id: own, name, kind }));
}

function CommandSheet({ command, graph, actions }: { command: Command; graph: Graph; actions: SheetActions }) {
  const forms = graph.actions.filter(({ id }) => command.actions.includes(id)).map(({ id, title, screen }) => ({ id, name: `${title}, on ${titleOf(graph, screen)}` }));
  return (
    <Sheet id={idOf('command', command.id)} kind="command" note={[command.module, command.service, command.aggregate].filter(Boolean).join(' · ')} title={command.name} model={placesOf(command.sources)} zdl={placesOf([command.zdl])} diagrams={drawnOf(targetOf(command, 'Command'), command.name)} actions={actions}>
      {command.description && <p className="nm-text">{command.description}</p>}
      <Fields of={command} fields={command.input} />
      <Ways title="Asked for in" ways={forms} actions={actions} />
      <Ways title="Set off by" ways={endsOf(graph, 'triggers', 'from', command.id)} actions={actions} />
      <Ways title="Publishes" ways={endsOf(graph, 'publishes', 'to', command.id)} actions={actions} />
      <Ways title="Then shows" ways={endsOf(graph, 'shows', 'to', command.id)} actions={actions} />
    </Sheet>
  );
}

function ViewSheet({ view, graph, actions }: { view: View; graph: Graph; actions: SheetActions }) {
  const screens = graph.screens.filter(({ views }) => views.includes(view.id)).map(({ id, title, actorTitle }) => ({ id, name: [title, actorTitle].filter(Boolean).join(', of ') }));
  return (
    <Sheet id={idOf('view', view.id)} kind="view" note={view.id.split('.').slice(0, -1).join(' · ')} title={view.name} model={placesOf(view.sources)} zdl={placesOf([view.zdl])} diagrams={drawnOf(targetOf(view, 'Command'), view.name)} actions={actions}>
      {view.description && <p className="nm-text">{view.description}</p>}
      {view.input.length > 0 && <Fields title="Asks for" of={view} fields={view.input} />}
      <Fields title={view.input.length > 0 ? 'Shows' : undefined} of={view} fields={view.output} />
      <Ways title="Seen on" ways={screens} actions={actions} />
      <Ways title="Comes from the command" ways={endsOf(graph, 'shows', 'from', view.id)} actions={actions} />
      <Ways title="Updated by the event" ways={endsOf(graph, 'updates', 'from', view.id)} actions={actions} />
    </Sheet>
  );
}

/** What each kind of reaction is, in the order in which they are read. */
const REACTIONS: { kind: string; title: string }[] = [
  { kind: 'start', title: 'Flows that start with it' },
  { kind: 'when', title: 'Flows that wait for it' },
  { kind: 'timer', title: 'Flows with a timer from it' },
  { kind: 'listener', title: 'Listeners' },
];

function Reactions({ reactions, actions }: { reactions: Reaction[]; actions: SheetActions }) {
  return (
    <>
      {REACTIONS.map(({ kind, title }) => {
        const own = reactions.filter((reaction) => reaction.kind === kind);
        return own.length > 0 && (
          <div key={kind} className="nm-onwards" data-reaction={kind}><h3>{title}</h3>
            {own.map(({ flow, module, service, command, place }, index) => (
              <button key={index} type="button" className="nm-button" data-kind="other" title={`Open ${placeName(place)}`} onClick={() => actions.openSource(place)}>
                {flow ?? [service, command].filter(Boolean).join('.')}{(flow ? command : module) && <small>{flow ? `does ${command}` : module}</small>}
              </button>
            ))}
          </div>
        );
      })}
    </>
  );
}

function EventSheet({ event, graph, actions }: { event: DomainEvent; graph: Graph; actions: SheetActions }) {
  return (
    <Sheet id={idOf('event', event.id)} kind="event" isFailure={event.isFailure} note={[event.isFailure && FAILURE, event.module].filter(Boolean).join(' · ')} title={event.name} model={placesOf(event.sources)} zdl={placesOf([event.zdl])} diagrams={drawnOf(targetOf(event, 'Event'), event.name)} actions={actions}>
      {event.description && <p className="nm-text">{event.description}</p>}
      <Fields of={event} fields={event.fields} />
      <Ways title="Published by" ways={endsOf(graph, 'publishes', 'from', event.id)} actions={actions} />
      <Ways title="Updates" ways={endsOf(graph, 'updates', 'to', event.id)} actions={actions} />
      <Ways title="Sets off" ways={endsOf(graph, 'triggers', 'to', event.id)} actions={actions} />
      <Reactions reactions={event.reactions} actions={actions} />
    </Sheet>
  );
}

/** What is in the overlay, whichever card or note it is of. */
export function SheetOf({ id, graph, actions }: { id: string; graph: Graph; actions: SheetActions }) {
  const note = noteOf(id);
  const command = note?.kind === 'command' && graph.commands.find((one) => one.id === note.id);
  if (command) return <CommandSheet command={command} graph={graph} actions={actions} />;
  const view = note?.kind === 'view' && graph.views.find((one) => one.id === note.id);
  if (view) return <ViewSheet view={view} graph={graph} actions={actions} />;
  const event = note?.kind === 'event' && graph.events.find((one) => one.id === note.id);
  if (event) return <EventSheet event={event} graph={graph} actions={actions} />;
  const screen = graph.screens.find((one) => one.id === id);
  if (screen) return <ScreenSheet screen={screen} graph={graph} actions={actions} />;
  const action = graph.actions.find((one) => one.id === id);
  if (action) return <FormSheet action={action} graph={graph} actions={actions} />;
  const unused = graph.unused.find((one) => one.id === id);
  return unused ? <UnusedSheet unused={unused} actions={actions} /> : null;
}
