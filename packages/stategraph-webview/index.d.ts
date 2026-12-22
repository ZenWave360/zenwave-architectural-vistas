export declare const STATEGRAPH_WEBVIEW_PROTOCOL: 'zenwave.stategraph.webview';
export declare const STATEGRAPH_WEBVIEW_PROTOCOL_VERSION: 1;
export declare const STATEGRAPH_WEBVIEW_DIRECTORY: 'webview';
export declare const STATEGRAPH_WEBVIEW_ENTRY: 'webview/index.html';
export declare const STATEGRAPH_WEBVIEW_INBOUND_MESSAGES: readonly ['renderStateGraph', 'selectTrace'];
export declare const STATEGRAPH_WEBVIEW_OUTBOUND_MESSAGES: readonly ['webviewReady', 'openSourceLine', 'openReplay', 'openSequence', 'selectionChanged'];

/** Which finding, as zenwave/flowTrace names it: the check, and the line and subject when the start has several of that check. */
export interface FindingRef {
  check: string;
  line?: number;
  subject?: string;
}

/** What a host can open for a finding, beside the panel. */
export type FindingLink = 'replay' | 'sequence';

/** A step of a trace, whatever its number is: the state it reaches and the command or timer that does. */
export interface StepRef {
  stateId: string;
  command?: string;
  timer?: string;
}

/**
 * What to load: the trace of a finding, or the shortest trace to a state. Exactly one of finding and stateId; a
 * finding wins when both are given. A selection that names nothing the page has is ignored.
 */
export interface TraceSelection {
  finding?: FindingRef;
  stateId?: string;
  /** The step to stand on: 0 is the start state. The last step of the trace when absent. */
  step?: number;
  /** The step to stand on, instead of its number. When the trace does not have it, the page stands on the last one and says so. */
  at?: StepRef;
  /**
   * What the user chose or stood on is not in this graph, and the page says so. `step`: the trace is loaded at its last step.
   * `trace`: given with neither finding nor stateId, the page shows the start state.
   */
  lost?: 'step' | 'trace';
  /**
   * With stateId: the user came to that state by their own steps (selectionChanged said `manual`), which cannot be loaded
   * again. The page loads the shortest trace to it and says that the steps are gone.
   */
  manual?: boolean;
}

/**
 * Host to page. stateGraph, exploration and flowGraph are the server's JSON, passed through unchanged:
 * the result of zenwave/flowStateGraph, of zenwave/flowExploration and the full EventFlow view model of the flow
 * (zenwave/eventFlowViews). A field that is left out keeps what the page has.
 */
export interface RenderStateGraphMessage {
  type: 'renderStateGraph';
  payload: {
    /**
     * The whole graph of one start. A new graph clears the trace: the page shows the start state, or `select` when it is
     * given. Null clears the graph and the page waits again.
     */
    stateGraph?: unknown;
    /** The findings come from here: those of the start the graph is for, then those of the flow as a whole. Null clears them. */
    exploration?: unknown;
    /** The flow's EventFlow view model, the full diagram, for E. Null shows a note instead. */
    flowGraph?: unknown;
    /** Something stable for one diagram, such as the document URI, the flow and the start. The EventFlow canvas frames on it. */
    diagramId?: string;
    /**
     * What the host can open for a finding: the panel shows a link for each on a finding that has a trace and a line, and
     * sends openReplay or openSequence. No links when it was never sent; an empty list removes them.
     */
    links?: readonly FindingLink[];
    /** What to load once this bundle is in, for a panel opened from a finding. */
    select?: TraceSelection;
    /** The host's own name for this render, opaque to the page: it comes back in every message about it. Optional. */
    renderId?: string;
  };
}

/** Host to page: load a trace in the panel that is open, such as when the user chooses another finding in the editor. */
export interface SelectTraceMessage {
  type: 'selectTrace';
  payload: TraceSelection;
}

export type StateGraphWebviewInboundMessage = RenderStateGraphMessage | SelectTraceMessage;

/** Page to host, sent once when the page has loaded. */
export interface WebviewReadyMessage {
  type: 'webviewReady';
  payload?: {
    protocol: typeof STATEGRAPH_WEBVIEW_PROTOCOL;
    protocolVersion: number;
  };
}

/**
 * Page to host, sent when the user clicks a line number: of a step in the timeline, or of a finding. The line is a line
 * of the flow's ZFL document, which the host knows, or, with `system`, of that system's ZDL. The page never sends it for a host message or for moving between steps.
 */
export interface OpenSourceLineMessage {
  type: 'openSourceLine';
  payload: {
    /** 1-based, as the server reports it. */
    line: number;
    /** The step's command or timer, when the line belongs to a step. */
    command?: string;
    timer?: string;
    /** The state the step reaches. */
    stateId?: string;
    /** The check, when the line belongs to a finding. */
    check?: string;
    /** The system, by its name in the flow, whose ZDL the line is a line of. Absent for a line of the ZFL document. */
    system?: string;
    /** The renderId of the graph the user clicked on, when the host gave one. */
    renderId?: string;
  };
}

/** The key of a finding in a zenwave/flowTrace request. `subject` is there when the finding has one. */
export interface FindingKey {
  check: string;
  /** 1-based, as the server reports it. */
  line: number;
  subject?: string;
}

/** Page to host, when the user asks for the replay of a finding on the EventFlow diagram. Only sent when `links` has `replay`. */
export interface OpenReplayMessage {
  type: 'openReplay';
  payload: { finding: FindingKey; renderId?: string };
}

/** Page to host, when the user asks for the sequence diagram of a finding. Only sent when `links` has `sequence`. */
export interface OpenSequenceMessage {
  type: 'openSequence';
  payload: { finding: FindingKey; renderId?: string };
}

/**
 * Page to host, when the user looks at something else: another trace, or another step of it (also while it plays). Never
 * sent for a host message. Neither finding nor stateId when no trace is loaded.
 */
export interface SelectionChangedMessage {
  type: 'selectionChanged';
  payload: {
    /** The finding whose trace is loaded. */
    finding?: FindingRef;
    /** The state the loaded trace leads to; with `manual`, the state the user stands on. */
    stateId?: string;
    /** Where the user stands on the trace: 0 is the start state. */
    step: number;
    /** How many steps the trace has: the user stands on the last one when `step` is the same. */
    steps: number;
    /** The step the user stands on, to find it again in another graph. Absent at the start state and with `manual`. */
    at?: StepRef;
    /** The trace is the user's own steps (manual simulation), which no selection loads again. */
    manual?: true;
    /** The renderId of the graph the user looks at, when the host gave one. */
    renderId?: string;
  };
}

export type StateGraphWebviewOutboundMessage = WebviewReadyMessage | OpenSourceLineMessage | OpenReplayMessage | OpenSequenceMessage | SelectionChangedMessage;
