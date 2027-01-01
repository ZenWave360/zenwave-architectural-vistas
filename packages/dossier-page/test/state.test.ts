import assert from 'node:assert/strict';
import test from 'node:test';
import { readDesignDocument, readError, readExportOptions, readState } from '../src/read.ts';
import { fail, INITIAL, receive, type PageState } from '../src/state.ts';

const state = (revision: number, content: string, busy = false) => ({ revision, busy, document: { content, problems: [] } });
const contentOf = (page: PageState) => page.document?.content;

test('an older state is dropped, one with the same revision is not', () => {
  const page = receive(INITIAL, state(5, 'a'));
  assert.equal(receive(page, state(4, 'b')), page);
  assert.equal(contentOf(receive(page, state(5, 'b'))), 'b');
});

test('an error stays until a newer state', () => {
  const page = fail(receive(INITIAL, state(1, 'a', true)), 'The server stopped');
  assert.deepEqual([page.error, page.busy, contentOf(page)], ['The server stopped', false, 'a']);
  assert.equal(receive(page, state(1, 'a')).error, 'The server stopped', 'the state from before it, sent again, does not hide it');
  assert.equal(receive(page, state(2, 'a', true)).error, 'The server stopped', 'the host still works');
  assert.equal(receive(page, state(2, 'a')).error, undefined);
  assert.equal(receive(fail(INITIAL, 'Not yet'), state(0, 'a')).error, undefined, 'one before the first state');
});

test('what a state leaves out stays', () => {
  const page = receive(INITIAL, { ...state(1, 'a'), title: 'T', sources: [{ path: 'a.zdl' }] });
  const busy = receive(page, readState({ revision: 1, busy: true })!);
  assert.deepEqual(busy, { ...page, busy: true });
  assert.equal(receive(INITIAL, { revision: 0, busy: true }).document, undefined, 'there is nothing to show yet');
});

test('the comparison stays until the host says another, or none', () => {
  const next = (page: PageState, payload: object) => receive(page, readState({ revision: page.revision + 1, ...payload })!);
  const page = next(receive(INITIAL, state(1, 'a')), { since: { label: 'v1.0' }, canCompare: true });
  assert.deepEqual([page.since, page.canCompare], ['v1.0', true]);
  assert.deepEqual([next(page, {}).since, next(page, {}).canCompare], ['v1.0', true]);
  assert.equal(next(page, { since: { label: 'v2' } }).since, 'v2');
  assert.equal(next(page, { since: null }).since, undefined);
  assert.equal(next(page, { since: 'v3' }).since, 'v1.0', 'not one');
});

test('what is not a message is nothing, and what is wrong in one is left out', () => {
  for (const payload of [undefined, null, 3, 'x', [], {}, { revision: 'one' }, { revision: Number.NaN }]) assert.equal(readState(payload), undefined);
  assert.deepEqual(readState({ revision: 1, outline: {}, sources: [{ uri: 'x' }, { path: 'a', uri: 1 }], document: { content: 3 } }), { revision: 1, busy: false, sources: [{ path: 'a' }] });
  assert.deepEqual(readState({ revision: 1, document: { content: 'a', problems: [null, { message: 'm' }, { message: 1 }] } })!.document!.problems, [{ severity: 'WARNING', kind: '', message: 'm' }]);
  assert.equal(readError({ message: 'No' }), 'No');
  assert.equal(readError(undefined), 'The dossier could not be read.');
  assert.deepEqual(readExportOptions({ github: 1, refs: [{ name: '' }, { name: 'v1' }] }), { github: false, refs: [{ name: 'v1', kind: '' }] });
  assert.deepEqual(readDesignDocument({ request: 1, content: 'a', more: 2 }), { request: 1, content: 'a' });
  for (const payload of [undefined, { request: '1', content: 'a' }, { request: 1 }]) assert.equal(readDesignDocument(payload), undefined);
});
