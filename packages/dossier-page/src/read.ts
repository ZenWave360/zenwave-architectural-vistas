/*
 * What the page keeps of a host's payload. The JSON is trusted for its meaning but not for its completeness: a field with its
 * default value is not in it, and an older server may leave out more.
 */
import { isRecord, list, strings } from '@zenwave360/vistas-webview-bridge/read';
import type { DossierItem, DossierNode, DossierProblem, DossierSelection, DossierSource, ExportOptions, StatePayload } from './types.ts';

function readNode(value: Record<string, unknown>): DossierNode | undefined {
  if (typeof value.id !== 'string') return undefined;
  const { change, ...rest } = value;
  return {
    ...rest,
    ...(change === 'NEW' || change === 'CHANGED' ? { change } : {}),
    id: value.id,
    kind: typeof value.kind === 'string' ? value.kind : 'BLOCK',
    title: typeof value.title === 'string' ? value.title : value.id,
    checked: value.checked === true,
    new: value.new === true,
    full: value.full === true,
    usedBy: strings(value.usedBy),
    children: list(value.children, readNode),
  };
}

function readItem(value: Record<string, unknown>): DossierItem | undefined {
  if (typeof value.id !== 'string') return undefined;
  const { items, ...rest } = value;
  const inside = list(items, readItem);
  return { ...rest, id: value.id, checked: value.checked === true, ...(inside.length > 0 ? { items: inside } : {}) };
}

function readProblem(value: Record<string, unknown>): DossierProblem | undefined {
  if (typeof value.message !== 'string') return undefined;
  return {
    severity: typeof value.severity === 'string' ? value.severity : 'WARNING',
    kind: typeof value.kind === 'string' ? value.kind : '',
    message: value.message,
    ...(typeof value.source === 'string' ? { source: value.source } : {}),
    ...(typeof value.item === 'string' ? { item: value.item } : {}),
  };
}

function readSource(value: Record<string, unknown>): DossierSource | undefined {
  if (typeof value.path !== 'string') return undefined;
  return {
    path: value.path,
    ...(typeof value.uri === 'string' ? { uri: value.uri } : {}),
    ...(typeof value.kind === 'string' ? { kind: value.kind } : {}),
  };
}

function readSelection(value: Record<string, unknown>): DossierSelection {
  return {
    ...value,
    preset: typeof value.preset === 'string' ? value.preset : 'stakeholders',
    files: strings(value.files),
    items: Array.isArray(value.items) ? list(value.items, readItem) : null,
  };
}

/** The state in a payload, or undefined when it is not one: without a revision it cannot be told from an older one. */
export function readState(payload: unknown): StatePayload | undefined {
  if (!isRecord(payload) || typeof payload.revision !== 'number' || !Number.isFinite(payload.revision)) return undefined;
  const { outline, document, selection, sources, since } = payload;
  return {
    revision: payload.revision,
    busy: payload.busy === true,
    ...(typeof payload.title === 'string' ? { title: payload.title } : {}),
    ...(since === null ? { since } : isRecord(since) && typeof since.label === 'string' ? { since: { label: since.label } } : {}),
    ...(typeof payload.canCompare === 'boolean' ? { canCompare: payload.canCompare } : {}),
    ...(isRecord(selection) ? { selection: readSelection(selection) } : {}),
    ...(isRecord(outline) ? { outline: { parts: list(outline.parts, readNode), problems: list(outline.problems, readProblem) } } : {}),
    ...(isRecord(document) && typeof document.content === 'string' ? { document: { content: document.content, problems: list(document.problems, readProblem) } } : {}),
    ...(Array.isArray(sources) ? { sources: list(sources, readSource) } : {}),
  };
}

/** What the host offers for an export. Without its answer, or with one of an older host, there is no GitHub to link to. */
export function readExportOptions(payload: unknown): ExportOptions {
  if (!isRecord(payload)) return { github: false, refs: [] };
  return {
    github: payload.github === true,
    refs: list(payload.refs, ({ name, kind }) => (typeof name === 'string' && name ? { name, kind: typeof kind === 'string' ? kind : '' } : undefined)),
  };
}

export function readError(payload: unknown): string {
  return isRecord(payload) && typeof payload.message === 'string' && payload.message ? payload.message : 'The dossier could not be read.';
}
