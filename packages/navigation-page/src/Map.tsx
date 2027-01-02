import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useKeptFocus } from '@zenwave360/vistas-webview-bridge/react';
import { actionArchetype, blockOf, screenArchetype } from './archetype.ts';
import { cardAbove, linksOf, noteOf } from './behind.ts';
import { Card, NoteCard, type CardFacts } from './Cards.tsx';
import { DASHES, NARROW } from './Panel.tsx';
import { dropsOf, edgesOn, fit, isInSight, layoutOf, neighbour, pathOf, reveal, routesOf, shapeFor, zoomAt, type Arrow, type Box, type Camera, type MapLayout, type Open } from './layout.ts';
import { EDGE_KINDS, type DiagramTarget, type Graph } from './types.ts';
import { waysOf } from './ways.ts';
import type { OpenDiagram } from './Sources.tsx';
import { ORIGIN_NOTES, targetOf } from './words.ts';

export interface MapProps {
  graph: Graph;
  marked: string | undefined;
  /** Another number each time the marked card, or the whole map when there is none, has to be in sight. */
  aim: number;
  /** The last aim that the user asked for: the keyboard goes to the card too. */
  followed: number;
  showErrors: boolean;
  /** In a tour: the camera goes to the marked card, at a size that can be read. */
  isClose: boolean;
  /** In the opening of a tour: the slides that go to each place, with the word for one in the language of the tour. */
  stops?: ReadonlyMap<string, readonly number[]>;
  stopWord?: string;
  /** The bands with what is behind their screens. */
  open: Open;
  /** The lanes to draw, or all of them. */
  lanes: ReadonlySet<string> | undefined;
  onToggle(band: string): void;
  onOpen(id: string): void;
  onDiagram: OpenDiagram;
  onSeeAll(): void;
}

/** Below this the buttons of a card cannot be read, and are not there to be pressed by mistake: the title has their room. */
const FAR = 0.4;
/** The size of the cards that a tour shows. */
const NEAR = 0.55;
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

interface Places extends MapLayout {
  /** The cards and the notes, by the id of each one on the map. */
  all: Map<string, Box>;
}

/**
 * Where something is drawn: a card, or the first note of what is behind the screens. When its band is closed, the card above it. Of a
 * card that is in several sequences, the one where the user was, or else the next one of that sequence.
 */
function drawnAt(id: string | undefined, graph: Graph, { all, notes, cards, boxes }: Places, last?: string): string | undefined {
  if (id === undefined) return id;
  if (boxes.has(id)) {
    const from = last === undefined ? undefined : all.get(last);
    if (!from || cards.get(last!) === id) return from ? last : id;
    const row = [...cards].filter(([key, card]) => card === id && boxes.get(key)!.row === from.row).map(([key]) => key);
    return row.find((key) => boxes.get(key)!.column > from.column) ?? row.at(-1) ?? id;
  }
  if (!noteOf(id)) return undefined;
  if (last !== undefined && notes.get(last)?.id === id) return last;
  return [...notes.values()].find((note) => note.id === id)?.key ?? [cardAbove(graph, id)].find((card) => card !== undefined && all.has(card));
}

/** The slides by where each one is drawn: several elements may be in the same card. */
function placed(stops: ReadonlyMap<string, readonly number[]>, placeOf: (id: string) => string | undefined): Map<string, number[]> {
  const places = new Map<string, number[]>();
  for (const [id, slides] of stops) {
    const key = placeOf(id);
    if (key !== undefined) places.set(key, [...places.get(key) ?? [], ...slides].sort((a, b) => a - b));
  }
  return places;
}

/** Of the window with its panel, which is beside the map where there is room: opening it or not moves no card. */
const windowShape = () => shapeFor({ w: window.innerWidth - (window.matchMedia(NARROW).matches ? 0 : 330), h: window.innerHeight });

export function MapView({ graph, marked: wanted, aim, followed, showErrors, isClose, stops, stopWord, open, lanes, onToggle, onOpen, onDiagram, onSeeAll }: MapProps) {
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  /** The last card that had the focus, and where the camera was going then. */
  const [last, setLast] = useState<{ id: string; aim: number }>();

  const facts = useMemo(() => new Map(factsOf(graph).map((one) => [one.id, one])), [graph]);
  const [shape, setShape] = useState(windowShape);
  useEffect(() => {
    const update = () => setShape(windowShape());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const layout = useMemo<Places>(() => {
    const drawn = layoutOf(graph, shape, open, lanes);
    return { ...drawn, all: new Map([...drawn.boxes, ...drawn.notes]) };
  }, [graph, shape, open, lanes]);
  const names = useMemo(() => new Map<string, { name: string; of: string | undefined }>([
    ...graph.commands.map(({ id, name, module, service }) => [`command:${id}`, { name, of: service ?? module }] as const),
    ...graph.views.map(({ id, name }) => [`view:${id}`, { name, of: id.endsWith(`.${name}`) ? id.slice(0, -name.length - 1).split('.').at(-1) : undefined }] as const),
    ...graph.events.map(({ id, name, module }) => [`event:${id}`, { name, of: module }] as const),
  ]), [graph]);
  const diagrams = useMemo(() => new Map<string, DiagramTarget | undefined>([
    ...graph.commands.map((one) => [`command:${one.id}`, targetOf(one, 'Command')] as const), ...graph.views.map((one) => [`view:${one.id}`, targetOf(one, 'Command')] as const), ...graph.events.map((one) => [`event:${one.id}`, targetOf(one, 'Event')] as const),
  ]), [graph]);
  const failures = useMemo(() => new Set(graph.events.flatMap(({ id, isFailure }) => (isFailure ? [`event:${id}`] : []))), [graph]);
  const marked = drawnAt(wanted, graph, layout, last?.id);

  // ---- the camera. It is out of React: a frame of a drag changes two numbers

  const camera = useRef<Camera>({ x: 0, y: 0, k: 1 });
  /** The window shows the whole map by itself, until the user moves it. */
  const holds = useRef(true);
  const size = () => ({ w: view.current!.clientWidth, h: view.current!.clientHeight });
  const landing = useRef<ReturnType<typeof setTimeout>>();
  const count = useRef(0);
  count.current = layout.boxes.size;
  const paint = useCallback((next: Camera, isFlight = false) => {
    clearTimeout(landing.current);
    const { style, classList, dataset } = world.current!;
    camera.current = next;
    const flies = isFlight && !calm() && count.current <= JUMPS;
    classList.toggle('nm-flight', flies);
    style.setProperty('--nm-line', String(Math.min(7, Math.max(2.2, 1.5 / next.k))));
    style.setProperty('--nm-stop', `${Math.min(150, 15 / next.k)}px`);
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

  const drawn = useRef<{ layout: Places; aim: number; open: Open; lanes: MapProps['lanes'] }>();
  /** The band that was opened or closed just now: the camera goes to it. */
  const toggled = useRef<string>();
  const showAll = (isFlight = false) => {
    holds.current = true;
    paint(fit(drawn.current!.layout, size()), isFlight);
  };
  /** A map of many sequences is a long page: it starts where they begin, at a size that can be read. */
  const showStart = (band = layout.bands[0], isFlight = false) => {
    const { w, h } = size();
    const k = Math.min(FAR, (w - 32) / layout.width);
    if (!band || layout.titles.length === 0 || k < fit(layout, { w, h }).k * 1.5) return showAll(isFlight);
    holds.current = false;
    paint({ k, x: Math.max(16, (w - layout.width * k) / 2), y: 16 - band.y * k }, isFlight);
  };
  /** The camera goes to the card that gets the focus. */
  const aiming = useRef(false);
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = { layout, aim, open, lanes };
    const box = marked === undefined ? undefined : layout.all.get(marked);
    if (!before) showStart();
    else if (before.layout !== layout) {
      // The map changed. The marked card stays where it was in the window, and so does the zoom.
      const was = marked === undefined ? undefined : before.layout.all.get(marked);
      const now = camera.current;
      const band = layout.bands.find(({ key }) => key === toggled.current);
      toggled.current = undefined;
      const added = before.lanes === lanes ? undefined : layout.bands.find(({ key }) => !before.layout.bands.some((one) => one.key === key));
      if (added) showStart(added, true);
      else if (before.lanes !== lanes && !was) showStart();
      else if (band?.isOpen) {
        const old = before.layout.bands.find(({ key }) => key === band.key);
        // Who is near enough to read stays there. Else the camera goes to the band, and to its beginning when it is not whole at a size that is read.
        if (!holds.current && now.k >= FAR && old) paint({ ...now, y: now.y + (old.y - band.y) * now.k });
        else {
          const { w, h } = size();
          const k = Math.max(FAR, fit({ width: band.w, height: band.h }, { w, h }).k);
          holds.current = false;
          paint({ k, x: Math.max(16, (w - band.w * k) / 2) - band.x * k, y: 16 - band.y * k }, true);
        }
      } else if (holds.current || band || (before.open !== open && !was)) showAll();
      else if (was && box) paint({ ...now, x: now.x + (was.x - box.x) * now.k, y: now.y + (was.y - box.y) * now.k });
    }
    if (before?.aim === aim) return;
    if (!box) return before ? showAll(true) : undefined;
    if (isClose) {
      const { w, h } = size();
      const k = Math.max(NEAR, camera.current.k);
      holds.current = false;
      paint({ k, x: w / 2 - (box.x + box.w / 2) * k, y: h / 2 - (box.y + box.h / 2) * k }, true);
    } else if (!isInSight(camera.current, box, size())) show(box);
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
  const cardOf = (element: EventTarget) => (element instanceof Element ? element.closest<HTMLElement>('.nm-card, .nm-piece') ?? undefined : undefined);
  const onClickCapture = (event: MouseEvent) => { if (wasDrag.current) { wasDrag.current = false; event.stopPropagation(); event.preventDefault(); } };
  const onClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('button')) return;
    const id = cardOf(event.target)?.dataset.id;
    if (id) onOpen(cardAt(id));
  };

  // ---- the keyboard. One card is in the order of the tab key, and the arrows go to the ones beside

  /** What is at a place of the map. */
  const cardAt = (key: string) => layout.notes.get(key)?.id ?? layout.cards.get(key) ?? key;
  const cardElement = (id: string) => world.current?.querySelector<HTMLElement>(`:is(.nm-card, .nm-piece)[data-id="${CSS.escape(id)}"]`) ?? undefined;
  const order = [...layout.boxes.keys()];
  const first = order[0];
  const roving = last && layout.all.has(last.id) ? last : undefined;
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
    if (!card && event.target.matches('.nm-drill:focus-visible')) {
      const [own, whole] = [event.target.getBoundingClientRect(), world.current!.getBoundingClientRect()];
      const { k } = camera.current;
      show({ x: (own.left - whole.left) / k, y: (own.top - whole.top) / k, w: own.width / k, h: own.height / k });
    }
    if (!card) return;
    setLast({ id: card.dataset.id!, aim });
    // Only with the keyboard: what was clicked is already in sight.
    if (aiming.current || !event.target.matches(':focus-visible')) return;
    const box = layout.all.get(card.dataset.id!);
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
    else if (isArrow && card) focus(neighbour(layout.all, card.dataset.id!, key));
    else if (key === 'Home') focus(first);
    else if (key === 'End') focus(order.at(-1));
    else if (key === '+' || key === '=') zoom(1.3);
    else if (key === '-') zoom(1 / 1.3);
    else if (key === '0') onSeeAll();
    else if ((key === 'Enter' || key === ' ') && event.target === card) onOpen(cardAt(card!.dataset.id!));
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
          <div key={band.key} className="nm-band" data-kind={band.kind} style={{ left: band.x, top: band.y, width: band.w, height: band.h }}>
            <h2><span>{band.title}</span>{band.isOpen !== undefined && (
              <button type="button" className="nm-drill" data-band={band.key} aria-expanded={band.isOpen} aria-label={`What is behind the screens of ${band.title}`} title={`${band.isOpen ? 'Hide' : 'Show'} the commands, the read models and the events`} onClick={() => { toggled.current = band.key; onToggle(band.key); }}>
                <span aria-hidden="true">{band.isOpen ? '▾' : '▸'}</span> Commands and events
              </button>
            )}</h2>
          </div>
        ))}
        {layout.titles.map(({ key, title, x, y, w }) => <h3 key={key} className="nm-sequence" title={title} style={{ left: x, top: y, width: w }}>{title}</h3>)}
        <Arrows graph={graph} layout={layout} current={marked} showErrors={showErrors} />
        {[...layout.boxes].map(([key, { x, y }]) => (
          <Card key={key} facts={facts.get(layout.cards.get(key)!)!} place={key} isMarked={key === marked} tabbable={key === tabbable} x={x} y={y} onOpen={onOpen} />
        ))}
        {stops && [...placed(stops, (id) => drawnAt(id, graph, layout))].map(([key, slides]) => {
          const { x, y } = layout.all.get(key)!;
          return <span key={`stop ${key}`} className="nm-stop" role="img" aria-label={`${stopWord} ${slides.join(', ')}`} style={{ left: x, top: y }}>{slides.join(', ')}</span>;
        })}
        {[...layout.notes.values()].map(({ key, id, kind, x, y, w }) => (
          <NoteCard key={key} noteKey={key} kind={kind} name={names.get(id)?.name ?? id} of={names.get(id)?.of} isFailure={failures.has(id)} diagram={diagrams.get(id)} onDiagram={onDiagram} isMarked={key === marked} tabbable={key === tabbable} x={x} y={y} w={w} />
        ))}
      </div>
      <div className="nm-zoom" onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" className="nm-tool" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoom(1 / 1.3)}><span aria-hidden="true">−</span></button>
        <button type="button" className="nm-tool" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(1.3)}><span aria-hidden="true">+</span></button>
      </div>
    </div>
  );
}

/** Those of the short arrows, which have no kind. */
const DOWN = 'down';
const TIPS: string[] = [...EDGE_KINDS, 'shows', 'updates', DOWN];
const HOLLOW = new Set(['open', 'next', 'failure']);

/** The tip of each kind is another too, so that no arrow is told by its colour alone. */
export function ArrowTips() {
  return (
    <svg className="nm-tips" width="0" height="0" aria-hidden="true">
      <defs>
        {TIPS.map((kind) => (
          <marker key={kind} id={`nm-${kind}`} data-kind={kind} viewBox="-1 -1 12 12" refX="9" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
            <path d={kind === 'open' || kind === 'next' ? 'M1 0.5L9 5L1 9.5' : 'M0 0L10 5L0 10z'} data-hollow={HOLLOW.has(kind) || undefined} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

const Arrows = memo(function Arrows({ graph, layout, current, showErrors }: { graph: Graph; layout: Places; current: string | undefined; showErrors: boolean }) {
  // The hidden ones keep their lane, so showing them moves no other.
  const { routes, drops, replaced } = useMemo(() => {
    const links = linksOf(graph, [...layout.notes.values()]);
    // A result whose way is drawn behind the screens, from the form to the screen it leads to, is not drawn twice.
    const replaced = new Set(links.map(({ from, to }) => `${layout.notes.get(from)!.card} ${layout.notes.get(to)!.card}`));
    return { routes: routesOf(edgesOn(graph.edges, layout), layout, links), drops: dropsOf(layout), replaced };
  }, [graph, layout]);
  const near = ({ from, to }: { from: string; to: string }) => from === current || to === current;
  const isDrawn = (edge: Arrow) => near(edge) || (edge.kind === 'failure' ? showErrors : edge.kind !== 'success' || !replaced.has(`${edge.from} ${edge.to}`));
  return (
    <svg className="nm-arrows" width={layout.width} height={layout.height} aria-hidden="true">
      {routes.filter(({ edge }) => isDrawn(edge)).map(({ edge, points }) => (
        <path key={`${edge.kind} ${edge.from} ${edge.to}`} d={pathOf(points)} data-kind={edge.kind} data-near={near(edge) || undefined} strokeDasharray={DASHES[edge.kind]} markerEnd={`url(#nm-${edge.kind})`} />
      ))}
      {drops.map((drop) => <path key={`${drop.from} ${drop.to}`} d={pathOf(drop.points)} data-kind={DOWN} data-near={near(drop) || undefined} markerEnd={`url(#nm-${DOWN})`} />)}
    </svg>
  );
});
