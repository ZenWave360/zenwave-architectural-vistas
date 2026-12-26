/* What the page says of a field or a place. The names and the titles come in the graph. */
import type { Field, Finding, Graph, Place, View } from './types.ts';

/** What kind of thing goes in a box, without an example of it (spec:flows/navigation-map#nav-r11). */
export function hintOf({ type, isList, values }: Pick<Field, 'type' | 'isList' | 'values'>): string {
  if (values.length > 0) return `${isList ? 'some of' : 'one of'} ${values.join(', ')}`;
  if (isList) return type && type !== 'String' ? `a list of ${type}` : 'a list';
  switch (type) {
    case undefined: case 'String': case 'TextBlob': return 'text';
    case 'Boolean': case 'boolean': return 'yes or no';
    case 'Integer': case 'int': case 'Long': case 'long': case 'BigDecimal': case 'Float': case 'float': case 'Double': case 'double': return 'a number';
    case 'LocalDate': return 'a date';
    case 'LocalDateTime': case 'ZonedDateTime': case 'Instant': case 'OffsetDateTime': case 'Date': return 'a date and time';
    case 'LocalTime': return 'a time';
    case 'Duration': return 'a length of time';
    default: return type;
  }
}

/** The columns of a list, or the first fields of a detail. What is only of the system goes last: it is seldom on a screen. */
export function shownFields({ output }: Pick<View, 'output'>, most: number): { fields: Field[]; rest: Field[] } {
  const technical = (field: Field) => /(^|[a-z])(id|Id|Ids|version|Version)$/.test(field.name) || /^(created|lastModified|updated)(Date|By|At)$/.test(field.name);
  const weight = (field: Field) => (technical(field) ? 2 : 0) + (field.required ? 0 : 1);
  const chosen = new Set([...output].sort((a, b) => weight(a) - weight(b)).slice(0, most));
  return { fields: output.filter((field) => chosen.has(field)), rest: output.filter((field) => !chosen.has(field)) };
}

/** Of a list whose fields are not known, its type: `Booking[]`. */
export const listType = ({ type }: Pick<Field, 'type'>): string => (type ? (type.endsWith('[]') ? type : `${type}[]`) : 'a list');

/** `citizen-booking.md:21`, of a path or a URI. */
export function placeName({ file, line }: Pick<Place, 'file'> & { line?: number }): string {
  const last = file.split(/[\\/]/).filter(Boolean).at(-1) ?? file;
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // Not a URI: the name as it is.
  }
  return line === undefined ? name : `${name}:${line}`;
}

export const SEVERITIES = [
  { severity: 'error', title: 'Errors', mark: '✕' },
  { severity: 'warning', title: 'Warnings', mark: '!' },
  { severity: 'info', title: 'Information', mark: 'i' },
] as const;

/** The card a finding is about: its action, its screen, or the service that is in no journey. */
export function cardOf(finding: Finding, graph: Graph): string | undefined {
  if (finding.action && graph.actions.some((action) => action.id === finding.action)) return finding.action;
  if (finding.screen && graph.screens.some((screen) => screen.id === finding.screen)) return finding.screen;
  return graph.unused.find((unused) => unused.id === finding.unused)?.id;
}

/** The pieces of a name that go on the same line: `FacilityCatalogService` goes on below at one of its words. */
export const piecesOf = (name: string): string[] => name.split(/(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=[._/])/u);

/** About how wide a text is, in the size of its letters. Rather more than less: the font is the one of the host. */
function widthOf(text: string): number {
  let width = 0;
  for (const letter of text) width += /[fijlrt.,:;'|!()I]/.test(letter) ? 0.38 : /[mwMW@]/.test(letter) ? 0.95 : /[\p{Lu}_%&]/u.test(letter) ? 0.72 : 0.61;
  return width;
}

/** The largest letters of a name from afar, and the least that can be read. */
export const LARGEST = 60;
const SMALLEST = 16;
/** Of a line, in the size of its letters. As in `.nm-far` of page.css. */
const LINE = 1.12;

/** The lines of a name in a room as wide as so many letters. */
function linesOf(name: string, room: number): number {
  let lines = 1;
  let used = 0;
  for (const word of name.trim().split(/\s+/)) {
    piecesOf(word).forEach((piece, index) => {
      const width = widthOf(piece);
      const gap = index === 0 && used > 0 ? 0.3 : 0;
      if (used > 0 && used + gap + width > room) {
        lines += 1;
        used = 0;
      }
      // One wider than the room goes on below, wherever it is.
      const own = Math.ceil(width / room - 0.001);
      lines += Math.max(0, own - 1);
      used = own > 1 ? room : used + (used > 0 ? gap : 0) + width;
    });
  }
  return lines;
}

/**
 * How a name is whole from afar: the largest letters with which its longest word is in one line of `room`, and its lines in `most`, and how
 * high they are then. Only a name for which nothing can be read that way is higher, or has a word in two lines.
 */
export function fittingName(name: string, room: number, most: number): { size: number; height: number } {
  const longest = Math.max(1, ...name.split(/\s+/).flatMap(piecesOf).map(widthOf));
  let size = Math.max(SMALLEST, Math.min(LARGEST, Math.floor(room / longest)));
  const height = () => Math.ceil(linesOf(name, room / size) * size * LINE);
  while (size > SMALLEST && height() > most) size -= 1;
  return { size, height: height() };
}
