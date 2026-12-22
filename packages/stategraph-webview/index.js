/** Protocol identity sent in the webviewReady payload and written to webview/protocol.json. */
export const STATEGRAPH_WEBVIEW_PROTOCOL = 'zenwave.stategraph.webview';

/** Version of the host/page message protocol. It changes only for changes that are not backwards compatible. */
export const STATEGRAPH_WEBVIEW_PROTOCOL_VERSION = 1;

/** Directory inside this package that holds index.html and its assets. Serve it as one directory. */
export const STATEGRAPH_WEBVIEW_DIRECTORY = 'webview';

/** Page entry, relative to the package root. */
export const STATEGRAPH_WEBVIEW_ENTRY = 'webview/index.html';

/** Message types a host may send to the page. The page ignores any other type. */
export const STATEGRAPH_WEBVIEW_INBOUND_MESSAGES = Object.freeze(['renderStateGraph', 'selectTrace']);

/** Message types the page sends to its host. All but webviewReady only follow what the user does. */
export const STATEGRAPH_WEBVIEW_OUTBOUND_MESSAGES = Object.freeze(['webviewReady', 'openSourceLine', 'openReplay', 'openSequence', 'selectionChanged']);
