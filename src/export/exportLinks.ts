import { escapeHtml, type RenderEnv } from '../markdown/render';
import { SCHEME_RE } from '../shared/documentLinks';

/** A link that will point to `href` only if `target` is saved. */
export interface PendingExportLink<T> {
  target: T;
  href: string;
  fallback: string;
}

export interface ExportLinkUpdate<T> {
  offset: number;
  from: string;
  to: string;
  target: T;
}

/** Defers the Markdown link destinations until after the webview has sanitized the HTML. */
export function exportLinks<T = never>(resolve: (path: string, originalPath: string) => string | PendingExportLink<T> | undefined): {
  resolveLink: NonNullable<RenderEnv['resolveLink']>;
  finish(html: string): string;
  prepare(html: string): { html: string; updates: ExportLinkUpdate<T>[] };
} {
  const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, '0')).join('');
  const prefix = `#seqnotes-export-link-${nonce}-`;
  const marker = new RegExp(` href="${prefix}(\\d+)(?=["?#])`, 'g');
  const links: (string | PendingExportLink<T>)[] = [];
  const indexes = new Map<string, number>();
  const hrefPrefix = (href: string): string => ` href="${escapeHtml(href)}`;
  const prepare = (html: string): { html: string; updates: ExportLinkUpdate<T>[] } => {
    const updates: ExportLinkUpdate<T>[] = [];
    let delta = 0;
    const page = html.replace(marker, (match, id: string, offset: number) => {
      const link = links[Number(id)];
      if (link === undefined) {
        return match;
      }
      const from = hrefPrefix(typeof link === 'string' ? link : link.fallback);
      if (typeof link !== 'string' && link.href !== link.fallback) {
        const suffixStart = offset + match.length;
        const suffix = html.slice(suffixStart, html.indexOf('"', suffixStart) + 1);
        updates.push({ offset: offset + delta, from: from + suffix, to: hrefPrefix(link.href) + suffix, target: link.target });
      }
      delta += from.length - match.length;
      return from;
    });
    return { html: page, updates };
  };
  return {
    resolveLink(path, originalPath) {
      const index = indexes.get(originalPath);
      if (index !== undefined) {
        return `${prefix}${index}`;
      }
      const link = resolve(path, originalPath);
      if (link === undefined || (typeof link === 'string' ? !isLocalHref(link) : !isLocalHref(link.href) || !isLocalHref(link.fallback))) {
        return undefined;
      }
      const next = links.length;
      indexes.set(originalPath, next);
      links.push(link);
      return `${prefix}${next}`;
    },
    finish: (html) => prepare(html).html,
    prepare,
  };
}

/** Updates links in a saved page by offset, retaining any query and fragment and avoiding raw HTML links. */
export function updateExportLinks<T>(html: string, updates: readonly ExportLinkUpdate<T>[], saved: ReadonlySet<T>): string {
  const parts: string[] = [];
  let from = 0;
  for (const update of updates) {
    if (saved.has(update.target) && html.startsWith(update.from, update.offset)) {
      parts.push(html.slice(from, update.offset), update.to);
      from = update.offset + update.from.length;
    }
  }
  return parts.length > 0 ? parts.join('') + html.slice(from) : html;
}

/** A generated path or file URL. The webview sanitizes the rest of the document as usual. */
function isLocalHref(href: string): boolean {
  return !/[\u0000-\u0020\\]/.test(href) && (href.startsWith('file://') || (!SCHEME_RE.test(href) && !href.startsWith('//')));
}
