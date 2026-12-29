/*
 * Draws Mermaid diagrams one at a time, so the page answers between two. Mermaid is a file of its own, loaded by the first diagram.
 */
import { hideCodes, MAX_EDGES, MAX_TEXT, refused, showCodes, withoutTags } from './diagramSource.ts';
import { sanitizeSvg } from './sanitize.ts';

export type DiagramTheme = 'light' | 'dark';

interface Mermaid {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

// Mermaid measures the text where it draws it and the export is read on another machine: fonts with the same widths in all of them.
const FONT = 'Arial, "Liberation Sans", Helvetica, sans-serif';
const CACHED = 400;

// What a diagram cannot change of itself: `themeCSS` and the HTML labels could ask for something out of the page. dsl-views sets `themeVariables`.
const LOCKED = ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'dompurifyConfig', 'htmlLabels', 'themeCSS', 'fontFamily', 'altFontFamily'];

let loading: Promise<Mermaid> | undefined;

function loadMermaid(): Promise<Mermaid> {
  loading ??= new Promise<Mermaid>((resolve, reject) => {
    const found = () => (window as unknown as { mermaid?: Mermaid }).mermaid;
    // An element with the id "mermaid" would be `window.mermaid` too: look for the function.
    if (typeof found()?.render === 'function') return resolve(found()!);
    const asset = document.querySelector<HTMLLinkElement>('link[data-asset="mermaid"]');
    if (!asset) return reject(new Error('The page has no Mermaid bundle'));
    const script = document.createElement('script');
    script.src = asset.href;
    const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
    if (nonce) script.nonce = nonce;
    script.onload = () => (typeof found()?.render === 'function' ? resolve(found()!) : reject(new Error('The Mermaid bundle did not define mermaid')));
    script.onerror = () => reject(new Error('The Mermaid bundle could not be loaded'));
    document.head.append(script);
  });
  // A failed load can be tried again by the next diagram.
  loading.catch(() => { loading = undefined; });
  return loading;
}

interface Job {
  source: string;
  theme: DiagramTheme;
  urgent: boolean;
  signal: AbortSignal | undefined;
  resolve(svg: SVGSVGElement): void;
  reject(error: unknown): void;
}

/** How far a diagram may shrink to fit: Mermaid writes at 16 px. */
const LEGIBLE = 0.5;

export class Diagrams {
  private readonly cache = new Map<string, SVGSVGElement | Error>();
  private jobs: Job[] = [];
  private running = false;
  private configured: DiagramTheme | undefined;
  private count = 0;

  /**
   * A diagram, its ids not yet unique in the page (see uniqueIds). `urgent` goes before what is waiting. Rejects with the message of Mermaid
   * when the source is wrong, and with an AbortError when `signal` says so before its turn.
   */
  draw(source: string, theme: DiagramTheme, { urgent = false, signal }: { urgent?: boolean; signal?: AbortSignal } = {}): Promise<SVGSVGElement> {
    return new Promise<SVGSVGElement>((resolve, reject) => {
      this.jobs.push({ source, theme, urgent, signal, resolve, reject });
      void this.run();
    });
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    while (this.jobs.length > 0) {
      const next = Math.max(0, this.jobs.findIndex((job) => job.urgent));
      const [job] = this.jobs.splice(next, 1);
      if (job!.signal?.aborted) {
        job!.reject(new DOMException('Cancelled', 'AbortError'));
        continue;
      }
      try {
        job!.resolve(await this.drawn(job!));
      } catch (error) {
        job!.reject(error);
      }
    }
    this.running = false;
  }

  private async drawn({ source, theme }: Job): Promise<SVGSVGElement> {
    const key = `${theme}\n${source}`;
    let result = this.cache.get(key);
    if (!result) {
      const mermaid = await loadMermaid();
      // A diagram is one long task: let the page paint and answer before it.
      await new Promise((resolve) => setTimeout(resolve));
      result = await this.render(mermaid, source, theme);
      if (this.cache.size >= CACHED) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, result);
    }
    if (result instanceof Error) throw result;
    return result.cloneNode(true) as SVGSVGElement;
  }

  private async render(mermaid: Mermaid, source: string, theme: DiagramTheme): Promise<SVGSVGElement | Error> {
    const reason = refused(source);
    if (reason) return new Error(reason);
    if (this.configured !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        secure: LOCKED,
        maxTextSize: MAX_TEXT,
        maxEdges: MAX_EDGES,
        dompurifyConfig: { FORBID_TAGS: ['img', 'image', 'style', 'link', 'a', 'video', 'audio', 'iframe', 'object', 'svg'], FORBID_ATTR: ['src', 'srcset', 'style', 'href'] },
        suppressErrorRendering: true,
        theme: theme === 'dark' ? 'dark' : 'default',
        fontFamily: FONT,
        // Text, not HTML in a foreignObject: smaller, selectable, and nothing to sanitise as a page.
        htmlLabels: false,
        // As text a label is cut inside a word when it does not fit, and the names of the models are long.
        flowchart: { htmlLabels: false, wrappingWidth: 280 },
        class: { htmlLabels: false },
      });
      this.configured = theme;
    }
    this.count += 1;
    const id = `dossier-diagram-${this.count}`;
    try {
      const svg = sanitizeSvg((await mermaid.render(id, hideCodes(withoutTags(source)))).svg);
      const texts = document.createTreeWalker(svg, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) if (texts.currentNode.parentElement?.localName !== 'style') texts.currentNode.nodeValue = showCodes(texts.currentNode.nodeValue ?? '');
      // Some errors are a picture of one, not an exception.
      if (svg.getAttribute('aria-roledescription') === 'error') return new Error('Mermaid could not draw it');
      // Mermaid writes the natural width as the greatest one. A wide diagram scrolls before its text is too small to read.
      svg.style.minWidth = `${Math.round((parseFloat(svg.style.maxWidth) || 0) * LEGIBLE)}px`;
      return svg;
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    } finally {
      for (const stray of document.querySelectorAll(`body > #d${id}, body > #${id}`)) stray.remove();
    }
  }
}
