import assert from 'node:assert/strict';
import test from 'node:test';
import { readError, readState } from '../src/read.ts';
import { act, allProblems, currentParts, currentPreset, dueOrder, fail, INITIAL, isWaiting, ordered, receive, type PageState } from '../src/state.ts';
import { find } from '../src/tree.ts';
import type { DossierItem } from '../src/types.ts';
import { fixture, node, raw } from './fixtures.ts';

const state = (revision: number, checked: boolean, busy = false) => ({ revision, busy, outline: { parts: [node('p', { kind: 'PART', children: [node('a', { checked }), node('b')] })], problems: [] } });
const checkedOf = (page: Parameters<typeof currentParts>[0]) => find(currentParts(page), 'a')!.checked;

test('a check shows at once, stays while the host is busy, and the answer wins', () => {
  let page = act(receive(INITIAL, state(1, true)), { type: 'check', id: 'a', checked: false });
  assert.equal(checkedOf(page), false);
  page = receive(page, state(1, true, true));
  assert.equal(checkedOf(page), false, 'the host works on it: its state does not have it yet');
  page = receive(page, state(2, true));
  assert.equal(checkedOf(page), true, 'the host says it stays');
  assert.deepEqual(page.pending, []);
});

test('several actions pile up, and an order among them', () => {
  let page = receive(INITIAL, state(1, true));
  page = act(page, { type: 'check', id: 'a', checked: false });
  page = act(page, { type: 'move', id: 'b', after: undefined, before: 'a' });
  page = act(page, { type: 'preset', preset: 'architects' });
  assert.deepEqual(find(currentParts(page), 'p')!.children.map((one) => [one.id, one.checked]), [['b', true], ['a', false]]);
  assert.equal(currentPreset(page), 'architects');
});

test('an older state is dropped, one with the same revision is not', () => {
  const page = receive(INITIAL, state(5, true));
  assert.equal(receive(page, state(4, false)), page);
  assert.equal(checkedOf(receive(page, state(5, false))), false);
});

test('an error undoes what the host did not do, and stays until a newer state or the next action', () => {
  let page = act(receive(INITIAL, state(1, true)), { type: 'check', id: 'a', checked: false });
  page = fail(page, 'The server stopped');
  assert.equal(checkedOf(page), true);
  assert.equal(page.error, 'The server stopped');
  assert.equal(receive(page, state(1, true)).error, 'The server stopped', 'the state from before it, sent again, does not hide it');
  assert.equal(receive(page, state(2, true)).error, undefined);
  assert.equal(act(page, { type: 'check', id: 'b', checked: false }).error, undefined);
  assert.equal(receive(fail(INITIAL, 'Not yet'), state(0, true)).error, undefined, 'one before the first state');
});

test('the page waits until it has an outline, also after a state that only says that the host is busy', () => {
  assert.equal(isWaiting(INITIAL), true);
  const busy = receive(INITIAL, { revision: 0, busy: true });
  assert.equal(isWaiting(busy), true);
  assert.equal(isWaiting(receive(busy, state(0, true))), false);
});

const tree = (revision: number, ids: string[], { busy = false, off = [] as string[] } = {}) => ({ revision, busy, outline: { parts: [node('p', { kind: 'PART', children: ids.map((id) => node(id, { checked: !off.includes(id) })) }), node('q', { kind: 'PART' })], problems: [] } });
const inside = (page: PageState) => find(currentParts(page), 'p')!.children.map((one) => one.id).join('');
const saved = (items: DossierItem[]) => items.find((item) => item.id === 'p')!.items!.map((item) => `${item.id}${item.checked ? '+' : '-'}`).join(' ');

test('an order waits for the answer to what was done before it, and is made from that answer', () => {
  let page = act(receive(INITIAL, tree(1, ['a', 'b', 'c'])), { type: 'preset', preset: 'architects' });
  page = act(page, { type: 'move', id: 'a', after: 'b', before: 'c' });
  assert.equal(inside(page), 'bac', 'shown at once');
  assert.equal(dueOrder(page), undefined);
  page = receive(page, tree(1, ['a', 'b', 'c'], { busy: true }));
  assert.equal(dueOrder(page), undefined, 'the host still works');
  // The preset puts them in another order, with other checks.
  page = receive(page, tree(2, ['c', 'b', 'a'], { off: ['b'] }));
  assert.equal(inside(page), 'cba');
  assert.equal(dueOrder(page)!.order, undefined, 'it is there already: nothing to send');
  assert.deepEqual(ordered(page).pending, []);
});

test('the moves are applied by id to the answer, and sent once', () => {
  let page = act(receive(INITIAL, tree(1, ['a', 'b', 'c'])), { type: 'check', id: 'b', checked: false });
  page = act(page, { type: 'move', id: 'a', after: 'c', before: undefined });
  page = receive(page, tree(2, ['new', 'a', 'b', 'c', 'last'], { off: ['b'] }));
  const due = dueOrder(page)!;
  assert.equal(saved(due.order!.items), 'new+ b- c+ a+ last+');
  assert.equal(due.order!.ordered, undefined, 'only the order of the parts is one by hand');
  page = ordered(page);
  assert.equal(dueOrder(page), undefined, 'sent');
  assert.equal(inside(page), 'newbcalast', 'and shown until the host answers');
  // One more before the answer waits for it.
  page = act(page, { type: 'move', id: 'c', after: undefined, before: 'new' });
  assert.equal(dueOrder(page), undefined);
  page = receive(page, tree(3, ['new', 'b', 'c', 'a', 'last'], { off: ['b'] }));
  assert.equal(saved(dueOrder(page)!.order!.items), 'c+ new+ b- a+ last+');
});

test('an order of the parts says so, and one of something that is gone is dropped', () => {
  let page = act(receive(INITIAL, tree(1, ['a', 'b'])), { type: 'move', id: 'q', after: undefined, before: 'p' });
  assert.equal(dueOrder(page)!.order!.ordered, true);
  assert.deepEqual(dueOrder(page)!.order!.items.map((item) => item.id), ['q', 'p']);
  page = act(receive(INITIAL, tree(1, ['a', 'b'])), { type: 'check', id: 'a', checked: false });
  page = receive(act(page, { type: 'move', id: 'b', after: undefined, before: 'a' }), tree(2, ['a']));
  assert.deepEqual(dueOrder(page), { order: undefined });
  page = fail(act(page, { type: 'move', id: 'q', after: undefined, before: 'p' }), 'No');
  assert.deepEqual(page.pending, [], 'an error undoes a move as well');
});

test('an answer keeps the nodes that did not change, so their rows are not made again', () => {
  const page = receive(INITIAL, readState({ ...raw('arcadia-architects') })!);
  const same = receive(page, readState({ ...raw('arcadia-architects'), revision: 2 })!);
  assert.equal(same.parts, page.parts);
  const other = raw('arcadia-architects');
  other.outline.parts[1].checked = false;
  const next = receive(page, readState({ ...other, revision: 2 })!);
  assert.deepEqual(next.parts.map((part, index) => part === page.parts[index]), [true, false, true, true, true, true]);
  assert.equal(next.parts[1]!.checked, false);
  assert.equal(next.parts[1]!.children, page.parts[1]!.children);
});

test('what a state leaves out stays: a busy one with nothing else, and one without the document', () => {
  const full = readState({ ...fixture('arcadia-architects'), revision: 1 })!;
  const page = receive(INITIAL, full);
  const busy = receive(page, readState({ revision: 1, busy: true })!);
  assert.equal(busy.busy, true);
  assert.equal(busy.document, page.document);
  assert.equal(busy.parts, page.parts);
  const next = receive(page, readState({ revision: 2, outline: { parts: [], problems: [] } })!);
  assert.equal(next.document, page.document);
  assert.notEqual(next.document!.parts, next.parts, 'the document is still the one of the older outline');
});

test('a problem of the outline and of the document is one problem', () => {
  const { outline, document } = fixture('arcadia-changed');
  assert.ok(outline.problems.length > 0);
  const page = receive(INITIAL, fixture('arcadia-changed'));
  assert.equal(allProblems(page).length, new Set([...outline.problems, ...document.problems].map((problem) => JSON.stringify(problem))).size);
  assert.deepEqual(allProblems(receive(page, { revision: 2, busy: false, outline: { parts: [], problems: [] } })), [], 'the ones of an older document do not count');
});

test('the defaults dsl-docs leaves out are filled, and the fields the page does not know are kept', () => {
  const read = readState({ revision: 1, outline: { parts: [{ id: 'p', kind: 'PART', title: 'P', checked: true, later: 1, children: [{ id: 'a', kind: 'NEW_KIND', title: 'A', checked: false }] }] }, selection: { preset: 'architects', version: 1, items: [{ id: 'p', checked: true, later: 2 }] } })!;
  const [part] = read.outline!.parts;
  assert.deepEqual([part!.new, part!.full, part!.usedBy, part!.later], [false, false, [], 1]);
  assert.equal(part!.children[0]!.kind, 'NEW_KIND');
  assert.deepEqual(read.selection, { preset: 'architects', version: 1, files: [], items: [{ id: 'p', checked: true, later: 2 }] });
});

test('what is not a state is nothing', () => {
  for (const payload of [undefined, null, 3, 'x', [], {}, { revision: 'one' }, { revision: Number.NaN }]) assert.equal(readState(payload), undefined);
  assert.deepEqual(readState({ revision: 1, outline: { parts: [null, 3, { title: 'no id' }], problems: 'none' }, sources: [{ uri: 'x' }], document: { content: 3 } }), { revision: 1, busy: false, outline: { parts: [], problems: [] }, sources: [] });
  assert.equal(readError({ message: 'No' }), 'No');
  assert.equal(readError(undefined), 'The dossier could not be read.');
});

test('the comparison stays until the host says another, or none', () => {
  const next = (page: PageState, payload: object) => receive(page, readState({ revision: page.revision + 1, ...payload })!);
  const page = next(receive(INITIAL, state(1, true)), { since: { label: 'v1.0' }, canCompare: true });
  assert.deepEqual([page.since, page.canCompare], ['v1.0', true]);
  assert.deepEqual([next(page, {}).since, next(page, {}).canCompare], ['v1.0', true]);
  assert.equal(next(page, { since: { label: 'v2' } }).since, 'v2');
  assert.equal(next(page, { since: null }).since, undefined);
  assert.equal(next(page, { since: 'v3' }).since, 'v1.0', 'not one');
});
