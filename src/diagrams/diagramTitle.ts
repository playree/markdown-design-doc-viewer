import { isYamlMap, preprocess, type YamlValue } from '@mermaid-js/core/preprocess';
import type { MermaidKind } from './diagramWording';
import { skipFrontmatter } from './sequence';

/** The `title` statement of a sequence diagram (`title Login` or `title: Login`), which ends at `;` or `#` as in Mermaid. */
const SEQUENCE_TITLE_RE = /^\s*title(?:\s*:\s*|\s+)([^#;]*)/i;

/** A mapping, or a list with one in it: Mermaid writes each mapping as [object Object]. */
const hasMapping = (value: YamlValue | undefined): boolean => isYamlMap(value) || (Array.isArray(value) && value.some(hasMapping));

/** The front matter title read by Mermaid's own reader: any truthy value, as a string (a list joined with commas). */
function frontMatterTitle(source: string): string | undefined {
  try {
    const frontMatter = preprocess(source).frontMatter;
    if (frontMatter?.data && !hasMapping(frontMatter.data.title)) {
      return frontMatter.title?.trim() || undefined;
    }
  } catch {
    // Mermaid can throw when converting YAML values to strings. Keep the rest of the document renderable.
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
  return frontMatterTitle(source);
}
