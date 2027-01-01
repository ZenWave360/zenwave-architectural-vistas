/*
 * Host bridge bootstrap (spec:flows/dossier#dos-r25). This module must be the first import of main.tsx so that it is evaluated before
 * React. It is part of the entry chunk, so the page needs no inline script.
 *
 * Host to page: state, error, exportOptions. Page to host: ready, check, full, preset, order, addFiles, removeFile, openSource, openLink, compare, stopComparing, exportMenu,
 * export.
 * See the package README.
 */
import { announceReady, hostInbox, postToHost } from '@zenwave360/vistas-webview-bridge';
import { DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';
import { readError, readExportOptions, readState } from './read.ts';
import type { DossierItem, ExportFormat, ExportLinks, ExportOptions, StatePayload } from './types.ts';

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
/** `fragment` is a line, `L12`, or a heading. */
export const openSourceMessage = (path: string, fragment?: string) => ({ type: 'openSource', payload: { path, ...(fragment ? { fragment } : {}) } }) as const;
/** The user wants to see what changed since a version: the host asks which. */
export const compareMessage = () => ({ type: 'compare' }) as const;
export const stopComparingMessage = () => ({ type: 'stopComparing' }) as const;
/** An `http`, `https` or `mailto` link of the document. */
export const openLinkMessage = (href: string) => ({ type: 'openLink', payload: { href } }) as const;
/** What a link of the document asks of the host: one with a scheme is of the web, and the others are the path of a file, as Markdown writes it. */
export function linkMessage(href: string) {
  if (/^[a-z][\w+.-]*:/i.test(href)) return openLinkMessage(href);
  const decoded = (text: string) => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  const [path, ...fragment] = href.split('#');
  return openSourceMessage(decoded(path!), decoded(fragment.join('#')));
}
/** The user opened the menu of the exports: the host says what it can link to. */
export const exportMenuMessage = () => ({ type: 'exportMenu' }) as const;
export const exportMessage = (format: ExportFormat, content: string, links: ExportLinks) => ({ type: 'export', payload: { format, content, links } }) as const;

export interface HostListener {
  state(state: StatePayload): void;
  error(message: string): void;
  exportOptions(options: ExportOptions): void;
}

/** Gives the messages of the host to the page, the ones that came before it was ready first. */
export const listenToHost = hostInbox<HostListener>(
  (msg) => msg.type === 'state' || msg.type === 'error' || msg.type === 'exportOptions',
  (listener, msg) => {
    if (msg.type === 'state') {
      const state = readState(msg.payload);
      if (state) listener.state(state);
    }
    if (msg.type === 'error') listener.error(readError(msg.payload));
    if (msg.type === 'exportOptions') listener.exportOptions(readExportOptions(msg.payload));
  },
);

export { postToHost };

announceReady(readyMessage);
