import type { Plugin } from 'vite';
import { mermaidAsset } from '@zenwave360/vistas-dossier-page/vite';
import { protocolFiles } from '@zenwave360/vistas-webview-bridge/vite';
import { NAVIGATION_WEBVIEW_PROTOCOL, NAVIGATION_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';

/** The protocol files of the page, and the Mermaid of the dossier, which is loaded by the first diagram. */
export const navigationWebview = (): Plugin[] => [protocolFiles(NAVIGATION_WEBVIEW_PROTOCOL, NAVIGATION_WEBVIEW_PROTOCOL_VERSION), mermaidAsset()];
