/** The JSON of zenwave/flowStateGraph (FX-R11, FX-R17), as far as the panel reads it. Unknown fields are kept and ignored. */

export interface GraphMember {
  name: string;
  many: boolean;
  states: string[];
}

export interface PendingDelivery {
  event: string;
  command: string;
}

export interface PendingAsyncCall {
  command: string;
  caller?: string;
  line?: number;
}

export interface GraphNode {
  id: string;
  /** Member name to its state: `none`, a state, or `[A, B]` for a `[]` member. */
  members: Record<string, string>;
  pending: PendingDelivery[];
  pendingAsyncCalls?: PendingAsyncCall[];
  continuations?: string[];
  /** Armed timers. */
  timers: string[];
  spentTimers?: string[];
  cancelledTimers?: string[];
  ends: string[];
  atRest: boolean;
  /** Only for a state at rest, once the checks have run. */
  verdict?: 'good' | 'bad' | null;
}

export interface StepNoop {
  reason?: string;
  condition?: string;
  line?: number;
}

/** What an edge and a trace step both carry (FX-R7, FX-R17). */
export interface StepInfo {
  kind: string;
  command?: string;
  timer?: string;
  trigger?: string;
  line?: number;
  emits: string[];
  assumed?: string[];
  outcomes?: string[];
  noop?: StepNoop;
  /** Member name to `before→after`, for the members the step changed. */
  diff: Record<string, string>;
  flowNodes: string[];
  flowEdges: string[];
}

export interface GraphEdge extends StepInfo {
  from: string;
  to: string;
}

export interface StateGraph {
  flow: string;
  start: string;
  complete: boolean;
  cut: boolean;
  checks?: string;
  members: GraphMember[];
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** A step of a finding's trace (FX-R7): the step and the id of the state it reaches. */
export interface TraceStep extends StepInfo {
  state: string;
}

export interface Story {
  what: string;
  how: string;
  expected: string;
}

export interface Finding {
  check: string;
  message: string;
  story?: Story;
  subject?: string;
  system?: string;
  range?: { line: number };
  trace?: TraceStep[];
}

/** The part of zenwave/flowExploration the panel reads: the findings of each start, and those of the flow. */
export interface Exploration {
  flow?: string;
  starts?: Array<{ start: string; findings?: Finding[] }>;
  findings?: Finding[];
}

/** Which finding, as zenwave/flowTrace names it. */
export interface FindingRef {
  check: string;
  line?: number;
  subject?: string;
}

/** What a host asks the page to load: the trace of a finding, or the shortest trace to a state. */
export interface TraceSelection {
  finding?: FindingRef;
  stateId?: string;
  /** The step to stand on: 0 is the start state. The last step of the trace when absent. */
  step?: number;
}
