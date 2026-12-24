import { readFileSync } from 'node:fs';
import { readState } from '../src/read.ts';
import type { DossierNode, StatePayload } from '../src/types.ts';

const file = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../dossier-webview/test/fixtures/${name}.json`, import.meta.url), 'utf8'));

/** Real output of dsl-docs, see the README of the fixtures. */
export const raw = (name: string) => ({ revision: 1, ...(file(name) as Record<string, unknown>) }) as Record<string, any>;
export const fixture = (name: string): Required<StatePayload> => readState(raw(name)) as Required<StatePayload>;
export const slugCases = file('slugs') as { heading: string; anchor: string }[];

export function node(id: string, fields: Partial<DossierNode> = {}): DossierNode {
  return { id, kind: 'COMMAND', title: id, checked: true, new: false, full: false, usedBy: [], children: [], ...fields };
}

export function all(nodes: readonly DossierNode[]): DossierNode[] {
  return nodes.flatMap((one) => [one, ...all(one.children)]);
}
