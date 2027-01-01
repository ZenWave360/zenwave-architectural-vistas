import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { compareMessage, designDocumentMessage, exportMenuMessage, exportMessage, linkMessage, listenToHost, openSourceMessage, postToHost, stopComparingMessage } from './bootstrap.ts';
import { detectTheme, useKeptFocus, useTheme } from '@zenwave360/vistas-webview-bridge/react';
import { Diagrams } from './diagrams.ts';
import { entryAt, indexOf } from './documentIndex.ts';
import { exportHtml } from './exportHtml.ts';
import { Exports, type ExportProgress } from './Exports.tsx';
import { parseDossier } from './markdown.ts';
import { Index } from './IndexPanel.tsx';
import { Problems } from './Panels.tsx';
import { Preview } from './preview.ts';
import { fail, INITIAL, receive, type PageState } from './state.ts';
import type { DossierProblem, ExportChoice, ExportDesign, ExportOptions, StatePayload } from './types.ts';

type Event = { type: 'state'; state: StatePayload } | { type: 'error'; message: string } | { type: 'dismiss' };

function reduce(page: PageState, event: Event): PageState {
  switch (event.type) {
    case 'state': return receive(page, event.state);
    case 'error': return fail(page, event.message);
    case 'dismiss': return { ...page, error: undefined };
  }
}

const NO_PROBLEMS: DossierProblem[] = [];

/** The document with an annex that the host was asked for. */
interface Asked { request: number; done(content: string): void; fail(reason: unknown): void }

/**
 * The dossier: the index of its document beside the preview (spec:flows/dossier#dos-r38). The host has the files and the server; the page
 * shows the document, and makes the exports. ./bootstrap must be imported before this module runs.
 */
export function DossierPage() {
  const [page, dispatch] = useReducer(reduce, INITIAL);
  const [current, setCurrent] = useState<number>();
  const [progress, setProgress] = useState<ExportProgress>();
  const [exportOptions, setExportOptions] = useState<ExportOptions>();
  const [said, setSaid] = useState('');
  const theme = useTheme();
  const asked = useRef<Asked>();
  useEffect(() => listenToHost({
    state: (state) => dispatch({ type: 'state', state }),
    error: (message) => {
      asked.current?.fail(new DOMException('The host could not', 'AbortError'));
      dispatch({ type: 'error', message });
    },
    exportOptions: setExportOptions,
    // One that was cancelled is not wanted any more.
    designDocument: (request, content) => { if (request === asked.current?.request) asked.current.done(content); },
  }), []);

  const content = page.document?.content;
  const problems = page.document?.problems ?? NO_PROBLEMS;
  const parsed = useMemo(() => (content === undefined ? undefined : parseDossier(content)), [content]);
  const parts = useMemo(() => (parsed ? indexOf(parsed.headings) : []), [parsed]);

  // ---- the preview

  const root = useRef<HTMLDivElement>(null);
  const preview = useRef<Preview>();
  const diagrams = useRef<Diagrams>();
  diagrams.current ??= new Diagrams();
  const waiting = page.document === undefined;
  useLayoutEffect(() => {
    if (waiting) return undefined;
    const made = new Preview({ root: root.current!, diagrams: diagrams.current!, theme: detectTheme(), onLink: (href, title) => postToHost(linkMessage(href, title)) });
    preview.current = made;
    return () => made.dispose();
  }, [waiting]);
  useLayoutEffect(() => { if (parsed) preview.current?.show(parsed); }, [parsed, waiting]);
  useEffect(() => preview.current?.setTheme(theme), [theme, waiting]);

  // What is being read is marked in the index.
  useEffect(() => {
    if (waiting) return undefined;
    const scrolled = root.current!;
    let frame = 0;
    const read = () => {
      frame = 0;
      const at = preview.current?.headingInView();
      setCurrent(at === undefined ? undefined : entryAt(parts, at));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(read); };
    read();
    scrolled.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scrolled.removeEventListener('scroll', onScroll);
    };
  }, [parts, waiting]);

  const openSource = useCallback((path: string) => postToHost(openSourceMessage(path)), []);

  // ---- the exports

  const exportable = content !== undefined && !page.busy;
  const requests = useRef(0);
  const withDesign = (design: ExportDesign, signal: AbortSignal) => new Promise<string>((done, fail) => {
    requests.current += 1;
    asked.current = { request: requests.current, done, fail };
    signal.addEventListener('abort', () => fail(signal.reason), { once: true });
    postToHost(designDocumentMessage(requests.current, design));
  }).finally(() => { asked.current = undefined; });
  const exportAs = async ({ format, links, design }: ExportChoice) => {
    if (!exportable || progress) return;
    setSaid('');
    if (format === 'markdown' && !design) return postToHost(exportMessage(format, content, links));
    const cancelled = new AbortController();
    const { signal } = cancelled;
    const cancel = () => cancelled.abort();
    setProgress({ done: 0, total: 0, cancel });
    try {
      const source = design ? await withDesign(design, signal) : content;
      if (format === 'markdown') return postToHost(exportMessage(format, source, links));
      const made = await exportHtml(source, {
        title: page.title || 'Dossier',
        diagrams: diagrams.current!,
        signal,
        onProgress: (done, total) => setProgress({ done, total, cancel }),
      });
      postToHost(exportMessage('html', made.content, links));
      if (made.failed > 0) setSaid(`Exported. ${made.failed === 1 ? '1 diagram could not be drawn and is' : `${made.failed} diagrams could not be drawn and are`} there as text.`);
    } catch (error) {
      const isStopped = error instanceof DOMException && error.name === 'AbortError';
      // What the host could not do is said by its own message.
      setSaid(signal.aborted ? 'Export cancelled.' : isStopped ? 'Nothing was exported.' : `The file could not be made: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setProgress(undefined);
    }
  };

  // ---- the two columns

  const body = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(26);
  const resize = (value: number) => setShare(Math.round(Math.max(15, Math.min(60, value))));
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

  // ---- narrow: one of the two at a time, and both laid out, so that going to a heading works behind

  const [view, setView] = useState<'index' | 'document'>('document');
  const select = useCallback((heading: number) => {
    // Out of sight where there is no room for both: the keyboard goes where the user looks, once it is there.
    if (getComputedStyle(body.current!.querySelector('.dossier-divider')!).display === 'none') {
      flushSync(() => setView('document'));
      root.current!.focus({ preventScroll: true });
    }
    preview.current?.scrollTo(heading);
  }, []);

  const compare = useRef<HTMLButtonElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  useKeptFocus(whole, () => whole.current?.querySelector<HTMLElement>('.dossier-entry'));

  const error = page.error !== undefined && (
    <div className="dossier-error" role="alert">
      <span>{page.error}</span>
      <button type="button" className="dossier-button" onClick={() => dispatch({ type: 'dismiss' })}>Dismiss</button>
    </div>
  );
  if (waiting) return <div className={`dossier-page dossier-page--${theme}`}>{error || <p className="dossier-loading" role="status">Reading the dossier…</p>}</div>;
  return (
    <div ref={whole} className={`dossier-page dossier-page--${theme}`} data-revision={page.revision} data-busy={page.busy}>
      <header className="dossier-header">
        <h1>{page.title || 'Dossier'}</h1>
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
        <span className="dossier-working" role="status">{page.busy ? 'Updating…' : ''}</span>
        <Exports exportable={exportable} progress={progress} options={exportOptions} onOpen={() => postToHost(exportMenuMessage())} onExport={(choice) => void exportAs(choice)} />
      </header>
      {error}
      <p className="dossier-said" role="status">{said}</p>
      <div className="dossier-views dossier-narrow" role="group" aria-label="What is shown">
        <button type="button" className="dossier-button" aria-pressed={view === 'index'} onClick={() => setView('index')}>Index{problems.length > 0 && `, ${problems.length === 1 ? '1 problem' : `${problems.length} problems`}`}</button>
        <button type="button" className="dossier-button" aria-pressed={view === 'document'} onClick={() => setView('document')}>Document</button>
      </div>
      <div ref={body} className="dossier-body" data-view={view} style={{ gridTemplateColumns: `${share}% 5px minmax(0, 1fr)` }}>
        <div className="dossier-side">
          <Index parts={parts} current={current} onSelect={select} />
          <Problems problems={problems} sources={page.sources} onOpenSource={openSource} />
        </div>
        <div
          className="dossier-divider" role="separator" aria-orientation="vertical" aria-label="Width of the index" aria-valuenow={share} aria-valuemin={15} aria-valuemax={60} tabIndex={0}
          onPointerDown={onDivider} onKeyDown={onDividerKey}
        />
        <div ref={root} className="dossier-preview dossier-document" role="region" aria-label="Preview of the document" tabIndex={0} />
      </div>
    </div>
  );
}
