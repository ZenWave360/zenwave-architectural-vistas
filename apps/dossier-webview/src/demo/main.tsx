// The page with a host in the same document. `pnpm demo:dossier` makes one HTML file of it, to open without a server.
import { DemoHost } from './host.ts';
import architects from '../../../../packages/dossier-webview/test/fixtures/arcadia-architects.json';
import since from '../../../../packages/dossier-webview/test/fixtures/shop-since.json';
import shop from '../../../../packages/dossier-webview/test/fixtures/shop.json';
import changed from '../../../../packages/dossier-webview/test/fixtures/arcadia-changed.json';
import everything from '../../../../packages/dossier-webview/test/fixtures/arcadia-everything.json';
import stakeholders from '../../../../packages/dossier-webview/test/fixtures/arcadia-stakeholders.json';
import './demo.css';

const query = new URLSearchParams(location.search);
const select = (id: string) => document.getElementById(id) as HTMLSelectElement;
const models = select('demo-models');
models.value = query.get('models') ?? 'arcadia';
models.addEventListener('change', () => { location.search = `?models=${models.value}&theme=${theme.value}`; });

const theme = select('demo-theme');
theme.value = query.get('theme') ?? '';
const applyTheme = () => { document.body.className = theme.value; };
theme.addEventListener('change', applyTheme);
applyTheme();

function save(content: string, format: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: format === 'html' ? 'text/html' : 'text/markdown' }));
  link.download = `arcadia.${format === 'html' ? 'html' : 'md'}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const host = new DemoHost(
  (message) => window.postMessage(message, '*'),
  models.value === 'shop' ? [shop] : models.value === 'changed' ? [changed] : [architects, stakeholders],
  models.value === 'shop' ? shop : everything,
  models.value === 'shop' ? since : undefined,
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
