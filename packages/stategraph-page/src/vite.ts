import type { Plugin } from 'vite';
import { STATEGRAPH_WEBVIEW_PROTOCOL, STATEGRAPH_WEBVIEW_PROTOCOL_VERSION } from './protocol';

/**
 * Writes the protocol identity into index.html (meta tags a host can read before loading the page) and emits
 * protocol.json next to it, so a host can check the bundle's protocol version without running it.
 */
export function webviewProtocol(): Plugin {
  return {
    name: 'zenwave-stategraph-webview-protocol',
    transformIndexHtml(html) {
      return html
        .split('@@ZENWAVE_WEBVIEW_PROTOCOL@@').join(STATEGRAPH_WEBVIEW_PROTOCOL)
        .split('@@ZENWAVE_WEBVIEW_PROTOCOL_VERSION@@').join(String(STATEGRAPH_WEBVIEW_PROTOCOL_VERSION));
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'protocol.json',
        source: `${JSON.stringify(
          { protocol: STATEGRAPH_WEBVIEW_PROTOCOL, protocolVersion: STATEGRAPH_WEBVIEW_PROTOCOL_VERSION },
          null,
          2,
        )}\n`,
      });
    },
  };
}
