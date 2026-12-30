/* Where one can go from each card: the small buttons of the map (spec:flows/navigation-map#nav-r10). Pure. */
import { EDGE_KINDS, type Edge, type Graph } from './types.ts';
import { asksFor, ONWARDS } from './words.ts';

export interface Way {
  to: string;
  kind: Edge['kind'];
  /** The title of the card it leads to. */
  title: string;
  /** By what, and to where. */
  how: string;
}

/** The buttons there is room for. */
export const MOST_WAYS = 4;

/** The ones that are on the card, and how many more there are: that is one button too. */
export function waysShown(ways: Way[]): { shown: Way[]; more: number } {
  return ways.length <= MOST_WAYS ? { shown: ways, more: 0 } : { shown: ways.slice(0, MOST_WAYS - 1), more: ways.length - MOST_WAYS + 1 };
}

/** One for each card that follows, as the arrows: first the actions, and last what goes on without one. */
export function waysOf(graph: Graph): Map<string, Way[]> {
  const titles = new Map([...graph.screens, ...graph.actions].map((card) => [card.id, card.title]));
  const results = new Map(graph.actions.flatMap((action) => action.results.map((result) => [`${action.id} ${result.name}`, result.title])));
  const all = new Map<string, Way[]>();
  for (const { from, to, kind, names } of [...graph.edges].sort((a, b) => EDGE_KINDS.indexOf(a.kind) - EDGE_KINDS.indexOf(b.kind))) {
    const title = titles.get(to);
    if (title === undefined || from === to) continue;
    const by = asksFor(graph, { from, to, kind })?.name ?? ONWARDS.get(kind) ?? names.map((name) => results.get(`${from} ${name}`)).filter(Boolean).join(', ');
    all.set(from, [...(all.get(from) ?? []), { to, kind, title, how: by && kind !== 'action' ? `${by} → ${title}` : title }]);
  }
  return all;
}
