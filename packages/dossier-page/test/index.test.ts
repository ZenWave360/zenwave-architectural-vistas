import assert from 'node:assert/strict';
import test from 'node:test';
import { entryAt, indexOf } from '../src/documentIndex.ts';
import { parseDossier } from '../src/markdown.ts';
import { fixture } from './fixtures.ts';

const indexed = (content: string) => indexOf(parseDossier(content).headings);
const titles = (content: string) => indexed(content).map((part) => [part.title, ...part.children.map((one) => one.title)]);

test('the index has the parts and what is in each one, without the contents', () => {
  assert.deepEqual(titles(fixture('iteration').document.content), [
    ['Iteration 01-first'],
    ['Use cases', 'Book a court', 'Cancel a booking'],
    ['Guarantees', 'G1 Never two in the same court'],
    ['Lifecycles', 'Booking'],
    ['Glossary'],
    ['Architecture decisions'],
  ]);
  assert.equal(titles(fixture('iteration-since').document.content)[0]![0], 'Changes since baseline/01-1');
  assert.deepEqual(titles('# A\n\n### alone\n\n## Contents\n\n## B\n\n## Contents\n'), [['B'], ['Contents']], 'only the first one is the index itself');
});

test('a heading is in the last entry before it', () => {
  const parts = indexed('# A\n\n## Contents\n\n## B\n\n### C\n\n#### d\n\n## E\n');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((at) => entryAt(parts, at)), [undefined, undefined, 2, 3, 3, 5]);
});
