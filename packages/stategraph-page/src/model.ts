/*
 * The state graph panel's logic, free of React and the DOM: indexes the graph of zenwave/flowStateGraph, groups its
 * nodes by member tuple, finds shortest traces, places a finding's trace on the graph and lists the steps a state
 * enables. The server computes none of this (FX-R18): the page does, from the whole graph.
 */
import type { Exploration, Finding, FindingRef, GraphEdge, GraphNode, StateGraph, StepInfo, TraceStep } from './types';

export interface GraphIndex {
  graph: StateGraph;
  /** The member names in column order: the graph's members, or those of the first node when the graph lists none. */
  memberNames: string[];
  startId: string;
  nodeById: ReadonlyMap<string, GraphNode>;
  /** Indexes into graph.edges, per node id, in the order of the graph. */
  out: ReadonlyMap<string, readonly number[]>;
  /** For each node reachable from the start, the edge the shortest path arrives by. */
  parentEdge: ReadonlyMap<string, number>;
}

/** The start node is the first node of the graph, the state before any step (s0). */
export function buildIndex(graph: StateGraph): GraphIndex {
  const nodeById = new Map<string, GraphNode>();
  for (const node of graph.nodes) nodeById.set(node.id, node);
  const out = new Map<string, number[]>();
  graph.edges.forEach((edge, index) => {
    const list = out.get(edge.from);
    if (list) list.push(index);
    else out.set(edge.from, [index]);
  });
  const startId = graph.nodes[0]?.id ?? '';
  const memberNames = graph.members.length > 0 ? graph.members.map((member) => member.name) : Object.keys(graph.nodes[0]?.members ?? {});
  // Breadth first from the start, edges in the order of the graph: the same graph gives the same shortest traces.
  const parentEdge = new Map<string, number>();
  const seen = new Set<string>([startId]);
  const queue = [startId];
  for (let head = 0; head < queue.length; head++) {
    for (const edgeIndex of out.get(queue[head]!) ?? []) {
      const to = graph.edges[edgeIndex]!.to;
      if (seen.has(to)) continue;
      seen.add(to);
      parentEdge.set(to, edgeIndex);
      queue.push(to);
    }
  }
  return { graph, memberNames, startId, nodeById, out, parentEdge };
}

/** The edges of the shortest trace from the start to a state: empty for the start itself, null when it is not reachable. */
export function shortestPath(index: GraphIndex, stateId: string): number[] | null {
  if (!index.nodeById.has(stateId)) return null;
  const path: number[] = [];
  let at = stateId;
  while (at !== index.startId) {
    const edgeIndex = index.parentEdge.get(at);
    if (edgeIndex === undefined) return null;
    path.unshift(edgeIndex);
    at = index.graph.edges[edgeIndex]!.from;
  }
  return path;
}

/** The state at each step of a path: the start, then the state each edge reaches. */
export function pathStates(index: GraphIndex, path: readonly number[]): string[] {
  return [index.startId, ...path.map((edgeIndex) => index.graph.edges[edgeIndex]!.to)];
}

function sameStep(edge: GraphEdge, step: TraceStep): boolean {
  return edge.kind === step.kind && edge.command === step.command && edge.timer === step.timer && edge.line === step.line;
}

/**
 * Places the steps of a finding's trace on the graph: each step is the edge from the previous state to the state the
 * step reaches, the one that also agrees on kind, command or timer and line. It stops at a step the graph has no edge
 * for, so a trace from another run loads as far as it agrees.
 */
export function resolveTrace(index: GraphIndex, trace: readonly TraceStep[]): number[] {
  const path: number[] = [];
  let at = index.startId;
  for (const step of trace) {
    if (step.kind === 'start') continue;
    const candidates = (index.out.get(at) ?? []).filter((edgeIndex) => index.graph.edges[edgeIndex]!.to === step.state);
    const edgeIndex = candidates.find((candidate) => sameStep(index.graph.edges[candidate]!, step)) ?? candidates[0];
    if (edgeIndex === undefined) break;
    path.push(edgeIndex);
    at = step.state;
  }
  return path;
}

/** The findings of the graph's start, then those of the flow as a whole (they have no trace). */
export function findingsOf(exploration: Exploration | null | undefined, start: string): Finding[] {
  if (!exploration) return [];
  const own = exploration.starts?.find((candidate) => candidate.start === start)?.findings ?? [];
  return [...own, ...(exploration.findings ?? [])];
}

/** The step that starts every trace (kind `start`): the start's trigger, its line and the EventFlow nodes it lights. Any finding's trace has it. */
export function startStepOf(findings: readonly Finding[]): TraceStep | undefined {
  for (const finding of findings) {
    const first = finding.trace?.[0];
    if (first?.kind === 'start') return first;
  }
  return undefined;
}

export function findingLine(finding: Finding): number | undefined {
  return finding.range?.line;
}

/** The finding a host named: same check, and the same line and subject when the host gave them. */
export function findFinding(findings: readonly Finding[], ref: FindingRef): number {
  return findings.findIndex(
    (finding) =>
      finding.check === ref.check
      && (ref.line === undefined || findingLine(finding) === ref.line)
      && (ref.subject === undefined || finding.subject === ref.subject),
  );
}

/** One node of F: every graph node with the same member states. */
export interface Tuple {
  /** The members' states, in column order. */
  states: string[];
  nodeIds: string[];
  /** Nodes at rest, and of those the bad ones. */
  rest: number;
  bad: number;
  /** Edges that change no member: they start and end in this tuple. */
  loops: number;
  /** Steps from the start tuple, over edges that change a member; the layer of F. */
  layer: number;
  x: number;
  y: number;
}

export interface TupleGraph {
  tuples: Tuple[];
  /** Tuple index of each node id. */
  tupleOf: ReadonlyMap<string, number>;
  /** Edges that change a member, folded by pair of tuples: key `from>to`, value how many. */
  links: ReadonlyMap<string, number>;
  width: number;
  height: number;
}

export const CHIP_WIDTH = 126;
export const CHIP_HEIGHT = 42;
const COLUMN_WIDTH = 150;
const ROW_HEIGHT = 56;
const PADDING = 12;

export function linkKey(from: number, to: number): string {
  return `${from}>${to}`;
}

/** Groups the nodes by the tuple of their members' states and folds the edges that change none into a count. */
export function groupByTuple(index: GraphIndex): TupleGraph {
  const { graph, memberNames } = index;
  const byKey = new Map<string, number>();
  const tuples: Tuple[] = [];
  const tupleOf = new Map<string, number>();
  for (const node of graph.nodes) {
    const states = memberNames.map((name) => node.members[name] ?? 'none');
    const key = JSON.stringify(states);
    let tupleIndex = byKey.get(key);
    if (tupleIndex === undefined) {
      tupleIndex = tuples.length;
      byKey.set(key, tupleIndex);
      tuples.push({ states, nodeIds: [], rest: 0, bad: 0, loops: 0, layer: 0, x: 0, y: 0 });
    }
    const tuple = tuples[tupleIndex]!;
    tuple.nodeIds.push(node.id);
    if (node.atRest) tuple.rest++;
    if (node.atRest && node.verdict === 'bad') tuple.bad++;
    tupleOf.set(node.id, tupleIndex);
  }
  const links = new Map<string, number>();
  for (const edge of graph.edges) {
    const from = tupleOf.get(edge.from);
    const to = tupleOf.get(edge.to);
    if (from === undefined || to === undefined) continue;
    if (from === to) tuples[from]!.loops++;
    else links.set(linkKey(from, to), (links.get(linkKey(from, to)) ?? 0) + 1);
  }
  const { width, height } = layoutTuples(tuples, links, tupleOf.get(index.startId) ?? 0);
  return { tuples, tupleOf, links, width, height };
}

/** Layers by the fewest member-changing steps from the start tuple, ordered in each layer by the mean place of its parents. */
function layoutTuples(tuples: Tuple[], links: ReadonlyMap<string, number>, startTuple: number): { width: number; height: number } {
  if (tuples.length === 0) return { width: PADDING * 2, height: PADDING * 2 };
  const forward = tuples.map(() => [] as number[]);
  const backward = tuples.map(() => [] as number[]);
  for (const key of links.keys()) {
    const [from, to] = key.split('>').map(Number) as [number, number];
    forward[from]!.push(to);
    backward[to]!.push(from);
  }
  const layerOf = tuples.map(() => -1);
  layerOf[startTuple] = 0;
  const queue = [startTuple];
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head]!;
    for (const next of forward[at]!) {
      if (layerOf[next]! >= 0) continue;
      layerOf[next] = layerOf[at]! + 1;
      queue.push(next);
    }
  }
  const unreachable = Math.max(...layerOf) + 1;
  const layers: number[][] = [];
  tuples.forEach((tuple, tupleIndex) => {
    tuple.layer = layerOf[tupleIndex]! < 0 ? unreachable : layerOf[tupleIndex]!;
    (layers[tuple.layer] ??= []).push(tupleIndex);
  });
  const rows = Math.max(...layers.map((layer) => layer?.length ?? 0));
  const place = tuples.map(() => 0);
  const parentsMean = (tupleIndex: number) => {
    const parents = backward[tupleIndex]!.filter((parent) => tuples[parent]!.layer < tuples[tupleIndex]!.layer);
    return parents.length === 0 ? Number.MAX_SAFE_INTEGER : parents.reduce((sum, parent) => sum + place[parent]!, 0) / parents.length;
  };
  layers.forEach((layer, layerIndex) => {
    if (!layer) return;
    if (layerIndex > 0) layer.sort((a, b) => parentsMean(a) - parentsMean(b) || a - b);
    layer.forEach((tupleIndex, row) => {
      place[tupleIndex] = row + (rows - layer.length) / 2;
      tuples[tupleIndex]!.x = PADDING + layerIndex * COLUMN_WIDTH;
      tuples[tupleIndex]!.y = PADDING + place[tupleIndex]! * ROW_HEIGHT;
    });
  });
  return { width: PADDING * 2 + layers.length * COLUMN_WIDTH - (COLUMN_WIDTH - CHIP_WIDTH), height: PADDING * 2 + rows * ROW_HEIGHT };
}

/** A short form of a state for a chip of F: `none` is a dash, `AUTHORIZATION_REQUESTED` is `AUTH.REQ`, a list joins its states. */
export function abbreviate(state: string): string {
  if (state === 'none') return '—';
  if (state.startsWith('[')) return state.slice(1, -1).split(', ').map(abbreviate).join('+');
  const parts = state.split('_');
  if (parts.length > 1) return `${parts[0]!.slice(0, 4)}.${parts[1]!.slice(0, 3)}`;
  return state.length > 9 ? state.slice(0, 8) : state;
}

export function showState(state: string): string {
  return state === 'none' ? '—' : state;
}

/** What one step does to the members, as the timeline and the simulation show it. */
export function stepLabel(edge: Pick<GraphEdge, 'kind' | 'command' | 'timer'>): string {
  const name = edge.timer ?? edge.command ?? edge.kind;
  if (edge.kind === 'timer') return `⏱ ${name}`;
  if (edge.kind === 'continuation') return `↳ ${name}`;
  return name;
}

export interface EnabledStep {
  edgeIndex: number;
  edge: GraphEdge;
  /** Member name, before and after, for each member the step changes. */
  changes: Array<{ member: string; before: string; after: string }>;
}

function splitDiff(value: string): [string, string] {
  const at = value.indexOf('→');
  return at < 0 ? ['', value] : [value.slice(0, at), value.slice(at + 1)];
}

/** The steps enabled at a state: its outgoing edges, with the members each changes. */
export function enabledSteps(index: GraphIndex, stateId: string): EnabledStep[] {
  return (index.out.get(stateId) ?? []).map((edgeIndex) => {
    const edge = index.graph.edges[edgeIndex]!;
    const changes = index.memberNames.flatMap((member) => {
      const value = edge.diff[member];
      if (value === undefined) return [];
      const [before, after] = splitDiff(value);
      return [{ member, before, after }];
    });
    return { edgeIndex, edge, changes };
  });
}

/**
 * Choosing an enabled step while standing at `cursor`: the trace is cut there and continues with that step.
 * Returns the new path and the cursor, which is its end.
 */
export function takeStep(path: readonly number[], cursor: number, edgeIndex: number): { path: number[]; cursor: number } {
  const next = [...path.slice(0, cursor), edgeIndex];
  return { path: next, cursor: next.length };
}

/** The EventFlow highlight of a step: the nodes and edges it crosses (FX-R13). Null when there is no step. */
export function stepHighlight(step: Pick<StepInfo, 'flowNodes' | 'flowEdges'> | undefined, label?: string): { nodeIds: string[]; edgeIds: string[]; label?: string } | null {
  if (!step) return null;
  return { nodeIds: step.flowNodes, edgeIds: step.flowEdges, ...(label === undefined ? {} : { label }) };
}

export type Verdict = 'good' | 'bad' | 'rest' | 'moving';

/** A state's verdict: not at rest, at rest before the checks ran, or good or bad. */
export function verdictOf(node: GraphNode): Verdict {
  if (!node.atRest) return 'moving';
  return node.verdict === 'bad' ? 'bad' : node.verdict === 'good' ? 'good' : 'rest';
}
