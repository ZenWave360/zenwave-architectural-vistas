export declare const EVENTFLOW_WEBVIEW_PROTOCOL: 'zenwave.eventflow.webview';
export declare const EVENTFLOW_WEBVIEW_PROTOCOL_VERSION: 1;
export declare const EVENTFLOW_WEBVIEW_DIRECTORY: 'webview';
export declare const EVENTFLOW_WEBVIEW_ENTRY: 'webview/index.html';
export declare const EVENTFLOW_WEBVIEW_INBOUND_MESSAGES: readonly [
  'renderBundle',
  'setViewMode',
  'setDisplaySettings',
  'highlightNode',
  'setHighlight',
  'setVariantMarks',
  'renderGraph',
  'savePositionsFailed',
];
export declare const EVENTFLOW_WEBVIEW_OUTBOUND_MESSAGES: readonly ['webviewReady'];

export declare const EVENTFLOW_WEBVIEW_TOOLBAR_DIRECTORY: 'webview-toolbar';
export declare const EVENTFLOW_WEBVIEW_TOOLBAR_ENTRY: 'webview-toolbar/index.html';
export declare const EVENTFLOW_WEBVIEW_TOOLBAR_OUTBOUND_MESSAGES: readonly ['webviewReady', 'viewModeChanged', 'variantChanged', 'savePositions', 'labelsChanged', 'lanesChanged'];

export type EventFlowViewMode = 'flow' | 'services';
export type LanesMode = 'none' | 'systems' | 'services';

export interface EventFlowDisplaySettings {
  humanizeLabels?: boolean;
  /** Requested server layout; omitted settings retain their value (initially none). */
  lanes?: LanesMode;
}

/** One variant of a flow, as zenwave/eventFlowViews lists it. The page shows title and sends id back. */
export interface FlowVariant {
  id: string;
  title: string;
  /** The end outcome, and the start followed by the choices taken. Absent from an older server. */
  outcome?: string;
  steps?: string[];
}

/**
 * A line of the variant tree (EF-R25). steps are those the line adds to its parent. A leaf's id is its variant's id;
 * the id of a line with children stands for every variant under it, and count says how many.
 */
export interface FlowVariantNode {
  id: string;
  steps: string[];
  title: string;
  count: number;
  children: FlowVariantNode[];
}

/** The variants that end in one outcome, as a prefix tree. Groups come in the order of the flow's `end`. */
export interface FlowVariantGroup {
  outcome: string;
  nodes: FlowVariantNode[];
}

/** Host to page. flowGraph and serviceGraph are the server's view models, passed through unchanged. */
export interface RenderBundleMessage {
  type: 'renderBundle';
  payload: {
    flowGraph?: unknown;
    serviceGraph?: unknown;
    viewMode?: EventFlowViewMode;
    displaySettings?: EventFlowDisplaySettings;
    /**
     * True when the server offers lanes. The toolbar page shows the Lanes control only for true; false or absent (older hosts)
     * hides it and treats lanes as none. Always sent by current hosts.
     */
    lanesSupported?: boolean;
    /**
     * A host should send something stable for one diagram, such as the document URI and the flow name.
     * diagramId belongs to the diagrams in the same renderBundle; a bundle with a graph and no diagramId has no identity.
     * A bundle that changes only viewMode or display settings leaves the identity alone.
     * A variant bundle keeps the full diagram's diagramId. The page frames the flow on this id together with variant.
     */
    diagramId?: string;
    /**
     * Variants of this flow. Omit to leave the current list. An empty list hides the dropdown.
     * Entries without a non-empty string id are ignored. The page keeps this order.
     */
    variants?: FlowVariant[];
    /**
     * The variants grouped by outcome as a prefix tree (EF-R25), from zenwave/eventFlowViews `variantTree`. Omit to leave
     * the current tree. The toolbar page draws the dropdown as optgroups when there is one, and the flat list otherwise.
     * Any id in the tree can be sent as `variant` and comes back in variantChanged.
     */
    variantTree?: FlowVariantGroup[];
    /**
     * The variant whose laid-out flowGraph this bundle carries, or null for the full diagram.
     * Omit to leave the current selection. An id that is neither in the current variants nor in the variant tree selects the full diagram.
     * The page does not choose or lay out a graph for this field. It shows flowGraph as sent.
     */
    variant?: string | null;
    /**
     * What the host did with the positions saved for this flow. Omit to leave the current value. The toolbar page
     * notes exists true with applied false ("Saved positions do not match this flow; automatic layout", with the
     * number of missing node ids when given) and may show a subtle indicator for applied true. The minimal page shows nothing.
     * Not shown while a variant is on screen.
     */
    savedPositions?: { exists: boolean; applied: boolean; missing?: string[] };
  };
}

export interface SetViewModeMessage {
  type: 'setViewMode';
  payload: { viewMode: EventFlowViewMode };
}

/** Merged into the current settings: fields that are not sent keep their values. */
export interface SetDisplaySettingsMessage {
  type: 'setDisplaySettings';
  payload: { displaySettings: EventFlowDisplaySettings };
}

/** nodeId is a flow view node id (for example a hierarchy node's viewNodeIds entry), or null to clear. */
export interface HighlightNodeMessage {
  type: 'highlightNode';
  payload: { nodeId: string | null };
}

/**
 * Host to page: emphasise the given nodes and edges of the flow diagram and dim the rest (FX-R13). The host works out
 * which ids; the page only draws them. Layout, pan and zoom are kept. The view moves to the highlighted nodes when
 * they are off screen, keeping its zoom when they fit. Ids that are not in the diagram are ignored, and a highlight
 * with no id that is in the diagram dims nothing. null clears it. It applies to the flow view with or without lanes,
 * and the page keeps it until the next setHighlight or until a renderBundle changes the diagram identity (another diagramId). A re-render with the same diagramId keeps it. A host that never sends it sees no change. label is not drawn
 * on the diagram: the page in webview-toolbar/ shows it in its status bar.
 */
export interface SetHighlightMessage {
  type: 'setHighlight';
  payload: { highlight: { nodeIds: string[]; edgeIds: string[]; label?: string } | null };
}

/**
 * Host to page: mark the failing variants of the dropdown (FV-R8). marks maps a variant id (the id of a variant in
 * renderBundle.variants) to the messages of its findings. A leaf with an entry ends with ✗, a line with children shows
 * how many of the variants under it fail, `authorized (14, 3 ✗)`, and the option's tooltip lists the findings. The host decides
 * what fails; the page only counts. null or {} clears the marks. They stay until the next setVariantMarks and are cleared by a
 * renderBundle that changes the diagram identity. A host that never sends it sees no change.
 */
export interface SetVariantMarksMessage {
  type: 'setVariantMarks';
  payload: { marks: Record<string, string[]> | null };
}

/** Legacy: a flow graph alone. Prefer renderBundle. */
export interface RenderGraphMessage {
  type: 'renderGraph';
  payload: { graph: unknown };
}

/**
 * Host to page, after a savePositions the host could not write. The page in webview-toolbar/ shows message in its status
 * bar and brings the Save positions control back, until the next click on it or the next renderBundle. The page in
 * webview/ ignores it.
 */
export interface SavePositionsFailedMessage {
  type: 'savePositionsFailed';
  payload: { message: string };
}

export type EventFlowWebviewInboundMessage =
  | SavePositionsFailedMessage
  | RenderBundleMessage
  | SetViewModeMessage
  | SetDisplaySettingsMessage
  | HighlightNodeMessage
  | SetHighlightMessage
  | SetVariantMarksMessage
  | RenderGraphMessage;

/** Page to host, sent once when the page has loaded. payload was added in protocol version 1. */
export interface WebviewReadyMessage {
  type: 'webviewReady';
  payload?: {
    protocol: typeof EVENTFLOW_WEBVIEW_PROTOCOL;
    protocolVersion: number;
  };
}

/**
 * Page to host, sent by the page in webview-toolbar/ when the user changes the view in its selector. It is not sent for
 * a host setViewMode or renderBundle, and the page in webview/ never sends it. A host may ignore it.
 */
export interface ViewModeChangedMessage {
  type: 'viewModeChanged';
  payload: { viewMode: EventFlowViewMode };
}

/**
 * Page to host, sent by the page in webview-toolbar/ when the user chooses a variant or the full diagram.
 * variant is an id from renderBundle.variants, or null for the full diagram. The page does not change the graph:
 * it waits for the host to send renderBundle. It is not sent when the host set the choice, and the page in webview/
 * never sends it. A host may ignore it.
 */
export interface VariantChangedMessage {
  type: 'variantChanged';
  payload: { variant: string | null };
}

/**
 * Page to host, sent by the page in webview-toolbar/ when the user clicks Save positions. The button shows only in the
 * Flow view of the full diagram, after a node was moved since the last renderBundle with a graph. positions holds every
 * node of the full diagram as shown, by node id, rounded to whole numbers. The host writes all of them or none, and
 * discarding saved positions is the host's. Never sent for lanes or a variant, and the page in webview/ never sends it.
 */
export interface SavePositionsMessage {
  type: 'savePositions';
  payload: { positions: Record<string, { x: number; y: number }> };
}

/**
 * Page to host, sent by the page in webview-toolbar/ when the user flips the Humanize labels toggle. The page has
 * already re-rendered its labels. It is not sent when the host set displaySettings.humanizeLabels, and the page in
 * webview/ never sends it. A host may ignore it, or keep the choice and send it back as displaySettings.
 */
export interface LabelsChangedMessage {
  type: 'labelsChanged';
  payload: { humanize: boolean };
}

/** User choice only; the host keeps it per diagram and returns server-positioned bands in flowGraph. */
export interface LanesChangedMessage {
  type: 'lanesChanged';
  payload: { lanes: LanesMode };
}
