/*
 * The one place where the document and its diagrams become markup. A dossier is made of files someone else may have written, so what
 * is here is what a document needs and nothing else: nothing runs and nothing is fetched. The policy of the page is a second
 * barrier, and the exported file carries its own.
 */
import DOMPurify from 'dompurify';

/** Inside the document, the web, mail, and the path of a file from the dossier, which is for the host to open (spec:flows/dossier#dos-r28). */
export const LINK = /^(?:#|https?:\/\/|mailto:|(?![a-z][\w+.-]*:|[\\/]))/i;

const DOCUMENT = {
  ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'strong', 'em', 's', 'code', 'pre', 'blockquote', 'a',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'details', 'summary'],
  ALLOWED_ATTR: ['href', 'open', 'start', 'class', 'title', 'data-anchor'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOWED_URI_REGEXP: LINK,
  // The others are checked as if they were addresses.
  ADD_URI_SAFE_ATTR: ['open', 'start', 'title', 'data-anchor'],
  RETURN_DOM_FRAGMENT: true as const,
};

/** The places of a long name where a line may end: its words, and every 20 characters of what has none. */
const JOINTS = /(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=[._/,(<-])(?=[\p{L}\d])/u;

export function piecesOf(text: string): string[] {
  return text.split(/(\s+)/).flatMap((word) => (word.length <= 16 ? [word] : word.split(JOINTS).flatMap((piece) => piece.match(/[\s\S]{1,20}/gu) ?? [])));
}

/** Names of a table break at their words, when the column is full, and not anywhere. */
function breakable(cell: Element): void {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    const pieces = piecesOf(text.data).filter(Boolean);
    if (pieces.length < 2) continue;
    const joints = pieces.flatMap((piece, index) => (index === 0 || /\s$/.test(pieces[index - 1]!) || /^\s/.test(piece) ? [piece] : [document.createElement('wbr'), piece]));
    text.replaceWith(...joints);
  }
}

export function sanitizeDocument(html: string): DocumentFragment {
  const fragment = DOMPurify.sanitize(html, DOCUMENT);
  for (const link of fragment.querySelectorAll('a:not([href])')) link.replaceWith(...link.childNodes);
  for (const table of fragment.querySelectorAll('table')) {
    // A wide table scrolls by itself, and the page does not.
    const frame = document.createElement('div');
    frame.className = 'dossier-table';
    table.replaceWith(frame);
    frame.append(table);
    for (const cell of table.querySelectorAll('td')) breakable(cell);
  }
  return fragment;
}

const LOCAL = /^#[\w.:-]+$/;

/** CSS that can only point inside the document. An escape could spell anything, so a style with one is dropped. */
function safeCss(css: string): string {
  if (/\\|@import|expression\s*\(|image-set|src\s*\(/i.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) return '';
  // A quoted address may hold the other quote, and a bracket.
  return css.replace(/url\s*\((?:\s*(?:"([^"]*)"|'([^']*)')\s*\)|([^)]*)\)?)/gi, (_whole, double?: string, single?: string, plain?: string) => {
    const target = (double ?? single ?? plain ?? '').trim();
    return LOCAL.test(target) ? `url(${target})` : 'none';
  });
}

const SVG = 'http://www.w3.org/2000/svg';
const LINE = 18.4;

/** What is written in some HTML, by lines, with what is `code` apart: only its text and its line breaks count. */
function linesOf(html: Element): { text: string; code: boolean }[] {
  const lines = [{ text: '', code: false }];
  const read = (node: Node, code: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const line = lines[lines.length - 1]!;
      line.text += node.nodeValue ?? '';
      line.code ||= code;
    } else if (node instanceof Element && node.localName === 'br') lines.push({ text: '', code });
    else for (const child of node.childNodes) read(child, code || (node as Element).localName === 'code');
  };
  read(html, false);
  while (lines.length > 1 && lines[lines.length - 1]!.text.trim() === '') lines.pop();
  return lines;
}

/**
 * The boxes of an event model as text of the drawing: Mermaid writes them as HTML in a `foreignObject` whatever its configuration says, and no HTML
 * goes through (spec:flows/dossier#dos-r26). They are light in every theme, so their text is dark.
 */
function boxesAsText(svg: Element): void {
  for (const html of svg.querySelectorAll('.em-box > foreignObject')) {
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => parseFloat(html.getAttribute(name) ?? '') || 0) as [number, number, number, number];
    const lines = linesOf(html);
    const longest = Math.max(1, ...lines.filter((line) => line.code).map((line) => line.text.length));
    const group = document.createElementNS(SVG, 'g');
    lines.forEach(({ text, code }, index) => {
      if (text.trim() === '') return;
      const line = document.createElementNS(SVG, 'text');
      line.textContent = text;
      line.setAttribute('x', String(code ? x : x + width / 2));
      line.setAttribute('y', String(y + height / 2 + (index - (lines.length - 1) / 2) * LINE));
      line.setAttribute('dominant-baseline', 'central');
      line.setAttribute('fill', '#111111');
      // A letter of a monospaced font is 0.6 of its size wide, and Mermaid does not measure the data.
      if (code) line.setAttribute('style', `font-family: monospace; font-size: ${Math.min(14, Math.floor((width / longest / 0.6) * 10) / 10)}px`);
      else line.setAttribute('style', 'font-weight: bold; text-anchor: middle');
      group.append(line);
    });
    html.replaceWith(group);
  }
}

/** Mermaid sanitises what it draws. This does not trust it: no script, no link, no picture, no address outside the drawing. */
export function sanitizeSvg(markup: string): SVGSVGElement {
  // In a document that is not on the page, nothing of it is asked for.
  const drawn = new DOMParser().parseFromString(markup, 'text/html').body;
  boxesAsText(drawn);
  const clean = DOMPurify.sanitize(drawn.innerHTML, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['style'],
    ADD_ATTR: ['dominant-baseline', 'marker-start', 'marker-end', 'marker-mid', 'marker-width', 'marker-height'],
    FORBID_TAGS: ['foreignObject', 'image', 'feImage', 'script', 'use', 'animate', 'animateTransform', 'animateMotion', 'set'],
    RETURN_DOM_FRAGMENT: true,
  });
  const svg = clean.querySelector('svg');
  if (!svg) throw new Error('Mermaid returned no diagram');
  for (const link of svg.querySelectorAll('a')) link.replaceWith(...link.childNodes);
  for (const element of [svg, ...svg.querySelectorAll('*')]) {
    if (element.localName === 'style') element.textContent = safeCss(element.textContent ?? '');
    for (const attribute of [...element.attributes]) {
      const { localName, value } = attribute;
      if ((localName === 'href' || localName === 'src') && !LOCAL.test(value)) element.removeAttributeNode(attribute);
      else if (localName === 'style' || /url\(/i.test(value)) attribute.value = safeCss(value);
    }
  }
  return svg;
}

const REFERENCES = ['aria-labelledby', 'aria-describedby'];

/**
 * Every id of a diagram with `prefix` before it, and what points to it: Mermaid repeats ids such as `arrowhead` in every diagram, and a
 * document has many.
 */
export function uniqueIds(svg: SVGSVGElement, prefix: string): void {
  const elements = [svg, ...svg.querySelectorAll('*')];
  const ids = new Set(elements.map((element) => element.id).filter(Boolean));
  const renamed = (id: string) => (ids.has(id) ? prefix + id : id);
  // In CSS, `#abc` may be a colour as well: no id of Mermaid reads as one.
  const inCss = (css: string) => css.replace(/#([A-Za-z_][\w-]*)/g, (whole, id: string) => (/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(id) ? whole : `#${renamed(id)}`));
  const inUrls = (value: string) => value.replace(/url\(\s*(["']?)#([^"')]+)\1\s*\)/g, (_whole, _quote, id: string) => `url(#${renamed(id.trim())})`);
  for (const element of elements) {
    if (element.localName === 'style') element.textContent = inUrls(inCss(element.textContent ?? ''));
    for (const attribute of [...element.attributes]) {
      if (attribute.localName === 'id') attribute.value = prefix + attribute.value;
      else if (attribute.localName === 'href' && attribute.value.startsWith('#')) attribute.value = `#${renamed(attribute.value.slice(1))}`;
      else if (REFERENCES.includes(attribute.localName)) attribute.value = attribute.value.split(/\s+/).map(renamed).join(' ');
      else if (attribute.value.includes('url(')) attribute.value = inUrls(attribute.value);
    }
  }
}
