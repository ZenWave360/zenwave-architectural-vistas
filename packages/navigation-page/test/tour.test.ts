import assert from 'node:assert/strict';
import test from 'node:test';
import { readState } from '../src/read.ts';
import { INITIAL, receive, seeAll, visit } from '../src/state.ts';
import { blocksOf, chosenVoice, isOpening, piecesOfLine, placeOf, readTour, saidOf, sourceName, spokenOf, stopsOf, voicesFor, withVoice, wordsOf, type TourSlide } from '../src/tour.ts';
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

const slide = (change: Partial<TourSlide>): TourSlide => ({ title: 'S', view: 'map', open: false, diagram: false, text: '', note: '', signals: [], sources: [], doubts: [], ...change });

test('the narration is read sentence by sentence, and then only the titles of what it has against it (WALK-R15)', () => {
  const doubts = ['Two can `book` at once', 'Nobody says **who** pays'].map((title) => ({ title, kind: 'unsaid', text: 'Never read aloud.', sources: [] }));
  const said = (change: Partial<TourSlide>, language = 'en') => saidOf({ language, doubts }, slide(change)).map(({ text, wait }) => `${text} ${wait}`);
  assert.deepEqual(said({ note: 'First this.\nThen that!', text: 'The summary' }), ['First this. 0', 'Then that! 900']);
  assert.deepEqual(said({ text: 'No narration.\n\n- a\n- b' }), ['No narration. a. b 900'], 'a tour of before');
  assert.deepEqual(said({ note: 'This.', signals: ['No *origin*'], doubts: [0, 1] }), ['This. 700', 'No support found: No origin 700', 'A doubt here: Two can book at once 700', 'A doubt here: Nobody says who pays 2500']);
  assert.deepEqual(said({ view: 'doubts', doubts: [0, 1] }, 'es'), ['La historia termina aquí. 0', 'Quedan 2 dudas por decidir. 700', 'Two can book at once 700', 'Nobody says who pays 2500']);
  assert.equal(said({ view: 'doubts', doubts: [0] })[1], 'One doubt is left to decide. 700');
  assert.deepEqual(said({ note: 'Hola.' }, 'not a language'), ['Hola. 900']);
  assert.deepEqual(said({}), []);
});

test('the opening has no place of its own, and the stops are the places of the others (WALK-R17)', () => {
  const slides = [slide({}), slide({ at: 'A' }), slide({ at: 'B' }), slide({ at: 'A' }), slide({ view: 'doubts' })];
  assert.deepEqual(slides.map((one) => isOpening({ slides }, one)), [true, false, false, false, false]);
  for (const first of [slide({ view: 'use-case' }), slide({ at: 'A' })]) assert.equal(isOpening({ slides: [first] }, first), false, 'a tour of before');
  assert.deepEqual([...stopsOf({ slides })], [['A', [2, 4]], ['B', [3]]]);
});

test('only the voices of the machine are offered, and what was chosen is remembered (WALK-R7)', () => {
  const voice = (name: string, lang: string, localService = true) => ({ name, lang, localService });
  const all = [voice('Mexico', 'es-MX'), voice('Cloud', 'es-ES', false), voice('Spain', 'es-ES'), voice('US', 'en-US'), voice('UK', 'en_GB')];
  const names = (language: string) => voicesFor(all, language).map(({ name }) => name);
  assert.deepEqual([names('es'), names('es-MX'), names('en-GB'), names('fr')], [['Spain', 'Mexico'], ['Mexico', 'Spain'], ['UK', 'US'], []]);
  const settings = withVoice(withVoice({ rate: 1.2 }, 'es-ES', 'one'), 'en', 'two');
  assert.deepEqual([chosenVoice(settings, 'es'), chosenVoice(settings, 'en-GB'), chosenVoice({}, 'es'), settings.rate], ['one', 'two', undefined, 1.2]);
  const page = receive(INITIAL, readState({ revision: 1, tourSettings: { rate: 1.4, voices: { es: 'one', en: 7 }, isRead: false } })!);
  assert.deepEqual(page.settings, { rate: 1.4, voices: { es: 'one' }, isRead: false });
  assert.equal(receive(page, { revision: 2 }).settings, page.settings);
  assert.deepEqual(readState({ revision: 1, tourSettings: { rate: 99, voices: 'x', isRead: 1 } })!.tourSettings, {});
});
