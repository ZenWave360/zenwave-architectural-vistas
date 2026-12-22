import { Fragment, useEffect, useRef } from 'react';
import { findingLine, findingRef, showState, stateDetail, stepLabel, stepOrigin, verdictOf, type EnabledStep } from './model';
import type { Finding, FindingLink, FindingRef, GraphNode, StepInfo } from './types';

/** What a step took and read besides its changes: it is all that tells some steps between the same two states apart. */
export function StepNotes({ step }: { step: StepInfo }) {
  const reads = Object.entries(step.reads ?? {});
  return (
    <>
      {step.outcomes?.length ? <div className="sg-step-outcome">{step.outcomes.join('; ')}</div> : null}
      {reads.length > 0 ? <div className="sg-step-outcome">reads {reads.map(([member, state]) => `${member} ${showState(state)}`).join(', ')}</div> : null}
      {step.join ? <div className="sg-step-outcome">join {step.join}</div> : null}
      {step.noop ? <div className="sg-step-noop">noop{step.noop.reason ? `: ${step.noop.reason}` : ''}</div> : null}
      {step.assumed?.length ? <div className="sg-step-assumed">{step.assumed.join('; ')}</div> : null}
    </>
  );
}

/** Why there are no steps to choose, or not all of them; undefined when the list says it all. */
function simulationNote(node: GraphNode | undefined, steps: number): string | undefined {
  if (node?.expanded === false) {
    return steps === 0
      ? 'The graph is cut here: the explorer did not generate the steps of this state.'
      : 'The graph is cut here: the explorer may not have generated every step of this state.';
  }
  if (steps > 0) return undefined;
  return node?.atRest ? 'No step is enabled here: the flow rests in this state.' : 'No step is enabled here.';
}

/** The steps enabled at the current state; choosing one cuts the trace there and follows it. */
export function Simulation({ stateId, node, steps, onTake }: { stateId: string; node: GraphNode | undefined; steps: readonly EnabledStep[]; onTake: (edgeIndex: number) => void }) {
  const root = useRef<HTMLDivElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  // The button of a taken step goes away with its state: the focus moves to the first of the next steps, or to the heading.
  const taken = useRef(false);
  useEffect(() => {
    if (!taken.current) return;
    taken.current = false;
    (root.current?.querySelector<HTMLElement>('.sg-sim-step') ?? heading.current)?.focus();
  });
  const note = simulationNote(node, steps.length);
  return (
    <div className="sg-simulation" ref={root}>
      <h3 className="sg-h3" ref={heading} tabIndex={-1}>
        Manual simulation: steps enabled at <span className="sg-mono" data-testid="sim-state">{stateId}</span>{' '}
        <span className="sg-muted">(choosing one cuts the trace here and follows it)</span>
      </h3>
      {note ? <p className="sg-muted sg-sim-end" data-testid="sim-note">{note}</p> : null}
      <div className="sg-sim-grid">
        {steps.map(({ edgeIndex, edge, changes }) => (
          <button key={edgeIndex} type="button" className="sg-pick sg-sim-step" data-edge={edgeIndex} onClick={() => { taken.current = true; onTake(edgeIndex); }}>
            <div className="sg-step-label">
              {stepLabel(edge)} <span className="sg-mono sg-muted sg-small">→ {edge.to}</span>
            </div>
            <div className="sg-small sg-muted">{stepOrigin(edge)}{edge.line !== undefined ? ` · line ${edge.line}` : ''}</div>
            <div className="sg-mono sg-small sg-changes">
              {changes.length > 0 ? changes.map((change) => `${change.member}: ${showState(change.before)}→${showState(change.after)}`).join(', ') : 'no member changes'}
            </div>
            {edge.emits.length > 0 ? <div className="sg-mono sg-small sg-muted">emits {edge.emits.join(', ')}</div> : null}
            <StepNotes step={edge} />
          </button>
        ))}
      </div>
    </div>
  );
}

const VERDICT_TEXT = { good: 'at rest · good', bad: 'at rest · bad', rest: 'at rest', moving: 'not at rest' } as const;

/** All a state holds (FX-R17), so that two states never look the same, and its verdict. */
export function StateDetail({ node }: { node: GraphNode }) {
  const verdict = verdictOf(node);
  return (
    <section className="sg-section sg-detail" aria-label="State detail">
      <h2 className="sg-h2">
        State <span className="sg-mono" data-testid="detail-state">{node.id}</span>{' '}
        <span className={`sg-verdict sg-verdict--${verdict}`} data-testid="detail-verdict">{VERDICT_TEXT[verdict]}{node.expanded === false ? ' · not expanded' : ''}</span>
      </h2>
      <dl className="sg-mono sg-dl">
        {stateDetail(node).map(({ field, label, values }) => (
          <Fragment key={field}>
            <dt>{label}</dt>
            <dd data-field={field}>
              {values.length > 0 ? values.map((value, at) => <div key={at}>{value}</div>) : '—'}
            </dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

/** The concrete states of the current tuple, of which it may show only the first: a click loads the shortest trace to one. */
export function TupleStates({ nodeIds, total, currentId, index, onPick }: { nodeIds: readonly string[]; total: number; currentId: string; index: ReadonlyMap<string, GraphNode>; onPick: (stateId: string) => void }) {
  return (
    <div className="sg-tuple-states">
      <p className="sg-small sg-muted">
        This tuple groups <strong data-testid="tuple-count">{total}</strong> concrete {total === 1 ? 'state' : 'states'}{total > nodeIds.length ? `, the first ${nodeIds.length} shown` : ''}; a click loads the shortest trace to one:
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

const LINKS: Record<FindingLink, { text: string; title: string }> = {
  replay: { text: 'replay', title: 'Replay the trace on the EventFlow diagram' },
  sequence: { text: 'sequence', title: 'Open the trace as a sequence diagram' },
};

export interface FindingsProps {
  findings: readonly Finding[];
  selected: number;
  /** Whether the checks ran; null when nothing tells. */
  checked: boolean | null;
  /** What the host can open for a finding; none is shown when it names none. */
  links: readonly FindingLink[];
  onPick: (index: number) => void;
  onOpenLine: (finding: Finding) => void;
  onOpenLink: (link: FindingLink, ref: FindingRef) => void;
}

/** The findings of the start, each with what happens; the chosen one also shows how it gets there and what was expected (FX-R19). */
export function Findings({ findings, selected, checked, links, onPick, onOpenLine, onOpenLink }: FindingsProps) {
  const none = checked === null ? 'There are no findings from the explorer for this start.'
    : checked ? 'The explorer found nothing for this start.'
    : 'The checks were not run, so nothing is known to be wrong or right.';
  return (
    <section className="sg-section sg-findings" aria-label="Findings">
      <h2 className="sg-h2">Findings <span className="sg-muted sg-normal">a click loads the trace in A, F and E</span></h2>
      {findings.length === 0 ? <p className="sg-muted sg-small" data-testid="no-findings">{none}</p> : null}
      <ul className="sg-finding-list">
        {findings.map((finding, at) => {
          const line = findingLine(finding);
          const ref = findingRef(finding);
          return (
            <li key={at} className={at === selected ? 'sg-finding sg-finding--selected' : 'sg-finding'} data-finding={at} data-check={finding.check}>
              <button type="button" className="sg-pick sg-finding-main" aria-pressed={at === selected} title={finding.message} onClick={() => onPick(at)}>
                <span className="sg-badge sg-mono">{finding.check}</span>
                <span className="sg-finding-what">{finding.story?.what ?? finding.message}</span>
              </button>
              {line !== undefined ? (
                <button type="button" className="sg-line" title={`Open line ${line} of ${finding.system ? `the ZDL of ${finding.system}` : 'the flow'}`} onClick={() => onOpenLine(finding)}>
                  line {line}{finding.system ? ` of ${finding.system}` : ''}
                </button>
              ) : null}
              {ref ? links.map((link) => (
                <button key={link} type="button" className="sg-line" data-link={link} title={LINKS[link].title} onClick={() => onOpenLink(link, ref)}>{LINKS[link].text}</button>
              )) : null}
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
