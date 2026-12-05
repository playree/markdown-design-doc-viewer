import type { MermaidKind } from './diagramWording';
import { skipFrontmatter } from './sequence';

const FRONT_MATTER_TITLE_RE = /^\s*title\s*:\s*(.*?)\s*$/;
const BLOCK_SCALAR_RE = /^[|>][-+0-9]*(?:\s+#.*)?$/;
/** The `title` statement of a sequence diagram (`title Login` or `title: Login`). */
const SEQUENCE_TITLE_RE = /^\s*title(?:\s*:\s*|\s+)(.*?)\s*$/;

/** A YAML scalar written plainly or in quotes (with a comment after it or not), as text. */
function yamlText(value: string): string {
  const single = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(value);
  if (single) {
    return single[1].replace(/''/g, "'");
  }
  const double = /^"((?:[^"\\]|\\.)*)"(?:\s+#.*)?$/.exec(value);
  if (double) {
    return double[1].replace(/\\(["\\])/g, '$1');
  }
  // A comment after the value (` # …`) is not part of it.
  return value.replace(/\s+#.*$/, '');
}

/**
 * The title of a mermaid diagram, as mermaid shows it above the diagram: the `title` of its front matter, or else (a
 * sequence diagram) its `title` statement. Undefined without one.
 */
export function diagramTitle(source: string, kind: MermaidKind): string | undefined {
  const lines = source.split(/\r?\n/);
  const body = skipFrontmatter(lines);
  if (body > 0) {
    const first = lines.findIndex((line) => line.trim() !== '');
    for (const line of lines.slice(first + 1, body - 1)) {
      // A key of the top level, not one of `config:`.
      const match = /^\S/.test(line) ? FRONT_MATTER_TITLE_RE.exec(line) : null;
      // Not a block scalar (`title: >` and the lines after it), which is not read.
      const title = match && !BLOCK_SCALAR_RE.test(match[1]) && yamlText(match[1]).trim();
      if (title) {
        return title;
      }
    }
  }
  if (kind !== 'sequence') {
    return undefined;
  }
  for (const line of lines.slice(body)) {
    const title = SEQUENCE_TITLE_RE.exec(line)?.[1].trim();
    if (title) {
      return title;
    }
  }
  return undefined;
}
