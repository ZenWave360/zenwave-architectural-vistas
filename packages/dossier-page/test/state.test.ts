import assert from 'node:assert/strict';
import test from 'node:test';
import { readError, readState } from '../src/read.ts';
import { act, allProblems, currentParts, currentPreset, fail, INITIAL, receive } from '../src/state.ts';
import { find } from '../src/tree.ts';
import { fixture, node } from './fixtures.ts';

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
  page = act(page, { type: 'move', id: 'b', index: 0 });
  page = act(page, { type: 'preset', preset: 'architects' });
  assert.deepEqual(find(currentParts(page), 'p')!.children.map((one) => [one.id, one.checked]), [['b', true], ['a', false]]);
  assert.equal(currentPreset(page), 'architects');
});

test('an older state is dropped, one with the same revision is not', () => {
  const page = receive(INITIAL, state(5, true));
  assert.equal(receive(page, state(4, false)), page);
  assert.equal(checkedOf(receive(page, state(5, false))), false);
});

test('an error undoes what the host did not do, and the next state clears it', () => {
  let page = act(receive(INITIAL, state(1, true)), { type: 'check', id: 'a', checked: false });
  page = fail(page, 'The server stopped');
  assert.equal(checkedOf(page), true);
  assert.equal(page.error, 'The server stopped');
  assert.equal(receive(page, state(2, true)).error, undefined);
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
