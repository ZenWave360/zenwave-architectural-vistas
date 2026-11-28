/** Protocol identity sent in the webviewReady payload and written to webview/protocol.json. */
export const EVENTFLOW_WEBVIEW_PROTOCOL = 'zenwave.eventflow.webview';

/** Version of the host/page message protocol. It changes only for changes that are not backwards compatible. */
export const EVENTFLOW_WEBVIEW_PROTOCOL_VERSION = 1;

/** Directory inside this package that holds index.html and its assets. Serve it as one directory. */
export const EVENTFLOW_WEBVIEW_DIRECTORY = 'webview';

/** Page entry, relative to the package root. */
export const EVENTFLOW_WEBVIEW_ENTRY = 'webview/index.html';

/** Message types a host may send to the page. The page ignores any other type. */
export const EVENTFLOW_WEBVIEW_INBOUND_MESSAGES = Object.freeze([
  'renderBundle',
  'setViewMode',
  'setDisplaySettings',
  'highlightNode',
  'setHighlight',
  'setVariantMarks',
  'renderGraph',
  'savePositionsFailed',
]);

/** Message types the page sends to its host. */
export const EVENTFLOW_WEBVIEW_OUTBOUND_MESSAGES = Object.freeze(['webviewReady']);

/** Directory inside this package that holds the page with a Flow/Systems selector. It has its own index.html and protocol.json. */
export const EVENTFLOW_WEBVIEW_TOOLBAR_DIRECTORY = 'webview-toolbar';

/** Entry of the page with a selector, relative to the package root. */
export const EVENTFLOW_WEBVIEW_TOOLBAR_ENTRY = 'webview-toolbar/index.html';

/**
 * Message types the page with selectors sends to its host.
 * viewModeChanged and variantChanged are only sent for the user's own choice. savePositions only follows a click on
 * Save positions. labelsChanged and lanesChanged only follow the user's own control changes.
 */
export const EVENTFLOW_WEBVIEW_TOOLBAR_OUTBOUND_MESSAGES = Object.freeze([
  'webviewReady',
  'viewModeChanged',
  'variantChanged',
  'savePositions',
  'labelsChanged',
  'lanesChanged',
]);
