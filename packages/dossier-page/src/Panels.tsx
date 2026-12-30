import { kindOf } from './Outline.tsx';
import { ancestors, eventModelOf, find, markOf, placeOf } from './tree.ts';
import type { DossierNode, DossierProblem, DossierSelection, DossierSource } from './types.ts';

/** The path of the file an element comes from: its id starts with it, after `term:` for a word that is an element, or `lifecycle:` for its states apart. An event model has its own, after the one of its use case. */
export function sourceOf(id: string, sources: readonly DossierSource[]): string | undefined {
  const path = (eventModelOf(id) ?? id.replace(/^(?:term|lifecycle):/, '')).split('#')[0]!;
  return sources.some((source) => source.path === path) ? path : undefined;
}

interface SelectedProps {
  node: DossierNode;
  parts: DossierNode[];
  sources: DossierSource[];
  /** It is in the document, and the preview can go to it. */
  located: boolean;
  onCheck(id: string, checked: boolean): void;
  onFull(id: string, full: boolean): void;
  onMove(id: string, index: number): void;
  onOpenSource(path: string, fragment?: string): void;
  /** Shows it in the document, where the outline covers it. */
  onShow(id: string): void;
}

/** What can be done with the selected element, for the ones who do not use the mouse or do not know the keys. */
export function Selected({ node, parts, sources, located, onCheck, onFull, onMove, onOpenSource, onShow }: SelectedProps) {
  const place = placeOf(parts, node.id);
  const path = sourceOf(node.id, sources);
  const users = node.usedBy.map((id) => find(parts, id)?.title).filter(Boolean);
  const mark = markOf(node);
  const first = !place || place.index === 0;
  const last = !place || place.index === place.size - 1;
  const covered = ancestors(parts, node.id).some((above) => !above.checked);
  return (
    <section className="dossier-selected" aria-label="Selected element">
      <p className="dossier-selected-name"><strong>{node.title}</strong> <span className="dossier-muted">{kindOf(node.kind).name}</span></p>
      <p className="dossier-muted">
        {node.kind === 'MISSING' ? 'Not found in the models. It keeps its place, and comes back when it is there again.'
          : !node.checked ? 'Not in the document.'
            : covered ? 'Not in the document now: something above it is not checked.'
              : located ? (mark === 'mixed' ? 'In the document, in part.' : 'In the document.')
                : 'Checked, without a place of its own in the document.'}
        {node.change === 'NEW' && ' New since the version it is compared with.'}
        {node.change === 'CHANGED' && ' Changed since the version it is compared with.'}
        {users.length > 0 && ` Used by ${users.map((title) => `“${title}”`).join(', ')}.`}
      </p>
      <div className="dossier-selected-actions">
        <button type="button" className="dossier-button" onClick={() => onCheck(node.id, !node.checked)}>{node.checked ? 'Leave out' : 'Include'}</button>
        {node.kind === 'BLUEPRINT' && (
          <label className="dossier-option"><input type="checkbox" checked={node.full} onChange={(event) => onFull(node.id, event.target.checked)} /> Full blueprint</label>
        )}
        <button type="button" className="dossier-button" aria-disabled={first} onClick={() => { if (!first) onMove(node.id, place.index - 1); }}>Move up</button>
        <button type="button" className="dossier-button" aria-disabled={last} onClick={() => { if (!last) onMove(node.id, place.index + 1); }}>Move down</button>
        {located && <button type="button" className="dossier-button dossier-narrow" onClick={() => onShow(node.id)}>Show in the document</button>}
        {path && <button type="button" className="dossier-button" onClick={() => onOpenSource(path, eventModelOf(node.id)?.split('#')[1])}>Open file</button>}
      </div>
    </section>
  );
}

interface ProblemsProps {
  problems: DossierProblem[];
  parts: DossierNode[];
  sources: DossierSource[];
  onSelect(id: string): void;
  onOpenSource(path: string): void;
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function Problems({ problems, parts, sources, onSelect, onOpenSource }: ProblemsProps) {
  if (problems.length === 0) return null;
  const errors = problems.filter((problem) => problem.severity === 'ERROR').length;
  return (
    <details className="dossier-panel" open>
      <summary>{problems.length === 1 ? '1 problem' : `${problems.length} problems`}{errors > 0 && errors < problems.length ? `, ${errors} ${errors === 1 ? 'error' : 'errors'}` : ''}</summary>
      <ul className="dossier-problems">
        {problems.map((problem, index) => {
          const node = problem.item === undefined ? undefined : find(parts, problem.item);
          const path = problem.source ?? (problem.item === undefined ? undefined : sourceOf(problem.item, sources) ?? problem.item);
          const openable = path !== undefined && sources.some((source) => source.path === path);
          const where = node?.title ?? problem.item ?? path;
          const text = <>{where && <strong>{node ? where : fileName(where)}</strong>}{where && ': '}{problem.message}</>;
          return (
            <li key={index} data-severity={problem.severity}>
              <span className="dossier-severity">{problem.severity === 'ERROR' ? 'Error' : 'Warning'}</span>
              {node ? <button type="button" className="dossier-link" onClick={() => onSelect(node.id)}>{text}</button>
                : openable ? <button type="button" className="dossier-link" title={path} onClick={() => onOpenSource(path)}>{text}</button>
                  : <span title={path}>{text}</span>}
              {node && openable && <button type="button" className="dossier-link dossier-open" onClick={() => onOpenSource(path)}>Open file</button>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const SOURCE_KINDS: Record<string, string> = { ZDL: 'Model', ZFL: 'Flow', USE_CASE: 'Use case', EVENT_MODEL: 'Event model', ADR: 'Decision', GLOSSARY: 'Glossary', ITERATION: 'Iteration', VERIFICATION_CONTRACT: 'Contract', PROJECT: 'Project', OPENAPI: 'OpenAPI', ASYNCAPI: 'AsyncAPI' };

interface FilesProps {
  selection: DossierSelection;
  sources: DossierSource[];
  onAdd(): void;
  onRemove(path: string): void;
  onOpenSource(path: string): void;
}

/** The files of the dossier. The ones found by convention stay; the ones added by hand can be removed (spec:flows/dossier#dos-r4). */
export function Files({ selection, sources, onAdd, onRemove, onOpenSource }: FilesProps) {
  const absent = selection.files.filter((path) => !sources.some((source) => source.path === path));
  const files = [...absent.map((path) => ({ path, kind: undefined, absent: true })), ...sources.map((source) => ({ ...source, absent: false }))];
  return (
    <details className="dossier-panel">
      <summary>{sources.length === 1 ? '1 file' : `${sources.length} files`}{absent.length > 0 ? `, ${absent.length} not found` : ''}</summary>
      <ul className="dossier-files">
        {files.map(({ path, kind, absent: missing }) => (
          <li key={path}>
            {missing ? <span title={path}>{fileName(path)}</span> : <button type="button" className="dossier-link" title={path} onClick={() => onOpenSource(path)}>{fileName(path)}</button>}
            <span className="dossier-muted">{missing ? 'not found' : SOURCE_KINDS[kind ?? ''] ?? kind}{selection.files.includes(path) && !missing ? ', added' : ''}</span>
            {selection.files.includes(path) && <button type="button" className="dossier-button dossier-remove" aria-label={`Remove ${fileName(path)}`} onClick={() => onRemove(path)}>Remove</button>}
          </li>
        ))}
      </ul>
      <button type="button" className="dossier-button" onClick={onAdd}>Add files…</button>
    </details>
  );
}
