import { cardAbove, hasBehind, noteOf } from './behind.ts';
import type { Arrow } from './layout.ts';
import type { Edge, EdgeKind, Finding, Graph, Place } from './types.ts';
import { ORIGIN_NAMES, OriginIcon, type Origin } from './Sources.tsx';
import { cardOf, placeName, SEVERITIES } from './words.ts';

/** No room for the panel beside the map. As in page.css. */
export const NARROW = '(max-width: 760px)';

export interface PanelProps {
  graph: Graph;
  current: string | undefined;
  onGo(id: string): void;
  onOpenSource(place: Place): void;
}

const ORIGIN_TEXTS: ReadonlyMap<string, string> = new Map([
  ['unnamed', 'A person sees this view, and no screen of the event models shows it.'],
  ['zdl', 'The detail of a list. It is in the ZDL and on no screen of the event models.'],
]);

const LEGEND: { kind: Arrow['kind']; text: string }[] = [
  { kind: 'action', text: 'opens a form' },
  { kind: 'success', text: 'a result leads to a screen' },
  { kind: 'failure', text: 'an error leads to a screen' },
  { kind: 'open', text: 'opens one of a list' },
  { kind: 'next', text: 'the journey goes on' },
];

const LEGEND_BEHIND: typeof LEGEND = [
  { kind: 'shows', text: 'a command to a read model' },
  { kind: 'updates', text: 'an event to a read model' },
];

export const DASHES: Record<Arrow['kind'], string | undefined> = { shows: undefined, updates: undefined, action: undefined, success: undefined, failure: '9 6', open: '1 7', next: '16 6 2 6' };

function Findings({ findings, graph, onGo, onOpenSource }: { findings: Finding[]; graph: Graph } & Pick<PanelProps, 'onGo' | 'onOpenSource'>) {
  // One the page does not know is information.
  const known = (finding: Finding) => (SEVERITIES.some(({ severity }) => severity === finding.severity) ? finding.severity : 'info');
  return (
    <>
      {SEVERITIES.map(({ severity, title, mark }) => {
        const own = findings.filter((finding) => known(finding) === severity);
        return own.length > 0 && (
          <section key={severity} className="nm-findings" data-severity={severity}>
            <h3>{title} <span className="nm-count">{own.length}</span></h3>
            <ul>
              {own.map((finding, index) => {
                const card = cardOf(finding, graph);
                const text = <><b className="nm-mark" aria-hidden="true">{mark}</b><span>{finding.message}</span></>;
                return (
                  <li key={`${index} ${finding.message}`} title={finding.ruleId}>
                    {card ? <button type="button" className="nm-finding" onClick={() => onGo(card)}>{text}</button> : <span className="nm-finding">{text}</span>}
                    <Places finding={finding} onOpenSource={onOpenSource} />
                    {finding.fix && (
                      <div className="nm-fix">
                        <p>{finding.fix.title}</p>
                        {finding.fix.texts.length > 0 && <pre><code>{finding.fix.texts.map((one) => one.replace(/^\s*\n|\s+$/g, '')).join('\n')}</code></pre>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** With one in the ZDL too, both, each one with its icon. */
function Places({ finding: { place, zdl }, onOpenSource }: { finding: Finding } & Pick<PanelProps, 'onOpenSource'>) {
  if (!zdl || (place?.file === zdl.file && place.line === zdl.line)) return place ? <SourceLink place={place} onOpenSource={onOpenSource} /> : null;
  const both: [Origin, Place | undefined][] = [['model', place], ['zdl', zdl]];
  return (
    <span className="nm-both">
      {both.map(([origin, one]) => one && <span key={origin}><OriginIcon origin={origin} /> <SourceLink place={one} what={ORIGIN_NAMES[origin]} onOpenSource={onOpenSource} /></span>)}
    </span>
  );
}

function SourceLink({ place, what, onOpenSource }: { place: Place; what?: string; onOpenSource(place: Place): void }) {
  return <button type="button" className="nm-link nm-place" aria-label={`Open the source, ${what ? `${what}, ` : ''}${placeName(place)}`} title={place.file} onClick={() => onOpenSource(place)}>{placeName(place)}</button>;
}

function Overview({ graph, onGo, onOpenSource }: PanelProps) {
  const [failed, sketches] = ['failed', 'sketch'].map((state) => graph.files.filter((file) => file.state === state));
  const some = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
  return (
    <>
      <h2>{some(graph.screens.length, 'screen')}, {some(graph.actions.length, 'action')}</h2>
      {failed!.length > 0 && (
        <section className="nm-findings" data-severity="error">
          <h3>Not read <span className="nm-count">{failed!.length}</span></h3>
          <ul>{failed!.map(({ file }) => <li key={file}><SourceLink place={{ file, line: 1, column: 1 }} onOpenSource={onOpenSource} /></li>)}</ul>
        </section>
      )}
      {graph.findings.length > 0 ? <Findings findings={graph.findings} graph={graph} onGo={onGo} onOpenSource={onOpenSource} /> : <p className="nm-muted">Nothing to look at.</p>}
      {sketches!.length > 0 && <p className="nm-muted">Sketches take no part: {sketches!.map((file) => placeName(file)).join(', ')}.</p>}
      <details className="nm-help" open>
        <summary>How to read it</summary>
        <ul className="nm-legend">
          {[...LEGEND, ...(hasBehind(graph) ? LEGEND_BEHIND : [])].map(({ kind, text }) => (
            <li key={kind}>
              <svg width="54" height="14" aria-hidden="true" data-kind={kind}><path d="M2 7H42" strokeDasharray={DASHES[kind]} strokeWidth="2.5" markerEnd={`url(#nm-${kind})`} /></svg>
              {text}
            </li>
          ))}
        </ul>
        <p>A dashed card is not named in the event models.</p>
        {hasBehind(graph) && <p>The button beside the title of a lane opens what is behind its screens.</p>}
        <dl>
          <div><dt>Click, <kbd>Enter</kbd></dt><dd>open a card</dd></div>
          <div><dt><kbd>Tab</kbd></dt><dd>its buttons</dd></div>
          <div><dt>Arrows</dt><dd>the card beside</dd></div>
          <div><dt>Wheel, <kbd>+</kbd> <kbd>−</kbd></dt><dd>zoom</dd></div>
          <div><dt>Drag, <kbd>Shift</kbd> arrows</dt><dd>move</dd></div>
          <div><dt><kbd>Backspace</kbd></dt><dd>back, in a card</dd></div>
          <div><dt><kbd>Esc</kbd></dt><dd>close a card, see all</dd></div>
        </dl>
      </details>
    </>
  );
}

const TO: Record<EdgeKind, string> = { action: 'form', success: 'after', failure: 'after the error', open: 'opens one', next: 'goes on' };

export function Panel(props: PanelProps) {
  const { graph, onGo, onOpenSource } = props;
  // Of what is behind a card, the panel says what it says of the card.
  const current = props.current !== undefined && noteOf(props.current) ? cardAbove(graph, props.current) : props.current;
  const screen = graph.screens.find((one) => one.id === current);
  const action = graph.actions.find((one) => one.id === current);
  const unused = graph.unused.find((one) => one.id === current);
  if (!screen && !action && !unused) return <Overview {...props} />;

  const titles = new Map([...graph.screens, ...graph.actions].map((card) => [card.id, card.title]));
  const owner = graph.screens.find((one) => one.id === (action?.screen ?? screen?.id));
  const findings = graph.findings.filter((finding) => (action ? finding.action === action.id : screen ? finding.screen === screen.id : cardOf(finding, graph) === unused!.id));
  const views = graph.views.filter((view) => screen?.views.includes(view.id));
  const journeys = (screen ?? action)?.journeys ?? [];
  const sources = (screen ?? action)?.sources ?? [];
  const results = new Map(graph.actions.flatMap((one) => one.results.map((result) => [`${one.id} ${result.name}`, result.title])));
  const named = (edge: Edge) => (edge.kind === 'success' || edge.kind === 'failure' ? `: ${edge.names.map((name) => results.get(`${edge.from} ${name}`) ?? name).join(', ')}` : '');
  const ways = (title: string, edges: Edge[], end: 'from' | 'to') => edges.length > 0 && (
    <section>
      <h3>{title}</h3>
      <ul className="nm-ways">
        {edges.map((edge) => <li key={`${edge.kind} ${edge[end]}`}><button type="button" className="nm-link" onClick={() => onGo(edge[end])}>{titles.get(edge[end])}</button> <span className="nm-muted">{TO[edge.kind]}{named(edge)}</span></li>)}
      </ul>
    </section>
  );
  return (
    <>
      <h2>{(screen ?? action)?.title ?? unused!.service}</h2>
      <p className="nm-muted">{unused ? `Service of ${unused.module}, in no journey` : [action ? `Form on ${owner?.title}` : 'Screen', owner?.actorTitle ?? owner?.actor].filter(Boolean).join(', ')}</p>
      {screen && ORIGIN_TEXTS.has(screen.origin) && <p>{ORIGIN_TEXTS.get(screen.origin)}</p>}
      {(action ?? unused)?.description && <p>{(action ?? unused)!.description}</p>}
      {action && action.states.length > 0 && <p>Only if it is {action.states.join(' or ')}.</p>}
      <Findings findings={findings} graph={graph} onGo={onGo} onOpenSource={onOpenSource} />
      {ways('Comes from', graph.edges.filter((edge) => edge.to === current), 'from')}
      {ways('Leads to', graph.edges.filter((edge) => edge.from === current), 'to')}
      {views.length > 0 && (
        <section>
          <h3>Shows</h3>
          <ul className="nm-ways">{views.map((view) => <li key={view.id}><code>{view.id}</code>{view.description && <span className="nm-muted"> {view.description}</span>} {view.zdl && <SourceLink place={view.zdl} what={view.title} onOpenSource={onOpenSource} />}</li>)}</ul>
        </section>
      )}
      {action?.service && <section><h3>Command</h3><p><code>{[action.module, action.service, action.name].filter(Boolean).join('.')}</code>{action.aggregate && <span className="nm-muted"> changes {action.aggregate}</span>}</p></section>}
      {journeys.length > 0 && <section><h3>Journeys</h3><ul className="nm-ways">{journeys.map((journey) => <li key={journey}>{journey}</li>)}</ul></section>}
      {(sources.length > 0 || action?.zdl || unused?.zdl) && (
        <section>
          <h3>Sources</h3>
          <ul className="nm-ways">
            {[...sources, action?.zdl, unused?.zdl].filter((place): place is Place => place !== undefined).map((place, index) => <li key={`${index} ${place.file} ${place.line}`}><SourceLink place={place} onOpenSource={onOpenSource} /></li>)}
          </ul>
        </section>
      )}
    </>
  );
}
