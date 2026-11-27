// FX-R13: what the page keeps of a host's setHighlight payload.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readHighlight } from '../src/highlight.ts';

test('keeps string ids and the label', () => {
  assert.deepEqual(readHighlight({ nodeIds: ['a', 'b'], edgeIds: ['e'], label: 'Step 1' }), { nodeIds: ['a', 'b'], edgeIds: ['e'], label: 'Step 1' });
});

test('drops what is not a non-empty string, and repeats', () => {
  assert.deepEqual(readHighlight({ nodeIds: ['a', 1, '', null, 'a'], edgeIds: 'e', label: 3 }), { nodeIds: ['a'], edgeIds: [] });
});

test('null and anything that is not an object clear the highlight', () => {
  for (const value of [null, undefined, 'x', 3, true]) assert.equal(readHighlight(value), null);
});
