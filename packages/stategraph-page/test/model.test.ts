// FX-R18: grouping by member tuple, shortest traces, a finding's trace on the graph, and the steps a state enables.
// The graphs are real: the explorer's output for Arcadia's place-order flow and for a small flow (see the fixtures README).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  abbreviate,
  buildIndex,
  CHIP_HEIGHT,
  CHIP_WIDTH,
  enabledSteps,
  findFinding,
  findingsOf,
  groupByTuple,
  linkKey,
  pathStates,
  resolveTrace,
  shortestPath,
  startStepOf,
  stepHighlight,
  stepLabel,
  takeStep,
  verdictOf,
} from '../src/model.ts';
import type { Exploration, StateGraph } from '../src/types.ts';

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../stategraph-webview/test/fixtures/${name}.json`, import.meta.url), 'utf8')) as T;

const arcadia = fixture<StateGraph>('arcadia.flowStateGraph');
const arcadiaExploration = fixture<Exploration>('arcadia.flowExploration');
const small = fixture<StateGraph>('small.flowStateGraph');
const smallNoop = fixture<StateGraph>('small-noop.flowStateGraph');

test('the start is the first node and the member columns are the graph\'s members', () => {
  const index = buildIndex(arcadia);
  assert.equal(index.startId, 's0');
  assert.deepEqual(index.memberNames, ['Order', 'StockReservation', 'Payment', 'Fulfillment']);
  assert.deepEqual(shortestPath(index, 's0'), []);
  assert.equal(shortestPath(index, 'nope'), null);
});

test('a graph with no view members takes the member names of its nodes', () => {
  const index = buildIndex({ ...small, members: [] });
  assert.deepEqual(index.memberNames, ['Reservation', 'Payment']);
});

test('the shortest trace to every state is a chain of edges from the start, as short as a breadth-first search says', () => {
  const index = buildIndex(arcadia);
  // The reference: levels of a plain breadth-first search over the edges.
  const level = new Map<string, number>([['s0', 0]]);
  const queue = ['s0'];
  for (let head = 0; head < queue.length; head++) {
    for (const edgeIndex of index.out.get(queue[head]!) ?? []) {
      const to = arcadia.edges[edgeIndex]!.to;
      if (!level.has(to)) {
        level.set(to, level.get(queue[head]!)! + 1);
        queue.push(to);
      }
    }
  }
  assert.equal(level.size, arcadia.nodes.length, 'the whole graph is reachable from the start');
  for (const node of arcadia.nodes) {
    const path = shortestPath(index, node.id);
    assert.ok(path, node.id);
    assert.equal(path.length, level.get(node.id));
    let at = 's0';
    for (const edgeIndex of path) {
      assert.equal(arcadia.edges[edgeIndex]!.from, at);
      at = arcadia.edges[edgeIndex]!.to;
    }
    assert.equal(at, node.id);
  }
});

test('a state the start cannot reach has no trace', () => {
  const orphan = { ...small, nodes: [...small.nodes, { ...small.nodes[0]!, id: 'island' }] };
  assert.equal(shortestPath(buildIndex(orphan), 'island'), null);
});

test('nodes are grouped by their members tuple, and no node or edge is lost', () => {
  const index = buildIndex(arcadia);
  const grouped = groupByTuple(index);
  assert.equal(grouped.tuples.length, 58);
  assert.equal(grouped.tuples.reduce((sum, tuple) => sum + tuple.nodeIds.length, 0), arcadia.nodes.length);
  const folded = grouped.tuples.reduce((sum, tuple) => sum + tuple.loops, 0);
  const linked = [...grouped.links.values()].reduce((sum, count) => sum + count, 0);
  assert.equal(folded + linked, arcadia.edges.length);
  for (const node of arcadia.nodes) {
    const tuple = grouped.tuples[grouped.tupleOf.get(node.id)!]!;
    assert.deepEqual(tuple.states, index.memberNames.map((name) => node.members[name]));
  }
});

test('an edge that changes no member is a count on its tuple; one that changes a member is a link', () => {
  const index = buildIndex(arcadia);
  const grouped = groupByTuple(index);
  for (const edge of arcadia.edges) {
    const from = grouped.tupleOf.get(edge.from)!;
    const to = grouped.tupleOf.get(edge.to)!;
    const changes = Object.keys(edge.diff).length > 0;
    assert.equal(from !== to, changes, `${edge.from}→${edge.to} ${JSON.stringify(edge.diff)}`);
    if (changes) assert.ok(grouped.links.has(linkKey(from, to)));
  }
  assert.equal(grouped.tuples.reduce((sum, tuple) => sum + tuple.loops, 0), 1603);
});

test('a tuple counts the states at rest and the bad ones', () => {
  const grouped = groupByTuple(buildIndex(arcadia));
  const rest = arcadia.nodes.filter((node) => node.atRest);
  assert.equal(grouped.tuples.reduce((sum, tuple) => sum + tuple.rest, 0), rest.length);
  assert.equal(grouped.tuples.reduce((sum, tuple) => sum + tuple.bad, 0), rest.filter((node) => node.verdict === 'bad').length);
  assert.ok(grouped.tuples.some((tuple) => tuple.bad > 0) && grouped.tuples.some((tuple) => tuple.rest > tuple.bad));
});

test('the layers follow the steps from the start and no two chips overlap', () => {
  const index = buildIndex(arcadia);
  const grouped = groupByTuple(index);
  const startTuple = grouped.tuples[grouped.tupleOf.get('s0')!]!;
  assert.equal(startTuple.layer, 0);
  for (const key of grouped.links.keys()) {
    const [from, to] = key.split('>').map(Number) as [number, number];
    assert.ok(grouped.tuples[to]!.layer <= grouped.tuples[from]!.layer + 1, `${key} skips a layer`);
  }
  for (const [i, a] of grouped.tuples.entries()) {
    assert.ok(a.x + CHIP_WIDTH <= grouped.width && a.y + CHIP_HEIGHT <= grouped.height);
    for (const b of grouped.tuples.slice(i + 1)) {
      const apart = a.x + CHIP_WIDTH <= b.x || b.x + CHIP_WIDTH <= a.x || a.y + CHIP_HEIGHT <= b.y || b.y + CHIP_HEIGHT <= a.y;
      assert.ok(apart, `${a.states} and ${b.states} overlap`);
    }
  }
});

test('each finding of Arcadia places its trace on the graph, ending at the state the trace ends at', () => {
  const index = buildIndex(arcadia);
  const findings = findingsOf(arcadiaExploration, 'StartOrderCheckout');
  assert.equal(findings.length, 8);
  assert.deepEqual(findings.filter((finding) => !finding.trace).map((finding) => finding.check), ['E6', 'E6'], 'the findings of the flow have no trace');
  for (const finding of findings.filter((candidate) => candidate.trace)) {
    const path = resolveTrace(index, finding.trace!);
    assert.equal(path.length, finding.trace!.length - 1, `${finding.check} line ${finding.range?.line}`);
    assert.deepEqual(pathStates(index, path), finding.trace!.map((step) => step.state));
    path.forEach((edgeIndex, k) => {
      assert.equal(arcadia.edges[edgeIndex]!.command, finding.trace![k + 1]!.command);
      assert.equal(arcadia.edges[edgeIndex]!.timer, finding.trace![k + 1]!.timer);
    });
  }
});

test('a trace loads as far as the graph agrees with it', () => {
  const index = buildIndex(small);
  const finding = findingsOf(fixture<Exploration>('small.flowExploration'), 'Go')[0]!;
  const broken = [...finding.trace!.slice(0, 3), { ...finding.trace![3]!, state: 'nowhere' }];
  assert.equal(resolveTrace(index, broken).length, 2);
});

test('findings are those of the start, then those of the flow; a host names one by check, line and subject', () => {
  const exploration: Exploration = {
    starts: [{ start: 'A', findings: [{ check: 'E1', message: 'a', range: { line: 3 } }, { check: 'E3', message: 'b', range: { line: 3 }, subject: 'x' }] }, { start: 'B', findings: [{ check: 'E2', message: 'c' }] }],
    findings: [{ check: 'E6', message: 'flow' }],
  };
  const findings = findingsOf(exploration, 'A');
  assert.deepEqual(findings.map((finding) => finding.check), ['E1', 'E3', 'E6']);
  assert.equal(findFinding(findings, { check: 'E3', line: 3 }), 1);
  assert.equal(findFinding(findings, { check: 'E3', line: 3, subject: 'y' }), -1);
  assert.equal(findFinding(findings, { check: 'E6' }), 2);
  assert.deepEqual(findingsOf(null, 'A'), []);
});

test('the steps enabled at a state are its outgoing edges, with the members each changes', () => {
  const index = buildIndex(small);
  const steps = enabledSteps(index, 's0');
  assert.equal(steps.length, small.edges.filter((edge) => edge.from === 's0').length);
  const [first] = steps;
  assert.equal(first!.edge.command, 'reserve');
  assert.deepEqual(first!.changes, [{ member: 'Reservation', before: 'none', after: 'RESERVED' }]);
  // a state at rest enables nothing
  const rest = small.nodes.find((node) => node.atRest)!;
  assert.deepEqual(enabledSteps(index, rest.id), []);
});

test('a step that changes no member says so, and a timer or continuation is marked', () => {
  const index = buildIndex(smallNoop);
  const noop = smallNoop.edges.find((edge) => edge.noop)!;
  const [step] = enabledSteps(index, noop.from).filter((candidate) => candidate.edge === noop);
  assert.deepEqual(step!.changes, []);
  assert.equal(stepLabel(noop), '⏱ expire');
  assert.equal(stepLabel({ kind: 'continuation', command: 'ship' }), '↳ ship');
  assert.equal(stepLabel({ kind: 'delivery', command: 'pay' }), 'pay');
});

test('choosing an enabled step cuts the trace at the cursor and follows it', () => {
  const index = buildIndex(small);
  const trace = shortestPath(index, small.nodes.at(-1)!.id)!;
  assert.ok(trace.length >= 3);
  const alternative = enabledSteps(index, pathStates(index, trace)[1]!)[0]!.edgeIndex;
  const taken = takeStep(trace, 1, alternative);
  assert.deepEqual(taken, { path: [trace[0], alternative], cursor: 2 });
  assert.deepEqual(takeStep([], 0, 4), { path: [4], cursor: 1 });
});

test('a step lights the nodes and edges it crosses, and no step lights none', () => {
  const edge = arcadia.edges.find((candidate) => candidate.flowNodes.length > 0)!;
  assert.deepEqual(stepHighlight(edge, 'pay'), { nodeIds: edge.flowNodes, edgeIds: edge.flowEdges, label: 'pay' });
  assert.deepEqual(stepHighlight(edge), { nodeIds: edge.flowNodes, edgeIds: edge.flowEdges });
  assert.equal(stepHighlight(undefined), null);
});

test('abbreviations of states and the verdict of a node', () => {
  assert.equal(abbreviate('none'), '—');
  assert.equal(abbreviate('AUTHORIZATION_REQUESTED'), 'AUTH.REQ');
  assert.equal(abbreviate('[RESERVED, RELEASED]'), 'RESERVED+RELEASED');
  assert.equal(abbreviate('CAPTURED'), 'CAPTURED');
  const [moving] = arcadia.nodes;
  assert.equal(verdictOf(moving!), 'moving');
  assert.equal(verdictOf({ ...moving!, atRest: true, verdict: 'bad' }), 'bad');
  assert.equal(verdictOf({ ...moving!, atRest: true, verdict: 'good' }), 'good');
  assert.equal(verdictOf({ ...moving!, atRest: true }), 'rest');
});

test('the start step of a trace is the start\'s trigger, with the EventFlow nodes it lights', () => {
  const start = startStepOf(findingsOf(arcadiaExploration, 'StartOrderCheckout'))!;
  assert.equal(start.trigger, 'StartOrderCheckout');
  assert.deepEqual(start.flowNodes, ['event:StartOrderCheckout']);
  assert.equal(startStepOf([]), undefined);
});
