/*
 * Where each element of the outline is in the document. The Markdown has no ids of elements, but it is written from the outline, in its
 * order (spec:flows/dossier#dos-r16): each checked element is the next heading of its level, or the next row or line of its section. When
 * the numbers do not agree, because an element could not be written, they are matched by name.
 */
import type { DocHeading } from './markdown.ts';
import { eventModelOf, shown } from './tree.ts';
import type { DossierNode } from './types.ts';

export interface Place {
  /** Which heading of the document it is, from 0. Its anchor may be empty: a title without letters has none. */
  heading: number;
  anchor: string;
  /** The nth line of the list, or the nth row of the table, right under that heading. */
  item?: { kind: 'line' | 'row'; index: number };
}

interface Section extends DocHeading {
  at: number;
  children: Section[];
}

function nest(headings: readonly DocHeading[]): Section[] {
  const root: Section = { level: 0, source: '', text: '', anchor: '', at: -1, children: [] };
  const open = [root];
  headings.forEach((heading, at) => {
    while (open[open.length - 1]!.level >= heading.level) open.pop();
    const section = { ...heading, at, children: [] };
    open[open.length - 1]!.children.push(section);
    open.push(section);
  });
  return root.children;
}

function name(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** `PlaceOrderFlow` is under `Place order flow`, `OrdersService.placeOrder` under `placeOrder`, `Shop - Orders` under `Orders`. */
function sameName(title: string, heading: string): boolean {
  const text = name(heading);
  return text !== '' && [title, title.slice(title.lastIndexOf('.') + 1), title.slice(title.lastIndexOf(' - ') + 1)].some((one) => name(one) === text);
}

function align(nodes: readonly DossierNode[], sections: readonly Section[], textOf = (section: Section) => section.text): (Section | undefined)[] {
  if (nodes.length === sections.length) return [...sections];
  let next = 0;
  return nodes.map((node) => {
    const at = sections.findIndex((section, index) => index >= next && sameName(node.title, textOf(section)));
    if (at < 0) return undefined;
    next = at + 1;
    return sections[at];
  });
}

/** Whether a section of a flow is the one of a block, by the last part of its id. `both`: the happy path is there in its two forms. */
const BLOCKS = new Map<string, (section: Section, both: boolean) => boolean>([
  ['steps', ({ text }, both) => text === (both ? 'Happy path, step by step' : 'Happy path')],
  ['happyPath', ({ text }) => text === 'Happy path'],
  ['flowchart', ({ text }) => text === 'Flowchart'],
  // A table, and the diagrams under a heading for each end.
  ['alternativePaths', ({ text, children }) => text === 'Alternative paths' && children.length === 0],
  ['alternativeDiagrams', ({ text, children }) => text === 'Alternative paths' && children.length > 0],
  ['ends', ({ text }) => text === 'Ends'],
  ['systems', ({ text }) => text === 'Systems'],
  ['rules', ({ text }) => text === 'Rules'],
]);

/** The groups without a heading of their own: each element has one, with this before its name. */
const PREFIXES = new Map([['aggregates', 'Aggregate '], ['entities', 'Entity ']]);

const lastName = (id: string): string => id.slice(id.lastIndexOf('#') + 1);

/** The place of every element that is in the document, by id. */
export function locate(parts: readonly DossierNode[], headings: readonly DocHeading[]): Map<string, Place> {
  const places = new Map<string, Place>();
  const put = (node: DossierNode, section: Section | undefined, item?: Place['item']) => {
    if (section && !places.has(node.id)) places.set(node.id, { heading: section.at, anchor: section.anchor, ...(item ? { item } : {}) });
  };
  const roots = nest(headings);
  const second = roots.flatMap((section) => (section.level === 1 ? section.children : [section])).filter((section) => section.level === 2);
  if (second[0]?.text === 'Contents') second.shift();
  // Every part is one heading, except the flows, which have one each.
  const top = shown(parts).flatMap((part) => (part.id === 'flows' ? part.children.map((node) => ({ node, part })) : [{ node: part, part }]));
  if (second.length === top.length + 1 && /^Changes(?: since .+)?$/.test(second[0]!.text)) second.shift();
  const sections = align(top.map(({ node }) => node), second);
  top.forEach(({ node, part }, index) => {
    const section = sections[index];
    put(node, section);
    if (!section) return;
    if (part.id === 'flows') {
      if (!places.has(part.id)) put(part, section);
      flowBlocks(node, section);
    } else if (part.id === 'iteration') {
      for (const block of node.children) put(block, section);
    } else if (part.id === 'blueprints') {
      align(node.children, section.children).forEach((context, i) => {
        put(node.children[i]!, context);
        if (context) groups(node.children[i]!, context);
      });
    } else if (part.id === 'glossary' || part.id === 'adrs') {
      node.children.forEach((child, i) => put(child, section, { kind: part.id === 'glossary' ? 'row' : 'line', index: i }));
    } else {
      const drawn = new Map<string, Section>();
      align(node.children, section.children).forEach((child, i) => {
        put(node.children[i]!, child);
        if (child) eventModels(node.children[i]!, child, drawn);
      });
    }
  });

  /** An event model is under the first use case that has it, and the others lead there. */
  function eventModels(useCase: DossierNode, section: Section, drawn: Map<string, Section>) {
    const partOf = (diagram: DossierNode) => eventModelOf(diagram.id) ?? diagram.id;
    const own = useCase.children.filter((diagram) => !drawn.has(partOf(diagram)));
    align(own, section.children, ({ text }) => text.slice(text.indexOf(': ') + 1)).forEach((child, i) => { if (child) drawn.set(partOf(own[i]!), child); });
    for (const diagram of useCase.children) put(diagram, drawn.get(partOf(diagram)));
  }

  function flowBlocks(flow: DossierNode, section: Section) {
    const kinds = flow.children.map((block) => lastName(block.id));
    const both = kinds.includes('steps') && kinds.includes('happyPath');
    flow.children.forEach((block, i) => put(block, section.children.find((child) => BLOCKS.get(kinds[i]!)?.(child, both))));
  }

  /** An element of a blueprint, and its diagrams, which have no heading of their own. */
  function entries(nodes: readonly DossierNode[], found: readonly (Section | undefined)[]) {
    nodes.forEach((node, i) => { for (const one of [node, ...node.children]) put(one, found[i]); });
  }

  function groups(blueprint: DossierNode, section: Section) {
    for (const group of blueprint.children) {
      const prefix = PREFIXES.get(lastName(group.id));
      if (prefix) {
        const own = section.children.filter((child) => child.text.startsWith(prefix));
        put(group, own[0]);
        entries(group.children, align(group.children, own, ({ text }) => text.slice(prefix.length)));
        continue;
      }
      const own = section.children.find((child) => child.text === group.title);
      put(group, own);
      if (!own) continue;
      if (lastName(group.id) === 'rules') group.children.forEach((rule, i) => put(rule, own, { kind: 'line', index: i }));
      else entries(group.children, align(group.children, own.children));
    }
  }
  return places;
}
