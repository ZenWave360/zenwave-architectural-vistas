import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD, edgesOn, fit, isInSight, laneOf, lanesOf, lanesShown, layoutOf, neighbour, pathOf, reveal, routesOf, sectionsOf, shapeFor, zoomAt, type MapLayout } from '../src/layout.ts';
import type { Graph } from '../src/types.ts';
import { linksOf } from '../src/behind.ts';
import { CANCEL, graph, ORDER, PLACE } from './fixtures.ts';

const WIDE = 1.6;

/** The shop many times, with an arrow from each copy to the next. */
function many(times: number, sameActor: boolean): Graph {
  const shop = graph('shop');
  const copies = Array.from({ length: times }, (_, copy) => {
    const id = (text: string) => `${copy}:${text}`;
    return {
      screens: shop.screens.map((screen) => ({ ...screen, id: id(screen.id), actor: sameActor ? 'All' : id(screen.actor!), actions: screen.actions.map(id) })),
      actions: shop.actions.map((action) => ({ ...action, id: id(action.id), screen: id(action.screen) })),
      edges: [...shop.edges.map((edge) => ({ ...edge, from: id(edge.from), to: id(edge.to) })), ...(copy > 0 ? [{ from: `${copy - 1}:${PLACE}`, to: id('Buyer.MyOrders'), kind: 'success' as const, names: [] }] : [])],
    };
  });
  return { ...shop, screens: copies.flatMap((one) => one.screens), actions: copies.flatMap((one) => one.actions), edges: copies.flatMap((one) => one.edges) };
}

function assertApart({ boxes, bands }: MapLayout) {
  const all = [...boxes];
  all.forEach(([a, one], index) => all.slice(index + 1).forEach(([b, two]) => {
    assert.ok(one.x + one.w <= two.x || two.x + two.w <= one.x || one.y + one.h <= two.y || two.y + two.h <= one.y, `${a} over ${b}`);
  }));
  bands.slice(1).forEach((band, index) => assert.ok(bands[index]!.y + bands[index]!.h < band.y));
  for (const [id, box] of boxes) assert.ok(bands.some((band) => box.x >= band.x && box.x + box.w <= band.x + band.w && box.y >= band.y && box.y + box.h <= band.y + band.h), `${id} in a band`);
}

test('one band for each actor, a detail after its list, and the services in no journey at the end', () => {
  const sections = sectionsOf(graph('shop'));
  assert.deepEqual(sections.map(({ title, blocks }) => [title, blocks.map(({ card, forms }) => [card, ...forms])]), [
    ['Buyer', [['Buyer.Cart', PLACE], ['Buyer.MyOrders', CANCEL], [ORDER], ['Buyer.Thanks']]],
    ['Clerk', [['Clerk.Desk', 'Clerk.Desk/addNote'], ['Clerk.?Orders.OrderService.listOrders']]],
    ['In no journey', [['Orders.StockService']]],
  ]);
});

test('every card has its place, none over another, the same each time', () => {
  for (const one of [graph('shop'), graph('arcadia'), many(20, true), many(8, false)]) {
    const layout = layoutOf(one, WIDE);
    assert.ok([...layout.boxes.values()].every(({ w, h }) => w === CARD.w && h === CARD.h), 'one size');
    assert.equal(layout.boxes.size, one.screens.length + one.actions.length + one.unused.length);
    assertApart(layout);
    assert.deepEqual(layoutOf(structuredClone(one), WIDE), layout);
    // The forms are beside their screen.
    for (const action of one.actions) assert.equal(layout.boxes.get(action.id)!.column, layout.boxes.get(action.screen)!.column + 1);
  }
});

test('a map has about the shape of its window, also with an actor of more than a hundred screens', () => {
  for (const shape of [0.6, 1.25, 1.6]) {
    const { width, height } = layoutOf(many(20, true), shape);
    assert.ok(width / height > shape / 1.6 && width / height < shape * 1.6, `${shape}: ${width / height}`);
  }
  // A few shapes: a window a bit wider moves no card.
  assert.deepEqual([[1070, 860], [1090, 860], [400, 700], [2000, 300], [800, 0]].map(([w, h]) => shapeFor({ w: w!, h: h! })), [1.25, 1.25, 0.6, 1.6, 1.6]);
});

test('no arrow goes behind a card nor over another one', () => {
  for (const one of [graph('shop'), graph('arcadia'), many(6, true)]) {
    const layout = layoutOf(one, WIDE);
    const routes = routesOf(one.edges, layout);
    assert.equal(routes.length, one.edges.length);
    const runs: { x: number; from: number; to: number; edge: string }[] = [];
    for (const { edge, points } of routes) {
      points.slice(1).forEach(([x2, y2], index) => {
        const [x1, y1] = points[index]!;
        assert.ok(x1 === x2 || y1 === y2, 'straight');
        for (const [id, box] of layout.boxes) {
          const isBehind = Math.max(x1, x2) > box.x && Math.min(x1, x2) < box.x + box.w && Math.max(y1, y2) > box.y && Math.min(y1, y2) < box.y + box.h;
          assert.ok(!isBehind, `${edge.from} > ${edge.to} behind ${id}`);
        }
        if (x1 === x2 && Math.abs(y2 - y1) > 20) runs.push({ x: x1, from: Math.min(y1, y2), to: Math.max(y1, y2), edge: `${edge.kind} ${edge.from} ${edge.to}` });
      });
    }
    runs.forEach((a, index) => runs.slice(index + 1).forEach((b) => assert.ok(a.edge === b.edge || Math.abs(a.x - b.x) > 1 || a.to < b.from || b.to < a.from, `${a.edge} over ${b.edge}`)));
  }
});

test('the corners of an arrow are rounded, and its ends are where they were', () => {
  assert.equal(pathOf([[0, 0], [50, 0], [50, 100], [100, 100]], 10), 'M0 0L40 0Q50 0 50 10L50 90Q50 100 60 100L100 100');
  assert.equal(pathOf([[0, 0], [50, 0], [50, 0], [100, 0]]), 'M0 0L50 0L50 0L100 0');
});

test('the camera fits, zooms at a point and moves the least', () => {
  const view = { w: 1000, h: 600 };
  assert.deepEqual(fit({ width: 1936, height: 100 }, view), { k: 0.5, x: 16, y: 275 });
  assert.equal(fit({ width: 100, height: 100 }, view).k, 1, 'not larger than it is');
  const camera = zoomAt({ x: 10, y: 20, k: 1 }, { x: 110, y: 220 }, 2);
  assert.deepEqual(camera, { k: 2, x: -90, y: -180 });
  assert.equal(zoomAt(camera, { x: 0, y: 0 }, 100).k, 3);
  assert.deepEqual(reveal({ x: 0, y: 0, k: 1 }, { x: 900, y: 10, w: 200, h: 100 }, view), { k: 1, x: -116, y: 6 });
  assert.deepEqual(reveal({ x: 0, y: 0, k: 1 }, { x: 100, y: 100, w: 200, h: 100 }, view), { k: 1, x: 0, y: 0 });
  // Seen when a good part of it is, also when it is larger than the window.
  const sight = (x: number, k = 1) => isInSight({ x, y: 0, k }, { x: 0, y: 0, w: 300, h: 300 }, view);
  assert.deepEqual([sight(0), sight(-140), sight(-200), sight(980), sight(-2000, 10)], [true, true, false, false, true]);
});

test('the arrow keys go to the card beside', () => {
  const { boxes } = layoutOf(graph('shop'), WIDE);
  assert.equal(neighbour(boxes, 'Buyer.Cart', 'ArrowRight'), PLACE);
  assert.equal(neighbour(boxes, PLACE, 'ArrowLeft'), 'Buyer.Cart');
  assert.equal(neighbour(boxes, 'Buyer.Cart', 'ArrowLeft'), undefined);
  assert.ok(neighbour(boxes, 'Buyer.Cart', 'ArrowDown') !== undefined);
  // Every card can be reached.
  const reached = new Set(['Buyer.Cart']);
  for (const id of reached) for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) { const next = neighbour(boxes, id, key); if (next) reached.add(next); }
  assert.equal(reached.size, boxes.size);
});

test('each sequence is a row that starts at the left, with its title, and a screen is in all of its sequences', () => {
  const club = graph('club');
  const layout = layoutOf(club, WIDE);
  assert.deepEqual(layout.titles.map(({ title }) => title), ['Find a free slot', 'Book a slot', 'Cancel a booking', 'Close a court']);
  assert.ok(layout.titles.every(({ x, y }) => x === layout.titles[0]!.x && [...layout.boxes.values()].every((box) => box.y > y + 48 || box.y + box.h < y)), 'above its row and over no card');
  const rows = layout.channels.map((_, row) => [...layout.boxes].filter(([, box]) => box.row === row).map(([key, { column }]) => [column, key.replace(/.*\./, '')]));
  assert.deepEqual(rows, [
    [[0, 'Courts'], [1, 'FreeSlots']], [[0, 'FreeSlots@2'], [1, 'bookSlot'], [2, 'MyBookings']],
    [[0, 'MyBookings@2'], [1, 'cancelBooking'], [2, 'MyBookings@3']], [[0, 'AllCourts'], [1, 'closeCourt'], [2, 'AllCourts@2']],
  ]);
  assertApart(layout);
  const edges = edgesOn(club.edges, layout);
  assert.ok(edges.every(({ from, to }) => layout.boxes.get(from)!.row === layout.boxes.get(to)!.row && layout.boxes.get(from)!.column < layout.boxes.get(to)!.column), 'every arrow goes on in its sequence');
  assert.equal(routesOf(edges, layout).length, 7);
});

test('one actor is drawn, or all of them', () => {
  const lanes = lanesOf(graph('club'));
  const shown = (chosen?: string) => { const { chosen: key, open } = lanesShown(lanes, chosen); return [key, [...open]]; };
  assert.deepEqual([shown(), shown('gone')], Array(2).fill(['actor:Member', ['actor:Member']]));
  assert.deepEqual(shown('actor:Staff'), ['actor:Staff', ['actor:Staff']]);
  assert.deepEqual(shown('all'), ['all', ['actor:Member', 'actor:Staff']]);
});

test('the actors choose the lanes, and one alone has no choice', () => {
  const club = graph('club');
  assert.deepEqual(lanesOf(club).map(({ key, title, count }) => [key, title, count]), [['actor:Member', 'Member', 3], ['actor:Staff', 'Staff', 1]]);
  assert.deepEqual(layoutOf(club, WIDE, new Set(), new Set(['actor:Staff'])).bands.map(({ title }) => title), ['Staff']);
  assert.deepEqual([laneOf(club, 'Staff.AllCourts'), laneOf(club, 'Staff.AllCourts/Bookings.CourtService.closeCourt'), laneOf(club, 'command:Bookings.CourtService.closeCourt'), laneOf(club, 'nothing')], ['actor:Staff', 'actor:Staff', 'actor:Staff', undefined]);
  assert.deepEqual(lanesOf({ ...club, screens: club.screens.filter(({ actor }) => actor === 'Staff'), sequences: club.sequences.filter(({ actor }) => actor === 'Staff'), views: [], commands: [], events: [], flows: [] }), []);
  assert.deepEqual(lanesOf(graph('shop')), [], 'an older server says no sequences');
});

test('open, what is behind a screen is below it in each of its sequences, and its arrows stay in them', () => {
  const club = graph('club');
  const layout = layoutOf(club, WIDE, new Set(['actor:Member', 'actor:Staff']));
  const links = linksOf(club, [...layout.notes.values()]);
  assert.ok(links.length >= 3 && links.every(({ from, to }) => layout.notes.get(from)!.row === layout.notes.get(to)!.row && layout.notes.get(from)!.column < layout.notes.get(to)!.column), JSON.stringify(links));
  for (const { card, column, row } of layout.notes.values()) assert.deepEqual([layout.boxes.get(card!)!.column, layout.boxes.get(card!)!.row], [column, row]);
});
