import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useKeptFocus } from '@zenwave360/vistas-webview-bridge/react';
import { FormCard, ScreenCard, UnusedCard, type CardActions } from './Cards.tsx';
import { DASHES } from './Panel.tsx';
import { fit, fitCard, layoutOf, neighbour, pathOf, reveal, routesOf, zoomAt, type Box, type Camera, type MapLayout } from './layout.ts';
import { LARGEST } from './words.ts';
import { EDGE_KINDS, type Edge, type Graph } from './types.ts';

export interface MapProps {
  graph: Graph;
  /** The card in view. */
  current: string | undefined;
  /** Another number each time the camera has to go to the card in view, or to the whole map. */
  aim: number;
  /** The last aim that the user asked for: the keyboard goes to the card too. */
  followed: number;
  showErrors: boolean;
  actions: CardActions;
  onGo(id: string): void;
  onSeeAll(): void;
}

/** Below this the text of a card cannot be read: its title is written over it instead. */
const FAR = 0.5;
/**
 * A flight from or to afar draws many cards at a size that changes. With more cards than the first it is a flight over their names, and
 * with more than the second there is none.
 */
const LIGHT = 24;
const JUMPS = 120;
/** As long as `.nm-flight` in page.css, and a bit. */
const FLIGHT = 470;
/** Less than this out of the window is not worth moving the map for. */
const JITTER = 8;

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function MapView({ graph, current, aim, followed, showErrors, actions, onGo, onSeeAll }: MapProps) {
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  /** The last card that had the focus, and where the camera was going then. */
  const [last, setLast] = useState<{ id: string; aim: number }>();

  // ---- the cards are measured where they are, and then put in their place

  const ids = useMemo(() => [...graph.screens, ...graph.actions, ...graph.unused].map((card) => card.id), [graph]);
  const measure = useCallback(() => {
    const now = new Map([...world.current!.querySelectorAll<HTMLElement>('.nm-card')].map((card) => [card.dataset.id!, card.offsetHeight]));
    setHeights((last) => (last.size === now.size && [...now].every(([id, height]) => last.get(id) === height) ? last : now));
  }, []);
  useLayoutEffect(measure, [measure, graph]);
  useEffect(() => {
    // Another font, or another size of it.
    const observer = new ResizeObserver(measure);
    world.current!.querySelectorAll('.nm-card').forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [measure, graph]);
  const measured = ids.every((id) => heights.has(id));
  const layout = useMemo(() => (measured ? layoutOf(graph, (id) => heights.get(id)!) : undefined), [graph, heights, measured]);

  // ---- the camera. It is out of React: a frame of a drag changes two numbers

  const camera = useRef<Camera>({ x: 0, y: 0, k: 1 });
  /** What the window shows by itself: the whole map or the card in view, until the user moves it. */
  const holds = useRef(true);
  const size = () => ({ w: view.current!.clientWidth, h: view.current!.clientHeight });
  const landing = useRef<ReturnType<typeof setTimeout>>();
  const count = useRef(0);
  count.current = ids.length;
  const paint = useCallback((next: Camera, isFlight = false) => {
    clearTimeout(landing.current);
    const { style, classList, dataset } = world.current!;
    const farthest = Math.min(next.k, camera.current.k);
    camera.current = next;
    const flies = isFlight && !calm() && count.current <= JUMPS;
    const isLight = flies && farthest < FAR && count.current > LIGHT;
    const lookFrom = (k: number) => {
      style.setProperty('--nm-far-size', `${Math.min(LARGEST, 13 / k)}px`);
      style.setProperty('--nm-line', String(Math.min(7, Math.max(2.2, 1.5 / k))));
      dataset.far = '';
      if (k >= FAR) delete dataset.far;
    };
    classList.toggle('nm-flight', flies);
    classList.toggle('nm-light', isLight);
    lookFrom(isLight ? farthest : next.k);
    style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.k})`;
    if (!flies) return;
    landing.current = setTimeout(() => {
      classList.remove('nm-flight', 'nm-light');
      lookFrom(next.k);
    }, FLIGHT);
  }, []);
  useEffect(() => () => clearTimeout(landing.current), []);
  /** The user takes the camera, also in the middle of a flight. */
  const take = () => {
    if (world.current!.classList.contains('nm-flight')) {
      const { a, e, f } = new DOMMatrix(getComputedStyle(world.current!).transform);
      camera.current = { k: a, x: e, y: f };
    }
    holds.current = false;
    return camera.current;
  };
  const zoom = useCallback((by: number, at?: { x: number; y: number }) => {
    const { w, h } = size();
    paint(zoomAt(take(), at ?? { x: w / 2, y: h / 2 }, by), at === undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paint]);

  const target = useRef<{ layout: MapLayout; current: string | undefined }>();
  const aimed = useCallback((): Camera | undefined => {
    if (!target.current) return undefined;
    const { layout: map, current: id } = target.current;
    const box = id === undefined ? undefined : map.boxes.get(id);
    return box ? fitCard(box, size()) : fit({ x: 0, y: 0, w: map.width, h: map.height }, size());
  }, []);
  const lastAim = useRef<number>();
  /** The camera goes to the card that gets the focus. */
  const aiming = useRef(false);
  useLayoutEffect(() => {
    if (!layout) return;
    const before = target.current;
    target.current = { layout, current };
    if (lastAim.current !== aim) {
      const isFirst = lastAim.current === undefined;
      lastAim.current = aim;
      holds.current = true;
      paint(aimed()!, !isFirst);
      if (followed === aim && current !== undefined) {
        aiming.current = true;
        cardElement(current)?.focus({ preventScroll: true });
        aiming.current = false;
      }
      return;
    }
    if (!before || before.layout === layout) return;
    // The map changed. The card in view stays where it was in the window, and so does the zoom.
    const [was, is] = current === undefined ? [] : [before.layout.boxes.get(current), layout.boxes.get(current)];
    const now = camera.current;
    if (was && is) paint({ ...now, x: now.x + (was.x - is.x) * now.k, y: now.y + (was.y - is.y) * now.k });
    else if (holds.current) paint(aimed()!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, aim, current]);

  useEffect(() => {
    let last = size();
    const observer = new ResizeObserver(() => {
      const now = size();
      if ((now.w === last.w && now.h === last.h) || now.w === 0) return;
      const next = holds.current ? aimed() : { ...camera.current, x: camera.current.x + (now.w - last.w) / 2, y: camera.current.y + (now.h - last.h) / 2 };
      last = now;
      if (next) paint(next);
    });
    observer.observe(view.current!);
    return () => observer.disconnect();
  }, [aimed, paint]);

  // ---- the mouse

  useEffect(() => {
    const element = view.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 400 : 1;
      // Two fingers that pinch come as a wheel with the control key, in small steps.
      zoom(Math.exp(-event.deltaY * lines * (event.ctrlKey ? 0.01 : 0.0015)), { x: event.clientX - left, y: event.clientY - top });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoom]);

  const drag = useRef<{ id: number; x: number; y: number; moved: boolean }>();
  const wasDrag = useRef(false);
  const onPointerDown = (event: PointerEvent) => {
    wasDrag.current = false;
    if (event.target instanceof Element && event.target.closest('.nm-source')) return;
    if (event.button === 0 && !drag.current) drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  };
  const onPointerMove = (event: PointerEvent) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId) return;
    // Released where the page could not know, such as out of the window.
    if ((event.buttons & 1) === 0) return onPointerEnd();
    const [dx, dy] = [event.clientX - now.x, event.clientY - now.y];
    if (!now.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      now.moved = true;
      wasDrag.current = true;
      view.current!.setPointerCapture(event.pointerId);
      view.current!.dataset.drag = '';
    }
    [now.x, now.y] = [event.clientX, event.clientY];
    const from = take();
    paint({ ...from, x: from.x + dx, y: from.y + dy });
  };
  const onPointerEnd = () => {
    drag.current = undefined;
    delete view.current?.dataset.drag;
  };
  useEffect(() => {
    // Anywhere in the page: until the map has moved, it does not have the pointer.
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    return () => {
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    };
  }, []);
  const cardOf = (element: EventTarget) => (element instanceof Element ? element.closest<HTMLElement>('.nm-card') ?? undefined : undefined);
  const onClickCapture = (event: MouseEvent) => { if (wasDrag.current) { wasDrag.current = false; event.stopPropagation(); event.preventDefault(); } };
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('button')) return;
    const id = cardOf(event.target)?.dataset.id;
    if (id) onGo(id);
  };

  // ---- the keyboard. One card is in the order of the tab key, and the arrows go to the ones beside

  const cardElement = (id: string) => world.current?.querySelector<HTMLElement>(`.nm-card[data-id="${CSS.escape(id)}"]`) ?? undefined;
  const first = graph.screens[0]?.id ?? ids[0];
  const roving = last && heights.has(last.id) && ids.includes(last.id) ? last : undefined;
  // Where the camera went after it is the one in view, before the one that had the focus.
  const tabbable = roving?.aim === aim ? roving.id : current ?? roving?.id ?? first;
  useKeptFocus(world, () => (tabbable === undefined ? undefined : cardElement(tabbable)));
  const pan = (x: number, y: number) => { const from = take(); paint({ ...from, x: from.x + x, y: from.y + y }, true); };
  const show = (box: { x: number; y: number; w: number; h: number }) => {
    const next = reveal(camera.current, box, size());
    if (Math.hypot(next.x - camera.current.x, next.y - camera.current.y) <= JITTER) return;
    holds.current = false;
    paint(next, true);
  };
  const onFocus = (event: React.FocusEvent) => {
    const card = cardOf(event.target);
    if (!card) return;
    setLast({ id: card.dataset.id!, aim });
    // Only with the keyboard: what was clicked is already in sight.
    if (aiming.current || !event.target.matches(':focus-visible')) return;
    const box = layout?.boxes.get(card.dataset.id!);
    if (event.target === card) return void (box && show(box));
    const [own, whole] = [event.target.getBoundingClientRect(), card.getBoundingClientRect()];
    const k = whole.width / card.offsetWidth;
    if (box) show({ x: box.x + (own.left - whole.left) / k, y: box.y + (own.top - whole.top) / k, w: own.width / k, h: own.height / k });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const card = cardOf(event.target);
    const { key } = event;
    const isArrow = /^Arrow(?:Left|Right|Up|Down)$/.test(key);
    const focus = (id: string | undefined) => {
      if (id === undefined) return;
      cardElement(id)?.focus({ preventScroll: true });
    };
    if (isArrow && event.shiftKey) pan(key === 'ArrowLeft' ? 120 : key === 'ArrowRight' ? -120 : 0, key === 'ArrowUp' ? 120 : key === 'ArrowDown' ? -120 : 0);
    else if (isArrow && card && layout) focus(neighbour(layout.boxes, card.dataset.id!, key));
    else if (key === 'Home') focus(first);
    else if (key === 'End') focus(ids.at(-1));
    else if (key === '+' || key === '=') zoom(1.3);
    else if (key === '-') zoom(1 / 1.3);
    else if (key === '0') onSeeAll();
    else if ((key === 'Enter' || key === ' ') && event.target === card) onGo(card!.dataset.id!);
    else return;
    event.preventDefault();
  };

  // ---- what is drawn

  const views = useMemo(() => new Map(graph.views.map((one) => [one.id, one])), [graph]);
  const own = useMemo(() => {
    const titles = new Map(graph.screens.map((screen) => [screen.id, screen.title]));
    const forms = new Map(graph.actions.map((action) => [action.id, action]));
    return {
      screens: new Map(graph.screens.map((screen) => [screen.id, {
        views: screen.views.map((id) => views.get(id)!),
        own: screen.actions.map((id) => forms.get(id)!),
        onwards: graph.edges.filter((edge) => edge.from === screen.id && (edge.kind === 'open' || edge.kind === 'next')).map((edge) => ({ edge, title: titles.get(edge.to) ?? edge.to })),
      }])),
      forms: new Map(graph.actions.map((action) => [action.id, { screenTitle: titles.get(action.screen)!, titles: action.results.map((result) => (result.to === undefined ? undefined : titles.get(result.to))) }])),
    };
  }, [graph, views]);
  const common = (id: string) => {
    const box = layout?.boxes.get(id);
    return { current: id === current, tabbable: id === tabbable, x: box?.x, y: box?.y, actions };
  };
  return (
    <div
      ref={view} className="nm-view-port" role="region" aria-label="Map"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onClickCapture={onClickCapture} onClick={onClick} onKeyDown={onKeyDown} onFocus={onFocus}
    >
      <div ref={world} className="nm-world" data-walking={current !== undefined || undefined}>
        {layout?.bands.map((band) => (
          <div key={band.key} className="nm-band" data-kind={band.kind} style={{ left: band.x, top: band.y, width: band.w, height: band.h }}><h2>{band.title}</h2></div>
        ))}
        {layout && <Arrows graph={graph} layout={layout} current={current} showErrors={showErrors} />}
        {graph.screens.map((screen) => <ScreenCard key={screen.id} screen={screen} {...own.screens.get(screen.id)!} {...common(screen.id)} />)}
        {graph.actions.map((action) => <FormCard key={action.id} action={action} {...own.forms.get(action.id)!} {...common(action.id)} />)}
        {graph.unused.map((unused) => <UnusedCard key={unused.id} unused={unused} {...common(unused.id)} />)}
      </div>
      <div className="nm-zoom" onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" className="nm-tool" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoom(1 / 1.3)}><span aria-hidden="true">−</span></button>
        <button type="button" className="nm-tool" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(1.3)}><span aria-hidden="true">+</span></button>
      </div>
    </div>
  );
}

/** The tip of each kind is another too, so that no arrow is told by its colour alone. */
export function ArrowTips() {
  return (
    <svg className="nm-tips" width="0" height="0" aria-hidden="true">
      <defs>
        {EDGE_KINDS.map((kind) => (
          <marker key={kind} id={`nm-${kind}`} data-kind={kind} viewBox="-1 -1 12 12" refX="9" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
            <path d={kind === 'open' || kind === 'next' ? 'M1 0.5L9 5L1 9.5' : 'M0 0L10 5L0 10z'} data-hollow={kind === 'open' || kind === 'next' || kind === 'failure' || undefined} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

const Arrows = memo(function Arrows({ graph, layout, current, showErrors }: { graph: Graph; layout: MapLayout & { boxes: Map<string, Box> }; current: string | undefined; showErrors: boolean }) {
  // The hidden ones keep their lane, so showing them moves no other.
  const routes = useMemo(() => routesOf(graph.edges, layout), [graph, layout]);
  const near = (edge: Edge) => edge.from === current || edge.to === current;
  return (
    <svg className="nm-arrows" width={layout.width} height={layout.height} aria-hidden="true">
      {routes.filter(({ edge }) => edge.kind !== 'failure' || showErrors || near(edge)).map(({ edge, points }) => (
        <path key={`${edge.kind} ${edge.from} ${edge.to}`} d={pathOf(points)} data-kind={edge.kind} data-near={near(edge) || undefined} strokeDasharray={DASHES[edge.kind]} markerEnd={`url(#nm-${edge.kind})`} />
      ))}
    </svg>
  );
});
