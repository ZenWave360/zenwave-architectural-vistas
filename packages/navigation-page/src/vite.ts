import type { Plugin } from 'vite';
import { protocolFiles } from '@zenwave360/vistas-webview-bridge/vite';
import { NAVIGATION_WEBVIEW_PROTOCOL, NAVIGATION_WEBVIEW_PROTOCOL_VERSION } from './protocol.ts';

export const navigationWebview = (): Plugin => protocolFiles(NAVIGATION_WEBVIEW_PROTOCOL, NAVIGATION_WEBVIEW_PROTOCOL_VERSION);
