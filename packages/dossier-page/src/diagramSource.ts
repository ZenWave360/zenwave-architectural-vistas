/*
 * What is done to the source of a diagram before Mermaid sees it. Pure. Mermaid sanitises what it draws, but it first draws it in the page
 * to measure it, and a picture is asked for then.
 */

/** The longest text and the most edges Mermaid gets. Its own limits, 50,000 and 500, are too few for a flow with everything in it. */
export const MAX_TEXT = 500_000;
export const MAX_EDGES = 2_000;

/** A character written as an escape of CSS, JSON or YAML is that character. */
function unescaped(text: string): string {
  const character = (_escape: string, hex: string) => {
    const code = parseInt(hex, 16);
    return code > 0x10ffff ? ' ' : String.fromCodePoint(code);
  };
  return text.replace(/\\u([\da-f]{4})/gi, character).replace(/\\x([\da-f]{2})/gi, character).replace(/\\([\da-f]{1,6})\s?/gi, character).replace(/\\(.)/g, '$1');
}

// A picture of a style. One of the diagram itself, `url(#id)`, is fine.
const PICTURE = /(?<![\w-])(?:url\s*|image-set|src)\((?!\s*["']?#)/i;
// The value of an icon or a sprite when it is an address and not a name.
const ADDRESS = /\b(?:icon|sprite)["']?\s*[:=]\s*["']?(?:[a-z][\w+.-]*:)?\/\//i;
const SHAPE_PICTURE = /\bimg\b["']?\s*:/i;

/** The words Mermaid uses to take out a directive, which may be in the middle of a line. */
const DIRECTIVE = /%%\{\s*(?:\w+\s*:|\w+)\s*(?:\w+|(?:(?!\}%%).|\r?\n)*)?\s*(?:\}%%)?/gi;
/** Up to the last fence, as Mermaid reads it. */
const FRONT_MATTER = /^\s*---[^\S\n]*\n[\s\S]*\n[^\S\n]*---/;
/** The data of a shape: a brace in double quotes does not close it. */
const SHAPE = /@\{(?:"[^"]*"|[^"}])*/g;

/** Data without its texts, which may talk of an `img:`. Left as it is when YAML may read the quotes in another way. */
const withoutValues = (data: string) => (/['#|>\\]/.test(data) ? data : data.replace(/:\s*"[^"\n]*"/g, ': ""'));

const SEQUENCE = /^\s*sequenceDiagram\b/i;
/** Where a statement of a sequence starts: a few may be in one line, and what follows a colon is a message. A brace ends an `accDescr`. */
const statement = (rest: string) => new RegExp(`(?:^|[;}])\\s*(?:(?:end|autonumber|off|\\d+)\\s+)*${rest}`, 'gim');

/** What a diagram says of its own look, by its kind. Everything else in it is text, which may talk about `url(orderId)`. */
function looks(body: string): RegExp[] {
  // In these two a style is a statement of its own; in the others one may follow another in the same line.
  if (/^\s*(?:graph|flowchart)\b/i.test(body)) return [/(?:^|[;}])\s*(?:style|classDef|linkStyle)\b.*/gim];
  if (SEQUENCE.test(body)) return [statement('(?:rect|box)\\b.*')];
  if (/^\s*C4/i.test(body)) return [/\bUpdate\w*Style\b[\s\S]*/gi, /\$\w+\s*=.*/g];
  return [/\b(?:style|classDef|linkStyle)\b[^\n:]*:.*/gi, /\bcolor\s*:.*/gi];
}

/** Whether Mermaid would ask for something to draw it. Only what is written where it takes a style, a theme or a picture is looked at. */
function asks(source: string): boolean {
  const text = source.replace(/\r\n?/g, '\n');
  const front = FRONT_MATTER.exec(text)?.[0] ?? '';
  const body = text.slice(front.length).replace(DIRECTIVE, '').replace(/^\s*%%.*\n?/gm, '');
  const found = (ask: RegExp, pieces: Iterable<string>) => [...pieces].some((piece) => ask.test(piece) || ask.test(unescaped(piece)));
  const all = (pattern: RegExp) => (body.match(pattern) ?? []);
  return found(PICTURE, [front.replace(/^title:(?!\s*[&!|>{[]).*/m, ''), ...(text.match(DIRECTIVE) ?? []), ...looks(body).flatMap(all)])
    || found(SHAPE_PICTURE, all(SHAPE).map(withoutValues))
    // The details of a participant are read from any element of the page, which may be of the document.
    || (SEQUENCE.test(body) && all(statement('details\\b')).length > 0)
    || found(ADDRESS, [...all(statement('properties\\b.*')), ...all(/\$sprite\b.*/gi)]);
}

/** Why a diagram is not drawn, or undefined. */
export function refused(source: string): string | undefined {
  if (source.length > MAX_TEXT) return `The diagram is too long: ${source.length} characters, ${MAX_TEXT} at most`;
  return asks(source) ? 'The diagram asks for something outside the document' : undefined;
}

/** A tag in a diagram is the text it is, except the line break. `<<event>>` is not a tag. */
export function withoutTags(source: string): string {
  return source.replace(/(?<!<)<(?!br\s*\/?>)(?=\/?[a-z][^<>]*>?)/gi, '#lt;');
}

/**
 * The codes of characters of a diagram, `#40;` for a parenthesis, as one character of private use each: Mermaid leaves them to the browser, which
 * reads them only in HTML labels. Only the printable ones of ASCII and Latin-1, which is what dsl-kotlin writes.
 */
export const hideCodes = (source: string): string =>
  source.replace(/#(\d{2,3});/g, (code, digits: string) => (Number(digits) >= 32 && Number(digits) < 256 ? String.fromCharCode(0xe000 + Number(digits)) : code));

/** The characters again, for text that is written as text and never as markup. */
export const showCodes = (text: string): string => text.replace(/[\ue020-\ue0ff]/g, (hidden) => String.fromCharCode(hidden.charCodeAt(0) - 0xe000));
