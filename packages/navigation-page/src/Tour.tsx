/* The panel of a Spec Tour and what it shows over the map (spec:flows/spec-walkthrough). */
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Diagram } from './Diagram.tsx';
import { blocksOf, chosenVoice, piecesOfLine, placeOf, RATES, saidOf, sourceName, voicesFor, withVoice, wordsOf, type Said, type Tour, type TourDoubt, type TourMode, type TourSettings, type TourSource, type TourWords } from './tour.ts';
import type { Graph, Place } from './types.ts';

/** Where the person is in a tour. `turn` grows when the slide has to be shown again. */
export interface TourPosition {
  mode: TourMode;
  slide: number;
  isPaused: boolean;
  /** The person went to the map: what the slide shows over it is out of the way until they come back. */
  isAway?: boolean;
  turn: number;
}

/** Silent and paused (spec:flows/spec-walkthrough#walk-r7). */
export const startOf = (tour: Tour): TourPosition => ({ mode: tour.stories[0]!.mode, slide: 0, isPaused: true, turn: 0 });
export const storyOf = (tour: Tour, { mode }: Pick<TourPosition, 'mode'>) => tour.stories.find((story) => story.mode === mode) ?? tour.stories[0]!;
export const slideOf = (tour: Tour, position: TourPosition) => storyOf(tour, position).slides[position.slide] ?? storyOf(tour, position).slides.at(-1)!;

function Line({ text }: { text: string }) {
  return <>{piecesOfLine(text).map((piece, index) => (piece.kind === 'code' ? <code key={index}>{piece.text}</code> : piece.kind === 'strong' ? <strong key={index}>{piece.text}</strong> : piece.kind === 'em' ? <em key={index}>{piece.text}</em> : <Fragment key={index}>{piece.text}</Fragment>))}</>;
}

function Text({ text }: { text: string }) {
  return <>{blocksOf(text).map(({ isList, lines }, index) => (isList ? <ul key={index}>{lines.map((line, at) => <li key={at}><Line text={line} /></li>)}</ul> : <p key={index}><Line text={lines[0]!} /></p>))}</>;
}

function Doubt({ doubt, words, children }: { doubt: TourDoubt; words: TourWords; children?: ReactNode }) {
  const kind = doubt.kind in words ? words[doubt.kind as keyof TourWords] : doubt.kind;
  return (
    <section className="nm-doubt">
      <p className="nm-doubt-kind">{words.doubt}: {kind}</p>
      <h3><Line text={doubt.title} /></h3>
      <Text text={doubt.text} />
      {children}
    </section>
  );
}

const synthesisOf = () => window.speechSynthesis as SpeechSynthesis | undefined;

/** The voices of the machine for a language. The browser may not know them yet, and then it is asked again. */
function useLocalVoices(language: string): readonly SpeechSynthesisVoice[] {
  const [all, setAll] = useState<readonly SpeechSynthesisVoice[]>(() => synthesisOf()?.getVoices() ?? []);
  useEffect(() => {
    const synthesis = synthesisOf();
    if (!synthesis) return;
    const update = () => setAll(synthesis.getVoices());
    update();
    synthesis.addEventListener('voiceschanged', update);
    return () => synthesis.removeEventListener('voiceschanged', update);
  }, []);
  return useMemo(() => voicesFor(all, language), [all, language]);
}

interface Speech {
  isOn: boolean;
  /** Another one begins from its first word. */
  id: string;
  said: readonly Said[];
  voice: SpeechSynthesisVoice | undefined;
  rate: number;
  onEnd(): void;
  onFail(reason: 'noVoice' | 'voiceFailed'): void;
}

/** Reads aloud sentence by sentence: another voice or speed, which a speech cannot change, goes on from the sentence that was being read. */
function useVoice({ isOn, id, said, voice, rate, onEnd, onFail }: Speech) {
  const latest = useRef({ said, onEnd, onFail });
  latest.current = { said, onEnd, onFail };
  const place = useRef({ id, at: 0 });
  /** Chrome forgets a speech that nobody holds, and then it never ends. */
  const held = useRef<SpeechSynthesisUtterance>();
  useEffect(() => {
    if (!isOn || place.current.id !== id) place.current = { id, at: 0 };
    if (!isOn) return;
    const synthesis = synthesisOf();
    if (!synthesis) return void latest.current.onFail('noVoice');
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      isStopped = true;
      clearTimeout(timer);
      synthesis.cancel();
    };
    if (!voice) {
      // It may still come: then this runs again.
      timer = setTimeout(() => latest.current.onFail('noVoice'), 1500);
      return stop;
    }
    const speak = () => {
      if (isStopped) return;
      const one = latest.current.said[place.current.at];
      if (!one) return latest.current.onEnd();
      const speech = new SpeechSynthesisUtterance(one.text);
      held.current = speech;
      speech.voice = voice;
      speech.lang = voice.lang;
      speech.rate = rate;
      speech.onend = () => {
        if (isStopped) return;
        place.current = { id, at: place.current.at + 1 };
        if (one.wait > 0) timer = setTimeout(speak, one.wait);
        else speak();
      };
      speech.onerror = ({ error }) => { if (!isStopped && error !== 'interrupted' && error !== 'canceled') latest.current.onFail('voiceFailed'); };
      synthesis.speak(speech);
    };
    speak();
    return stop;
  }, [isOn, id, voice, rate]);
}

export interface TourPanelProps {
  tour: Tour;
  position: TourPosition;
  settings: TourSettings;
  onSettings(settings: TourSettings): void;
  onMove(position: TourPosition): void;
  onClose(): void;
  onOpenSource(place: Place): void;
}

export function TourPanel({ tour, position, settings, onSettings, onMove, onClose, onOpenSource }: TourPanelProps) {
  const words = wordsOf(tour);
  const story = storyOf(tour, position);
  const slide = slideOf(tour, position);
  const index = story.slides.indexOf(slide);
  const isLast = index === story.slides.length - 1;
  const { isPaused } = position;
  const [hasVoice, setVoice] = useState(false);
  const [failure, setFailure] = useState<'noVoice' | 'voiceFailed'>();
  const body = useRef<HTMLDivElement>(null);

  const go = (to: number) => { if (to >= 0 && to < story.slides.length) onMove({ mode: position.mode, slide: to, isPaused: false, turn: position.turn + 1 }); };
  const pause = (isPaused: boolean) => onMove(isPaused ? { ...position, isPaused } : { mode: position.mode, slide: position.slide, isPaused, turn: position.turn + 1 });
  const speaks = hasVoice && !isPaused;
  const voices = useLocalVoices(tour.language);
  const asked = chosenVoice(settings, tour.language);
  const voice = voices.find(({ voiceURI }) => voiceURI === asked) ?? voices[0];
  useVoice({
    isOn: speaks, id: `${position.mode} ${index} ${position.turn}`, said: saidOf(tour, slide), voice, rate: settings.rate ?? 1,
    onEnd: () => { if (!isLast) go(index + 1); }, onFail: (reason) => { setVoice(false); setFailure(reason); },
  });
  const isRead = settings.isRead ?? !hasVoice;

  // Each slide is read from its beginning, and its keys work at once.
  useEffect(() => {
    if (!body.current) return;
    body.current.scrollTop = 0;
    if (!body.current.closest('aside')!.contains(document.activeElement)) body.current.focus({ preventScroll: true });
  }, [position.mode, index, position.turn]);

  const toggleVoice = () => {
    setFailure(undefined);
    setVoice(!hasVoice);
    if (!hasVoice && isPaused) pause(false);
  };
  const open = (source: TourSource) => {
    if (!isPaused) pause(true);
    onOpenSource(placeOf(tour, source));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowRight') go(index + 1);
    else if (event.key === 'ArrowLeft') go(index - 1);
    else if (event.key === 'v') toggleVoice();
    else if (event.key === ' ' && event.target === body.current) pause(!isPaused);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <aside className="nm-tour" aria-label="Spec Tour" lang={tour.language} onKeyDown={onKeyDown}>
      <header>
        <strong title={story.author}>{story.title || tour.title}</strong>
        {tour.stories.length > 1 && tour.stories.map(({ mode }) => (
          <button key={mode} type="button" className="nm-tool" aria-pressed={mode === story.mode} onClick={() => { if (mode !== story.mode) onMove({ mode, slide: 0, isPaused: false, turn: position.turn + 1 }); }}>{words[mode]}</button>
        ))}
        <button type="button" className="nm-tool nm-close" aria-label={words.close} title={words.close} onClick={onClose}><span aria-hidden="true">✕</span></button>
      </header>
      <progress max={story.slides.length} value={index + 1} aria-hidden="true" />
      <div ref={body} className="nm-slide" tabIndex={-1} aria-live="polite">
        <p className="nm-muted">{index + 1} {words.of} {story.slides.length}</p>
        {index === 0 && story.isOutdated && <p className="nm-outdated" role="note">{words.outdated}</p>}
        <h2>{slide.view === 'doubts' ? words.left : <Line text={slide.title} />}</h2>
        {slide.view === 'doubts' ? <p>{words.leftText}</p> : (
          <>
            <div className="nm-story"><Text text={slide.text} /></div>
            {isRead && slide.note && <div className="nm-note"><h3>{words.note}</h3><Text text={slide.note} /></div>}
            {slide.signals.map((signal) => <section key={signal} className="nm-doubt"><p className="nm-doubt-kind">{words.signal}</p><Text text={signal} /></section>)}
            {slide.doubts.map((at) => <Doubt key={at} doubt={tour.doubts[at]!} words={words} />)}
          </>
        )}
        {slide.view !== 'doubts' && (
          <ul className="nm-cited">
            {[...new Map([...slide.sources, ...slide.doubts.flatMap((at) => tour.doubts[at]!.sources)].map((source) => [`${source.path} ${source.from} ${source.to}`, source])).entries()].map(([key, source]) => (
              <li key={key}><button type="button" className="nm-link" title={source.path} onClick={() => open(source)}>{sourceName(source)}</button></li>
            ))}
          </ul>
        )}
        {isLast && tour.problems.length > 0 && (
          <details className="nm-help">
            <summary>{words.problems} ({tour.problems.length})</summary>
            <ul>{tour.problems.map((problem) => <li key={`${problem.path} ${problem.line} ${problem.message}`}><button type="button" className="nm-link" onClick={() => open({ path: problem.path, from: problem.line, lines: [] })}>{sourceName({ path: problem.path, from: problem.line, lines: [] })}</button> {problem.message}</li>)}</ul>
          </details>
        )}
      </div>
      {failure && <p className="nm-said" role="status">{words[failure]}</p>}
      {hasVoice && voice && (
        <div className="nm-voice">
          <label>{words.speed} <select value={settings.rate ?? 1} onChange={({ target }) => onSettings({ ...settings, rate: Number(target.value) })}>{RATES.map((rate) => <option key={rate} value={rate}>{rate}×</option>)}</select></label>
          {voices.length > 1 && <select aria-label={words.whichVoice} title={words.whichVoice} value={voice.voiceURI} onChange={({ target }) => onSettings(withVoice(settings, tour.language, target.value))}>{voices.map(({ voiceURI, name }) => <option key={voiceURI} value={voiceURI}>{name}</option>)}</select>}
        </div>
      )}
      <footer>
        <button type="button" className="nm-tool" aria-disabled={index === 0} title={`${words.back} (←)`} onClick={() => go(index - 1)}>{words.back}</button>
        <button type="button" className="nm-tool" aria-pressed={isPaused} onClick={() => pause(!isPaused)}>{isPaused ? words.resume : words.pause}</button>
        <button type="button" className="nm-tool" aria-pressed={hasVoice} onClick={toggleVoice}>{words.voice}</button>
        <button type="button" className="nm-tool" aria-pressed={isRead} title={words.note} onClick={() => onSettings({ ...settings, isRead: !isRead })}>{words.read}</button>
        <button type="button" className="nm-tool nm-next" aria-disabled={isLast} title={`${words.next} (→)`} onClick={() => go(index + 1)}>{words.next}</button>
      </footer>
    </aside>
  );
}

/** The Mermaid of the class diagram of a command, a form, a view or an event. */
function diagramOf(graph: Graph, id: string | undefined): string | undefined {
  if (id === undefined) return undefined;
  const command = graph.actions.find((action) => action.id === id)?.command;
  return [...graph.commands.map((one) => [`command:${one.id}`, one.diagram] as const), ...graph.views.map((one) => [`view:${one.id}`, one.diagram] as const), ...graph.events.map((one) => [`event:${one.id}`, one.diagram] as const)]
    .find(([one]) => one === id || (command !== undefined && one === `command:${command}`))?.[1];
}

/** What a slide shows in the place of the map, or undefined when it is the map. */
export function stageOf({ tour, position, graph, onMove }: { tour: Tour; position: TourPosition; graph: Graph } & Pick<TourPanelProps, 'onMove'>): ReactNode {
  const words = wordsOf(tour);
  const slide = slideOf(tour, position);
  if (position.isAway) return undefined;
  if (slide.view === 'use-case') return <UseCase text={tour.useCaseText} from={slide.highlight?.from} to={slide.highlight?.to} />;
  if (slide.view === 'source') return <>{slide.sources.map((source) => <Excerpt key={`${source.path} ${source.from}`} source={source} />)}</>;
  if (slide.view === 'doubts') {
    const { slides } = storyOf(tour, position);
    return (
      <div className="nm-left">
        {slide.doubts.map((at) => {
          const doubt = tour.doubts[at]!;
          const place = slides.findIndex((one) => one.view !== 'doubts' && one.doubts.includes(at));
          return (
            <Doubt key={at} doubt={doubt} words={words}>
              {(doubt.looked || doubt.foundBy) && <p className="nm-muted">{[doubt.looked && `${words.looked}: ${doubt.looked}`, doubt.foundBy && `${words.foundBy}: ${doubt.foundBy}`].filter(Boolean).join('. ')}</p>}
              {place >= 0 && <button type="button" className="nm-tool" onClick={() => onMove({ ...position, slide: place, turn: position.turn + 1 })}>{words.goTo} {place + 1}</button>}
            </Doubt>
          );
        })}
      </div>
    );
  }
  const source = slide.diagram ? diagramOf(graph, slide.at) : undefined;
  return source && <Diagram source={source} title={slide.title} />;
}

/** The use case as it is written, without its front matter, with some lines marked. */
function UseCase({ text, from = 0, to = 0 }: { text: string; from?: number; to?: number }) {
  const lines = text.split('\n');
  const start = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
  const marked = useRef<HTMLDivElement>(null);
  // With braces: in a new browser it gives a promise, which is not a way to undo the effect.
  useEffect(() => { void marked.current?.querySelector('[data-marked]')?.scrollIntoView({ block: 'nearest' }); }, [from]);
  return (
    <div ref={marked} className="nm-use-case">
      {lines.map((line, index) => {
        if (index < start || line.trim() === '') return null;
        const at = index + 1;
        const isMarked = (at >= from && at <= to) || undefined;
        return line.startsWith('#') ? <h2 key={at} data-marked={isMarked}><Line text={line.replace(/^#+ */, '')} /></h2>
          : <p key={at} data-marked={isMarked} data-inner={/^\s/.test(line) || undefined}><Line text={line.replace(/^\s*(?:[-*+] )?/, '')} /></p>;
      })}
    </div>
  );
}

function Excerpt({ source }: { source: TourSource }) {
  const { path, from = 0, to = Infinity, firstLine = 1, lines } = source;
  return (
    <figure className="nm-excerpt">
      <figcaption>{path}</figcaption>
      <pre>{lines.map((line, index) => <div key={index} data-marked={(source.from !== undefined && firstLine + index >= from && firstLine + index <= to) || undefined}><i>{firstLine + index}</i>{line || ' '}</div>)}</pre>
    </figure>
  );
}
