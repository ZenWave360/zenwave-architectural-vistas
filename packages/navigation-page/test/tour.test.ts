import assert from 'node:assert/strict';
import test from 'node:test';
import { readState } from '../src/read.ts';
import { INITIAL, receive, seeAll, visit } from '../src/state.ts';
import { blocksOf, piecesOfLine, placeOf, readTour, sourceName, spokenOf, wordsOf } from '../src/tour.ts';
import { graph, PLACE } from './fixtures.ts';

const raw = {
  useCase: 'docs/use-cases/01.md', title: 'Buy', language: 'es-ES', files: [{ path: 'models/orders.zdl', uri: 'file:///orders.zdl' }, { path: 'x' }],
  stories: [{ mode: 'other', slides: [{ title: 'no' }] }, { mode: 'architect', slides: [] }, { mode: 'stakeholder', slides: [{ title: 'One', view: 'map', at: PLACE, open: true, doubts: [0, 7, 'x'], sources: [{ path: 'models/orders.zdl', from: 4, to: 6, lines: ['a', '', 'b'] }, {}] }] }],
  doubts: [{ title: 'Who?', kind: 'unsaid' }], problems: [{ path: 'a.md', message: 'bad' }, { path: 'a.md' }],
};

test('a tour is read, and what is not known or related to nothing is left out', () => {
  const tour = readTour(raw)!;
  assert.deepEqual(tour.stories.map(({ mode, slides }) => [mode, slides.length]), [['stakeholder', 1]]);
  const slide = tour.stories[0]!.slides[0]!;
  assert.deepEqual([slide.at, slide.open, slide.diagram, slide.doubts, slide.sources.map(({ lines }) => lines)], [PLACE, true, false, [0], [['a', '', 'b']]]);
  assert.deepEqual(tour.problems, [{ path: 'a.md', line: 1, message: 'bad' }]);
  assert.deepEqual(placeOf(tour, slide.sources[0]!), { file: 'file:///orders.zdl', line: 4, column: 1 });
  assert.equal(placeOf(tour, { path: 'other.md' }).file, 'other.md');
  for (const nothing of [undefined, 7, {}, { stories: [] }]) assert.equal(readTour(nothing), undefined);
});

test('the state keeps its tour until it says another, or null', () => {
  const [one, none, closed] = [{ revision: 1, tour: raw }, { revision: 2 }, { revision: 3, tour: null }].map((payload) => readState(payload)!);
  assert.equal(none!.tour, undefined);
  let page = receive(INITIAL, one!);
  assert.equal(page.tour?.title, 'Buy');
  page = receive(page, none!);
  assert.equal(page.tour?.title, 'Buy');
  assert.equal(receive(page, closed!).tour, undefined);
});

test('a slide goes to its card without the keyboard, opens it when it says so, and closes what another left open', () => {
  const page = receive(INITIAL, { revision: 1, graph: graph('shop') });
  const opened = visit(page, PLACE, true);
  assert.deepEqual([opened.trail, opened.marked, opened.aim > page.aim, opened.followed], [[PLACE], PLACE, true, page.followed]);
  assert.deepEqual(visit(opened, PLACE, false).trail, []);
  const whole = visit(seeAll(opened), undefined, false);
  assert.deepEqual([whole.trail, whole.marked], [[], undefined]);
  assert.deepEqual(visit(opened, 'gone', true).trail, []);
});

test('the little Markdown of a slide', () => {
  assert.deepEqual(piecesOfLine('Use `a*b*` and **that** or [this](x.md), 2 * 3 * 4 *yes*').map(({ kind, text }) => `${kind}:${text}`), ['text:Use ', 'code:a*b*', 'text: and ', 'strong:that', 'text: or ', 'text:this', 'text:, 2 * 3 * 4 ', 'em:yes']);
  assert.deepEqual(blocksOf('One\ntwo\n\n- a\n  more\n- b\n\nlast'), [{ isList: false, lines: ['One two'] }, { isList: true, lines: ['a more', 'b'] }, { isList: false, lines: ['last'] }]);
  assert.equal(spokenOf({ note: '', text: 'Hi **you**.\n\n- a\n- `b`' }), 'Hi you. a. b');
  assert.equal(spokenOf({ note: 'The note', text: 'x' }), 'The note');
  assert.deepEqual([{ path: 'a/b.zdl', from: 4, to: 6 }, { path: 'b.zdl', from: 4, to: 4 }, { path: 'b.zdl' }].map((one) => sourceName({ ...one, lines: [] })), ['b.zdl:4-6', 'b.zdl:4', 'b.zdl']);
  assert.deepEqual([wordsOf({ language: 'es' }).next, wordsOf({ language: 'est' }).next, wordsOf({ language: 'fr' }).next], ['Siguiente', 'Next', 'Next']);
});
