/*
 * Host bridge bootstrap. This module must be the first import of main.tsx so that it is evaluated before React
 * and the visualizers. It is part of the entry chunk, so the page needs no inline script and works under a
 * content security policy that only allows scripts from the page's own location.
 */
import type { LanesMode, DiagramDisplaySettings, FlowViewModel, ServiceViewModel } from '@zenwave360/vistas-eventflow/react';
import { readHighlight, type FlowHighlight } from './highlight';
import { readVariantMarks, type VariantMarks } from './variantTree';
import { EVENTFLOW_WEBVIEW_PROTOCOL, EVENTFLOW_WEBVIEW_PROTOCOL_VERSION } from './protocol';

export type ViewMode = 'flow' | 'services';
export type { LanesMode, FlowHighlight };

/** Ignore malformed settings rather than letting unrelated host traffic change the controls. */
export function readDisplaySettings(value: unknown): DiagramDisplaySettings {
  if (!isRecord(value)) return {};
  return {
    ...(typeof value.humanizeLabels === 'boolean' ? { humanizeLabels: value.humanizeLabels } : {}),
    ...(value.lanes === 'none' || value.lanes === 'systems' || value.lanes === 'services' ? { lanes: value.lanes } : {}),
  };
}

/** Only a boolean counts: anything else, including absence, leaves lanes offered (older hosts never send it). */
export function readLanesSupported(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** One variant of a flow, as zenwave/eventFlowViews lists it. */
export interface FlowVariant {
  id: string;
  title: string;
  /** The end outcome, and the start followed by the choices taken. Absent from an older server. */
  outcome?: string;
  steps?: string[];
}

/**
 * A line of the variant tree (EF-R25). steps are those the line adds to its parent. A leaf's id is its variant's id;
 * the id of a line with children stands for every variant under it, and count says how many.
 */
export interface FlowVariantNode {
  id: string;
  steps: string[];
  /** The full title of the path down to this line, as a variant's title is written. */
  title: string;
  count: number;
  children: FlowVariantNode[];
}

/** The variants that end in one outcome, as a prefix tree. Groups come in the order of the flow's `end`. */
export interface FlowVariantGroup {
  outcome: string;
  nodes: FlowVariantNode[];
}

/** What the host did with the positions saved for this flow, as the server reported it. */
export interface SavedPositions {
  exists: boolean;
  applied: boolean;
  /** Ids of the nodes of the flow that the saved positions do not cover. Only meaningful when exists is true and applied is false. */
  missing?: string[];
}

export interface RenderBundle {
  flowGraph?: FlowViewModel | null;
  serviceGraph?: ServiceViewModel | null;
  viewMode?: ViewMode;
  displaySettings?: DiagramDisplaySettings;
  /** False when the server does not offer lanes. Omitted when the host did not send a boolean; the page then treats it as true. */
  lanesSupported?: boolean;
  /**
   * A host should send something stable for one diagram, such as the document URI and the flow name.
   * diagramId belongs to the diagrams in the same renderBundle; a bundle with a graph and no diagramId has no identity.
   * A bundle that changes only viewMode or display settings leaves the identity alone.
   * A variant bundle keeps this id. The page frames the flow on it together with the shown variant.
   */
  diagramId?: string;
  /**
   * Variants of this flow. Omit to leave the current list. An empty list means the flow has none.
   * The page shows them in this order and does not invent, reorder or rename any.
   */
  variants?: FlowVariant[];
  /**
   * The variants grouped by outcome as a prefix tree (EF-R25). Omit to leave the current tree. Without a tree the
   * dropdown is the flat list of variants. Any id in it can be the variant of a bundle and be sent back as the user's choice.
   */
  variantTree?: FlowVariantGroup[];
  /**
   * The variant whose graph this bundle carries, or null for the full diagram. Omit to leave the current selection.
   * The page does not swap graphs for this field: flowGraph is the graph to show, already laid out by the server.
   */
  variant?: string | null;
  /** Omit to leave the current value. The toolbar page notes a saved layout that did not match. */
  savedPositions?: SavedPositions;
}

export interface BridgeMessage {
  type: string;
  payload?: RenderBundle & {
    nodeId?: string | null;
    /** setHighlight: the nodes and edges to emphasise, or null to clear. */
    highlight?: unknown;
    /** setVariantMarks: the findings of each failing variant by variant id, or null to clear. */
    marks?: unknown;
    /** savePositionsFailed: why the host could not write the positions. */
    message?: string;
  };
}

interface HostChannel {
  postMessage(message: unknown): void;
}

declare global {
  interface Window {
    __eventFlowPendingMessages?: BridgeMessage[];
    renderBundle?: (bundle: RenderBundle) => void;
    setViewMode?: (viewMode: ViewMode) => void;
    setDisplaySettings?: (displaySettings: DiagramDisplaySettings) => void;
    highlightNode?: (nodeId: string | null) => void;
    setHighlight?: (highlight: FlowHighlight | null) => void;
    setVariantMarks?: (marks: VariantMarks | null) => void;
    savePositionsFailed?: (message: string) => void;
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
    protocol: EVENTFLOW_WEBVIEW_PROTOCOL,
    protocolVersion: EVENTFLOW_WEBVIEW_PROTOCOL_VERSION,
  },
} as const;

/** Page to host, sent by a page with a view selector when the user changes the view. Never sent for a host request. */
export function viewModeChangedMessage(viewMode: ViewMode) {
  return { type: 'viewModeChanged', payload: { viewMode } } as const;
}

/**
 * Page to host, sent by a page with a variant dropdown when the user chooses a variant or the full diagram.
 * variant null is the full diagram. Never sent for a host renderBundle.
 */
export function variantChangedMessage(variantId: string | null) {
  return { type: 'variantChanged', payload: { variant: variantId } } as const;
}

/**
 * Page to host, sent by a page with a Humanize labels toggle when the user flips it. Never sent for a host
 * setDisplaySettings or renderBundle.
 */
export function labelsChangedMessage(humanize: boolean) {
  return { type: 'labelsChanged', payload: { humanize } } as const;
}

/** User choice only. The host returns the server's layout in renderBundle. Protocol v1 addition. */
export function lanesChangedMessage(lanes: LanesMode) {
  return { type: 'lanesChanged', payload: { lanes } } as const;
}

/** Node id to whole-number position, for every node of the full diagram as shown. */
export type NodePositions = Record<string, { x: number; y: number }>;

/**
 * Page to host, sent by a page with a Save positions control. The host writes all of them or none (EF-R14).
 * Never sent for a variant, and never by the minimal page.
 */
export function savePositionsMessage(positions: NodePositions) {
  return { type: 'savePositions', payload: { positions } } as const;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readVariants(value: unknown): FlowVariant[] {
  if (!Array.isArray(value)) return [];
  const variants: FlowVariant[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const id = entry.id;
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    const title = entry.title;
    const variant: FlowVariant = { id, title: typeof title === 'string' && title.length > 0 ? title : id };
    if (typeof entry.outcome === 'string') variant.outcome = entry.outcome;
    if (Array.isArray(entry.steps)) variant.steps = entry.steps.filter((step): step is string => typeof step === 'string');
    variants.push(variant);
  }
  return variants;
}

function readNode(value: unknown): FlowVariantNode | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0 || !Array.isArray(value.steps)) return undefined;
  const steps = value.steps.filter((step): step is string => typeof step === 'string');
  const children = Array.isArray(value.children) ? value.children.map(readNode).filter((node): node is FlowVariantNode => node !== undefined) : [];
  const title = typeof value.title === 'string' && value.title.length > 0 ? value.title : steps.join(' → ');
  return { id: value.id, steps, title, count: typeof value.count === 'number' ? value.count : 1, children };
}

function readVariantTree(value: unknown): FlowVariantGroup[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((group): FlowVariantGroup[] => {
    if (!isRecord(group) || typeof group.outcome !== 'string' || !Array.isArray(group.nodes)) return [];
    const nodes = group.nodes.map(readNode).filter((node): node is FlowVariantNode => node !== undefined);
    return nodes.length > 0 ? [{ outcome: group.outcome, nodes }] : [];
  });
}

function readSavedPositions(value: unknown): SavedPositions | undefined {
  if (!isRecord(value) || typeof value.exists !== 'boolean') return undefined;
  const saved: SavedPositions = { exists: value.exists, applied: value.applied === true };
  if (Array.isArray(value.missing)) {
    saved.missing = value.missing.filter((id): id is string => typeof id === 'string');
  }
  return saved;
}

/** A non-empty string is a variant id. Anything else the host sent, including null, is the full diagram. */
function readVariant(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Normalizes a host renderBundle payload. A missing graph becomes null, as it does today.
 * variants and variant are omitted from the result when the host did not send them.
 */
export function readRenderBundle(payload: unknown): RenderBundle {
  const record = isRecord(payload) ? payload : {};
  const bundle: RenderBundle = {
    flowGraph: (record.flowGraph ?? null) as FlowViewModel | null,
    serviceGraph: (record.serviceGraph ?? null) as ServiceViewModel | null,
    viewMode: record.viewMode as ViewMode | undefined,
    displaySettings: record.displaySettings === undefined ? undefined : readDisplaySettings(record.displaySettings),
    diagramId: typeof record.diagramId === 'string' ? record.diagramId : undefined,
  };
  if (Object.prototype.hasOwnProperty.call(record, 'variants')) {
    bundle.variants = readVariants(record.variants);
  }
  if (Object.prototype.hasOwnProperty.call(record, 'variantTree')) {
    bundle.variantTree = readVariantTree(record.variantTree);
  }
  if (Object.prototype.hasOwnProperty.call(record, 'variant')) {
    bundle.variant = readVariant(record.variant);
  }
  const lanesSupported = readLanesSupported(record.lanesSupported);
  if (lanesSupported !== undefined) {
    bundle.lanesSupported = lanesSupported;
  }
  const savedPositions = readSavedPositions(record.savedPositions);
  if (savedPositions) {
    bundle.savedPositions = savedPositions;
  }
  return bundle;
}

window.__eventFlowPendingMessages = window.__eventFlowPendingMessages ?? [];

window.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as BridgeMessage | null | undefined;

  if (!msg || typeof msg.type !== 'string') {
    return;
  }

  const pending = window.__eventFlowPendingMessages ?? (window.__eventFlowPendingMessages = []);

  if (msg.type === 'renderBundle') {
    if (typeof window.renderBundle === 'function') {
      window.renderBundle(readRenderBundle(msg.payload));
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'setViewMode') {
    if (typeof window.setViewMode === 'function') {
      window.setViewMode(msg.payload?.viewMode as ViewMode);
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'setDisplaySettings') {
    if (typeof window.setDisplaySettings === 'function') {
      window.setDisplaySettings((msg.payload?.displaySettings ?? {}));
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'highlightNode') {
    if (typeof window.highlightNode === 'function') {
      window.highlightNode(msg.payload?.nodeId ?? null);
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'setHighlight') {
    if (typeof window.setHighlight === 'function') {
      window.setHighlight(readHighlight(msg.payload?.highlight));
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'setVariantMarks') {
    if (typeof window.setVariantMarks === 'function') {
      window.setVariantMarks(readVariantMarks(msg.payload?.marks));
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'savePositionsFailed') {
    if (typeof window.savePositionsFailed === 'function') {
      window.savePositionsFailed(typeof msg.payload?.message === 'string' ? msg.payload.message : '');
    } else {
      pending.push(msg);
    }
  }

  if (msg.type === 'renderGraph') {
    const graphPayload = msg.payload as { graph?: FlowViewModel | null } | undefined;
    pending.push({
      type: 'renderBundle',
      payload: {
        flowGraph: graphPayload?.graph ?? null,
        viewMode: 'flow',
      },
    });
  }
});

/**
 * Returns the channel the readiness signal is sent on, in order of preference:
 * 1. a channel the host injected as window.__zenwaveHost;
 * 2. the VS Code webview API, acquired once and cached on window.__zenwaveVsCodeApi;
 * 3. the parent frame, when the page is embedded in one.
 * A top-level page without a host channel (for example IntelliJ JCEF) has nobody to address and gets undefined.
 */
export function resolveHostChannel(): HostChannel | undefined {
  const host = window.__zenwaveHost;
  if (host && typeof host.postMessage === 'function') {
    return host;
  }

  if (window.__zenwaveVsCodeApi && typeof window.__zenwaveVsCodeApi.postMessage === 'function') {
    return window.__zenwaveVsCodeApi;
  }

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
