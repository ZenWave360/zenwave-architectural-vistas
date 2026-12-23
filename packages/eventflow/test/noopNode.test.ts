// FX-R18: a noop exit is drawn dashed and apart from commands, its label is not humanized, a call is labelled
// with the member it returns, and an unknown node type still renders.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getEdgeDasharray } from '../src/edgeStyle.ts';
import { humanizeLabel } from '../src/labelFormatting.ts';
import { getNodeTypeKey } from '../src/nodeTypeKey.ts';

const flow = JSON.parse(readFileSync(new URL('./fixtures/noop-flow.json', import.meta.url), 'utf8'));
const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('NOOP maps to its own node, not the command or event node', () => {
  assert.equal(getNodeTypeKey('NOOP'), 'noopNode');
  assert.notEqual(getNodeTypeKey('NOOP'), getNodeTypeKey('COMMAND'));
  assert.equal(getNodeTypeKey('FUTURE_TYPE'), 'eventNode');
});

test('an edge into a noop is dashed, other edges are unchanged', () => {
  assert.equal(getEdgeDasharray('CAUSATION', true), '6 4');
  assert.equal(getEdgeDasharray('CONDITIONAL', true), '6 4');
  assert.equal(getEdgeDasharray('CAUSATION'), undefined);
  assert.equal(getEdgeDasharray('CALL', false), undefined);
});

test('the fixture of dsl-views output has the noop nodes and the labelled edges', () => {
  const noops = flow.nodes.filter((node: { type: string }) => node.type === 'NOOP');
  assert.deepEqual(noops.map((node: { label: string }) => node.label), ['noop: already expired', 'noop']);
  const toNoop = flow.edges.filter((edge: { target: string }) => edge.target.startsWith('noop:'));
  assert.deepEqual(toNoop.map((edge: { type: string }) => edge.type), ['CONDITIONAL', 'CAUSATION']);
  assert.equal(toNoop[0].label, 'Order: not CREATED');
  assert.equal(flow.edges.find((edge: { type: string }) => edge.type === 'CALL').label, 'returns StockReleased');
});

test('the visualizer registers the noop node, keeps its label as written and dashes edges into it', () => {
  const visualizer = source('EventFlowVisualizer.tsx');
  assert.match(visualizer, /noopNode:\s*NoopNode/);
  assert.match(visualizer, /node\.type !== FlowNodeType\.NOOP \? humanizeLabel/);
  assert.match(visualizer, /FlowNodeType\.NOOP\s*\)\];/);
  assert.match(source('components/NoopNode.tsx'), /eventflow-noop-node/);
  assert.match(source('styles/eventflow.css'), /\.eventflow-noop-node \{[^}]*border: 2px dashed/);
  assert.match(source('index.ts'), /export \{ NoopNode \}/);
  // what humanizing would have done to the reason
  assert.notEqual(humanizeLabel('noop: already_expired'), 'noop: already_expired');
});
