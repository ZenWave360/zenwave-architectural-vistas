// FX-R13: the diagram emphasises the ids a host gives and dims the rest; it does not compute a trace.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  highlightKey,
  markIds,
  resolveHighlight,
  unionBounds,
  viewportToReveal,
} from '../src/highlight.ts';

import type { ResolvedHighlight } from '../src/highlight.ts';

const nodeEmphasis = (resolved: ResolvedHighlight | null, id: string) => (resolved ? (resolved.nodes.has(id) ? 'highlighted' : 'dimmed') : undefined);
const edgeEmphasis = (resolved: ResolvedHighlight | null, id: string) => (resolved ? (resolved.edges.has(id) ? 'highlighted' : 'dimmed') : undefined);

const edges = [
  { id: 'e1', source: 'a', target: 'b' },
  { id: 'e2', source: 'b', target: 'c' },
];

test('listed nodes and edges are emphasised, the rest is dimmed', () => {
  const resolved = resolveHighlight({ nodeIds: ['a', 'b'], edgeIds: ['e1'] }, ['a', 'b', 'c'], edges);
  assert.equal(nodeEmphasis(resolved, 'a'), 'highlighted');
  assert.equal(nodeEmphasis(resolved, 'c'), 'dimmed');
  assert.equal(edgeEmphasis(resolved, 'e1'), 'highlighted');
  assert.equal(edgeEmphasis(resolved, 'e2'), 'dimmed');
});

test('an edge is not emphasised because its nodes are', () => {
  const resolved = resolveHighlight({ nodeIds: ['a', 'b'], edgeIds: [] }, ['a', 'b', 'c'], edges);
  assert.equal(edgeEmphasis(resolved, 'e1'), 'dimmed');
});

test('unknown ids are ignored, and a highlight with no known id is no highlight', () => {
  const resolved = resolveHighlight({ nodeIds: ['a', 'ghost'], edgeIds: ['nope'] }, ['a', 'b', 'c'], edges);
  assert.deepEqual([...resolved!.nodes], ['a']);
  assert.deepEqual([...resolved!.edges], []);
  assert.equal(resolveHighlight({ nodeIds: ['ghost'], edgeIds: ['nope'] }, ['a'], edges), null);
  assert.equal(resolveHighlight({ nodeIds: [], edgeIds: [] }, ['a'], edges), null);
  assert.equal(resolveHighlight(null, ['a'], edges), null);
  assert.equal(nodeEmphasis(null, 'a'), undefined);
  assert.equal(edgeEmphasis(null, 'e1'), undefined);
});

test('edges alone are enough', () => {
  const resolved = resolveHighlight({ nodeIds: [], edgeIds: ['e2'] }, ['a', 'b', 'c'], edges);
  assert.equal(edgeEmphasis(resolved, 'e2'), 'highlighted');
  assert.equal(nodeEmphasis(resolved, 'a'), 'dimmed');
});

test('a synthetic outcome node follows the real edges it stands for', () => {
  const synthetic = 'synthetic:outcome:cmd::ok';
  const drawn = [
    { id: `${synthetic}:in`, source: 'cmd', target: synthetic },
    { id: `${synthetic}:e1`, source: synthetic, target: 'x' },
    { id: `${synthetic}:e2`, source: synthetic, target: 'y' },
    { id: 'other', source: 'x', target: 'y' },
  ];
  const resolved = resolveHighlight({ nodeIds: ['cmd', 'x'], edgeIds: ['e1'] }, ['cmd', 'x', 'y', synthetic], drawn);
  assert.equal(nodeEmphasis(resolved, synthetic), 'highlighted');
  assert.equal(edgeEmphasis(resolved, `${synthetic}:in`), 'highlighted');
  assert.equal(edgeEmphasis(resolved, `${synthetic}:e1`), 'highlighted');
  assert.equal(edgeEmphasis(resolved, `${synthetic}:e2`), 'dimmed');
  assert.equal(edgeEmphasis(resolved, 'other'), 'dimmed');
  const untouched = resolveHighlight({ nodeIds: ['y'], edgeIds: [] }, ['cmd', 'x', 'y', synthetic], drawn);
  assert.equal(nodeEmphasis(untouched, synthetic), 'dimmed');
});

test('the key follows the ids, not the label', () => {
  assert.equal(highlightKey({ nodeIds: ['a'], edgeIds: [], label: 'one' }), highlightKey({ nodeIds: ['a'], edgeIds: [], label: 'two' }));
  assert.notEqual(highlightKey({ nodeIds: ['a'], edgeIds: [] }), highlightKey({ nodeIds: ['b'], edgeIds: [] }));
  assert.equal(highlightKey(null), '');
});

test('the view stays when the highlighted bounds are on screen', () => {
  const pane = { width: 1000, height: 600 };
  assert.equal(viewportToReveal({ x: 100, y: 100, width: 200, height: 100 }, { x: 0, y: 0, zoom: 1 }, pane, 0.1), null);
  assert.equal(viewportToReveal({ x: 100, y: 100, width: 200, height: 100 }, { x: 50, y: 20, zoom: 0.5 }, pane, 0.1), null);
});

test('off-screen bounds are centred and the zoom is kept when they fit', () => {
  const next = viewportToReveal({ x: 5000, y: 100, width: 200, height: 100 }, { x: 0, y: 0, zoom: 0.8 }, { width: 1000, height: 600 }, 0.1)!;
  assert.equal(next.zoom, 0.8);
  assert.equal(next.x, 500 - 5100 * 0.8);
  assert.equal(next.y, 300 - 150 * 0.8);
});

test('bounds bigger than the pane lower the zoom, not below the minimum', () => {
  const pane = { width: 1000, height: 600 };
  const next = viewportToReveal({ x: 0, y: 0, width: 4000, height: 300 }, { x: 0, y: 0, zoom: 1 }, pane, 0.1)!;
  assert.equal(next.zoom, 920 / 4000);
  const floor = viewportToReveal({ x: 0, y: 0, width: 40000, height: 300 }, { x: 0, y: 0, zoom: 1 }, pane, 0.1)!;
  assert.equal(floor.zoom, 0.1);
  assert.equal(viewportToReveal({ x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, zoom: 1 }, { width: 0, height: 0 }, 0.1), null);
});

test('unionBounds covers every rectangle', () => {
  assert.deepEqual(unionBounds([{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 30, width: 10, height: 10 }]), { x: 0, y: 0, width: 30, height: 40 });
  assert.equal(unionBounds([]), null);
});

test('marking copies only the highlighted items and keeps the identity of the rest (300 nodes)', () => {
  const nodes = Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, data: { i } }));
  const marked = markIds(nodes, new Set(['n3', 'n250']), (node) => ({ ...node, className: 'on' }));
  assert.equal(marked.length, 300);
  const copied = marked.filter((node, i) => node !== nodes[i]);
  assert.deepEqual(copied.map((node) => node.id), ['n3', 'n250']);
  assert.equal(marked[0], nodes[0]);
  assert.equal(marked[299], nodes[299]);
  assert.equal(marked[3].data, nodes[3].data);
  // The next step copies two others; the ones left behind are the originals again.
  const next = markIds(nodes, new Set(['n4', 'n5']), (node) => ({ ...node, className: 'on' }));
  assert.equal(next.filter((node, i) => node !== nodes[i]).length, 2);
});
