/*
 * What the page knows: the last state of the host, with what the user did since on top (spec:flows/dossier#dos-r25). Pure.
 */
import { applyCheck, applyFull, applyMove } from './tree.ts';
import type { DossierNode, DossierProblem, DossierSelection, DossierSource, StatePayload } from './types.ts';

/** Something the user did that the host has not answered yet. */
export type Pending =
  | { type: 'check'; id: string; checked: boolean }
  | { type: 'full'; id: string; full: boolean }
  | { type: 'move'; id: string; index: number }
  | { type: 'preset'; preset: string };

export interface PageState {
  /** -1 before the first state. */
  revision: number;
  title: string;
  selection: DossierSelection;
  parts: DossierNode[];
  outlineProblems: DossierProblem[];
  document: { content: string; problems: DossierProblem[]; /** The outline the document was written from: it finds an element in it. */ parts: DossierNode[] } | undefined;
  sources: DossierSource[];
  busy: boolean;
  pending: Pending[];
  error: string | undefined;
}

export const INITIAL: PageState = {
  revision: -1,
  title: '',
  selection: { preset: 'stakeholders', files: [], items: null },
  parts: [],
  outlineProblems: [],
  document: undefined,
  sources: [],
  busy: false,
  pending: [],
  error: undefined,
};

/**
 * The page with a new state of the host. One older than the last is dropped. While the host is `busy` its state may not have what the
 * user did, so that stays on top; a state that is not busy is the answer, and it wins.
 */
export function receive(page: PageState, state: StatePayload): PageState {
  if (state.revision < page.revision) return page;
  const parts = state.outline?.parts ?? page.parts;
  return {
    revision: state.revision,
    title: state.title ?? page.title,
    selection: state.selection ?? page.selection,
    parts,
    outlineProblems: state.outline?.problems ?? page.outlineProblems,
    document: state.document ? { ...state.document, parts } : page.document,
    sources: state.sources ?? page.sources,
    busy: state.busy,
    pending: state.busy ? page.pending : [],
    error: state.busy ? page.error : undefined,
  };
}

/** The host could not do it: what the user did since the last state is undone. */
export function fail(page: PageState, message: string): PageState {
  return { ...page, error: message, busy: false, pending: [] };
}

export function act(page: PageState, action: Pending): PageState {
  return { ...page, pending: [...page.pending, action], error: undefined };
}

/** The tree on the screen: the one of the host with what the user did since. */
export function currentParts({ parts, pending }: PageState): DossierNode[] {
  return pending.reduce<DossierNode[]>((tree, action) => {
    switch (action.type) {
      case 'check': return applyCheck(tree, action.id, action.checked);
      case 'full': return applyFull(tree, action.id, action.full);
      case 'move': return applyMove(tree, action.id, action.index);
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
