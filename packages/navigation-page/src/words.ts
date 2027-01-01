/* What the page says of a field or a place. The names and the titles come in the graph. */
import type { Action, Command, DiagramTarget, DomainEvent, Edge, Field, Finding, Graph, Place, Result, View } from './types.ts';

/** What kind of thing goes in a box, without an example of it (spec:flows/navigation-map#nav-r11). */
export function hintOf({ type, isList, values }: Pick<Field, 'type' | 'isList' | 'values'>): string {
  if (values.length > 0) return `${isList ? 'some of' : 'one of'} ${values.join(', ')}`;
  if (isList) return type && type !== 'String' ? `a list of ${type}` : 'a list';
  switch (type) {
    case undefined: case 'String': case 'TextBlob': return 'text';
    case 'Boolean': case 'boolean': return 'yes or no';
    case 'Integer': case 'int': case 'Long': case 'long': case 'BigDecimal': case 'Float': case 'float': case 'Double': case 'double': return 'a number';
    case 'LocalDate': return 'a date';
    case 'LocalDateTime': case 'ZonedDateTime': case 'Instant': case 'OffsetDateTime': case 'Date': return 'a date and time';
    case 'LocalTime': return 'a time';
    case 'Duration': return 'a length of time';
    default: return type;
  }
}

/** The columns of a list, or the first fields of a detail. What is only of the system goes last: it is seldom on a screen. */
export function shownFields({ output }: Pick<View, 'output'>, most: number): { fields: Field[]; rest: Field[] } {
  const technical = (field: Field) => /(^|[a-z])(id|Id|Ids|version|Version)$/.test(field.name) || /^(created|lastModified|updated)(Date|By|At)$/.test(field.name);
  const weight = (field: Field) => (technical(field) ? 2 : 0) + (field.required ? 0 : 1);
  const chosen = new Set([...output].sort((a, b) => weight(a) - weight(b)).slice(0, most));
  return { fields: output.filter((field) => chosen.has(field)), rest: output.filter((field) => !chosen.has(field)) };
}

/** Of a list whose fields are not known, its type: `Booking[]`. */
export const listType = ({ type }: Pick<Field, 'type'>): string => (type ? (type.endsWith('[]') ? type : `${type}[]`) : 'a list');

/** `citizen-booking.md:21`, of a path or a URI. */
export function placeName({ file, line }: Pick<Place, 'file'> & { line?: number }): string {
  const last = file.split(/[\\/]/).filter(Boolean).at(-1) ?? file;
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // Not a URI: the name as it is.
  }
  return line === undefined ? name : `${name}:${line}`;
}

export const SEVERITIES = [
  { severity: 'error', title: 'Errors', mark: '✕' },
  { severity: 'warning', title: 'Warnings', mark: '!' },
  { severity: 'info', title: 'Information', mark: 'i' },
] as const;

/** The card a finding is about: its action, its screen, or the service that is in no journey. */
export function cardOf(finding: Finding, graph: Graph): string | undefined {
  if (finding.action && graph.actions.some((action) => action.id === finding.action)) return finding.action;
  if (finding.screen && graph.screens.some((screen) => screen.id === finding.screen)) return finding.screen;
  return graph.unused.find((unused) => unused.id === finding.unused)?.id;
}

/** The pieces of a name that go on the same line: `FacilityCatalogService` goes on below at one of its words. */
export const piecesOf = (name: string): string[] => name.split(/(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=[._/])/u);

const SUCCESS = { look: 'success', mark: '✓' };
const FAILED = { look: 'failure', mark: '✕' };
const UNSAID = { look: 'unsaid', mark: '•' };

/**
 * Of a command that is in no ZDL nobody said whether a result is a success (spec:flows/navigation-map#nav-r15). One of a kind that the page
 * does not know is neither good nor bad, unless it says that it did not end well.
 */
export function lookOf({ kind, isFailure }: Pick<Result, 'kind' | 'isFailure'>, { isInZdl }: Pick<Action, 'isInZdl'>): { look: string; mark?: string } {
  if (!isInZdl) return UNSAID;
  if (isFailure || kind === 'error') return FAILED;
  return kind === 'event' || kind === 'view' ? SUCCESS : { look: 'other' };
}

/** First what ends well. */
export const resultsOf = ({ results }: Pick<Action, 'results'>): Result[] => [...results.filter(({ isFailure }) => !isFailure), ...results.filter(({ isFailure }) => isFailure)];

/**
 * How a result is called: what the command publishes when it ends well, `LoanRenewed`, and not the query that loads the screen after it. That
 * one is the name when nothing is published, or when there are several ways back and nobody says which event is of each.
 */
export function resultName(graph: Graph, { command, results }: Pick<Action, 'command' | 'results'>, { kind, name }: Pick<Result, 'kind' | 'name'>): string {
  if (kind !== 'view' || command === undefined || results.filter((one) => one.kind === 'view').length > 1) return name;
  const published = new Set(graph.flows.filter((flow) => flow.kind === 'publishes' && flow.from === command).map(({ to }) => to));
  const events = graph.events.filter((event) => published.has(event.id) && !event.isFailure && !results.some((one) => one.name === event.name));
  return events.map((event) => event.name).join(', ') || name;
}

const joined = (all: string[], last: string) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} ${last} ${all.at(-1)}`);

/** When a command can be used: `the Loan is DRAFT or ACTIVE`. None when it always can, or nobody says it. */
export const whenOf = ({ states, aggregate }: Pick<Action, 'states' | 'aggregate'>): string | undefined =>
  (states.length > 0 ? `${aggregate ? `the ${aggregate}` : 'it'} is ${joined(states, 'or')}` : undefined);

/** The commands of a screen by when they can be used, first the ones that always can, and the others in the order of the models (spec:flows/navigation-map#nav-r11). */
export function groupsOf(actions: Action[]): { when: string | undefined; actions: Action[] }[] {
  const groups = new Map<string | undefined, Action[]>([[undefined, []]]);
  for (const action of actions) groups.set(whenOf(action), [...(groups.get(whenOf(action)) ?? []), action]);
  return [...groups].filter(([, own]) => own.length > 0).map(([when, own]) => ({ when, actions: own }));
}

const hasZdl = ({ actions, views, commands, events, unused }: Graph) => unused.length > 0 || [...actions, ...views, ...commands, ...events].some(({ zdl }) => zdl !== undefined) || actions.some(({ isInZdl }) => isInZdl);

/** What no ZDL says of these commands (spec:flows/navigation-map#nav-r15). None when all of them are in one. */
export function noticeOf(graph: Graph, actions: Action[]): string | undefined {
  const missing = [...new Set(actions.filter(({ isInZdl }) => !isInZdl).map(({ title }) => title))];
  if (missing.length === 0) return undefined;
  if (!hasZdl(graph)) return 'Without a ZDL, errors and states are not known.';
  return `${joined(missing, 'and')} ${missing.length === 1 ? 'is in no ZDL: its' : 'are in no ZDL: their'} errors and states are not known.`;
}

/** In which journeys something of a screen is, said only when the screen is in several. */
export const inJourneys = (screen: { journeys: string[] }, own: string[]): string | undefined => (screen.journeys.length > 1 && own.length > 0 ? `in ${joined(own, 'and')}` : undefined);

/** The journeys that go on by a link. Nothing says those of the detail of a list, when they are not the ones of both screens alone. */
export function journeysOn(graph: Graph, { from, to, kind, names }: Edge): string[] {
  if (kind === 'next') return names;
  const [own, next] = [from, to].map((id) => graph.screens.find((screen) => screen.id === id)?.journeys ?? []) as [string[], string[]];
  const shared = own.filter((journey) => next.includes(journey));
  return shared.length < own.length ? shared : [];
}

/** What its host opens for the icon of a diagram (spec:flows/navigation-map#nav-r19). None for what has no diagram. */
export function targetOf(of: Command | View | DomainEvent | undefined, kind: DiagramTarget['kind']): DiagramTarget | undefined {
  if (of?.diagram === undefined || of.zdl === undefined) return undefined;
  // A server of before does not say the service of a view: it is in its id.
  const service = 'service' in of && of.service ? of.service : of.id.split('.').at(-2);
  return { file: of.zdl.file, kind, name: kind === 'Event' ? of.name : [service, of.name].filter(Boolean).join('.') };
}

/** The ways on from a screen that are no action. */
export const ONWARDS: ReadonlyMap<string, string> = new Map([['open', 'Open one'], ['next', 'Go on']]);

/**
 * What a person asks for to go on to another screen without a command (spec:flows/navigation-map#nav-r23): the queries of that screen that are
 * not in this one, and what they need, such as what was chosen here. None when nothing says it.
 */
export function asksFor(graph: Graph, { from, to, kind }: Pick<Edge, 'from' | 'to' | 'kind'>): { name: string; needs: string } | undefined {
  if (kind !== 'next' && kind !== 'open') return undefined;
  const seen = new Set(graph.screens.find(({ id }) => id === from)?.views);
  const ids = graph.screens.find(({ id }) => id === to)?.views.filter((id) => !seen.has(id)) ?? [];
  const asked = graph.views.filter(({ id }) => ids.includes(id));
  if (asked.length === 0) return undefined;
  return { name: asked.map(({ label }) => label).join(', '), needs: [...new Set(asked.flatMap(({ input }) => input.map(({ name }) => name)))].join(', ') };
}

/** What is said of an origin. A newer one is a screen like another: the page says nothing of it that it does not know. */
export const ORIGIN_NOTES: ReadonlyMap<string, string> = new Map([['unnamed', 'without a name'], ['zdl', 'only in the ZDL']]);
