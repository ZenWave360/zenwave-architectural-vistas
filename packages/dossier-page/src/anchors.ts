/**
 * The anchor of each heading, in the order of the document: the rule dsl-docs writes its links with (internal/Anchors.kt, the one of
 * GitHub for what it knows). Lowercase, what is not `a-z`, a digit, a space, `_` or `-` is dropped, accented letters too, spaces are `-`,
 * and a repeated anchor gets `-1`, `-2`, ... The text is the Markdown source of the heading, not what it looks like.
 */
export function slugs(headings: readonly string[]): string[] {
  const used = new Set<string>();
  const counts = new Map<string, number>();
  return headings.map((text) => {
    const base = text.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replace(/ /g, '-');
    let candidate = base;
    while (used.has(candidate)) {
      const next = (counts.get(base) ?? 0) + 1;
      counts.set(base, next);
      candidate = `${base}-${next}`;
    }
    used.add(candidate);
    return candidate;
  });
}
