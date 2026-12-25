// Local HTTP server that plays the part of an embedding host for the browser tests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** What the README tells a host to apply. Mermaid measures text with styles it inserts itself: hence 'unsafe-inline' for styles, and only for them. */
const policy = (inlineStyles) => [
  "default-src 'none'",
  "script-src 'self'",
  `style-src 'self'${inlineStyles}`,
  "img-src 'self' data:",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const PARENT_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>parent host</title><script src="/host/parent.js"></script></head>
<body style="margin:0"><iframe id="webview" src="/webview/index.html" style="width:1200px;height:800px;border:0"></iframe></body></html>`;

const PARENT_JS = `window.__received = [];
window.addEventListener('message', (event) => window.__received.push(event.data));`;

/**
 * - /webview/**            the packaged bundle under CSP
 * - /nonce/index.html      index.html with its scripts under a nonce, and assets of another origin, as VS Code's asWebviewUri
 * - /host/parent.html      a parent page that embeds the page in an iframe
 * - /exported.html         the exported file, with no policy but its own
 */
export async function startServer(webviewDirectory, { allowsInlineStyles = true } = {}) {
  const inlineStyles = allowsInlineStyles ? " 'unsafe-inline'" : '';
  const state = { exported: '' };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const send = (status, body, headers = {}) => {
      response.writeHead(status, headers);
      response.end(body);
    };
    if (url.pathname === '/favicon.ico') return send(204, '');
    if (url.pathname === '/exported.html') return send(200, state.exported, { 'Content-Type': MIME_TYPES['.html'] });
    if (url.pathname === '/host/parent.html') return send(200, PARENT_HTML, { 'Content-Type': MIME_TYPES['.html'] });
    if (url.pathname === '/host/parent.js') return send(200, PARENT_JS, { 'Content-Type': MIME_TYPES['.js'] });
    if (url.pathname === '/nonce/index.html') {
      const assets = `http://localhost:${server.address().port}/webview`;
      const html = (await readFile(path.join(webviewDirectory, 'index.html'), 'utf8'))
        .replace(/((?:src|href)=")\.\//g, `$1${assets}/`)
        .replace(/<script /g, '<script nonce="n0nce" ');
      return send(200, html, {
        'Content-Type': MIME_TYPES['.html'],
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-n0nce'; style-src ${assets}/${inlineStyles}; img-src data:`,
      });
    }
    if (url.pathname.startsWith('/webview/')) {
      const absolute = path.resolve(webviewDirectory, `.${url.pathname.slice('/webview'.length)}`);
      if (!absolute.startsWith(path.resolve(webviewDirectory))) return send(403, 'forbidden');
      try {
        return send(200, await readFile(absolute), {
          'Content-Type': MIME_TYPES[path.extname(absolute)] ?? 'application/octet-stream',
          'Content-Security-Policy': policy(inlineStyles),
          // The module script and the stylesheet carry crossorigin.
          'Access-Control-Allow-Origin': '*',
        });
      } catch {
        return send(404, 'not found');
      }
    }
    return send(404, 'not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    localOrigins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`],
    serveExported: (html) => { state.exported = html; },
    close: () => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}
