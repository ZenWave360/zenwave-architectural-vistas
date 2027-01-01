import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ExportFormat, ExportLinks, ExportOptions } from './types.ts';

export interface ExportProgress { done: number; total: number; cancel(): void }

interface ExportsProps {
  /** The document is the one of the checks on the screen. */
  exportable: boolean;
  progress: ExportProgress | undefined;
  /** What the host said since the menu was opened. */
  options: ExportOptions | undefined;
  onOpen(): void;
  onExport(format: ExportFormat, links: ExportLinks): void;
}

const ANOTHER = '\n';

/** *Export*, one button with the whole choice in the page: the format and where the links go (spec:flows/dossier#dos-r33). */
export function Exports({ exportable, progress, options, onOpen, onExport }: ExportsProps) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('html');
  const [links, setLinks] = useState<ExportLinks['kind']>('relative');
  const [chosen, setChosen] = useState<string>();
  const [typed, setTyped] = useState('');
  const whole = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refs = options?.refs ?? [];
  const canLink = options?.github === true;
  const kind = links === 'github' && !canLink ? 'relative' : links;
  const ref = chosen ?? refs[0]?.name ?? ANOTHER;
  const name = ref === ANOTHER ? typed.trim() : ref;
  const ready = exportable && !(kind === 'github' && name === '');

  useEffect(() => {
    if (!open) return undefined;
    whole.current?.querySelector<HTMLElement>('input:checked')?.focus();
    const onOutside = (event: globalThis.PointerEvent) => { if (!whole.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    close();
    onExport(format, kind === 'github' ? { kind, ref: name } : { kind });
  };
  const radio = <T extends string>(group: string, value: T, now: T, set: (value: T) => void, label: string, hint: string) => (
    <label className="dossier-export-choice">
      <input type="radio" name={group} value={value} checked={now === value} onChange={() => set(value)} />
      <span>{label}<span className="dossier-muted">{hint}</span></span>
    </label>
  );

  return (
    <span ref={whole} className="dossier-exports" onKeyDown={(event) => { if (open && event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      {progress && (
        <>
          <progress max={progress.total || 1} value={progress.done} aria-label="Drawing the diagrams" />
          <span className="dossier-muted">Drawing diagrams, {progress.done} of {progress.total}</span>
        </>
      )}
      {/* One button, which keeps the focus. The second click of a double one does not cancel what the first began. */}
      <button
        ref={button} type="button" className="dossier-button dossier-export-button" aria-haspopup="dialog" aria-expanded={open} aria-disabled={!progress && !exportable}
        onClick={(event) => {
          if (progress) { if (event.detail < 2) progress.cancel(); return; }
          if (!open && !exportable) return;
          if (!open) onOpen();
          setOpen(!open);
        }}
      >
        {progress ? 'Cancel' : 'Export'}
      </button>
      {open && (
        <form className="dossier-export-menu" role="dialog" aria-label="Export the document" onSubmit={submit}>
          <fieldset>
            <legend>Format</legend>
            {radio('format', 'html', format, setFormat, 'HTML', 'One file with its diagrams drawn, to read anywhere')}
            {radio('format', 'markdown', format, setFormat, 'Markdown', 'The text, with its diagrams as Mermaid')}
          </fieldset>
          <fieldset>
            <legend>Links to the files of the spec</legend>
            {radio('links', 'relative', kind, setLinks, 'To the files here', 'For a document that is kept with them')}
            {canLink && radio('links', 'github', kind, setLinks, 'To GitHub', 'For someone who does not have the files')}
            {canLink && kind === 'github' && (
              <span className="dossier-export-ref">
                <select aria-label="Branch or tag" value={ref} onChange={(event) => setChosen(event.target.value)}>
                  {refs.map((one) => <option key={`${one.kind} ${one.name}`} value={one.name}>{one.name} ({one.kind})</option>)}
                  <option value={ANOTHER}>Another…</option>
                </select>
                {ref === ANOTHER && <input type="text" aria-label="Name of the branch or tag" placeholder="branch or tag" value={typed} onChange={(event) => setTyped(event.target.value)} />}
              </span>
            )}
            {radio('links', 'none', kind, setLinks, 'None', 'Only the text')}
          </fieldset>
          <button type="submit" className="dossier-button" aria-disabled={!ready}>Export…</button>
        </form>
      )}
    </span>
  );
}
