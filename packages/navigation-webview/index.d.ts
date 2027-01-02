export declare const NAVIGATION_WEBVIEW_PROTOCOL: 'zenwave.navigation.webview';
export declare const NAVIGATION_WEBVIEW_PROTOCOL_VERSION: 1;
export declare const NAVIGATION_WEBVIEW_DIRECTORY: 'webview';
export declare const NAVIGATION_WEBVIEW_ENTRY: 'webview/index.html';
export declare const NAVIGATION_WEBVIEW_INBOUND_MESSAGES: readonly ['state', 'error'];
export declare const NAVIGATION_WEBVIEW_OUTBOUND_MESSAGES: readonly ['ready', 'openSource', 'openDiagram', 'tourSlide', 'tourSettings'];

/** Where something is in a file. Lines and columns are 1-based. */
export interface NavigationPlace {
  /** As in the graph: with zenwave/navigationMap, a URI. */
  file: string;
  line: number;
  column: number;
}

/**
 * The graph as dsl-kotlin writes it (spec:flows/navigation-map#nav-r9): the `graph` of zenwave/navigationMap, passed through unchanged. The
 * page reads the inside itself and ignores what it does not know, so a host needs no more than this.
 */
export interface NavigationGraph {
  screens: { id: string; [field: string]: unknown }[];
  actions: { id: string; screen: string; [field: string]: unknown }[];
  views: unknown[];
  edges: unknown[];
  unused: unknown[];
  findings: unknown[];
  files: unknown[];
  [extra: string]: unknown;
}

/**
 * The `tour` of zenwave/specTour, passed through unchanged, with its `sources` as `files`: where each path of the tour is. The page reads the
 * inside itself and ignores what it does not know.
 */
export interface NavigationTour {
  useCase: string;
  language: string;
  stories: unknown[];
  doubts: unknown[];
  files: { path: string; uri: string }[];
  [extra: string]: unknown;
}

/** What the user chose for every tour. The page reads only what it knows. */
export interface NavigationTourSettings {
  /** The speed of the voice. 1 is its own. */
  rate?: number;
  /** The voice for each language. */
  voices?: Readonly<Record<string, string>>;
  /** Whether the narration is unfolded. */
  isRead?: boolean;
}

/** Host to page: what to show. A field that is left out keeps what the page has. */
export interface StateMessage {
  type: 'state';
  payload: {
    /** Grows with every new state. The page drops a state with a smaller one than it has. */
    revision: number;
    /** What the map is of, such as the name of the folder. */
    title?: string;
    graph?: NavigationGraph;
    /**
     * The id of a screen, an action or an unused service. The page marks its card and brings it into sight, without opening it. With a
     * screen open over the map, it shows that card there. It acts only when it is not the `focus` it had, so it can be in every state.
     * One that is not in the graph yet waits for it. To ask again for the same one, send `null` before.
     */
    focus?: string | null;
    /** A Spec Tour over the map, or null to close it. Left out, the one of the page stays. */
    tour?: NavigationTour | null;
    /** The last `tourSettings` that the page sent, also from another page. Left out, the page has its own. */
    tourSettings?: NavigationTourSettings;
    /** The host answers `openDiagram`. Without it, or before a state says it, the page has no buttons to the diagrams. */
    canOpenDiagrams?: boolean;
  };
}

/** Host to page: something could not be done. It stays until a state with a greater `revision`, or until the user dismisses it. */
export interface ErrorMessage {
  type: 'error';
  payload: { message: string };
}

export type NavigationWebviewInboundMessage = StateMessage | ErrorMessage;

/** Page to host, sent once when the page has loaded. The host answers with the first state. */
export interface ReadyMessage {
  type: 'ready';
  payload: { protocol: typeof NAVIGATION_WEBVIEW_PROTOCOL; protocolVersion: number };
}

/** The user wants to see where what a screen has, or a finding, comes from. */
export interface OpenSourceMessage { type: 'openSource'; payload: NavigationPlace }

/** Something of a ZDL whose diagram the host opens beside the page. */
export interface NavigationDiagram {
  /** The ZDL, as in the graph. */
  file: string;
  /** `Command` is also a query. */
  kind: 'Command' | 'Event';
  /** Its exact name in the ZDL: `OrderService.placeOrder`, or `OrderPlaced`. */
  name: string;
}

/** The user wants to see a diagram. Only for a host that said `canOpenDiagrams`. */
export interface OpenDiagramMessage { type: 'openDiagram'; payload: NavigationDiagram }

/** Where the user is in the tour, each time it changes, and null when it closes. The slides begin at 1. */
export interface TourSlideMessage { type: 'tourSlide'; payload: { useCase: string; mode: 'stakeholder' | 'architect'; slide: number; title: string; at?: string } | null }

/** The user chose how the tours are heard and read: the host keeps it, and sends it with the first state of the next page. */
export interface TourSettingsMessage { type: 'tourSettings'; payload: NavigationTourSettings }

export type NavigationWebviewOutboundMessage = ReadyMessage | OpenSourceMessage | OpenDiagramMessage | TourSlideMessage | TourSettingsMessage;
