import assert from 'node:assert/strict';
import test from 'node:test';
import { refused, withoutTags } from '../src/diagramSource.ts';
import { parseDossier } from '../src/markdown.ts';
import { fixture } from './fixtures.ts';

test('a diagram that would ask for something while it is measured is refused', () => {
  for (const source of [
    'flowchart TD\n  a@{ img: "http://evil.test/a.png", label: "x" }',
    'flowchart TD\n  a@{ "img" : x.png }',
    'flowchart TD\n  a@{ "\\u0069mg": "x.png" }',
    'flowchart TD\n  a@{ label: "}", img: x.png }',
    'flowchart TD\n  style a fill:url(http://evil.test/a.png)',
    'flowchart TD\n  a --> b; classDef k cursor:URL ("http://evil.test/a.png")',
    'flowchart TD\n  style a fill:\\75rl(http://evil.test/a.png)',
    'flowchart TD\n  style a fill:u\\000072 l(http://evil.test/a.png)',
    'flowchart TD\n  style a background:image-set("http://evil.test/a.png" 1x)',
    '%%{init: {"themeVariables": {"lineColor": "u\\u0072l(//evil.test/a.png)"}}}%%\nflowchart TD\n  a',
    'sequenceDiagram\n  rect url(http://evil.test/a.png)\n  A->>A: hi\n  end',
    'sequenceDiagram\n  participant A\n  properties A: {"icon":"http://evil.test/a.png"}',
    'C4Context\n  Person(a, "A", "d", $sprite="http://evil.test/a.png")',
  ]) assert.ok(refused(source), source);
});

test('a diagram that only talks about addresses is not', () => {
  for (const source of ['flowchart TD\n  a["see https://example.org/x"] --> b["C:\\data\\url"]', 'flowchart TD\n  a@{ shape: lean-r, label: "x" }\n  style a fill:url(#g)', 'flowchart TD\n  a@{ icon: "logos:aws" }', 'sequenceDiagram\n  A->>B: icon: yes, img: no']) assert.equal(refused(source), undefined, source);
  for (const name of ['arcadia-everything', 'shop']) for (const source of parseDossier(fixture(name).document.content).diagrams) assert.equal(refused(source), undefined, source);
});

test('one that is too long is refused before Mermaid draws a picture that says so', () => {
  assert.equal(refused(`flowchart TD\n${'  a --> b\n'.repeat(10_000)}`), undefined);
  assert.match(refused(`flowchart TD\n${'  a --> b\n'.repeat(100_000)}`)!, /too long/);
});

test('a tag is text, and a stereotype or a line break stays', () => {
  assert.equal(withoutTags('a["<img src=x>"] <<event>> <br/>'), 'a["#lt;img src=x>"] <<event>> <br/>');
});
