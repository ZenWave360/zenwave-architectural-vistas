import { useEffect, useRef } from 'react';
import { showState, stepLabel, type GraphIndex } from './model';
import type { GraphEdge, StepInfo } from './types';

export interface TimelineProps {
  index: GraphIndex;
  /** The edges of the loaded trace. */
  path: readonly number[];
  /** The state at each step: the start, then each edge's target. */
  states: readonly string[];
  cursor: number;
  /** What the start row shows: the start's trigger, line and emits, when a trace has told. */
  startStep: StepInfo | undefined;
  onMove: (step: number) => void;
  onOpenLine: (line: number, edge: GraphEdge | undefined) => void;
}

function LineButton({ line, onOpen }: { line: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="sg-line"
      title={`Open line ${line} of the flow`}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
    >
      line {line}
    </button>
  );
}

/** A, the timeline: one row per step of the trace, one column per view member. */
export function Timeline({ index, path, states, cursor, startStep, onMove, onOpenLine }: TimelineProps) {
  const currentRow = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => {
    currentRow.current?.scrollIntoView?.({ block: 'nearest' });
  }, [cursor, path]);

  return (
    <div className="sg-timeline-scroll">
      <table className="sg-timeline">
        <thead>
          <tr>
            <th scope="col" className="sg-col-k">#</th>
            <th scope="col" className="sg-col-step">Step</th>
            {index.memberNames.map((name) => (
              <th key={name} scope="col" className="sg-col-member">{name}</th>
            ))}
            <th scope="col" className="sg-col-emits">Emits</th>
          </tr>
        </thead>
        <tbody>
          {states.map((stateId, k) => {
            const edge = k > 0 ? index.graph.edges[path[k - 1]!]! : undefined;
            const node = index.nodeById.get(stateId);
            const before = edge ? index.nodeById.get(edge.from) : undefined;
            const info: StepInfo | undefined = edge ?? startStep;
            return (
              <tr
                key={k}
                ref={k === cursor ? currentRow : undefined}
                className={k === cursor ? 'sg-row sg-row--current' : 'sg-row'}
                aria-current={k === cursor ? 'step' : undefined}
                data-step={k}
                data-state={stateId}
                onClick={() => onMove(k)}
              >
                <td className="sg-col-k">
                  <button type="button" className="sg-pick sg-pick--k" aria-label={`Go to step ${k}`} onClick={(event) => { event.stopPropagation(); onMove(k); }}>{k}</button>
                </td>
                <td className="sg-col-step">
                  <div className="sg-step-label">{edge ? stepLabel(edge) : index.graph.start || 'start'}</div>
                  <div className="sg-step-sub">
                    {edge ? [edge.kind === 'timer' ? 'timer' : edge.kind === 'continuation' ? 'continuation' : edge.trigger ? `on ${edge.trigger}` : edge.kind, stateId].join(' · ') : `start · ${stateId}`}
                    {info?.line !== undefined ? <> · <LineButton line={info.line} onOpen={() => onOpenLine(info.line!, edge)} /></> : null}
                  </div>
                  {edge?.noop ? <div className="sg-step-noop">noop{edge.noop.reason ? `: ${edge.noop.reason}` : ''}</div> : null}
                  {edge?.assumed?.length ? <div className="sg-step-assumed">{edge.assumed.join('; ')}</div> : null}
                </td>
                {index.memberNames.map((name) => {
                  const state = node?.members[name] ?? 'none';
                  const was = before?.members[name];
                  const changed = was !== undefined && was !== state;
                  return (
                    <td key={name} className={changed ? 'sg-cell sg-cell--changed' : 'sg-cell'} data-member={name} data-changed={changed ? 'true' : undefined}>
                      {changed ? <div className="sg-cell-from">{showState(was)} →</div> : null}
                      {showState(state)}
                    </td>
                  );
                })}
                <td className="sg-col-emits">{info ? info.emits.join(', ') || '—' : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
