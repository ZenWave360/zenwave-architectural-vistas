import { memo } from 'react';
import type { IndexEntry } from './documentIndex.ts';

interface IndexProps {
  parts: IndexEntry[];
  /** The heading of the entry that is being read. */
  current: number | undefined;
  onSelect(heading: number): void;
}

export const Index = memo(function Index({ parts, current, onSelect }: IndexProps) {
  const entries = (list: IndexEntry[]) => (
    <ul>
      {list.map(({ heading, title, children }) => (
        <li key={heading}>
          <button type="button" className="dossier-entry" aria-current={heading === current ? 'location' : undefined} title={title} onClick={() => onSelect(heading)}>{title}</button>
          {children.length > 0 && entries(children)}
        </li>
      ))}
    </ul>
  );
  return <nav className="dossier-index" aria-label="Index of the document">{entries(parts)}</nav>;
});
