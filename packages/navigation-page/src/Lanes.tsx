/* Who has a lane on the map: the actors, as people, and what is of none of them (spec:flows/navigation-map#nav-r24). */
import type { Lane, Open } from './layout.ts';

/** Its strokes take the colour of the text. */
const Person = () => (
  <svg viewBox="0 0 24 34" width="24" height="34" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="6.5" r="4.6" /><path d="M12 11.5V22M3.5 15.5H20.5M12 22L5 32M12 22L19 32" />
  </svg>
);
const Cards = () => (
  <svg viewBox="0 0 24 34" width="24" height="34" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M3 9H17V21H3zM7 13H21V25H7" strokeDasharray="3 2.4" />
  </svg>
);

export function Lanes({ all, open, onToggle }: { all: Lane[]; open: Open; onToggle(key: string): void }) {
  return (
    <div className="nm-actors" role="group" aria-label="Whose screens are on the map">
      {all.map(({ key, kind, title, count }) => (
        <button key={key} type="button" className="nm-actor" data-lane={key} data-kind={kind} aria-pressed={open.has(key)} title={`${open.has(key) ? 'Hide' : 'Show'} ${title}`} onClick={() => onToggle(key)}>
          {kind === 'actor' ? <Person /> : <Cards />}<span>{title}</span><small>{count}</small>
        </button>
      ))}
    </div>
  );
}
