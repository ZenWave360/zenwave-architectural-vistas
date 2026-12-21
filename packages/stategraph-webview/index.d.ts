export declare const STATEGRAPH_WEBVIEW_PROTOCOL: 'zenwave.stategraph.webview';
export declare const STATEGRAPH_WEBVIEW_PROTOCOL_VERSION: 1;
export declare const STATEGRAPH_WEBVIEW_DIRECTORY: 'webview';
export declare const STATEGRAPH_WEBVIEW_ENTRY: 'webview/index.html';
export declare const STATEGRAPH_WEBVIEW_INBOUND_MESSAGES: readonly ['renderStateGraph', 'selectTrace'];
export declare const STATEGRAPH_WEBVIEW_OUTBOUND_MESSAGES: readonly ['webviewReady', 'openSourceLine'];

/** Which finding, as zenwave/flowTrace names it: the check, and the line and subject when the start has several of that check. */
export interface FindingRef {
  check: string;
  line?: number;
  subject?: string;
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
    /** What to load once this bundle is in, for a panel opened from a finding. */
    select?: TraceSelection;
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
 * of the flow's ZFL document, which the host knows. The page never sends it for a host message or for moving between steps.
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
  };
}

export type StateGraphWebviewOutboundMessage = WebviewReadyMessage | OpenSourceLineMessage;
