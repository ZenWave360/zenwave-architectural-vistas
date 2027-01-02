/*
 * Host bridge bootstrap (spec:flows/navigation-map#nav-r12). This module must be the first import of main.tsx so that it is evaluated
 * before React. It is part of the entry chunk, so the page needs no inline script.
 *
 * Host to page: state, error. Page to host: ready, openSource, openDiagram, tourSlide, tourSettings. See the package README.
 */
import { announceReady, hostInbox, postToHost } from '@zenwave360/vistas-webview-bridge';
import { NAVIGATION_WEBVIEW_PROTOCOL, NAVIGATION_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';
import { readError, readState } from './read.ts';
import type { TourSettings } from './tour.ts';
import type { DiagramTarget, Place, StatePayload } from './types.ts';

export const readyMessage = {
  type: 'ready',
  payload: { protocol: NAVIGATION_WEBVIEW_PROTOCOL, protocolVersion: NAVIGATION_WEBVIEW_PROTOCOL_VERSION },
} as const;

export const openSourceMessage = ({ file, line, column }: Place) => ({ type: 'openSource', payload: { file, line, column } }) as const;

/** Only for a host that says that it can. */
export const openDiagramMessage = ({ file, kind, name }: DiagramTarget) => ({ type: 'openDiagram', payload: { file, kind, name } }) as const;

/** Where the person is in the tour, or null when it closes: an agent beside the page knows what they look at (spec:flows/spec-walkthrough#walk-r3). */
export const tourSlideMessage = (payload: { useCase: string; mode: string; slide: number; title: string; at?: string } | null) => ({ type: 'tourSlide', payload }) as const;

/** What the person chose, for the next tours: the page itself keeps nothing when it closes (spec:flows/spec-walkthrough#walk-r7). */
export const tourSettingsMessage = (payload: TourSettings) => ({ type: 'tourSettings', payload }) as const;

export interface HostListener {
  state(state: StatePayload): void;
  error(message: string): void;
}

/** Gives the messages of the host to the page, the ones that came before it was ready first. */
export const listenToHost = hostInbox<HostListener>(
  (msg) => msg.type === 'state' || msg.type === 'error',
  (listener, msg) => {
    if (msg.type === 'state') {
      const state = readState(msg.payload);
      if (state) listener.state(state);
    }
    if (msg.type === 'error') listener.error(readError(msg.payload));
  },
);

export { postToHost };

announceReady(readyMessage);
