/*
 * The outline as a tree of checks (spec:flows/dossier#dos-r16). Pure: what a click does before the host answers, the order, and
 * which rows are on the screen. The rules of a check are the ones of dsl-docs (DossierOutlines.kt); the next state corrects the rest,
 * such as what a use case brings with it.
 */
import type { DossierItem, DossierNode } from './types.ts';

/** What a checkbox shows. `mixed`: it is in the document, and something inside it is not. */
export type Mark = 'on' | 'off' | 'mixed';

function someUnchecked(nodes: readonly DossierNode[]): boolean {
  return nodes.some((node) => node.kind !== 'MISSING' && (!node.checked || someUnchecked(node.children)));
}

export function markOf(node: DossierNode): Mark {
  if (!node.checked) return 'off';
  return someUnchecked(node.children) ? 'mixed' : 'on';
}

export function find(parts: readonly DossierNode[], id: string): DossierNode | undefined {
  for (const node of parts) {
    const found = node.id === id ? node : find(node.children, id);
    if (found) return found;
  }
  return undefined;
}

/** The nodes above `id`, from the part down. */
export function ancestors(parts: readonly DossierNode[], id: string): DossierNode[] {
  for (const node of parts) {
    if (node.id === id) return [];
    if (find(node.children, id)) return [node, ...ancestors(node.children, id)];
  }
  return [];
}

function siblingsOf(parts: readonly DossierNode[], id: string): readonly DossierNode[] | undefined {
  if (parts.some((node) => node.id === id)) return parts;
  for (const node of parts) {
    const found = siblingsOf(node.children, id);
    if (found) return found;
  }
  return undefined;
}

/** Where a node is among its siblings. */
export function placeOf(parts: readonly DossierNode[], id: string): { index: number; size: number } | undefined {
  const siblings = siblingsOf(parts, id);
  return siblings && { index: siblings.findIndex((node) => node.id === id), size: siblings.length };
}

function checkAll(node: DossierNode): DossierNode {
  return { ...node, checked: node.kind === 'MISSING' ? node.checked : true, children: node.children.map(checkAll) };
}

/** Whoever acts on an element has seen it, with what is inside. */
function seen(node: DossierNode): DossierNode {
  return node.new || node.children.length > 0 ? { ...node, new: false, children: node.children.map(seen) } : node;
}

/** What an event model of a use case is in the files, `path#heading`, or undefined for any other element. */
export const eventModelOf = (id: string): string | undefined => id.split('#eventModel:')[1];

/** What is in the document also without the diagrams inside it. */
const WITH_DIAGRAMS = new Set<string>(['USE_CASE', 'AGGREGATE', 'COMMAND']);

function anyLeafChecked(node: DossierNode): boolean {
  return node.children.length === 0 || WITH_DIAGRAMS.has(node.kind) ? node.checked && node.kind !== 'MISSING' && !node.id.endsWith('#apis') : node.children.some(anyLeafChecked);
}

/** Checking a node also checks what is above it, and everything inside when nothing there is checked. */
export function applyCheck(parts: readonly DossierNode[], id: string, checked: boolean): DossierNode[] {
  return parts.map((node) => {
    if (node.id === id) {
      const fill = checked && !WITH_DIAGRAMS.has(node.kind) && node.children.length > 0 && !node.children.some(anyLeafChecked);
      return { ...seen(fill ? checkAll(node) : node), checked };
    }
    if (!find(node.children, id)) return node;
    return { ...node, checked: node.checked || checked, new: node.new && !checked, children: applyCheck(node.children, id, checked) };
  });
}

export function applyFull(parts: readonly DossierNode[], id: string, full: boolean): DossierNode[] {
  return parts.map((node) => {
    if (node.id === id) return { ...seen(full ? checkAll(node) : node), full };
    if (!find(node.children, id)) return node;
    return { ...node, checked: node.checked || full, children: applyFull(node.children, id, full) };
  });
}

/** `id` at position `index` among its own siblings: a node never changes parent. The same array when nothing moves. */
export function applyMove(parts: readonly DossierNode[], id: string, index: number): DossierNode[] {
  const from = parts.findIndex((node) => node.id === id);
  if (from >= 0) {
    const to = Math.max(0, Math.min(parts.length - 1, index));
    if (to === from) return parts as DossierNode[];
    const moved = [...parts];
    moved.splice(from, 1);
    // Whoever moves it has seen it.
    moved.splice(to, 0, { ...parts[from]!, new: false });
    return moved;
  }
  let changed = false;
  const next = parts.map((node) => {
    const children = applyMove(node.children, id, index);
    if (children === node.children) return node;
    changed = true;
    return { ...node, children };
  });
  return changed ? next : (parts as DossierNode[]);
}

/** An element that was put beside others, by the ids of its siblings: after `after`, or before `before`. */
export interface Beside {
  id: string;
  /** Undefined when it was put first. */
  after: string | undefined;
  /** Undefined when it was put last. */
  before: string | undefined;
}

/** Where `id` is, as an element put there. */
export function besideOf(parts: readonly DossierNode[], id: string): Beside | undefined {
  const siblings = siblingsOf(parts, id);
  if (!siblings) return undefined;
  const at = siblings.findIndex((node) => node.id === id);
  return { id, after: siblings[at - 1]?.id, before: siblings[at + 1]?.id };
}

/** Puts an element beside the same ones in a tree that may be another by now. The same array when it is there, or when none of them is. */
export function moveBeside(parts: readonly DossierNode[], { id, after, before }: Beside): DossierNode[] {
  const others = (siblingsOf(parts, id) ?? []).filter((node) => node.id !== id).map((node) => node.id);
  const previous = after === undefined ? -1 : others.indexOf(after);
  const next = before === undefined ? -1 : others.indexOf(before);
  if (previous >= 0) return applyMove(parts, id, previous + 1);
  if (next >= 0) return applyMove(parts, id, next);
  return after === undefined && before !== undefined ? applyMove(parts, id, 0) : (parts as DossierNode[]);
}

// `change` is of the outline only. The others go with the element.
const KNOWN_NODE_FIELDS = new Set(['id', 'kind', 'title', 'checked', 'new', 'full', 'usedBy', 'children', 'change']);

/**
 * The `items` of a selection with this tree's order and checks. An item keeps the fields the page does not know, of the saved item and
 * of its node, such as the marks of dsl-docs (`byHand`, `stale`). An element that no saved item has is new (spec:flows/dossier#dos-r18), so the
 * new ones that are still last, where they would be put again, are left out; the others are written, and say it.
 */
export function toItems(parts: readonly DossierNode[], saved: readonly DossierItem[] | null | undefined): DossierItem[] {
  const savedById = new Map((saved ?? []).map((item) => [item.id, item]));
  let end = parts.length;
  while (end > 0 && parts[end - 1]!.new && !savedById.has(parts[end - 1]!.id)) end -= 1;
  return parts.slice(0, end).map((node) => {
    const known = savedById.get(node.id);
    const { items: before, full: _full, new: _new, ...rest } = (known ?? {}) as Partial<DossierItem>;
    const extra = Object.fromEntries(Object.entries(node).filter(([name]) => !KNOWN_NODE_FIELDS.has(name)));
    const items = toItems(node.children, before);
    return { ...rest, ...extra, id: node.id, checked: node.checked, ...(node.full ? { full: true } : {}), ...(node.new ? { new: true } : {}), ...(items.length > 0 ? { items } : {}) };
  });
}

/** What the document shows: checked under checked, without the parts and the groups that lose all their elements, as dsl-docs does. */
export function shown(nodes: readonly DossierNode[]): DossierNode[] {
  return nodes
    .filter((node) => node.checked && node.kind !== 'MISSING')
    .map((node) => ({ ...node, children: shown(node.children) }))
    .filter((node) => node.children.length > 0 || (node.kind !== 'PART' && node.kind !== 'GROUP'));
}

export interface Row {
  node: DossierNode;
  /** 1 for a part. */
  level: number;
  /** 1-based, among its siblings. */
  position: number;
  size: number;
  parentId: string | undefined;
  expanded: boolean;
  /** Something above it is not checked, so its own check does nothing for now. */
  hidden: boolean;
  /** The chosen use case uses it. */
  used: boolean;
  /** It is closed, and the chosen use case uses something inside. */
  usedInside: boolean;
  /** It is here because of the filter, not for something inside it. */
  matches: boolean;
}

export type Only = 'new' | 'changes';

export const isOnly = (node: DossierNode, only: Only): boolean => (only === 'new' ? node.new : node.change !== undefined);

export interface RowOptions {
  expanded: ReadonlySet<string>;
  filter?: string;
  /** Only what nobody has acted on, or only what is not as in the version it is compared with. */
  only?: Only;
  useCase?: string;
}

/** Without case and accents, so `direccion` finds `Dirección`. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The rows on the screen, in order. With a filter, the matches with what is above them, all open. */
export function rowsOf(parts: readonly DossierNode[], { expanded, filter = '', only, useCase }: RowOptions): Row[] {
  const query = fold(filter.trim());
  const filtering = query !== '' || only !== undefined;
  const uses = (node: DossierNode): boolean => useCase !== undefined && node.usedBy.includes(useCase);
  const usesInside = (node: DossierNode): boolean => node.children.some((child) => uses(child) || usesInside(child));
  const rows: Row[] = [];
  /** Adds the rows of a node; false when the filter leaves nothing of it. */
  function add(node: DossierNode, level: number, position: number, size: number, parentId: string | undefined, hidden: boolean): boolean {
    const matches = !filtering || ((!only || isOnly(node, only)) && fold(node.title).includes(query));
    const at = rows.length;
    const row: Row = {
      node, level, position, size, parentId, hidden, matches,
      expanded: node.children.length > 0 && (filtering || expanded.has(node.id)),
      used: uses(node),
      usedInside: false,
    };
    rows.push(row);
    let any = matches;
    if (row.expanded) {
      node.children.forEach((child, index) => {
        if (add(child, level + 1, index + 1, node.children.length, node.id, hidden || !node.checked)) any = true;
      });
      if (filtering && rows.length === at + 1) row.expanded = false;
    } else if (useCase !== undefined) {
      row.usedInside = usesInside(node);
    }
    if (!any) rows.length = at;
    return any;
  }
  parts.forEach((part, index) => add(part, 1, index + 1, parts.length, undefined, false));
  return rows;
}

/** `next` with the nodes of `before` that are equal, so that what is made from them is not made again. */
export function reuse(before: readonly DossierNode[], next: readonly DossierNode[]): DossierNode[] {
  if (before.length === 0) return next as DossierNode[];
  const known = new Map(before.map((node) => [node.id, node]));
  const result = next.map((node) => {
    const old = known.get(node.id);
    if (!old) return node;
    const children = reuse(old.children, node.children);
    const same = children === old.children || (children.length === 0 && old.children.length === 0);
    const { children: _old, ...was } = old;
    const { children: _new, ...is } = node;
    return same && JSON.stringify(was) === JSON.stringify(is) ? old : { ...node, children: same ? old.children : children };
  });
  return result.length === before.length && result.every((node, index) => node === before[index]) ? (before as DossierNode[]) : result;
}

export function count(nodes: readonly DossierNode[], test: (node: DossierNode) => boolean): number {
  return nodes.reduce((total, node) => total + (test(node) ? 1 : 0) + count(node.children, test), 0);
}
