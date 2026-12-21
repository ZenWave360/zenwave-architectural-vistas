/*
 * Host bridge bootstrap. This module must be the first import of main.tsx so that it is evaluated before React
 * and the visualizers. It is part of the entry chunk, so the page needs no inline script and works under a
 * content security policy that only allows scripts from the page's own location.
 *
 * Host to page: renderStateGraph, selectTrace. Page to host: webviewReady, openSourceLine, openReplay, openSequence,
 * selectionChanged. See the package README.
 */
import { STATEGRAPH_WEBVIEW_PROTOCOL, STATEGRAPH_WEBVIEW_PROTOCOL_VERSION } from './protocol';
import { readRenderBundle, readSelection, type RenderBundle } from './read';
import type { FindingRef, SelectionReport, TraceSelection } from './types';

export type { RenderBundle };

export interface BridgeMessage {
  type: string;
  payload?: unknown;
}

interface HostChannel {
  postMessage(message: unknown): void;
}

declare global {
  interface Window {
    __stateGraphPendingMessages?: BridgeMessage[];
    renderStateGraph?: (bundle: RenderBundle) => void;
    selectTrace?: (selection: TraceSelection | undefined) => void;
    /** Messaging channel a host may inject before the page scripts run. Preferred over any other channel. */
    __zenwaveHost?: HostChannel;
    /** VS Code webview API, acquired once by whoever calls acquireVsCodeApi first. */
    __zenwaveVsCodeApi?: HostChannel;
  }

  // Provided by VS Code webviews only. It throws when called a second time.
  // eslint-disable-next-line no-var
  var acquireVsCodeApi: (() => HostChannel) | undefined;
}

export const webviewReadyMessage = {
  type: 'webviewReady',
  payload: {
    protocol: STATEGRAPH_WEBVIEW_PROTOCOL,
    protocolVersion: STATEGRAPH_WEBVIEW_PROTOCOL_VERSION,
  },
} as const;

/** What a step opens in the source: the line, of which document, and which command or timer it belongs to. */
export interface SourceLine {
  line: number;
  command?: string;
  timer?: string;
  /** The state the step reaches, when the line belongs to a step. */
  stateId?: string;
  /** The check, when the line belongs to a finding. */
  check?: string;
  /** The system whose ZDL the line is a line of. Without it the line is one of the flow's ZFL document. */
  system?: string;
}

/** The `renderId` of the render a message is about, when the host gave one. */
function about(renderId: string | undefined): { renderId?: string } {
  return renderId === undefined ? {} : { renderId };
}

/** Page to host, when the user clicks a line number. Never sent for a host message. */
export function openSourceLineMessage(source: SourceLine, renderId?: string) {
  return { type: 'openSourceLine', payload: { ...source, ...about(renderId) } } as const;
}

/** Page to host, when the user asks for the replay of a finding on the EventFlow diagram. */
export function openReplayMessage(finding: FindingRef, renderId?: string) {
  return { type: 'openReplay', payload: { finding, ...about(renderId) } } as const;
}

/** Page to host, when the user asks for the sequence diagram of a finding. */
export function openSequenceMessage(finding: FindingRef, renderId?: string) {
  return { type: 'openSequence', payload: { finding, ...about(renderId) } } as const;
}

/** Page to host, when the user looks at something else: another trace or another step. Never sent for a host message. */
export function selectionChangedMessage(selection: SelectionReport, renderId?: string) {
  return { type: 'selectionChanged', payload: { ...selection, ...about(renderId) } } as const;
}

window.__stateGraphPendingMessages = window.__stateGraphPendingMessages ?? [];

window.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as BridgeMessage | null | undefined;
  if (!msg || typeof msg.type !== 'string') return;
  const pending = window.__stateGraphPendingMessages ?? (window.__stateGraphPendingMessages = []);

  if (msg.type === 'renderStateGraph') {
    if (typeof window.renderStateGraph === 'function') window.renderStateGraph(readRenderBundle(msg.payload));
    else pending.push(msg);
  }

  if (msg.type === 'selectTrace') {
    if (typeof window.selectTrace === 'function') window.selectTrace(readSelection(msg.payload));
    else pending.push(msg);
  }
});

/**
 * Returns the channel the readiness signal is sent on, in order of preference:
 * 1. a channel the host injected as window.__zenwaveHost;
 * 2. the VS Code webview API, acquired once and cached on window.__zenwaveVsCodeApi;
 * 3. the parent frame, when the page is embedded in one.
 * A top-level page without a host channel has nobody to address and gets undefined.
 */
export function resolveHostChannel(): HostChannel | undefined {
  const host = window.__zenwaveHost;
  if (host && typeof host.postMessage === 'function') return host;

  if (window.__zenwaveVsCodeApi && typeof window.__zenwaveVsCodeApi.postMessage === 'function') return window.__zenwaveVsCodeApi;

  if (typeof globalThis.acquireVsCodeApi === 'function') {
    window.__zenwaveVsCodeApi = globalThis.acquireVsCodeApi();
    return window.__zenwaveVsCodeApi;
  }

  if (window.parent && window.parent !== window) {
    const parentWindow = window.parent;
    return { postMessage: (message) => parentWindow.postMessage(message, '*') };
  }

  return undefined;
}

/** Sends a message to the host on the same channel as webviewReady. Does nothing when the page has no host channel. */
export function postToHost(message: { type: string; payload?: unknown }): void {
  resolveHostChannel()?.postMessage(message);
}

let readySent = false;

function signalReady() {
  if (readySent) return;
  readySent = true;
  resolveHostChannel()?.postMessage(webviewReadyMessage);
}

if (document.readyState === 'complete') {
  signalReady();
} else {
  window.addEventListener('load', signalReady, { once: true });
}
