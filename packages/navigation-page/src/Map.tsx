import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useKeptFocus } from '@zenwave360/vistas-webview-bridge/react';
import { actionArchetype, blockOf, screenArchetype } from './archetype.ts';
import { Card, type CardFacts } from './Cards.tsx';
import { DASHES, NARROW } from './Panel.tsx';
import { fit, isInSight, layoutOf, neighbour, pathOf, reveal, routesOf, shapeFor, zoomAt, type Camera, type MapLayout } from './layout.ts';
import { EDGE_KINDS, type Edge, type Graph } from './types.ts';
import { waysOf } from './ways.ts';
import { ORIGIN_NOTES } from './words.ts';

export interface MapProps {
  graph: Graph;
  marked: string | undefined;
  /** Another number each time the marked card, or the whole map when there is none, has to be in sight. */
  aim: number;
  /** The last aim that the user asked for: the keyboard goes to the card too. */
  followed: number;
  showErrors: boolean;
  onOpen(id: string): void;
  onSeeAll(): void;
}

/** Below this the buttons of a card cannot be read, and are not there to be pressed by mistake: the title has their room. */
const FAR = 0.4;
/** With more cards than this the map goes to its place at once: each frame of a flight draws them all. */
const JUMPS = 120;
/** As long as `.nm-flight` in page.css, and a bit. */
const FLIGHT = 470;
/** Less than this out of the window is not worth moving the map for. */
const JITTER = 8;

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** What each card has, once for each graph. */
function factsOf(graph: Graph): CardFacts[] {
  const views = new Map(graph.views.map((view) => [view.id, view]));
  const ways = waysOf(graph);
  return [
    ...graph.screens.map(({ id, title, origin, views: ids }): CardFacts => {
      const own = ids.flatMap((one) => views.get(one) ?? []);
      return { id, kind: 'screen', origin, archetype: screenArchetype(own), blocks: own.map(blockOf), title, note: ORIGIN_NOTES.get(origin), ways: ways.get(id) ?? [] };
    }),
    ...graph.actions.map((action): CardFacts => ({ id: action.id, kind: 'form', archetype: actionArchetype(action), blocks: [], title: action.title, ways: ways.get(action.id) ?? [] })),
    ...graph.unused.map(({ id, service }): CardFacts => ({ id, kind: 'unused', archetype: 'service', blocks: [], title: service, ways: [] })),
  ];
}

/** Of the window with its panel, which is beside the map where there is room: opening it or not moves no card. */
const windowShape = () => shapeFor({ w: window.innerWidth - (window.matchMedia(NARROW).matches ? 0 : 330), h: window.innerHeight });

export function MapView({ graph, marked, aim, followed, showErrors, onOpen, onSeeAll }: MapProps) {
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  /** The last card that had the focus, and where the camera was going then. */
  const [last, setLast] = useState<{ id: string; aim: number }>();

  const cards = useMemo(() => factsOf(graph), [graph]);
  const [shape, setShape] = useState(windowShape);
  useEffect(() => {
    const update = () => setShape(windowShape());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const layout = useMemo(() => layoutOf(graph, shape), [graph, shape]);

  // ---- the camera. It is out of React: a frame of a drag changes two numbers

  const camera = useRef<Camera>({ x: 0, y: 0, k: 1 });
  /** The window shows the whole map by itself, until the user moves it. */
  const holds = useRef(true);
  const size = () => ({ w: view.current!.clientWidth, h: view.current!.clientHeight });
  const landing = useRef<ReturnType<typeof setTimeout>>();
  const count = useRef(0);
  count.current = cards.length;
  const paint = useCallback((next: Camera, isFlight = false) => {
    clearTimeout(landing.current);
    const { style, classList, dataset } = world.current!;
    camera.current = next;
    const flies = isFlight && !calm() && count.current <= JUMPS;
    classList.toggle('nm-flight', flies);
    style.setProperty('--nm-line', String(Math.min(7, Math.max(2.2, 1.5 / next.k))));
    dataset.far = '';
    if (next.k >= FAR) delete dataset.far;
    style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.k})`;
    if (flies) landing.current = setTimeout(() => classList.remove('nm-flight'), FLIGHT);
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

  const drawn = useRef<{ layout: MapLayout; aim: number }>();
  const showAll = (isFlight = false) => {
    holds.current = true;
    paint(fit(drawn.current!.layout, size()), isFlight);
  };
  /** The camera goes to the card that gets the focus. */
  const aiming = useRef(false);
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = { layout, aim };
    const box = marked === undefined ? undefined : layout.boxes.get(marked);
    if (!before) showAll();
    else if (before.layout !== layout) {
      // The map changed. The marked card stays where it was in the window, and so does the zoom.
      const was = marked === undefined ? undefined : before.layout.boxes.get(marked);
      const now = camera.current;
      if (holds.current) showAll();
      else if (was && box) paint({ ...now, x: now.x + (was.x - box.x) * now.k, y: now.y + (was.y - box.y) * now.k });
    }
    if (before?.aim === aim) return;
    if (!box) return showAll(before !== undefined);
    if (!isInSight(camera.current, box, size())) show(box);
    if (followed !== aim) return;
    aiming.current = true;
    cardElement(marked!)?.focus({ preventScroll: true });
    aiming.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, aim, marked]);

  useEffect(() => {
    let last = size();
    const observer = new ResizeObserver(() => {
      const now = size();
      if ((now.w === last.w && now.h === last.h) || now.w === 0) return;
      if (holds.current) showAll();
      else paint({ ...camera.current, x: camera.current.x + (now.w - last.w) / 2, y: camera.current.y + (now.h - last.h) / 2 });
      last = now;
    });
    observer.observe(view.current!);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paint]);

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
    if (id) onOpen(id);
  };

  // ---- the keyboard. One card is in the order of the tab key, and the arrows go to the ones beside

  const cardElement = (id: string) => world.current?.querySelector<HTMLElement>(`.nm-card[data-id="${CSS.escape(id)}"]`) ?? undefined;
  const first = cards[0]?.id;
  const roving = last && layout.boxes.has(last.id) ? last : undefined;
  // What was marked after it goes before the one that had the focus.
  const tabbable = roving?.aim === aim ? roving.id : marked ?? roving?.id ?? first;
  useKeptFocus(world, () => (tabbable === undefined ? undefined : cardElement(tabbable)));
  const pan = (x: number, y: number) => { const from = take(); paint({ ...from, x: from.x + x, y: from.y + y }, true); };
  const show = (box: { x: number; y: number; w: number; h: number }) => {
    const next = reveal(camera.current, box, size());
    if (Math.hypot(next.x - camera.current.x, next.y - camera.current.y) <= JITTER) return;
    holds.current = false;
    paint(next, true);
  };
  const onFocus = (event: FocusEvent) => {
    const card = cardOf(event.target);
    if (!card) return;
    setLast({ id: card.dataset.id!, aim });
    // Only with the keyboard: what was clicked is already in sight.
    if (aiming.current || !event.target.matches(':focus-visible')) return;
    const box = layout.boxes.get(card.dataset.id!);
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
    else if (isArrow && card) focus(neighbour(layout.boxes, card.dataset.id!, key));
    else if (key === 'Home') focus(first);
    else if (key === 'End') focus(cards.at(-1)?.id);
    else if (key === '+' || key === '=') zoom(1.3);
    else if (key === '-') zoom(1 / 1.3);
    else if (key === '0') onSeeAll();
    else if ((key === 'Enter' || key === ' ') && event.target === card) onOpen(card!.dataset.id!);
    else return;
    event.preventDefault();
  };

  // ---- what is drawn

  return (
    <div
      ref={view} className="nm-view-port" role="region" aria-label="Map"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onClickCapture={onClickCapture} onClick={onClick} onKeyDown={onKeyDown} onFocus={onFocus}
    >
      <div ref={world} className="nm-world" data-walking={marked !== undefined || undefined}>
        {layout.bands.map((band) => (
          <div key={band.key} className="nm-band" data-kind={band.kind} style={{ left: band.x, top: band.y, width: band.w, height: band.h }}><h2>{band.title}</h2></div>
        ))}
        <Arrows graph={graph} layout={layout} current={marked} showErrors={showErrors} />
        {cards.map((facts) => {
          const { x, y } = layout.boxes.get(facts.id)!;
          return <Card key={facts.id} facts={facts} isMarked={facts.id === marked} tabbable={facts.id === tabbable} x={x} y={y} onOpen={onOpen} />;
        })}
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

const Arrows = memo(function Arrows({ graph, layout, current, showErrors }: { graph: Graph; layout: MapLayout; current: string | undefined; showErrors: boolean }) {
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
