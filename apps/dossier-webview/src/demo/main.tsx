// The page with a host in the same document. `pnpm demo:dossier` makes one HTML file of it, to open without a server.
import { DemoHost, type Dossier } from './host.ts';
import arcadia from '../../../../packages/dossier-webview/test/fixtures/arcadia.json';
import arcadiaDesign from '../../../../packages/dossier-webview/test/fixtures/arcadia-design.json';
import iteration from '../../../../packages/dossier-webview/test/fixtures/iteration.json';
import iterationDesign from '../../../../packages/dossier-webview/test/fixtures/iteration-design.json';
import iterationSince from '../../../../packages/dossier-webview/test/fixtures/iteration-since.json';
import './demo.css';

const DOSSIERS: Record<string, Dossier> = {
  iteration: { plain: iteration, design: iterationDesign, since: iterationSince },
  arcadia: { plain: arcadia, design: arcadiaDesign },
};

const query = new URLSearchParams(location.search);
const select = (id: string) => document.getElementById(id) as HTMLSelectElement;
const models = select('demo-models');
models.value = query.get('models') ?? 'iteration';
models.addEventListener('change', () => { location.search = `?models=${models.value}&theme=${theme.value}`; });

const theme = select('demo-theme');
theme.value = query.get('theme') ?? '';
const applyTheme = () => { document.body.className = theme.value; };
theme.addEventListener('change', applyTheme);
applyTheme();

function save(content: string, format: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: format === 'html' ? 'text/html' : 'text/markdown' }));
  link.download = `${models.value}-dossier.${format === 'html' ? 'html' : 'md'}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const host = new DemoHost(
  (message) => window.postMessage(message, '*'),
  DOSSIERS[models.value]!,
  (text, content, format) => {
    document.getElementById('demo-log')!.textContent = text;
    if (content !== undefined) save(content, format!);
    if (text.startsWith('openLink')) window.open(JSON.parse(text.slice('openLink '.length)).href, '_blank', 'noopener');
  },
);
const delay = select('demo-delay');
delay.addEventListener('change', () => { host.delay = Number(delay.value); });

window.__zenwaveHost = { postMessage: (message) => setTimeout(() => host.receive(message as { type: string })) };
await import('../main.tsx');
