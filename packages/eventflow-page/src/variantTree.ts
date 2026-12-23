import type { FlowVariantGroup, FlowVariantNode } from './bootstrap';

/** One option of the variant dropdown. label is the indented line; title is the tooltip and what the toolbar shows once chosen. */
export interface VariantOption {
  value: string;
  label: string;
  title: string;
}

/** The options of one outcome, shown as an <optgroup>. */
export interface VariantOptionGroup {
  label: string;
  options: VariantOption[];
}

const NBSP = '\u00a0';
/** A run of more steps than this is shortened to its first and last step. */
const MAX_STEPS = 3;

/** The steps a line adds, joined as a title is; a variant that ends at a line with others under it adds none; a long run keeps its first and last step around an ellipsis. */
export function runLabel(steps: readonly string[]): string {
  if (steps.length === 0) return '(ends here)';
  const shown = steps.length > MAX_STEPS ? [steps[0], '…', steps[steps.length - 1]] : steps;
  return shown.join(' → ');
}

/** The mark a failing path ends with (FV-R8). */
export const FAILING_MARK = '✗';

/**
 * What the host says is wrong with each variant, keyed by variant id (FV-R8): the messages of its findings. A variant
 * with no entry, or an empty one, is not marked. The page only counts and shows them; the host decides what fails.
 */
export type VariantMarks = Readonly<Record<string, readonly string[]>>;

/** The variants under a line (itself when it is a leaf) that carry a mark, in tree order. */
function failingLeaves(node: FlowVariantNode, marks: VariantMarks | undefined): string[] {
  if (!marks) return [];
  if (node.children.length === 0) return (marks[node.id]?.length ?? 0) > 0 ? [node.id] : [];
  return node.children.flatMap((child) => failingLeaves(child, marks));
}

/** The findings of the failing variants, without repeats, one tooltip line each. */
function findingLines(failing: readonly string[], marks: VariantMarks | undefined): string[] {
  const lines = [...new Set(failing.flatMap((id) => marks?.[id] ?? []))];
  return lines.length === 0 ? [] : ['', ...lines.map((line) => `${FAILING_MARK} ${line}`)];
}

/** Reads the marks of a host setVariantMarks payload. Anything that is not an object, including null, clears them. */
export function readVariantMarks(value: unknown): VariantMarks | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const marks: Record<string, string[]> = {};
  for (const [id, findings] of Object.entries(value)) {
    if (!Array.isArray(findings)) continue;
    const messages = findings.filter((finding): finding is string => typeof finding === 'string');
    if (messages.length > 0) marks[id] = messages;
  }
  return marks;
}

function lineTitle(node: FlowVariantNode): string {
  return node.count > 1 ? `${node.title} (${node.count} variants)` : node.title;
}

/**
 * The tree as <optgroup>s, one per outcome in the host's order (EF-R25). A native select keeps no markup, so the
 * tree is drawn with ├─ │ └─ and non-breaking spaces, which the select does not collapse. A line with children says how many variants it stands for.
 */
export function variantOptionGroups(tree: readonly FlowVariantGroup[], marks?: VariantMarks): VariantOptionGroup[] {
  return tree.map((group) => {
    const options: VariantOption[] = [];
    const visit = (nodes: readonly FlowVariantNode[], guide: string, nested: boolean) => {
      nodes.forEach((node, index) => {
        const last = index === nodes.length - 1;
        const connector = nested ? (last ? '└─' : '├─') : '';
        const failing = failingLeaves(node, marks);
        const hasChildren = node.children.length > 0;
        const text = runLabel(node.steps)
          + (hasChildren ? ` (${node.count}${failing.length > 0 ? `, ${failing.length} ${FAILING_MARK}` : ''})` : failing.length > 0 ? ` ${FAILING_MARK}` : '');
        options.push({
          value: node.id,
          label: `${guide}${connector}${connector ? NBSP : ''}${text}`.replace(/ /g, NBSP),
          title: [lineTitle(node), ...findingLines(failing, marks)].join('\n'),
        });
        visit(node.children, nested ? guide + (last ? '   ' : '│  ') : guide, true);
      });
    };
    visit(group.nodes, '', false);
    return { label: group.outcome, options };
  });
}

/** The full title of the line [id], for the toolbar. Undefined when the tree has no such line. */
export function chosenVariantTitle(tree: readonly FlowVariantGroup[], id: string): string | undefined {
  const find = (nodes: readonly FlowVariantNode[]): FlowVariantNode | undefined => {
    for (const node of nodes) {
      const found = node.id === id ? node : find(node.children);
      if (found) return found;
    }
    return undefined;
  };
  for (const group of tree) {
    const node = find(group.nodes);
    if (node) return lineTitle(node);
  }
  return undefined;
}
