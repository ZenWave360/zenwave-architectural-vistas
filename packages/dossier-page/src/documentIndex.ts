/* The index beside the preview (spec:flows/dossier#dos-r38): the parts of the document and what is in each one. Pure. */
import type { DocHeading } from './markdown.ts';

export interface IndexEntry {
  /** Which heading of the document it is, from 0. Its anchor may be empty: a title without letters has none. */
  heading: number;
  title: string;
  children: IndexEntry[];
}

/** The contents of the document are what the index is, so they are not in it. */
const CONTENTS = 'contents';

export function indexOf(headings: readonly DocHeading[]): IndexEntry[] {
  const parts: IndexEntry[] = [];
  headings.forEach(({ level, text, anchor }, heading) => {
    const entry = { heading, title: text, children: [] };
    if (level === 2) parts.push(entry);
    else if (level === 3) parts[parts.length - 1]?.children.push(entry);
    if (level === 2 && anchor === CONTENTS && parts.length === 1) parts.pop();
  });
  return parts;
}

/** The entry of the index where a heading is, or the last one before it. */
export function entryAt(parts: readonly IndexEntry[], heading: number): number | undefined {
  const before = parts.flatMap((part) => [part, ...part.children]).filter((entry) => entry.heading <= heading);
  return before[before.length - 1]?.heading;
}
