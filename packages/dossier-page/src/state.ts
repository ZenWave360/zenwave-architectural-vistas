/*
 * What the page knows: the last state of the host (spec:flows/dossier#dos-r42). Pure.
 */
import type { DossierProblem, DossierSource, StatePayload } from './types.ts';

export interface PageState {
  /** -1 before the first state. */
  revision: number;
  title: string;
  /** Undefined until it comes: there is nothing to show. */
  document: { content: string; problems: DossierProblem[] } | undefined;
  sources: DossierSource[];
  /** What it is compared with, as written. */
  since: string | undefined;
  canCompare: boolean;
  busy: boolean;
  error: string | undefined;
  /** The revision the page had when the error came. */
  errorRevision: number;
}

export const INITIAL: PageState = {
  revision: -1,
  title: '',
  document: undefined,
  sources: [],
  since: undefined,
  canCompare: false,
  busy: false,
  error: undefined,
  errorRevision: -1,
};

/**
 * The page with a new state of the host. One older than the last is dropped. An error goes away with a newer state: the one that follows
 * it may be the state from before the action that failed, sent again.
 */
export function receive(page: PageState, state: StatePayload): PageState {
  if (state.revision < page.revision) return page;
  return {
    ...page,
    revision: state.revision,
    title: state.title ?? page.title,
    document: state.document ?? page.document,
    sources: state.sources ?? page.sources,
    since: state.since === undefined ? page.since : state.since?.label,
    canCompare: state.canCompare ?? page.canCompare,
    busy: state.busy,
    error: state.busy || state.revision <= page.errorRevision ? page.error : undefined,
  };
}

/** The host could not do it. */
export function fail(page: PageState, message: string): PageState {
  return { ...page, error: message, errorRevision: page.revision, busy: false };
}
