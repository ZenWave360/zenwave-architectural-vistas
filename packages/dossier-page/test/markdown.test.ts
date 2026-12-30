import assert from 'node:assert/strict';
import test from 'node:test';
import { slugs } from '../src/anchors.ts';
import { parseDossier } from '../src/markdown.ts';
import { fixture, slugCases } from './fixtures.ts';

const html = (content: string) => parseDossier(content).sections.map((section) => section.html).join('');

test('anchors are the ones of dsl-docs, accents and repeated headings included', () => {
  assert.deepEqual(slugs(slugCases.map((one) => one.heading)), slugCases.map((one) => one.anchor));
});

test('every internal link of the real documents has its heading', () => {
  for (const name of ['arcadia-architects', 'arcadia-stakeholders', 'arcadia-everything', 'arcadia-changed', 'bookings']) {
    const { content } = fixture(name).document;
    const { headings, sections } = parseDossier(content);
    const anchors = new Set(headings.map((heading) => heading.anchor));
    const links = [...sections.map((section) => section.html).join('').matchAll(/href="#([^"]*)"/g)].map((match) => match[1]!);
    assert.ok(links.length > 0, name);
    for (const link of links) assert.ok(anchors.has(link), `${name}: #${link}`);
  }
});

test('a heading in the document has the anchor of its source, and formatting is not part of its text', () => {
  const { headings } = parseDossier('# A\n\n## Aggregate `Order`\n\n## Dirección\n\n## Dirección\n\n## a &lt;b&gt; \\[x\\]\n');
  assert.deepEqual(headings.map((heading) => [heading.text, heading.anchor]), [['A', 'a'], ['Aggregate Order', 'aggregate-order'], ['Dirección', 'direccin'], ['Dirección', 'direccin-1'], ['a <b> [x]', 'a-ltbgt-x']]);
});

test('collapsed blocks are kept as dsl-docs writes them, any other HTML is text', () => {
  assert.match(html('<details>\n<summary>Fields of Order (13)</summary>\n\n| A |\n| --- |\n| b |\n\n</details>\n'), /^<details>\n<summary>Fields of Order \(13\)<\/summary>\n<table>[\s\S]*<\/table>\n<\/details>\n$/);
  for (const hostile of ['<details onclick="x()">', '<details open ontoggle=x()>', '<summary><img src=x></summary>', '<script>x()</script>', '<img src="http://x/y.png">', '<iframe src="//x"></iframe>', ' <details>', '<DETAILS>', '<svg/onload=x()>', '<a href="javascript:x()">y</a>', '<style>@import "x"</style>', '<!-- comment -->', '<br onclick=x()>']) {
    const out = html(`Before\n\n${hostile}\n\nafter`);
    assert.doesNotMatch(out, /<(?!\/?p>)/, `${hostile} -> ${out}`);
  }
});

test('a line break between the lines of a cell is one, and only as it is written', () => {
  assert.match(html('| A |\n| --- |\n| x<br>y |\n'), /<td>x<br>\ny<\/td>/);
  assert.match(html('a<br/>b `<br>`'), /a&lt;br\/&gt;b <code>&lt;br&gt;<\/code>/);
});

test('links that run something are text, and an image is its text', () => {
  const out = html('[a](javascript:alert(1)) [b](data:text/html,x) [c](vbscript:x) ![photo](http://x/y.png)');
  assert.doesNotMatch(out, /href|src|<img/);
  assert.match(out, /photo/);
});

test('a document is cut at its headings, but not inside a collapsed block or a list', () => {
  const { sections } = parseDossier('Before\n\n# A\n\ntext\n\n## B\n\n- one\n\n  # inside a list\n\n<details>\n<summary>S</summary>\n\n# inside a block\n\n</details>\n\n## B\n');
  assert.equal(sections.length, 4);
  assert.equal(new Set(sections.map((section) => section.key)).size, 4, 'two headings with the same text are two sections');
  assert.match(sections[2]!.html, /inside a list[\s\S]*inside a block/);
});

test('a change only changes its own section', () => {
  const { content } = fixture('arcadia-architects').document;
  const before = parseDossier(content);
  const after = parseDossier(content.replace('get a piece of a limited edition', 'get one'));
  const changed = after.sections.filter((section, index) => section.html !== before.sections[index]!.html);
  assert.equal(changed.length, 1);
  assert.deepEqual(after.sections.map((section) => section.key), before.sections.map((section) => section.key));
});

test('the diagrams are the fences, with CRLF too', () => {
  const { content } = fixture('arcadia-architects').document;
  assert.equal(parseDossier(content).diagrams.length, content.split('```mermaid').length - 1);
  assert.deepEqual(parseDossier('# A\r\n\r\n```mermaid\r\ngraph TD\r\n  a-->b\r\n```\r\n').diagrams, ['graph TD\n  a-->b\n']);
});
