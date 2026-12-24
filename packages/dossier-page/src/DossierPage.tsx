import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  addFilesMessage, checkMessage, exportMessage, fullMessage, listenToHost, openLinkMessage, openSourceMessage, orderMessage, postToHost, presetMessage, removeFileMessage,
} from './bootstrap.ts';
import { Diagrams, type DiagramTheme } from './diagrams.ts';
import { exportHtml } from './exportHtml.ts';
import { locate } from './locate.ts';
import { parseDossier } from './markdown.ts';
import { Outline } from './Outline.tsx';
import { Files, Problems, Selected } from './Panels.tsx';
import { Preview } from './preview.ts';
import { act, allProblems, currentParts, currentPreset, fail, INITIAL, receive, type PageState, type Pending } from './state.ts';
import { applyMove, find, placeOf, toItems } from './tree.ts';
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

type Event = { type: 'state'; state: StatePayload } | { type: 'error'; message: string } | { type: 'act'; action: Pending } | { type: 'dismiss' };

function reduce(page: PageState, event: Event): PageState {
  switch (event.type) {
    case 'state': return receive(page, event.state);
    case 'error': return fail(page, event.message);
    case 'act': return act(page, event.action);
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
  const waiting = page.revision < 0;
  useLayoutEffect(() => {
    if (waiting) return undefined;
    const made = new Preview({ root: root.current!, diagrams: diagrams.current!, theme: detectTheme(), onLink: (href) => postToHost(openLinkMessage(href)) });
    preview.current = made;
    return () => made.dispose();
  }, [waiting]);
  useLayoutEffect(() => { if (parsed) preview.current?.show(parsed); }, [parsed, waiting]);
  useEffect(() => preview.current?.setTheme(theme), [theme, waiting]);

  // ---- what the user does

  const latest = useRef({ page, parts, places });
  latest.current = { page, parts, places };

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
    const { parts: before, page: now } = latest.current;
    const after = applyMove(before, id, index);
    if (after === before) return;
    dispatch({ type: 'act', action: { type: 'move', id, index } });
    postToHost(orderMessage(toItems(after, now.selection.items)));
    const place = placeOf(after, id)!;
    setSaid(`${find(after, id)!.title}: ${place.index + 1} of ${place.size}`);
  }, []);
  const choosePreset = (value: string) => {
    dispatch({ type: 'act', action: { type: 'preset', preset: value } });
    postToHost(presetMessage(value));
  };
  const openSource = useCallback((path: string) => postToHost(openSourceMessage(path)), []);
  const goTo = useCallback((id: string) => { select(id); setReveal({ id }); }, [select]);

  // ---- the exports

  const exportAsHtml = async () => {
    if (content === undefined || progress) return;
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

  const error = page.error !== undefined && (
    <div className="dossier-error" role="alert">
      <span>{page.error}</span>
      <button type="button" className="dossier-button" onClick={() => dispatch({ type: 'dismiss' })}>Dismiss</button>
    </div>
  );
  const working = page.busy || page.pending.length > 0;
  if (waiting) return <div className={`dossier-page dossier-page--${theme}`}>{error || <p className="dossier-loading" role="status">Reading the dossier…</p>}</div>;
  return (
    <div className={`dossier-page dossier-page--${theme}`} data-revision={page.revision} data-busy={working}>
      <header className="dossier-header">
        <h1>{page.title || 'Dossier'}</h1>
        <label className="dossier-option">For{' '}
          <select value={preset} onChange={(event) => choosePreset(event.target.value)}>
            {PRESETS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            {!PRESETS.some(({ value }) => value === preset) && <option value={preset}>{preset}</option>}
          </select>
        </label>
        <span className="dossier-working" role="status">{working ? 'Updating…' : ''}</span>
        <span className="dossier-exports">
          {progress ? (
            <>
              <progress max={progress.total || 1} value={progress.done} aria-label="Drawing the diagrams" />
              <span className="dossier-muted">Drawing diagrams, {progress.done} of {progress.total}</span>
              <button type="button" className="dossier-button" onClick={progress.cancel}>Cancel</button>
            </>
          ) : (
            <>
              <button type="button" className="dossier-button" disabled={content === undefined} onClick={() => postToHost(exportMessage('markdown', content!))}>Export Markdown</button>
              <button type="button" className="dossier-button" disabled={content === undefined} onClick={() => void exportAsHtml()}>Export HTML</button>
            </>
          )}
        </span>
      </header>
      {error}
      <p className="dossier-said" role="status">{said}</p>
      <div ref={body} className="dossier-body" style={{ gridTemplateColumns: `${share}% 5px minmax(0, 1fr)` }}>
        <div className="dossier-side">
          <Outline parts={parts} selected={selected} useCase={useCase} reveal={reveal} onSelect={select} onClearUseCase={() => setUseCaseId(undefined)} onCheck={check} onFull={full} onMove={move} />
          {node && <Selected node={node} parts={parts} sources={page.sources} located={places?.has(node.id) ?? false} onCheck={check} onFull={full} onMove={move} onOpenSource={openSource} />}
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
