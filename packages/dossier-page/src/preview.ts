/*
 * The document on the screen. It is kept by hand, not by React: a new version changes only the sections that differ, so the others keep
 * their diagrams and their open blocks, and the reader stays at the same line.
 */
import { DIAGRAM_SELECTOR, type DossierDocument } from './markdown.ts';
import type { Diagrams, DiagramTheme } from './diagrams.ts';
import { sanitizeDocument, uniqueIds } from './sanitize.ts';

interface Shown {
  html: string;
  key: string;
  element: HTMLElement;
}

export interface PreviewOptions {
  /** The element that scrolls. */
  root: HTMLElement;
  diagrams: Diagrams;
  theme: DiagramTheme;
  /** A link out of the document: to the web, or to a file by its path. The title says which element of the design it is, if any. */
  onLink(href: string, title: string | null): void;
}

export class Preview {
  private shown: Shown[] = [];
  private theme: DiagramTheme;
  /** Which collapsed blocks the reader opened or closed, also of sections that are gone: they may come back. */
  private readonly folds = new Map<string, boolean>();
  private readonly visible: IntersectionObserver;
  private readonly sources = new WeakMap<Element, string>();
  private drawn = 0;

  constructor(private readonly options: PreviewOptions) {
    const { root } = options;
    this.theme = options.theme;
    // Two screens ahead, so that reading does not wait for a diagram.
    this.visible = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) if (isIntersecting) this.drawDiagram(target as HTMLElement);
    }, { root, rootMargin: '1200px 0px' });
    root.addEventListener('click', this.onClick);
    root.addEventListener('auxclick', this.onClick);
  }

  dispose(): void {
    this.visible.disconnect();
    this.options.root.removeEventListener('click', this.onClick);
    this.options.root.removeEventListener('auxclick', this.onClick);
    this.options.root.replaceChildren();
  }

  show(document: DossierDocument): void {
    const { root } = this.options;
    const kept = this.reading();
    const focused = this.focused();
    const byHtml = new Map<string, Shown[]>();
    for (const section of this.shown) byHtml.set(section.html, [...(byHtml.get(section.html) ?? []), section]);
    const next = document.sections.map(({ html, key }): Shown => {
      const same = byHtml.get(html);
      // The one with the same key first: two sections may read the same.
      const at = same?.length ? Math.max(0, same.findIndex((section) => section.key === key)) : -1;
      const reused = at >= 0 ? same!.splice(at, 1)[0]! : undefined;
      return { html, key, element: reused?.element ?? this.build(html, key) };
    });
    const staying = new Set(next.map((section) => section.element));
    for (const { element } of this.shown) {
      if (staying.has(element)) continue;
      for (const diagram of element.querySelectorAll('.dossier-diagram')) this.visible.unobserve(diagram);
      element.remove();
    }
    let place = root.firstElementChild;
    for (const { element } of next) {
      if (element === place) place = place.nextElementSibling;
      else root.insertBefore(element, place);
    }
    const before = this.shown;
    this.shown = next;
    if (kept) this.restore(kept, before);
    if (focused) this.focusAgain(focused);
  }

  /** What has the focus of the keyboard: its section, and its place among the ones like it there. */
  private focused(): { element: HTMLElement; key: string; tag: string; text: string; index: number } | undefined {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === this.options.root) return undefined;
    const section = this.shown.find((one) => one.element.contains(element));
    if (!section) return undefined;
    const tag = element.localName;
    return { element, key: section.key, tag, text: nameOf(element), index: [...section.element.querySelectorAll(tag)].indexOf(element) };
  }

  /** A section that changed is another element: the focus goes to the same thing in it, or stays in the document. */
  private focusAgain({ element, key, tag, text, index }: NonNullable<ReturnType<Preview['focused']>>): void {
    if (element.isConnected) return;
    const alike = [...(this.shown.find((section) => section.key === key)?.element.querySelectorAll<HTMLElement>(tag) ?? [])];
    const again = alike.find((one) => nameOf(one) === text) ?? alike[index] ?? this.options.root;
    if (/^h\d$/.test(tag) && again !== this.options.root) again.tabIndex = -1;
    again.focus({ preventScroll: true });
  }

  setTheme(theme: DiagramTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    for (const diagram of this.options.root.querySelectorAll<HTMLElement>('.dossier-diagram')) {
      // The old drawing stays until the new one is there.
      delete diagram.dataset.state;
      this.visible.unobserve(diagram);
      this.visible.observe(diagram);
    }
  }

  private headings(): NodeListOf<HTMLElement> {
    return this.options.root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6');
  }

  /** Scrolls to a heading by its place among them and marks it for a moment. */
  scrollTo(at: number): void {
    const heading = this.headings()[at];
    if (heading) this.arrive(heading);
  }

  /** Which heading is being read: the last one that is at the top or above it. At the end of the document, the last one in sight. */
  headingInView(): number | undefined {
    const { root } = this.options;
    const box = root.getBoundingClientRect();
    const isEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1;
    const limit = isEnd ? box.bottom : box.top + 40;
    let found: number | undefined;
    for (const [at, heading] of this.headings().entries()) {
      const { top, height } = heading.getBoundingClientRect();
      // One in a closed block is nowhere.
      if (height === 0) continue;
      if (top > limit) break;
      found = at;
    }
    return found;
  }

  private arrive(heading: HTMLElement): void {
    for (let block = heading.closest('details'); block; block = block.parentElement?.closest('details') ?? null) block.open = true;
    const { root } = this.options;
    root.scrollTop += heading.getBoundingClientRect().top - root.getBoundingClientRect().top - 12;
    for (const marked of root.querySelectorAll('.dossier-arrived')) marked.classList.remove('dossier-arrived');
    heading.classList.add('dossier-arrived');
    heading.addEventListener('animationend', () => heading.classList.remove('dossier-arrived'), { once: true });
  }

  private readonly onClick = (event: MouseEvent): void => {
    const link = (event.target as Element | null)?.closest?.('a[href]');
    if (!link || (event.type === 'auxclick' && event.button !== 1)) return;
    event.preventDefault();
    const href = link.getAttribute('href')!;
    if (!href.startsWith('#')) return this.options.onLink(href, link.getAttribute('title'));
    let anchor = href.slice(1);
    try {
      anchor = decodeURIComponent(anchor);
    } catch {
      // Not an encoded anchor: as it is.
    }
    const heading = [...this.options.root.querySelectorAll<HTMLElement>('[data-anchor]')].find((one) => one.dataset.anchor === anchor);
    if (!heading) return;
    this.arrive(heading);
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  };

  private build(html: string, key: string): HTMLElement {
    const element = document.createElement('section');
    element.append(sanitizeDocument(html));
    for (const code of element.querySelectorAll(DIAGRAM_SELECTOR)) {
      const box = document.createElement('div');
      box.className = 'dossier-diagram';
      this.sources.set(box, code.textContent ?? '');
      const waiting = document.createElement('p');
      waiting.className = 'dossier-diagram-waiting';
      waiting.textContent = 'Diagram';
      box.append(waiting);
      // Beside the box and not in it: a wide diagram scrolls there.
      const figure = document.createElement('div');
      figure.className = 'dossier-figure';
      figure.append(box, copyButton(() => this.sources.get(box)!));
      code.parentElement!.replaceWith(figure);
      this.visible.observe(box);
    }
    const names = new Map<string, number>();
    for (const block of element.querySelectorAll('details')) {
      const name = nameOf(block.querySelector('summary'));
      const times = names.get(name) ?? 0;
      names.set(name, times + 1);
      const fold = `${key}\n${name}\n${times}`;
      const open = this.folds.get(fold);
      if (open !== undefined) block.open = open;
      block.addEventListener('toggle', () => this.folds.set(fold, block.open));
    }
    return element;
  }

  private drawDiagram(box: HTMLElement): void {
    if (box.dataset.state) return;
    const { theme } = this;
    const source = this.sources.get(box)!;
    box.dataset.state = 'drawing';
    void this.options.diagrams.draw(source, theme, { urgent: true }).then(
      (svg) => {
        this.drawn += 1;
        uniqueIds(svg, `Page${this.drawn}-`);
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', diagramName(box));
        return [svg];
      },
      (error: unknown) => failedDiagram(source, error),
    ).then((content) => {
      if (theme !== this.theme) return;
      box.dataset.state = content[0] instanceof SVGElement ? 'drawn' : 'failed';
      this.keepingPlace(box, () => box.replaceChildren(...content));
    });
  }

  /** A change above what is being read does not move it. */
  private keepingPlace(element: HTMLElement, change: () => void): void {
    const { root } = this.options;
    const above = element.getBoundingClientRect().bottom <= root.getBoundingClientRect().top + 1;
    const height = element.offsetHeight;
    change();
    if (above) root.scrollTop += element.offsetHeight - height;
  }

  private reading(): { index: number; offset: number } | undefined {
    const { root } = this.options;
    if (root.scrollTop <= 0) return undefined;
    const top = root.getBoundingClientRect().top;
    const index = this.shown.findIndex(({ element }) => element.getBoundingClientRect().bottom > top);
    return index < 0 ? undefined : { index, offset: this.shown[index]!.element.getBoundingClientRect().top - top };
  }

  private restore({ index, offset }: { index: number; offset: number }, before: Shown[]): void {
    const { root } = this.options;
    const byKey = new Map(this.shown.map((section) => [section.key, section.element]));
    const same = (section: Shown | undefined) => section && (section.element.isConnected ? section.element : byKey.get(section.key));
    const move = (element: HTMLElement, to: number) => {
      root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - to;
    };
    const here = same(before[index]);
    if (here) return move(here, offset);
    // What was being read is gone: the next thing that is still there takes its place.
    for (let distance = 1; distance < before.length; distance += 1) {
      const next = same(before[index + distance]);
      if (next) return move(next, 0);
      const previous = same(before[index - distance]);
      if (previous) return move(previous, 0);
    }
  }
}

const COPY = 'Copy Mermaid';

/** Copies the source of a diagram, to use it in another document. */
function copyButton(source: () => string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dossier-copy';
  button.textContent = COPY;
  button.addEventListener('click', () => {
    void copyText(source().trimEnd()).then((copied) => {
      button.textContent = copied ? 'Copied' : 'Could not copy';
      setTimeout(() => { button.textContent = COPY; }, 1500);
    });
  });
  return button;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Its text without the number of fields: one more does not make it another block. */
const nameOf = (element: Element | null): string => (element?.textContent ?? '').replace(/\s*\(\d+\)$/, '');

export function diagramName(box: Element): string {
  const heading = box.closest('section')?.querySelector('h1, h2, h3, h4, h5, h6')?.textContent;
  return heading ? `Diagram: ${heading}` : 'Diagram';
}

/** What a diagram that cannot be drawn shows: that, and its source. */
export function failedDiagram(source: string, error: unknown): HTMLElement[] {
  const message = document.createElement('p');
  message.className = 'dossier-diagram-error';
  message.textContent = 'This diagram could not be drawn. This is its source.';
  message.title = error instanceof Error ? error.message : String(error);
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.textContent = source;
  pre.append(code);
  return [message, pre];
}
