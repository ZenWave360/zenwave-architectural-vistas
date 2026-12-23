/*
 * What the page keeps of a host's payloads. The server's JSON is trusted for its shape but not for completeness: an
 * older or leaner server may leave out a list, and the page fills it with an empty one rather than failing.
 */
import type { FlowViewModel } from '@zenwave360/vistas-eventflow/react';
import type { Exploration, FindingLink, FindingRef, GraphEdge, GraphMember, GraphNode, PendingDelivery, StateGraph, StepRef, TraceSelection } from './types';

export interface RenderBundle {
  /** The result of zenwave/flowStateGraph. A new graph resets the trace to the selection, or to the start. Omit to leave the current one. */
  stateGraph?: StateGraph | null;
  /** The result of zenwave/flowExploration, for its findings. Omit to leave the current one. */
  exploration?: Exploration | null;
  /** The flow's EventFlow view model, the full diagram, for E. Omit to leave the current one. */
  flowGraph?: FlowViewModel | null;
  /** Something stable for one diagram, such as the document URI, the flow and the start. The EventFlow canvas frames on it. */
  diagramId?: string;
  /** What the host can open for a finding. A link it does not name is not shown. Omit to leave the current ones. */
  links?: FindingLink[];
  /** What to load once this bundle is in. */
  select?: TraceSelection;
  /** The host's own name for this render, opaque to the page, which sends it back with every message about it. */
  renderId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function stringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function optionalLine(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readMember(value: unknown): GraphMember[] {
  if (!isRecord(value) || typeof value.name !== 'string') return [];
  return [{ name: value.name, many: value.many === true, states: strings(value.states) }];
}

function readPending(value: Record<string, unknown>): PendingDelivery {
  const line = optionalLine(value.line);
  return { event: String(value.event ?? ''), command: String(value.command ?? ''), ...(line === undefined ? {} : { line }) };
}

function readNode(value: unknown): GraphNode[] {
  if (!isRecord(value) || typeof value.id !== 'string') return [];
  const node: GraphNode = {
    ...(value as unknown as GraphNode),
    id: value.id,
    members: stringMap(value.members),
    pending: Array.isArray(value.pending) ? value.pending.filter(isRecord).map(readPending) : [],
    timers: strings(value.timers),
    ends: strings(value.ends),
    atRest: value.atRest === true,
  };
  return [node];
}

function readEdge(value: unknown): GraphEdge[] {
  if (!isRecord(value) || typeof value.from !== 'string' || typeof value.to !== 'string') return [];
  return [{
    ...(value as unknown as GraphEdge),
    from: value.from,
    to: value.to,
    kind: optionalString(value.kind) ?? 'delivery',
    emits: strings(value.emits),
    diff: stringMap(value.diff),
    flowNodes: strings(value.flowNodes),
    flowEdges: strings(value.flowEdges),
  }];
}

/** The graph of zenwave/flowStateGraph, or null when the value is not one (no nodes and edges). */
export function readStateGraph(value: unknown): StateGraph | null {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null;
  const nodes = value.nodes.flatMap(readNode);
  if (nodes.length === 0) return null;
  return {
    flow: optionalString(value.flow) ?? '',
    start: optionalString(value.start) ?? '',
    complete: value.complete !== false,
    cut: value.cut === true,
    checks: optionalString(value.checks),
    members: Array.isArray(value.members) ? value.members.flatMap(readMember) : [],
    nodes,
    edges: value.edges.flatMap(readEdge),
  };
}

/** The exploration is only read for its findings: it is passed on as it is when it is an object. */
export function readExploration(value: unknown): Exploration | null {
  return isRecord(value) ? (value as Exploration) : null;
}

function readFindingRef(value: unknown): FindingRef | undefined {
  if (!isRecord(value) || typeof value.check !== 'string') return undefined;
  const ref: FindingRef = { check: value.check };
  const line = optionalLine(value.line);
  if (line !== undefined) ref.line = line;
  if (typeof value.subject === 'string') ref.subject = value.subject;
  return ref;
}

function readStepRef(value: unknown): StepRef | undefined {
  if (!isRecord(value) || typeof value.stateId !== 'string' || value.stateId.length === 0) return undefined;
  const ref: StepRef = { stateId: value.stateId };
  if (typeof value.command === 'string') ref.command = value.command;
  if (typeof value.timer === 'string') ref.timer = value.timer;
  return ref;
}

/** A selection names a finding or a state, not both; a finding wins. Or it says that the trace is lost. Anything else is no selection. */
export function readSelection(value: unknown): TraceSelection | undefined {
  if (!isRecord(value)) return undefined;
  const finding = readFindingRef(value.finding);
  const stateId = typeof value.stateId === 'string' && value.stateId.length > 0 ? value.stateId : undefined;
  if (!finding && !stateId) return value.lost === 'trace' ? { lost: 'trace', ...(value.manual === true ? { manual: true } : {}) } : undefined;
  const selection: TraceSelection = finding ? { finding } : { stateId };
  const step = optionalLine(value.step);
  if (step !== undefined && step >= 0) selection.step = Math.floor(step);
  const at = readStepRef(value.at);
  if (at) selection.at = at;
  if (value.lost === 'step') selection.lost = 'step';
  if (value.manual === true) selection.manual = true;
  return selection;
}

const FINDING_LINKS: readonly FindingLink[] = ['replay', 'sequence'];

/** Normalizes a host renderStateGraph payload. A field the host did not send is left out of the result. */
export function readRenderBundle(payload: unknown): RenderBundle {
  const record = isRecord(payload) ? payload : {};
  const bundle: RenderBundle = {};
  if ('stateGraph' in record) bundle.stateGraph = readStateGraph(record.stateGraph);
  if ('exploration' in record) bundle.exploration = readExploration(record.exploration);
  if ('flowGraph' in record) bundle.flowGraph = isRecord(record.flowGraph) ? (record.flowGraph as unknown as FlowViewModel) : null;
  if (typeof record.diagramId === 'string') bundle.diagramId = record.diagramId;
  if ('links' in record) bundle.links = FINDING_LINKS.filter((link) => strings(record.links).includes(link));
  const select = readSelection(record.select);
  if (select) bundle.select = select;
  if (typeof record.renderId === 'string') bundle.renderId = record.renderId;
  return bundle;
}
