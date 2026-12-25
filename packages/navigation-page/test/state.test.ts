import assert from 'node:assert/strict';
import test from 'node:test';
import { back, backTo, cancel, go, INITIAL, inView, receive, seeAll } from '../src/state.ts';
import { graph, PLACE } from './fixtures.ts';

const shop = graph('shop');
const start = receive(INITIAL, { revision: 1, title: 'Shop', graph: shop });
const without = (...ids: string[]) => ({ ...shop, screens: shop.screens.filter(({ id }) => !ids.includes(id)), actions: shop.actions.filter(({ id }) => !ids.includes(id)) });

test('walking leaves a trail, and going back takes it up', () => {
  assert.equal(inView(start), undefined);
  let page = go(go(start, 'Buyer.Cart'), PLACE);
  page = go(page, 'Buyer.MyOrders', PLACE);
  assert.deepEqual(page.trail, ['Buyer.Cart', PLACE, 'Buyer.MyOrders']);
  assert.equal(inView(back(page)), PLACE);
  assert.deepEqual(backTo(page, 0).trail, ['Buyer.Cart']);
  assert.deepEqual(seeAll(page).trail, []);
  assert.deepEqual(back(back(back(back(page)))).trail, []);
  assert.equal(go(page, 'gone'), page);
  // The same card again only moves the camera.
  assert.deepEqual([go(page, 'Buyer.MyOrders').trail, go(page, 'Buyer.MyOrders').aim], [page.trail, page.aim + 1]);
  // A button of a card that is not the one in view: that card was walked too.
  assert.deepEqual(go(page, PLACE, 'Buyer.Cart').trail, ['Buyer.Cart', PLACE, 'Buyer.MyOrders', 'Buyer.Cart', PLACE]);
});

test('cancel goes back to the screen of the form', () => {
  const page = go(go(start, 'Buyer.Cart'), PLACE);
  assert.deepEqual(cancel(page, PLACE, 'Buyer.Cart').trail, ['Buyer.Cart']);
  assert.deepEqual(cancel(go(start, PLACE), PLACE, 'Buyer.Cart').trail, [PLACE, 'Buyer.Cart']);
});

test('a new state keeps the card and the trail, and moves nothing', () => {
  const page = go(go(go(start, 'Buyer.Cart'), PLACE), 'Buyer.MyOrders');
  const next = receive(page, { revision: 2, graph: { ...shop } });
  assert.deepEqual([next.trail, next.aim, next.title], [page.trail, page.aim, 'Shop']);
  // What vanished drops out of the trail.
  const less = receive(page, { revision: 2, graph: without(PLACE) });
  assert.deepEqual([less.trail, less.aim], [['Buyer.Cart', 'Buyer.MyOrders'], page.aim]);
  // The card in view vanished: the one before it.
  const gone = receive(page, { revision: 2, graph: without('Buyer.MyOrders') });
  assert.deepEqual([gone.trail, gone.aim], [['Buyer.Cart', PLACE], page.aim + 1]);
  const around = go(go(go(start, 'Buyer.Cart'), PLACE), 'Buyer.Cart');
  assert.deepEqual(receive(around, { revision: 2, graph: without(PLACE) }).trail, ['Buyer.Cart']);
});

test('an older state is dropped, and an error stays until a newer one', () => {
  const failed = { ...start, error: 'No server' };
  assert.equal(receive(failed, { revision: 0 }), failed);
  assert.equal(receive(failed, { revision: 1 }).error, 'No server');
  assert.equal(receive(failed, { revision: 2 }).error, undefined);
});

test('focus goes to its card when it changes, and not each time', () => {
  const first = receive(INITIAL, { revision: 1, graph: shop, focus: PLACE });
  assert.equal(inView(first), PLACE);
  const away = seeAll(first);
  assert.equal(inView(receive(away, { revision: 2, graph: shop, focus: PLACE })), undefined);
  assert.equal(inView(receive(away, { revision: 2, graph: shop })), undefined);
  assert.equal(inView(receive(away, { revision: 2, graph: shop, focus: 'Buyer.Cart' })), 'Buyer.Cart');
  assert.equal(inView(receive(receive(away, { revision: 2, focus: null }), { revision: 3, focus: PLACE })), PLACE);
  assert.equal(inView(receive(away, { revision: 2, focus: 'gone' })), undefined);
});

test('a focus that is not in the graph yet waits for it', () => {
  const early = receive(receive(INITIAL, { revision: 1, focus: PLACE }), { revision: 2, graph: without(PLACE), focus: PLACE });
  assert.equal(inView(early), undefined);
  for (const focus of [PLACE, undefined]) {
    const there = receive(early, { revision: 3, graph: shop, focus });
    assert.equal(inView(there), PLACE);
    assert.equal(inView(receive(seeAll(there), { revision: 4, graph: shop, focus })), undefined, 'only once');
  }
  assert.equal(inView(receive(receive(early, { revision: 3, focus: null }), { revision: 4, graph: shop })), undefined, 'not wanted any more');
  // It was there, and vanished for a while.
  const first = receive(INITIAL, { revision: 1, graph: shop, focus: PLACE });
  const gone = receive(first, { revision: 2, graph: without(PLACE), focus: PLACE });
  assert.equal(inView(receive(gone, { revision: 3, graph: shop, focus: PLACE })), undefined);
});
