/*
 * The JSON of dsl-docs (spec:flows/dossier#dos-t1) as the server sends it (spec:flows/dossier#dos-r42). The page fills what is left out
 * (see read.ts).
 */

export interface DossierProblem {
  severity: 'ERROR' | 'WARNING' | (string & {});
  kind: string;
  message: string;
  /** The path of a file. */
  source?: string;
}

export interface DossierSource {
  path: string;
  uri?: string;
  kind?: string;
}

/** An element of the design that a link of the document names, with its exact name in its file (spec:flows/dossier#dos-r42). */
export interface DesignElement { kind: 'Command' | 'Aggregate' | 'Entity' | 'Event' | 'Flow'; name: string }

/** What the annex of an export has (spec:flows/dossier#dos-r37). */
export interface ExportDesign { aggregates: boolean; commands: boolean; events: boolean; apis: boolean }

export type ExportFormat = 'markdown' | 'html';
/** Where the links of an export to the files of the spec go (spec:flows/dossier#dos-r28). */
export type ExportLinks = { kind: 'relative' | 'none' } | { kind: 'github'; ref: string };
/** What the user chose in the menu. Without `design` there is no annex. */
export interface ExportChoice { format: ExportFormat; links: ExportLinks; design?: ExportDesign }
/** What the host offers for the links of an export. */
export interface ExportOptions { github: boolean; refs: { name: string; kind: string }[] }

/** The payload of `state`, read. Undefined is what the host left out: the page keeps what it has. */
export interface StatePayload {
  revision: number;
  title?: string;
  document?: { content: string; problems: DossierProblem[] };
  sources?: DossierSource[];
  /** What the dossier is compared with; null is with nothing any more. */
  since?: { label: string } | null;
  /** The host can compare it (spec:flows/dossier#dos-r14). */
  canCompare?: boolean;
  busy: boolean;
}
