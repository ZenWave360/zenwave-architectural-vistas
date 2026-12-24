// Puts the demo in one HTML file, with Mermaid, that opens from the disk.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';

const app = fileURLToPath(new URL('../', import.meta.url));
const page = path.resolve(app, '../../packages/dossier-page/package.json');
const mermaid = path.join(path.dirname(createRequire(page).resolve('mermaid')), 'mermaid.min.js');
const text = (file) => readFile(file, 'utf8');
const script = (code, type = '') => `<script${type}>${code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>`;

const css = await text(path.join(app, 'dist-demo/demo.css'));
const html = (await text(path.join(app, 'demo.html')))
  .replace(/\s*<script type="module"[^>]*><\/script>/, '')
  .replace('</head>', () => `<link rel="icon" href="data:,">\n<style>${'@@css@@'}</style>\n</head>`)
  .replace('@@css@@', () => css)
  .replace('<!-- demo -->', '@@scripts@@')
  .split('@@scripts@@');
const out = path.join(app, 'dist-demo/dossier-demo.html');
await writeFile(out, `${html[0]}${script(await text(mermaid))}\n${script(await text(path.join(app, 'dist-demo/demo.js')), ' type="module"')}${html[1]}`);
await Promise.all(['demo.js', 'demo.css'].map((file) => rm(path.join(app, 'dist-demo', file))));
console.log(out);
