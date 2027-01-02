import { Component, useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type KeyboardEvent, type ReactNode } from 'react';
import { detectTheme, useKeptFocus, useTheme } from '@zenwave360/vistas-webview-bridge/react';
import { hasBehind, idOf } from './behind.ts';
import { listenToHost, openDiagramMessage, openSourceMessage, postToHost, tourSettingsMessage, tourSlideMessage } from './bootstrap.ts';
import { ALL_ACTORS, laneOf, lanesOf, lanesShown, sectionsOf, type Open } from './layout.ts';
import { Lanes } from './Lanes.tsx';
import { ArrowTips, MapView } from './Map.tsx';
import { Overlay } from './Overlay.tsx';
import { NARROW, Panel } from './Panel.tsx';
import type { SheetActions } from './Sheet.tsx';
import { back, backTo, cancel, close, go, INITIAL, mark, open, receive, seeAll, through, visit, type PageState } from './state.ts';
import { slideOf, stageOf, startOf, storyOf, TourPanel, type TourPosition } from './Tour.tsx';
import { isOpening, stopsOf, wordsOf, type TourSettings } from './tour.ts';
import type { DiagramTarget, Place, StatePayload } from './types.ts';

type Event =
  | { type: 'state'; state: StatePayload }
  | { type: 'error'; message: string }
  | { type: 'dismiss' }
  | { type: 'walk'; step(page: PageState): PageState };

function reduce(page: PageState, event: Event): PageState {
  switch (event.type) {
    case 'state': return receive(page, event.state);
    case 'error': return { ...page, error: event.message };
    case 'dismiss': return { ...page, error: undefined };
    case 'walk': return event.step(page);
  }
}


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
  // Open until the user says another thing, also a lane that comes later (spec:flows/navigation-map#nav-r20).
  const [closed, setClosed] = useState<Open>(new Set());
  const [chosen, setChosen] = useState<string>();
  const [said, setSaid] = useState('');
  const theme = useTheme();
  const narrow = useNarrow();
  // Beside the map where there is room, and closed where there is not, until the user says another thing.
  const [asked, setAsked] = useState<{ narrow: boolean; open: boolean }>();
  const isOpen = asked?.narrow === narrow ? asked.open : !narrow;

  const { graph, trail, marked, tour, canOpenDiagrams } = page;
  const whole = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const take = useCallback((step: (page: PageState) => PageState) => {
    setSaid('');
    dispatch({ type: 'walk', step });
  }, [dispatch]);
  const openSource = useCallback((place: Place) => postToHost(openSourceMessage(place)), []);
  const openDiagram = useMemo(() => (canOpenDiagrams ? (target: DiagramTarget) => postToHost(openDiagramMessage(target)) : undefined), [canOpenDiagrams]);
  const actions = useMemo<SheetActions>(() => ({
    walk: (to) => {
      wander.current();
      take((now) => go(now, to));
    },
    cancel: (action, screen) => take((now) => cancel(now, action, screen)),
    end: (form, name, to) => {
      wander.current();
      take((now) => (to === undefined ? go(now, form) : through(now, form, to)));
      if (to === undefined) setSaid(`${name}: the person stays on this form.`);
    },
    openSource,
    openDiagram,
  }), [take, openSource, openDiagram]);
  // What is by itself has a band only when there is something: naming it always does no harm.
  const bands = useMemo(() => (graph && hasBehind(graph) ? [...sectionsOf(graph).filter(({ kind }) => kind === 'actor').map(({ key }) => key), 'loose'] : []), [graph]);
  const behind = useMemo<Open>(() => new Set(bands.filter((band) => !closed.has(band))), [bands, closed]);
  // The tour over the map (spec:flows/spec-walkthrough). The same one again, written again, stays where the person is.
  const [walk, setWalk] = useState<{ useCase: string; position: TourPosition }>();
  const position = !tour ? undefined : walk?.useCase === tour.useCase ? walk.position : startOf(tour);
  const slide = tour && position && slideOf(tour, position);
  // What the opening will talk about, marked on the whole map (spec:flows/spec-walkthrough#walk-r17).
  const story = tour && position && storyOf(tour, position);
  const stops = useMemo(() => (story && slide && isOpening(story, slide) ? stopsOf(story) : undefined), [story, slide]);
  const keep = (settings: TourSettings) => {
    dispatch({ type: 'walk', step: (now) => ({ ...now, settings }) });
    postToHost(tourSettingsMessage(settings));
  };
  const move = (position: TourPosition) => { if (tour) setWalk({ useCase: tour.useCase, position }); };
  // Who touches the map looks at it on their own: the tour waits.
  const pause = () => { if (position && !position.isAway) move({ ...position, isPaused: true, isAway: true }); };
  const wander = useRef(pause);
  wander.current = pause;
  const closeTour = () => {
    setWalk(undefined);
    setClosed(new Set());
    dispatch({ type: 'walk', step: (now) => ({ ...now, tour: undefined, trail: [] }) });
  };
  const hasGraph = graph !== undefined;
  useEffect(() => {
    if (!hasGraph || !slide || position!.isAway) return;
    const isBehind = [slide.at ?? '', ...stops?.keys() ?? []].some((id) => /^(?:command|view|event):/.test(id));
    if (stops) setChosen(ALL_ACTORS);
    setClosed(new Set(isBehind ? [] : bands));
    take((now) => (slide.at === undefined ? visit(seeAll(now), undefined, false) : visit(now, slide.at, slide.open)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasGraph, tour?.useCase, position?.mode, position?.slide, position?.turn]);
  const told = !tour || !position || !slide ? 'null' : JSON.stringify({ useCase: tour.useCase, mode: storyOf(tour, position).mode, slide: position.slide + 1, title: slide.view === 'doubts' ? wordsOf(tour).left : slide.title, at: slide.at });
  const wasTold = useRef('null');
  useEffect(() => {
    if (wasTold.current === told) return;
    wasTold.current = told;
    postToHost(tourSlideMessage(JSON.parse(told)));
  }, [told]);

  const openCard = (id: string) => {
    pause();
    take((now) => open(now, id));
  };
  const goTo = useCallback((id: string) => {
    if (narrow) setAsked({ narrow, open: false });
    take((now) => mark(now, id));
  }, [narrow, take]);
  const goAll = () => {
    pause();
    take(seeAll);
  };
  const toggleBand = useCallback((band: string) => setClosed((now) => {
    const next = new Set(now);
    if (!next.delete(band)) next.add(band);
    return next;
  }), []);
  const isAllOpen = bands.length > 0 && bands.every((band) => behind.has(band));

  // Who has a lane on the map (spec:flows/navigation-map#nav-r24): one or all the actors, the first one until the user chooses, and always the one of the marked card.
  const all = useMemo(() => (graph ? lanesOf(graph) : []), [graph]);
  const shown = useMemo(() => (all.length === 0 ? undefined : lanesShown(all, chosen)), [all, chosen]);
  const [aimed, setAimed] = useState(page.aim);
  if (page.aim !== aimed) {
    setAimed(page.aim);
    const lane = graph && marked !== undefined ? laneOf(graph, marked) : undefined;
    if (shown && lane !== undefined && !shown.open.has(lane)) setChosen(lane);
  }
  const choose = (key: string) => {
    setChosen(key);
    goAll();
  };

  const titles = useMemo(() => new Map([...(graph?.screens ?? []), ...(graph?.actions ?? []), ...(graph?.unused ?? []).map(({ id, service }) => ({ id, title: service })),
    ...(graph?.commands ?? []).map(({ id, name }) => ({ id: idOf('command', id), title: name })), ...(graph?.views ?? []).map(({ id, name }) => ({ id: idOf('view', id), title: name })), ...(graph?.events ?? []).map(({ id, name }) => ({ id: idOf('event', id), title: name }))].map((card) => [card.id, card.title])), [graph]);
  useKeptFocus(whole, () => whole.current?.querySelector<HTMLElement>('.nm-card[tabindex="0"]') ?? toggle.current);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (narrow && isOpen && !tour) {
      setAsked({ narrow, open: false });
      toggle.current?.focus();
    } else goAll();
    event.preventDefault();
  };

  const error = page.error !== undefined && (
    <div className="nm-error" role="alert">
      <span>{page.error}</span>
      <button type="button" className="nm-tool" onClick={() => dispatch({ type: 'dismiss' })}>Dismiss</button>
    </div>
  );
  if (!graph) return <div className={`nm-page nm-page--${theme}`}>{error || <p className="nm-loading" role="status">Reading the event models…</p>}</div>;

  const count = graph.findings.length + graph.files.filter((file) => file.state === 'failed').length;
  const stage = tour && position && stageOf({ tour, position, graph, onMove: move });
  const isEmpty = graph.screens.length + graph.unused.length === 0;
  return (
    <div ref={whole} className={`nm-page nm-page--${theme}`} data-revision={page.revision} onKeyDown={onKeyDown}>
      <ArrowTips />
      <header className="nm-header">
        <h1>{page.title || 'Navigation map'}</h1>
        <button type="button" className="nm-tool" title="See all (Esc)" onClick={goAll}>See all</button>
        <label className="nm-check"><input type="checkbox" checked={showErrors} onChange={(event) => setShowErrors(event.target.checked)} /> Errors</label>
        {bands.length > 0 && <label className="nm-check" title="The commands, the read models and the events, below all the screens"><input type="checkbox" checked={isAllOpen} onChange={() => setClosed(new Set(isAllOpen ? bands : []))} /> Commands and events</label>}
        {!tour && <button ref={toggle} type="button" className="nm-tool nm-toggle" aria-expanded={isOpen} aria-controls="nm-panel" onClick={() => setAsked({ narrow, open: !isOpen })}>Details{count > 0 && <span className="nm-count" title={`${count} to look at`}>{count}</span>}</button>}
      </header>
      {(trail.length === 0 || tour) && error}
      {shown && <Lanes all={all} chosen={shown.chosen} onChoose={choose} />}
      <div className="nm-columns">
        <div className="nm-area" data-staged={stage ? '' : undefined}>
          {isEmpty
            ? <p className="nm-loading">There is no screen in these event models.</p>
            : <MapView graph={graph} marked={marked} aim={page.aim} followed={page.followed} showErrors={showErrors} isClose={tour !== undefined} stops={stops} stopWord={tour && wordsOf(tour).stop} open={behind} lanes={shown?.open} onToggle={toggleBand} onOpen={openCard} onDiagram={openDiagram} onSeeAll={goAll} />}
          {trail.length > 0 && (
            <Overlay
              key={String(tour !== undefined)} isBeside={tour !== undefined}
              graph={graph} trail={trail} titles={titles} crumbs={narrow ? 2 : 4} said={said} error={!tour && error} actions={actions}
              onBack={() => take(back)} onBackTo={(index) => take((now) => backTo(now, index))} onClose={() => take(close)}
            />
          )}
          {stage && <div key={position!.turn} className="nm-stage" role="region" aria-label={slide!.title || wordsOf(tour!).left} tabIndex={0}>{stage}</div>}
        </div>
        {tour && position && <TourPanel key={tour.useCase} tour={tour} position={position} settings={page.settings} onSettings={keep} onMove={move} onClose={closeTour} onOpenSource={openSource} />}
        {!tour && <aside id="nm-panel" className="nm-panel" aria-label="Details" hidden={!isOpen}>
          <Panel key={marked ?? ''} graph={graph} current={marked} onGo={goTo} onOpenSource={openSource} />
        </aside>}
      </div>
    </div>
  );
}
