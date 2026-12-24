// Static checks on the packaged webview directory: what a host serves, and what it can rely on without running it.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as api from '../index.js';

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const webviewDirectory = path.join(packageDirectory, 'webview');
const manifest = JSON.parse(readFileSync(path.join(packageDirectory, 'package.json'), 'utf8'));
const appProtocolSource = readFileSync(path.resolve(packageDirectory, '../dossier-page/src/protocol.ts'), 'utf8');
const readme = readFileSync(path.join(packageDirectory, 'README.md'), 'utf8');

const read = (relative) => readFileSync(path.join(webviewDirectory, relative), 'utf8');

test('the package was built', () => {
  assert.ok(existsSync(path.join(webviewDirectory, 'index.html')), 'run `pnpm build` before `pnpm test`');
});

test('index.html has no inline script, inline style or style attribute', () => {
  const html = read('index.html');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0);
  for (const [, attributes, body] of scripts) {
    assert.match(attributes, /\bsrc=/, 'every script is loaded from a file');
    assert.equal(body.trim(), '', 'no inline script body');
  }
  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(html, /\sstyle=/i);
  assert.doesNotMatch(html, /\son[a-z]+=/i, 'no inline event handlers');
});

test('index.html references only relative assets that exist in the package, and the package has no other', () => {
  const html = read('index.html');
  const references = [...html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)].map((match) => match[1]);
  assert.ok(references.some((reference) => reference.endsWith('.js')));
  assert.ok(references.some((reference) => reference.endsWith('.css')));
  for (const reference of references) {
    assert.match(reference, /^\.\/assets\//, `${reference} is relative to index.html`);
    assert.ok(existsSync(path.join(webviewDirectory, reference)), `${reference} exists`);
  }
  // Mermaid too: a host that registers or rewrites only what index.html names has it, and nothing loads it before the first diagram.
  assert.equal([...html.matchAll(/<link rel="zenwave-lazy" data-asset="mermaid" href="\.\/assets\/mermaid-[\d.]+\.min\.js">/g)].length, 1);
  const assets = readdirSync(path.join(webviewDirectory, 'assets')).map((file) => `./assets/${file}`);
  assert.deepEqual([...assets].sort(), [...references].sort());
});

test('styles load nothing remote and declare no fonts', () => {
  for (const file of readdirSync(path.join(webviewDirectory, 'assets')).filter((name) => name.endsWith('.css'))) {
    const css = read(`assets/${file}`);
    assert.doesNotMatch(css, /@font-face/i, `${file} declares no font`);
    assert.doesNotMatch(css, /@import/i, `${file} imports nothing`);
    for (const [, target] of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
      assert.match(target, /^data:/, `${file} url(${target}) is inline data`);
    }
  }
});

test('the protocol is the same in the package API, protocol.json, index.html and the page source', () => {
  assert.deepEqual(JSON.parse(read('protocol.json')), {
    protocol: api.DOSSIER_WEBVIEW_PROTOCOL,
    protocolVersion: api.DOSSIER_WEBVIEW_PROTOCOL_VERSION,
  });
  const html = read('index.html');
  assert.match(html, new RegExp(`<meta name="zenwave-webview-protocol" content="${api.DOSSIER_WEBVIEW_PROTOCOL}">`));
  assert.match(html, new RegExp(`<meta name="zenwave-webview-protocol-version" content="${api.DOSSIER_WEBVIEW_PROTOCOL_VERSION}">`));
  assert.match(appProtocolSource, new RegExp(`DOSSIER_WEBVIEW_PROTOCOL = '${api.DOSSIER_WEBVIEW_PROTOCOL}'`));
  assert.match(appProtocolSource, new RegExp(`DOSSIER_WEBVIEW_PROTOCOL_VERSION = ${api.DOSSIER_WEBVIEW_PROTOCOL_VERSION};`));
});

test('the message types of the API are those the page handles and the README documents', () => {
  const bridge = readFileSync(path.resolve(packageDirectory, '../dossier-page/src/bootstrap.ts'), 'utf8');
  for (const type of api.DOSSIER_WEBVIEW_INBOUND_MESSAGES) {
    assert.match(bridge, new RegExp(`msg\\.type === '${type}'`), `the page handles ${type}`);
    assert.ok(readme.includes(`\`${type}\``), `the README documents ${type}`);
  }
  for (const type of api.DOSSIER_WEBVIEW_OUTBOUND_MESSAGES) {
    assert.match(bridge, new RegExp(`type: '${type}'`), `the page sends ${type}`);
    assert.ok(readme.includes(`\`${type}\``), `the README documents ${type}`);
  }
});

test('the release workflow can release the package, and package.json has the licence of the repository', () => {
  const root = path.resolve(packageDirectory, '../..');
  assert.ok(readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8').includes(`- "${manifest.name}"`));
  assert.match(readFileSync(path.join(root, 'LICENSE'), 'utf8'), new RegExp(`^${manifest.license} License`));
});

test('package.json exposes the webview directory and ships no source maps or lifecycle scripts', () => {
  assert.equal(api.DOSSIER_WEBVIEW_ENTRY, `${api.DOSSIER_WEBVIEW_DIRECTORY}/index.html`);
  assert.ok(manifest.files.includes(api.DOSSIER_WEBVIEW_DIRECTORY));
  assert.equal(manifest.exports['./protocol.json'], './webview/protocol.json');
  assert.equal(manifest.exports['./webview/*'], './webview/*');
  assert.deepEqual(manifest.dependencies ?? {}, {}, 'a static bundle has no runtime dependencies');
  for (const script of ['prepare', 'prepack', 'postpack', 'prepublishOnly', 'install', 'postinstall']) {
    assert.equal(manifest.scripts[script], undefined, `no ${script} script`);
  }
  assert.deepEqual(readdirSync(path.join(webviewDirectory, 'assets')).filter((file) => file.endsWith('.map')), []);
});
