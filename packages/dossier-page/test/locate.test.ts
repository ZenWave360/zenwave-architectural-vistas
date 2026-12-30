import assert from 'node:assert/strict';
import test from 'node:test';
import { locate } from '../src/locate.ts';
import { parseDossier } from '../src/markdown.ts';
import { shown } from '../src/tree.ts';
import type { DossierNode } from '../src/types.ts';
import { all, fixture, node } from './fixtures.ts';

const last = (title: string) => title.split(/\.| - /).at(-1)!;

for (const name of ['arcadia-architects', 'arcadia-stakeholders', 'arcadia-everything', 'arcadia-changed', 'shop', 'shop-since', 'bookings', 'iteration']) {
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
      // Its flows have one path and no rules.
      if (!place && name.startsWith('shop') && /#(?:alternativePaths|alternativeDiagrams|rules)$/.test(one.id)) continue;
      assert.ok(place, `${one.kind} ${one.id}`);
      const heading = text.get(place.anchor)!;
      if (['COMMAND', 'EVENT', 'AGGREGATE', 'ENTITY', 'BLUEPRINT', 'USE_CASE', 'EVENT_MODEL', 'GUARANTEE'].includes(one.kind)) assert.equal(last(heading.replace(/^(?:Aggregate |Entity |citizen: )/, '')), last(one.title), one.id);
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

const blueprint = (...children: DossierNode[]) => [node('blueprints', { kind: 'PART', title: 'Blueprints', children: [node('o.zdl', { kind: 'BLUEPRINT', title: 'Shop - Orders', children })] })];
const flow = (...blocks: string[]) => [node('flows', { kind: 'PART', title: 'Business flows', children: [node('f.zfl#BuyFlow', { kind: 'FLOW', title: 'BuyFlow', children: blocks.map((block) => node(`f.zfl#BuyFlow#${block}`, { kind: 'BLOCK', title: block })) })] })];
const placed = (parts: DossierNode[], content: string) => {
  const { headings } = parseDossier(content);
  return Object.fromEntries([...locate(parts, headings)].map(([id, place]) => [id.split('#').at(-1), place.heading]));
};

test('a name that ends like another is not that one', () => {
  const commands = (...titles: string[]) => blueprint(node('o.zdl#commands', { kind: 'GROUP', title: 'Commands', children: titles.map((title) => node(`o.zdl#commands.${title}`, { title })) }));
  const page = (...names: string[]) => `# T\n\n## Blueprints\n\n### Orders\n\n#### Commands\n\n${names.map((name) => `##### \`${name}\`\n\n`).join('')}`;
  assert.deepEqual(placed(commands('S.reorder', 'S.order'), page('order')), { blueprints: 1, 'o.zdl': 2, commands: 3, 'commands.S.order': 4 });
  assert.deepEqual(placed(commands('A.create', 'B.create', 'B.x'), page('B.create', 'x')), { blueprints: 1, 'o.zdl': 2, commands: 3, 'commands.B.create': 4, 'commands.B.x': 5 });
});

test('each block of a flow is its own heading, also when the other one with that title is not there', () => {
  const page = (...sections: string[]) => `# T\n\n## Buy flow\n\n${sections.join('\n\n')}\n`;
  const happy = '### Happy path';
  const steps = '### Happy path, step by step';
  const paths = '### Alternative paths\n\n| Starts at |\n| --- |\n| x |';
  const diagrams = '### Alternative paths\n\n#### ok\n\n##### x';
  const of = (blocks: string[], ...sections: string[]) => { const { flows: _flows, BuyFlow: _flow, ...rest } = placed(flow(...blocks), page(...sections)); return rest; };
  assert.deepEqual(of(['steps', 'happyPath'], steps, happy), { steps: 2, happyPath: 3 });
  assert.deepEqual(of(['steps', 'happyPath'], happy), { happyPath: 2 }, 'the steps were empty');
  assert.deepEqual(of(['steps'], happy), { steps: 2 });
  assert.deepEqual(of(['alternativePaths', 'alternativeDiagrams'], paths, diagrams), { alternativePaths: 2, alternativeDiagrams: 3 });
  assert.deepEqual(of(['alternativePaths', 'alternativeDiagrams'], diagrams), { alternativeDiagrams: 2 });
  assert.deepEqual(of(['alternativeDiagrams', 'alternativePaths'], diagrams, paths), { alternativeDiagrams: 2, alternativePaths: 5 }, 'in another order');
  assert.deepEqual(of(['constructor', 'later'], '### X'), {}, 'a block of a newer version is not found by chance');
});

test('a title without letters for an anchor is found by its heading', () => {
  assert.deepEqual(placed(useCases(node('a', { title: '予約' }), node('b', { title: '取消' })), '# T\n\n## Use cases\n\n### 予約\n\n### 取消\n'), { useCases: 1, a: 2, b: 3 });
});

test('the changes since a version are not taken for the first part', () => {
  assert.deepEqual(placed(useCases(node('a', { title: 'A' })), '# T\n\n## Contents\n\n## Changes since `v1`\n\n## Use cases\n\n### A\n'), { useCases: 3, a: 4 });
});

test('a kind or a group of a newer version is found by its title or not at all', () => {
  const parts = blueprint(node('o.zdl#queries', { kind: 'GROUP', title: 'Queries', children: [node('q', { kind: 'QUERY', title: 'S.byName' })] }), node('o.zdl#other', { kind: 'GROUP', title: 'Other', children: [node('z', { kind: 'Z' })] }));
  assert.deepEqual(placed(parts, '# T\n\n## Blueprints\n\n### Orders\n\n#### Queries\n\n##### `byName`\n'), { blueprints: 1, 'o.zdl': 2, queries: 3, q: 4 });
});
