/* Who has a lane on the map: the actors, as people, and what is of none of them (spec:flows/navigation-map#nav-r24). */
import type { ReactNode } from 'react';
import { ALL_ACTORS, type Lane } from './layout.ts';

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

const People = () => (
  <svg viewBox="0 0 40 34" width="40" height="34" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="6.5" r="4.6" /><path d="M12 11.5V22M3.5 15.5H20.5M12 22L5 32M12 22L19 32" />
    <path d="M25 2.6A4.6 4.6 0 1 1 25 10.4M28 11.5V22M25 15.5H36.5M28 22L24 28M28 22L35 32" />
  </svg>
);

/** One of them, or all the actors: with several lanes at once nobody sees that there are others above. */
export function Lanes({ all, chosen, onChoose }: { all: Lane[]; chosen: string; onChoose(key: string): void }) {
  const actors = all.filter(({ kind }) => kind === 'actor');
  const button = (key: string, kind: string, title: string, count: number, icon: ReactNode) => (
    <button key={key} type="button" className="nm-actor" data-lane={key} data-kind={kind} aria-pressed={chosen === key} title={`Show ${title}`} onClick={() => onChoose(key)}>
      {icon}<span>{title}</span><small>{count}</small>
    </button>
  );
  return (
    <div className="nm-actors" role="group" aria-label="Whose screens are on the map">
      {actors.length > 1 && button(ALL_ACTORS, 'all', 'All', actors.reduce((sum, { count }) => sum + count, 0), <People />)}
      {all.map(({ key, kind, title, count }) => button(key, kind, title, count, kind === 'actor' ? <Person /> : <Cards />))}
    </div>
  );
}
