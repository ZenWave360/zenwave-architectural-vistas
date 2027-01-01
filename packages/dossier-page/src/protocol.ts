/**
 * Identity and version of the message protocol between an embedding host and the dossier page (spec:flows/dossier#dos-r42).
 *
 * Increase DOSSIER_WEBVIEW_PROTOCOL_VERSION only when a change is not backwards compatible for a host: a message is
 * removed or renamed, or a payload field changes meaning. Additive changes keep the version.
 *
 * Keep packages/dossier-webview/index.js in sync; its test fails when they differ.
 */
export const DOSSIER_WEBVIEW_PROTOCOL = 'zenwave.dossier.webview';
export const DOSSIER_WEBVIEW_PROTOCOL_VERSION = 2;
