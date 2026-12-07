/**
 * The list of the documents: a page with a table of the documents of each folder, linked by their title, with the
 * main entries of their front matter. That of the exported documents (`md-design-doc export --index`), and that of
 * the design documents of the workspace (designDocs.ts) or of the folder of the desktop app. Its search box and
 * sortable columns are added by the script of the page (webview/indexList.ts).
 */
import type { MarkdownIt, Token } from 'markdown-it';
import type { DiffStats } from '../diff/diffRender';
import { frontMatterEntries, titleOf } from './exportPage';
import type { Translate } from '../shared/l10n';
import { DESIGN_DOC_META, frontMatterValue, isDesignDoc } from '../markdown/markdownExtras';
import { escapeHtml } from '../markdown/render';
import type { TraceSummary } from '../markdown/traceability';

export interface DocumentInfo {
  title: string;
  /** The entries of `DESIGN_DOC_META` that the front matter has, by key. */
  meta: Record<string, string>;
  /** Whether it is a design document (`type: design_doc`). */
  designDoc: boolean;
}

/**
 * Title of the page and main entries of a document's header (whatever its `type`, like the title).
 * Without `frontMatter` (`--no-front-matter`), the entries are hidden as in the page; the `type` still tells a
 * design document.
 */
export function documentInfo(md: MarkdownIt, source: string, fallback: string, frontMatter = true): DocumentInfo {
  return documentInfoOf(md.parse(source, {}), fallback, frontMatter);
}

/** `documentInfo` of a document already parsed. */
export function documentInfoOf(tokens: Token[], fallback: string, frontMatter = true): DocumentInfo {
  const entries = frontMatterEntries(tokens);
  const meta: Record<string, string> = {};
  for (const { key } of frontMatter ? DESIGN_DOC_META : []) {
    const value = frontMatterValue(entries, key)?.trim();
    if (value !== undefined) {
      meta[key] = value;
    }
  }
  return { title: titleOf(tokens, fallback), meta, designDoc: isDesignDoc(entries) };
}

/** Whether the document may have a front matter, and so be a design document: before parsing many files. */
export function mayHaveFrontMatter(source: string): boolean {
  return /^\uFEFF?---[ \t]*\r?\n/.test(source);
}

/**
 * Whether the document is a design document (`type: design_doc`), as `documentInfo` tells: by parsing its front
 * matter alone (its lines up to the end of the block), not the rest of a document that is not one.
 */
export function isDesignDocSource(md: MarkdownIt, source: string): boolean {
  if (!mayHaveFrontMatter(source)) {
    return false;
  }
  // As markdown-it breaks the lines.
  const lines = source.split(/\r\n?|\n/);
  const end = lines.findIndex((line, n) => n > 0 && (line.trimEnd() === '---' || line.trimEnd() === '...'));
  return end > 0 && isDesignDoc(frontMatterEntries(md.parse(lines.slice(0, end + 1).join('\n'), {})));
}

/** Compares folder paths (with `/`) folder by folder, so that a folder is followed by its subfolders. */
function compareFolders(a: string, b: string): number {
  const as = a === '' ? [] : a.split('/');
  const bs = b === '' ? [] : b.split('/');
  for (let i = 0; i < Math.min(as.length, bs.length); i++) {
    const order = as[i].localeCompare(bs[i]);
    if (order !== 0) {
      return order;
    }
  }
  return as.length - bs.length;
}

/** The text of an empty list of the design documents (in English, to translate). */
export const NO_DESIGN_DOCS = 'There are no design docs (Markdown files with type: design_doc in their front matter).';

export interface IndexEntry extends Omit<DocumentInfo, 'designDoc'> {
  /** Link to the document (its exported file), from the index. */
  href: string;
  /** Folder of the document under that of the index, with `/` (`''` at its top). */
  folder: string;
  /** File name of the document. */
  file: string;
  /**
   * Its differences from the revision the documents were compared with (`md-design-doc export --diff-base`) or from
   * the file of `--diff-with`: the blocks changed, or whether the revision did not have it.
   */
  changes?: { stats: DiffStats; isNew: boolean };
  /** Its open questions and changes (`[!TODO]` with text, and the `change` of `trace` comments), in the list of VS Code. */
  trace?: TraceCounts;
}

export interface TraceCounts {
  todos: number;
  /** The number of headings with a `change`, by its value (in the order they first appear). */
  changes: { change: string; count: number }[];
}

/** The numbers of the list for the items of a document (`traceSummary`). */
export function traceCounts({ todos, changes }: Pick<TraceSummary, 'todos' | 'changes'>): TraceCounts {
  const counts = new Map<string, number>();
  for (const { change } of changes) {
    counts.set(change, (counts.get(change) ?? 0) + 1);
  }
  return { todos: todos.length, changes: [...counts].map(([change, count]) => ({ change, count })) };
}

/** The cells of the numbers of open questions and changes: empty for none, sorted by the numbers. */
function traceCells(trace: TraceCounts | undefined): string {
  if (!trace) {
    return '<td class="seqnotes-index-todos"></td><td class="seqnotes-index-trace-changes"></td>';
  }
  const changes = trace.changes.reduce((sum, { count }) => sum + count, 0);
  // The values of `change` are free text: their numbers are in the tooltip.
  const title = trace.changes.map(({ change, count }) => `${change}: ${count}`).join('\n');
  return (
    `<td class="seqnotes-index-todos" data-seqnotes-sort="${trace.todos}">${trace.todos ? `<span>${trace.todos}</span>` : ''}</td>` +
    `<td class="seqnotes-index-trace-changes" data-seqnotes-sort="${changes}"${title ? ` title="${escapeHtml(title)}"` : ''}>${changes ? `<span>${changes}</span>` : ''}</td>`
  );
}

/** The cell of the changes of a document: their numbers as in the bar of the differences (webview/diffBar.ts). */
function changesCell(changes: NonNullable<IndexEntry['changes']>, t: Translate): string {
  const { added, changed, deleted } = changes.stats;
  const total = added + changed + deleted;
  let content: string;
  if (changes.isNew) {
    content = `<span class="seqnotes-index-new">${escapeHtml(t('New'))}</span>`;
  } else if (total === 0) {
    content = `<span class="seqnotes-index-unchanged">${escapeHtml(t('No changes'))}</span>`;
  } else {
    const counts: [string, number, string][] = [
      ['added', added, '{0} added'],
      ['changed', changed, '{0} changed'],
      ['deleted', deleted, '{0} deleted'],
    ];
    content =
      '<span class="seqnotes-diff-counts">' +
      counts
        .filter(([, count]) => count > 0)
        .map(([kind, count, text]) => `<span class="seqnotes-diff-count" data-kind="${kind}">${escapeHtml(t(text, count))}</span>`)
        .join('') +
      '</span>';
  }
  // Sorted by the number of changes, a new document first.
  return `<td class="seqnotes-index-changes" data-seqnotes-sort="${changes.isNew ? Number.MAX_SAFE_INTEGER : total}">${content}</td>`;
}

/**
 * The documents by folder: the top folder first, each followed by its subfolders, and the files by name. With
 * `keepOrder`, the folders and the documents of each are in the order of `entries` instead (a folder where its first
 * document is).
 */
export function groupByFolder<T extends { folder: string; file: string }>(entries: T[], keepOrder = false): { folder: string; entries: T[] }[] {
  const unique = [...new Set(entries.map((entry) => entry.folder))];
  const folders = keepOrder ? unique : unique.sort(compareFolders);
  return folders.map((folder) => {
    const rows = entries.filter((entry) => entry.folder === folder);
    return { folder, entries: keepOrder ? rows : rows.sort((a, b) => a.file.localeCompare(b.file)) };
  });
}

/** What may be changed in an index (`indexBody`), for documents that are not files (embed/designDocList.ts). */
export interface IndexBodyOptions {
  /** The text when there are no documents. */
  empty?: string;
  /** The header of the column of the file names, instead of the translation of `File`. */
  fileLabel?: string;
  /** The placeholder of the search box, instead of the translation of its text, which names the files. */
  filterPlaceholder?: string;
  /** The folders and the documents in the order of the entries, instead of by name (`groupByFolder`). */
  keepOrder?: boolean;
}

/**
 * The body of the index: a table for each folder, the top one first, without the columns no document has; `empty`
 * in their place when there are no documents. The texts of its search box are given to the script in data attributes.
 */
export function indexBody(title: string, entries: IndexEntry[], t: Translate, { empty = '', fileLabel, filterPlaceholder, keepOrder = false }: IndexBodyOptions = {}): string {
  const columns = DESIGN_DOC_META.filter(({ key }) => entries.some((entry) => key in entry.meta));
  const changes = entries.some((entry) => entry.changes !== undefined);
  // Like the entries of the front matter, only when a document has some.
  const trace = entries.some((entry) => entry.trace && (entry.trace.todos > 0 || entry.trace.changes.length > 0));
  // Named for the script, which keeps the column sorted by while the columns change.
  const headers = [
    { key: 'title', label: t('Title') },
    { key: 'file', label: fileLabel ?? t('File') },
    ...columns.map(({ key, label }) => ({ key, label: t(label) })),
    ...(trace ? [{ key: 'todos', label: t('To verify') }, { key: 'trace-changes', label: t('Change') }] : []),
    ...(changes ? [{ key: 'changes', label: t('Changes') }] : []),
  ];
  const head = '<thead><tr>' + headers.map(({ key, label }) => `<th data-seqnotes-column="${key}">${escapeHtml(label)}</th>`).join('') + '</tr></thead>\n';
  const row = (entry: IndexEntry): string =>
    '<tr>' +
    `<td class="seqnotes-index-title"><a href="${escapeHtml(entry.href)}">${escapeHtml(entry.title)}</a></td>` +
    `<td class="seqnotes-index-file">${escapeHtml(entry.file)}</td>` +
    columns
      .map(({ key }) => {
        const value = entry.meta[key];
        return `<td class="seqnotes-index-${key}">${value === undefined ? '' : `<span>${escapeHtml(value)}</span>`}</td>`;
      })
      .join('') +
    (trace ? traceCells(entry.trace) : '') +
    (!changes ? '' : entry.changes ? changesCell(entry.changes, t) : '<td class="seqnotes-index-changes"></td>') +
    '</tr>\n';
  const tables = groupByFolder(entries, keepOrder).map(
    ({ folder, entries: rows }) =>
      (folder === '' ? '' : `<h2>${escapeHtml(folder)}/</h2>\n`) + `<table>\n${head}<tbody>\n${rows.map(row).join('')}</tbody>\n</table>\n`,
  );
  const texts = {
    'filter-label': t('Filter'),
    'filter-placeholder': filterPlaceholder ?? t('Filter by title, file name or metadata'),
    // `{0}` documents shown of `{1}`, filled in by the script.
    count: t('{0} of {1} documents'),
    'no-match': t('No documents match the filter.'),
    'sort-title': t('Sort by this column'),
  };
  const attrs = Object.entries(texts)
    .map(([key, text]) => ` data-seqnotes-${key}="${escapeHtml(text)}"`)
    .join('');
  const body = entries.length === 0 ? `<p class="seqnotes-index-empty">${escapeHtml(empty)}</p>\n` : tables.join('');
  return `<div class="seqnotes-index"${attrs}>\n<h1>${escapeHtml(title)}</h1>\n${body}</div>`;
}
