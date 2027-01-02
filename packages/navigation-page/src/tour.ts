/*
 * A Spec Tour over the map (spec:flows/spec-walkthrough): what the page reads of it, and what it says in the language of the tour. Pure.
 * The slides come checked and with their doubts from dsl-kotlin: the page only draws them.
 */
import { isRecord, list, strings } from '@zenwave360/vistas-webview-bridge/read';
import type { Place } from './types.ts';

export type TourMode = 'stakeholder' | 'architect';

export interface TourSource {
  path: string;
  from?: number;
  to?: number;
  /** Only of a slide that shows its sources: they begin at `firstLine`. */
  firstLine?: number;
  lines: string[];
}

export interface TourSlide {
  title: string;
  /** `map`, `use-case`, `source`, and `doubts`, the last one. */
  view: string;
  at?: string;
  open: boolean;
  diagram: boolean;
  highlight?: TourSource;
  text: string;
  note: string;
  signals: string[];
  sources: TourSource[];
  /** Places in the doubts of the tour. */
  doubts: number[];
}

export interface TourDoubt {
  title: string;
  kind: string;
  text: string;
  looked?: string;
  foundBy?: string;
  sources: TourSource[];
}

export interface TourStory {
  mode: TourMode;
  title: string;
  author?: string;
  isOutdated: boolean;
  slides: TourSlide[];
}

export interface Tour {
  useCase: string;
  title: string;
  useCaseText: string;
  language: string;
  stories: TourStory[];
  doubts: TourDoubt[];
  problems: { path: string; line: number; message: string }[];
  /** Where each path is: what the host opens. */
  files: ReadonlyMap<string, string>;
}

type Json = Record<string, unknown>;
const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);
const line = (value: unknown) => (typeof value === 'number' && value >= 1 ? value : undefined);

function readSource(value: Json): TourSource | undefined {
  const path = text(value.path);
  // An empty line is a line.
  return path === undefined ? undefined : { path, from: line(value.from), to: line(value.to), firstLine: line(value.firstLine), lines: Array.isArray(value.lines) ? value.lines.map(String) : [] };
}

function readSlide(value: Json, doubts: number): TourSlide {
  return {
    title: text(value.title) ?? '', view: text(value.view) ?? 'map', at: text(value.at), open: value.open === true, diagram: value.diagram === true,
    highlight: isRecord(value.highlight) ? readSource(value.highlight) : undefined, text: text(value.text) ?? '', note: text(value.note) ?? '', signals: strings(value.signals),
    sources: list(value.sources, readSource), doubts: Array.isArray(value.doubts) ? value.doubts.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < doubts) : [],
  };
}

/** Undefined when there is nothing to show. */
export function readTour(value: unknown): Tour | undefined {
  if (!isRecord(value)) return undefined;
  const doubts = list(value.doubts, (one): TourDoubt => ({ title: text(one.title) ?? '', kind: text(one.kind) ?? '', text: text(one.text) ?? '', looked: text(one.looked), foundBy: text(one.foundBy), sources: list(one.sources, readSource) }));
  const stories = list(value.stories, (one): TourStory | undefined => {
    const slides = list(one.slides, (slide) => readSlide(slide, doubts.length));
    if ((one.mode !== 'stakeholder' && one.mode !== 'architect') || slides.length === 0) return undefined;
    return { mode: one.mode, title: text(one.title) ?? '', author: text(one.author), isOutdated: one.isOutdated === true, slides };
  });
  if (stories.length === 0) return undefined;
  return {
    useCase: text(value.useCase) ?? '', title: text(value.title) ?? '', useCaseText: text(value.useCaseText) ?? '', language: text(value.language) ?? 'en', stories, doubts,
    problems: list(value.problems, (one) => (text(one.path) && text(one.message) ? { path: one.path as string, line: line(one.line) ?? 1, message: one.message as string } : undefined)),
    files: new Map(list(value.files, (one) => (text(one.path) && text(one.uri) ? [one.path as string, one.uri as string] as const : undefined))),
  };
}

/** What the person chose for every tour, which the host keeps (spec:flows/spec-walkthrough#walk-r7). */
export interface TourSettings {
  /** 1 is the speed of the voice itself. */
  rate?: number;
  /** The `voiceURI` chosen for each language, by its first two letters. */
  voices?: Readonly<Record<string, string>>;
  /** Whether the narration is unfolded. Until they say it, it is with the voice off. */
  isRead?: boolean;
}

export const RATES = [0.8, 1, 1.2, 1.4, 1.6, 2] as const;

/** Only what can be one: a host may have kept it from another version. */
export function readSettings(value: unknown): TourSettings | undefined {
  if (!isRecord(value)) return undefined;
  const { rate, voices, isRead } = value;
  return {
    ...(typeof rate === 'number' && RATES.some((one) => one === rate) ? { rate } : {}),
    ...(isRecord(voices) ? { voices: Object.fromEntries(Object.entries(voices).filter((one): one is [string, string] => typeof one[1] === 'string')) } : {}),
    ...(typeof isRead === 'boolean' ? { isRead } : {}),
  };
}

const languageOf = (tag: string) => tag.toLowerCase().split(/[-_]/)[0]!;

/** The voices of the machine for a language, the ones of its own country first: the others send the text to a server. */
export function voicesFor<V extends { lang: string; localService: boolean }>(all: readonly V[], language: string): V[] {
  const short = languageOf(language);
  const asked = [language.toLowerCase(), `${short}-${short}`];
  const rank = ({ lang }: V) => { const at = asked.indexOf(lang.toLowerCase().replace('_', '-')); return at < 0 ? asked.length : at; };
  return all.filter((voice) => voice.localService && languageOf(voice.lang) === short).map((voice, at) => ({ voice, at })).sort((a, b) => rank(a.voice) - rank(b.voice) || a.at - b.at).map(({ voice }) => voice);
}

export const chosenVoice = ({ voices }: TourSettings, language: string): string | undefined => voices?.[languageOf(language)];
export const withVoice = (settings: TourSettings, language: string, voice: string): TourSettings => ({ ...settings, voices: { ...settings.voices, [languageOf(language)]: voice } });

/**
 * Whether the first slide says what will be told (spec:flows/spec-walkthrough#walk-r17): it has no place of its own on the map. In a tour of
 * before it is one like the others.
 */
export const isOpening = ({ slides }: Pick<TourStory, 'slides'>, slide: TourSlide): boolean => slide === slides[0] && slide.at === undefined && slide.view === 'map';

/** The numbers of the slides that go to each place of the map. */
export function stopsOf({ slides }: Pick<TourStory, 'slides'>): Map<string, number[]> {
  const stops = new Map<string, number[]>();
  slides.forEach(({ at }, index) => { if (at !== undefined) stops.set(at, [...stops.get(at) ?? [], index + 1]); });
  return stops;
}

/** What the host is asked to open. */
export const placeOf = (tour: Tour, { path, from }: Pick<TourSource, 'path' | 'from'>): Place => ({ file: tour.files.get(path) ?? path, line: from ?? 1, column: 1 });

const EN = {
  stakeholder: 'Stakeholder', architect: 'Architect', back: 'Back', next: 'Next', pause: 'Pause', resume: 'Continue', voice: 'Voice', close: 'Close the tour', note: 'Narration', read: 'Read', speed: 'Speed', whichVoice: 'Which voice', stop: 'Slide',
  noVoice: 'There is no local voice for this language', voiceFailed: 'The voice failed', signal: 'No support found', doubt: 'Doubt', doubtHere: 'A doubt here', looked: 'Looked for in', foundBy: 'Found by',
  'no-origin': 'no origin', contradiction: 'contradiction', unsaid: 'not said', left: 'What is left to decide', leftText: 'The story ends here. These are the doubts that came up on the way.',
  leftOne: 'The story ends here. One doubt is left to decide.', leftMany: 'The story ends here. {n} doubts are left to decide.',
  goTo: 'Go to slide', of: 'of', outdated: 'The spec changed since this was written.', problems: 'Problems in the files of the tour',
};
export type TourWords = typeof EN;
const ES: TourWords = {
  stakeholder: 'Stakeholder', architect: 'Arquitecto', back: 'Atrás', next: 'Siguiente', pause: 'Pausa', resume: 'Seguir', voice: 'Voz', close: 'Cerrar el tour', note: 'Narración', read: 'Leer', speed: 'Velocidad', whichVoice: 'Qué voz', stop: 'Parada',
  noVoice: 'No hay voz local para este idioma', voiceFailed: 'La voz ha fallado', signal: 'Sin respaldo', doubt: 'Duda', doubtHere: 'Una duda aquí', looked: 'Buscado en', foundBy: 'Encontrada por',
  'no-origin': 'sin origen', contradiction: 'contradicción', unsaid: 'no se dice', left: 'Lo que queda por decidir', leftText: 'La historia termina aquí. Estas son las dudas que han salido por el camino.',
  leftOne: 'La historia termina aquí. Queda una duda por decidir.', leftMany: 'La historia termina aquí. Quedan {n} dudas por decidir.',
  goTo: 'Ir a la parada', of: 'de', outdated: 'La spec ha cambiado desde que se escribió.', problems: 'Problemas en los ficheros del tour',
};
/** The words of the page around the slides. In English when it does not know the language. */
export const wordsOf = ({ language }: Pick<Tour, 'language'>): TourWords => (/^es\b/i.test(language) ? ES : EN);

/** A piece of a line of Markdown. */
export interface Piece {
  kind: 'text' | 'code' | 'strong' | 'em';
  text: string;
}

const MARKS = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|!?\[([^\]]*)\]\([^)]*\)/g;

/** The little Markdown of a slide: code, bold, italics, and links by their text. */
export function piecesOfLine(source: string): Piece[] {
  const pieces: Piece[] = [];
  const add = (kind: Piece['kind'], value: string) => { if (value !== '') pieces.push({ kind, text: value }); };
  let last = 0;
  for (const match of source.matchAll(MARKS)) {
    add('text', source.slice(last, match.index));
    last = match.index + match[0].length;
    if (match[1] !== undefined) add('code', match[1]);
    else if (match[2] !== undefined) add('strong', match[2]);
    else if (match[3] !== undefined) add('em', match[3]);
    else add('text', match[4] ?? '');
  }
  add('text', source.slice(last));
  return pieces;
}

/** Paragraphs and lists. A line goes on in the next one, as in Markdown. */
export function blocksOf(source: string): { isList: boolean; lines: string[] }[] {
  const blocks: { isList: boolean; lines: string[] }[] = [];
  let isOpen = false;
  for (const row of source.split('\n')) {
    const item = /^\s*[-*+] (.*)$/.exec(row);
    if (row.trim() === '') isOpen = false;
    else if (item) {
      if (isOpen && blocks.at(-1)!.isList) blocks.at(-1)!.lines.push(item[1]!);
      else blocks.push({ isList: true, lines: [item[1]!] });
      isOpen = true;
    } else if (isOpen) blocks.at(-1)!.lines.push(`${blocks.at(-1)!.lines.pop()} ${row.trim()}`);
    else {
      blocks.push({ isList: false, lines: [row.trim()] });
      isOpen = true;
    }
  }
  return blocks;
}

const plain = (row: string) => piecesOfLine(row).map((piece) => piece.text).join('');

/** What the voice reads of a slide: its narration, or the text of one without it. */
export const spokenOf = ({ note, text: body }: Pick<TourSlide, 'note' | 'text'>): string => blocksOf(note || body).flatMap(({ lines }) => lines).map(plain).join('. ').replace(/([.!?:])\. /g, '$1 ');

/** A sentence that is read aloud, and how long to wait after it. */
export interface Said {
  text: string;
  wait: number;
}

/** Between two things that are told, before the next slide, and before it when there was something to think about. */
const [PAUSE, TURN, THINK] = [700, 900, 2500];

const sentencesOf = (text: string, language: string): string[] => {
  const find = (locale: string) => [...new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(text)].map(({ segment }) => segment.trim()).filter(Boolean);
  try { return find(language); } catch { return find('en'); }
};

/**
 * What is read aloud of a slide, sentence by sentence: the narration, and then only the titles of what it has against it. The last slide
 * says how many doubts are left and all their titles (spec:flows/spec-walkthrough#walk-r15).
 */
export function saidOf(tour: Pick<Tour, 'language' | 'doubts'>, slide: TourSlide): Said[] {
  const words = wordsOf(tour);
  const isLeft = slide.view === 'doubts';
  const titles = slide.doubts.map((at) => plain(tour.doubts[at]!.title));
  const main = !isLeft ? spokenOf(slide) : titles.length === 1 ? words.leftOne : words.leftMany.replace('{n}', String(titles.length));
  const after = isLeft ? titles : [...slide.signals.map((signal) => `${words.signal}: ${spokenOf({ note: '', text: signal })}`), ...titles.map((title) => `${words.doubtHere}: ${title}`)];
  const said = sentencesOf(main, tour.language).map((text) => ({ text, wait: 0 }));
  if (said.length > 0) said.at(-1)!.wait = after.length > 0 ? PAUSE : TURN;
  return [...said, ...after.map((text, index) => ({ text, wait: index < after.length - 1 ? PAUSE : THINK }))];
}

/** `bookings.zdl:12-14`. */
export const sourceName = ({ path, from, to }: TourSource): string => `${path.split('/').at(-1)}${from === undefined ? '' : `:${from}${to !== undefined && to !== from ? `-${to}` : ''}`}`;
