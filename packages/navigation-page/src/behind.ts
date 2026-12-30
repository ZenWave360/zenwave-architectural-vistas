/*
 * What is behind the screens: below each one its read models, and below each form its command and the events after it
 * (spec:flows/navigation-map#nav-r20). Pure. One is drawn below every card that has it, so an id may be in several notes.
 */
import type { Action, Graph, Screen } from './types.ts';

export type NoteKind = 'command' | 'view' | 'event';

export interface Note {
  /** Its own on the map. */
  key: string;
  /** What the page calls it wherever it is: `command:Orders.OrderService.placeOrder`. */
  id: string;
  kind: NoteKind;
  /** The card that it is below, by its place on the map. None for what no person asks for nor sees. */
  card?: string;
  /** What that card is, when it is on the map more than once. */
  of?: string;
  /** What is by itself after an event is further inside. */
  depth: number;
  /** The note above leads to it. */
  follows: boolean;
}

/** What goes below a card: the read models or the command, and the events. */
export interface Column {
  upper: Note[];
  lower: Note[];
}

export const idOf = (kind: NoteKind, id: string) => `${kind}:${id}`;

export function noteOf(id: string): { kind: NoteKind; id: string } | undefined {
  const match = /^(command|view|event):(.+)$/s.exec(id);
  return match ? { kind: match[1] as NoteKind, id: match[2]! } : undefined;
}

export const hasBehind = (graph: Graph) => graph.commands.length + graph.events.length > 0;

/** The ids of everything that is behind the screens. */
export const behindOf = (graph: Graph): string[] => [
  ...graph.commands.map(({ id }) => idOf('command', id)), ...graph.views.map(({ id }) => idOf('view', id)), ...graph.events.map(({ id }) => idOf('event', id)),
];

/** Below each card, by its id, and what is below none, in columns too. */
export function columnsBelow(graph: Graph): { below: Map<string, Column>; loose: Column[] } {
  const [published, triggered, updated, shown] = (['publishes', 'triggers', 'updates', 'shows'] as const).map((kind) => {
    const all = new Map<string, string[]>();
    for (const flow of graph.flows) if (flow.kind === kind) all.set(flow.from, [...(all.get(flow.from) ?? []), flow.to]);
    return all;
  }) as [Map<string, string[]>, Map<string, string[]>, Map<string, string[]>, Map<string, string[]>];
  const known = { command: new Set(graph.commands.map(({ id }) => id)), event: new Set(graph.events.map(({ id }) => id)), view: new Set(graph.views.map(({ id }) => id)) };
  const placed = new Set<string>();
  const note = (kind: NoteKind, id: string, card: string | undefined, place: string, depth = 0, follows = false): Note => {
    placed.add(idOf(kind, id));
    return { key: `${idOf(kind, id)}@${place}`, id: idOf(kind, id), kind, card, depth, follows };
  };

  /** The events of a command, each with what it sets off by itself. */
  const after = (command: string, card: string | undefined, place: string, depth = 0, seen = new Set([command])): Note[] =>
    (published.get(command) ?? []).filter((event) => known.event.has(event)).flatMap((event, index) => {
      if (seen.has(event)) return [];
      seen.add(event);
      const next = (triggered.get(event) ?? []).filter((one) => known.command.has(one) && !seen.has(one));
      next.forEach((one) => seen.add(one));
      return [
        note('event', event, card, place, depth, index === 0 && depth > 0),
        ...next.flatMap((one) => [note('command', one, card, place, depth + 1, true), ...after(one, card, place, depth + 1, seen)]),
      ];
    });

  const onScreen = new Set(graph.screens.flatMap(({ views }) => views));
  const below = new Map<string, Column>();
  for (const { id, command } of graph.actions) {
    if (command === undefined || !known.command.has(command)) continue;
    // What it returns goes at the end of its own column when no screen has it.
    const output = (shown.get(command) ?? []).filter((view) => known.view.has(view) && !onScreen.has(view));
    below.set(id, { upper: [note('command', command, id, id)], lower: [...after(command, id, id), ...output.map((view) => note('view', view, id, id))] });
  }
  const fromCommand = new Set([...published.values()].flat());
  // What comes from outside, or from another model, is below the read model that it feeds.
  const outside = graph.events.filter(({ id }) => !fromCommand.has(id));
  for (const screen of graph.screens) {
    const views = screen.views.filter((view) => known.view.has(view));
    const events = outside.filter(({ id }) => (updated.get(id) ?? []).some((view) => views.includes(view)));
    if (views.length > 0) below.set(screen.id, { upper: views.map((view) => note('view', view, screen.id, screen.id)), lower: events.map(({ id }) => note('event', id, screen.id, screen.id)) });
  }

  const loose: Column[] = [];
  const isLoose = (kind: NoteKind, id: string) => !placed.has(idOf(kind, id));
  // First what another one sets off is not a start.
  const setOff = new Set([...triggered.values()].flat());
  for (const { id } of [...graph.commands].sort((a, b) => Number(setOff.has(a.id)) - Number(setOff.has(b.id)))) {
    if (isLoose('command', id)) loose.push({ upper: [note('command', id, undefined, 'loose')], lower: after(id, undefined, 'loose') });
  }
  for (const { id } of graph.events) {
    if (!isLoose('event', id)) continue;
    const views = (updated.get(id) ?? []).filter((view) => known.view.has(view) && isLoose('view', view));
    const next = (triggered.get(id) ?? []).filter((command) => known.command.has(command));
    loose.push({ upper: views.map((view) => note('view', view, undefined, 'loose')), lower: [note('event', id, undefined, 'loose'), ...next.map((command) => note('command', command, undefined, `loose ${id}`, 1, true))] });
  }
  for (const { id } of graph.views) if (isLoose('view', id)) loose.push({ upper: [note('view', id, undefined, 'loose')], lower: [] });
  return { below, loose };
}

export interface Link {
  /** The keys of two notes. */
  from: string;
  to: string;
  kind: 'shows' | 'updates';
}

/**
 * The arrows to the read models: out of the command or out of the event, as the event model says it. One that is below a form goes to the
 * read model of the screen where that form leads.
 */
export function linksOf(graph: Graph, notes: (Note & { row?: number; column?: number })[]): Link[] {
  const cardOf = ({ of, card }: Note) => of ?? card;
  const actions = new Map(graph.actions.map((action) => [action.id, action]));
  const actors = new Map(graph.screens.map(({ id, actor }) => [id, actor]));
  const byId = new Map<string, typeof notes>();
  for (const note of notes) byId.set(note.id, [...(byId.get(note.id) ?? []), note]);
  const links = new Map<string, Link>();
  for (const { from, to, kind } of graph.flows) {
    if (kind !== 'shows' && kind !== 'updates') continue;
    const targets = byId.get(idOf('view', to)) ?? [];
    for (const source of byId.get(idOf(kind === 'shows' ? 'command' : 'event', from)) ?? []) {
      const own = cardOf(source);
      const action = own === undefined ? undefined : actions.get(own);
      const leads = new Set(action?.results.map((result) => result.to));
      // Where the form leads, or else its own screen, or another of the same person. One of another person only when there is no other.
      const isOf = (test: (screen: string) => boolean) => targets.filter((note) => cardOf(note) !== undefined && test(cardOf(note)!));
      const ways = action
        ? [isOf((card) => card === action.id), isOf((card) => leads.has(card)), isOf((card) => card === action.screen), isOf((card) => actors.get(card) === actors.get(action.screen)).slice(0, 1)]
        : [targets.filter(({ card }) => card === source.card)];
      for (const target of nearest(source, ways.find((all) => all.length > 0) ?? targets.slice(0, 1))) links.set(`${source.key} ${target.key}`, { from: source.key, to: target.key, kind });
    }
  }
  return [...links.values()];
}

/** Of the ones that are the same card in several sequences, the next one in the sequence of the source. */
function nearest<T extends Note & { row?: number; column?: number }>(source: T, targets: T[]): T[] {
  const cards = new Map<string | undefined, T[]>();
  for (const target of targets) cards.set(target.of ?? target.card, [...(cards.get(target.of ?? target.card) ?? []), target]);
  return [...cards.values()].map((same) => {
    const row = same.filter((target) => target.row === source.row);
    return row.find((target) => target.column! > source.column!) ?? row.at(-1) ?? same[0]!;
  });
}

const screenOf = (graph: Graph, test: (screen: Screen) => boolean) => graph.screens.find(test)?.id;
const actionOf = (graph: Graph, test: (action: Action) => boolean) => graph.actions.find(test)?.id;

/** The card that says the most of something behind the screens, for when that is not drawn. */
export function cardAbove(graph: Graph, id: string): string | undefined {
  const note = noteOf(id);
  if (!note) return undefined;
  if (note.kind === 'command') return actionOf(graph, ({ command }) => command === note.id);
  const screen = note.kind === 'view' ? screenOf(graph, ({ views }) => views.includes(note.id)) : undefined;
  if (screen !== undefined) return screen;
  const { below } = columnsBelow(graph);
  return [...below].find(([, column]) => column.lower.some((one) => one.id === id))?.[0];
}
