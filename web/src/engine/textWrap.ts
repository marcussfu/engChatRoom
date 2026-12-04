/** Greedy word wrap to `maxWidth` (in whatever unit `measure` returns),
 * capped at `maxLines` — when text is cut, the last line gets an ellipsis.
 * Used for the AI partner's speech bubble; the owner's chat panel always has
 * the full line, so the bubble only needs the gist. A single word wider than
 * `maxWidth` gets a line to itself rather than being split. */
export function wrapText(
  measure: (s: string) => number,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next) <= maxWidth) {
      line = next;
      continue;
    }
    lines.push(line);
    line = word;
    if (lines.length === maxLines) {
      lines[maxLines - 1] += " …";
      return lines;
    }
  }
  if (line) lines.push(line);
  return lines;
}
