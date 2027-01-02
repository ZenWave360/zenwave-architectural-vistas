/*
 * What the page keeps of a host's payload. The JSON is trusted for its meaning but not for its completeness: `null` and nothing are the
 * same, one without an id is left out, and what the page does not know is ignored.
 */
import { readSettings, readTour } from './tour.ts';
import { isRecord, list, strings } from '@zenwave360/vistas-webview-bridge/read';
import { EDGE_KINDS, FLOW_KINDS, type Action, type Command, type DomainEvent, type Edge, type EdgeKind, type Field, type Flow, type FlowKind, type Reaction, type FieldsFrom, type Finding, type Fix, type Graph, type Operation, type Place, type Result, type Screen, type Sequence, type StatePayload, type Unused, type View } from './types.ts';

type Json = Record<string, unknown>;

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
const at = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 1 ? value : 1);

function readPlace(value: unknown): Place | undefined {
  if (!isRecord(value) || !text(value.file)) return undefined;
  return { file: value.file as string, line: at(value.line), column: at(value.column) };
}

const readFieldsFrom = ({ fieldsFrom }: Json): FieldsFrom => (fieldsFrom === 'zdl' || fieldsFrom === 'model' || fieldsFrom === null ? fieldsFrom : undefined);

function readField(value: Json, isInner = false): Field | undefined {
  const name = text(value.name);
  if (!name) return undefined;
  const { origin } = value;
  return {
    name,
    title: text(value.title) ?? name,
    type: text(value.type),
    isList: value.isList === true,
    required: value.required === true,
    values: strings(value.values),
    fields: isInner ? [] : list(value.fields, (field) => readField(field, true)),
    description: text(value.description),
    origin: origin === 'shown' || origin === 'typed' || origin === 'missing' ? origin : undefined,
  };
}

function readScreen(value: Json): Screen | undefined {
  const id = text(value.id);
  if (!id) return undefined;
  return {
    id,
    actor: text(value.actor),
    actorTitle: text(value.actorTitle),
    title: text(value.title) ?? id,
    origin: text(value.origin) ?? 'model',
    isEntry: value.isEntry === true,
    views: strings(value.views),
    actions: strings(value.actions),
    journeys: strings(value.journeys),
    sources: list(value.sources, readPlace),
  };
}

function readResult(value: Json): Result | undefined {
  const name = text(value.name);
  if (!name) return undefined;
  return {
    kind: text(value.kind) ?? 'event',
    name,
    title: text(value.title) ?? name,
    description: text(value.description),
    to: text(value.to),
    staysOnForm: value.staysOnForm === true,
    page: text(value.page),
    arrival: text(value.arrival),
    isFailure: value.isFailure === true || value.kind === 'error',
  };
}

function readAction(value: Json): Action | undefined {
  const [id, screen] = [text(value.id), text(value.screen)];
  if (!id || !screen) return undefined;
  const name = text(value.name) ?? id;
  return {
    id,
    screen,
    command: text(value.command),
    module: text(value.module),
    service: text(value.service),
    aggregate: text(value.aggregate),
    name,
    title: text(value.label) ?? text(value.title) ?? name,
    description: text(value.description),
    isInZdl: value.isInZdl !== false,
    fieldsFrom: readFieldsFrom(value),
    states: strings(value.states),
    input: list(value.input, (field) => readField(field)),
    results: list(value.results, readResult),
    journeys: strings(value.journeys),
    sources: list(value.sources, readPlace),
    zdl: readPlace(value.zdl),
  };
}

function readView(value: Json): View | undefined {
  const id = text(value.id);
  if (!id) return undefined;
  const name = text(value.name) ?? id;
  return {
    id,
    service: text(value.service),
    name,
    label: text(value.label) ?? name,
    title: text(value.title) ?? name,
    description: text(value.description),
    kind: text(value.kind),
    type: text(value.type),
    fieldsFrom: readFieldsFrom(value),
    input: list(value.input, (field) => readField(field)),
    output: list(value.output, (field) => readField(field)),
    sources: list(value.sources, readPlace),
    zdl: readPlace(value.zdl),
    diagram: text(value.diagram),
  };
}

/** What a command and an event have alike. */
function readBehind(value: Json) {
  const id = text(value.id);
  if (!id) return undefined;
  const name = text(value.name) ?? id;
  return {
    id,
    module: text(value.module),
    name,
    title: text(value.title) ?? name,
    description: text(value.description),
    fieldsFrom: readFieldsFrom(value),
    sources: list(value.sources, readPlace),
    zdl: readPlace(value.zdl),
    diagram: text(value.diagram),
  };
}

function readCommand(value: Json): Command | undefined {
  const alike = readBehind(value);
  return alike && { ...alike, service: text(value.service), aggregate: text(value.aggregate), input: list(value.input, (field) => readField(field)), actions: strings(value.actions) };
}

function readReaction(value: Json): Reaction | undefined {
  const [kind, place] = [text(value.kind), readPlace(value.place)];
  if (!kind || !place) return undefined;
  return { kind, flow: text(value.flow), module: text(value.module), service: text(value.service), command: text(value.command), place };
}

function readEvent(value: Json): DomainEvent | undefined {
  const alike = readBehind(value);
  return alike && { ...alike, isFailure: value.isFailure === true, fields: list(value.fields, (field) => readField(field)), reactions: list(value.reactions, readReaction) };
}

function readFlow(value: Json): Flow | undefined {
  const [from, to] = [text(value.from), text(value.to)];
  if (!from || !to || !FLOW_KINDS.includes(value.kind as FlowKind)) return undefined;
  return { from, to, kind: value.kind as FlowKind };
}

function readSequence(value: Json): Sequence | undefined {
  const name = text(value.name);
  return name ? { name, file: text(value.file), actor: text(value.actor), steps: strings(value.steps) } : undefined;
}

function readEdge(value: Json): Edge | undefined {
  const [from, to] = [text(value.from), text(value.to)];
  if (!from || !to || !EDGE_KINDS.includes(value.kind as EdgeKind)) return undefined;
  return { from, to, kind: value.kind as EdgeKind, names: strings(value.names) };
}

function readOperation(value: Json): Operation | undefined {
  const name = text(value.name);
  return name ? { name, title: text(value.title) ?? name, description: text(value.description), isQuery: value.isQuery === true } : undefined;
}

function readUnused(value: Json): Unused | undefined {
  const [id, service] = [text(value.id), text(value.service)];
  if (!id || !service) return undefined;
  return { id, module: text(value.module) ?? '', service, description: text(value.description), operations: list(value.operations, readOperation), zdl: readPlace(value.zdl) };
}

function readFix(value: unknown): Fix | undefined {
  if (!isRecord(value)) return undefined;
  return { title: text(value.title) ?? 'A correction', texts: list(value.edits, (edit) => text(edit.newText)) };
}

function readFinding(value: Json): Finding | undefined {
  const message = text(value.message);
  if (!message) return undefined;
  return { ruleId: text(value.ruleId) ?? '', severity: text(value.severity) ?? 'info', message, screen: text(value.screen), action: text(value.action), unused: text(value.unused), place: readPlace(value), zdl: readPlace(value.zdl), fix: readFix(value.fix) };
}

/** One of each id: two cards with the same one could not be told apart. */
function unique<T extends { id: string }>(all: T[]): T[] {
  return [...new Map(all.map((one) => [one.id, one])).values()];
}

/** What is related to something that is not there is left out, so the page never looks for it. */
export function readGraph(value: Json): Graph {
  const views = unique(list(value.views, readView));
  const known = new Set(views.map((view) => view.id));
  const screens = unique(list(value.screens, readScreen));
  const ids = new Set(screens.map((screen) => screen.id));
  const actions = unique(list(value.actions, readAction)).filter((action) => ids.has(action.screen));
  const own = new Map(actions.map((action) => [action.id, action]));
  const cards = new Set([...ids, ...own.keys()]);
  const commands = unique(list(value.commands, readCommand)).map((command) => ({ ...command, actions: command.actions.filter((id) => own.has(id)) }));
  const events = unique(list(value.events, readEvent));
  // The kind of a flow says what is at each end: two things of another kind may have the same id.
  const ends = { command: new Set(commands.map(({ id }) => id)), event: new Set(events.map(({ id }) => id)), view: known };
  const flows = list(value.flows, readFlow).filter(({ from, to, kind }) => ends[kind === 'publishes' || kind === 'shows' ? 'command' : 'event'].has(from)
    && ends[kind === 'publishes' ? 'event' : kind === 'triggers' ? 'command' : 'view'].has(to));
  return {
    screens: screens.map((screen) => ({ ...screen, views: screen.views.filter((id) => known.has(id)), actions: actions.filter((action) => action.screen === screen.id).map((action) => action.id) })),
    sequences: list(value.sequences, readSequence).map((one) => ({ ...one, steps: one.steps.filter((id) => cards.has(id)) })).filter(({ steps }) => steps.length > 0),
    actions,
    views,
    commands,
    events,
    flows,
    edges: list(value.edges, readEdge).filter((edge) => cards.has(edge.from) && cards.has(edge.to)),
    unused: unique(list(value.unused, readUnused)).filter((one) => !cards.has(one.id)),
    findings: list(value.findings, readFinding),
    files: list(value.files, (file) => (text(file.file) ? { file: file.file as string, state: text(file.state) ?? 'read' } : undefined)),
  };
}

/** The state in a payload, or undefined when it is not one: without a revision it cannot be told from an older one. */
export function readState(payload: unknown): StatePayload | undefined {
  if (!isRecord(payload) || typeof payload.revision !== 'number' || !Number.isFinite(payload.revision)) return undefined;
  const { graph, focus, tour, tourSettings, canOpenDiagrams } = payload;
  return {
    revision: payload.revision,
    ...(typeof payload.title === 'string' ? { title: payload.title } : {}),
    ...(isRecord(graph) ? { graph: readGraph(graph) } : {}),
    ...(typeof focus === 'string' || focus === null ? { focus } : {}),
    ...(tour === undefined ? {} : { tour: readTour(tour) ?? null }),
    ...(isRecord(tourSettings) ? { tourSettings: readSettings(tourSettings) } : {}),
    ...(typeof canOpenDiagrams === 'boolean' ? { canOpenDiagrams } : {}),
  };
}

export function readError(payload: unknown): string {
  return isRecord(payload) && typeof payload.message === 'string' && payload.message ? payload.message : 'The navigation map could not be read.';
}
