// Puts the demo in one HTML file, with Mermaid, that opens from the disk.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createHash } from 'node:crypto';

const app = fileURLToPath(new URL('../', import.meta.url));
const page = path.resolve(app, '../../packages/dossier-page/package.json');
const mermaid = path.join(path.dirname(createRequire(page).resolve('mermaid')), 'mermaid.min.js');
const text = (file) => readFile(file, 'utf8');
// The page runs under a policy, as in a host: only these two scripts, and nothing is asked for.
const hashes = [];
const script = (code, type = '') => {
  const safe = code.replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  hashes.push(`'sha256-${createHash('sha256').update(safe).digest('base64')}'`);
  return `<script${type}>${safe}</script>`;
};

const css = await text(path.join(app, 'dist-demo/demo.css'));
const html = (await text(path.join(app, 'demo.html')))
  .replace(/\s*<script type="module"[^>]*><\/script>/, '')
  .replace('</head>', () => `<link rel="icon" href="data:,">\n<style>${'@@css@@'}</style>\n</head>`)
  .replace('@@css@@', () => css)
  .replace('<!-- demo -->', '@@scripts@@')
  .split('@@scripts@@');
const out = path.join(app, 'dist-demo/dossier-demo.html');
const scripts = `${script(await text(mermaid))}\n${script(await text(path.join(app, 'dist-demo/demo.js')), ' type="module"')}`;
const policy = `default-src 'none'; script-src ${hashes.join(' ')}; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
const head = html[0].replace('<head>', () => `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}">`);
await writeFile(out, `${head}${scripts}${html[1]}`);
await Promise.all(['demo.js', 'demo.css'].map((file) => rm(path.join(app, 'dist-demo', file))));
console.log(out);
