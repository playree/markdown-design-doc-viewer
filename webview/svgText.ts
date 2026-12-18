/** The texts of mermaid's SVG: since mermaid 13, a label of several lines is one `<text>` with a `<tspan>` per line. */

/** The `<tspan>`s of a `<text>` of mermaid, in their order: also those of its links (`<a><tspan>…</tspan></a>`). */
const tspansOf = (text: Element): Element[] => Array.from(text.querySelectorAll(':scope > tspan, :scope > a > tspan'));

/**
 * The lines of a `<text>` of mermaid: its text, or that of its `<tspan>`s by line. A `<tspan>` placed with a `y` starts a
 * line; one without continues it (a bold or italic run, `<b>` in a label, or the text of a link).
 */
export function textLines(text: Element): string[] {
  const lines: string[] = [];
  for (const child of tspansOf(text)) {
    if (lines.length === 0 || child.hasAttribute('y')) {
      lines.push(child.textContent ?? '');
    } else {
      lines[lines.length - 1] += child.textContent ?? '';
    }
  }
  return lines.length > 0 ? lines : [text.textContent ?? ''];
}

/** The x or y of the first line of a `<text>` of mermaid: its own, or that of its first `<tspan>` with it. */
function firstLine(text: Element, name: 'x' | 'y'): number {
  const first = tspansOf(text).find((tspan) => tspan.hasAttribute(name));
  return Number((text.hasAttribute(name) ? text : first)?.getAttribute(name) ?? 0);
}

/** The x of the first line of a `<text>` of mermaid (its center, as mermaid centers its labels). */
export const textX = (text: Element): number => firstLine(text, 'x');

/** The y of the first line of a `<text>` of mermaid. */
export const textY = (text: Element): number => firstLine(text, 'y');
