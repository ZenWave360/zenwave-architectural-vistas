import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCheck, applyFull, applyMove, find, markOf, moveBeside, rowsOf, shown, toItems, eventModelOf } from '../src/tree.ts';
import type { DossierNode } from '../src/types.ts';
import { all, fixture, node, raw } from './fixtures.ts';

const ids = (nodes: readonly { id: string }[]) => nodes.map((one) => one.id);
const orders = 'arcadia-editions-modulith-api/orders-checkout-domain-model.zdl';

const small = () => [
  node('p', { kind: 'PART', children: [node('a', { kind: 'FLOW', children: [node('a1'), node('a2', { checked: false })] }), node('b'), node('c', { kind: 'FLOW', checked: false, children: [node('c1', { checked: false })] })] }),
  node('q', { kind: 'PART' }),
];

test('a mark says what is in the document: mixed when something inside is not, off whatever is inside', () => {
  const [p, q] = small();
  assert.equal(markOf(p!), 'mixed');
  assert.equal(markOf(p!.children[1]!), 'on');
  assert.equal(markOf(node('x', { checked: false, children: [node('y')] })), 'off');
  assert.equal(markOf(q!), 'on');
  assert.equal(markOf(node('x', { children: [node('gone', { kind: 'MISSING', checked: false })] })), 'on', 'a missing element leaves nothing out');
});

test('checking checks what is above, and what is inside when nothing there is checked', () => {
  const parts = applyCheck(small(), 'c', true);
  assert.equal(find(parts, 'c')!.checked, true);
  assert.equal(find(parts, 'c1')!.checked, true);
  assert.equal(find(applyCheck(small(), 'c1', true), 'c')!.checked, true);
  assert.equal(find(applyCheck(small(), 'a', true), 'a2')!.checked, false, 'a choice made inside stays');
});

test('unchecking keeps what is inside, for when it is checked again', () => {
  const parts = applyCheck(small(), 'a', false);
  assert.equal(find(parts, 'a1')!.checked, true);
  assert.deepEqual(ids(shown(parts)[0]!.children), ['b']);
  assert.deepEqual(ids(shown(applyCheck(parts, 'a', true))[0]!.children), ['a', 'b']);
});

test('full checks everything of a blueprint, and leaves it checked when it is turned off', () => {
  const on = applyFull(small(), 'c', true);
  assert.equal(find(on, 'c')!.full, true);
  assert.equal(find(on, 'c1')!.checked, true);
  const off = applyFull(on, 'c', false);
  assert.equal(find(off, 'c')!.full, false);
  assert.equal(find(off, 'c1')!.checked, true);
});

test('an element moves among its siblings only, and the ends are the ends', () => {
  const parts = small();
  assert.deepEqual(ids(applyMove(parts, 'c', 0)[0]!.children), ['c', 'a', 'b']);
  assert.deepEqual(ids(applyMove(parts, 'a', 9)[0]!.children), ['b', 'c', 'a']);
  assert.deepEqual(ids(applyMove(parts, 'q', 0)), ['q', 'p']);
  assert.equal(applyMove(parts, 'b', 1), parts, 'where it is: nothing changes');
  assert.equal(applyMove(parts, 'nobody', 1), parts);
  assert.deepEqual(ids(parts[0]!.children), ['a', 'b', 'c'], 'the tree given is not touched');
});

test('an element goes beside the ones it was put beside, wherever they are now', () => {
  const move = (after?: string, before?: string) => ids(moveBeside(small(), { id: 'a', after, before })[0]!.children).join('');
  assert.equal(move('b', 'c'), 'bac');
  assert.equal(move('c', undefined), 'bca');
  assert.equal(move('gone', 'c'), 'bac', 'the one after is enough');
  assert.equal(move(undefined, 'gone'), 'abc', 'the first place');
  assert.equal(move('gone', 'gone too'), 'abc', 'nothing to go beside: it stays');
  const parts = small();
  assert.equal(moveBeside(parts, { id: 'a', after: undefined, before: 'b' }), parts);
  assert.equal(moveBeside(parts, { id: 'nobody', after: 'b', before: undefined }), parts);
});

test('the items of an outline are the ones dsl-docs saves for it', () => {
  for (const name of ['arcadia-architects', 'arcadia-stakeholders', 'arcadia-everything', 'shop']) {
    const state = fixture(name);
    assert.deepEqual(toItems(state.outline.parts, null), raw(name).selection.items, name);
    assert.deepEqual(toItems(state.outline.parts, state.selection.items), raw(name).selection.items, name);
  }
});

test('the new elements that nobody moved stay new: they are not in the items', () => {
  const state = fixture('arcadia-changed');
  assert.deepEqual(toItems(state.outline.parts, state.selection.items), raw('arcadia-changed').selection.items);
  const blueprints = find(state.outline.parts, 'blueprints')!.children;
  const fresh = blueprints.findIndex((one) => one.new);
  assert.equal(fresh, blueprints.length - 1);
  const moved = toItems(applyMove(state.outline.parts, blueprints[fresh]!.id, 0), state.selection.items);
  assert.doesNotMatch(JSON.stringify(moved.find((item) => item.id === 'blueprints')!.items![0]!).split('"items"')[0]!, /"new"/);
  assert.equal(moved.find((item) => item.id === 'blueprints')!.items![0]!.id, blueprints[fresh]!.id, 'one that was moved has a place, so it is known');
});

test('items keep the fields the page does not know, of the saved item and of a node that was not saved', () => {
  const parts = [node('p', { kind: 'PART', children: [node('a', { byHand: true }), node('b', { byHand: true })] })];
  const saved = [{ id: 'p', checked: true, note: { deep: [1] }, items: [{ id: 'a', checked: false, setByHand: true }] }];
  assert.deepEqual(toItems(parts, saved), [{ id: 'p', checked: true, note: { deep: [1] }, items: [{ id: 'a', checked: true, setByHand: true, byHand: true }, { id: 'b', checked: true, byHand: true }] }]);
});

test('the marks of dsl-docs go with their element, and a new one says that it is', () => {
  const parts = [node('p', { kind: 'PART', children: [node('a', { new: true, stale: true }), node('b'), node('c')] })];
  assert.deepEqual(toItems(parts, [{ id: 'p', checked: true, items: [{ id: 'b', checked: true }] }])[0]!.items, [{ id: 'a', checked: true, stale: true, new: true }, { id: 'b', checked: true }, { id: 'c', checked: true }]);
  const checked = applyCheck(parts, 'a', false);
  assert.deepEqual(toItems(checked, null)[0]!.items![0], { id: 'a', checked: false, stale: true });
  assert.deepEqual(toItems([node('p', { change: 'CHANGED' })], null), [{ id: 'p', checked: true }], 'what changed since a version is not of the selection');
});

test('checking says that what is above and inside was seen', () => {
  const parts = [node('p', { kind: 'PART', new: true, children: [node('a', { new: true, checked: false, children: [node('a1', { new: true, checked: false })] }), node('b', { new: true })] })];
  const news = (nodes: DossierNode[]) => all(nodes).filter((one) => one.new).map((one) => one.id).join(' ');
  assert.equal(news(applyCheck(parts, 'a', true)), 'b');
  assert.equal(news(applyCheck(parts, 'a', false)), 'p b');
});

test('a missing element keeps its place in the items', () => {
  const state = fixture('arcadia-changed');
  const missing = all(state.outline.parts).filter((one) => one.kind === 'MISSING');
  assert.ok(missing.length > 0);
  const items = JSON.stringify(toItems(state.outline.parts, state.selection.items));
  for (const one of missing) assert.ok(items.includes(JSON.stringify(one.id)));
});

test('rows: what is open, with its level and its place', () => {
  const parts = small();
  assert.deepEqual(rowsOf(parts, { expanded: new Set() }).map((row) => row.node.id), ['p', 'q']);
  const rows = rowsOf(parts, { expanded: new Set(['p', 'c']) });
  assert.deepEqual(rows.map((row) => [row.node.id, row.level, row.position, row.size, row.parentId, row.hidden]), [
    ['p', 1, 1, 2, undefined, false], ['a', 2, 1, 3, 'p', false], ['b', 2, 2, 3, 'p', false], ['c', 2, 3, 3, 'p', false], ['c1', 3, 1, 1, 'c', true], ['q', 1, 2, 2, undefined, false],
  ]);
});

test('the filter shows the matches with what is above them, without case and accents', () => {
  const parts = [node('p', { kind: 'PART', title: 'Part', children: [node('a', { title: 'Group', children: [node('d', { title: 'Dirección de envío' })] }), node('b', { title: 'Other' })] })];
  const rows = rowsOf(parts, { expanded: new Set(), filter: ' DIRECCION ' });
  assert.deepEqual(rows.map((row) => [row.node.id, row.matches]), [['p', false], ['a', false], ['d', true]]);
  assert.deepEqual(rowsOf(parts, { expanded: new Set(), filter: 'group' }).map((row) => [row.node.id, row.expanded]), [['p', true], ['a', false]]);
  assert.deepEqual(rowsOf(parts, { expanded: new Set(), filter: 'zzz' }), []);
  const changed = fixture('arcadia-changed').outline.parts;
  const fresh = rowsOf(changed, { expanded: new Set(), only: 'new' });
  assert.deepEqual(new Set(fresh.filter((row) => row.matches).map((row) => row.node.id)), new Set(all(changed).filter((one) => one.new).map((one) => one.id)));
});

test('a use case marks what it uses, and what is closed around it (dos-r16)', () => {
  const { parts } = fixture('arcadia-architects').outline;
  const useCase = 'arcadia-editions-architecture/use-cases/place-an-order.md';
  const open = rowsOf(parts, { expanded: new Set(['blueprints', orders, `${orders}#commands`]), useCase });
  const row = (id: string) => open.find((one) => one.node.id === id)!;
  assert.equal(row(`${orders}#commands.OrdersCheckoutService.startOrderCheckout`).used, true);
  assert.equal(row(`${orders}#commands.OrdersCheckoutService.getOrder`).used, false);
  assert.equal(row(`${orders}#events`).usedInside, true, 'closed, with events of it');
  assert.equal(row(`${orders}#commands`).usedInside, false, 'open: the commands themselves say it');
});

test('only what changed since a version, with what is above it', () => {
  const { outline, document } = fixture('shop-since');
  const changes = Object.fromEntries(all(outline.parts).filter((one) => one.change).map((one) => [one.id, one.change]));
  assert.equal(changes['shop.zdl#entities.Note'], 'NEW');
  assert.equal(changes['shop.zdl#aggregates.Order'], 'CHANGED');
  assert.equal(changes['shop.zfl#BuyAgainFlow'], 'NEW');
  const rows = rowsOf(outline.parts, { expanded: new Set(), only: 'changes' });
  assert.deepEqual(new Set(rows.filter((row) => row.matches).map((row) => row.node.id)), new Set(Object.keys(changes)));
  assert.match(document.content, /## Changes since `v1\.0`/);
  assert.doesNotMatch(JSON.stringify(toItems(outline.parts, null)), /"change"/);
});

test('a use case is there without its diagrams, and an event model says its file and its heading', () => {
  const { parts } = fixture('bookings').outline;
  const diagram = 'use-cases/Book.md#eventModel:em/citizen.md#book-a-slot';
  assert.equal(eventModelOf(diagram), 'em/citizen.md#book-a-slot');
  assert.equal(eventModelOf('use-cases/Book.md'), undefined);
  const without = applyCheck(applyCheck(parts, diagram, false), 'use-cases/Book.md', false);
  assert.equal(find(without, 'use-cases/Book.md')!.checked, false);
  assert.equal(find(applyCheck(without, diagram, true), 'use-cases/Book.md')!.checked, true);
});

test('an aggregate and a command are checked without their diagrams, and are there without them (dos-r29)', () => {
  const states = node('a#states', { kind: 'BLOCK', checked: false });
  const parts = [node('p', { kind: 'PART', checked: false, children: [node('a', { kind: 'AGGREGATE', checked: false, children: [states] })] })];
  const [part] = applyCheck(parts, 'a', true);
  assert.deepEqual([part!.checked, part!.children[0]!.checked, part!.children[0]!.children[0]!.checked], [true, true, false]);
  assert.equal(applyCheck(applyCheck([part!], 'p', false), 'p', true)[0]!.children[0]!.children[0]!.checked, false);
});
