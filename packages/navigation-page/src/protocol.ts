/**
 * Identity and version of the message protocol between an embedding host and the navigation map (spec:flows/navigation-map#nav-r12).
 *
 * Increase NAVIGATION_WEBVIEW_PROTOCOL_VERSION only when a change is not backwards compatible for a host: a message is
 * removed or renamed, or a payload field changes meaning. Additive changes keep the version.
 *
 * Keep packages/navigation-webview/index.js in sync; its test fails when they differ.
 */
export const NAVIGATION_WEBVIEW_PROTOCOL = 'zenwave.navigation.webview';
export const NAVIGATION_WEBVIEW_PROTOCOL_VERSION = 1;
