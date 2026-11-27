import type { FlowHighlight } from '@zenwave360/vistas-eventflow/react';

export type { FlowHighlight };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

/** Reads the highlight of a host setHighlight message. Anything that is not an object, including null, clears it. */
export function readHighlight(value: unknown): FlowHighlight | null {
  if (!isRecord(value)) return null;
  const highlight: FlowHighlight = { nodeIds: readIds(value.nodeIds), edgeIds: readIds(value.edgeIds) };
  if (typeof value.label === 'string') highlight.label = value.label;
  return highlight;
}
