/*
 * The channel between a page and its host. A page imports it from its bootstrap module, the first of its entry, so it is evaluated before
 * React and needs no inline script.
 */

export interface HostChannel {
  postMessage(message: unknown): void;
}

export interface HostMessage {
  type?: unknown;
  payload?: unknown;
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

/**
 * Listens to the host from now on. The result gives the messages to the page, the ones that came before it was ready first.
 * What `accepts` does not know is ignored.
 */
export function hostInbox<Listener>(accepts: (msg: HostMessage) => boolean, deliver: (listener: Listener, msg: HostMessage) => void): (next: Listener) => () => void {
  let listener: Listener | undefined;
  let early: HostMessage[] = [];
  const receive = (msg: HostMessage) => {
    if (listener === undefined) early.push(msg);
    else deliver(listener, msg);
  };
  window.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data as HostMessage | null | undefined;
    if (msg && accepts(msg)) receive(msg);
  });
  return (next) => {
    listener = next;
    const waiting = early;
    early = [];
    waiting.forEach(receive);
    return () => {
      if (listener === next) listener = undefined;
    };
  };
}

/** Says ready to the host once, when the page has loaded. */
export function announceReady(message: { type: string; payload?: unknown }): void {
  if (document.readyState === 'complete') postToHost(message);
  else window.addEventListener('load', () => postToHost(message), { once: true });
}
