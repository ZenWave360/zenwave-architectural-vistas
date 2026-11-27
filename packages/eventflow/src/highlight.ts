/**
 * Trace highlight (FX-R13): a host gives node and edge ids, and the diagram emphasises them and dims the rest.
 * The diagram does not compute which ids make a trace step.
 */

export interface FlowHighlight {
  nodeIds: string[];
  edgeIds: string[];
  /** Text a host may show beside the diagram. The diagram itself does not draw it. */
  label?: string;
}

export type Emphasis = 'highlighted' | 'dimmed';

export const SYNTHETIC_OUTCOME_PREFIX = 'synthetic:outcome:';

/** Same ids give the same key, so a repeated highlight does not move the viewport again. */
export function highlightKey(highlight: FlowHighlight | null | undefined): string {
  return highlight ? JSON.stringify([highlight.nodeIds, highlight.edgeIds]) : '';
}

export interface ResolvedHighlight {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

interface EdgeEnds {
  id: string;
  source: string;
  target: string;
}

/**
 * Keeps the ids that exist. A highlight with none that exist is no highlight: nothing is dimmed.
 * A drawn edge between two highlighted nodes is not emphasised unless its id is given.
 * Synthetic outcome nodes and their edges stand for real edges: they follow the ids of the edges they replace.
 */
export function resolveHighlight(
  highlight: FlowHighlight | null | undefined,
  nodeIds: Iterable<string>,
  edges: readonly EdgeEnds[]
): ResolvedHighlight | null {
  if (!highlight) return null;
  const knownNodes = new Set(nodeIds);
  const nodes = new Set(highlight.nodeIds.filter((id) => knownNodes.has(id)));
  const wanted = new Set(highlight.edgeIds);
  const edgesOut = new Set<string>();
  for (const edge of edges) {
    if (edge.source.startsWith(SYNTHETIC_OUTCOME_PREFIX)) {
      // synthetic:outcome:<key>:<real edge id>
      if (wanted.has(edge.id.slice(edge.source.length + 1))) {
        edgesOut.add(edge.id);
        nodes.add(edge.source);
      }
    } else if (wanted.has(edge.id)) {
      edgesOut.add(edge.id);
    }
  }
  for (const edge of edges) {
    if (edge.target.startsWith(SYNTHETIC_OUTCOME_PREFIX) && nodes.has(edge.target)) edgesOut.add(edge.id);
  }
  const realKnown = highlight.nodeIds.some((id) => knownNodes.has(id));
  if (!realKnown && edgesOut.size === 0) return null;
  return { nodes, edges: edgesOut };
}

export function nodeEmphasis(resolved: ResolvedHighlight | null, id: string): Emphasis | undefined {
  if (!resolved) return undefined;
  return resolved.nodes.has(id) ? 'highlighted' : 'dimmed';
}

export function edgeEmphasis(resolved: ResolvedHighlight | null, id: string): Emphasis | undefined {
  if (!resolved) return undefined;
  return resolved.edges.has(id) ? 'highlighted' : 'dimmed';
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportState {
  x: number;
  y: number;
  zoom: number;
}

const CENTER_MARGIN = 40;

/**
 * The viewport that shows the given flow-space bounds, or null when they are already in view.
 * The zoom stays unless the bounds do not fit in the pane at the current zoom; then it drops, not below minZoom.
 */
export function viewportToReveal(
  bounds: Rect,
  viewport: ViewportState,
  pane: { width: number; height: number },
  minZoom: number
): ViewportState | null {
  if (pane.width <= 0 || pane.height <= 0) return null;
  const left = bounds.x * viewport.zoom + viewport.x;
  const top = bounds.y * viewport.zoom + viewport.y;
  const right = left + bounds.width * viewport.zoom;
  const bottom = top + bounds.height * viewport.zoom;
  if (left >= 0 && top >= 0 && right <= pane.width && bottom <= pane.height) return null;
  const fit = Math.min(
    (pane.width - 2 * CENTER_MARGIN) / bounds.width,
    (pane.height - 2 * CENTER_MARGIN) / bounds.height
  );
  const zoom = Math.max(minZoom, Math.min(viewport.zoom, fit));
  return {
    zoom,
    x: pane.width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: pane.height / 2 - (bounds.y + bounds.height / 2) * zoom,
  };
}

export function unionBounds(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
