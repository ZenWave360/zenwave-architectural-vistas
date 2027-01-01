export declare const DOSSIER_WEBVIEW_PROTOCOL: 'zenwave.dossier.webview';
export declare const DOSSIER_WEBVIEW_PROTOCOL_VERSION: 2;
export declare const DOSSIER_WEBVIEW_DIRECTORY: 'webview';
export declare const DOSSIER_WEBVIEW_ENTRY: 'webview/index.html';
export declare const DOSSIER_WEBVIEW_INBOUND_MESSAGES: readonly ['state', 'error', 'exportOptions', 'designDocument'];
export declare const DOSSIER_WEBVIEW_OUTBOUND_MESSAGES: readonly ['ready', 'openSource', 'openLink', 'compare', 'stopComparing', 'exportMenu', 'designDocument', 'export'];

export interface DossierProblem {
  severity: 'ERROR' | 'WARNING';
  kind: string;
  message: string;
  /** The path of a file, as in `sources`. */
  source?: string;
}

export interface DossierSource {
  path: string;
  uri: string;
  kind: string;
}

/**
 * Host to page: what to show. document and sources are the result of zenwave/dossier, passed through unchanged. A field that is left out keeps
 * what the page has, so `{ revision, busy: true }` only says that the host is working.
 */
export interface StateMessage {
  type: 'state';
  payload: {
    /** Grows with every new state. The page drops a state with a smaller one than it has. */
    revision: number;
    /** The name of the dossier: in the header, and the title of the HTML. */
    title?: string;
    /** The Markdown, without an annex. Its problems are beside it and never in it. */
    document?: { content: string; problems: DossierProblem[] };
    sources?: DossierSource[];
    /** The version the document is compared with. Null: with none any more. */
    since?: { label: string } | null;
    /** The host can compare with another version: the page offers it. False until a state says it. */
    canCompare?: boolean;
    /** The host is working on a newer one. Nothing is exported until it comes. */
    busy?: boolean;
  };
}

/**
 * Host to page: something could not be done. The page shows it, and leaves the export that was waiting for `designDocument`, if any. It stays until
 * a state with a greater `revision` than the last one.
 */
export interface ErrorMessage {
  type: 'error';
  payload: { message: string };
}

/**
 * Host to page: the answer to `exportMenu`. `github` says that a repository of the dossier is there; `refs` are its branches and tags, the one
 * to offer first at the start. Without it the page offers no links to GitHub.
 */
export interface ExportOptionsMessage {
  type: 'exportOptions';
  payload: { github: boolean; refs: { name: string; kind: 'branch' | 'tag' }[] };
}

/** Host to page: the document with its annex, with the `request` of the page. One that the page does not wait for any more is dropped. */
export interface DesignDocumentAnswer { type: 'designDocument'; payload: { request: number; content: string } }

export type DossierWebviewInboundMessage = StateMessage | ErrorMessage | ExportOptionsMessage | DesignDocumentAnswer;

/** Page to host, sent once when the page has loaded. The host answers with the first state. */
export interface ReadyMessage {
  type: 'ready';
  payload: { protocol: typeof DOSSIER_WEBVIEW_PROTOCOL; protocolVersion: number };
}

/** An element of the design, with its exact name in its file: `Service.method` or `Aggregate.command` for a command. */
export interface DesignElement { kind: 'Command' | 'Aggregate' | 'Entity' | 'Event' | 'Flow'; name: string }

/**
 * The user wants to see a file: a `path` of `sources`, at the `fragment` when there is one, a line as `L12` or the anchor of a heading. With an
 * `element`, the diagram of that element, and the file when the host cannot show it. From a link of the document the path may be of any file, as
 * someone else may have written it: only open the ones of `sources`.
 */
export interface OpenSourceMessage { type: 'openSource'; payload: { path: string; fragment?: string; element?: DesignElement } }

/** The user clicked a link of the document that leaves it: `http`, `https` or `mailto`. The document is not trusted: ask as for any other link. */
export interface OpenLinkMessage { type: 'openLink'; payload: { href: string } }

/** The user wants to see what changed since another version: the host asks which, and answers with a state that has `since`. */
export interface CompareMessage { type: 'compare' }

/** The user does not want the comparison any more: the host answers with a state with `since: null`. */
export interface StopComparingMessage { type: 'stopComparing' }

/** The user opened the menu of the exports: the host answers with `exportOptions`. */
export interface ExportMenuMessage { type: 'exportMenu' }

/** Where the links of the exported document to the files of the spec go. A `ref` may have been typed: the host checks it. */
export type ExportLinks = { kind: 'relative' | 'none' } | { kind: 'github'; ref: string };

/** What the annex of an export has: `design` of zenwave/dossier. At least one is true. */
export interface ExportDesign { aggregates: boolean; commands: boolean; events: boolean; apis: boolean }

/** The user exports with *Export design*: the host answers with `designDocument`, and the same `request`. */
export interface DesignDocumentRequest { type: 'designDocument'; payload: { request: number; design: ExportDesign } }

/** The user exports the document: the Markdown as it was received, or one HTML file. The host writes its `links` and saves it, asking only where. */
export interface ExportMessage { type: 'export'; payload: { format: 'markdown' | 'html'; content: string; links: ExportLinks } }

export type DossierWebviewOutboundMessage = ReadyMessage | OpenSourceMessage | OpenLinkMessage | CompareMessage | StopComparingMessage | ExportMenuMessage
  | DesignDocumentRequest | ExportMessage;
