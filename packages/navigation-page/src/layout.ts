/*
 * Where each card goes and by where each arrow runs. Pure, and from the graph and the shape of the window only: the same map is always drawn
 * the same (spec:flows/navigation-map#nav-r10).
 *
 * All the cards have one size and are in the columns of one grid, so the gaps between columns run free from top to bottom, and the one above
 * each row from side to side. The arrows go by those gaps and never behind a card.
 *
 * Each sequence of an actor has a row of its own that starts at the left, with its title (spec:flows/navigation-map#nav-r21). A screen that is
 * in several sequences has a card in each.
 *
 * A band can be open: what is behind its screens is below each card, and each form has a column of its own (spec:flows/navigation-map#nav-r20).
 */
import { cardAbove, columnsBelow, hasBehind, noteOf, type Column, type Link, type Note } from './behind.ts';
import type { Edge, Graph } from './types.ts';

/** The size of every card, whatever is in it. */
export const CARD = { w: 360, h: 392 };
const GAP = 100;
const PITCH = CARD.w + GAP;
/** Room at the left for the arrows that come from another row. */
const PAD = 80;
const BAND_TITLE = 62;
/** The gap above each row, for the arrows. */
const CHANNEL = 64;
const BAND_GAP = 56;
/** The title of a sequence, above its row. */
const SEQUENCE_TITLE = 48;
/** Above it, and between it and its cards: few arrows go that way in a sequence. */
const SEQUENCE_TOP = 18;
const SEQUENCE_CHANNEL = 36;
const SEQUENCE_GAP = 40;
const FORM_GAP = 30;
const BAND_END = 34;

/** The size of what is behind the screens: a command, a read model or an event. As in page.css. */
export const NOTE = { w: CARD.w, h: 92 };
const NOTE_GAP = 14;
/** Between two when one leads to the other. */
const NOTE_STEP = 34;
const NOTE_INSET = 26;
/** Below the cards, for the arrows to the read models. */
const NOTE_CHANNEL = 74;
const LANE_GAP = 46;

/** The shapes that the whole map tries to have. A few, so that the cards do not move with each pixel of a window that changes its size. */
const SHAPES = [0.6, 0.9, 1.25, 1.6];

export const shapeFor = ({ w, h }: Size): number => {
  const shape = h > 0 ? w / h : SHAPES.at(-1)!;
  return SHAPES.reduce((best, one) => (Math.abs(one - shape) < Math.abs(best - shape) ? one : best));
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  column: number;
  row: number;
}

export interface Band {
  /** The actor, `unused` for what no journey uses, or none for the screens without an actor. */
  key: string;
  kind: 'actor' | 'unused' | 'loose';
  title: string;
  /** Whether what is behind its screens is drawn, or undefined when there is nothing. */
  isOpen?: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapLayout {
  bands: Band[];
  boxes: Map<string, Box>;
  /** What each of the boxes is, by its key: the id of the card, which the first of them has as its key. */
  cards: Map<string, string>;
  titles: { key: string; title: string; x: number; y: number; w: number }[];
  /** The middle of the gap above each row. */
  channels: number[];
  /** What is behind the screens of the open bands, by its key. */
  notes: Map<string, Note & Box>;
  /** The middle of the gap below the cards of each row. */
  below: number[];
  width: number;
  height: number;
}

/** What stays together: a screen with its forms beside it, or a card alone. */
interface Block {
  card: string;
  forms: string[];
}

interface Section {
  key: string;
  kind: Band['kind'];
  title: string;
  sequences: { title: string; steps: string[] }[];
  /** What is in none. */
  blocks: Block[];
  isOpen?: boolean;
}

/** The bands that are open, by their keys. */
export type Open = ReadonlySet<string>;
const NONE: Open = new Set();

/** One section for each actor, in the order of the graph, with its sequences. The detail of a list goes after the screen that opens it. */
export function sectionsOf(graph: Graph): Section[] {
  const actors = [...new Set(graph.screens.map((screen) => screen.actor))];
  const opened = new Map<string, string[]>();
  const placed = new Set<string>();
  const details = new Set(graph.screens.filter((screen) => screen.origin === 'zdl').map((screen) => screen.id));
  for (const { from, to, kind } of graph.edges) {
    if (kind !== 'open' || !details.has(to) || placed.has(to) || details.has(from)) continue;
    placed.add(to);
    opened.set(from, [...(opened.get(from) ?? []), to]);
  }
  const screens = new Map(graph.screens.map((screen) => [screen.id, screen]));
  const inSequence = new Set(graph.sequences.flatMap(({ steps }) => steps));
  const sections: Section[] = actors.map((actor) => {
    const sequences = graph.sequences.filter((one) => one.actor === actor).map(({ name, steps }) => ({ title: name, steps: [...steps] }));
    // A detail that no sequence has is at the end of the first one with its list.
    for (const [list, details] of opened) {
      const first = sequences.find(({ steps }) => steps.includes(list));
      if (!first) continue;
      first.steps.push(...details);
      details.forEach((id) => inSequence.add(id));
    }
    const own = graph.screens.filter((screen) => screen.actor === actor && !placed.has(screen.id));
    const blocks = own.flatMap((screen) => [screen.id, ...(opened.get(screen.id) ?? [])]).filter((id) => !inSequence.has(id)).map((id) => ({ card: id, forms: screens.get(id)!.actions }));
    return { key: `actor:${actor ?? ''}`, kind: 'actor', title: graph.screens.find((screen) => screen.actor === actor)!.actorTitle ?? actor ?? 'Screens', sequences, blocks };
  });
  if (graph.unused.length > 0) sections.push({ key: 'unused', kind: 'unused', title: 'In no journey', sequences: [], blocks: graph.unused.map(({ id }) => ({ card: id, forms: [] })) });
  return sections;
}

const columnsOf = (block: Block, isOpen = false) => (block.forms.length === 0 ? 1 : isOpen ? 1 + block.forms.length : 2);

function rowsOf(blocks: Block[], columns: number, isOpen = false): Block[][] {
  const rows: Block[][] = [];
  let used = Infinity;
  for (const block of blocks) {
    if (used + columnsOf(block, isOpen) > columns) {
      rows.push([]);
      used = 0;
    }
    rows.at(-1)!.push(block);
    used += columnsOf(block, isOpen);
  }
  return rows;
}

/** The notes of a row, below its cards: first the read models and the commands, and below all of them the events. */
function placeNotes(layout: MapLayout, columns: [number, Column | undefined][], row: number, y: number): number {
  const lane = (of: 'upper' | 'lower', top: number) => {
    let end = top;
    for (const [column, notes] of columns) {
      let at = top;
      notes?.[of].forEach((note, index) => {
        if (index > 0) at += note.follows ? NOTE_STEP : NOTE_GAP;
        const inset = Math.min(note.depth, 4) * NOTE_INSET;
        layout.notes.set(note.key, { ...note, x: PAD + column * PITCH + inset, y: at, w: NOTE.w - inset, h: NOTE.h, column, row });
        at += NOTE.h;
      });
      end = Math.max(end, at);
    }
    return end;
  };
  const upper = lane('upper', y);
  return columns.some(([, notes]) => notes && notes.lower.length > 0) ? lane('lower', upper > y ? upper + LANE_GAP : y) : upper;
}

function arrange(sections: Section[], columns: number, { below, loose }: ReturnType<typeof columnsBelow>): MapLayout {
  const layout: MapLayout = { bands: [], boxes: new Map(), cards: new Map(), titles: [], channels: [], notes: new Map(), below: [], width: 0, height: 0 };
  let y = 0;
  const put = (id: string, box: Omit<Box, 'w' | 'h'>): string => {
    let key = id;
    for (let again = 2; layout.boxes.has(key); again += 1) key = `${id}@${again}`;
    layout.boxes.set(key, { ...box, ...CARD });
    layout.cards.set(key, id);
    return key;
  };
  /** What is behind a card, below that one of its places. */
  const belowOf = (key: string): Column | undefined => {
    const id = layout.cards.get(key)!;
    const own = below.get(id);
    if (!own || key === id) return own;
    const here = (note: Note): Note => ({ ...note, key: `${note.id}@${key}`, card: key, of: id });
    return { upper: own.upper.map(here), lower: own.lower.map(here) };
  };
  for (const section of sections) {
    const top = y;
    let right = 0;
    y += BAND_TITLE;
    if (section.kind === 'loose' && section.isOpen) {
      for (let first = 0; first < loose.length; first += columns) {
        const own = loose.slice(first, first + columns);
        const row = layout.channels.length;
        layout.channels.push(y + CHANNEL / 2 - 6);
        layout.below.push(y + CHANNEL / 2 - 6);
        y = placeNotes(layout, own.map((notes, column) => [column, notes]), row, y + CHANNEL);
        right = Math.max(right, PAD + own.length * PITCH);
      }
    }
    section.sequences.forEach(({ title, steps }, index) => {
      if (index > 0) y += SEQUENCE_GAP;
      y += SEQUENCE_TOP;
      layout.titles.push({ key: `${section.key} ${index}`, title, x: PAD, y, w: Math.max(steps.length, 2) * PITCH - GAP });
      y += SEQUENCE_TITLE;
      const row = layout.channels.length;
      layout.channels.push(y + SEQUENCE_CHANNEL / 2 - 4);
      y += SEQUENCE_CHANNEL;
      const keys = steps.map((id, column) => put(id, { x: PAD + column * PITCH, y, column, row }));
      right = Math.max(right, PAD + steps.length * PITCH);
      y += CARD.h;
      layout.below.push(y + NOTE_CHANNEL / 2);
      if (section.isOpen && steps.some((id) => below.has(id))) y = placeNotes(layout, keys.map((key, column) => [column, belowOf(key)]), row, y + NOTE_CHANNEL);
    });
    if (section.sequences.length > 0 && section.blocks.length > 0) y += SEQUENCE_GAP;
    for (const blocks of rowsOf(section.blocks, columns, section.isOpen)) {
      const row = layout.channels.length;
      layout.channels.push(y + CHANNEL / 2 - 6);
      y += CHANNEL;
      let column = 0;
      const place = (id: string, down: number) => put(id, { x: PAD + column * PITCH, y: y + down * (CARD.h + FORM_GAP), column, row });
      const cards: string[] = [];
      for (const block of blocks) {
        place(block.card, 0);
        column += 1;
        cards.push(block.card);
        if (section.isOpen) block.forms.forEach((form) => { place(form, 0); column += 1; });
        else {
          block.forms.forEach(place);
          if (block.forms.length > 0) column += 1;
        }
        cards.push(...block.forms);
      }
      right = Math.max(right, PAD + column * PITCH);
      const most = section.isOpen ? 1 : Math.max(1, ...blocks.map(({ forms }) => forms.length));
      y += most * (CARD.h + FORM_GAP) - FORM_GAP;
      layout.below.push(y + NOTE_CHANNEL / 2);
      if (section.isOpen && cards.some((id) => below.has(id))) y = placeNotes(layout, cards.map((id) => [layout.boxes.get(id)!.column, below.get(id)]), row, y + NOTE_CHANNEL);
    }
    y += BAND_END;
    layout.bands.push({ key: section.key, kind: section.kind, title: section.title, isOpen: section.isOpen, x: 0, y: top, w: right, h: y - top });
    layout.width = Math.max(layout.width, right);
    layout.height = y;
    y += BAND_GAP;
  }
  // The bands are as wide as the map, so an arrow of one row to another never leaves its band.
  layout.bands.forEach((band) => { band.w = layout.width; });
  return layout;
}

export interface Lane {
  key: string;
  kind: Band['kind'];
  title: string;
  /** How many sequences it has, or cards when it has none. */
  count: number;
}

/**
 * Who has a lane, to choose from (spec:flows/navigation-map#nav-r24). None when there is only one, nor for a server that says no sequences.
 */
export function lanesOf(graph: Graph): Lane[] {
  if (graph.sequences.length === 0) return [];
  const lanes = sectionsOf(graph).map(({ key, kind, title, sequences, blocks }): Lane => ({ key, kind, title, count: sequences.length || blocks.length }));
  const loose = hasBehind(graph) ? columnsBelow(graph).loose.length : 0;
  if (loose > 0) lanes.push({ key: 'loose', kind: 'loose', title: 'By itself', count: loose });
  return lanes.length > 1 ? lanes : [];
}

/** The choice of every actor at once. */
export const ALL_ACTORS = 'all';

/** The lanes that are drawn when one of `lanes`, or all the actors, is chosen: the first one while nothing that there is was chosen. */
export function lanesShown(lanes: readonly Lane[], chosen: string | undefined): { chosen: string; open: Open } {
  const actors = lanes.filter(({ kind }) => kind === 'actor');
  if (chosen === ALL_ACTORS && actors.length > 1) return { chosen, open: new Set(actors.map(({ key }) => key)) };
  const key = lanes.some((lane) => lane.key === chosen) ? chosen! : lanes[0]!.key;
  return { chosen: key, open: new Set([key]) };
}

/** The lane where a card, or what is behind one, is drawn. */
export function laneOf(graph: Graph, id: string): string | undefined {
  const card = noteOf(id) ? cardAbove(graph, id) : id;
  if (card === undefined) return 'loose';
  const screen = graph.actions.find((action) => action.id === card)?.screen ?? card;
  const own = graph.screens.find((one) => one.id === screen);
  return own ? `actor:${own.actor ?? ''}` : graph.unused.some((one) => one.id === card) ? 'unused' : undefined;
}

/** A row goes on below when that makes the whole map easier to see: one actor with a hundred screens would be a line. */
export function layoutOf(graph: Graph, shape: number, open: Open = NONE, lanes?: ReadonlySet<string>): MapLayout {
  // A server that does not say what is behind the screens has only the screens.
  const behind: ReturnType<typeof columnsBelow> = hasBehind(graph) ? columnsBelow(graph) : { below: new Map(), loose: [] };
  const sections = sectionsOf(graph).filter(({ key }) => !lanes || lanes.has(key));
  for (const section of sections) {
    if ([...section.sequences.flatMap(({ steps }) => steps), ...section.blocks.flatMap(({ card, forms }) => [card, ...forms])].some((id) => behind.below.has(id))) section.isOpen = open.has(section.key);
  }
  // Without a screen or a form there is no card to put them below.
  if (behind.loose.length > 0 && (!lanes || lanes.has('loose'))) sections.push({ key: 'loose', kind: 'loose', title: 'By itself', sequences: [], blocks: [], isOpen: open.has('loose') });
  // A sequence is never cut, so the others may be as long.
  const sequence = Math.max(0, ...sections.flatMap(({ sequences }) => sequences.map(({ steps }) => steps.length)));
  if (sequence > 0) return arrange(sections, Math.max(3, sequence), behind);
  const longest = Math.max(1, ...sections.map((section) => section.blocks.reduce((sum, block) => sum + columnsOf(block, section.isOpen), section.kind === 'loose' && section.isOpen ? behind.loose.length : 0)));
  let best: MapLayout | undefined;
  let size = Infinity;
  for (let columns = Math.min(2, longest); columns <= longest; columns += 1) {
    const layout = arrange(sections, columns, behind);
    const now = Math.max(layout.width / shape, layout.height);
    if (now < size) [best, size] = [layout, now];
    // From here on it only gets wider.
    if (layout.width / shape > layout.height) break;
  }
  return best!;
}

// ---- the arrows

/** An arrow between two cards, or to a read model. */
export type Arrow = Edge | Link;

export interface Route<A extends Arrow = Arrow> {
  edge: A;
  /** The corners, from the first point to the tip of the arrow. */
  points: [number, number][];
}

interface Run {
  route: number;
  from: number;
  to: number;
}

/** A lane for each run of a gap, so that two that pass the same place are never one over the other. */
function lanes(runs: Run[]): { lane: Map<number, number>; count: number } {
  const ends: number[] = [];
  const lane = new Map<number, number>();
  for (const run of [...runs].sort((a, b) => a.from - b.from || a.to - b.to || a.route - b.route)) {
    let free = ends.findIndex((end) => end < run.from - 6);
    if (free < 0) free = ends.length;
    ends[free] = run.to;
    lane.set(run.route, free);
  }
  return { lane, count: ends.length };
}

function group<K>(map: Map<K, Run[]>, key: K, route: number, a: number, b: number) {
  const runs = map.get(key) ?? [];
  runs.push({ route, from: Math.min(a, b), to: Math.max(a, b) });
  map.set(key, runs);
}

/** Where it arrives, from the top, or from the bottom when it comes back from the right. Each kind has its own place. */
const ARRIVES = { action: 20, success: 20, failure: 36, open: 52, next: 68, shows: NOTE.h / 2, updates: NOTE.h / 2 } as const;
const LEAVES = { success: 32, failure: 16 } as const;

/** The gap at the right of a column. The one at its left is that of the column before; before the first there is -1. */
const gutter = (column: number) => PAD + column * PITCH + CARD.w + GAP / 2;
const FIRST_GUTTER = PAD / 2;
const gutterX = (column: number) => (column < 0 ? FIRST_GUTTER : gutter(column));

/** The arrows of two notes go by the gap below the cards of a row, and the others by the one above. */
const BELOW = 0.5;

/**
 * The arrows between the places of the cards. One is drawn in each sequence that has both ends, to the next one of its target, and
 * between the first ones when no sequence has both.
 */
export function edgesOn(edges: Edge[], { boxes, cards }: Pick<MapLayout, 'boxes' | 'cards'>): Edge[] {
  const places = new Map<string, string[]>();
  for (const [key, id] of cards) places.set(id, [...(places.get(id) ?? []), key]);
  return edges.flatMap((edge) => {
    const [from, to] = [places.get(edge.from) ?? [], places.get(edge.to) ?? []];
    if (from.length === 0 || to.length === 0) return [];
    const drawn: Edge[] = [];
    for (const row of new Set(from.map((key) => boxes.get(key)!.row))) {
      const inRow = (keys: string[]) => keys.filter((key) => boxes.get(key)!.row === row);
      const [own, targets] = [inRow(from), inRow(to)];
      const at = (key: string) => boxes.get(key)!.column;
      const onwards = own.flatMap((key, index) => {
        const next = targets.find((target) => at(target) > at(key));
        // The next time that it is there has its own.
        return next === undefined || (own[index + 1] !== undefined && at(own[index + 1]!) < at(next)) ? [] : [{ ...edge, from: key, to: next }];
      });
      if (onwards.length > 0) drawn.push(...onwards);
      else if (targets.length > 0) drawn.push({ ...edge, from: own.at(-1)!, to: targets.at(-1)! });
    }
    return drawn.length > 0 ? drawn : [{ ...edge, from: from[0]!, to: to[0]! }];
  });
}

/** Those of the cards, and `links` between the notes: they share the gaps between columns, so none is over another. */
export function routesOf(edges: Edge[], { boxes, channels, notes, below }: Pick<MapLayout, 'boxes' | 'channels'> & Partial<Pick<MapLayout, 'notes' | 'below'>>, links: Link[] = []): Route[] {
  interface Plan { edge: Arrow; y1: number; y2: number; x1: number; x2: number; first: number; second: number; channel?: number }
  const plans: Plan[] = [];
  const vertical = new Map<number, Run[]>();
  const horizontal = new Map<number, Run[]>();
  const heightOf = (channel: number) => (Number.isInteger(channel) ? channels[channel]! : below![channel - BELOW]!);
  for (const edge of [...edges, ...links]) {
    const { kind } = edge;
    const isLink = kind === 'shows' || kind === 'updates';
    const [from, to] = isLink ? [notes?.get(edge.from), notes?.get(edge.to)] : [boxes.get(edge.from), boxes.get(edge.to)];
    if (!from || !to || from === to) continue;
    if (isLink && from.row === to.row && from.column === to.column) {
      // One above the other: round by the right.
      group(vertical, from.column, plans.length, from.y + from.h / 2, to.y + to.h / 2);
      plans.push({ edge, x1: from.x + from.w, y1: from.y + from.h / 2, x2: to.x + to.w, y2: to.y + to.h / 2, first: from.column, second: from.column });
      continue;
    }
    const isBack = to.row === from.row && to.column === from.column - 1;
    const isNext = to.row === from.row && to.column === from.column + 1;
    const y2 = isBack ? to.y + to.h - ARRIVES[kind] : to.y + ARRIVES[kind];
    const y1 = isLink ? from.y + from.h / 2 : kind === 'success' || kind === 'failure'
      ? from.y + from.h - LEAVES[kind]
      : kind === 'action'
        ? Math.min(Math.max(y2, from.y + 20), from.y + from.h - 56)
        : from.y + from.h / 2 + (kind === 'open' ? 0 : 16);
    const plan: Plan = isBack
      ? { edge, x1: from.x, y1, x2: to.x + to.w, y2, first: to.column, second: to.column }
      : { edge, x1: from.x + from.w, y1, x2: to.x, y2, first: from.column, second: to.column - 1 };
    const route = plans.length;
    if (isBack || isNext || plan.first === plan.second) group(vertical, plan.first, route, y1, y2);
    else {
      plan.channel = to.row + (isLink ? BELOW : 0);
      const y = heightOf(plan.channel);
      group(vertical, plan.first, route, y1, y);
      group(horizontal, plan.channel, route, gutterX(plan.first), gutterX(plan.second));
      // The second run of the same arrow: told apart by its number.
      group(vertical, plan.second, -route - 1, y, y2);
    }
    plans.push(plan);
  }
  const offsets = (runs: Map<number, Run[]>, room: (key: number) => number) => {
    const all = new Map<string, number>();
    for (const [key, own] of runs) {
      const { lane, count } = lanes(own);
      const step = Math.min(12, room(key) / Math.max(1, count - 1));
      for (const [route, index] of lane) all.set(`${key} ${route}`, (index - (count - 1) / 2) * step);
    }
    return all;
  };
  const across = offsets(vertical, (key) => (key < 0 ? PAD - 40 : GAP - 50));
  const along = offsets(horizontal, () => CHANNEL - 24);
  return plans.map(({ edge, x1, y1, x2, y2, first, second, channel }, route) => {
    const a = gutterX(first) + across.get(`${first} ${route}`)!;
    if (channel === undefined) return { edge, points: [[x1, y1], [a, y1], [a, y2], [x2, y2]] };
    const y = heightOf(channel) + along.get(`${channel} ${route}`)!;
    const b = gutterX(second) + across.get(`${second} ${-route - 1}`)!;
    return { edge, points: [[x1, y1], [a, y1], [a, y], [b, y], [b, y2], [x2, y2]] };
  });
}

/** A short arrow from one thing to the one above or below it, in the same column. */
export interface Drop {
  from: string;
  to: string;
  points: [number, number][];
}

/** From a form to its command, from a read model to its screen, from a command to its events, and to what an event sets off. */
export function dropsOf({ boxes, notes }: Pick<MapLayout, 'boxes' | 'notes'>): Drop[] {
  const drops: Drop[] = [];
  const columns = new Map<string, (Note & Box)[]>();
  for (const note of notes.values()) {
    const key = `${note.row} ${note.column}`;
    columns.set(key, [...(columns.get(key) ?? []), note]);
  }
  for (const own of columns.values()) {
    const [first] = own;
    const x = first!.x + CARD.w / 2;
    const card = first!.card === undefined ? undefined : boxes.get(first!.card);
    if (card && first!.kind === 'command') drops.push({ from: first!.card!, to: first!.key, points: [[x, card.y + card.h], [x, first!.y]] });
    if (card && first!.kind === 'view') drops.push({ from: first!.key, to: first!.card!, points: [[x, first!.y], [x, card.y + card.h]] });
    own.forEach((note, index) => {
      const before = own[index - 1];
      const isPublished = before === first && first!.kind === 'command' && first!.depth === 0 && note.kind === 'event';
      if (before && (note.follows || isPublished)) drops.push({ from: before.key, to: note.key, points: [[x, before.y + before.h], [x, note.y]] });
    });
  }
  return drops;
}

/** The corners as an SVG path, rounded. */
export function pathOf(points: [number, number][], radius = 14): string {
  const [start, ...rest] = points;
  let path = `M${start![0]} ${start![1]}`;
  rest.forEach(([x, y], index) => {
    const next = rest[index + 1];
    const [px, py] = points[index]!;
    if (!next) {
      path += `L${x} ${y}`;
      return;
    }
    const before = Math.hypot(x - px, y - py);
    const after = Math.hypot(next[0] - x, next[1] - y);
    const r = Math.min(radius, before / 2, after / 2);
    if (r < 0.5) {
      path += `L${x} ${y}`;
      return;
    }
    const [ax, ay] = [x + ((px - x) / before) * r, y + ((py - y) / before) * r];
    const [bx, by] = [x + ((next[0] - x) / after) * r, y + ((next[1] - y) / after) * r];
    path += `L${ax} ${ay}Q${x} ${y} ${bx} ${by}`;
  });
  return path;
}

// ---- the camera

export interface Camera { x: number; y: number; k: number }
export interface Size { w: number; h: number }

export const CLOSEST = 3;
export const FARTHEST = 0.03;

/** The whole map in the window, in the middle. */
export function fit(map: { width: number; height: number }, view: Size, margin = 16): Camera {
  const k = Math.max(FARTHEST, Math.min(1, (view.w - 2 * margin) / map.width, (view.h - 2 * margin) / map.height));
  return { k, x: (view.w - map.width * k) / 2, y: (view.h - map.height * k) / 2 };
}

/** Another zoom, with the same point of the map under `at`. */
export function zoomAt(camera: Camera, at: { x: number; y: number }, by: number): Camera {
  const k = Math.min(CLOSEST, Math.max(FARTHEST, camera.k * by));
  return { k, x: at.x - ((at.x - camera.x) * k) / camera.k, y: at.y - ((at.y - camera.y) * k) / camera.k };
}

/** Whether a box is seen: half of it, or it fills half of the window. */
export function isInSight(camera: Camera, box: { x: number; y: number; w: number; h: number }, view: Size): boolean {
  const seen = (start: number, size: number, room: number) => Math.min(start + size, room) - Math.max(start, 0) >= Math.min(size, room) / 2;
  return seen(box.x * camera.k + camera.x, box.w * camera.k, view.w) && seen(box.y * camera.k + camera.y, box.h * camera.k, view.h);
}

/** The camera moved the least, so that a box is in the window. */
export function reveal(camera: Camera, box: { x: number; y: number; w: number; h: number }, view: Size, margin = 16): Camera {
  const shift = (start: number, size: number, room: number) => {
    if (size > room - 2 * margin || start < margin) return margin - start;
    return start + size > room - margin ? room - margin - size - start : 0;
  };
  return {
    k: camera.k,
    x: camera.x + shift(box.x * camera.k + camera.x, box.w * camera.k, view.w),
    y: camera.y + shift(box.y * camera.k + camera.y, box.h * camera.k, view.h),
  };
}

/** The nearest card in a direction, for the arrow keys. */
export function neighbour(boxes: Map<string, Box>, id: string, key: string): string | undefined {
  const from = boxes.get(id);
  if (!from) return undefined;
  let best: string | undefined;
  let least = Infinity;
  const middle = from.x + from.w / 2;
  for (const [other, box] of boxes) {
    if (other === id) continue;
    // From edge to edge, and what is aside counts more: down goes down the column.
    const dx = box.x + box.w / 2 - middle;
    const gapY = box.y >= from.y + from.h ? box.y - from.y - from.h : box.y + box.h <= from.y ? box.y + box.h - from.y : 0;
    const topY = Math.abs(box.y - from.y);
    const ahead = key === 'ArrowRight' ? dx : key === 'ArrowLeft' ? -dx : key === 'ArrowDown' ? gapY : -gapY;
    if (ahead <= 0) continue;
    const aside = key === 'ArrowRight' || key === 'ArrowLeft' ? (gapY === 0 ? topY / 50 : Math.abs(gapY) * 4 + 1000) : Math.abs(dx) * 3;
    const distance = ahead + aside;
    if (distance < least) [best, least] = [other, distance];
  }
  return best;
}
