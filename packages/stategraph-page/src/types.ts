/** The JSON of zenwave/flowStateGraph (FX-R11, FX-R17), as far as the panel reads it. Unknown fields are kept and ignored. */

export interface GraphMember {
  name: string;
  many: boolean;
  states: string[];
}

export interface PendingDelivery {
  event: string;
  command: string;
  /** The line of the `when` that takes the event. */
  line?: number;
}

export interface PendingAsyncCall {
  command: string;
  caller?: string;
  line?: number;
}

/** An `and` join that has seen some of its groups and waits for the others. */
export interface HalfJoin {
  command: string;
  line?: number;
  seen?: string[];
  waits?: string[];
}

/** For each `and` join that has seen an event: how many events each group has, or that it fired for good. */
export interface JoinCount {
  command: string;
  line?: number;
  counts?: number[];
  fired?: boolean;
}

/** The outcome a continuation goes on with, and what else tells it apart. Positions count from 0. */
export interface ChosenOutcome {
  command: string;
  option: number;
  outcome: string;
  trigger?: string;
  line?: number;
  caller?: string;
  at?: number;
  rows?: number[];
  silent?: string[];
  undo?: Record<string, string>;
}

export interface GraphNode {
  id: string;
  /** Member name to its state: `none`, a state, or `[A, B]` for a `[]` member. */
  members: Record<string, string>;
  pending: PendingDelivery[];
  /** The commands of pendingAsyncCalls. */
  asyncCalls?: string[];
  pendingAsyncCalls?: PendingAsyncCall[];
  halfJoins?: HalfJoin[];
  joinCounts?: JoinCount[];
  continuations?: string[];
  /** Armed timers. */
  timers: string[];
  spentTimers?: string[];
  cancelledTimers?: string[];
  /** Runs so far of each command in a cycle. */
  retries?: Record<string, number>;
  /** For each continuation, in the same order, the outcome already chosen. */
  chosen?: ChosenOutcome[];
  /** The branch each `on rules(x)` keeps: `holds` or `does not hold`. */
  rules?: Record<string, string>;
  ends: string[];
  atRest: boolean;
  /** False for a state whose steps were not all generated before the state cap. */
  expanded?: boolean;
  /** Only for a state at rest, once the checks have run. */
  verdict?: 'good' | 'bad' | null;
}

export interface StepNoop {
  reason?: string;
  condition?: string;
  line?: number;
}

/** The outcome a step took, when there was a choice. The option counts from 0; the outcome starts with the command. */
export interface StepChoice {
  command: string;
  option: number;
  outcome: string;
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
  /** Only when the same event, timer or continuation has steps with other outcomes from that state. */
  chosen?: StepChoice;
  noop?: StepNoop;
  /** What a `call … returns` read. */
  reads?: Record<string, string>;
  /** For an event an `and` join took without running its command: what it waits for, or that it had fired. */
  join?: string;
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
  /** `run` or `not run`: without checks no state at rest has a verdict. */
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
  /** The system whose ZDL the line is a line of; without it the line is one of the flow's ZFL. */
  system?: string;
  range?: { line: number };
  trace?: TraceStep[];
}

export interface StartExploration {
  start: string;
  line?: number;
  /** `run` or `not run`. */
  checks?: string;
  findings?: Finding[];
  /** The states at rest, each with its shortest trace. */
  atRest?: Array<{ trace?: TraceStep[] }>;
}

/** The part of zenwave/flowExploration the panel reads: the findings of each start, and those of the flow. */
export interface Exploration {
  flow?: string;
  starts?: StartExploration[];
  findings?: Finding[];
}

/** Which finding, as zenwave/flowTrace names it. */
export interface FindingRef {
  check: string;
  line?: number;
  subject?: string;
}

/** A step of a trace, whatever its number is: the state it reaches and the command or timer that does. */
export interface StepRef {
  stateId: string;
  command?: string;
  timer?: string;
}

/** What a host asks the page to load: the trace of a finding, or the shortest trace to a state. */
export interface TraceSelection {
  finding?: FindingRef;
  stateId?: string;
  /** The step to stand on: 0 is the start state. The last step of the trace when absent. */
  step?: number;
  /** The step to stand on, instead of its number. When the trace does not have it, the last one, and the page says so. */
  at?: StepRef;
  /** What the user chose or stood on is not in this graph: the step of the trace, or, with nothing else, the trace. The page says so. */
  lost?: 'step' | 'trace';
  /** The user came to the state by their own steps, which nobody can load again: the page says they are gone. */
  manual?: boolean;
}

/** What the user looks at: a finding's trace, the shortest trace to a state, their own steps to a state, or none of them. */
export interface SelectionReport {
  finding?: FindingRef;
  /** The last state of the trace; with `manual`, the state the user stands on. */
  stateId?: string;
  /** Where the user stands on the trace: 0 is the start state. */
  step: number;
  /** How many steps the trace has. */
  steps: number;
  /** The step the user stands on. None at the start state, nor on their own steps. */
  at?: StepRef;
  manual?: true;
}

/** What a host can show for a finding, beside its trace in the panel. */
export type FindingLink = 'replay' | 'sequence';
