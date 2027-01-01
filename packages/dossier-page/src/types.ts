/*
 * The JSON of dsl-docs (spec:flows/dossier#dos-t1) as the server sends it (spec:flows/dossier#dos-r24). dsl-docs leaves out a
 * field that has its default value, so the page fills those (see read.ts). A field the page does not know stays on its node or item.
 */

export type DossierNodeKind = 'PART' | 'USE_CASE' | 'FLOW' | 'BLUEPRINT' | 'GROUP' | 'BLOCK' | 'COMMAND' | 'AGGREGATE' | 'EVENT' | 'RULE' | 'ADR' | 'TERM' | 'ENTITY' | 'EVENT_MODEL' | 'GUARANTEE' | 'MISSING';

export interface DossierNode {
  id: string;
  /** One the page does not know is shown with a neutral badge. */
  kind: DossierNodeKind | (string & {});
  title: string;
  checked: boolean;
  new: boolean;
  full: boolean;
  usedBy: string[];
  /** What the comparison with a base says of it (spec:flows/dossier#dos-r14). Not the same as `new`: that is of the selection. */
  change?: 'NEW' | 'CHANGED';
  children: DossierNode[];
  [extra: string]: unknown;
}

/** A saved element: a node with only its id, its check, its marks and what is inside it. */
export interface DossierItem {
  id: string;
  checked: boolean;
  full?: boolean;
  items?: DossierItem[];
  [extra: string]: unknown;
}

export interface DossierSelection {
  preset: string;
  files: string[];
  items: DossierItem[] | null;
  [extra: string]: unknown;
}

export interface DossierProblem {
  severity: 'ERROR' | 'WARNING' | (string & {});
  kind: string;
  message: string;
  /** The path of a file. */
  source?: string;
  /** The id of an element of the outline. */
  item?: string;
}

export interface DossierSource {
  path: string;
  uri?: string;
  kind?: string;
}

export type ExportFormat = 'markdown' | 'html';
/** Where the links of an export to the files of the spec go (spec:flows/dossier#dos-r28). */
export type ExportLinks = { kind: 'relative' | 'none' } | { kind: 'github'; ref: string };
/** What the host offers for the links of an export. */
export interface ExportOptions { github: boolean; refs: { name: string; kind: string }[] }

/** The payload of `state`, read. Undefined is what the host left out: the page keeps what it has. */
export interface StatePayload {
  revision: number;
  title?: string;
  selection?: DossierSelection;
  outline?: { parts: DossierNode[]; problems: DossierProblem[] };
  document?: { content: string; problems: DossierProblem[] };
  sources?: DossierSource[];
  /** What the dossier is compared with; null is with nothing any more. */
  since?: { label: string } | null;
  /** The host can compare it (spec:flows/dossier#dos-r14). */
  canCompare?: boolean;
  busy: boolean;
}
