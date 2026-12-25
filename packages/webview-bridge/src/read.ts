/* Reading a payload whose shape is not certain: what is not as expected is left out. */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

export function list<T>(value: unknown, read: (entry: Record<string, unknown>) => T | undefined): T[] {
  return Array.isArray(value) ? value.filter(isRecord).map(read).filter((entry): entry is T => entry !== undefined) : [];
}
