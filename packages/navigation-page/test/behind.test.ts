import assert from 'node:assert/strict';
import test from 'node:test';
import { cardAbove, columnsBelow, hasBehind, idOf, linksOf, noteOf } from '../src/behind.ts';
import { dropsOf, layoutOf, NOTE, routesOf, sectionsOf } from '../src/layout.ts';
import { readGraph } from '../src/read.ts';
import { CANCEL, graph, json, PLACE } from './fixtures.ts';

const lanes = graph('lanes');
const ALL = new Set([...sectionsOf(lanes).map(({ key }) => key), 'loose']);
const O = 'Orders.OrderService';

test('below a form go its command and the events after it, and below a screen its read models', () => {
  const { below, loose } = columnsBelow(lanes);
  const ids = (card: string) => { const { upper, lower } = below.get(card)!; return [upper, lower].map((notes) => notes.map(({ id }) => id)); };
  assert.deepEqual(ids(PLACE), [[`command:${O}.placeOrder`], ['event:Orders.OrderPlaced', 'command:Orders.StockService.reserveStock', 'event:Orders.StockReserved']], 'with what the event sets off by itself');
  assert.deepEqual(below.get(PLACE)!.lower.map(({ depth, follows }) => [depth, follows]), [[0, false], [1, true], [1, true]]);
  assert.deepEqual(ids(CANCEL), [[`command:${O}.cancelOrder`], ['event:Orders.OrderCancelled']]);
  assert.deepEqual(ids('Buyer.Cart'), [[`view:${O}.getCart`], ['event:Catalog.PriceChanged']], 'an event from outside is below what it feeds');
  assert.equal(below.has('Clerk.Desk/addNote'), false, 'no ZDL and no command');
  assert.deepEqual(loose.map(({ upper, lower }) => [...upper, ...lower].map(({ id }) => id)), [['command:Payments.PaymentService.refund', 'event:Payments.PaymentRefunded']]);
});

test('a read model has its arrow from the command or from the event, as the event model says', () => {
  const { notes } = layoutOf(lanes, 1.6, ALL);
  assert.deepEqual(linksOf(lanes, [...notes.values()]).map(({ kind, from, to }) => [kind, from, to]), [
    ['shows', `command:${O}.placeOrder@${PLACE}`, `view:${O}.listOrders@Buyer.MyOrders`],
    ['updates', `event:Orders.OrderCancelled@${CANCEL}`, `view:${O}.listOrders@Buyer.MyOrders`],
    ['updates', 'event:Catalog.PriceChanged@Buyer.Cart', `view:${O}.getCart@Buyer.Cart`],
  ]);
});

test('closed, the map is the one without anything behind; open, a lane grows and nothing is over another', () => {
  const plain = layoutOf(graph('shop'), 1.6);
  const closed = layoutOf(lanes, 1.6);
  assert.deepEqual([closed.boxes, closed.notes.size], [plain.boxes, 0]);
  assert.deepEqual(closed.bands.map(({ title, isOpen }) => [title, isOpen]), [['Buyer', false], ['Clerk', false], ['In no journey', undefined], ['By itself', false]]);
  assert.ok(plain.bands.every(({ isOpen }) => isOpen === undefined), 'an older server has no button');

  const one = layoutOf(lanes, 1.6, new Set(['actor:Buyer']));
  assert.deepEqual(one.bands.map(({ isOpen }) => isOpen), [true, false, undefined, false]);
  assert.ok([...one.notes.values()].every(({ card }) => card?.startsWith('Buyer.')));

  for (const [graphOf, open] of [[lanes, ALL], [graph('arcadia'), new Set(sectionsOf(graph('arcadia')).map(({ key }) => key))]] as const) {
    for (const shape of [0.6, 1.6]) {
      const { boxes, notes, bands } = layoutOf(graphOf, shape, open);
      const all = [...boxes, ...notes];
      all.forEach(([a, x], index) => all.slice(index + 1).forEach(([b, y]) => assert.ok(x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y, `${a} over ${b}`)));
      for (const [key, box] of notes) {
        assert.equal(box.h, NOTE.h);
        assert.ok(bands.some((band) => box.y >= band.y && box.y + box.h <= band.y + band.h && box.x + box.w <= band.x + band.w), `${key} in a band`);
        if (box.card) assert.equal(box.column, boxes.get(box.card)!.column, 'in the column of its card');
      }
    }
  }
});

test('the arrows go out of one thing and into the other', () => {
  const layout = layoutOf(lanes, 1.6, ALL);
  const drops = dropsOf(layout);
  assert.deepEqual(drops.filter(({ from, to }) => [from, to].some((id) => id.includes(PLACE))).map(({ from, to }) => [from, to].map((id) => id.split('@')[0])), [
    [PLACE, `command:${O}.placeOrder`], [`command:${O}.placeOrder`, 'event:Orders.OrderPlaced'],
    ['event:Orders.OrderPlaced', 'command:Orders.StockService.reserveStock'], ['command:Orders.StockService.reserveStock', 'event:Orders.StockReserved'],
  ]);
  assert.ok(drops.some(({ from, to }) => from === `view:${O}.getCart@Buyer.Cart` && to === 'Buyer.Cart'), 'a read model goes up to its screen');
  const all = new Map([...layout.boxes, ...layout.notes]);
  const touches = (id: string, [x, y]: [number, number]) => { const box = all.get(id)!; return x >= box.x - 1 && x <= box.x + box.w + 1 && y >= box.y - 1 && y <= box.y + box.h + 1; };
  for (const { from, to, points } of drops) assert.ok(touches(from, points[0]!) && touches(to, points.at(-1)!), `${from} ${to}`);
  const links = linksOf(lanes, [...layout.notes.values()]);
  const routes = routesOf(lanes.edges, layout, links);
  assert.equal(routes.length, lanes.edges.length + links.length);
  for (const { edge, points } of routes) assert.ok(touches(edge.from, points[0]!) && touches(edge.to, points.at(-1)!), `${edge.kind} ${edge.from} ${edge.to}`);
});

test('what is behind a card is found by its id, and has a card above it when it has one', () => {
  assert.deepEqual(noteOf(idOf('command', `${O}.placeOrder`)), { kind: 'command', id: `${O}.placeOrder` });
  assert.equal(noteOf(PLACE), undefined);
  assert.equal(cardAbove(lanes, `command:${O}.placeOrder`), PLACE);
  assert.equal(cardAbove(lanes, `view:${O}.getCart`), 'Buyer.Cart');
  assert.equal(cardAbove(lanes, 'command:Payments.PaymentService.refund'), undefined);
});

test('what is not known of the lanes is left out, and an older server has none', () => {
  assert.deepEqual([hasBehind(graph('shop')), hasBehind(lanes)], [false, true]);
  const own = json('lanes');
  own.flows.push({ from: 'x', to: 'y', kind: 'dances' }, { from: 'Nobody.nothing', to: 'Orders.OrderPlaced', kind: 'publishes' });
  own.events[0].reactions.push({ kind: 'when' }, null);
  const read = readGraph(own);
  assert.equal(read.flows.some(({ kind }) => String(kind) === 'dances'), false);
  assert.equal(read.events[0]!.reactions.length, 4);
  layoutOf(read, 1.6, ALL);
});

test('what a command returns, and no screen has, is at the end of its column', () => {
  const own = json('lanes');
  own.views.push({ ...own.views[0], id: 'Orders.Receipt', name: 'Receipt' });
  own.flows.push({ from: `${O}.cancelOrder`, to: 'Orders.Receipt', kind: 'shows' });
  const read = readGraph(own);
  assert.deepEqual(columnsBelow(read).below.get(CANCEL)!.lower.map(({ id }) => id), ['event:Orders.OrderCancelled', 'view:Orders.Receipt']);
  const { notes } = layoutOf(read, 1.6, ALL);
  assert.ok(linksOf(read, [...notes.values()]).some(({ from, to }) => from === `command:${O}.cancelOrder@${CANCEL}` && to === `view:Orders.Receipt@${CANCEL}`));
  assert.equal(cardAbove(read, 'view:Orders.Receipt'), CANCEL);
});
