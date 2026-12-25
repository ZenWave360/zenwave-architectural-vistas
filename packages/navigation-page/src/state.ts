/* What the page has and what the user walked (spec:flows/navigation-map#nav-r10, #nav-r12). Pure. */
import type { Graph, StatePayload } from './types.ts';

export interface PageState {
  revision: number;
  title: string;
  graph: Graph | undefined;
  error: string | undefined;
  /** The cards that were walked: the last one is in view. Empty when the whole map is. */
  trail: string[];
  /** The last `focus` of the host. It may not be in the graph yet. */
  wanted: string | null | undefined;
  /** The last one that was in the graph, so that the page went there. */
  asked: string | null | undefined;
  /** Grows each time the camera has to go somewhere: to the card in view, or to the whole map. */
  aim: number;
  /** The aim that the keyboard follows: the last one the user walked to. What the host asks for does not take the focus. */
  followed: number;
}

export const INITIAL: PageState = { revision: -Infinity, title: '', graph: undefined, error: undefined, trail: [], wanted: undefined, asked: undefined, aim: 0, followed: -1 };

/** The cards of a graph: its screens, their actions, and what no journey uses. */
export function cardsOf(graph: Graph | undefined): Set<string> {
  return new Set(graph ? [...graph.screens, ...graph.actions, ...graph.unused].map((card) => card.id) : []);
}

export const inView = (page: Pick<PageState, 'trail'>): string | undefined => page.trail.at(-1);

const withoutRepeats = (ids: string[]) => ids.filter((id, index) => id !== ids[index - 1]);

export function receive(page: PageState, state: StatePayload): PageState {
  if (state.revision < page.revision) return page;
  const graph = state.graph ?? page.graph;
  const cards = cardsOf(graph);
  let trail = withoutRepeats(page.trail.filter((id) => cards.has(id)));
  // The same trail is the same object: nothing to draw again.
  if (trail.length === page.trail.length) trail = page.trail;
  let { aim } = page;
  if (inView(page) !== trail.at(-1)) aim += 1;
  const wanted = state.focus === undefined ? page.wanted : state.focus;
  let { asked } = page;
  if (wanted === null) asked = null;
  else if (wanted !== undefined && wanted !== asked && cards.has(wanted)) {
    asked = wanted;
    trail = trail.at(-1) === asked ? trail : [...trail, asked];
    aim += 1;
  }
  return {
    ...page,
    revision: state.revision,
    title: state.title ?? page.title,
    graph,
    error: state.revision > page.revision ? undefined : page.error,
    trail,
    wanted,
    asked,
    aim,
  };
}

/** Goes to a card. From another one than the card in view, that one was walked too. */
export function go(page: PageState, id: string, from?: string): PageState {
  const cards = cardsOf(page.graph);
  if (!cards.has(id)) return page;
  return { ...page, trail: withoutRepeats([...page.trail, ...(from && cards.has(from) ? [from] : []), id]), aim: page.aim + 1 };
}

/** To the card before, or to the whole map from the first one. */
export function back(page: PageState): PageState {
  return page.trail.length === 0 ? page : backTo(page, page.trail.length - 2);
}

/** To one of the trail, by its place in it. Before the first one is the whole map. */
export function backTo(page: PageState, index: number): PageState {
  return { ...page, trail: page.trail.slice(0, index + 1), aim: page.aim + 1 };
}

/** A step of the user, with the keyboard behind it or not. One that goes nowhere has nothing to follow. */
export function walk(page: PageState, step: (page: PageState) => PageState, isFollowed: boolean): PageState {
  const next = step(page);
  return isFollowed && next !== page ? { ...next, followed: next.aim } : next;
}

export const seeAll = (page: PageState): PageState => backTo(page, -1);

/** Cancel of a form: back when the user came from its screen, else to its screen. */
export function cancel(page: PageState, action: string, screen: string): PageState {
  return inView(page) === action && page.trail.at(-2) === screen ? back(page) : go(page, screen, action);
}
