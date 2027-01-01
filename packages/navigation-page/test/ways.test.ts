import assert from 'node:assert/strict';
import test from 'node:test';
import { MOST_WAYS, waysOf, waysShown, type Way } from '../src/ways.ts';
import { graph, PLACE } from './fixtures.ts';

test('a card has a button for each card that follows, and says by what', () => {
  const ways = waysOf(graph('shop'));
  assert.deepEqual(ways.get('Buyer.Cart')!.map(({ title, how, kind }) => [title, how, kind]), [['Place order', 'Place order', 'action']]);
  // What stays on the form or leads to no screen has none.
  assert.deepEqual(ways.get(PLACE)!.map(({ title, how, kind }) => [title, how, kind]), [['My orders', 'Order placed → My orders', 'success'], ['Cart', 'Out of stock → Cart', 'failure']]);
  // First the links, whatever the order of the graph.
  assert.deepEqual(ways.get('Buyer.MyOrders')!.map(({ how }) => how), ['Go on → Thanks', 'getOrder → Order', 'Cancel order']);
  assert.deepEqual(['Clerk.Desk/addNote', PLACE].map((id) => ways.get(id)!.map(({ mark }) => mark)), [['•'], ['✓', '✕']], 'of one in no ZDL nobody said whether it is good');
  assert.equal(ways.get('Orders.StockService'), undefined);
});

test('the ones that do not fit are one button that says how many', () => {
  const ways = (count: number) => Array.from({ length: count }, (_, index): Way => ({ to: `${index}`, kind: 'action', title: `${index}`, how: `${index}` }));
  assert.deepEqual([0, MOST_WAYS, MOST_WAYS + 1, 9].map((count) => { const { shown, more } = waysShown(ways(count)); return [shown.length, more]; }), [[0, 0], [4, 0], [3, 2], [3, 6]]);
});
