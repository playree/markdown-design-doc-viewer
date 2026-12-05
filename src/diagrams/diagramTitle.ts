import { JSON_SCHEMA, load } from 'js-yaml';
import type { MermaidKind } from './diagramWording';
import { skipFrontmatter } from './sequence';

/** The `title` statement of a sequence diagram (`title Login` or `title: Login`). */
const SEQUENCE_TITLE_RE = /^\s*title(?:\s*:\s*|\s+)(.*?)\s*$/i;

/** Reads the YAML with the same schema Mermaid uses to read its front matter. */
function frontMatterTitle(lines: string[], body: number): string | undefined {
  const first = lines.findIndex((line) => line.trim() !== '');
  const indent = /^\s*/.exec(lines[first])![0];
  const yaml = lines.slice(first + 1, body - 1).map((line) => line.startsWith(indent) ? line.slice(indent.length) : line).join('\n');
  try {
    const parsed = load(yaml, { schema: JSON_SCHEMA });
    if (parsed && typeof parsed === 'object' && Object.hasOwn(parsed, 'title')) {
      const { title } = parsed as { title: unknown };
      if (typeof title === 'string') {
        return title.trim() || undefined;
      }
      if ((typeof title === 'number' || typeof title === 'boolean') && title) {
        return String(title);
      }
    }
  } catch {
    // Mermaid reports invalid YAML when it renders the diagram.
  }
  return undefined;
}

/** The title displayed by Mermaid. A sequence diagram's `title` statement updates the front matter title. */
export function diagramTitle(source: string, kind: MermaidKind): string | undefined {
  const lines = source.split(/\r?\n/);
  const body = skipFrontmatter(lines);
  if (kind === 'sequence') {
    for (let i = lines.length - 1; i >= body; i--) {
      const title = SEQUENCE_TITLE_RE.exec(lines[i])?.[1].trim();
      if (title) {
        return title;
      }
    }
  }
  return body > 0 && lines[body - 1].trim() === '---' ? frontMatterTitle(lines, body) : undefined;
}
