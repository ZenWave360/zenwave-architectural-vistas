import type { DossierProblem, DossierSource } from './types.ts';

interface ProblemsProps {
  problems: DossierProblem[];
  sources: DossierSource[];
  onOpenSource(path: string): void;
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** What is wrong in the files. It is never in the document (spec:flows/dossier#dos-r38). */
export function Problems({ problems, sources, onOpenSource }: ProblemsProps) {
  if (problems.length === 0) return null;
  const errors = problems.filter((problem) => problem.severity === 'ERROR').length;
  return (
    <details className="dossier-panel" open>
      <summary>{problems.length === 1 ? '1 problem' : `${problems.length} problems`}{errors > 0 && errors < problems.length ? `, ${errors} ${errors === 1 ? 'error' : 'errors'}` : ''}</summary>
      <ul className="dossier-problems">
        {problems.map(({ severity, message, source }, index) => {
          const text = <>{source && <strong>{fileName(source)}: </strong>}{message}</>;
          return (
            <li key={index} data-severity={severity}>
              <span className="dossier-severity">{severity === 'ERROR' ? 'Error' : 'Warning'}</span>
              {source !== undefined && sources.some(({ path }) => path === source)
                ? <button type="button" className="dossier-link" title={source} onClick={() => onOpenSource(source)}>{text}</button>
                : <span title={source}>{text}</span>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
