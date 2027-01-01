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

/** What the host is asked to open. */
export const placeOf = (tour: Tour, { path, from }: Pick<TourSource, 'path' | 'from'>): Place => ({ file: tour.files.get(path) ?? path, line: from ?? 1, column: 1 });

const EN = {
  stakeholder: 'Stakeholder', architect: 'Architect', back: 'Back', next: 'Next', pause: 'Pause', resume: 'Continue', voice: 'Voice', close: 'Close the tour', note: 'Note',
  noVoice: 'There is no local voice for this language', voiceFailed: 'The voice failed', signal: 'No support found', doubt: 'Doubt', looked: 'Looked for in', foundBy: 'Found by',
  'no-origin': 'no origin', contradiction: 'contradiction', unsaid: 'not said', left: 'What is left to decide', leftText: 'The story ends here. These are the doubts that came up on the way.',
  goTo: 'Go to slide', of: 'of', outdated: 'The spec changed since this was written.', problems: 'Problems in the files of the tour',
};
export type TourWords = typeof EN;
const ES: TourWords = {
  stakeholder: 'Stakeholder', architect: 'Arquitecto', back: 'Atrás', next: 'Siguiente', pause: 'Pausa', resume: 'Seguir', voice: 'Voz', close: 'Cerrar el tour', note: 'Nota',
  noVoice: 'No hay voz local para este idioma', voiceFailed: 'La voz ha fallado', signal: 'Sin respaldo', doubt: 'Duda', looked: 'Buscado en', foundBy: 'Encontrada por',
  'no-origin': 'sin origen', contradiction: 'contradicción', unsaid: 'no se dice', left: 'Lo que queda por decidir', leftText: 'La historia termina aquí. Estas son las dudas que han salido por el camino.',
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

/** What the voice reads: the note, or the text of a slide without one. */
export const spokenOf = ({ note, text: body }: Pick<TourSlide, 'note' | 'text'>): string => blocksOf(note || body).flatMap(({ lines }) => lines).map((row) => piecesOfLine(row).map((piece) => piece.text).join('')).join('. ').replace(/([.!?:])\. /g, '$1 ');

/** `bookings.zdl:12-14`. */
export const sourceName = ({ path, from, to }: TourSource): string => `${path.split('/').at(-1)}${from === undefined ? '' : `:${from}${to !== undefined && to !== from ? `-${to}` : ''}`}`;
