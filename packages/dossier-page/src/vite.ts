import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';
import { protocolFiles } from '@zenwave360/vistas-webview-bridge/vite';
import { DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';

/** The bundle Mermaid publishes for a script tag: the same file the VS Code extension ships. */
export function mermaidBundle(): { version: string; file: string } {
  const packageFile = path.join(path.dirname(createRequire(import.meta.url).resolve('mermaid')), '..', 'package.json');
  const { version } = JSON.parse(readFileSync(packageFile, 'utf8')) as { version: string };
  return { version, file: path.join(path.dirname(packageFile), 'dist', 'mermaid.min.js') };
}

/**
 * Mermaid as a file of its own. index.html names that file in `<link rel="zenwave-lazy">`: a browser
 * does nothing with it, so it costs nothing until the page draws a diagram, and a host that rewrites every `href`, or
 * registers only the assets index.html names, gets it right without knowing about it.
 */
export function mermaidAsset(): Plugin {
  const mermaid = mermaidBundle();
  const asset = `assets/mermaid-${mermaid.version}.min.js`;
  return {
    name: 'zenwave-mermaid-asset',
    configureServer(server) {
      server.middlewares.use(`/${asset}`, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(readFileSync(mermaid.file));
      });
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace('</head>', `    <link rel="zenwave-lazy" data-asset="mermaid" href="./${asset}">\n</head>`),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: asset, source: readFileSync(mermaid.file) });
    },
  };
}

/** The protocol files of the page, and Mermaid. */
export const dossierWebview = (): Plugin[] => [protocolFiles(DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION), mermaidAsset()];
