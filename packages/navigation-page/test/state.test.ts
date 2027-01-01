import assert from 'node:assert/strict';
import test from 'node:test';
import { back, backTo, cancel, close, go, INITIAL, mark, open, receive, seeAll, through } from '../src/state.ts';
import { graph, PLACE } from './fixtures.ts';

const shop = graph('shop');
const start = receive(INITIAL, { revision: 1, title: 'Shop', graph: shop });
const without = (...ids: string[]) => ({ ...shop, screens: shop.screens.filter(({ id }) => !ids.includes(id)), actions: shop.actions.filter(({ id }) => !ids.includes(id)) });

test('a result on a screen goes where it leads, and Back to its form', () => {
  const page = through(open(start, 'Buyer.Cart'), PLACE, 'Buyer.Cart');
  assert.deepEqual(page.trail, ['Buyer.Cart', PLACE, 'Buyer.Cart']);
  assert.deepEqual(back(page).trail, ['Buyer.Cart', PLACE]);
  assert.deepEqual(through(open(start, PLACE), PLACE, 'Buyer.MyOrders').trail, [PLACE, 'Buyer.MyOrders'], 'from the form itself');
});

test('the host says once that it opens diagrams', () => {
  const able = receive(start, { revision: 2, canOpenDiagrams: true });
  assert.deepEqual([start, able, receive(able, { revision: 3 }), receive(able, { revision: 4, canOpenDiagrams: false })].map((page) => page.canOpenDiagrams), [false, true, true, false]);
});

test('a card opens, is walked, and Back takes it up until it closes', () => {
  assert.deepEqual([start.trail, start.marked], [[], undefined]);
  const page = go(go(open(start, 'Buyer.Cart'), PLACE), 'Buyer.MyOrders');
  assert.deepEqual([page.trail, page.marked], [['Buyer.Cart', PLACE, 'Buyer.MyOrders'], 'Buyer.MyOrders']);
  assert.equal(page.aim, start.aim, 'the map does not move');
  assert.deepEqual(back(page).trail, ['Buyer.Cart', PLACE]);
  assert.deepEqual([backTo(page, 0).trail, backTo(page, 0).marked], [['Buyer.Cart'], 'Buyer.Cart']);
  const closed = back(back(back(page)));
  assert.deepEqual([closed.trail, closed.marked], [[], 'Buyer.Cart']);
  assert.equal(back(closed), closed);
  assert.equal(go(page, 'gone'), page);
  assert.equal(open(start, 'gone'), start);
  assert.deepEqual(go(page, 'Buyer.MyOrders').trail, page.trail);
});

test('closing marks the last card, for the map and the keyboard, and opening again is another walk', () => {
  const closed = close(go(open(start, 'Buyer.Cart'), PLACE));
  assert.deepEqual([closed.trail, closed.marked, closed.aim, closed.followed], [[], PLACE, start.aim + 1, start.aim + 1]);
  assert.equal(close(closed), closed);
  assert.deepEqual(open(closed, 'Buyer.Cart').trail, ['Buyer.Cart']);
  const all = seeAll(closed);
  assert.deepEqual([all.marked, all.aim], [undefined, closed.aim + 1]);
});

test('cancel goes back to the screen of the form', () => {
  assert.deepEqual(cancel(go(open(start, 'Buyer.Cart'), PLACE), PLACE, 'Buyer.Cart').trail, ['Buyer.Cart']);
  assert.deepEqual(cancel(open(start, PLACE), PLACE, 'Buyer.Cart').trail, [PLACE, 'Buyer.Cart']);
});

test('a new state keeps the overlay open when its card is there, and else goes to the one before', () => {
  const page = go(go(open(start, 'Buyer.Cart'), PLACE), 'Buyer.MyOrders');
  const next = receive(page, { revision: 2, graph: { ...shop } });
  assert.deepEqual([next.trail === page.trail, next.aim, next.title], [true, page.aim, 'Shop']);
  const seen = (graph: typeof shop, from = page) => { const { trail, marked, aim } = receive(from, { revision: 2, graph }); return [trail, marked, aim - from.aim]; };
  assert.deepEqual(seen(without(PLACE)), [['Buyer.Cart', 'Buyer.MyOrders'], 'Buyer.MyOrders', 0]);
  assert.deepEqual(seen(without('Buyer.MyOrders')), [['Buyer.Cart', PLACE], PLACE, 0]);
  assert.deepEqual(seen(without('Buyer.MyOrders', PLACE, 'Buyer.Cart')), [[], undefined, 0], 'none is left: it closes');
  assert.deepEqual(seen(without(PLACE), go(go(open(start, 'Buyer.Cart'), PLACE), 'Buyer.Cart')), [['Buyer.Cart'], 'Buyer.Cart', 0]);
  // With the overlay closed, the mark stays while its card does.
  assert.deepEqual(seen({ ...shop }, close(page)), [[], 'Buyer.MyOrders', 0]);
  assert.deepEqual(seen(without('Buyer.MyOrders'), close(page)), [[], undefined, 0]);
});

test('an older state is dropped, and an error stays until a newer one', () => {
  const failed = { ...start, error: 'No server' };
  assert.equal(receive(failed, { revision: 0 }), failed);
  assert.equal(receive(failed, { revision: 1 }).error, 'No server');
  assert.equal(receive(failed, { revision: 2 }).error, undefined);
});

test('focus marks its card when it changes, and not each time', () => {
  const first = receive(INITIAL, { revision: 1, graph: shop, focus: PLACE });
  assert.deepEqual([first.marked, first.trail, first.aim], [PLACE, [], 1]);
  assert.notEqual(first.followed, first.aim, 'it does not take the keyboard');
  const away = seeAll(first);
  assert.equal(receive(away, { revision: 2, graph: shop, focus: PLACE }).marked, undefined);
  assert.equal(receive(away, { revision: 2, graph: shop }).marked, undefined);
  assert.equal(receive(away, { revision: 2, graph: shop, focus: 'Buyer.Cart' }).marked, 'Buyer.Cart');
  assert.equal(receive(receive(away, { revision: 2, focus: null }), { revision: 3, focus: PLACE }).marked, PLACE);
  assert.equal(receive(away, { revision: 2, focus: 'gone' }).marked, undefined);
  assert.equal(mark(start, 'gone'), start);
});

test('focus shows its card in the overlay when it is open', () => {
  const page = receive(open(start, 'Buyer.Cart'), { revision: 2, focus: PLACE });
  assert.deepEqual([page.trail, page.marked, page.aim], [['Buyer.Cart', PLACE], PLACE, start.aim]);
  // The one in it vanished in the same state.
  assert.deepEqual(receive(open(start, 'Buyer.Cart'), { revision: 2, graph: without('Buyer.Cart'), focus: PLACE }).trail, []);
});

test('a focus that is not in the graph yet waits for it', () => {
  const early = receive(receive(INITIAL, { revision: 1, focus: PLACE }), { revision: 2, graph: without(PLACE), focus: PLACE });
  assert.equal(early.marked, undefined);
  for (const focus of [PLACE, undefined]) {
    const there = receive(early, { revision: 3, graph: shop, focus });
    assert.equal(there.marked, PLACE);
    assert.equal(receive(seeAll(there), { revision: 4, graph: shop, focus }).marked, undefined, 'only once');
  }
  assert.equal(receive(receive(early, { revision: 3, focus: null }), { revision: 4, graph: shop }).marked, undefined, 'not wanted any more');
  // It was there, and vanished for a while.
  const first = receive(INITIAL, { revision: 1, graph: shop, focus: PLACE });
  const gone = receive(first, { revision: 2, graph: without(PLACE), focus: PLACE });
  assert.equal(receive(gone, { revision: 3, graph: shop, focus: PLACE }).marked, undefined);
});
