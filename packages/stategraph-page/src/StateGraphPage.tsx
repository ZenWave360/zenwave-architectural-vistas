import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EventFlowVisualizer, type FlowViewModel } from '@zenwave360/vistas-eventflow/react';
import { openReplayMessage, openSequenceMessage, openSourceLineMessage, postToHost, selectionChangedMessage, type BridgeMessage, type RenderBundle } from './bootstrap';
import { GraphMap } from './GraphMap';
import {
  buildIndex,
  checksRan,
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
  stepAt,
  stepHighlight,
  stepLabel,
  takeStep,
  type GraphIndex,
  type TupleGraph,
} from './model';
import { Findings, Simulation, StateDetail, TupleStates } from './Panels';
import { readRenderBundle, readSelection } from './read';
import { Timeline } from './Timeline';
import type { Exploration, Finding, FindingLink, FindingRef, GraphEdge, SelectionReport, StepInfo, StepRef, TraceSelection } from './types';

/** What the host gave: the graph and what is derived from it once. */
interface Data {
  index: GraphIndex | null;
  grouped: TupleGraph | null;
  exploration: Exploration | null;
  findings: Finding[];
  startStep: StepInfo | undefined;
  links: readonly FindingLink[];
  flowGraph: FlowViewModel | null;
  diagramId: string | undefined;
  /** The host's name for the render shown; sent back with what the user does on it. */
  renderId: string | undefined;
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

const NO_DATA: Data = { index: null, grouped: null, exploration: null, findings: [], startStep: undefined, links: [], flowGraph: null, diagramId: undefined, renderId: undefined };
const NO_VIEW: View = { path: [], cursor: 0, origin: 'none', finding: -1 };

function withFindings(data: Data): Data {
  const start = data.index?.graph.start ?? '';
  return { ...data, findings: findingsOf(data.exploration, start), startStep: startStepOf(data.exploration, start) };
}

/** The view of a finding: its trace at the last state, or the start state for a finding that has none (one of the flow as a whole). */
function findingView(data: Data, index: GraphIndex, at: number): View {
  const path = resolveTrace(index, data.findings[at]?.trace ?? []);
  return { path, cursor: path.length, origin: 'finding', finding: at };
}

/** The view a selection loads, or null when the graph has no such finding or state. */
function viewFor(data: Data, selection: TraceSelection): View | null {
  const { index } = data;
  if (!index) return null;
  let view: View | null = null;
  if (selection.finding) {
    const at = findFinding(data.findings, selection.finding);
    if (at >= 0) view = findingView(data, index, at);
  } else if (selection.stateId) {
    const path = shortestPath(index, selection.stateId);
    if (path) view = { path, cursor: path.length, origin: 'state', finding: -1 };
  }
  if (!view) return null;
  const at = selection.at ? stepAt(index, view.path, selection.at) : selection.step ?? -1;
  return { ...view, cursor: at < 0 ? view.path.length : Math.min(at, view.path.length) };
}

/** What the host is told the user looks at, so that it can ask for it again on a graph drawn after an edit. */
function reportOf(data: Data, view: View): SelectionReport {
  const edge = view.cursor > 0 ? data.index?.graph.edges[view.path[view.cursor - 1]!] : undefined;
  const stands: StepRef | undefined = edge && {
    stateId: edge.to,
    ...(edge.command === undefined ? {} : { command: edge.command }),
    ...(edge.timer === undefined ? {} : { timer: edge.timer }),
  };
  const count = { step: view.cursor, steps: view.path.length };
  const at = { ...count, ...(stands ? { at: stands } : {}) };
  const finding = view.origin === 'finding' ? data.findings[view.finding] : undefined;
  if (finding) {
    const line = findingLine(finding);
    return { finding: { check: finding.check, ...(line === undefined ? {} : { line }), ...(finding.subject === undefined ? {} : { subject: finding.subject }) }, ...at };
  }
  if (!data.index || view.origin === 'none') return at;
  const states = pathStates(data.index, view.path);
  return view.origin === 'manual' ? { stateId: states[view.cursor]!, ...count, manual: true } : { stateId: states[states.length - 1]!, ...at };
}

const NO_TRACE_ANY_MORE = 'The graph was drawn again without the trace you were looking at. This is the start state.';

/** What the host's selection says is lost, or null when the view shows all it asked for. */
function toldLoss({ index }: Data, after: View, select: TraceSelection): string | null {
  if (select.manual) return `The graph was drawn again and your own steps are gone. ${after.origin === 'none' ? 'This is the start state.' : 'This is the shortest trace to the state you were at.'}`;
  if (select.lost === 'trace') return NO_TRACE_ANY_MORE;
  if (!index || after.origin === 'none') return null;
  if (select.lost === 'step' || (select.at && stepAt(index, after.path, select.at) < 0)) {
    return 'The graph was drawn again and the step you were at is not in this trace any more. This is its last step.';
  }
  return null;
}

/** What a new graph took from the user, or null when it still shows what they were looking at. */
function lossOf(data: Data, before: View, after: View, select: TraceSelection | undefined): string | null {
  const told = select ? toldLoss(data, after, select) : null;
  if (told) return told;
  if (before.origin === 'manual') return `The graph was drawn again and your own steps are gone.${after.origin === 'none' ? ' This is the start state.' : ''}`;
  if (before.origin !== 'none' && after.origin === 'none') return NO_TRACE_ANY_MORE;
  return null;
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
  if (bundle.links !== undefined) next = { ...next, links: bundle.links };
  if (bundle.diagramId !== undefined) next = { ...next, diagramId: bundle.diagramId };
  next = { ...next, renderId: bundle.renderId };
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
  /** What the last render took from the user, until they choose something else. */
  const [loss, setLoss] = useState<string | null>(null);
  /** The view drawn last, and those the host asked for, which it is not told about: it may ask for another before one is drawn. */
  const viewRef = useRef(view);
  const hostViews = useRef(new WeakSet<View>([NO_VIEW]));
  viewRef.current = view;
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
      if (bundle.select || reset) {
        const shown = (bundle.select && viewFor(next, bundle.select)) ?? NO_VIEW;
        const before = viewRef.current;
        // Said until the user chooses something, also when the graph is drawn once more meanwhile.
        setLoss((said) => lossOf(next, before, shown, bundle.select) ?? (before.origin === 'none' && shown.origin === 'none' ? said : null));
        loadForHost(shown);
      }
    };
    const select = (selection: TraceSelection | undefined) => {
      if (!selection) return;
      const next = viewFor(dataRef.current, selection);
      if (!next && selection.lost !== 'trace') return;
      const shown = next ?? NO_VIEW;
      setLoss(toldLoss(dataRef.current, shown, selection));
      loadForHost(shown);
    };
    const loadForHost = (next: View) => {
      hostViews.current.add(next);
      viewRef.current = next;
      load(next);
    };
    window.renderStateGraph = render;
    window.selectTrace = select;
    const pending: BridgeMessage[] = window.__stateGraphPendingMessages ?? [];
    window.__stateGraphPendingMessages = [];
    for (const message of pending) {
      if (message.type === 'renderStateGraph') render(readRenderBundle(message.payload));
      if (message.type === 'selectTrace') select(readSelection(message.payload));
    }
    if (initialBundle?.select) loadForHost(viewFor(dataRef.current, initialBundle.select) ?? NO_VIEW);
    return () => {
      delete window.renderStateGraph;
      delete window.selectTrace;
    };
  }, [load, initialBundle]);

  // The host hears what the user chose, never what it asked for itself.
  useEffect(() => {
    if (hostViews.current.has(view)) return;
    setLoss(null);
    postToHost(selectionChangedMessage(reportOf(dataRef.current, view), dataRef.current.renderId));
  }, [view]);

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
    setView((current) => {
      const cursor = Math.max(0, Math.min(current.path.length, step));
      return cursor === current.cursor ? current : { ...current, cursor };
    });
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
    if (index) load(findingView(data, index, at));
  };

  const take = (edgeIndex: number) => {
    const taken = takeStep(view.path, view.cursor, edgeIndex);
    load({ path: taken.path, cursor: taken.cursor, origin: 'manual', finding: -1 });
  };

  const openStepLine = (line: number, edge: GraphEdge | undefined) => {
    postToHost(openSourceLineMessage({ line, command: edge?.command, timer: edge?.timer, stateId: edge?.to }, data.renderId));
  };

  const openFindingLine = (found: Finding) => {
    const line = findingLine(found);
    if (line !== undefined) postToHost(openSourceLineMessage({ line, check: found.check, system: found.system }, data.renderId));
  };

  const openLink = (link: FindingLink, ref: FindingRef) => {
    postToHost(link === 'replay' ? openReplayMessage(ref, data.renderId) : openSequenceMessage(ref, data.renderId));
  };

  const highlight = useMemo(() => {
    const step = currentEdge ?? (view.cursor === 0 ? data.startStep : undefined);
    // a start only known by its name lights nothing: no highlight, rather than a diagram dimmed whole
    return step && (currentEdge || step.flowNodes.length > 0) ? stepHighlight(step, currentEdge ? stepLabel(currentEdge) : step.trigger) : null;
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
  const checked = graph.checks !== 'not run';
  const tuple = currentTuple >= 0 ? grouped.tuples[currentTuple] : undefined;
  const tupleNodeIds = tuple ? (showAllStates ? tuple.nodeIds : tuple.nodeIds.slice(0, 80)) : [];
  const finding = view.finding >= 0 ? data.findings[view.finding] : undefined;
  const traceTitle =
    view.origin === 'finding' && finding ? `${finding.trace?.length ? 'trace of ' : ''}${finding.check}${findingLine(finding) ? ` at line ${findingLine(finding)}` : ''}${finding.trace?.length ? '' : ' has no trace'}`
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
          {graph.nodes.length} states · {graph.edges.length} steps · {grouped.tuples.length} tuples · {atRest.length} at rest · {checked ? `${bad} bad` : 'not checked'}
        </p>
      </header>
      {!graph.complete || graph.cut ? (
        <p className="sg-notice" role="status" data-testid="notice">
          {graph.cut ? 'The graph is cut at the state cap: some states and steps are missing.' : 'The exploration is incomplete: some states and steps are missing.'}
        </p>
      ) : null}
      {loss ? <p className="sg-notice" role="status" data-testid="loss">{loss}</p> : null}

      <section className="sg-section sg-f" aria-label="F, the graph by member tuple">
        <div className="sg-section-head">
          <h2 className="sg-h2">
            F · Graph by member tuple <span className="sg-muted sg-normal">({index.memberNames.join(' · ')}). A click loads the shortest trace to the tuple.</span>
          </h2>
          <div className="sg-legend sg-small sg-muted">
            {checked ? (
              <>
                <span><i className="sg-swatch sg-swatch--good" /> at rest, good</span>
                <span><i className="sg-swatch sg-swatch--bad" /> at rest, bad</span>
              </>
            ) : (
              <span><i className="sg-swatch sg-swatch--rest" /> at rest, not checked</span>
            )}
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
            <TupleStates nodeIds={tupleNodeIds} total={tuple.nodeIds.length} currentId={currentId} index={index.nodeById} onPick={loadState} />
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
            onOpenLine={openStepLine}
          />
          <Simulation stateId={currentId} node={currentNode} steps={stepsHere} onTake={take} />
        </section>

        <div className="sg-side">
          {currentNode ? <StateDetail node={currentNode} /> : null}
          <Findings
            findings={data.findings}
            selected={view.finding}
            checked={checksRan(data.exploration, graph.start)}
            links={data.links}
            onPick={loadFinding}
            onOpenLine={openFindingLine}
            onOpenLink={openLink}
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
