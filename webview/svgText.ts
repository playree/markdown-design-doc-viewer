/** The texts of mermaid's SVG: since mermaid 13, a label of several lines is one `<text>` with a `<tspan>` per line. */

/**
 * The lines of a `<text>` of mermaid: its text, or that of its `<tspan>`s by line. A `<tspan>` placed with a `y` starts a
 * line; one without continues it (a bold or italic run, `<b>` in a label).
 */
export function textLines(text: Element): string[] {
  const lines: string[] = [];
  for (const child of Array.from(text.children)) {
    if (child.localName !== 'tspan') {
      continue;
    }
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
  const first = Array.from(text.children).find((child) => child.localName === 'tspan' && child.hasAttribute(name));
  return Number((text.hasAttribute(name) ? text : first)?.getAttribute(name) ?? 0);
}

/** The x of the first line of a `<text>` of mermaid (its center, as mermaid centers its labels). */
export const textX = (text: Element): number => firstLine(text, 'x');

/** The y of the first line of a `<text>` of mermaid. */
export const textY = (text: Element): number => firstLine(text, 'y');
