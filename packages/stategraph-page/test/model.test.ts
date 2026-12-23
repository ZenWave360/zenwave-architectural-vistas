// FX-R18: grouping by member tuple, shortest traces, a finding's trace on the graph, and the steps a state enables.
// The graphs are real: the explorer's output for Arcadia's place-order flow and for a small flow (see the fixtures README).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildIndex,
  checksRan,
  choiceText,
  chipText,
  enabledSteps,
  findFinding,
  findingRef,
  findingsOf,
  groupByTuple,
  linkKey,
  pathStates,
  resolveTrace,
  shortestPath,
  startStepOf,
  stateDetail,
  stepAt,
  stepHighlight,
  stepLabel,
  stepNotes,
  stepOrigin,
  takeStep,
  tupleVerdict,
  verdictOf,
} from '../src/model.ts';
import type { Exploration, GraphEdge, GraphNode, StateGraph, TraceStep } from '../src/types.ts';

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../stategraph-webview/test/fixtures/${name}.json`, import.meta.url), 'utf8')) as T;

const arcadia = fixture<StateGraph>('arcadia.flowStateGraph');
const arcadiaExploration = fixture<Exploration>('arcadia.flowExploration');
const arcadiaNoop = fixture<StateGraph>('arcadia-noop.flowStateGraph');
const joins = fixture<StateGraph>('small-joins.flowStateGraph');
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
  assert.equal(grouped.tuples.length, 59);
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
  assert.equal(grouped.tuples.reduce((sum, tuple) => sum + tuple.loops, 0), arcadia.edges.filter((edge) => Object.keys(edge.diff).length === 0).length);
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
  const { chipWidth, chipHeight } = grouped;
  const startTuple = grouped.tuples[grouped.tupleOf.get('s0')!]!;
  assert.equal(startTuple.layer, 0);
  for (const key of grouped.links.keys()) {
    const [from, to] = key.split('>').map(Number) as [number, number];
    assert.ok(grouped.tuples[to]!.layer <= grouped.tuples[from]!.layer + 1, `${key} skips a layer`);
  }
  for (const [i, a] of grouped.tuples.entries()) {
    assert.ok(a.x + chipWidth <= grouped.width && a.y + chipHeight <= grouped.height);
    for (const b of grouped.tuples.slice(i + 1)) {
      const apart = a.x + chipWidth <= b.x || b.x + chipWidth <= a.x || a.y + chipHeight <= b.y || b.y + chipHeight <= a.y;
      assert.ok(apart, `${a.states} and ${b.states} overlap`);
    }
  }
});

test('each finding of Arcadia places its trace on the graph, ending at the state the trace ends at', () => {
  const index = buildIndex(arcadia);
  const findings = findingsOf(arcadiaExploration, 'StartOrderCheckout');
  assert.equal(findings.length, 18);
  assert.deepEqual(findings.filter((finding) => !finding.trace).map((finding) => finding.check), ['E6'], 'the finding of the flow has no trace');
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

test('the text of a state in a chip and the verdict of a node', () => {
  assert.equal(chipText('none'), '—');
  assert.equal(chipText('AUTHORIZATION_REQUESTED'), 'AUTHORIZATION_REQUESTED');
  assert.equal(chipText('[RESERVED, RELEASED]'), 'RESERVED+RELEASED');
  assert.equal(chipText('REJECTED_BY_THE_CUSTOMER_NOTIFICATION_GATEWAY'), 'REJECTED_BY_THE_…ICATION_GATEWAY');
  const [moving] = arcadia.nodes;
  assert.equal(verdictOf(moving!), 'moving');
  assert.equal(verdictOf({ ...moving!, atRest: true, verdict: 'bad' }), 'bad');
  assert.equal(verdictOf({ ...moving!, atRest: true, verdict: 'good' }), 'good');
  assert.equal(verdictOf({ ...moving!, atRest: true }), 'rest');
});

test('the start step of a trace is the start\'s trigger, with the EventFlow nodes it lights', () => {
  const start = startStepOf(arcadiaExploration, 'StartOrderCheckout')!;
  assert.equal(start.trigger, 'StartOrderCheckout');
  assert.deepEqual(start.flowNodes, ['event:StartOrderCheckout']);
  assert.equal(start.line, 86, 'the line of the keyword, not of its comment');
  assert.equal(startStepOf(null, 'StartOrderCheckout'), undefined);
  assert.equal(startStepOf(arcadiaExploration, 'Other'), undefined);
});

test('a start with no findings has its start step from a state at rest, or only its line and event', () => {
  const [own] = arcadiaExploration.starts!.filter((start) => start.start === 'StartOrderCheckout');
  const clean: Exploration = { starts: [{ ...own!, findings: [] }] };
  assert.deepEqual(startStepOf(clean, 'StartOrderCheckout'), own!.findings![0]!.trace![0]);
  const bare = startStepOf({ starts: [{ start: 'Go', line: 5 }] }, 'Go')!;
  assert.deepEqual([bare.trigger, bare.line, bare.emits, bare.flowNodes], ['Go', 5, ['Go'], []]);
});

test('of parallel edges between two states, a trace takes the one its step describes', () => {
  for (const graph of [arcadia, arcadiaNoop]) {
    const index = buildIndex(graph);
    const byPair = new Map<string, number[]>();
    graph.edges.forEach((edge, at) => byPair.set(`${edge.from}>${edge.to}`, [...(byPair.get(`${edge.from}>${edge.to}`) ?? []), at]));
    const parallel = [...byPair.values()].filter((edges) => edges.length > 1);
    assert.ok(parallel.length > 0);
    for (const at of parallel.flat()) {
      const { from, to, ...step } = graph.edges[at]!;
      const before = shortestPath(index, from)!;
      const trace: TraceStep[] = [...before, at].map((edgeIndex) => {
        const { from: _from, to: state, ...info } = graph.edges[edgeIndex]!;
        return { ...info, state };
      });
      assert.equal(resolveTrace(index, trace).at(-1), at, `${from}→${to} ${step.command} ${step.emits}`);
    }
  }
});

test('parallel edges that differ only in the outcome chosen are told apart by it', () => {
  const edge = arcadia.edges.find((candidate) => candidate.from === 's0' && candidate.chosen)!;
  const other = { ...edge, chosen: { ...edge.chosen!, option: 9, outcome: `${edge.command} (Other)` } };
  const index = buildIndex({ ...arcadia, edges: [edge, other] });
  const step = ({ from: _from, to: state, ...info }: GraphEdge): TraceStep => ({ ...info, state });
  assert.deepEqual(resolveTrace(index, [step(edge)]), [0]);
  assert.deepEqual(resolveTrace(index, [step(other)]), [1]);
});

/** All a simulation card says of a step but the state it goes to, which only names it. */
const card = ({ edge, changes }: ReturnType<typeof enabledSteps>[number]) => JSON.stringify([stepLabel(edge), stepOrigin(edge), edge.line, changes, edge.emits, stepNotes(edge)]);

test('no two steps enabled at a state read the same', () => {
  for (const [name, graph] of Object.entries({ arcadia, arcadiaNoop, small, smallNoop, joins })) {
    const index = buildIndex(graph);
    for (const node of graph.nodes) {
      const cards = enabledSteps(index, node.id).map(card);
      assert.deepEqual(cards.filter((text, at) => cards.indexOf(text) !== at), [], `${name} ${node.id}`);
    }
  }
});

test('the outcome a step chose reads in short words, without the command again', () => {
  const text = (outcome: string, option = 0) => choiceText({ command: 'pay', option, outcome });
  assert.equal(text('pay [authorized] (PaymentAuthorized)'), 'outcome 1: authorized (PaymentAuthorized)');
  assert.equal(text('pay (Paid)', 1), 'outcome 2: (Paid)');
  assert.equal(text('pay [ok] (Paid) → hold [held] (Held)'), 'outcome 1: ok (Paid) → hold [held] (Held)');
  assert.equal(text('pay → getStatus (Started)'), 'outcome 1: getStatus (Started)');
  assert.equal(text('pay'), 'outcome 1: no event');
  assert.equal(text('payment (Paid)'), 'outcome 1: payment (Paid)', 'another command that starts the same is kept');
});

test('a leaner trace step, from an older server, still finds its edge', () => {
  const index = buildIndex(arcadiaNoop);
  const edge = arcadiaNoop.edges[0]!;
  const step = { state: edge.to, kind: edge.kind, command: edge.command, line: edge.line } as TraceStep;
  assert.deepEqual(resolveTrace(index, [step]), [0]);
});

/** What the state detail says of a state, without its name. */
const says = (node: GraphNode) => JSON.stringify([...stateDetail(node).map((field) => [field.label, field.values]), verdictOf(node), node.expanded]);

test('no two states of a graph have the same detail (FX-R17)', () => {
  for (const graph of [arcadia, arcadiaNoop, small, smallNoop, joins]) {
    const seen = new Map<string, string>();
    for (const node of graph.nodes) {
      const text = says(node);
      assert.equal(seen.get(text), undefined, `${node.id} reads as ${seen.get(text)}: ${text}`);
      seen.set(text, node.id);
    }
  }
});

test('each thing that tells a state apart changes its detail', () => {
  const base: GraphNode = {
    id: 's1', members: { Order: 'CREATED' }, pending: [{ event: 'A', command: 'close', line: 3 }], timers: ['t after A'], spentTimers: [], ends: [], atRest: false, expanded: true,
    pendingAsyncCalls: [{ command: 'notify', caller: 'open', line: 8 }],
    continuations: ['pay on Payment (STARTED)'],
    chosen: [{ command: 'pay', option: 0, outcome: 'pay (Paid)', trigger: 'A', line: 4, caller: 'open', at: 0, rows: [0], silent: ['log'], undo: { Order: 'none' } }],
    halfJoins: [{ command: 'close', line: 3, seen: ['A'], waits: ['B'] }],
    joinCounts: [{ command: 'close', line: 3, counts: [1, 0], fired: false }],
    retries: { pay: 1 },
    rules: { small: 'holds' },
  };
  const chosen = base.chosen![0]!;
  const others: Array<Partial<GraphNode>> = [
    { members: { Order: 'CONFIRMED' } },
    { pending: [{ event: 'A', command: 'close', line: 9 }] },
    { timers: [], spentTimers: ['t after A'] },
    { timers: [], cancelledTimers: ['t after A'] },
    { pendingAsyncCalls: [{ command: 'notify', caller: 'other', line: 8 }] },
    { pendingAsyncCalls: [{ command: 'notify', caller: 'open', line: 9 }] },
    { continuations: ['pay on Payment (DONE)'] },
    { ends: ['Closed'] },
    { expanded: false },
    { halfJoins: [{ command: 'close', line: 3, seen: ['B'], waits: ['A'] }] },
    { halfJoins: [{ command: 'close', line: 7, seen: ['A'], waits: ['B'] }] },
    { joinCounts: [{ command: 'close', line: 3, counts: [2, 0], fired: false }] },
    { joinCounts: [{ command: 'close', line: 3, counts: [], fired: true }] },
    { retries: { pay: 2 } },
    { rules: { small: 'does not hold' } },
    ...[{ option: 1 }, { outcome: 'pay (Declined)' }, { trigger: 'B' }, { line: 5 }, { caller: 'other' }, { at: 1 }, { rows: [0, 1] }, { silent: [] }, { undo: { Order: 'CREATED' } }]
      .map((other) => ({ chosen: [{ ...chosen, ...other }] })),
  ];
  const all = [base, ...others.map((other) => ({ ...base, ...other }))].map(says);
  assert.equal(new Set(all).size, all.length);
});

test('the detail reads in words', () => {
  const of = (node: Partial<GraphNode>) => Object.fromEntries(stateDetail({ id: 's', members: {}, pending: [], timers: [], ends: [], atRest: false, ...node }).map((field) => [field.field, field.values]));
  const detail = of({
    pending: [{ event: 'A', command: 'close', line: 3 }],
    chosen: [{ command: 'pay', option: 1, outcome: 'pay [ok] (Paid)', trigger: 'A', line: 4, at: 0, rows: [0], silent: ['log'], undo: { Order: 'none' } }],
    halfJoins: [{ command: 'close', line: 3, seen: ['A'], waits: ['B'] }],
    joinCounts: [{ command: 'close', line: 3, counts: [1, 0], fired: false }],
    retries: { pay: 2 },
    rules: { small: 'does not hold' },
  });
  assert.deepEqual(detail.pending, ['A → close (line 3)']);
  assert.deepEqual(detail.chosen, ['pay (on A, line 4): outcome 2, pay [ok] (Paid); stopped at operation 1; rows taken: 1; did nothing: log; a noop sets back Order to —']);
  assert.deepEqual(detail.halfJoins, ['close (line 3): has A, waits for B']);
  assert.deepEqual(detail.joinCounts, ['close (line 3): 1 and 0 seen, by group']);
  assert.deepEqual(detail.retries, ['pay ×2']);
  assert.deepEqual(detail.rules, ['small does not hold']);
  // what the state holds nothing of is an empty field, or no field at all
  assert.deepEqual(of({}), { members: [], pending: [], pendingAsyncCalls: [], timers: [], spentTimers: [], cancelledTimers: [], continuations: [], ends: [] });
});

test('a tuple is good or bad only when its states at rest have a verdict', () => {
  const unchecked: StateGraph = { ...smallNoop, checks: 'not run', nodes: smallNoop.nodes.map((node) => (node.atRest ? { ...node, verdict: null } : node)) };
  assert.deepEqual([...new Set(groupByTuple(buildIndex(unchecked)).tuples.map(tupleVerdict))].sort(), ['moving', 'rest']);
  assert.deepEqual([...new Set(groupByTuple(buildIndex(smallNoop)).tuples.map(tupleVerdict))].sort(), ['bad', 'good', 'moving']);
  assert.equal(checksRan(arcadiaExploration, 'StartOrderCheckout'), true);
  assert.equal(checksRan({ starts: [{ start: 'Go', checks: 'not run' }] }, 'Go'), false);
  assert.equal(checksRan(null, 'Go'), null);
});

test('a step says where it comes from: the event it takes, or the one its timer started with', () => {
  assert.equal(stepOrigin({ kind: 'delivery', trigger: 'A' }), 'on A');
  assert.equal(stepOrigin({ kind: 'timer', trigger: 'A' }), 'timer after A');
  assert.equal(stepOrigin({ kind: 'timer' }), 'timer');
  assert.equal(stepOrigin({ kind: 'continuation', trigger: 'A' }), 'continuation on A');
  assert.equal(stepOrigin({ kind: 'asyncCall' }), 'async call');
});

test('the key of a finding is its check, line and subject; a finding with no trace or line has none', () => {
  const findings = findingsOf(arcadiaExploration, 'StartOrderCheckout');
  assert.deepEqual(findingRef(findings.find((finding) => finding.check === 'E3')!), { check: 'E3', line: 336, subject: 'Order' });
  assert.deepEqual(findingRef(findings.find((finding) => finding.check === 'E2')!), { check: 'E2', line: 338 });
  assert.equal(findingRef(findings.find((finding) => finding.check === 'E6')!), undefined);
  assert.equal(findingRef({ ...findings[0]!, range: undefined }), undefined);
  // each names one finding of the start
  findings.forEach((finding, at) => {
    const ref = findingRef(finding);
    if (ref) assert.equal(findFinding(findings, ref), at);
  });
});

test('every node and edge a step crosses is one of the EventFlow view, the noops of a command included', () => {
  for (const name of ['arcadia', 'arcadia-noop', 'small', 'small-noop', 'small-joins']) {
    const graph = fixture<StateGraph>(`${name}.flowStateGraph`);
    const view = fixture<{ nodes: Array<{ id: string }>; edges: Array<{ id: string }> }>(`${name}.eventFlowView`);
    const nodes = new Set(view.nodes.map((node) => node.id));
    const edges = new Set(view.edges.map((edge) => edge.id));
    for (const edge of graph.edges) {
      assert.deepEqual(edge.flowNodes.filter((id) => !nodes.has(id)), [], name);
      assert.deepEqual(edge.flowEdges.filter((id) => !edges.has(id)), [], name);
    }
  }
});

test('a step is found on a trace by the state it reaches and its command, and not when another command reaches the state', () => {
  const index = buildIndex(smallNoop);
  const finding = findingsOf(fixture<Exploration>('small-noop.flowExploration'), smallNoop.start)[0]!;
  const path = resolveTrace(index, finding.trace!);
  path.forEach((edgeIndex, at) => {
    const { to, command, timer } = index.graph.edges[edgeIndex]!;
    assert.equal(stepAt(index, path, { stateId: to, command, timer }), at + 1);
    assert.equal(stepAt(index, path, { stateId: to, command: 'another' }), -1);
  });
  assert.equal(stepAt(index, path, { stateId: 'nowhere' }), -1);
});
