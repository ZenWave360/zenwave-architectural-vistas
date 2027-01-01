import { readFileSync } from 'node:fs';
import { readState } from '../src/read.ts';
import type { StatePayload } from '../src/types.ts';

const file = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../dossier-webview/test/fixtures/${name}.json`, import.meta.url), 'utf8'));

/** Real output of the server, see the README of the fixtures. */
export const fixture = (name: string) => readState({ revision: 1, ...(file(name) as object) }) as StatePayload & Required<Pick<StatePayload, 'title' | 'document' | 'sources'>>;
export const slugCases = file('slugs') as { heading: string; anchor: string }[];
