/*
 * The Markdown of a dossier as HTML, cut at its headings so that a new version only changes the sections that differ. Pure: no DOM.
 *
 * The same rules as the preview of the VS Code extension (spec:zenwave-platform-vscode/model-preview#mp-r21): raw HTML is text, except
 * the exact lines dsl-docs writes for a collapsed block, and what comes out is still sanitised before it reaches the page (sanitize.ts).
 * One more exception: `<br>`, which dsl-docs writes between the lines of a table cell.
 */
import MarkdownIt from 'markdown-it';
import { slugs } from './anchors.ts';

export interface DocHeading {
  level: number;
  /** Its Markdown source. */
  source: string;
  /** Without the marks of the Markdown. */
  text: string;
  anchor: string;
}

export interface DocSection {
  /** Not sanitised. Two sections with the same HTML are the same. */
  html: string;
  /** Tells the section from the others when its HTML changed: its heading, under the ones above it, and which of the same it is. */
  key: string;
}

export interface DossierDocument {
  sections: DocSection[];
  headings: DocHeading[];
  /** The source of each diagram, in order. */
  diagrams: string[];
}

const COLLAPSIBLE_LINES = new Set(['<details>', '<details open>', '</details>', '</summary>']);

/** `<summary>text</summary>` as its own line. The text is not empty and has no markup. */
function isSummaryLine(line: string): boolean {
  if (!line.startsWith('<summary>') || !line.endsWith('</summary>')) return false;
  const text = line.slice('<summary>'.length, -'</summary>'.length);
  return text.trim().length > 0 && !/[<>]/.test(text);
}

const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });

// One exact line, and only at the top level. Silent, so a following line can end a paragraph.
markdown.block.ruler.before('html_block', 'dossier_collapsible', (state, startLine, endLine, silent) => {
  if (startLine >= endLine) return false;
  const line = state.src.slice(state.bMarks[startLine], state.eMarks[startLine]);
  if (!COLLAPSIBLE_LINES.has(line) && !isSummaryLine(line)) return false;
  if (silent) return true;
  if (state.parentType !== 'root') return false;
  state.line = startLine + 1;
  const token = state.push('html_block', '', 0);
  token.content = `${line}\n`;
  token.map = [startLine, state.line];
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote'] });

markdown.inline.ruler.before('html_inline', 'dossier_break', (state, silent) => {
  if (!state.src.startsWith('<br>', state.pos)) return false;
  if (!silent) state.push('hardbreak', 'br', 0);
  state.pos += '<br>'.length;
  return true;
});

// Nothing of a dossier loads anything: an image is its text.
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index]!.content);

markdown.core.ruler.push('dossier_heading_anchors', (state) => {
  const headings = state.tokens.flatMap((open, index) => (open.type === 'heading_open' ? [{ open, source: state.tokens[index + 1]?.content ?? '' }] : []));
  const anchors = slugs(headings.map((heading) => heading.source));
  headings.forEach(({ open, source }, index) => {
    open.meta = { source, anchor: anchors[index] };
    if (anchors[index]) open.attrSet('data-anchor', anchors[index]!);
  });
});

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&nbsp;': ' ' };

function plainText(source: string): string {
  return source.replace(/`/g, '').replace(/\\([!-/:-@[-`{-~])/g, '$1').replace(/&(?:lt|gt|amp|quot|nbsp);/g, (entity) => ENTITIES[entity]!);
}

export function parseDossier(content: string): DossierDocument {
  const env = {};
  const tokens = markdown.parse(content, env);
  const headings: DocHeading[] = [];
  const sections: DocSection[] = [];
  const diagrams: string[] = [];
  const path: string[] = [];
  const keys = new Map<string, number>();
  let from = 0;
  let key = '';
  let folded = 0;
  const close = (to: number) => {
    if (to > from) sections.push({ html: markdown.renderer.render(tokens.slice(from, to), markdown.options, env), key });
    from = to;
  };
  tokens.forEach((token, index) => {
    if (token.type === 'heading_open') {
      const { source, anchor } = token.meta as { source: string; anchor: string };
      const level = Number(token.tag.slice(1));
      headings.push({ level, source, text: plainText(source), anchor });
      // A heading inside a list or a collapsed block starts no section: the block would be cut in two.
      if (token.level > 0 || folded > 0) return;
      close(index);
      path.length = Math.min(path.length, level - 1);
      path[level - 1] = source;
      const named = Array.from(path, (part) => part ?? '').join('\n');
      const times = keys.get(named) ?? 0;
      keys.set(named, times + 1);
      key = `${named}\n${times}`;
    } else if (token.type === 'html_block') {
      if (token.content.startsWith('<details')) folded += 1;
      if (token.content.startsWith('</details') && folded > 0) folded -= 1;
    } else if (token.type === 'fence' && token.info.trim().split(/\s+/)[0] === 'mermaid') {
      diagrams.push(token.content);
    }
  });
  close(tokens.length);
  return { sections, headings, diagrams };
}

/** The fenced blocks the page draws, in the HTML of a section. */
export const DIAGRAM_SELECTOR = 'pre > code.language-mermaid';
