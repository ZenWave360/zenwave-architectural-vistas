/* A diagram of Mermaid in the overlay, drawn as the dossier draws its own (spec:flows/navigation-map#nav-r20). */
import { useEffect, useRef, useState } from 'react';
import { Diagrams } from '@zenwave360/vistas-dossier-page/diagrams';
import { useTheme } from '@zenwave360/vistas-webview-bridge/react';

/** One for the page: it remembers what it drew. */
const diagrams = new Diagrams();

export function Diagram({ source, title }: { source: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ source: string; error?: string }>();
  const theme = useTheme();
  useEffect(() => {
    const stop = new AbortController();
    diagrams.draw(source, theme === 'light' ? 'light' : 'dark', { urgent: true, signal: stop.signal }).then((svg) => {
      if (stop.signal.aborted) return;
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', `Diagram of ${title}`);
      box.current?.replaceChildren(svg);
      setState({ source });
    }, (error: unknown) => {
      if (stop.signal.aborted) return;
      box.current?.replaceChildren();
      setState({ source, error: error instanceof Error ? error.message : String(error) });
    });
    return () => stop.abort();
  }, [source, title, theme]);
  return (
    <div className="nm-diagram" data-drawn={(state?.source === source && state.error === undefined) || undefined}>
      <div ref={box} />
      {state?.source !== source && <p className="nm-empty" role="status">Drawing…</p>}
      {state?.error !== undefined && <p className="nm-empty" role="alert">The diagram could not be drawn: {state.error}</p>}
    </div>
  );
}
