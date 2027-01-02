/* What the page has, the card that is marked on the map and what was walked over it (spec:flows/navigation-map#nav-r12, #nav-r19). Pure. */
import { behindOf } from './behind.ts';
import type { Tour, TourSettings } from './tour.ts';
import type { Graph, StatePayload } from './types.ts';

export interface PageState {
  revision: number;
  title: string;
  graph: Graph | undefined;
  error: string | undefined;
  /** What was walked since the overlay was opened: the last one is in it. Empty when it is closed. */
  trail: string[];
  /** The card that is marked on the map: with the overlay open, the one that is in it. */
  marked: string | undefined;
  /** The last `focus` of the host. It may not be in the graph yet. */
  wanted: string | null | undefined;
  /** The last one that was in the graph, so that the page went there. */
  asked: string | null | undefined;
  /** Grows each time the map has to show something: the marked card, or all of it when there is none. */
  aim: number;
  /** The aim that the keyboard follows: the last one of the user. What the host asks for does not take the focus. */
  followed: number;
  /** The tour that the host sent, until it or the user closes it. */
  tour: Tour | undefined;
  settings: TourSettings;
  /** The host opens a diagram beside the page. */
  canOpenDiagrams: boolean;
}

export const INITIAL: PageState = { revision: -Infinity, title: '', graph: undefined, error: undefined, trail: [], marked: undefined, wanted: undefined, asked: undefined, aim: 0, followed: -1, tour: undefined, settings: {}, canOpenDiagrams: false };

/** What can be opened of a graph: its screens, their actions, what no journey uses, and what is behind them. */
export function cardsOf(graph: Graph | undefined): Set<string> {
  return new Set(graph ? [...[...graph.screens, ...graph.actions, ...graph.unused].map((card) => card.id), ...behindOf(graph)] : []);
}

const withoutRepeats = (ids: string[]) => ids.filter((id, index) => id !== ids[index - 1]);
/** The overlay with another trail that is not empty. */
const over = (page: PageState, trail: string[]): PageState => ({ ...page, trail, marked: trail.at(-1) });

/** Marks a card and brings it into sight, without opening it. */
export function mark(page: PageState, id: string, isFollowed = true): PageState {
  if (!cardsOf(page.graph).has(id)) return page;
  const aim = page.aim + 1;
  return { ...page, marked: id, aim, followed: isFollowed ? aim : page.followed };
}

export function receive(page: PageState, state: StatePayload): PageState {
  if (state.revision < page.revision) return page;
  const graph = state.graph ?? page.graph;
  const cards = cardsOf(graph);
  let next: PageState = { ...page, revision: state.revision, title: state.title ?? page.title, graph, tour: state.tour === undefined ? page.tour : state.tour ?? undefined, settings: state.tourSettings ?? page.settings, canOpenDiagrams: state.canOpenDiagrams ?? page.canOpenDiagrams, error: state.revision > page.revision ? undefined : page.error };
  const trail = withoutRepeats(page.trail.filter((id) => cards.has(id)));
  if (trail.length > 0) next = over(next, trail.length === page.trail.length ? page.trail : trail);
  else next = { ...next, trail, marked: page.trail.length === 0 && page.marked !== undefined && cards.has(page.marked) ? page.marked : undefined };
  const wanted = state.focus === undefined ? page.wanted : state.focus;
  if (wanted === null) return { ...next, wanted, asked: null };
  if (wanted === undefined || wanted === page.asked || !cards.has(wanted)) return { ...next, wanted };
  return { ...(next.trail.length > 0 ? go(next, wanted) : mark(next, wanted, false)), wanted, asked: wanted };
}

/** Opens a card over the map: another walk. */
export function open(page: PageState, id: string): PageState {
  return cardsOf(page.graph).has(id) ? over(page, [id]) : page;
}

/** Where a slide goes (spec:flows/spec-walkthrough#walk-r5): the keyboard stays in the tour. */
export function visit(page: PageState, id: string | undefined, isOpen: boolean): PageState {
  const on = id === undefined ? { ...page, trail: [] } : mark({ ...page, trail: [] }, id, false);
  return isOpen && id !== undefined ? open(on, id) : on;
}

/** To another card, in the overlay. */
export function go(page: PageState, id: string): PageState {
  return cardsOf(page.graph).has(id) ? over(page, withoutRepeats([...page.trail, id])) : page;
}

/** To where a result on a screen leads, with its form in what was walked: Back goes to it (spec:flows/navigation-map#nav-r19). */
export const through = (page: PageState, form: string, to: string): PageState => go(go(page, form), to);

/** To the map, with the last card marked. */
export function close(page: PageState): PageState {
  return page.trail.length === 0 ? page : mark({ ...page, trail: [] }, page.trail.at(-1)!);
}

/** To one of the trail, by its place in it. */
export const backTo = (page: PageState, index: number): PageState => (index < 0 ? close(page) : over(page, page.trail.slice(0, index + 1)));

/** To the card before, or to the map from the first one. */
export const back = (page: PageState): PageState => backTo(page, page.trail.length - 2);

/** The whole map, with nothing marked. */
export const seeAll = (page: PageState): PageState => ({ ...page, trail: [], marked: undefined, aim: page.aim + 1 });

/** Cancel of a form: back when the user came from its screen, else to its screen. */
export function cancel(page: PageState, action: string, screen: string): PageState {
  return page.trail.at(-1) === action && page.trail.at(-2) === screen ? back(page) : go(page, screen);
}
