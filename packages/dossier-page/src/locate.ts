/*
 * Where each element of the outline is in the document. The Markdown has no ids of elements, but it is written from the outline, in its
 * order (spec:flows/dossier#dos-r16): each checked element is the next heading of its level, or the next row or line of its section. When
 * the numbers do not agree, because an element could not be written, they are matched by name.
 */
import type { DocHeading } from './markdown.ts';
import { shown } from './tree.ts';
import type { DossierNode } from './types.ts';

export interface Place {
  anchor: string;
  /** The nth line of the list, or the nth row of the table, right under that heading. */
  item?: { kind: 'line' | 'row'; index: number };
}

interface Section extends DocHeading {
  children: Section[];
}

function nest(headings: readonly DocHeading[]): Section[] {
  const root: Section = { level: 0, source: '', text: '', anchor: '', children: [] };
  const open = [root];
  for (const heading of headings) {
    while (open[open.length - 1]!.level >= heading.level) open.pop();
    const section = { ...heading, children: [] };
    open[open.length - 1]!.children.push(section);
    open.push(section);
  }
  return root.children;
}

function name(text: string): string {
  return text.replace(/^aggregate\s+/i, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** `OrdersService.placeOrder` is under `placeOrder`, `Shop - Orders` under `Orders`. */
function sameName(title: string, heading: string): boolean {
  const [a, b] = [name(title), name(heading)];
  return a !== '' && b !== '' && (a.endsWith(b) || b.endsWith(a));
}

function align(nodes: readonly DossierNode[], sections: readonly Section[]): (Section | undefined)[] {
  if (nodes.length === sections.length) return [...sections];
  let next = 0;
  return nodes.map((node) => {
    const at = sections.findIndex((section, index) => index >= next && sameName(node.title, section.text));
    if (at < 0) return undefined;
    next = at + 1;
    return sections[at];
  });
}

const BLOCK_TITLES: Record<string, string[]> = {
  steps: ['Happy path, step by step', 'Happy path'],
  happyPath: ['Happy path'],
  flowchart: ['Flowchart'],
  alternativePaths: ['Alternative paths'],
  ends: ['Ends'],
  systems: ['Systems'],
  rules: ['Rules'],
  alternativeDiagrams: ['Alternative paths'],
};

const GROUP_TITLES: Record<string, string> = { apis: 'APIs', commands: 'Commands', events: 'Events', rules: 'Rules' };

const lastName = (id: string): string => id.slice(id.lastIndexOf('#') + 1);

/** The place of every element that is in the document, by id. */
export function locate(parts: readonly DossierNode[], headings: readonly DocHeading[]): Map<string, Place> {
  const places = new Map<string, Place>();
  const put = (node: DossierNode, section: Section | undefined, item?: Place['item']) => {
    if (section?.anchor && !places.has(node.id)) places.set(node.id, item ? { anchor: section.anchor, item } : { anchor: section.anchor });
  };
  const roots = nest(headings);
  const second = roots.flatMap((section) => (section.level === 1 ? section.children : [section])).filter((section) => section.level === 2);
  if (second[0]?.text === 'Contents') second.shift();
  // Every part is one heading, except the flows, which have one each.
  const top = shown(parts).flatMap((part) => (part.id === 'flows' ? part.children.map((node) => ({ node, part })) : [{ node: part, part }]));
  const sections = align(top.map(({ node }) => node), second);
  top.forEach(({ node, part }, index) => {
    const section = sections[index];
    put(node, section);
    if (!section) return;
    if (part.id === 'flows') {
      if (!places.has(part.id)) put(part, section);
      flowBlocks(node, section);
    } else if (part.id === 'blueprints') {
      align(node.children, section.children).forEach((context, i) => {
        put(node.children[i]!, context);
        if (context) groups(node.children[i]!, context);
      });
    } else if (part.id === 'useCases') {
      align(node.children, section.children).forEach((useCase, i) => put(node.children[i]!, useCase));
    } else {
      node.children.forEach((child, i) => put(child, section, { kind: child.kind === 'TERM' ? 'row' : 'line', index: i }));
    }
  });

  function flowBlocks(flow: DossierNode, section: Section) {
    let next = 0;
    for (const block of flow.children) {
      const titles = BLOCK_TITLES[lastName(block.id)] ?? [block.title];
      const at = section.children.findIndex((child, index) => index >= next && titles.includes(child.text));
      if (at < 0) continue;
      next = at + 1;
      put(block, section.children[at]);
    }
  }

  function groups(blueprint: DossierNode, section: Section) {
    for (const group of blueprint.children) {
      if (lastName(group.id) === 'aggregates') {
        const entries = section.children.filter((child) => child.text.startsWith('Aggregate '));
        put(group, entries[0]);
        align(group.children, entries).forEach((entry, i) => put(group.children[i]!, entry));
        continue;
      }
      const own = section.children.find((child) => child.text === GROUP_TITLES[lastName(group.id)]);
      put(group, own);
      if (!own) continue;
      if (lastName(group.id) === 'rules') group.children.forEach((rule, i) => put(rule, own, { kind: 'line', index: i }));
      else align(group.children, own.children).forEach((entry, i) => put(group.children[i]!, entry));
    }
  }
  return places;
}
