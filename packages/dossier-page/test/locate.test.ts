import assert from 'node:assert/strict';
import test from 'node:test';
import { locate } from '../src/locate.ts';
import { parseDossier } from '../src/markdown.ts';
import { shown } from '../src/tree.ts';
import type { DossierNode } from '../src/types.ts';
import { all, fixture, node } from './fixtures.ts';

const last = (title: string) => title.split(/\.| - /).at(-1)!;

for (const name of ['arcadia-architects', 'arcadia-stakeholders', 'arcadia-everything', 'arcadia-changed']) {
  test(`every element of ${name} that has something in the document is found there`, () => {
    const { outline, document } = fixture(name);
    const { headings } = parseDossier(document.content);
    const places = locate(outline.parts, headings);
    const text = new Map(headings.map((heading) => [heading.anchor, heading.text]));
    const lines = linesUnder(document.content);
    const visible = all(shown(outline.parts));
    for (const one of visible) {
      const place = places.get(one.id);
      // The APIs are a heading only when there is an operation.
      if (!place && one.id.endsWith('#apis')) continue;
      assert.ok(place, `${one.kind} ${one.id}`);
      const heading = text.get(place.anchor)!;
      if (['COMMAND', 'EVENT', 'AGGREGATE', 'BLUEPRINT', 'USE_CASE'].includes(one.kind)) assert.equal(heading.replace('Aggregate ', ''), last(one.title), one.id);
      if (one.kind === 'FLOW') assert.equal(heading.toLowerCase().replace(/ /g, ''), one.title.toLowerCase());
      if (place.item) {
        const section = lines.get(place.anchor)!;
        const items = place.item.kind === 'line' ? section.filter((line) => line.startsWith('- ')) : section.filter((line) => line.startsWith('| ')).slice(2);
        assert.ok(items[place.item.index]!.includes(`\`${last(one.title)}\``) || items[place.item.index]!.includes(`\`${one.title}\``), `${one.id}: ${items[place.item.index]}`);
      }
    }
    for (const one of all(outline.parts)) if (!visible.some((other) => other.id === one.id)) assert.equal(places.get(one.id), undefined, `${one.id} is not in the document`);
  });
}

/** The lines right under each heading, by its anchor. */
function linesUnder(content: string): Map<string, string[]> {
  const { headings } = parseDossier(content);
  const under = new Map<string, string[]>();
  let fenced = false;
  let count = -1;
  for (const line of content.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (!fenced && /^#+ /.test(line)) under.set(headings[(count += 1)]!.anchor, []);
    else if (count >= 0) under.get(headings[count]!.anchor)!.push(line);
  }
  return under;
}

const useCases = (...children: DossierNode[]) => [node('useCases', { kind: 'PART', title: 'Use cases', children })];

test('an element that could not be written does not move the ones after it', () => {
  const parts = useCases(node('1', { title: 'One' }), node('2', { title: 'Two' }), node('3', { title: 'Three' }));
  const places = locate(parts, parseDossier('# D\n\n## Contents\n\n## Use cases\n\n### One\n\n### Three\n').headings);
  assert.equal(places.get('1')!.anchor, 'one');
  assert.equal(places.get('2'), undefined);
  assert.equal(places.get('3')!.anchor, 'three');
});

test('a document that is not the one of the outline is no error', () => {
  assert.equal(locate(useCases(node('1')), []).size, 0);
  assert.equal(locate(fixture('arcadia-architects').outline.parts, parseDossier('Nothing is selected.\n').headings).size, 0);
  assert.equal(locate([], parseDossier('# A\n\n## B\n').headings).size, 0);
});
