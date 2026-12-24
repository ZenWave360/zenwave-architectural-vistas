import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';
import { DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';

/** The bundle Mermaid publishes for a script tag: the same file the VS Code extension ships. */
export function mermaidBundle(): { version: string; file: string } {
  const packageFile = path.join(path.dirname(createRequire(import.meta.url).resolve('mermaid')), '..', 'package.json');
  const { version } = JSON.parse(readFileSync(packageFile, 'utf8')) as { version: string };
  return { version, file: path.join(path.dirname(packageFile), 'dist', 'mermaid.min.js') };
}

/**
 * Writes the protocol identity into index.html (meta tags a host can read before loading the page), emits protocol.json
 * next to it, and ships Mermaid as a file of its own. index.html names that file in `<link rel="zenwave-lazy">`: a browser
 * does nothing with it, so it costs nothing until the page draws a diagram, and a host that rewrites every `href`, or
 * registers only the assets index.html names, gets it right without knowing about it.
 */
export function dossierWebview(): Plugin {
  const mermaid = mermaidBundle();
  const asset = `assets/mermaid-${mermaid.version}.min.js`;
  return {
    name: 'zenwave-dossier-webview',
    configureServer(server) {
      server.middlewares.use(`/${asset}`, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(readFileSync(mermaid.file));
      });
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html
        .split('@@ZENWAVE_WEBVIEW_PROTOCOL@@').join(DOSSIER_WEBVIEW_PROTOCOL)
        .split('@@ZENWAVE_WEBVIEW_PROTOCOL_VERSION@@').join(String(DOSSIER_WEBVIEW_PROTOCOL_VERSION))
        .replace('</head>', `    <link rel="zenwave-lazy" data-asset="mermaid" href="./${asset}">\n</head>`),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: asset, source: readFileSync(mermaid.file) });
      this.emitFile({
        type: 'asset',
        fileName: 'protocol.json',
        source: `${JSON.stringify({ protocol: DOSSIER_WEBVIEW_PROTOCOL, protocolVersion: DOSSIER_WEBVIEW_PROTOCOL_VERSION }, null, 2)}\n`,
      });
    },
  };
}
