/*
 * Host bridge bootstrap (spec:flows/dossier#dos-r42). This module must be the first import of main.tsx so that it is evaluated before
 * React. It is part of the entry chunk, so the page needs no inline script.
 *
 * Host to page: state, error, exportOptions, designDocument. Page to host: ready, openSource, openLink, compare, stopComparing, exportMenu,
 * designDocument, export. See the package README.
 */
import { announceReady, hostInbox, postToHost } from '@zenwave360/vistas-webview-bridge';
import { DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';
import { readDesignDocument, readError, readExportOptions, readState } from './read.ts';
import type { DesignElement, ExportDesign, ExportFormat, ExportLinks, ExportOptions, StatePayload } from './types.ts';

export const readyMessage = {
  type: 'ready',
  payload: { protocol: DOSSIER_WEBVIEW_PROTOCOL, protocolVersion: DOSSIER_WEBVIEW_PROTOCOL_VERSION },
} as const;

/** `fragment` is a line, `L12`, or a heading. With an `element` the host shows its diagram, and the file when it cannot. */
export const openSourceMessage = (path: string, fragment?: string, element?: DesignElement) =>
  ({ type: 'openSource', payload: { path, ...(fragment ? { fragment } : {}), ...(element ? { element } : {}) } }) as const;
/** The user wants to see what changed since a version: the host asks which. */
export const compareMessage = () => ({ type: 'compare' }) as const;
export const stopComparingMessage = () => ({ type: 'stopComparing' }) as const;
/** An `http`, `https` or `mailto` link of the document. */
export const openLinkMessage = (href: string) => ({ type: 'openLink', payload: { href } }) as const;

/** What the title of a link says, when it is one to an element of the design. */
export function elementOf(title: string | null): DesignElement | undefined {
  const [, kind, name] = /^(Command|Aggregate|Entity|Event|Flow) (\S+)$/.exec(title ?? '') ?? [];
  return kind ? { kind: kind as DesignElement['kind'], name: name! } : undefined;
}

/**
 * What a link of the document asks of the host: one to an element is of its file, wherever it is; another one with a scheme is of the web, and
 * the rest are the path of a file, as Markdown writes it.
 */
export function linkMessage(href: string, title: string | null = null) {
  const element = elementOf(title);
  const isAddress = /^[a-z][\w+.-]*:/i.test(href);
  if (isAddress && !element) return openLinkMessage(href);
  const decoded = (text: string) => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  const [path, ...fragment] = href.split('#');
  return openSourceMessage(isAddress ? path! : decoded(path!), decoded(fragment.join('#')), element);
}
/** The user opened the menu of the exports: the host says what it can link to. */
export const exportMenuMessage = () => ({ type: 'exportMenu' }) as const;
/** The page needs the document with an annex, to export it: the host answers with the same message, and the same `request`. */
export const designDocumentMessage = (request: number, design: ExportDesign) => ({ type: 'designDocument', payload: { request, design } }) as const;
export const exportMessage = (format: ExportFormat, content: string, links: ExportLinks) => ({ type: 'export', payload: { format, content, links } }) as const;

export interface HostListener {
  state(state: StatePayload): void;
  error(message: string): void;
  exportOptions(options: ExportOptions): void;
  designDocument(request: number, content: string): void;
}

/** Gives the messages of the host to the page, the ones that came before it was ready first. */
export const listenToHost = hostInbox<HostListener>(
  (msg) => msg.type === 'state' || msg.type === 'error' || msg.type === 'exportOptions' || msg.type === 'designDocument',
  (listener, msg) => {
    if (msg.type === 'state') {
      const state = readState(msg.payload);
      if (state) listener.state(state);
    }
    if (msg.type === 'error') listener.error(readError(msg.payload));
    if (msg.type === 'exportOptions') listener.exportOptions(readExportOptions(msg.payload));
    if (msg.type === 'designDocument') {
      const answer = readDesignDocument(msg.payload);
      if (answer) listener.designDocument(answer.request, answer.content);
    }
  },
);

export { postToHost };

announceReady(readyMessage);
