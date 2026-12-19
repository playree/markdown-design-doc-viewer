import { escapeHtml, type RenderEnv } from '../markdown/render';
import { SCHEME_RE } from '../shared/documentLinks';

/** A link that will use the first destination that was saved. */
export interface PendingExportLink<T> {
  destinations: { target: T; href: string }[];
  fallback: string;
  /**
   * Decides the link when the page is prepared (`prepare`) rather than when the document is rendered (e.g. by the
   * documents saved before it, while it is rendered with others): one of the `href` of the destinations or the fallback,
   * or the link still pending with one of them as its fallback.
   */
  decide?: () => string | PendingExportLink<T>;
}

export interface ExportLinkUpdate<T> {
  offset: number;
  from: string;
  destinations: { target: T; to: string }[];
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
      const index = Number(id);
      let link = links[index];
      if (link === undefined) {
        return match;
      }
      if (typeof link !== 'string' && link.decide) {
        // Once for the page: the same link may be written several times.
        link = links[index] = link.decide();
      }
      const from = hrefPrefix(typeof link === 'string' ? link : link.fallback);
      if (typeof link !== 'string') {
        const suffixStart = offset + match.length;
        const suffix = html.slice(suffixStart, html.indexOf('"', suffixStart) + 1);
        updates.push({
          offset: offset + delta,
          from: from + suffix,
          destinations: link.destinations.map(({ target, href }) => ({ target, to: hrefPrefix(href) + suffix })),
        });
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
      if (link === undefined || (typeof link === 'string' ? !isLocalHref(link)
        : !isLocalHref(link.fallback) || link.destinations.some(({ href }) => !isLocalHref(href)))) {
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
    const destination = update.destinations.find(({ target }) => saved.has(target));
    if (destination && destination.to !== update.from && html.startsWith(update.from, update.offset)) {
      parts.push(html.slice(from, update.offset), destination.to);
      from = update.offset + update.from.length;
    }
  }
  return parts.length > 0 ? parts.join('') + html.slice(from) : html;
}

/** Whether a saved page has any link destinations that became available. */
export function hasExportLinkUpdates<T>(updates: readonly ExportLinkUpdate<T>[], saved: ReadonlySet<T>): boolean {
  return updates.some(({ from, destinations }) => {
    const destination = destinations.find(({ target }) => saved.has(target));
    return destination !== undefined && destination.to !== from;
  });
}

/** A generated path or file URL. The webview sanitizes the rest of the document as usual. */
function isLocalHref(href: string): boolean {
  return !/[\u0000-\u0020\\]/.test(href) && (href.startsWith('file://') || (!SCHEME_RE.test(href) && !href.startsWith('//')));
}
