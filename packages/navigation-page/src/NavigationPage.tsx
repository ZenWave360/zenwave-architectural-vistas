import { Component, useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type KeyboardEvent, type ReactNode } from 'react';
import { detectTheme, useKeptFocus, useTheme } from '@zenwave360/vistas-webview-bridge/react';
import { listenToHost, openSourceMessage, postToHost } from './bootstrap.ts';
import type { CardActions } from './Cards.tsx';
import { ArrowTips, MapView } from './Map.tsx';
import { Panel } from './Panel.tsx';
import { back, backTo, cancel, go, INITIAL, inView, receive, seeAll, walk, type PageState } from './state.ts';
import type { Place, StatePayload } from './types.ts';

type Event =
  | { type: 'state'; state: StatePayload }
  | { type: 'error'; message: string }
  | { type: 'dismiss' }
  | { type: 'walk'; step(page: PageState): PageState; isFollowed: boolean };

function reduce(page: PageState, event: Event): PageState {
  switch (event.type) {
    case 'state': return receive(page, event.state);
    case 'error': return { ...page, error: event.message };
    case 'dismiss': return { ...page, error: undefined };
    case 'walk': return walk(page, event.step, event.isFollowed);
  }
}

const NARROW = '(max-width: 760px)';
/** The most of the trail that is written. The rest is behind Back. */
const CRUMBS = 6;

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}

/**
 * The screens of a system, what each one shows and where each action leads (spec:flows/navigation-map#nav-r10). All of it is in the graph
 * that the host sends: the page draws it and walks through it. ./bootstrap must be imported before this module runs.
 */
export function NavigationPage() {
  const [page, dispatch] = useReducer(reduce, INITIAL);
  useEffect(() => listenToHost({ state: (state) => dispatch({ type: 'state', state }), error: (message) => dispatch({ type: 'error', message }) }), []);
  return <Drawn page={page}><Whole page={page} dispatch={dispatch} /></Drawn>;
}

/** A map that cannot be drawn says so, and the next one is drawn: what the host sends is kept out of it. */
class Drawn extends Component<{ page: PageState; children: ReactNode }, { failed?: string }> {
  override state: { failed?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    return { failed: error instanceof Error ? error.message : String(error) };
  }

  override componentDidUpdate(before: { page: PageState }) {
    if (this.state.failed !== undefined && before.page.graph !== this.props.page.graph) this.setState({ failed: undefined });
  }

  override render() {
    const { failed } = this.state;
    if (failed === undefined) return this.props.children;
    return <div className={`nm-page nm-page--${detectTheme()}`}><div className="nm-error" role="alert"><span>The map could not be drawn: {failed}</span></div></div>;
  }
}

function Whole({ page, dispatch }: { page: PageState; dispatch: Dispatch<Event> }) {
  const [showErrors, setShowErrors] = useState(false);
  const [said, setSaid] = useState('');
  const theme = useTheme();
  const narrow = useNarrow();
  // Beside the map where there is room, and closed where there is not, until the user says another thing.
  const [asked, setAsked] = useState<{ narrow: boolean; open: boolean }>();
  const isOpen = asked?.narrow === narrow ? asked.open : !narrow;

  const { graph, trail, aim } = page;
  const current = inView(page);
  const whole = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const take = useCallback((step: (page: PageState) => PageState, isFollowed = true) => {
    setSaid('');
    dispatch({ type: 'walk', step, isFollowed });
  }, [dispatch]);
  const openSource = useCallback((place: Place) => postToHost(openSourceMessage(place)), []);
  const actions = useMemo<CardActions>(() => ({
    walk: (from, to) => take((now) => go(now, to, from)),
    cancel: (action, screen) => take((now) => cancel(now, action, screen)),
    stay: (result) => setSaid(`${result.title}: the person stays on this form.`),
    openSource,
  }), [take, openSource]);
  const goTo = useCallback((id: string) => {
    if (narrow) setAsked({ narrow, open: false });
    take((now) => go(now, id));
  }, [narrow, take]);
  const goAll = useCallback(() => take(seeAll, false), [take]);

  const titles = useMemo(() => new Map([...(graph?.screens ?? []), ...(graph?.actions ?? []), ...(graph?.unused ?? []).map(({ id, service }) => ({ id, title: service }))].map((card) => [card.id, card.title])), [graph]);
  useKeptFocus(whole, () => whole.current?.querySelector<HTMLElement>('.nm-card[tabindex="0"]') ?? toggle.current);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (narrow && isOpen) {
        setAsked({ narrow, open: false });
        toggle.current?.focus();
      } else goAll();
    } else if ((event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey) || (event.key === 'ArrowLeft' && event.altKey)) {
      take(back, event.target instanceof Element && event.target.closest('.nm-card') !== null);
    } else return;
    event.preventDefault();
  };

  const error = page.error !== undefined && (
    <div className="nm-error" role="alert">
      <span>{page.error}</span>
      <button type="button" className="nm-tool" onClick={() => dispatch({ type: 'dismiss' })}>Dismiss</button>
    </div>
  );
  if (!graph) return <div className={`nm-page nm-page--${theme}`}>{error || <p className="nm-loading" role="status">Reading the event models…</p>}</div>;

  const hidden = Math.max(0, trail.length - (narrow ? 2 : CRUMBS));
  const count = graph.findings.length + graph.files.filter((file) => file.state === 'failed').length;
  const isEmpty = graph.screens.length + graph.unused.length === 0;
  return (
    <div ref={whole} className={`nm-page nm-page--${theme}`} data-revision={page.revision} onKeyDown={onKeyDown}>
      <ArrowTips />
      <header className="nm-header">
        <h1>{page.title || 'Navigation map'}</h1>
        <button type="button" className="nm-tool" title="See all (Esc)" onClick={goAll}>See all</button>
        <button type="button" className="nm-tool" title="Back (Backspace)" aria-disabled={trail.length === 0 || undefined} onClick={() => take(back, false)}>Back</button>
        <label className="nm-check"><input type="checkbox" checked={showErrors} onChange={(event) => setShowErrors(event.target.checked)} /> Errors</label>
        <nav className="nm-crumbs" aria-label="What was walked">
          <ol>
            {hidden > 0 && <li aria-hidden="true">…</li>}
            {trail.slice(hidden).map((id, index) => {
              const at = hidden + index;
              return <li key={`${at} ${id}`}><button type="button" className="nm-link" aria-current={at === trail.length - 1 ? 'step' : undefined} title={titles.get(id)} onClick={() => take((now) => backTo(now, at))}>{titles.get(id)}</button></li>;
            })}
          </ol>
        </nav>
        <button ref={toggle} type="button" className="nm-tool nm-toggle" aria-expanded={isOpen} aria-controls="nm-panel" onClick={() => setAsked({ narrow, open: !isOpen })}>Details{count > 0 && <span className="nm-count" title={`${count} to look at`}>{count}</span>}</button>
      </header>
      {error}
      <p className="nm-said" role="status">{said}</p>
      <div className="nm-columns">
        {isEmpty
          ? <p className="nm-loading">There is no screen in these event models.</p>
          : <MapView graph={graph} current={current} aim={aim} followed={page.followed} showErrors={showErrors} actions={actions} onGo={goTo} onSeeAll={goAll} />}
        <aside id="nm-panel" className="nm-panel" aria-label="Details" hidden={!isOpen}>
          <Panel key={current ?? ''} graph={graph} current={current} onGo={goTo} onOpenSource={openSource} />
        </aside>
      </div>
    </div>
  );
}
