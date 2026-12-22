/**
 * EventFlow Visualizer - React Flow visualizer for FlowViewModel
 *
 * The component renders pre-computed flow positions and supports interactive
 * drag-based layout editing without performing automatic layout locally.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  applyNodeChanges,
  Background,
  Controls,
  Edge,
  MarkerType,
  Node,
  NodeChange,
  useReactFlow,
  useStore,
} from 'reactflow';
import 'reactflow/dist/style.css';
import './styles/eventflow.css';

import { CommandNode } from './components/CommandNode';
import { EventNode } from './components/EventNode';
import { PolicyNode } from './components/PolicyNode';
import { StartNode } from './components/StartNode';
import { EndNode } from './components/EndNode';
import { ReadModelNode } from './components/ReadModelNode';
import { LaneBands } from './components/LaneBands';
import { NoopNode } from './components/NoopNode';
import { getNodeTypeKey } from './nodeTypeKey';
import { OutcomeNode } from './components/OutcomeNode';
import { CausationEdge } from './components/CausationEdge';
import { DiagramDisplaySettings, humanizeLabel } from './labelFormatting';
import {
  highlightKey,
  markIds,
  resolveHighlight,
  unionBounds,
  viewportToReveal,
  type FlowHighlight,
  type Rect,
} from './highlight';
import { readPolicyDrawing } from './policyDrawing';
import {
  computeInitialViewport,
  FLOW_MAX_ZOOM,
  FLOW_MIN_ZOOM,
  type ViewportNode,
} from './initialViewport';

import {
  Dimensions,
  FlowBounds,
  FlowEdgeType,
  FlowNode,
  FlowLane,
  FlowNodeType,
  FlowViewModel,
  Point,
  SourceRef,
} from './types/FlowViewModel';

export interface EventFlowVisualizerProps {
  flowViewModel: FlowViewModel;
  /** A host should send something stable for one diagram, such as the document URI and the flow name. */
  diagramId?: string;
  theme?: 'light' | 'dark';
  editable?: boolean;
  displaySettings?: EventFlowDisplaySettings;
  highlightedNodeIds?: string[];
  /**
   * Trace highlight (FX-R13). The given nodes and edges are emphasised and everything else is dimmed. Layout, pan and
   * zoom are kept, except that the view moves to the highlighted nodes when they are off screen. Ids that are not in
   * the diagram are ignored, and a highlight with none that are is not shown. Null or undefined clears it.
   */
  highlight?: FlowHighlight | null;
  onNodeClick?: (nodeId: string, sourceRef?: SourceRef) => void;
  onSelectionChange?: (selectedNodes: string[], selectedEdges: string[]) => void;
  onFlowViewModelChange?: (updatedFlowViewModel: FlowViewModel) => void;
}

export interface EventFlowDisplaySettings extends DiagramDisplaySettings {}

interface EventFlowNodeData {
  label: string;
  endOutcomeLabels?: string[];
  sourceRef?: SourceRef;
  title?: string;
  startKind?: string | null;
  actor?: string | null;
  synthetic?: boolean;
  policyTitle?: string;
  policyKind?: 'actor' | 'timer';
  policyDetail?: string;
  policyLabelParts?: {
    when: string;
    condition: string;
    do: string;
    action: string;
  };
}

interface LegacyFlowNodeEndOutcome {
  endOutcomeLabels?: string[] | null;
}

const MIN_NODE_WIDTH = 180;
const MIN_NODE_HEIGHT = 112;
const OUTCOME_NODE_HEIGHT = 32;
const OUTCOME_NODE_MIN_WIDTH = 72;
const OUTCOME_NODE_MAX_WIDTH = 180;
const OUTCOME_NODE_MARGIN = 24;

type EventFlowReactNode = Node<EventFlowNodeData>;

interface SyntheticOutcomeRouting {
  nodes: EventFlowReactNode[];
  edges: Edge[];
  groupedEdgeIds: Set<string>;
}

function getRenderedDimensions(node: FlowNode): Dimensions {
  const baseWidth = node.dimensions?.width ?? MIN_NODE_WIDTH;
  const baseHeight = node.dimensions?.height ?? MIN_NODE_HEIGHT;

  return {
    width: Math.max(baseWidth, MIN_NODE_WIDTH),
    height: Math.max(baseHeight, MIN_NODE_HEIGHT),
  };
}

function getRenderedPosition(node: FlowNode, renderedDimensions: Dimensions): Point {
  const position = node.position ?? { x: 0, y: 0 };
  const originalDimensions = node.dimensions;

  if (!originalDimensions) {
    return position;
  }

  return {
    x: position.x - ((renderedDimensions.width - originalDimensions.width) / 2),
    y: position.y - ((renderedDimensions.height - originalDimensions.height) / 2),
  };
}

/** The inverse of getRenderedPosition: where the server has the node, given where it is drawn. */
function getServerPosition(node: FlowNode, drawn: Point): Point {
  if (!node.dimensions) {
    return { x: drawn.x, y: drawn.y };
  }
  const renderedDimensions = getRenderedDimensions(node);
  return {
    x: drawn.x + ((renderedDimensions.width - node.dimensions.width) / 2),
    y: drawn.y + ((renderedDimensions.height - node.dimensions.height) / 2),
  };
}

function getNodeType(nodeType: FlowNodeType): string {
  return getNodeTypeKey(nodeType);
}

function getEdgeMarkerColor(edgeType: FlowEdgeType): string {
  if (edgeType === FlowEdgeType.CALL) return '#2563eb';
  if (edgeType === FlowEdgeType.OUTCOME_HANDLER) return '#ea580c';
  if (edgeType === FlowEdgeType.ERROR) return '#dc2626';
  return '#64748b';
}

function getNodeTitle(system: string | null, service: string | null): string | undefined {
  const metadata = [system, service].filter(Boolean).join(' / ');
  return metadata || undefined;
}

function getPolicyLabelParts(label: string): EventFlowNodeData['policyLabelParts'] | undefined {
  const match = label.match(/^\s*(when)\s+(.+?)\s+(do)\s+(.+)\s*$/i);

  if (!match) {
    return undefined;
  }

  return {
    when: match[1].toLowerCase(),
    condition: match[2],
    do: match[3].toLowerCase(),
    action: match[4],
  };
}

function getNodeEndOutcome(node: FlowNode): string[] | null | undefined {
  return node.endOutcome ?? (node as FlowNode & LegacyFlowNodeEndOutcome).endOutcomeLabels;
}

function toEditableReactFlowNodes(
  flowViewModel: FlowViewModel,
  displaySettings?: EventFlowDisplaySettings,
  highlightedNodeIds?: Set<string>
): {
  nodes: EventFlowReactNode[];
  missingLayoutNodeIds: string[];
} {
  const missingLayoutNodeIds: string[] = [];
  const shouldHumanizeLabels = displaySettings?.humanizeLabels ?? true;

  const nodes = flowViewModel.nodes.flatMap((node) => {
    if (!node.position || !node.dimensions) {
      missingLayoutNodeIds.push(node.id);
      return [];
    }

    const renderedDimensions = getRenderedDimensions(node);

    // A noop label carries free text (`noop: <reason>`), so it is never humanized.
    const label = shouldHumanizeLabels && node.type !== FlowNodeType.NOOP ? humanizeLabel(node.label) : node.label;
    const endOutcomeLabels = getNodeEndOutcome(node)
      ?.filter((outcomeLabel) => outcomeLabel != null && outcomeLabel.trim().length > 0)
      .map((outcomeLabel) => shouldHumanizeLabels ? humanizeLabel(outcomeLabel) : outcomeLabel);

    const policyDrawing = node.type === FlowNodeType.POLICY ? readPolicyDrawing(node) : undefined;

    return [{
      id: node.id,
      type: getNodeType(node.type),
      position: getRenderedPosition(node, renderedDimensions),
      className: highlightedNodeIds?.has(node.id) ? 'eventflow-node-highlighted' : undefined,
      data: {
        label,
        endOutcomeLabels,
        sourceRef: node.sourceRef,
        title: getNodeTitle(node.system, node.service),
        startKind: node.type === FlowNodeType.START ? node.startKind : undefined,
        actor: node.type === FlowNodeType.START ? node.actor : undefined,
        policyLabelParts: node.type === FlowNodeType.POLICY && !policyDrawing?.title ? getPolicyLabelParts(label) : undefined,
        policyTitle: policyDrawing?.title,
        policyKind: policyDrawing?.kind,
        policyDetail: policyDrawing?.detail,
      },
      style: {
        width: renderedDimensions.width,
        height: renderedDimensions.height,
      },
    }];
  });

  return { nodes, missingLayoutNodeIds };
}

function getNodeDimensions(node: Node<EventFlowNodeData>, fallback?: Dimensions | null): Dimensions | null {
  const style = node.style as { width?: number | string; height?: number | string } | undefined;
  const width = typeof style?.width === 'number' ? style.width : fallback?.width ?? null;
  const height = typeof style?.height === 'number' ? style.height : fallback?.height ?? null;

  if (width === null || height === null) {
    return null;
  }

  return { width, height };
}

function getNodeCenter(node: EventFlowReactNode, fallback?: Dimensions | null): Point | null {
  const dimensions = getNodeDimensions(node, fallback);

  if (!dimensions) {
    return null;
  }

  return {
    x: node.position.x + (dimensions.width / 2),
    y: node.position.y + (dimensions.height / 2),
  };
}

function getOutcomeNodeWidth(label: string): number {
  return Math.min(Math.max((label.length * 7) + 24, OUTCOME_NODE_MIN_WIDTH), OUTCOME_NODE_MAX_WIDTH);
}

function buildEdge(
  id: string,
  source: string,
  target: string,
  edgeType: FlowEdgeType,
  label?: string,
  sourceRef?: SourceRef | null,
  toNoop = false
): Edge {
  return {
    id,
    source,
    target,
    type: 'causationEdge',
    label: label || undefined,
    data: {
      edgeType,
      sourceRef: sourceRef ?? undefined,
      toNoop: toNoop || undefined,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 18,
      height: 18,
      color: getEdgeMarkerColor(edgeType),
    },
  };
}

function buildSyntheticOutcomeRouting(
  flowViewModel: FlowViewModel,
  realNodes: EventFlowReactNode[],
  displaySettings?: EventFlowDisplaySettings
): SyntheticOutcomeRouting {
  const realNodeById = new Map(realNodes.map((node) => [node.id, node]));
  const flowNodeById = new Map(flowViewModel.nodes.map((node) => [node.id, node]));
  const shouldHumanizeLabels = displaySettings?.humanizeLabels ?? true;
  const groupedEdges = new Map<string, typeof flowViewModel.edges>();

  flowViewModel.edges.forEach((edge) => {
    const outcome = edge.outcome?.trim();

    if (!outcome) {
      return;
    }

    if (!realNodeById.has(edge.source) || !realNodeById.has(edge.target)) {
      return;
    }

    if (flowNodeById.get(edge.source)?.type !== FlowNodeType.COMMAND) {
      return;
    }

    const groupKey = `${edge.source}::${outcome}`;
    const existingEdges = groupedEdges.get(groupKey);

    if (existingEdges) {
      existingEdges.push(edge);
      return;
    }

    groupedEdges.set(groupKey, [edge]);
  });

  const syntheticNodes: EventFlowReactNode[] = [];
  const syntheticEdges: Edge[] = [];
  const groupedEdgeIds = new Set<string>();

  groupedEdges.forEach((edges, groupKey) => {
    if (edges.length < 2) {
      return;
    }

    const sourceNode = realNodeById.get(edges[0].source);

    if (!sourceNode) {
      return;
    }

    const sourceCenter = getNodeCenter(sourceNode, null);

    if (!sourceCenter) {
      return;
    }

    const targetNodes = edges
      .map((edge) => realNodeById.get(edge.target))
      .filter((node): node is EventFlowReactNode => Boolean(node));

    if (targetNodes.length < 2) {
      return;
    }

    const targetCenters = targetNodes
      .map((node) => getNodeCenter(node, null))
      .filter((point): point is Point => Boolean(point));

    if (targetCenters.length < 2) {
      return;
    }

    const outcome = edges[0].outcome!.trim();
    const label = shouldHumanizeLabels ? humanizeLabel(outcome) : outcome;
    const width = getOutcomeNodeWidth(label);
    const averageTargetCenterX = targetCenters.reduce((sum, point) => sum + point.x, 0) / targetCenters.length;
    const averageTargetCenterY = targetCenters.reduce((sum, point) => sum + point.y, 0) / targetCenters.length;
    const sourceDimensions = getNodeDimensions(sourceNode, null);
    const minTargetLeft = Math.min(...targetNodes.map((node) => node.position.x));
    const minX = sourceDimensions
      ? sourceNode.position.x + sourceDimensions.width + OUTCOME_NODE_MARGIN
      : sourceNode.position.x + OUTCOME_NODE_MARGIN;
    const maxX = minTargetLeft - width - OUTCOME_NODE_MARGIN;
    let x = ((sourceCenter.x + averageTargetCenterX) / 2) - (width / 2);

    if (maxX >= minX) {
      x = Math.min(Math.max(x, minX), maxX);
    }

    const syntheticNodeId = `synthetic:outcome:${groupKey}`;
    const syntheticNode: EventFlowReactNode = {
      id: syntheticNodeId,
      type: 'outcomeNode',
      position: {
        x,
        y: averageTargetCenterY - (OUTCOME_NODE_HEIGHT / 2),
      },
      draggable: false,
      selectable: false,
      connectable: false,
      data: {
        label,
        synthetic: true,
      },
      style: {
        width,
        height: OUTCOME_NODE_HEIGHT,
      },
    };

    syntheticNodes.push(syntheticNode);
    syntheticEdges.push(
      buildEdge(
        `${syntheticNodeId}:in`,
        edges[0].source,
        syntheticNodeId,
        edges[0].type,
        undefined,
        edges[0].sourceRef
      )
    );

    edges.forEach((edge) => {
      groupedEdgeIds.add(edge.id);
      syntheticEdges.push(
        buildEdge(
          `${syntheticNodeId}:${edge.id}`,
          syntheticNodeId,
          edge.target,
          edge.type,
          undefined,
          edge.sourceRef
        )
      );
    });
  });

  return {
    nodes: syntheticNodes,
    edges: syntheticEdges,
    groupedEdgeIds,
  };
}

function getFlowBounds(nodes: FlowNode[], fallback: FlowBounds | null): FlowBounds | null {
  const positionedNodes = nodes.filter((node) => node.position && node.dimensions);

  if (positionedNodes.length === 0) {
    return fallback;
  }

  const minX = Math.min(...positionedNodes.map((node) => node.position!.x));
  const minY = Math.min(...positionedNodes.map((node) => node.position!.y));
  const maxX = Math.max(...positionedNodes.map((node) => node.position!.x + node.dimensions!.width));
  const maxY = Math.max(...positionedNodes.map((node) => node.position!.y + node.dimensions!.height));

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function styleLength(value: string | number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function viewportNodeFromReactNode(node: EventFlowReactNode, start: boolean): ViewportNode | null {
  const style = node.style as { width?: number | string; height?: number | string } | undefined;
  const width = styleLength(style?.width);
  const height = styleLength(style?.height);

  if (width === 0 || height === 0) {
    return null;
  }

  return {
    x: node.position.x,
    y: node.position.y,
    width,
    height,
    start,
  };
}

/**
 * Rectangles the opening viewport fits. Real nodes stay in view-model order, so the first one marked
 * start is the first START the view model lists that has a position. Outcome chips are appended and
 * are not starts; they only extend the bounds.
 */
function toOpeningViewportNodes(
  reactNodes: readonly EventFlowReactNode[],
  syntheticNodes: readonly EventFlowReactNode[],
): ViewportNode[] {
  const viewportNodes: ViewportNode[] = [];

  for (const node of reactNodes) {
    const viewportNode = viewportNodeFromReactNode(node, node.type === 'startNode');
    if (viewportNode) {
      viewportNodes.push(viewportNode);
    }
  }

  for (const node of syntheticNodes) {
    const viewportNode = viewportNodeFromReactNode(node, false);
    if (viewportNode) {
      viewportNodes.push(viewportNode);
    }
  }

  return viewportNodes;
}

/**
 * Frames the opening viewport once, the first time the pane's own width and height are both positive.
 * React Flow's store reports 500 for a zero width or height, so a hidden pane must not count as framed.
 * The canvas remounts when `diagramId` changes. Adding, removing or reordering nodes does not.
 */
function OpeningViewport({ nodes, onFramed }: { nodes: readonly ViewportNode[]; onFramed?: () => void }) {
  const { setViewport } = useReactFlow();
  const domNode = useStore((state) => state.domNode);
  const zoomReady = useStore((state) => state.d3Zoom != null && state.d3Selection != null);
  const framed = useRef(false);
  const [paneSize, setPaneSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!domNode) {
      return;
    }

    const readSize = () => {
      if (framed.current) {
        return;
      }

      const width = domNode.clientWidth;
      const height = domNode.clientHeight;
      setPaneSize((current) => (
        current.width === width && current.height === height ? current : { width, height }
      ));
    };

    readSize();
    const observer = new ResizeObserver(readSize);
    observer.observe(domNode);
    return () => observer.disconnect();
  }, [domNode]);

  useEffect(() => {
    if (framed.current || !zoomReady || paneSize.width <= 0 || paneSize.height <= 0) {
      return;
    }

    const viewport = computeInitialViewport({
      nodes,
      viewportWidth: paneSize.width,
      viewportHeight: paneSize.height,
      minZoom: FLOW_MIN_ZOOM,
      maxZoom: FLOW_MAX_ZOOM,
    });

    if (!viewport) {
      return;
    }

    setViewport(viewport);
    framed.current = true;
    onFramed?.();
  }, [nodes, onFramed, paneSize.height, paneSize.width, setViewport, zoomReady]);

  return null;
}

/** Moves the view to the highlighted nodes when they are not fully on screen. Runs when the highlighted ids change. */
function HighlightViewport({ bounds, highlightId, ready }: { bounds: Rect | null; highlightId: string; ready: boolean }) {
  const { getViewport, setViewport } = useReactFlow();
  const domNode = useStore((state) => state.domNode);
  const shown = useRef('');
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  useEffect(() => {
    if (!ready || !domNode || shown.current === highlightId) return;
    shown.current = highlightId;
    const target = boundsRef.current;
    if (!target) return;
    const next = viewportToReveal(
      target,
      getViewport(),
      { width: domNode.clientWidth, height: domNode.clientHeight },
      FLOW_MIN_ZOOM
    );
    if (next) setViewport(next);
  }, [domNode, getViewport, highlightId, ready, setViewport]);

  return null;
}

function joinClasses(...classes: Array<string | undefined>): string | undefined {
  const joined = classes.filter(Boolean).join(' ');
  return joined.length > 0 ? joined : undefined;
}

// Only the highlighted elements are copied. The rest are dimmed by the container's eventflow-trace-active class.
const markNode = (node: EventFlowReactNode): EventFlowReactNode => ({ ...node, className: joinClasses(node.className, 'eventflow-trace-highlighted') });
const markEdge = (edge: Edge): Edge => ({
  ...edge,
  className: joinClasses(edge.className, 'eventflow-trace-edge-highlighted'),
  data: { ...edge.data, emphasis: 'highlighted' },
});

function mergeEditableNodesIntoFlowViewModel(
  flowViewModel: FlowViewModel,
  reactFlowNodes: Node<EventFlowNodeData>[]
): FlowViewModel {
  const editableNodesById = new Map(reactFlowNodes.map((node) => [node.id, node]));

  const nodes = flowViewModel.nodes.map<FlowNode>((node) => {
    const editableNode = editableNodesById.get(node.id);

    if (!editableNode) {
      return node;
    }

    return {
      ...node,
      position: getServerPosition(node, editableNode.position),
      dimensions: node.dimensions ?? getNodeDimensions(editableNode, node.dimensions),
    };
  });

  return {
    ...flowViewModel,
    nodes,
    bounds: getFlowBounds(nodes, flowViewModel.bounds),
  };
}

/** The lane each node is drawn in, found by the centre of its server position. */
function laneOfNodes(flowViewModel: FlowViewModel): Map<string, string> {
  const result = new Map<string, string>();
  for (const node of flowViewModel.nodes) {
    if (!node.position || !node.dimensions) continue;
    const cx = node.position.x + node.dimensions.width / 2;
    const cy = node.position.y + node.dimensions.height / 2;
    const lane = (flowViewModel.lanes ?? []).find(
      (l) => cx >= l.x && cx <= l.x + l.width && cy >= l.y && cy <= l.y + l.height
    );
    if (lane) result.set(node.id, lane.id);
  }
  return result;
}

/** The empty space the server left under a lane, so a re-stacked set of lanes keeps its spacing. */
function laneGapAfter(sortedLanes: readonly FlowLane[], laneId: string): number {
  const index = sortedLanes.findIndex((lane) => lane.id === laneId);
  const next = sortedLanes[index + 1];
  return next ? Math.max(0, next.y - (sortedLanes[index].y + sortedLanes[index].height)) : 0;
}

function EventFlowCanvas({
  flowViewModel,
  theme = 'light',
  editable = true,
  displaySettings,
  highlightedNodeIds,
  highlight,
  onNodeClick,
  onSelectionChange,
  onFlowViewModelChange,
}: EventFlowVisualizerProps) {
  const [opened, setOpened] = useState(false);
  const onFramed = useCallback(() => setOpened(true), []);
  const nodeTypes = useMemo(() => ({
    startNode: StartNode,
    commandNode: CommandNode,
    eventNode: EventNode,
    policyNode: PolicyNode,
    endNode: EndNode,
    readModelNode: ReadModelNode,
    noopNode: NoopNode,
    outcomeNode: OutcomeNode,
  }), []);

  const edgeTypes = useMemo(() => ({
    causationEdge: CausationEdge,
  }), []);

  const highlightedNodeIdSet = useMemo(
    () => new Set(highlightedNodeIds ?? []),
    [highlightedNodeIds]
  );

  const initialNodeState = useMemo(
    () => toEditableReactFlowNodes(flowViewModel, displaySettings, highlightedNodeIdSet),
    [displaySettings, flowViewModel, highlightedNodeIdSet]
  );
  const openingNodes = useMemo(() => {
    const synthetic = buildSyntheticOutcomeRouting(flowViewModel, initialNodeState.nodes, displaySettings);
    return [
      ...toOpeningViewportNodes(initialNodeState.nodes, synthetic.nodes),
      ...(flowViewModel.lanes ?? []).map((lane) => ({ ...lane, start: false })),
    ];
  }, [displaySettings, flowViewModel, initialNodeState.nodes]);
  const [nodes, setNodes] = useState<EventFlowReactNode[]>(initialNodeState.nodes);
  const latestFlowViewModelRef = useRef(flowViewModel);

  // Moving a lane moves the nodes inside it, and a node cannot be dragged out of its lane.
  const [laneOffsets, setLaneOffsets] = useState<Record<string, number>>({});
  const laneOffsetsRef = useRef(laneOffsets);
  laneOffsetsRef.current = laneOffsets;
  const laneOfNode = useMemo(() => laneOfNodes(flowViewModel), [flowViewModel]);
  const movedLanes = useMemo(
    () => (flowViewModel.lanes ?? []).map((lane) => ({ ...lane, y: lane.y + (laneOffsets[lane.id] ?? 0) })),
    [flowViewModel.lanes, laneOffsets]
  );


  useEffect(() => {
    latestFlowViewModelRef.current = flowViewModel;
    setNodes(initialNodeState.nodes);

    if (initialNodeState.missingLayoutNodeIds.length > 0 && import.meta.env.DEV) {
      console.warn(
        '[EventFlowVisualizer] Skipping nodes without layout information:',
        initialNodeState.missingLayoutNodeIds
      );
    }
  }, [flowViewModel, initialNodeState]);

  const syntheticOutcomeRouting = useMemo(
    () => buildSyntheticOutcomeRouting(flowViewModel, nodes, displaySettings),
    [displaySettings, flowViewModel, nodes]
  );

  const renderNodes = useMemo(() => {
    const lanesById = new Map(movedLanes.map((lane) => [lane.id, lane]));
    const confined = nodes.map((node) => {
      const lane = lanesById.get(laneOfNode.get(node.id) ?? '');
      return lane
        ? { ...node, extent: [[lane.x, lane.y], [lane.x + lane.width, lane.y + lane.height]] as [[number, number], [number, number]] }
        : node;
    });
    return [...confined, ...syntheticOutcomeRouting.nodes];
  }, [laneOfNode, movedLanes, nodes, syntheticOutcomeRouting.nodes]);

  const edgeList = useMemo<Edge[]>(() => {
    const visibleNodeIds = new Set(renderNodes.map((node) => node.id));
    const danglingEdgeIds: string[] = [];

    const flowNodeTypeById = new Map(flowViewModel.nodes.map((node) => [node.id, node.type]));
    const visibleEdges = flowViewModel.edges.flatMap((edge) => {
      if (syntheticOutcomeRouting.groupedEdgeIds.has(edge.id)) {
        return [];
      }

      if (!visibleNodeIds.has(edge.source) || !visibleNodeIds.has(edge.target)) {
        danglingEdgeIds.push(edge.id);
        return [];
      }

      const outcomeLabel = edge.outcome?.trim();

      return [buildEdge(
        edge.id,
        edge.source,
        edge.target,
        edge.type,
        outcomeLabel || edge.label || undefined,
        edge.sourceRef,
        flowNodeTypeById.get(edge.target) === FlowNodeType.NOOP
      )];
    });

    if (danglingEdgeIds.length > 0 && import.meta.env.DEV) {
      console.warn(
        '[EventFlowVisualizer] Skipping dangling edges whose source or target node is missing:',
        danglingEdgeIds
      );
    }

    return [...visibleEdges, ...syntheticOutcomeRouting.edges];
  }, [flowViewModel.edges, renderNodes, syntheticOutcomeRouting.edges, syntheticOutcomeRouting.groupedEdgeIds]);

  const resolvedHighlight = useMemo(
    () => resolveHighlight(highlight, renderNodes.map((node) => node.id), edgeList),
    [highlight, renderNodes, edgeList]
  );
  const shownNodes = useMemo(
    () => (resolvedHighlight ? markIds(renderNodes, resolvedHighlight.nodes, markNode) : renderNodes),
    [renderNodes, resolvedHighlight]
  );
  const edges = useMemo(
    () => (resolvedHighlight ? markIds(edgeList, resolvedHighlight.edges, markEdge) : edgeList),
    [edgeList, resolvedHighlight]
  );
  // The nodes to bring into view: the highlighted ones, and the ends of highlighted edges.
  const highlightBounds = useMemo(() => {
    if (!resolvedHighlight) return null;
    const wanted = new Set(resolvedHighlight.nodes);
    for (const edge of edgeList) {
      if (resolvedHighlight.edges.has(edge.id)) {
        wanted.add(edge.source);
        wanted.add(edge.target);
      }
    }
    const rects = renderNodes.flatMap((node): Rect[] => {
      const dimensions = getNodeDimensions(node, null);
      return wanted.has(node.id) && dimensions ? [{ ...node.position, ...dimensions }] : [];
    });
    return unionBounds(rects);
  }, [edgeList, renderNodes, resolvedHighlight]);
  const highlightId = resolvedHighlight ? highlightKey(highlight) : '';

  const emitUpdatedFlowViewModel = useCallback((nextNodes: Node<EventFlowNodeData>[]) => {
    if (!onFlowViewModelChange) {
      return;
    }

    onFlowViewModelChange(
      mergeEditableNodesIntoFlowViewModel(latestFlowViewModelRef.current, nextNodes)
    );
  }, [onFlowViewModelChange]);

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((currentNodes) => {
      const nextNodes = applyNodeChanges(changes, currentNodes);
      return nextNodes;
    });
  }, []);

  // With lanes the layout is always automatic and positions are never saved (EF-R24): the nodes move on the
  // canvas only, to follow the arrows, and a new layout puts them back.
  const hasLanes = !!flowViewModel.lanes?.length;

  const handleNodeDragStop = useCallback((
    _event: React.MouseEvent,
    _node: EventFlowReactNode,
    nextNodes: EventFlowReactNode[]
  ) => {
    if (hasLanes) return;
    emitUpdatedFlowViewModel(nextNodes);
  }, [emitUpdatedFlowViewModel, hasLanes]);

  useEffect(() => {
    setLaneOffsets({});
  }, [flowViewModel]);

  const shiftLanes = useCallback((deltas: Record<string, number>) => {
    setLaneOffsets((current) => {
      const next = { ...current };
      for (const [laneId, delta] of Object.entries(deltas)) next[laneId] = (next[laneId] ?? 0) + delta;
      return next;
    });
    setNodes((currentNodes) => currentNodes.map((node) => {
      const delta = deltas[laneOfNode.get(node.id) ?? ''];
      return delta ? { ...node, position: { x: node.position.x, y: node.position.y + delta } } : node;
    }));
  }, [laneOfNode]);

  const handleMoveLane = useCallback((laneId: string, deltaY: number) => {
    shiftLanes({ [laneId]: deltaY });
  }, [shiftLanes]);

  // On release the lanes go back to a stack, in the order of where they were left, with their nodes.
  const handleMoveLaneEnd = useCallback(() => {
    const original = [...(flowViewModel.lanes ?? [])].sort((a, b) => a.y - b.y);
    if (original.length < 2) return;
    const current = original.map((lane) => ({ lane, y: lane.y + (laneOffsetsRef.current[lane.id] ?? 0) }));
    const reordered = [...current].sort((a, b) => (a.y + a.lane.height / 2) - (b.y + b.lane.height / 2));
    let nextY = original[0].y;
    const deltas: Record<string, number> = {};
    reordered.forEach(({ lane, y }, index) => {
      const gap = index === 0 ? 0 : laneGapAfter(original, reordered[index - 1].lane.id);
      if (index > 0) nextY += gap;
      deltas[lane.id] = nextY - y;
      nextY += lane.height;
    });
    shiftLanes(deltas);
  }, [flowViewModel.lanes, shiftLanes]);

  const handleNodeClick = useCallback((_event: React.MouseEvent, node: EventFlowReactNode) => {
    if (onNodeClick && !node.data.synthetic && node.data.sourceRef) {
      onNodeClick(node.id, node.data.sourceRef);
    }
  }, [onNodeClick]);

  const handleSelectionChange = useCallback(({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) => {
    if (onSelectionChange) {
      onSelectionChange(
        nodes.map((node) => node.id),
        edges.map((edge) => edge.id)
      );
    }
  }, [onSelectionChange]);

  return (
    <div className={`eventflow-visualizer theme-${theme}${resolvedHighlight ? ' eventflow-trace-active' : ''}`} style={{ width: '100%', height: '100%' }}>
      <ReactFlow
        nodes={shownNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        proOptions={{ hideAttribution: true }}
        onNodesChange={handleNodesChange}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={handleNodeClick}
        onSelectionChange={handleSelectionChange}
        minZoom={FLOW_MIN_ZOOM}
        maxZoom={FLOW_MAX_ZOOM}
        nodesDraggable={editable}
        nodesConnectable={false}
        elementsSelectable
      >
        {hasLanes && <LaneBands lanes={movedLanes} onMoveLane={editable ? handleMoveLane : undefined} onMoveLaneEnd={handleMoveLaneEnd} />}
        <OpeningViewport nodes={openingNodes} onFramed={onFramed} />
        <HighlightViewport bounds={highlightBounds} highlightId={highlightId} ready={opened} />
        <Background gap={24} color={theme === 'dark' ? '#334155' : '#e2e8f0'} />
        <Controls />
      </ReactFlow>
    </div>
  );
}

/** Remounts the canvas when `diagramId` changes so the opening frame runs again. With no id, one mount frames once. */
export function EventFlowVisualizer(props: EventFlowVisualizerProps) {
  const frameKey = props.diagramId === undefined ? 'open' : `id:${props.diagramId}`;
  return <EventFlowCanvas key={frameKey} {...props} />;
}

export default EventFlowVisualizer;
