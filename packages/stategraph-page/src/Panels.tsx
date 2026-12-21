import { findingLine, showState, stepLabel, verdictOf, type EnabledStep } from './model';
import type { Finding, GraphNode } from './types';

/** The steps enabled at the current state; choosing one cuts the trace there and follows it. */
export function Simulation({ stateId, steps, onTake }: { stateId: string; steps: readonly EnabledStep[]; onTake: (edgeIndex: number) => void }) {
  return (
    <div className="sg-simulation">
      <h3 className="sg-h3">
        Manual simulation: steps enabled at <span className="sg-mono" data-testid="sim-state">{stateId}</span>{' '}
        <span className="sg-muted">(choosing one cuts the trace here and follows it)</span>
      </h3>
      {steps.length === 0 ? <p className="sg-muted sg-sim-end">No step is enabled here: the flow rests in this state.</p> : null}
      <div className="sg-sim-grid">
        {steps.map(({ edgeIndex, edge, changes }) => (
          <button key={edgeIndex} type="button" className="sg-pick sg-sim-step" data-edge={edgeIndex} onClick={() => onTake(edgeIndex)}>
            <div className="sg-step-label">
              {stepLabel(edge)} <span className="sg-mono sg-muted sg-small">→ {edge.to}</span>
            </div>
            <div className="sg-mono sg-small sg-changes">
              {changes.length > 0 ? changes.map((change) => `${change.member}: ${showState(change.before)}→${showState(change.after)}`).join(', ') : 'no member changes'}
            </div>
            {edge.emits.length > 0 ? <div className="sg-mono sg-small sg-muted">emits {edge.emits.join(', ')}</div> : null}
            {edge.noop ? <div className="sg-small sg-step-noop">noop{edge.noop.reason ? `: ${edge.noop.reason}` : ''}</div> : null}
            {edge.assumed?.length ? <div className="sg-small sg-step-assumed">{edge.assumed.join('; ')}</div> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

function list(values: readonly string[] | undefined): string {
  return values && values.length > 0 ? values.join(', ') : '—';
}

const VERDICT_TEXT = { good: 'at rest · good', bad: 'at rest · bad', rest: 'at rest', moving: 'not at rest' } as const;

/** What a state holds besides its members (FX-R17): the work pending, the timers, the continuations, the ends and the verdict. */
export function StateDetail({ node }: { node: GraphNode }) {
  const verdict = verdictOf(node);
  return (
    <section className="sg-section sg-detail" aria-label="State detail">
      <h2 className="sg-h2">
        State <span className="sg-mono" data-testid="detail-state">{node.id}</span>{' '}
        <span className={`sg-verdict sg-verdict--${verdict}`} data-testid="detail-verdict">{VERDICT_TEXT[verdict]}</span>
      </h2>
      <dl className="sg-mono sg-dl">
        <dt>pending</dt>
        <dd data-field="pending">{node.pending.length > 0 ? node.pending.map((delivery) => `${delivery.event} → ${delivery.command}`).join(', ') : '—'}</dd>
        <dt>async calls</dt>
        <dd data-field="pendingAsyncCalls">{node.pendingAsyncCalls?.length ? node.pendingAsyncCalls.map((call) => call.command + (call.caller ? ` (from ${call.caller})` : '')).join(', ') : '—'}</dd>
        <dt>timers armed</dt>
        <dd data-field="timers">{list(node.timers)}</dd>
        <dt>timers spent</dt>
        <dd data-field="spentTimers">{list(node.spentTimers)}</dd>
        <dt>timers cancelled</dt>
        <dd data-field="cancelledTimers">{list(node.cancelledTimers)}</dd>
        <dt>continuations</dt>
        <dd data-field="continuations">{list(node.continuations)}</dd>
        <dt>ends</dt>
        <dd data-field="ends">{list(node.ends)}</dd>
      </dl>
    </section>
  );
}

/** The concrete states of the current tuple: a click loads the shortest trace to one. */
export function TupleStates({ nodeIds, currentId, index, onPick }: { nodeIds: readonly string[]; currentId: string; index: ReadonlyMap<string, GraphNode>; onPick: (stateId: string) => void }) {
  return (
    <div className="sg-tuple-states">
      <p className="sg-small sg-muted">
        This tuple groups <strong data-testid="tuple-count">{nodeIds.length}</strong> concrete {nodeIds.length === 1 ? 'state' : 'states'}; a click loads the shortest trace to one:
      </p>
      <div className="sg-state-buttons">
        {nodeIds.map((id) => {
          const verdict = index.get(id) ? verdictOf(index.get(id)!) : 'moving';
          return (
            <button key={id} type="button" className={`sg-btn sg-mono sg-small sg-state-btn sg-state-btn--${verdict}${id === currentId ? ' sg-state-btn--current' : ''}`} data-state-id={id} aria-pressed={id === currentId} onClick={() => onPick(id)}>
              {id}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The findings of the start, each with what happens; the loaded one also shows how it gets there and what was expected (FX-R19). */
export function Findings({ findings, selected, onPick, onOpenLine }: { findings: readonly Finding[]; selected: number; onPick: (index: number) => void; onOpenLine: (finding: Finding) => void }) {
  return (
    <section className="sg-section sg-findings" aria-label="Findings">
      <h2 className="sg-h2">Findings <span className="sg-muted sg-normal">a click loads the trace in A, F and E</span></h2>
      {findings.length === 0 ? <p className="sg-muted sg-small">The explorer found nothing for this start.</p> : null}
      <ul className="sg-finding-list">
        {findings.map((finding, at) => {
          const line = findingLine(finding);
          const loadable = (finding.trace?.length ?? 0) > 0;
          return (
            <li key={at} className={at === selected ? 'sg-finding sg-finding--selected' : 'sg-finding'} data-finding={at} data-check={finding.check}>
              <button type="button" className="sg-pick sg-finding-main" disabled={!loadable} aria-pressed={at === selected} title={finding.message} onClick={() => onPick(at)}>
                <span className="sg-badge sg-mono">{finding.check}</span>
                <span className="sg-finding-what">{finding.story?.what ?? finding.message}</span>
              </button>
              {line !== undefined ? (
                <button type="button" className="sg-line" title={`Open line ${line} of the flow`} onClick={() => onOpenLine(finding)}>line {line}</button>
              ) : null}
              {at === selected && finding.story ? (
                <div className="sg-story">
                  <div><span className="sg-muted">How:</span> <span className="sg-mono sg-small">{finding.story.how}</span></div>
                  <div><span className="sg-muted">Expected:</span> {finding.story.expected}</div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
