// What the page keeps of a host's payloads (the protocol of packages/stategraph-webview/README.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readExploration, readRenderBundle, readSelection, readStateGraph } from '../src/read.ts';

const fixture = (name: string): any => JSON.parse(readFileSync(new URL(`../../stategraph-webview/test/fixtures/${name}.json`, import.meta.url), 'utf8'));

test('the graph of the server is kept whole', () => {
  const raw = fixture('arcadia.flowStateGraph');
  const graph = readStateGraph(raw)!;
  assert.equal(graph.nodes.length, raw.nodes.length);
  assert.equal(graph.edges.length, raw.edges.length);
  assert.deepEqual(graph.members, raw.members);
  assert.deepEqual(graph.nodes[10], raw.nodes[10]);
  assert.deepEqual(graph.edges[10], raw.edges[10]);
  assert.deepEqual([graph.flow, graph.start, graph.complete, graph.cut], ['PlaceOrderFlow', 'StartOrderCheckout', true, false]);
});

test('a leaner graph gets empty lists, and what is not a graph is none', () => {
  const graph = readStateGraph({ nodes: [{ id: 's0' }, { nope: 1 }, { id: 's1', atRest: true, verdict: 'good' }], edges: [{ from: 's0', to: 's1' }, { from: 's0' }] })!;
  assert.deepEqual(graph.nodes[0], { id: 's0', members: {}, pending: [], timers: [], ends: [], atRest: false });
  assert.equal(graph.nodes.length, 2);
  assert.deepEqual(graph.edges, [{ from: 's0', to: 's1', kind: 'delivery', emits: [], diff: {}, flowNodes: [], flowEdges: [] }]);
  assert.deepEqual(graph.members, []);
  for (const value of [null, undefined, 3, 'x', [], {}, { nodes: [], edges: [] }, { nodes: [{ id: 's0' }] }]) assert.equal(readStateGraph(value), null);
});

test('a pending delivery keeps the line of its when, and a state keeps what tells it apart', () => {
  const graph = readStateGraph(fixture('small-joins.flowStateGraph'))!;
  assert.deepEqual(graph.nodes, fixture('small-joins.flowStateGraph').nodes);
  assert.ok(graph.nodes.some((node) => node.pending.some((delivery) => delivery.line !== undefined)));
});

test('a graph the server cut or did not finish says so', () => {
  const base = { nodes: [{ id: 's0' }], edges: [] };
  assert.deepEqual([readStateGraph({ ...base, cut: true, complete: false })!.cut, readStateGraph({ ...base, cut: true, complete: false })!.complete], [true, false]);
  assert.equal(readStateGraph(base)!.complete, true);
});

test('a selection names a finding or a state; a finding wins; a step is a whole number from 0', () => {
  assert.deepEqual(readSelection({ finding: { check: 'E3', line: 362, subject: 'x', extra: 1 }, step: 2.7 }), { finding: { check: 'E3', line: 362, subject: 'x' }, step: 2 });
  assert.deepEqual(readSelection({ stateId: 's5' }), { stateId: 's5' });
  assert.deepEqual(readSelection({ finding: { check: 'E1' }, stateId: 's5' }), { finding: { check: 'E1' } });
  assert.deepEqual(readSelection({ stateId: 's5', step: -1 }), { stateId: 's5' });
  assert.deepEqual(readSelection({ stateId: 's5', manual: true }), { stateId: 's5', manual: true });
  assert.deepEqual(readSelection({ stateId: 's5', manual: 'yes' }), { stateId: 's5' });
  assert.deepEqual([readRenderBundle({ renderId: '7' }).renderId, 'renderId' in readRenderBundle({ renderId: 7 })], ['7', false]);
  const at = { stateId: 's2', command: 'reserve' };
  assert.deepEqual(readSelection({ finding: { check: 'E1' }, at: { ...at, extra: 1 } }), { finding: { check: 'E1' }, at });
  assert.deepEqual(readSelection({ stateId: 's5', at: { command: 'reserve' } }), { stateId: 's5' });
  assert.deepEqual(readSelection({ stateId: 's5', lost: 'step' }), { stateId: 's5', lost: 'step' });
  assert.deepEqual(readSelection({ lost: 'trace', manual: true }), { lost: 'trace', manual: true });
  assert.deepEqual([readSelection({ lost: 'step' }), readSelection({ lost: 'x' }), readSelection({ stateId: 's5', lost: 'trace' })], [undefined, undefined, { stateId: 's5' }]);
  for (const value of [null, undefined, 'x', {}, { finding: { line: 3 } }, { stateId: '' }, { stateId: 4 }]) assert.equal(readSelection(value), undefined);
});

test('a bundle carries only what the host sent', () => {
  assert.deepEqual(readRenderBundle(undefined), {});
  assert.deepEqual(readRenderBundle({ diagramId: 'd' }), { diagramId: 'd' });
  assert.deepEqual(readRenderBundle({ stateGraph: null, exploration: null, flowGraph: null }), { stateGraph: null, exploration: null, flowGraph: null });
  assert.deepEqual(readRenderBundle({ links: ['sequence', 'other', 'replay'] }), { links: ['replay', 'sequence'] });
  for (const links of [null, [], 'replay']) assert.deepEqual(readRenderBundle({ links }), { links: [] });
  const bundle = readRenderBundle({ stateGraph: fixture('small.flowStateGraph'), exploration: fixture('small.flowExploration'), flowGraph: fixture('small.eventFlowView'), select: { stateId: 's2' } });
  assert.equal(bundle.stateGraph!.nodes.length, 5);
  assert.equal(bundle.exploration!.flow, 'F');
  assert.ok(Array.isArray(bundle.flowGraph!.nodes));
  assert.deepEqual(bundle.select, { stateId: 's2' });
  assert.equal(readExploration('x'), null);
});
