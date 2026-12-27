import assert from 'node:assert/strict';
import test from 'node:test';
import { readError, readGraph, readState } from '../src/read.ts';
import { fittingName, cardOf, hintOf, placeName, shownFields } from '../src/words.ts';
import { graph, json, PLACE } from './fixtures.ts';

test('a graph of dsl-kotlin is read whole', () => {
  for (const name of ['arcadia', 'shop']) {
    const [raw, read] = [json(name), graph(name)];
    for (const key of ['screens', 'actions', 'views', 'edges', 'unused', 'findings', 'files'] as const) assert.equal(read[key].length, raw[key].length, `${name} ${key}`);
    assert.deepEqual(read.screens.map((screen) => screen.actions), raw.screens.map((screen: { actions: string[] }) => screen.actions));
  }
  const place = graph('shop').actions.find((action) => action.id === PLACE)!;
  assert.deepEqual(place.input.map((field) => field.origin), ['shown', 'typed', 'missing', 'typed', 'typed']);
  assert.deepEqual(place.zdl, { file: 'models/orders.zdl', line: 40, column: 5 });
});

test('what is not known is ignored, and what is related to nothing is left out', () => {
  const read = readGraph({
    future: 1,
    screens: [{ id: 'A.B', origin: 'dream', colour: 'red', views: ['none', 7], actions: ['none'] }, { id: 'A.B', title: 'Twice' }, { title: 'without an id' }, null, 'x'],
    actions: [{ id: 'a', screen: 'gone' }, { id: 'b', screen: 'A.B', input: [{ name: 'x', origin: 'guessed' }, {}], results: [{ name: 'E', kind: 'timeout' }] }],
    edges: [{ from: 'A.B', to: 'gone', kind: 'next' }, { from: 'A.B', to: 'b', kind: 'teleport' }, { from: 'A.B', to: 'b', kind: 'action' }],
    findings: [{ message: 'hm', severity: 'fatal' }, { severity: 'error' }],
  });
  assert.deepEqual(read.screens.map(({ id, title, origin, views, actions }) => ({ id, title, origin, views, actions })), [{ id: 'A.B', title: 'Twice', origin: 'model', views: [], actions: ['b'] }]);
  assert.deepEqual(read.actions[0]!.input.map((field) => [field.title, field.origin]), [['x', undefined]]);
  assert.deepEqual(read.edges.map((edge) => edge.kind), ['action']);
  assert.deepEqual(read.findings.map((finding) => [finding.message, finding.place]), [['hm', undefined]]);
  assert.deepEqual([read.views, read.unused, read.files], [[], [], []]);
});

test('who says the fields, the fields of a list, and the place and the text of a correction', () => {
  const clinic = graph('clinic');
  assert.deepEqual([...clinic.views, ...clinic.actions].map((one) => one.fieldsFrom), ['model', null, 'model', 'model', null]);
  assert.deepEqual(clinic.views[0]!.output.map((field) => [field.name, field.fields.length]), [['total', 0], ['visits', 5], ['holidays', 0]]);
  const zdl = { file: 'a.zdl', line: 3, column: 1 };
  const inner = { name: 'b', isList: true, fields: [{ name: 'c' }] };
  const read = readGraph({
    views: [{ id: 'v', fieldsFrom: 'dream', output: [{ name: 'a', isList: true, fields: [inner, {}, null] }, { name: 'x', fields: 'none' }] }],
    findings: [
      { message: 'one', zdl, fix: { title: 'Write it', file: 'a.zdl', edits: [{ line: 3, newText: '@ui\n' }, { newText: '' }, null, { newText: 7 }] } },
      { message: 'two', zdl: null, fix: null }, { message: 'three', zdl: { line: 1 }, fix: 'x' }, { message: 'four', fix: {} },
    ],
  });
  assert.equal(read.views[0]!.fieldsFrom, undefined);
  // One level deep.
  assert.deepEqual(read.views[0]!.output.map((field) => field.fields.map((one) => [one.name, one.fields])), [[['b', []]], []]);
  assert.deepEqual(read.findings.map((finding) => [finding.zdl, finding.fix]), [[zdl, { title: 'Write it', texts: ['@ui\n'] }], [undefined, undefined], [undefined, undefined], [undefined, { title: 'A correction', texts: [] }]]);
  // An older server says none of it.
  const old = graph('shop');
  assert.ok([...old.views, ...old.actions].every((one) => one.fieldsFrom === undefined) && old.findings.every((finding) => !finding.zdl && !finding.fix));
});

test('the aggregate of an action, and how what comes after it has its data', () => {
  const read = readGraph({ screens: [{ id: 'A.B' }], actions: [{ id: 'a', screen: 'A.B', aggregate: 'Customer', results: [{ name: 'Out', kind: 'view', arrival: 'response' }, { name: 'Late', arrival: null }] }, { id: 'b', screen: 'A.B', aggregate: null }] });
  assert.deepEqual(read.actions.map((action) => action.aggregate), ['Customer', undefined]);
  assert.deepEqual(read.actions[0]!.results.map((result) => [result.kind, result.arrival]), [['view', 'response'], ['event', undefined]]);
});

test('a state needs its revision, and says only what it has', () => {
  assert.equal(readState({ title: 'x' }), undefined);
  assert.equal(readState(null), undefined);
  assert.deepEqual(readState({ revision: 1, title: 3, graph: [], focus: 4, more: true }), { revision: 1 });
  assert.deepEqual(readState({ revision: 2, focus: null }), { revision: 2, focus: null });
  assert.equal(readError({ message: 'No' }), 'No');
  assert.match(readError(undefined), /could not be read/);
});

test('a hint says the type, a list has four columns, and a place is the name of its file', () => {
  const [field] = graph('shop').actions[0]!.input;
  assert.equal(hintOf({ ...field!, type: 'LocalDate' }), 'a date');
  assert.equal(hintOf({ ...field!, type: 'Item', isList: true }), 'a list of Item');
  assert.equal(hintOf({ ...field!, values: ['A', 'B'] }), 'one of A, B');
  const list = graph('shop').views.find((view) => view.kind === 'list')!;
  assert.deepEqual(shownFields(list, 4).fields.map((one) => one.name), ['status', 'total', 'placedOn', 'note']);
  assert.equal(shownFields(list, 4).rest.length, 3);
  assert.equal(placeName({ file: 'file:///c%3A/a/caf%C3%A9.md', line: 3 }), 'café.md:3');
  assert.equal(placeName({ file: 'a/100%.md' }), '100%.md');
});

test('a name from afar is as large as the others when it fits, and smaller when it does not', () => {
  const fit = (name: string) => fittingName(name, 290, 202);
  assert.deepEqual([fit('Note'), fit('Slot template'), fit('Mark booking no show')], [{ size: 60, height: 68 }, { size: 60, height: 135 }, { size: 60, height: 202 }]);
  const long = fit('Activate the slot template of a facility for the next season');
  assert.ok(long.size < 45 && long.size > 16 && long.height <= 202, JSON.stringify(long));
  // Nothing smaller: it is higher.
  assert.ok(fit('word '.repeat(200)).height > 202 && fit('x'.repeat(400)).height > 202);
  assert.equal(fit('').height, 68);
});

test('a finding goes to its action, its screen, or the service that is in no journey', () => {
  const shop = graph('shop');
  assert.deepEqual(shop.findings.map((finding) => cardOf(finding, shop)), [PLACE, 'Clerk.?Orders.OrderService.listOrders', 'Buyer.MyOrders/Orders.OrderService.cancelOrder', 'Orders.StockService']);
  assert.equal(cardOf({ ruleId: '', severity: 'info', message: 'x', screen: 'gone' }, shop), undefined);
  // Its place says nothing of its card.
  const { unused, ...without } = shop.findings.at(-1)!;
  assert.deepEqual([unused, cardOf(without, shop), cardOf({ ...without, unused: 'gone' }, shop)], ['Orders.StockService', undefined, undefined]);
});
