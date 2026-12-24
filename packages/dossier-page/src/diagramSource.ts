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

const ASKS = [
  // In a style, a rect or a theme. One of the diagram itself, `url(#id)`, is fine.
  /(?<![\w-])(?:url\s*|image-set|src)\((?!\s*["']?#)/i,
  // The picture of a shape.
  /@\{[\s\S]*?\bimg\b["']?\s*:/i,
  // The icon of an actor or the sprite of a person, when it is an address and not a name.
  /\b(?:icon|sprite|image)["']?\s*[:=]\s*["']?(?:[a-z][\w+.-]*:)?\/\//i,
];

/** Why a diagram is not drawn, or undefined. */
export function refused(source: string): string | undefined {
  if (source.length > MAX_TEXT) return `The diagram is too long: ${source.length} characters, ${MAX_TEXT} at most`;
  const plain = unescaped(source);
  return ASKS.some((ask) => ask.test(source) || ask.test(plain)) ? 'The diagram asks for something outside the document' : undefined;
}

/** A tag in a diagram is the text it is, except the line break. `<<event>>` is not a tag. */
export function withoutTags(source: string): string {
  return source.replace(/(?<!<)<(?!br\s*\/?>)(?=\/?[a-z][^<>]*>?)/gi, '#lt;');
}
