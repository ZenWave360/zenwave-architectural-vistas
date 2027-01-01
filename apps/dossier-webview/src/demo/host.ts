/*
 * A host with no server, for the demo. The two presets of Arcadia are real output of dsl-docs. After a change the document is put together
 * from the one with everything in it, so what depends on the rest, such as "Left out", is not written again.
 */
import { locate } from '../../../../packages/dossier-page/src/locate.ts';
import { parseDossier } from '../../../../packages/dossier-page/src/markdown.ts';
import { readState } from '../../../../packages/dossier-page/src/read.ts';
import { applyCheck, applyFull, find, shown, toItems } from '../../../../packages/dossier-page/src/tree.ts';
import type { DossierItem, DossierNode, StatePayload } from '../../../../packages/dossier-page/src/types.ts';

/** One of test/fixtures: the payload of a state without its revision. */
export type Fixture = object;

type Message = { type: string; payload?: Record<string, unknown> };

const read = (fixture: Fixture): Required<StatePayload> => readState({ revision: 0, ...fixture }) as Required<StatePayload>;

/** The Markdown from each heading to the next, by the anchor of the heading. */
function chunksOf(content: string): Map<string, string> {
  const { headings } = parseDossier(content);
  const chunks = new Map<string, string>();
  let at = -1;
  let fenced = false;
  for (const line of content.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (!fenced && /^#{1,6} /.test(line)) at += 1;
    const anchor = headings[at]?.anchor ?? '';
    chunks.set(anchor, `${chunks.get(anchor) ?? ''}${line}\n`);
  }
  return chunks;
}

/** The document of `parts`, from the one that has everything. */
export function compose(everything: Required<StatePayload>, parts: DossierNode[], head: string): string {
  const parsed = parseDossier(everything.document.content);
  const places = locate(everything.outline.parts, parsed.headings);
  const chunks = chunksOf(everything.document.content);
  const owned = new Set([...places.values()].map((place) => place.anchor));
  const body: string[] = [];
  const write = (node: DossierNode) => {
    const place = places.get(node.id);
    if (!place || place.item) return;
    let chunk = chunks.get(place.anchor) ?? '';
    const items = node.children.flatMap((child) => places.get(child.id)?.item ?? []);
    if (items.length > 0) {
      const kind = items[0]!.kind;
      const isItem = (line: string) => (kind === 'line' ? line.startsWith('- ') : line.startsWith('| ') && !line.startsWith('| ---') && !line.startsWith('| Term '));
      const lines = chunk.split('\n');
      const all = lines.filter(isItem);
      const first = lines.findIndex(isItem);
      chunk = [...lines.slice(0, first), ...items.map((item) => all[item.index]), ...lines.slice(first).filter((line) => !isItem(line))].join('\n');
    }
    // The first element of the aggregates is where the group is too, and the flows have no heading of their own.
    const first = node.children[0] && places.get(node.children[0].id);
    if (first?.anchor !== place.anchor || first.item) body.push(chunk);
    // The headings inside that are of no element, such as the ones of the alternative diagrams.
    let index = parsed.headings.findIndex((heading) => heading.anchor === place.anchor);
    const { level } = parsed.headings[index]!;
    for (index += 1; index < parsed.headings.length && parsed.headings[index]!.level > level; index += 1) {
      if (owned.has(parsed.headings[index]!.anchor)) break;
      body.push(chunks.get(parsed.headings[index]!.anchor) ?? '');
    }
    node.children.forEach(write);
  };
  shown(parts).forEach(write);
  const text = body.join('');
  const contents = parseDossier(text).headings.filter((heading) => heading.level === 2).map((heading) => `- [${heading.text}](#${heading.anchor})\n`).join('');
  const whole = `${head}## Contents\n\n${contents}\n${text || 'Nothing is selected.\n'}`;
  const anchors = new Set(parseDossier(whole).headings.map((heading) => heading.anchor));
  return whole.replace(/\[([^\]]+)\]\(#([^)]+)\)/g, (link, label: string, anchor: string) => (anchors.has(anchor) ? link : label));
}

function reorder(nodes: DossierNode[], items: DossierItem[]): DossierNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const listed = items.flatMap((item) => {
    const node = byId.get(item.id);
    byId.delete(item.id);
    return node ? [{ ...node, children: reorder(node.children, item.items ?? []) }] : [];
  });
  return [...listed, ...byId.values()];
}

/** Checking a use case brings what it uses; leaving it out takes what no other one uses. */
function followUseCase(parts: DossierNode[], id: string, checked: boolean): DossierNode[] {
  const chosen = new Set(parts.flatMap((part) => part.children).filter((node) => node.kind === 'USE_CASE' && node.checked).map((node) => node.id));
  const change = (node: DossierNode): DossierNode => ({
    ...node,
    checked: node.usedBy.includes(id) ? checked || node.usedBy.some((user) => chosen.has(user)) : node.checked,
    children: node.children.map(change),
  });
  return parts.map(change);
}

export class DemoHost {
  private revision = 0;
  private preset: string;
  private parts: DossierNode[];
  private files: string[];
  private readonly real = new Map<string, Required<StatePayload>>();
  private readonly everything: Required<StatePayload>;
  private changed = false;
  private comparing = false;
  delay = 150;

  constructor(private readonly send: (message: Message) => void, fixtures: Fixture[], everything: Fixture, private readonly since: Fixture | undefined, private readonly log: (text: string, content?: string, format?: string) => void) {
    for (const fixture of fixtures.map(read)) this.real.set(fixture.selection.preset, fixture);
    this.everything = read(everything);
    const first = this.real.values().next().value!;
    this.preset = first.selection.preset;
    this.parts = first.outline.parts;
    this.files = first.selection.files;
  }

  private get shownState(): Required<StatePayload> {
    return this.real.get(this.preset) ?? this.real.values().next().value!;
  }

  private state(busy: boolean): Message {
    // Real output too, so the checks and the order are the ones it was made with.
    if (this.comparing) return { type: 'state', payload: { ...this.since, revision: this.revision, busy, since: { label: 'v1.0' }, canCompare: true } };
    const base = this.shownState;
    const head = base.document.content.slice(0, base.document.content.indexOf('## Contents'));
    return {
      type: 'state',
      payload: {
        ...base,
        revision: this.revision,
        since: null,
        canCompare: this.since !== undefined,
        busy,
        selection: { ...base.selection, preset: this.preset, files: this.files, items: toItems(this.parts, null) },
        outline: { parts: this.parts, problems: base.outline.problems },
        document: this.changed ? { content: compose(this.everything, this.parts, head), problems: base.document.problems } : base.document,
      },
    };
  }

  private answer(): void {
    this.revision += 1;
    const { revision } = this;
    this.send({ type: 'state', payload: { revision: revision - 1, busy: true } });
    setTimeout(() => { if (revision === this.revision) this.send(this.state(false)); }, this.delay);
  }

  receive({ type, payload = {} }: Message): void {
    const id = String(payload.id ?? '');
    this.log(`${type} ${JSON.stringify(payload).slice(0, 120)}`, type === 'export' ? String(payload.content) : undefined, String(payload.format ?? ''));
    if (type === 'ready') this.send(this.state(false));
    if (type === 'exportMenu') return this.send({ type: 'exportOptions', payload: { github: true, refs: [{ name: 'main', kind: 'branch' }, { name: 'v1.0', kind: 'tag' }] } });
    if (type === 'compare' || type === 'stopComparing') {
      this.comparing = type === 'compare';
      return this.answer();
    }
    if (this.comparing && type !== 'ready') return this.answer();
    if (type === 'check') {
      this.parts = applyCheck(this.parts, id, payload.checked === true);
      if (find(this.parts, id)?.kind === 'USE_CASE') this.parts = followUseCase(this.parts, id, payload.checked === true);
    }
    if (type === 'full') this.parts = applyFull(this.parts, id, payload.full === true);
    if (type === 'order') this.parts = reorder(this.parts, payload.items as DossierItem[]);
    if (type === 'preset') {
      this.preset = String(payload.preset);
      this.parts = this.shownState.outline.parts;
      this.changed = false;
      return this.answer();
    }
    if (type === 'addFiles') this.files = [...new Set([...this.files, 'arcadia-editions-architecture/use-cases/return-an-order.md'])];
    if (type === 'removeFile') this.files = this.files.filter((path) => path !== payload.path);
    if (type === 'check' || type === 'full' || type === 'order') this.changed = true;
    if (['check', 'full', 'order', 'addFiles', 'removeFile'].includes(type)) this.answer();
  }
}
