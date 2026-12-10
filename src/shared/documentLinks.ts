/**
 * Links of a document to files and to other Markdown documents, shared by the preview (extension and desktop app),
 * the renderer (links rewritten for an export) and the export.
 */
import type { Token } from 'markdown-it';

/** A URL with a scheme (`https:`, `data:`, `vscode:`...). */
export const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/** decodeURIComponent that leaves malformed escapes (e.g. `100%.md`) as they are. */
export function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** true for the path of a Markdown file (`.md`, `.markdown`), which the viewers open themselves. */
export function isMarkdownPath(path: string): boolean {
  return /\.(?:md|markdown)$/i.test(path);
}

/** A link to another Markdown document: its path relative to the document, and its fragment, if any. */
export interface MarkdownDocumentLink {
  /** The path, with its escapes decoded and without the query. */
  path: string;
  /** What follows the `#`, still escaped (decoded by `fragmentName` when looked up); undefined without a `#`. */
  fragment?: string;
}

/**
 * The Markdown document a link `href` leads to: a path relative to the document (not a URL with a scheme, `//host` or
 * `#id`) to a `.md` or `.markdown` file. Undefined for other links.
 */
export function markdownDocumentLink(href: string): MarkdownDocumentLink | undefined {
  if (SCHEME_RE.test(href) || href.startsWith('//') || href.startsWith('#')) {
    return undefined;
  }
  const at = href.indexOf('#');
  const [file] = (at < 0 ? href : href.slice(0, at)).split('?', 1);
  const path = safeDecode(file);
  if (!isMarkdownPath(path)) {
    return undefined;
  }
  return at < 0 ? { path } : { path, fragment: href.slice(at + 1) };
}

/** A link to a local file, relative to the document (or with a leading `/` to its root folder). */
export interface LocalLink {
  /** The path, with its escapes decoded and without the query and the fragment. */
  path: string;
  /** The query and the fragment (`?…#…`), as written. */
  suffix: string;
}

/** The local file a link `href` leads to; undefined for a URL with a scheme, `//host`, `#id` or an empty path. */
export function localLink(href: string): LocalLink | undefined {
  if (SCHEME_RE.test(href) || href.startsWith('//') || href.startsWith('#')) {
    return undefined;
  }
  const end = href.search(/[?#]/);
  const path = safeDecode(end < 0 ? href : href.slice(0, end));
  return path === '' ? undefined : { path, suffix: end < 0 ? '' : href.slice(end) };
}

/** The paths (decoded) of the Markdown documents the Markdown links of parsed tokens lead to, each once. */
export function markdownLinkPaths(tokens: readonly Token[]): string[] {
  const paths = new Set<string>();
  for (const token of tokens) {
    for (const child of token.children ?? []) {
      const href = child.type === 'link_open' ? child.attrGet('href') : null;
      const link = href === null ? undefined : markdownDocumentLink(String(href));
      if (link) {
        paths.add(link.path);
      }
    }
  }
  return [...paths];
}
