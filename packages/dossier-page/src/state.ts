/*
 * What the page knows: the last state of the host, with what the user did since on top (spec:flows/dossier#dos-r25). Pure.
 */
import { applyCheck, applyFull, moveBeside, reuse, toItems, type Beside } from './tree.ts';
import type { DossierItem, DossierNode, DossierProblem, DossierSelection, DossierSource, StatePayload } from './types.ts';

/** Something the user did that the host has not answered yet. */
export type Pending =
  | { type: 'check'; id: string; checked: boolean }
  | { type: 'full'; id: string; full: boolean }
  /** The host gets it as an order, when everything before it has its answer: see dueOrder. */
  | ({ type: 'move'; sent?: boolean } & Beside)
  | { type: 'preset'; preset: string };

export interface PageState {
  /** -1 before the first state. */
  revision: number;
  /** An outline came: there is something to show. */
  outlined: boolean;
  title: string;
  selection: DossierSelection;
  parts: DossierNode[];
  outlineProblems: DossierProblem[];
  document: { content: string; problems: DossierProblem[]; /** The outline the document was written from: it finds an element in it. */ parts: DossierNode[] } | undefined;
  sources: DossierSource[];
  /** What it is compared with, as written. */
  since: string | undefined;
  canCompare: boolean;
  busy: boolean;
  pending: Pending[];
  error: string | undefined;
  /** The revision the page had when the error came. */
  errorRevision: number;
}

export const INITIAL: PageState = {
  revision: -1,
  outlined: false,
  title: '',
  selection: { preset: 'stakeholders', files: [], items: null },
  parts: [],
  outlineProblems: [],
  document: undefined,
  sources: [],
  since: undefined,
  canCompare: false,
  busy: false,
  pending: [],
  error: undefined,
  errorRevision: -1,
};

/**
 * The page with a new state of the host. One older than the last is dropped. While the host is `busy` its state may not have what the
 * user did, so that stays on top; a state that is not busy is the answer, and it wins. Only a move that was not sent waits still. An error
 * goes away with a newer state: the one that follows it may be the state from before the action that failed, sent again.
 */
export function receive(page: PageState, state: StatePayload): PageState {
  if (state.revision < page.revision) return page;
  const parts = state.outline ? reuse(page.parts, state.outline.parts) : page.parts;
  return {
    ...page,
    revision: state.revision,
    outlined: page.outlined || state.outline !== undefined,
    title: state.title ?? page.title,
    selection: state.selection ?? page.selection,
    parts,
    outlineProblems: state.outline?.problems ?? page.outlineProblems,
    document: state.document ? { ...state.document, parts } : page.document,
    sources: state.sources ?? page.sources,
    since: state.since === undefined ? page.since : state.since?.label,
    canCompare: state.canCompare ?? page.canCompare,
    busy: state.busy,
    pending: state.busy ? page.pending : page.pending.filter((action) => action.type === 'move' && !action.sent),
    error: state.busy || state.revision <= page.errorRevision ? page.error : undefined,
  };
}

/** The host could not do it: what the user did since the last state is undone. */
export function fail(page: PageState, message: string): PageState {
  return { ...page, error: message, errorRevision: page.revision, busy: false, pending: [] };
}

export function act(page: PageState, action: Pending): PageState {
  return { ...page, pending: [...page.pending, action], error: undefined };
}

/** Nothing to show yet, whatever the host has said. */
export const isWaiting = (page: PageState): boolean => !page.outlined;

const isHeld = (action: Pending): action is Pending & { type: 'move' } => action.type === 'move' && !action.sent;

export interface Order {
  items: DossierItem[];
  /** The parts are in an order made by hand, which another preset keeps. */
  ordered?: true;
}

/**
 * The order to send now, once there is nothing the host has not answered: its last answer with the moves of the user, so it says nothing else
 * than an order. Undefined while the page waits, and without `order` when the answer left nothing to move. Then the page is `ordered`.
 */
export function dueOrder(page: PageState): { order: Order | undefined } | undefined {
  if (page.busy || page.pending.length === 0 || !page.pending.every(isHeld)) return undefined;
  const after = currentParts(page);
  if (after === page.parts) return { order: undefined };
  const moved = after.some((part, index) => part.id !== page.parts[index]!.id);
  return { order: { items: toItems(after, page.selection.items), ...(moved ? { ordered: true } : {}) } };
}

/** The page once what `dueOrder` says is done. */
export function ordered(page: PageState): PageState {
  const nothing = currentParts(page) === page.parts;
  return { ...page, pending: nothing ? [] : page.pending.map((action) => (action.type === 'move' ? { ...action, sent: true } : action)) };
}

/** The tree on the screen: the one of the host with what the user did since. */
export function currentParts({ parts, pending }: PageState): DossierNode[] {
  return pending.reduce<DossierNode[]>((tree, action) => {
    switch (action.type) {
      case 'check': return applyCheck(tree, action.id, action.checked);
      case 'full': return applyFull(tree, action.id, action.full);
      case 'move': return moveBeside(tree, action);
      default: return tree;
    }
  }, parts);
}

export function currentPreset({ selection, pending }: PageState): string {
  return pending.reduce((preset, action) => (action.type === 'preset' ? action.preset : preset), selection.preset);
}

/** Every problem once: the ones of the document repeat those of its outline. A document of an older outline has nothing to say. */
export function allProblems({ outlineProblems, document, parts }: PageState): DossierProblem[] {
  const seen = new Set<string>();
  return [...(document?.parts === parts ? document.problems : []), ...outlineProblems].filter((problem) => {
    const key = JSON.stringify([problem.severity, problem.kind, problem.message, problem.source, problem.item]);
    return !seen.has(key) && seen.add(key);
  });
}
