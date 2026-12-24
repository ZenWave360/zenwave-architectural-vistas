import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  addFilesMessage, checkMessage, compareMessage, exportMessage, fullMessage, listenToHost, openLinkMessage, openSourceMessage, orderMessage, postToHost, presetMessage, removeFileMessage, stopComparingMessage,
} from './bootstrap.ts';
import { Diagrams, type DiagramTheme } from './diagrams.ts';
import { exportHtml } from './exportHtml.ts';
import { useKeptFocus } from './focus.ts';
import { locate } from './locate.ts';
import { parseDossier } from './markdown.ts';
import { Outline } from './Outline.tsx';
import { Files, Problems, Selected } from './Panels.tsx';
import { Preview } from './preview.ts';
import { act, allProblems, currentParts, currentPreset, dueOrder, fail, INITIAL, isWaiting, ordered, receive, type PageState, type Pending } from './state.ts';
import { applyMove, besideOf, find, placeOf } from './tree.ts';
import type { StatePayload } from './types.ts';

function detectTheme(): DiagramTheme {
  const { classList } = document.body;
  // VS Code gives a light high contrast theme the class of the dark one too.
  if (classList.contains('vscode-light') || classList.contains('vscode-high-contrast-light')) return 'light';
  if (classList.contains('vscode-dark') || classList.contains('vscode-high-contrast')) return 'dark';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function useTheme(): DiagramTheme {
  const [theme, setTheme] = useState(detectTheme);
  useEffect(() => {
    const update = () => setTheme(detectTheme());
    const observer = new MutationObserver(update);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const system = window.matchMedia?.('(prefers-color-scheme: dark)');
    system?.addEventListener('change', update);
    return () => {
      observer.disconnect();
      system?.removeEventListener('change', update);
    };
  }, []);
  return theme;
}

type Event = { type: 'state'; state: StatePayload } | { type: 'error'; message: string } | { type: 'act'; action: Pending } | { type: 'ordered' } | { type: 'dismiss' };

function reduce(page: PageState, event: Event): PageState {
  switch (event.type) {
    case 'state': return receive(page, event.state);
    case 'error': return fail(page, event.message);
    case 'act': return act(page, event.action);
    case 'ordered': return ordered(page);
    case 'dismiss': return { ...page, error: undefined };
  }
}

const PRESETS = [{ value: 'stakeholders', label: 'Stakeholders' }, { value: 'architects', label: 'Architects' }];

interface ExportProgress { done: number; total: number; cancel(): void }

/**
 * The dossier: its outline with checks beside the preview of its document (spec:flows/dossier#dos-r16). The host has the models, the file
 * and the server; the page asks, shows the answer, and makes the exports. ./bootstrap must be imported before this module runs.
 */
export function DossierPage() {
  const [page, dispatch] = useReducer(reduce, INITIAL);
  const [selected, setSelected] = useState<string>();
  const [useCaseId, setUseCaseId] = useState<string>();
  const [reveal, setReveal] = useState<{ id: string }>();
  const [progress, setProgress] = useState<ExportProgress>();
  const [said, setSaid] = useState('');
  const theme = useTheme();
  useEffect(() => listenToHost({ state: (state) => dispatch({ type: 'state', state }), error: (message) => dispatch({ type: 'error', message }) }), []);

  const parts = useMemo(() => currentParts(page), [page]);
  const preset = currentPreset(page);
  const problems = useMemo(() => allProblems(page), [page]);
  const content = page.document?.content;
  const parsed = useMemo(() => (content === undefined ? undefined : parseDossier(content)), [content]);
  const places = useMemo(() => (parsed && page.document ? locate(page.document.parts, parsed.headings) : undefined), [parsed, page.document]);
  const node = selected === undefined ? undefined : find(parts, selected);
  const useCase = useCaseId === undefined ? undefined : find(parts, useCaseId);

  // ---- the preview

  const root = useRef<HTMLDivElement>(null);
  const preview = useRef<Preview>();
  const diagrams = useRef<Diagrams>();
  diagrams.current ??= new Diagrams();
  const waiting = isWaiting(page);
  useLayoutEffect(() => {
    if (waiting) return undefined;
    const made = new Preview({ root: root.current!, diagrams: diagrams.current!, theme: detectTheme(), onLink: (href) => postToHost(openLinkMessage(href)) });
    preview.current = made;
    return () => made.dispose();
  }, [waiting]);
  useLayoutEffect(() => { if (parsed) preview.current?.show(parsed); }, [parsed, waiting]);
  useEffect(() => preview.current?.setTheme(theme), [theme, waiting]);

  // ---- what the user does

  const latest = useRef({ parts, places });
  latest.current = { parts, places };

  const select = useCallback((id: string) => {
    setSelected(id);
    const chosen = find(latest.current.parts, id);
    // What it uses stays marked while the user looks at it.
    if (chosen?.kind === 'USE_CASE') setUseCaseId(id);
    const place = latest.current.places?.get(id);
    if (place) preview.current?.scrollTo(place);
  }, []);
  const check = useCallback((id: string, checked: boolean) => {
    dispatch({ type: 'act', action: { type: 'check', id, checked } });
    postToHost(checkMessage(id, checked));
  }, []);
  const full = useCallback((id: string, value: boolean) => {
    dispatch({ type: 'act', action: { type: 'full', id, full: value } });
    postToHost(fullMessage(id, value));
  }, []);
  const move = useCallback((id: string, index: number) => {
    const { parts: before } = latest.current;
    const after = applyMove(before, id, index);
    if (after === before) return;
    dispatch({ type: 'act', action: { type: 'move', ...besideOf(after, id)! } });
    const place = placeOf(after, id)!;
    setSaid(`${find(after, id)!.title}: ${place.index + 1} of ${place.size}`);
  }, []);
  useEffect(() => {
    const due = dueOrder(page);
    if (!due) return;
    dispatch({ type: 'ordered' });
    if (due.order) postToHost(orderMessage(due.order));
  }, [page]);
  const choosePreset = (value: string) => {
    dispatch({ type: 'act', action: { type: 'preset', preset: value } });
    postToHost(presetMessage(value));
  };
  const openSource = useCallback((path: string) => postToHost(openSourceMessage(path)), []);
  const goTo = useCallback((id: string) => { select(id); setReveal({ id }); }, [select]);

  // ---- the exports

  const working = page.busy || page.pending.length > 0;
  // The document is not the one of the checks on the screen until the host answers.
  const exportable = content !== undefined && !working;
  const exportAsHtml = async () => {
    if (!exportable || progress) return;
    const cancelled = new AbortController();
    const cancel = () => cancelled.abort();
    setProgress({ done: 0, total: 0, cancel });
    setSaid('');
    try {
      const made = await exportHtml(content, {
        title: page.title || 'Dossier',
        diagrams: diagrams.current!,
        signal: cancelled.signal,
        onProgress: (done, total) => setProgress({ done, total, cancel }),
      });
      postToHost(exportMessage('html', made.content));
      setSaid(made.failed === 0 ? '' : `Exported. ${made.failed === 1 ? '1 diagram could not be drawn and is' : `${made.failed} diagrams could not be drawn and are`} there as text.`);
    } catch (error) {
      setSaid(cancelled.signal.aborted ? 'Export cancelled.' : `The HTML could not be made: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setProgress(undefined);
    }
  };

  // ---- the two columns

  const body = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(36);
  const resize = (value: number) => setShare(Math.round(Math.max(20, Math.min(70, value))));
  const onDivider = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const divider = event.currentTarget;
    divider.setPointerCapture(event.pointerId);
    const onMove = (moved: globalThis.PointerEvent) => {
      const box = body.current!.getBoundingClientRect();
      resize(((moved.clientX - box.left) / box.width) * 100);
    };
    divider.addEventListener('pointermove', onMove);
    divider.addEventListener('lostpointercapture', () => divider.removeEventListener('pointermove', onMove), { once: true });
  };
  const onDividerKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    resize(share + (event.key === 'ArrowLeft' ? -4 : 4));
  };

  // ---- narrow: one of the two at a time, and both laid out, so that going to an element works behind

  const [view, setView] = useState<'outline' | 'document'>('outline');
  // It takes the focus once it is in sight.
  const [arriving, setArriving] = useState<object>();
  const show = useCallback((id: string) => { setView('document'); select(id); setArriving({}); }, [select]);
  useLayoutEffect(() => { if (arriving) root.current?.focus({ preventScroll: true }); }, [arriving]);

  const compare = useRef<HTMLButtonElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  useKeptFocus(whole, () => whole.current?.querySelector<HTMLElement>('.dossier-tree [tabindex="0"]'));

  const error = page.error !== undefined && (
    <div className="dossier-error" role="alert">
      <span>{page.error}</span>
      <button type="button" className="dossier-button" onClick={() => dispatch({ type: 'dismiss' })}>Dismiss</button>
    </div>
  );
  if (waiting) return <div className={`dossier-page dossier-page--${theme}`}>{error || <p className="dossier-loading" role="status">Reading the dossier…</p>}</div>;
  return (
    <div ref={whole} className={`dossier-page dossier-page--${theme}`} data-revision={page.revision} data-busy={working}>
      <header className="dossier-header">
        <h1>{page.title || 'Dossier'}</h1>
        <label className="dossier-option">For{' '}
          <select value={preset} onChange={(event) => choosePreset(event.target.value)}>
            {PRESETS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            {!PRESETS.some(({ value }) => value === preset) && <option value={preset}>{preset}</option>}
          </select>
        </label>
        {(page.canCompare || page.since !== undefined) && (
          <span className="dossier-compare">
            {page.canCompare
              ? <button ref={compare} type="button" className="dossier-button" title={page.since === undefined ? 'See what changed since another version' : `${page.since}. Compare with another version`} onClick={() => postToHost(compareMessage())}>{page.since === undefined ? 'Compare with…' : `Changes since ${page.since}`}</button>
              : <span title={page.since}>Changes since {page.since}</span>}
            {page.canCompare && page.since !== undefined && (
              <button type="button" className="dossier-button" onClick={() => { compare.current?.focus(); postToHost(stopComparingMessage()); }}>Stop comparing</button>
            )}
          </span>
        )}
        <span className="dossier-working" role="status">{working ? 'Updating…' : ''}</span>
        <span className="dossier-exports">
          {progress && (
            <>
              <progress max={progress.total || 1} value={progress.done} aria-label="Drawing the diagrams" />
              <span className="dossier-muted">Drawing diagrams, {progress.done} of {progress.total}</span>
            </>
          )}
          <button type="button" className="dossier-button" aria-disabled={!exportable} onClick={() => { if (exportable) postToHost(exportMessage('markdown', content)); }}>Export Markdown</button>
          {/* One button, which keeps the focus. The second click of a double one does not cancel what the first began. */}
          <button
            type="button" className="dossier-button" aria-disabled={!progress && !exportable}
            onClick={(event) => { if (!progress) void exportAsHtml(); else if (event.detail < 2) progress.cancel(); }}
          >
            {progress ? 'Cancel' : 'Export HTML'}
          </button>
        </span>
      </header>
      {error}
      <p className="dossier-said" role="status">{said}</p>
      <div className="dossier-views dossier-narrow" role="group" aria-label="What is shown">
        <button type="button" className="dossier-button" aria-pressed={view === 'outline'} onClick={() => setView('outline')}>Outline{problems.length > 0 && `, ${problems.length === 1 ? '1 problem' : `${problems.length} problems`}`}</button>
        <button type="button" className="dossier-button" aria-pressed={view === 'document'} onClick={() => setView('document')}>Document</button>
      </div>
      <div ref={body} className="dossier-body" data-view={view} style={{ gridTemplateColumns: `${share}% 5px minmax(0, 1fr)` }}>
        <div className="dossier-side">
          <Outline parts={parts} selected={selected} useCase={useCase} reveal={reveal} onSelect={select} onClearUseCase={() => setUseCaseId(undefined)} onCheck={check} onFull={full} onMove={move} />
          {node && <Selected node={node} parts={parts} sources={page.sources} located={places?.has(node.id) ?? false} onCheck={check} onFull={full} onMove={move} onOpenSource={openSource} onShow={show} />}
          <Problems problems={problems} parts={parts} sources={page.sources} onSelect={goTo} onOpenSource={openSource} />
          <Files selection={page.selection} sources={page.sources} onAdd={() => postToHost(addFilesMessage())} onRemove={(path) => postToHost(removeFileMessage(path))} onOpenSource={openSource} />
        </div>
        <div
          className="dossier-divider" role="separator" aria-orientation="vertical" aria-label="Width of the outline" aria-valuenow={share} aria-valuemin={20} aria-valuemax={70} tabIndex={0}
          onPointerDown={onDivider} onKeyDown={onDividerKey}
        />
        <div ref={root} className="dossier-preview dossier-document" role="region" aria-label="Preview of the document" tabIndex={0} />
      </div>
    </div>
  );
}
