/*
 * The state graph panel's logic, free of React and the DOM: indexes the graph of zenwave/flowStateGraph, groups its
 * nodes by member tuple, finds shortest traces, places a finding's trace on the graph and lists the steps a state
 * enables. The server computes none of this (FX-R18): the page does, from the whole graph.
 */
import type { ChosenOutcome, Exploration, Finding, FindingRef, GraphEdge, GraphNode, StateGraph, StepChoice, StepInfo, TraceStep, StepRef } from './types';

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

/** The step of a path that reaches a state with a command or timer: 1 is the first after the start. -1 when the path has none. */
export function stepAt(index: GraphIndex, path: readonly number[], at: StepRef): number {
  const found = path.findIndex((edgeIndex) => {
    const edge = index.graph.edges[edgeIndex]!;
    return edge.to === at.stateId && edge.command === at.command && edge.timer === at.timer;
  });
  return found < 0 ? -1 : found + 1;
}

/** What tells apart two steps between the same two states, the most telling first. */
const STEP_FIELDS = ['kind', 'command', 'timer', 'line', 'trigger', 'chosen', 'emits', 'outcomes', 'noop', 'assumed', 'reads', 'join', 'flowNodes', 'flowEdges'] as const;

/** Whether each field of the step is the same on the edge. An absent field and an empty one are the same. */
function agreement(edge: GraphEdge, step: TraceStep): boolean[] {
  const text = (value: unknown) => (value === undefined || (Array.isArray(value) && value.length === 0) ? '' : JSON.stringify(value));
  return STEP_FIELDS.map((field) => text(edge[field]) === text(step[field]));
}

/** The first of the candidates that agrees most with the step, a field counting more than all those after it. */
function closestEdge(index: GraphIndex, candidates: readonly number[], step: TraceStep): number | undefined {
  let best: number | undefined;
  let bestScore = -1;
  for (const candidate of candidates) {
    const score = agreement(index.graph.edges[candidate]!, step).reduce((sum, same) => sum * 2 + Number(same), 0);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Places the steps of a finding's trace on the graph: each step is the edge from the previous state to the state the
 * step reaches; of several, the one that agrees most with the step (what it emits, its outcomes and the rest). It stops at a step the graph has no edge
 * for, so a trace from another run loads as far as it agrees.
 */
export function resolveTrace(index: GraphIndex, trace: readonly TraceStep[]): number[] {
  const path: number[] = [];
  let at = index.startId;
  for (const step of trace) {
    if (step.kind === 'start') continue;
    const candidates = (index.out.get(at) ?? []).filter((edgeIndex) => index.graph.edges[edgeIndex]!.to === step.state);
    const edgeIndex = closestEdge(index, candidates, step);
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

/**
 * The step that starts every trace (kind `start`): the start's trigger, its line and the EventFlow nodes it lights. Any
 * trace of the start has it, of a finding or of a state at rest; with neither, what the exploration says of the start.
 */
export function startStepOf(exploration: Exploration | null | undefined, start: string): StepInfo | undefined {
  const own = exploration?.starts?.find((candidate) => candidate.start === start);
  if (!own) return undefined;
  for (const { trace } of [...(own.findings ?? []), ...(own.atRest ?? [])]) {
    const first = trace?.[0];
    if (first?.kind === 'start') return first;
  }
  return { kind: 'start', trigger: start, line: own.line, emits: [start], diff: {}, flowNodes: [], flowEdges: [] };
}

/** Whether the checks ran for the start; without them no finding is no news. Null when there is no exploration to tell. */
export function checksRan(exploration: Exploration | null | undefined, start: string): boolean | null {
  const own = exploration?.starts?.find((candidate) => candidate.start === start);
  return own ? own.checks !== 'not run' : null;
}

export function findingLine(finding: Finding): number | undefined {
  return finding.range?.line;
}

/**
 * What names a finding for the host, the key of a zenwave/flowTrace request. Undefined for a finding without a line or a
 * trace, such as one of the flow as a whole: the server has no trace to give for it.
 */
export function findingRef(finding: Finding): (FindingRef & { line: number }) | undefined {
  const line = findingLine(finding);
  if (line === undefined || !finding.trace?.length) return undefined;
  return { check: finding.check, line, ...(finding.subject === undefined ? {} : { subject: finding.subject }) };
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
  /** Nodes at rest, and of those the good and the bad ones; neither before the checks ran. */
  rest: number;
  good: number;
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
  /** The size of every chip: as wide as the longest state of the graph, up to a maximum, and a line per member. */
  chipWidth: number;
  chipHeight: number;
  width: number;
  height: number;
}

/** The longest text of a chip's line, in characters. */
const CHIP_MAX_CHARS = 32;
/** A little over the 0.6em of a monospace font at the 10px of `.sg-chip`. */
const CHIP_CHAR_WIDTH = 6.2;
/** The line height of `.sg-chip`. */
const CHIP_LINE_HEIGHT = 13;
/** The padding and the widest border of `.sg-chip`, both sides. */
const CHIP_INSET_X = 16;
const CHIP_INSET_Y = 12;
const COLUMN_GAP = 24;
const ROW_GAP = 14;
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
      tuples.push({ states, nodeIds: [], rest: 0, good: 0, bad: 0, loops: 0, layer: 0, x: 0, y: 0 });
    }
    const tuple = tuples[tupleIndex]!;
    tuple.nodeIds.push(node.id);
    if (node.atRest) tuple.rest++;
    if (node.atRest && node.verdict === 'good') tuple.good++;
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
  const { chipWidth, chipHeight } = chipSize(tuples, memberNames.length);
  const { width, height } = layoutTuples(tuples, links, tupleOf.get(index.startId) ?? 0, chipWidth, chipHeight);
  return { tuples, tupleOf, links, chipWidth, chipHeight, width, height };
}

/** One size for every chip of a graph, so the layers line up and moving through the graph moves no chip. */
function chipSize(tuples: readonly Tuple[], members: number): { chipWidth: number; chipHeight: number } {
  // no narrower than the count of steps that change no member, on the corner of the chip
  let chars = 8;
  for (const tuple of tuples) for (const state of tuple.states) chars = Math.max(chars, chipText(state).length);
  return {
    chipWidth: Math.ceil(chars * CHIP_CHAR_WIDTH) + CHIP_INSET_X,
    chipHeight: Math.max(1, members) * CHIP_LINE_HEIGHT + CHIP_INSET_Y,
  };
}

/** Layers by the fewest member-changing steps from the start tuple, ordered in each layer by the mean place of its parents. */
function layoutTuples(tuples: Tuple[], links: ReadonlyMap<string, number>, startTuple: number, chipWidth: number, chipHeight: number): { width: number; height: number } {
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
      tuples[tupleIndex]!.x = PADDING + layerIndex * (chipWidth + COLUMN_GAP);
      tuples[tupleIndex]!.y = PADDING + place[tupleIndex]! * (chipHeight + ROW_GAP);
    });
  });
  return { width: PADDING * 2 + layers.length * (chipWidth + COLUMN_GAP) - COLUMN_GAP, height: PADDING * 2 + rows * (chipHeight + ROW_GAP) };
}

/** A state as a chip of F shows it: `none` is a dash, a list joins its states, and only a text over the maximum loses its middle. */
export function chipText(state: string): string {
  const text = state.startsWith('[') ? state.slice(1, -1).split(', ').map(showState).join('+') : showState(state);
  if (text.length <= CHIP_MAX_CHARS) return text;
  const tail = Math.floor((CHIP_MAX_CHARS - 1) / 2);
  return `${text.slice(0, CHIP_MAX_CHARS - 1 - tail)}…${text.slice(-tail)}`;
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

/** Where a step comes from: the event it takes, or the one its timer or continuation started with. */
export function stepOrigin(edge: Pick<GraphEdge, 'kind' | 'trigger'>): string {
  if (edge.kind === 'delivery') return edge.trigger ? `on ${edge.trigger}` : 'delivery';
  if (edge.kind === 'asyncCall') return 'async call';
  if (!edge.trigger) return edge.kind;
  return edge.kind === 'timer' ? `timer after ${edge.trigger}` : `${edge.kind} on ${edge.trigger}`;
}

/** The outcome a step chose, without the command its label has already: `outcome 1: authorized (PaymentAuthorized)`. */
export function choiceText({ command, option, outcome }: StepChoice): string {
  const words = outcome === command ? '' : outcome.startsWith(`${command} `) ? outcome.slice(command.length + 1) : outcome;
  return `outcome ${option + 1}: ${words.replace(/^\[([^\]]*)\]/, '$1').replace(/^→ /, '') || 'no event'}`;
}

export interface StepNote {
  kind: 'chosen' | 'outcome' | 'noop' | 'assumed';
  text: string;
}

/** What a step chose, took and read besides its changes: it is all that tells some steps of a state apart. */
export function stepNotes(step: StepInfo): StepNote[] {
  const notes: StepNote[] = [];
  if (step.chosen) notes.push({ kind: 'chosen', text: choiceText(step.chosen) });
  if (step.outcomes?.length) notes.push({ kind: 'outcome', text: step.outcomes.join('; ') });
  const reads = entries(step.reads);
  if (reads.length > 0) notes.push({ kind: 'outcome', text: `reads ${reads.map(([member, state]) => `${member} ${showState(state)}`).join(', ')}` });
  if (step.join) notes.push({ kind: 'outcome', text: `join ${step.join}` });
  if (step.noop) notes.push({ kind: 'noop', text: `noop${step.noop.reason ? `: ${step.noop.reason}` : ''}` });
  if (step.assumed?.length) notes.push({ kind: 'assumed', text: step.assumed.join('; ') });
  return notes;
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

/** The verdict of a tuple for its border in F: bad if any state at rest is, good if all are, `rest` when they have no verdict. */
export function tupleVerdict(tuple: Pick<Tuple, 'rest' | 'good' | 'bad'>): Verdict {
  if (tuple.rest === 0) return 'moving';
  if (tuple.bad > 0) return 'bad';
  return tuple.good === tuple.rest ? 'good' : 'rest';
}

export interface DetailField {
  /** The name of the field in the JSON. */
  field: string;
  label: string;
  /** One entry per line; empty when the state holds nothing of it. */
  values: string[];
}

function place(line: number | undefined, more: readonly string[] = []): string {
  const parts = [...more, ...(line === undefined ? [] : [`line ${line}`])];
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function entries<T>(record: Record<string, T> | undefined): Array<[string, T]> {
  return Object.entries(record ?? {});
}

function chosenText(chosen: ChosenOutcome): string {
  const from = [
    ...(chosen.trigger ? [`on ${chosen.trigger}`] : []),
    ...(chosen.caller ? [`called by ${chosen.caller}`] : []),
  ];
  const parts = [`${chosen.command}${place(chosen.line, from)}: outcome ${chosen.option + 1}${chosen.outcome ? `, ${chosen.outcome}` : ''}`];
  if (chosen.at !== undefined) parts.push(`stopped at operation ${chosen.at + 1}`);
  if (chosen.rows?.length) parts.push(`rows taken: ${chosen.rows.map((row) => row + 1).join(', ')}`);
  if (chosen.silent?.length) parts.push(`did nothing: ${chosen.silent.join(', ')}`);
  const undo = entries(chosen.undo);
  if (undo.length > 0) parts.push(`a noop sets back ${undo.map(([member, state]) => `${member} to ${showState(state)}`).join(', ')}`);
  return parts.join('; ');
}

/**
 * The state detail as text (FX-R17): everything the explorer tells two states apart by, so that no two states of a graph read
 * the same. The first fields are always there; the rest only when the state holds any. Positions of the JSON count from 0
 * and are shown from 1.
 */
export function stateDetail(node: GraphNode): DetailField[] {
  const calls = node.pendingAsyncCalls?.map((call) => call.command + place(call.line, call.caller ? [`from ${call.caller}`] : [])) ?? node.asyncCalls ?? [];
  const always: DetailField[] = [
    { field: 'members', label: 'members', values: entries(node.members).map(([name, state]) => `${name} ${showState(state)}`) },
    { field: 'pending', label: 'pending', values: node.pending.map((delivery) => `${delivery.event} → ${delivery.command}${place(delivery.line)}`) },
    { field: 'pendingAsyncCalls', label: 'async calls', values: calls },
    { field: 'timers', label: 'timers armed', values: node.timers },
    { field: 'spentTimers', label: 'timers spent', values: node.spentTimers ?? [] },
    { field: 'cancelledTimers', label: 'timers cancelled', values: node.cancelledTimers ?? [] },
    { field: 'continuations', label: 'continuations', values: node.continuations ?? [] },
    { field: 'ends', label: 'ends', values: node.ends },
  ];
  const ifAny: DetailField[] = [
    { field: 'chosen', label: 'outcome chosen', values: (node.chosen ?? []).map(chosenText) },
    {
      field: 'halfJoins',
      label: 'joins waiting',
      values: (node.halfJoins ?? []).map((join) => `${join.command}${place(join.line)}: has ${join.seen?.join(', ') || 'nothing'}, waits for ${join.waits?.join(', ') || 'nothing'}`),
    },
    {
      field: 'joinCounts',
      label: 'join events',
      values: (node.joinCounts ?? []).map((join) => `${join.command}${place(join.line)}: ${join.fired ? 'fired' : `${(join.counts ?? []).join(' and ')} seen, by group`}`),
    },
    { field: 'retries', label: 'runs in a cycle', values: entries(node.retries).map(([command, count]) => `${command} ×${count}`) },
    { field: 'rules', label: 'rules assumed', values: entries(node.rules).map(([rule, branch]) => `${rule} ${branch}`) },
  ];
  return [...always, ...ifAny.filter((field) => field.values.length > 0)];
}
