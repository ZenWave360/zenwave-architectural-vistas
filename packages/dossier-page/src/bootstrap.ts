/*
 * Host bridge bootstrap (spec:flows/dossier#dos-r25). This module must be the first import of main.tsx so that it is evaluated before
 * React. It is part of the entry chunk, so the page needs no inline script.
 *
 * Host to page: state, error. Page to host: ready, check, full, preset, order, addFiles, removeFile, openSource, openLink, compare, stopComparing, export.
 * See the package README.
 */
import { DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';
import { readError, readState } from './read.ts';
import type { DossierItem, StatePayload } from './types.ts';

interface HostChannel {
  postMessage(message: unknown): void;
}

declare global {
  interface Window {
    /** Messaging channel a host may inject before the page scripts run. Preferred over any other channel. */
    __zenwaveHost?: HostChannel;
    /** VS Code webview API, acquired once by whoever calls acquireVsCodeApi first. */
    __zenwaveVsCodeApi?: HostChannel;
  }

  // Provided by VS Code webviews only. It throws when called a second time.
  // eslint-disable-next-line no-var
  var acquireVsCodeApi: (() => HostChannel) | undefined;
}

export const readyMessage = {
  type: 'ready',
  payload: { protocol: DOSSIER_WEBVIEW_PROTOCOL, protocolVersion: DOSSIER_WEBVIEW_PROTOCOL_VERSION },
} as const;

export const checkMessage = (id: string, checked: boolean) => ({ type: 'check', payload: { id, checked } }) as const;
export const fullMessage = (id: string, full: boolean) => ({ type: 'full', payload: { id, full } }) as const;
export const presetMessage = (preset: string) => ({ type: 'preset', payload: { preset } }) as const;
/** The whole tree in its new order. `ordered`: also the one of the parts is by hand. */
export const orderMessage = (order: { items: DossierItem[]; ordered?: true }) => ({ type: 'order', payload: order }) as const;
export const addFilesMessage = () => ({ type: 'addFiles' }) as const;
export const removeFileMessage = (path: string) => ({ type: 'removeFile', payload: { path } }) as const;
export const openSourceMessage = (path: string) => ({ type: 'openSource', payload: { path } }) as const;
/** The user wants to see what changed since a version: the host asks which. */
export const compareMessage = () => ({ type: 'compare' }) as const;
export const stopComparingMessage = () => ({ type: 'stopComparing' }) as const;
/** An `http`, `https` or `mailto` link of the document. */
export const openLinkMessage = (href: string) => ({ type: 'openLink', payload: { href } }) as const;
export const exportMessage = (format: 'markdown' | 'html', content: string) => ({ type: 'export', payload: { format, content } }) as const;

export interface HostListener {
  state(state: StatePayload): void;
  error(message: string): void;
}

let listener: HostListener | undefined;
let early: { type?: unknown; payload?: unknown }[] = [];

function deliver(msg: { type?: unknown; payload?: unknown }): void {
  if (!listener) {
    early.push(msg);
    return;
  }
  if (msg.type === 'state') {
    const state = readState(msg.payload);
    if (state) listener.state(state);
  }
  if (msg.type === 'error') listener.error(readError(msg.payload));
}

window.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as { type?: unknown } | null | undefined;
  if (msg && (msg.type === 'state' || msg.type === 'error')) deliver(msg);
});

/** Gives the messages of the host to the page, the ones that came before it was ready first. */
export function listenToHost(next: HostListener): () => void {
  listener = next;
  const waiting = early;
  early = [];
  waiting.forEach(deliver);
  return () => {
    if (listener === next) listener = undefined;
  };
}

/**
 * The channel to the host, in order of preference: one the host injected as window.__zenwaveHost; the VS Code webview API, acquired
 * once; the parent frame, when the page is in one. A page without a host gets undefined.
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

export function postToHost(message: { type: string; payload?: unknown }): void {
  resolveHostChannel()?.postMessage(message);
}

let readySent = false;

function signalReady() {
  if (readySent) return;
  readySent = true;
  postToHost(readyMessage);
}

if (document.readyState === 'complete') signalReady();
else window.addEventListener('load', signalReady, { once: true });
