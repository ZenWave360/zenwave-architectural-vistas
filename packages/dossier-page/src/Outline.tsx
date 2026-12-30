import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ancestors, count, fold, isOnly, markOf, placeOf, rowsOf, type Mark, type Only, type Row } from './tree.ts';
import { useKeptFocus } from '@zenwave360/vistas-webview-bridge/react';
import type { DossierNode } from './types.ts';

/** What each kind is called, and the letters of its badge. The parts, the groups and the blocks of a flow have none: they are not elements. */
const KINDS = new Map<string, { name: string; badge?: string }>(Object.entries({
  PART: { name: 'Part' },
  GROUP: { name: 'Group' },
  BLOCK: { name: 'Section' },
  USE_CASE: { name: 'Use case', badge: 'UC' },
  EVENT_MODEL: { name: 'Event model', badge: 'EM' },
  GUARANTEE: { name: 'Guarantee', badge: 'G' },
  FLOW: { name: 'Business flow', badge: 'F' },
  BLUEPRINT: { name: 'Blueprint', badge: 'BP' },
  COMMAND: { name: 'Command', badge: 'C' },
  AGGREGATE: { name: 'Aggregate', badge: 'A' },
  ENTITY: { name: 'Entity', badge: 'EN' },
  EVENT: { name: 'Event', badge: 'E' },
  RULE: { name: 'Rule', badge: 'R' },
  ADR: { name: 'Architecture decision', badge: 'D' },
  TERM: { name: 'Glossary term', badge: 'T' },
  MISSING: { name: 'Missing element', badge: '?' },
}));

/** One of a newer version is an element like another: the page says nothing of it that it does not know. */
export const kindOf = (kind: string) => KINDS.get(kind) ?? { name: 'Element', badge: '•' };

const CHANGES = {
  NEW: { tag: 'added', title: 'New since the version it is compared with' },
  CHANGED: { tag: 'changed', title: 'Changed since the version it is compared with' },
};

export interface OutlineProps {
  parts: DossierNode[];
  selected: string | undefined;
  /** The chosen use case: what it uses is marked. */
  useCase: DossierNode | undefined;
  /** Opens what is above an element and brings it into view; a new object each time. */
  reveal: { id: string } | undefined;
  onSelect(id: string): void;
  onClearUseCase(): void;
  onCheck(id: string, checked: boolean): void;
  onFull(id: string, full: boolean): void;
  onMove(id: string, index: number): void;
}

interface Drag {
  id: string;
  /** Where it goes if it is dropped now. */
  index: number;
  /** The row the line is drawn on, and on which side. */
  at: string;
  side: 'before' | 'after';
}

/** More rows than any screen has. */
const AT_ONCE = 150;

const MARKS: Record<Mark, 'true' | 'false' | 'mixed'> = { on: 'true', off: 'false', mixed: 'mixed' };

export function Outline({ parts, selected, useCase, reveal, onSelect, onClearUseCase, onCheck, onFull, onMove }: OutlineProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [filter, setFilter] = useState('');
  const [chosen, setOnly] = useState<Only>();
  const [focused, setFocused] = useState<string>();
  const [drag, setDrag] = useState<Drag>();
  const tree = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const counts = useMemo(() => ({ new: count(parts, (node) => isOnly(node, 'new')), changes: count(parts, (node) => isOnly(node, 'changes')) }), [parts]);
  const only = chosen && counts[chosen] > 0 ? chosen : undefined;
  const filtering = filter.trim() !== '' || only !== undefined;

  // The parts start open, also one that comes later.
  const seenParts = useRef(new Set<string>());
  useLayoutEffect(() => {
    const fresh = parts.filter((part) => !seenParts.current.has(part.id)).map((part) => part.id);
    if (fresh.length === 0) return;
    fresh.forEach((id) => seenParts.current.add(id));
    setExpanded((open) => new Set([...open, ...fresh]));
  }, [parts]);

  const rows = useMemo(
    () => rowsOf(parts, { expanded, filter, only, useCase: useCase?.id }),
    [parts, expanded, filter, only, useCase?.id],
  );
  const matches = filtering ? rows.filter((row) => row.matches).length : 0;

  // Another filter may bring thousands of rows: the first ones are there at once, and the rest follow without holding the next letter.
  const asked = `${only}${filter}`;
  const shown = useDeferredValue(asked) === asked ? rows : rows.slice(0, AT_ONCE);

  // One row takes the focus of the tab key. When it goes away the row that took its place does.
  const focusedAt = useRef(0);
  const found = rows.findIndex((row) => row.node.id === focused);
  const active = found >= 0 ? found : Math.min(focusedAt.current, rows.length - 1);
  focusedAt.current = Math.max(0, active);
  const activeId = rows[active]?.node.id;
  const rowElement = useCallback((id: string) => tree.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`), []);
  useKeptFocus(tree, () => (activeId === undefined ? undefined : rowElement(activeId)));

  // The row to go to may not be drawn yet: it gets the focus when it is, unless the user went somewhere else meanwhile.
  const wanted = useRef<{ id: string; block: ScrollLogicalPosition; from: Element | null }>();
  const arrive = useCallback(() => {
    if (!wanted.current) return;
    const { id, block, from } = wanted.current;
    const element = rowElement(id);
    const now = document.activeElement;
    const left = now !== from && now !== element && now !== document.body;
    if (element || left) wanted.current = undefined;
    if (!element || left) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block });
  }, [rowElement]);
  useLayoutEffect(arrive);
  const focusRow = useCallback((id: string) => {
    setFocused(id);
    wanted.current = { id, block: 'nearest', from: document.activeElement };
    arrive();
  }, [arrive]);

  useEffect(() => {
    if (!reveal) return;
    const above = ancestors(parts, reveal.id).map((node) => node.id);
    setFilter('');
    setOnly(undefined);
    setExpanded((open) => new Set([...open, ...above]));
    setFocused(reveal.id);
    wanted.current = { id: reveal.id, block: 'center', from: document.activeElement };
    // Only when it is asked for: a new state does not move the outline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  const toggle = useCallback((id: string, open: boolean) => setExpanded((current) => {
    const next = new Set(current);
    if (open) next.add(id);
    else next.delete(id);
    return next;
  }), []);

  const move = (row: Row, by: number) => {
    const place = placeOf(parts, row.node.id);
    if (filtering || !place) return;
    const index = place.index + by;
    if (index < 0 || index >= place.size) return;
    onMove(row.node.id, index);
    requestAnimationFrame(() => focusRow(row.node.id));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const row = rows[active];
    if (!row) return;
    const { node } = row;
    const go = (index: number) => { if (rows[index]) focusRow(rows[index]!.node.id); };
    if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) move(row, event.key === 'ArrowUp' ? -1 : 1);
    else if (event.altKey || event.ctrlKey || event.metaKey) return;
    else if (event.key === 'ArrowDown') go(active + 1);
    else if (event.key === 'ArrowUp') go(active - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(rows.length - 1);
    else if (event.key === 'ArrowRight') {
      if (node.children.length === 0) return;
      if (!row.expanded) toggle(node.id, true);
      else go(active + 1);
    } else if (event.key === 'ArrowLeft') {
      if (row.expanded && !filtering) toggle(node.id, false);
      else if (row.parentId) focusRow(row.parentId);
    } else if (event.key === ' ') onCheck(node.id, !node.checked);
    else if (event.key === 'Enter') onSelect(node.id);
    else if (event.key === '*') setExpanded((open) => new Set([...open, ...rows.filter((other) => other.parentId === row.parentId).map((other) => other.node.id)]));
    else if (event.key.length === 1 && /\S/.test(event.key)) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + fold(event.key), at: now };
      const { text } = typed.current;
      const from = text.length > 1 ? active : active + 1;
      const next = [...rows.slice(from), ...rows.slice(0, from)].find((other) => fold(other.node.title).startsWith(text));
      if (next) focusRow(next.node.id);
    } else return;
    event.preventDefault();
  };

  // ---- dragging: a row by its handle, among its siblings only. A new state may come meanwhile, so everything is asked for by id each time

  const dragging = useRef<{ aim(): void; stop(): void }>();
  useEffect(() => () => dragging.current?.stop(), []);
  useLayoutEffect(() => dragging.current?.aim(), [rows]);
  const startDrag = useCallback((event: ReactPointerEvent, id: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragging.current?.stop();
    const box = tree.current!;
    let y = event.clientY;
    let moved = false;
    /** Where it would go now. Undefined when it is not there any more. */
    const target = (): { from: number; drag: Drag } | undefined => {
      const all = [...box.querySelectorAll<HTMLElement>('[role=treeitem]')];
      const row = all.find((element) => element.dataset.id === id);
      if (!row) return undefined;
      const siblings = all.filter((element) => element.dataset.parent === row.dataset.parent);
      // A sibling is as tall as everything open inside it.
      const blocks = siblings.map((element) => {
        let end = all.indexOf(element);
        while (end + 1 < all.length && Number(all[end + 1]!.ariaLevel) > Number(element.ariaLevel)) end += 1;
        return { top: element.getBoundingClientRect().top, bottom: all[end]!.getBoundingClientRect().bottom, last: all[end]!.dataset.id! };
      });
      const from = siblings.indexOf(row);
      const over = blocks.filter((block) => y > (block.top + block.bottom) / 2).length;
      const index = over > from ? over - 1 : over;
      return { from, drag: over === 0 ? { id, index, at: siblings[0]!.dataset.id!, side: 'before' } : { id, index, at: blocks[over - 1]!.last, side: 'after' } };
    };
    const aim = () => {
      const now = target();
      if (!now) stop();
      else if (moved) setDrag((last) => (last && last.index === now.drag.index && last.at === now.drag.at && last.side === now.drag.side ? last : now.drag));
    };
    const onPointerMove = (event: PointerEvent) => { y = event.clientY; moved = true; aim(); };
    const timer = setInterval(() => {
      const { top, bottom } = box.getBoundingClientRect();
      const by = y < top + 24 ? -12 : y > bottom - 24 ? 12 : 0;
      if (by === 0 || !moved) return;
      box.scrollTop += by;
      aim();
    }, 40);
    const stop = () => {
      clearInterval(timer);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', onEscape, true);
      dragging.current = undefined;
      setDrag(undefined);
    };
    const onPointerUp = () => {
      const drop = moved ? target() : undefined;
      stop();
      if (drop && drop.drag.index !== drop.from) onMove(id, drop.drag.index);
    };
    const onEscape = (key: globalThis.KeyboardEvent) => {
      if (key.key !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      stop();
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', onEscape, true);
    dragging.current = { aim, stop };
  }, [onMove]);

  const actions = useMemo(() => ({
    toggle,
    startDrag,
    check: onCheck,
    full: onFull,
    select: (id: string) => { setFocused(id); onSelect(id); },
    focus: setFocused,
  }), [toggle, startDrag, onCheck, onFull, onSelect]);

  return (
    <div className="dossier-outline">
      <div className="dossier-filter">
        <input
          type="search"
          value={filter}
          placeholder="Filter the outline"
          aria-label="Filter the outline"
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && filter) { event.preventDefault(); setFilter(''); }
            if (event.key === 'ArrowDown' && activeId) { event.preventDefault(); focusRow(activeId); }
          }}
        />
        {counts.new > 0 && (
          <button type="button" className="dossier-button" aria-pressed={only === 'new'} title="Only what is new in the outline" onClick={() => setOnly(only === 'new' ? undefined : 'new')}>{counts.new} new</button>
        )}
        {counts.changes > 0 && (
          <button type="button" className="dossier-button" aria-pressed={only === 'changes'} title="Only what changed since the version it is compared with" onClick={() => setOnly(only === 'changes' ? undefined : 'changes')}>{counts.changes === 1 ? '1 change' : `${counts.changes} changes`}</button>
        )}
        {filtering && <span className="dossier-muted" role="status">{matches === 1 ? '1 match' : `${matches} matches`}</span>}
      </div>
      {useCase && (
        <p className="dossier-used-note"><span className="dossier-used-swatch" aria-hidden="true" />Used by “{useCase.title}”<button type="button" className="dossier-link" onClick={onClearUseCase}>Clear</button></p>
      )}
      <div
        ref={tree}
        className="dossier-tree"
        role="tree"
        aria-label="Outline of the document"
        onKeyDown={onKeyDown}
      >
        {shown.map((row) => (
          <OutlineRow
            key={`${row.parentId ?? ''}\n${row.node.id}`}
            node={row.node}
            level={row.level}
            position={row.position}
            size={row.size}
            parentId={row.parentId}
            expanded={row.expanded}
            hidden={row.hidden}
            used={row.used}
            usedInside={row.usedInside}
            query={row.matches ? filter.trim() : ''}
            active={row.node.id === activeId}
            selected={row.node.id === selected}
            movable={!filtering && row.size > 1}
            dragged={drag?.id === row.node.id}
            drop={drag?.at === row.node.id ? drag.side : undefined}
            actions={actions}
          />
        ))}
        {rows.length === 0 && <p className="dossier-muted dossier-nothing">Nothing matches the filter.</p>}
      </div>
    </div>
  );
}

interface OutlineRowProps extends Omit<Row, 'matches'> {
  query: string;
  active: boolean;
  selected: boolean;
  movable: boolean;
  dragged: boolean;
  drop: 'before' | 'after' | undefined;
  actions: {
    toggle(id: string, open: boolean): void;
    startDrag(event: ReactPointerEvent, id: string): void;
    check(id: string, checked: boolean): void;
    full(id: string, full: boolean): void;
    select(id: string): void;
    focus(id: string): void;
  };
}

/** What a screen reader says of a row besides its title and its check. */
function describe({ node, hidden, used }: Pick<OutlineRowProps, 'node' | 'hidden' | 'used'>): string {
  return [
    node.title,
    kindOf(node.kind).name,
    node.kind === 'MISSING' ? 'not found in the models' : undefined,
    node.new ? 'new in the outline' : undefined,
    node.change && CHANGES[node.change].title.toLowerCase(),
    node.full ? 'full blueprint' : undefined,
    used ? 'used by the selected use case' : undefined,
    hidden && node.checked ? 'not shown, because something above it is not checked' : undefined,
    node.kind === 'PART' && node.children.length === 0 ? 'empty' : undefined,
  ].filter(Boolean).join(', ');
}

const OutlineRow = memo(function OutlineRow({ node, level, position, size, parentId, expanded, hidden, used, usedInside, query, active, selected, movable, dragged, drop, actions }: OutlineRowProps) {
  const mark = markOf(node);
  const kind = kindOf(node.kind);
  const branch = node.children.length > 0;
  return (
    <div
      role="treeitem"
      className="dossier-row"
      data-id={node.id}
      data-parent={parentId ?? ''}
      data-kind={node.kind}
      data-hidden={hidden || undefined}
      data-used={used ? 'here' : usedInside ? 'inside' : undefined}
      data-dragged={dragged || undefined}
      data-drop={drop}
      aria-level={level}
      aria-posinset={position}
      aria-setsize={size}
      aria-expanded={branch ? expanded : undefined}
      aria-checked={MARKS[mark]}
      aria-selected={selected}
      aria-label={describe({ node, hidden, used })}
      tabIndex={active ? 0 : -1}
      style={{ paddingLeft: (level - 1) * 14 + 4 }}
      onClick={() => actions.select(node.id)}
      onFocus={() => actions.focus(node.id)}
    >
      <span
        className="dossier-twist"
        data-open={branch ? expanded : undefined}
        aria-hidden="true"
        onClick={(event) => { if (branch) { event.stopPropagation(); actions.toggle(node.id, !expanded); } }}
      />
      <span
        className="dossier-check"
        data-mark={mark}
        aria-hidden="true"
        onClick={(event) => { event.stopPropagation(); actions.check(node.id, !node.checked); }}
      />
      {kind.badge && <span className="dossier-badge" title={kind.name} aria-hidden="true">{kind.badge}</span>}
      <span className="dossier-title" title={node.kind === 'MISSING' ? `${node.id}: not found in the models` : node.title}><Title text={node.title} query={query} /></span>
      {node.kind === 'MISSING' && <span className="dossier-tag dossier-tag--missing">missing</span>}
      {node.new && <span className="dossier-tag dossier-tag--new" title="New in the outline: nobody has acted on it">new</span>}
      {node.change && <span className={`dossier-tag dossier-tag--since-${node.change.toLowerCase()}`} title={CHANGES[node.change].title}>{CHANGES[node.change].tag}</span>}
      {node.kind === 'PART' && !branch && <span className="dossier-muted">empty</span>}
      <span className="dossier-row-end">
        {node.kind === 'BLUEPRINT' && (
          <button
            type="button"
            tabIndex={-1}
            className="dossier-full"
            aria-hidden="true"
            data-on={node.full}
            title={node.full ? 'Full blueprint: everything in the model is included, also what is added to it later' : 'Include everything in the model, also what is added to it later'}
            onClick={(event) => { event.stopPropagation(); actions.full(node.id, !node.full); }}
          >
            Full
          </button>
        )}
        {movable && <span className="dossier-grip" title="Drag to reorder, or Alt+Up and Alt+Down" aria-hidden="true" onPointerDown={(event) => actions.startDrag(event, node.id)} onClick={(event) => event.stopPropagation()} />}
      </span>
    </div>
  );
});

/** `Shop - Orders` and `OrdersService.placeOrder` in two parts, so that a narrow outline keeps the last one. The match of the filter is marked. */
function Title({ text, query }: { text: string; query: string }) {
  const cut = /^(?:.* - |[\w$]+\.(?=[\w$]+$))/.exec(text)?.[0].length ?? 0;
  // Without accents a letter is still one letter, so the place is the same.
  const folded = Array.from(text, (letter) => fold(letter) || letter).join('');
  const at = query && folded.length === text.length ? folded.indexOf(fold(query)) : -1;
  const end = at < 0 ? -1 : at + fold(query).length;
  const piece = (from: number, to: number) => {
    const [start, stop] = [Math.max(from, at), Math.min(to, end)];
    return stop <= start ? text.slice(from, to) : <>{text.slice(from, start)}<mark>{text.slice(start, stop)}</mark>{text.slice(stop, to)}</>;
  };
  return <>{cut > 0 && <span className="dossier-lead">{piece(0, cut)}</span>}<span>{piece(cut, text.length)}</span></>;
}
