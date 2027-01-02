/** Protocol identity sent in the ready payload and written to webview/protocol.json. */
export const NAVIGATION_WEBVIEW_PROTOCOL = 'zenwave.navigation.webview';

/** Version of the host/page message protocol. It changes only for changes that are not backwards compatible. */
export const NAVIGATION_WEBVIEW_PROTOCOL_VERSION = 1;

/** Directory inside this package that holds index.html and its assets. Serve it as one directory. */
export const NAVIGATION_WEBVIEW_DIRECTORY = 'webview';

/** Page entry, relative to the package root. */
export const NAVIGATION_WEBVIEW_ENTRY = 'webview/index.html';

/** Message types a host may send to the page. The page ignores any other type. */
export const NAVIGATION_WEBVIEW_INBOUND_MESSAGES = Object.freeze(['state', 'error']);

/** Message types the page sends to its host. openSource and openDiagram only follow what the user does. */
export const NAVIGATION_WEBVIEW_OUTBOUND_MESSAGES = Object.freeze(['ready', 'openSource', 'openDiagram', 'tourSlide', 'tourSettings']);
