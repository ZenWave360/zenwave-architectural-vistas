import { useLayoutEffect, useRef } from 'react';
import { chipText, showState, tupleVerdict, type GraphIndex, type TupleGraph } from './model';

export interface GraphMapProps {
  index: GraphIndex;
  grouped: TupleGraph;
  /** The tuple of the state the cursor is on. */
  currentTuple: number;
  /** Tuples the loaded trace crosses, and the links between them it takes. */
  traceTuples: ReadonlySet<number>;
  traceLinks: ReadonlySet<string>;
  /** Loads the shortest trace to the first state of the tuple. */
  onPickTuple: (tuple: number) => void;
}

function linkPath(grouped: TupleGraph, from: number, to: number): string {
  const a = grouped.tuples[from]!;
  const b = grouped.tuples[to]!;
  const { chipWidth, chipHeight } = grouped;
  if (b.x > a.x) {
    const x1 = a.x + chipWidth;
    const y1 = a.y + chipHeight / 2;
    const y2 = b.y + chipHeight / 2;
    return `M${x1} ${y1} C${x1 + 14} ${y1} ${b.x - 14} ${y2} ${b.x} ${y2}`;
  }
  // a link that goes back or stays in its layer is drawn under the chips
  const x1 = a.x + chipWidth / 2;
  const x2 = b.x + chipWidth / 2;
  const drop = chipHeight + 28;
  return `M${x1} ${a.y + chipHeight} C${x1} ${a.y + drop} ${x2} ${b.y + drop} ${x2} ${b.y + chipHeight}`;
}

/** F: the graph by member tuple. */
export function GraphMap({ index, grouped, currentTuple, traceTuples, traceLinks, onPickTuple }: GraphMapProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // the current tuple stays in view: F scrolls, and only when it is outside
  useLayoutEffect(() => {
    const view = scroller.current;
    const tuple = grouped.tuples[currentTuple];
    if (!view || !tuple) return;
    if (tuple.x < view.scrollLeft || tuple.x + grouped.chipWidth > view.scrollLeft + view.clientWidth) {
      view.scrollLeft = tuple.x - (view.clientWidth - grouped.chipWidth) / 2;
    }
    if (tuple.y < view.scrollTop || tuple.y + grouped.chipHeight > view.scrollTop + view.clientHeight) {
      view.scrollTop = tuple.y - (view.clientHeight - grouped.chipHeight) / 2;
    }
  }, [grouped, currentTuple]);

  const links = [...grouped.links.entries()].map(([key, count]) => {
    const [from, to] = key.split('>').map(Number) as [number, number];
    return { key, from, to, count, hot: traceLinks.has(key) };
  });
  // the links of the trace are drawn last, over the rest
  links.sort((a, b) => Number(a.hot) - Number(b.hot) || a.count - b.count);

  return (
    <div className="sg-graph-scroll" ref={scroller}>
      <div className="sg-graph" style={{ width: grouped.width, height: grouped.height }}>
        <svg width={grouped.width} height={grouped.height} className="sg-graph-links" aria-hidden="true">
          {links.map((link) => (
            <path
              key={link.key}
              d={linkPath(grouped, link.from, link.to)}
              className={link.hot ? 'sg-link sg-link--trace' : 'sg-link'}
              strokeWidth={link.hot ? 3 : 1 + Math.min(2, Math.log(link.count) / Math.log(4))}
            />
          ))}
        </svg>
        {grouped.tuples.map((tuple, tupleIndex) => {
          const verdict = tupleVerdict(tuple);
          const title = `${index.memberNames.map((name, at) => `${name} ${showState(tuple.states[at]!)}`).join(', ')} · ${tuple.nodeIds.length} states`
            + (tuple.rest ? `, ${tuple.rest} at rest` : '') + (tuple.bad ? `, ${tuple.bad} bad` : '') + (verdict === 'rest' ? ', not checked' : '');
          const classes = ['sg-chip'];
          if (verdict !== 'moving') classes.push(`sg-chip--${verdict}`);
          if (traceTuples.has(tupleIndex)) classes.push('sg-chip--trace');
          if (tupleIndex === currentTuple) classes.push('sg-chip--current');
          return (
            <button
              key={tupleIndex}
              type="button"
              className={classes.join(' ')}
              style={{ left: tuple.x, top: tuple.y, width: grouped.chipWidth, height: grouped.chipHeight }}
              title={title}
              aria-label={title}
              aria-pressed={tupleIndex === currentTuple}
              data-tuple={tupleIndex}
              data-states={tuple.states.join('|')}
              data-current={tupleIndex === currentTuple ? 'true' : undefined}
              data-in-trace={traceTuples.has(tupleIndex) ? 'true' : undefined}
              data-verdict={verdict === 'moving' ? undefined : verdict}
              onClick={() => onPickTuple(tupleIndex)}
            >
              {tuple.states.map((state, at) => (
                <span key={at} className="sg-chip-line">{chipText(state)}</span>
              ))}
              {tuple.loops > 0 ? <span className="sg-chip-count" title={`${tuple.loops} steps that change no member`}>⟳{tuple.loops}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
