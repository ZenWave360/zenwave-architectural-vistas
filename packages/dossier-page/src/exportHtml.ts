/*
 * The dossier as one HTML file (spec:flows/dossier#dos-r19): its style and its diagrams are in it, it has no script and asks for nothing. Always
 * light, whatever the theme of the page is, because it is read on paper and by other people.
 */
import type { Diagrams } from './diagrams.ts';
import documentCss from './document.css?raw';
import exportCss from './export.css?raw';
import { DIAGRAM_SELECTOR, parseDossier } from './markdown.ts';
import { failedDiagram } from './preview.ts';
import { sanitizeDocument, uniqueIds } from './sanitize.ts';

export interface HtmlExport {
  content: string;
  /** How many diagrams are there as text. */
  failed: number;
}

export interface HtmlExportOptions {
  title: string;
  diagrams: Diagrams;
  signal: AbortSignal;
  onProgress(done: number, total: number): void;
}

// The file may be opened from a server or sent by mail: whatever is in it, the browser asks for nothing.
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Rejects with an AbortError when it is cancelled. */
export async function exportHtml(content: string, { title, diagrams, signal, onProgress }: HtmlExportOptions): Promise<HtmlExport> {
  const parsed = parseDossier(content);
  const main = document.createElement('main');
  main.className = 'dossier-document';
  for (const { html } of parsed.sections) {
    const section = document.createElement('section');
    section.append(sanitizeDocument(html));
    main.append(section);
  }
  for (const heading of main.querySelectorAll<HTMLElement>('[data-anchor]')) {
    heading.id = heading.dataset.anchor!;
    delete heading.dataset.anchor;
  }
  for (const link of main.querySelectorAll('a[href]')) if (!link.getAttribute('href')!.startsWith('#')) link.setAttribute('rel', 'noopener noreferrer');
  const fences = [...main.querySelectorAll(DIAGRAM_SELECTOR)];
  let failed = 0;
  for (const [index, code] of fences.entries()) {
    onProgress(index, fences.length);
    const source = code.textContent ?? '';
    const figure = document.createElement('figure');
    figure.className = 'dossier-diagram';
    try {
      const svg = await diagrams.draw(source, 'light', { signal });
      // An anchor of a heading is never upper case, so no id of a diagram is one.
      uniqueIds(svg, `D${index + 1}-`);
      svg.setAttribute('role', 'img');
      const heading = code.closest('section')?.querySelector('h1, h2, h3, h4, h5, h6')?.textContent;
      svg.setAttribute('aria-label', heading ? `Diagram: ${heading}` : 'Diagram');
      figure.append(svg);
    } catch (error) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      failed += 1;
      figure.append(...failedDiagram(source, undefined));
      console.warn(`Diagram ${index + 1} is exported as text: ${error instanceof Error ? error.message : String(error)}`);
    }
    code.parentElement!.replaceWith(figure);
  }
  signal.throwIfAborted();
  onProgress(fences.length, fences.length);
  // The one of a link stays: it says what the name is.
  for (const element of main.querySelectorAll('[title]:not(a)')) element.removeAttribute('title');
  if (failed > 0) {
    const notice = document.createElement('p');
    notice.className = 'dossier-notice';
    notice.textContent = `${failed} of ${fences.length} diagrams could not be drawn. Their source is in their place, as text.`;
    main.prepend(notice);
  }
  return {
    failed,
    content: `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${escape(POLICY)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escape(title)}</title>
<link rel="icon" href="data:,">
<style>
${documentCss}
${exportCss}
</style>
</head>
<body>
${main.outerHTML}
</body>
</html>
`,
  };
}
