export declare const DOSSIER_WEBVIEW_PROTOCOL: 'zenwave.dossier.webview';
export declare const DOSSIER_WEBVIEW_PROTOCOL_VERSION: 1;
export declare const DOSSIER_WEBVIEW_DIRECTORY: 'webview';
export declare const DOSSIER_WEBVIEW_ENTRY: 'webview/index.html';
export declare const DOSSIER_WEBVIEW_INBOUND_MESSAGES: readonly ['state', 'error'];
export declare const DOSSIER_WEBVIEW_OUTBOUND_MESSAGES: readonly ['ready', 'check', 'full', 'preset', 'order', 'addFiles', 'removeFile', 'openSource', 'openLink', 'compare', 'stopComparing', 'export'];

export type DossierPreset = 'stakeholders' | 'architects';

/** An element of a selection. The page keeps the fields it does not know, such as the ones a newer dsl-docs adds. */
export interface DossierItem {
  id: string;
  checked: boolean;
  /** Only for a blueprint. */
  full?: boolean;
  /** Nobody has acted on it yet. */
  new?: boolean;
  /** Someone set its check. */
  byHand?: boolean;
  /** The use cases or the preset changed while its source was absent. */
  stale?: boolean;
  items?: DossierItem[];
  [extra: string]: unknown;
}

/** What a `*.dossier.json` holds. */
export interface DossierSelection {
  preset: DossierPreset;
  files?: string[];
  items?: DossierItem[] | null;
  /** The parts are in an order made by hand, which another preset keeps. */
  ordered?: boolean;
  [extra: string]: unknown;
}

export type DossierNodeKind = 'PART' | 'USE_CASE' | 'EVENT_MODEL' | 'FLOW' | 'BLUEPRINT' | 'GROUP' | 'BLOCK' | 'COMMAND' | 'AGGREGATE' | 'EVENT' | 'RULE' | 'ADR' | 'TERM' | 'ENTITY' | 'MISSING';

/** An element of the outline. dsl-docs leaves out a field with its default value: false, or an empty list. */
export interface DossierNode {
  id: string;
  /** One the page does not know is shown as an element, with a neutral badge. */
  kind: DossierNodeKind | (string & {});
  title: string;
  checked: boolean;
  new?: boolean;
  full?: boolean;
  byHand?: boolean;
  stale?: boolean;
  /** What the comparison with a base says of it. `new` above is of the selection. */
  change?: 'NEW' | 'CHANGED';
  usedBy?: string[];
  children?: DossierNode[];
  [extra: string]: unknown;
}

export interface DossierProblem {
  severity: 'ERROR' | 'WARNING';
  kind: string;
  message: string;
  /** The path of a file, as in `sources`. */
  source?: string;
  /** The id of an element of the outline. */
  item?: string;
}

export interface DossierSource {
  path: string;
  uri: string;
  kind: string;
}

/**
 * Host to page: what to show. selection, outline, document and sources are the result of zenwave/dossier, passed through unchanged.
 * A field that is left out keeps what the page has, so `{ revision, busy: true }` only says that the host is working.
 */
export interface StateMessage {
  type: 'state';
  payload: {
    /** Grows with every new state. The page drops a state with a smaller one than it has. */
    revision: number;
    /** The name of the dossier: in the header, and the title of the HTML. */
    title?: string;
    selection?: DossierSelection;
    outline?: { parts: DossierNode[]; problems: DossierProblem[] };
    document?: { content: string; problems: DossierProblem[] };
    sources?: DossierSource[];
    /** The version the outline and the document are compared with. Null: with none any more. */
    since?: { label: string } | null;
    /** The host can compare with another version: the page offers it. False until a state says it. */
    canCompare?: boolean;
    /**
     * The host is still working on something the user did, which this state may not have: the page keeps showing it. Without `busy` the
     * state is the answer to everything the user did, and it wins.
     */
    busy?: boolean;
  };
}

/**
 * Host to page: something could not be done. The page shows it and undoes what the user did since the last state. It stays until a state with
 * a greater `revision` than the last one, or until the user does something else.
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

export type DossierWebviewInboundMessage = StateMessage | ErrorMessage | ExportOptionsMessage;

/** Page to host, sent once when the page has loaded. The host answers with the first state. */
export interface ReadyMessage {
  type: 'ready';
  payload: { protocol: typeof DOSSIER_WEBVIEW_PROTOCOL; protocolVersion: number };
}

/** The user checked or unchecked an element: `action.check` of zenwave/dossier. */
export interface CheckMessage { type: 'check'; payload: { id: string; checked: boolean } }

/** The user turned Full blueprint on or off: `action.full`. */
export interface FullMessage { type: 'full'; payload: { id: string; full: boolean } }

/** The user chose another preset: `action.preset`. */
export interface PresetMessage { type: 'preset'; payload: { preset: DossierPreset } }

/**
 * The user moved an element: the whole tree in its new order. It never changes a check: take only the order from it. The page sends it when it
 * has the answer to everything before it. `ordered` is there when the parts were moved: set it in the selection.
 */
export interface OrderMessage { type: 'order'; payload: { items: DossierItem[]; ordered?: true } }

/** The user wants to add files: the host asks which, and adds them to `selection.files`. */
export interface AddFilesMessage { type: 'addFiles' }

/** The user removed a file that was added by hand. */
export interface RemoveFileMessage { type: 'removeFile'; payload: { path: string } }

/**
 * The user wants to see a file: a `path` of `sources`, at the `fragment` when there is one, a line as `L12` or the anchor of a heading. From a
 * link of the document the path may be of any file, as someone else may have written it: only open the ones of `sources`.
 */
export interface OpenSourceMessage { type: 'openSource'; payload: { path: string; fragment?: string } }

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

/** The user exports the document: the Markdown as it was received, or one HTML file. The host writes its `links` and saves it, asking only where. */
export interface ExportMessage { type: 'export'; payload: { format: 'markdown' | 'html'; content: string; links: ExportLinks } }

export type DossierWebviewOutboundMessage = ReadyMessage | CheckMessage | FullMessage | PresetMessage | OrderMessage | AddFilesMessage
  | RemoveFileMessage | OpenSourceMessage | OpenLinkMessage | CompareMessage | StopComparingMessage | ExportMenuMessage | ExportMessage;
