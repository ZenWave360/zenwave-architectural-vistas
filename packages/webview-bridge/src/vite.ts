import type { Plugin } from 'vite';

/** Writes the identity of the protocol into index.html, as meta tags a host can read before loading the page, and emits protocol.json next to it. */
export function protocolFiles(protocol: string, protocolVersion: number): Plugin {
  return {
    name: 'zenwave-webview-protocol',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html
        .split('@@ZENWAVE_WEBVIEW_PROTOCOL@@').join(protocol)
        .split('@@ZENWAVE_WEBVIEW_PROTOCOL_VERSION@@').join(String(protocolVersion)),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'protocol.json', source: `${JSON.stringify({ protocol, protocolVersion }, null, 2)}\n` });
    },
  };
}
