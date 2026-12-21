import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EventFlowVisualizer, type FlowViewModel } from '@zenwave360/vistas-eventflow/react';
import { openSourceLineMessage, postToHost, type BridgeMessage, type RenderBundle } from './bootstrap';
import { GraphMap } from './GraphMap';
import {
  buildIndex,
  enabledSteps,
  findFinding,
  findingLine,
  findingsOf,
  groupByTuple,
  linkKey,
  pathStates,
  resolveTrace,
  shortestPath,
  showState,
  startStepOf,
  stepHighlight,
  stepLabel,
  takeStep,
  type GraphIndex,
  type TupleGraph,
} from './model';
import { Findings, Simulation, StateDetail, TupleStates } from './Panels';
import { readRenderBundle, readSelection } from './read';
import { Timeline } from './Timeline';
import type { Exploration, Finding, GraphEdge, TraceSelection, TraceStep } from './types';

/** What the host gave: the graph and what is derived from it once. */
interface Data {
  index: GraphIndex | null;
  grouped: TupleGraph | null;
  exploration: Exploration | null;
  findings: Finding[];
  startStep: TraceStep | undefined;
  flowGraph: FlowViewModel | null;
  diagramId: string | undefined;
}

/** The loaded trace and where the cursor stands on it. */
interface View {
  /** Indexes into the graph's edges: the steps after the start. */
  path: number[];
  /** 0 is the start state, path.length the last step. */
  cursor: number;
  /** Where the trace came from: a finding (its index), a state, or the user's own steps. */
  origin: 'none' | 'finding' | 'state' | 'manual';
  finding: number;
}

const NO_DATA: Data = { index: null, grouped: null, exploration: null, findings: [], startStep: undefined, flowGraph: null, diagramId: undefined };
const NO_VIEW: View = { path: [], cursor: 0, origin: 'none', finding: -1 };

function withFindings(data: Data): Data {
  const findings = findingsOf(data.exploration, data.index?.graph.start ?? '');
  return { ...data, findings, startStep: startStepOf(findings) };
}

/** The view a selection loads, or null when the graph has no such finding or state. */
function viewFor(data: Data, selection: TraceSelection): View | null {
  const { index } = data;
  if (!index) return null;
  let path: number[] | null = null;
  let origin: View['origin'] = 'state';
  let finding = -1;
  if (selection.finding) {
    finding = findFinding(data.findings, selection.finding);
    const trace = data.findings[finding]?.trace;
    if (finding < 0 || !trace) return null;
    path = resolveTrace(index, trace);
    origin = 'finding';
  } else if (selection.stateId) {
    path = shortestPath(index, selection.stateId);
  }
  if (!path) return null;
  const cursor = Math.min(selection.step ?? path.length, path.length);
  return { path, cursor, origin, finding };
}

function detectTheme(): 'light' | 'dark' {
  const classes = document.body.classList;
  if (classes.contains('vscode-light')) return 'light';
  if (classes.contains('vscode-dark') || classes.contains('vscode-high-contrast')) return 'dark';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function useTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState(detectTheme);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(detectTheme()));
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export interface StateGraphPageProps {
  /** Milliseconds between steps while playing. */
  playIntervalMs?: number;
  /** A graph shown before the host sends any, for running without a host (dev only). */
  initialBundle?: RenderBundle;
}

function dataFromBundle(previous: Data, bundle: RenderBundle): Data {
  let next = previous;
  if (bundle.stateGraph !== undefined) {
    const index = bundle.stateGraph ? buildIndex(bundle.stateGraph) : null;
    next = { ...next, index, grouped: index ? groupByTuple(index) : null };
  }
  if (bundle.exploration !== undefined) next = { ...next, exploration: bundle.exploration };
  if (bundle.flowGraph !== undefined) next = { ...next, flowGraph: bundle.flowGraph };
  if (bundle.diagramId !== undefined) next = { ...next, diagramId: bundle.diagramId };
  return bundle.stateGraph !== undefined || bundle.exploration !== undefined ? withFindings(next) : next;
}

/**
 * The state graph panel (FX-R18): F, the graph by member tuple; A, the timeline; manual simulation; the detail of the
 * state; the findings; and E, the EventFlow diagram with the current step lit. They share one trace and one cursor, so
 * they stay in step with no message between them. The host bridge (./bootstrap) must be imported before this module runs.
 */
export function StateGraphPage({ playIntervalMs = 900, initialBundle }: StateGraphPageProps) {
  const [data, setData] = useState<Data>(() => (initialBundle ? dataFromBundle(NO_DATA, initialBundle) : NO_DATA));
  const dataRef = useRef(data);
  const [view, setView] = useState<View>(NO_VIEW);
  const [playing, setPlaying] = useState(false);
  const [showAllStates, setShowAllStates] = useState(false);
  const theme = useTheme();

  const { index, grouped } = data;

  const load = useCallback((next: View) => {
    setPlaying(false);
    setView(next);
  }, []);

  useEffect(() => {
    const render = (bundle: RenderBundle) => {
      const next = dataFromBundle(dataRef.current, bundle);
      const reset = bundle.stateGraph !== undefined || bundle.exploration !== undefined;
      dataRef.current = next;
      setData(next);
      setShowAllStates(false);
      if (bundle.select) {
        load(viewFor(next, bundle.select) ?? NO_VIEW);
      } else if (reset) {
        load(NO_VIEW);
      }
    };
    const select = (selection: TraceSelection | undefined) => {
      if (!selection) return;
      const next = viewFor(dataRef.current, selection);
      if (next) load(next);
    };
    window.renderStateGraph = render;
    window.selectTrace = select;
    const pending: BridgeMessage[] = window.__stateGraphPendingMessages ?? [];
    window.__stateGraphPendingMessages = [];
    for (const message of pending) {
      if (message.type === 'renderStateGraph') render(readRenderBundle(message.payload));
      if (message.type === 'selectTrace') select(readSelection(message.payload));
    }
    if (initialBundle?.select) load(viewFor(dataRef.current, initialBundle.select) ?? NO_VIEW);
    return () => {
      delete window.renderStateGraph;
      delete window.selectTrace;
    };
  }, [load, initialBundle]);

  const pathLength = view.path.length;
  const states = useMemo(() => (index ? pathStates(index, view.path) : []), [index, view.path]);
  const currentId = states[view.cursor] ?? index?.startId ?? '';
  const currentNode = index?.nodeById.get(currentId);
  const currentEdge: GraphEdge | undefined = index && view.cursor > 0 ? index.graph.edges[view.path[view.cursor - 1]!] : undefined;
  const currentTuple = grouped?.tupleOf.get(currentId) ?? -1;

  const trace = useMemo(() => {
    const tuples = new Set<number>();
    const links = new Set<string>();
    if (grouped) {
      states.forEach((stateId, at) => {
        const tuple = grouped.tupleOf.get(stateId);
        if (tuple === undefined) return;
        tuples.add(tuple);
        const before = at > 0 ? grouped.tupleOf.get(states[at - 1]!) : undefined;
        if (before !== undefined && before !== tuple) links.add(linkKey(before, tuple));
      });
    }
    return { tuples, links };
  }, [grouped, states]);

  // Playing: one step each interval, and stop at the last.
  useEffect(() => {
    if (!playing) return undefined;
    if (view.cursor >= pathLength) {
      setPlaying(false);
      return undefined;
    }
    const timer = setTimeout(() => setView((current) => ({ ...current, cursor: Math.min(current.cursor + 1, current.path.length) })), playIntervalMs);
    return () => clearTimeout(timer);
  }, [playing, view.cursor, pathLength, playIntervalMs]);

  const move = (step: number) => {
    setPlaying(false);
    setView((current) => ({ ...current, cursor: Math.max(0, Math.min(current.path.length, step)) }));
  };

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (pathLength === 0) return;
    if (view.cursor >= pathLength) setView((current) => ({ ...current, cursor: 0 }));
    setPlaying(true);
  };

  const loadState = (stateId: string) => {
    if (!index) return;
    const path = shortestPath(index, stateId);
    if (path) load({ path, cursor: path.length, origin: 'state', finding: -1 });
  };

  const loadFinding = (at: number) => {
    const found = data.findings[at];
    if (!index || !found?.trace) return;
    const path = resolveTrace(index, found.trace);
    load({ path, cursor: path.length, origin: 'finding', finding: at });
  };

  const take = (edgeIndex: number) => {
    const taken = takeStep(view.path, view.cursor, edgeIndex);
    load({ path: taken.path, cursor: taken.cursor, origin: 'manual', finding: -1 });
  };

  const openLine = (line: number, edge?: GraphEdge, check?: string) => {
    postToHost(openSourceLineMessage({ line, command: edge?.command, timer: edge?.timer, stateId: edge?.to, check }));
  };

  const highlight = useMemo(() => {
    const step = currentEdge ?? (view.cursor === 0 ? data.startStep : undefined);
    return step ? stepHighlight(step, currentEdge ? stepLabel(currentEdge) : step.trigger) : null;
  }, [currentEdge, view.cursor, data.startStep]);

  const stepsHere = useMemo(() => (index ? enabledSteps(index, currentId) : []), [index, currentId]);

  const rootClass = `stategraph-page stategraph-page--${theme}`;
  if (!index || !grouped) {
    return (
      <div className={rootClass}>
        <p className="sg-empty" data-testid="waiting">Waiting for state graph data from host...</p>
      </div>
    );
  }

  const { graph } = index;
  const atRest = graph.nodes.filter((node) => node.atRest);
  const bad = atRest.filter((node) => node.verdict === 'bad').length;
  const tuple = currentTuple >= 0 ? grouped.tuples[currentTuple] : undefined;
  const tupleNodeIds = tuple ? (showAllStates ? tuple.nodeIds : tuple.nodeIds.slice(0, 80)) : [];
  const finding = view.finding >= 0 ? data.findings[view.finding] : undefined;
  const traceTitle =
    view.origin === 'finding' && finding ? `trace of ${finding.check}${findingLine(finding) ? ` at line ${findingLine(finding)}` : ''}`
    : view.origin === 'state' ? `shortest trace to ${states[states.length - 1]}`
    : view.origin === 'manual' ? 'your own steps'
    : 'choose a tuple, a finding or a step';

  const stepName = currentEdge ? stepLabel(currentEdge) : graph.start || 'start';

  return (
    <div className={rootClass} data-testid="stategraph" data-cursor={view.cursor} data-path-length={pathLength} data-state={currentId} data-playing={playing ? 'true' : undefined}>
      <header className="sg-header">
        <div>
          <h1 className="sg-h1">State graph · {graph.flow} · {graph.start}</h1>
          <p className="sg-muted sg-small">F, A and E show the same trace and the same step.</p>
        </div>
        <p className="sg-mono sg-small sg-muted" data-testid="stats">
          {graph.nodes.length} states · {graph.edges.length} steps · {grouped.tuples.length} tuples · {atRest.length} at rest · {bad} bad
        </p>
      </header>
      {!graph.complete || graph.cut ? (
        <p className="sg-notice" role="status" data-testid="notice">
          {graph.cut ? 'The graph is cut at the state cap: some states and steps are missing.' : 'The exploration is incomplete: some states and steps are missing.'}
        </p>
      ) : null}

      <section className="sg-section sg-f" aria-label="F, the graph by member tuple">
        <div className="sg-section-head">
          <h2 className="sg-h2">
            F · Graph by member tuple <span className="sg-muted sg-normal">({index.memberNames.join(' · ')}). A click loads the shortest trace to the tuple.</span>
          </h2>
          <div className="sg-legend sg-small sg-muted">
            <span><i className="sg-swatch sg-swatch--good" /> at rest, good</span>
            <span><i className="sg-swatch sg-swatch--bad" /> at rest, bad</span>
            <span><i className="sg-swatch sg-swatch--trace" /> in the trace</span>
            <span><i className="sg-swatch sg-swatch--current" /> current step</span>
            <span>⟳n: steps that change no member</span>
          </div>
        </div>
        <GraphMap
          index={index}
          grouped={grouped}
          currentTuple={currentTuple}
          traceTuples={trace.tuples}
          traceLinks={trace.links}
          onPickTuple={(at) => loadState(grouped.tuples[at]!.nodeIds[0]!)}
        />
        {tuple ? (
          <>
            <TupleStates nodeIds={tupleNodeIds} currentId={currentId} index={index.nodeById} onPick={loadState} />
            {tuple.nodeIds.length > tupleNodeIds.length ? (
              <button type="button" className="sg-btn sg-small" onClick={() => setShowAllStates(true)}>Show all {tuple.nodeIds.length}</button>
            ) : null}
          </>
        ) : null}
      </section>

      <div className="sg-columns">
        <section className="sg-section sg-a" aria-label="A, the timeline">
          <div className="sg-section-head">
            <h2 className="sg-h2">A · Timeline <span className="sg-muted sg-normal" data-testid="trace-title">{traceTitle} · step {view.cursor} of {pathLength}</span></h2>
            <div className="sg-controls" role="group" aria-label="Replay controls">
              <button type="button" className="sg-btn" aria-label="First step" disabled={view.cursor === 0} onClick={() => move(0)}>|◀</button>
              <button type="button" className="sg-btn" aria-label="Previous step" disabled={view.cursor === 0} onClick={() => move(view.cursor - 1)}>◀ Previous</button>
              <button type="button" className="sg-btn sg-btn--primary" aria-label={playing ? 'Pause' : 'Play'} disabled={pathLength === 0} onClick={togglePlay}>{playing ? 'Pause' : 'Play'}</button>
              <button type="button" className="sg-btn" aria-label="Next step" disabled={view.cursor >= pathLength} onClick={() => move(view.cursor + 1)}>Next ▶</button>
              <button type="button" className="sg-btn" aria-label="Last step" disabled={view.cursor >= pathLength} onClick={() => move(pathLength)}>▶|</button>
            </div>
          </div>
          <Timeline
            index={index}
            path={view.path}
            states={states}
            cursor={view.cursor}
            startStep={data.startStep}
            onMove={move}
            onOpenLine={(line, edge) => openLine(line, edge)}
          />
          <Simulation stateId={currentId} steps={stepsHere} onTake={take} />
        </section>

        <div className="sg-side">
          {currentNode ? <StateDetail node={currentNode} /> : null}
          <Findings
            findings={data.findings}
            selected={view.finding}
            onPick={loadFinding}
            onOpenLine={(found) => openLine(findingLine(found)!, undefined, found.check)}
          />
        </div>
      </div>

      <section className="sg-section sg-e" aria-label="E, the EventFlow diagram">
        <div className="sg-section-head">
          <h2 className="sg-h2">E · EventFlow <span className="sg-muted sg-normal">the current step is lit</span></h2>
          <p className="sg-small sg-muted" data-testid="e-caption">
            step {view.cursor}: <span className="sg-mono">{stepName}</span>
            {currentEdge ? ` · ${currentEdge.flowNodes.length} nodes, ${currentEdge.flowEdges.length} edges` : ''}
            {currentNode ? ` · ${Object.entries(currentNode.members).map(([name, state]) => `${name} ${showState(state)}`).join(', ')}` : ''}
          </p>
        </div>
        <div className="sg-flow-canvas" data-testid="flow-canvas">
          {data.flowGraph ? (
            <EventFlowVisualizer
              flowViewModel={data.flowGraph}
              diagramId={data.diagramId}
              theme={theme}
              editable={false}
              highlight={highlight}
            />
          ) : (
            <p className="sg-empty">The host sent no EventFlow view for this flow.</p>
          )}
        </div>
      </section>
    </div>
  );
}
