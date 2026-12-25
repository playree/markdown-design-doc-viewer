/**
 * Options of a table, written in an HTML comment right before it (`<!-- table: level=階層 merge=項目名,物理名 -->`),
 * so that the Markdown stays a plain table elsewhere (e.g. on GitHub):
 * - `merge=A,B…` shows the cells of columns B… under those of column A, in one column.
 * - `level=L` takes the integers of column L as the depth of each row, hides that column and shows the rows as a tree
 *   in the column right of it: indented with lines, the rows with children emphasized and foldable.
 * - `group` makes each body row with exactly one nonempty cell a foldable group heading.
 * - `item=N` takes the texts of column N as the numbers of the parts of a wireframe (src/markdown/wireframe.ts) the rows are linked to.
 * - `detail=A,B…` folds columns A, B… as the detailed design (`seqnotes-cell-detail`), shown with a button in the header
 *   or with the ranges of the detailed design (webview/details.ts), and left out with `omitDetails` (`detailCells`).
 * - `kind=K` names the kind of the table, whose columns the rules of a `.mdddrc.json` may require (src/rules/check.ts).
 * The columns are hidden (`seqnotes-cell-hidden`), not removed, so that a button in the header shows the table as it is
 * (`seqnotes-table-plain`, in webview/tableTree.ts and preview.css).
 */
import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import type { ItemRow, LinkWarning } from './linker';
import type { RenderEnv } from './render';
import { toAsciiDigits } from '../diagrams/labels';
import { ATTR_RE, RENDERED_HTML } from './htmlTags';

const DIRECTIVE_RE = /^<!--\s*table:([^]*?)-->\s*$/;
/**
 * In the `meta` of the `table_open` of a table with `item=`: the index of the column of the part numbers; in that of
 * the `tr_open` of each of its body rows: the text of its cell in that column.
 */
const ITEM_COLUMN = 'seqNotesItemColumn';
const GROUP_FOOTNOTE = 'seqNotesGroupFootnote';
const GROUP_COLUMN = 'seqNotesGroupColumn';
const MERGED_COLUMN = 'seqNotesMergedColumn';
/** In the `meta` of the `table_open` of a table with options: the names of its columns (`columnNames`), read before they are changed. */
const COLUMN_NAMES = 'seqNotesColumnNames';
/** In the `meta` of the `th_open`/`td_open` of a cell of a column of the detailed design, with `omitDetails`. */
const DETAIL_CELL = 'seqNotesDetailCell';
export const DETAIL_CELL_CLASS = 'seqnotes-cell-detail';

export interface TableOption {
  key: string;
  values: string[];
  assigned?: true;
}

/** Reads `key=value,value key=value`, where a value with spaces or commas is quoted (`"桁 最小"`). */
export function parseTableOptions(text: string): TableOption[];
/** Strict options require assignments, nonempty values and closing quotes, and allow doubled quotes in quoted values. */
export function parseTableOptions(text: string, strict: true): TableOption[] | undefined;
export function parseTableOptions(text: string, strict = false): TableOption[] | undefined {
  const options: TableOption[] = [];
  let pos = 0;
  const skipSpaces = (): void => {
    while (pos < text.length && /\s/.test(text[pos])) {
      pos++;
    }
  };
  const read = (re: RegExp): string => {
    re.lastIndex = pos;
    const m = re.exec(text);
    const s = m && m.index === pos ? m[0] : '';
    pos += s.length;
    return s;
  };
  for (skipSpaces(); pos < text.length; skipSpaces()) {
    const key = read(/[^\s=]+/g);
    if (text[pos] !== '=') {
      if (strict) {
        return undefined;
      }
      options.push({ key: key || text[pos++], values: [] });
      continue;
    }
    if (strict && !key) {
      return undefined;
    }
    pos++;
    const values: string[] = [];
    for (;;) {
      let value: string;
      if (strict && text[pos] === '"') {
        const quoted = read(/"(?:[^"]|"")*"/g);
        if (!quoted) {
          return undefined;
        }
        value = quoted.slice(1, -1).replace(/""/g, '"');
      } else if (text[pos] === '"') {
        const end = text.indexOf('"', pos + 1);
        value = text.slice(pos + 1, end < 0 ? text.length : end);
        pos = end < 0 ? text.length : end + 1;
      } else {
        value = read(/[^\s,"]+/g);
      }
      if (strict && (!value.trim() || (pos < text.length && !/[\s,]/.test(text[pos])))) {
        return undefined;
      }
      values.push(value.trim());
      const before = pos;
      skipSpaces();
      if (text[pos] !== ',') {
        pos = before;
        break;
      }
      pos++;
      skipSpaces();
    }
    options.push({ key, values: values.filter((v) => v !== ''), assigned: true });
  }
  return options;
}

/** A cell of a row: its `th_open`/`td_open`, `inline` and closing tokens. */
export interface Cell {
  open: number;
  inline: Token;
}

export interface Row {
  open: number;
  close: number;
  head: boolean;
  cells: Cell[];
}

export interface RowGroup {
  heading?: { row: Row; cell: Cell };
  rows: Row[];
}

type TokenConstructor = StateCore['Token'];

/** Guides drawn in front of a row of the tree, one per level above it: a line going on (│), nothing, or its own (├ └). */
type Guide = 'pipe' | 'blank' | 'tee' | 'elbow';

/**
 * The levels of a tree shown: the deeper rows are shown at the last one. Each row has a guide per level above it, so that
 * a table whose rows go deeper and deeper would take an amount of memory that is the square of its rows.
 */
export const MAX_TREE_LEVELS = 50;

/**
 * The depth of each row (0 for the top), from the level of each row (undefined when it is not an integer, taken as the top).
 * Not limited to `MAX_TREE_LEVELS`.
 * A row is a child of the last row above it with a lower level, so a row more than one level deeper is a child too.
 */
export function rowDepths(levels: (number | undefined)[]): number[] {
  // Not `Math.min(...levels)`, whose arguments are limited in number. A level of hundreds of digits is `Infinity`.
  const top = levels.reduce((min, l) => (min === undefined || (l !== undefined && l < min) ? l : min), undefined) ?? 0;
  // The levels of the ancestors of the current row, and its own.
  const stack: number[] = [];
  return levels.map((l) => {
    const level = l ?? top;
    while (stack.length > 0 && stack[stack.length - 1] >= level) {
      stack.pop();
    }
    stack.push(level);
    return stack.length - 1;
  });
}

/** The guides of each row of a tree whose rows are at `depths`, and whether each row has children. */
export function treeGuides(depths: number[]): { guides: Guide[][]; parent: boolean[] } {
  // Whether a row has a sibling after it, before a row less deep.
  const hasNext: boolean[] = new Array<boolean>(depths.length);
  const seen: boolean[] = [];
  for (let i = depths.length - 1; i >= 0; i--) {
    const d = depths[i];
    hasNext[i] = seen[d] === true;
    seen[d] = true;
    seen.length = d + 1;
  }
  // Whether the row at each depth above the current row has a sibling after it.
  const goesOn: boolean[] = [];
  const guides = depths.map((d, i) => {
    const row: Guide[] = [];
    for (let k = 0; k < d - 1; k++) {
      row.push(goesOn[k + 1] ? 'pipe' : 'blank');
    }
    if (d > 0) {
      row.push(hasNext[i] ? 'tee' : 'elbow');
    }
    goesOn[d] = hasNext[i];
    return row;
  });
  return { guides, parent: depths.map((d, i) => i + 1 < depths.length && depths[i + 1] > d) };
}

export function rowsOf(tokens: Token[], start: number): Row[] {
  const rows: Row[] = [];
  let head = false;
  for (let i = start + 1; i < tokens.length && tokens[i].type !== 'table_close'; i++) {
    const token = tokens[i];
    if (token.type === 'thead_open' || token.type === 'thead_close') {
      head = token.type === 'thead_open';
    } else if (token.type === 'tr_open') {
      rows.push({ open: i, close: i, head, cells: [] });
    } else if (token.type === 'tr_close') {
      rows[rows.length - 1].close = i;
    } else if ((token.type === 'th_open' || token.type === 'td_open') && tokens[i + 1]?.type === 'inline') {
      rows[rows.length - 1]?.cells.push({ open: i, inline: tokens[i + 1] });
    }
  }
  return rows;
}

/**
 * A heading starts a group. Rows before the first heading have a section of their own. A row with only a cell of a
 * column of `details` is not a heading: its text would be shown with the column folded, or left out.
 */
export function groupsOf(body: Row[], group: boolean, details: ReadonlyMap<number, string>): RowGroup[] {
  if (!group) {
    return [{ rows: body }];
  }
  let section: RowGroup = { rows: [] };
  const groups = [section];
  for (const row of body) {
    const filled = row.cells.filter((cell) => cell.inline.content.trim() !== '');
    if (filled.length === 1 && !details.has(row.cells.indexOf(filled[0]))) {
      section = { heading: { row, cell: filled[0] }, rows: [] };
      groups.push(section);
    } else {
      section.rows.push(row);
    }
  }
  return groups;
}

function htmlInline(TokenClass: TokenConstructor, html: string): Token {
  const token = new TokenClass('html_inline', '', 0);
  token.content = html;
  return token;
}

/** Inline normalization may mutate either copy, including nested tokens and attributes. */
function copyInline(TokenClass: TokenConstructor, source: Token): Token {
  const copy = Object.assign(new TokenClass(source.type, source.tag, source.nesting), source);
  copy.attrs = source.attrs?.map(([name, value]) => [name, value]) ?? null;
  copy.children = source.children?.map((child) => copyInline(TokenClass, child)) ?? null;
  return copy;
}

/** The text of a cell without its Markdown (`**Level**`, `` `Item` ``). */
const textOf = (inline: Token): string =>
  (inline.children ?? [])
    .filter((child) => child.type === 'text' || child.type === 'code_inline' || child.type === 'text_special')
    .map((child) => child.content)
    .join('')
    .trim();

export const columnNames = (cell: Cell): string[] => [cell.inline.content.trim(), textOf(cell.inline)];

/** The body rows of the tables with `item=` among `tokens[start, end)`. */
export function itemRows(tokens: Token[], start: number, end: number): ItemRow[] {
  const rows: ItemRow[] = [];
  for (let i = start; i < end; i++) {
    const column = (tokens[i].meta as Record<string, number> | null)?.[ITEM_COLUMN];
    if (tokens[i].type !== 'table_open' || column === undefined) {
      continue;
    }
    for (const row of rowsOf(tokens, i)) {
      const item = (tokens[row.open].meta as Record<string, string> | null)?.[ITEM_COLUMN];
      if (item !== undefined) {
        rows.push({ index: row.open, cell: row.cells[column].open, line: tokens[row.open].map?.[0] ?? 0, item });
      }
    }
  }
  return rows;
}

/** What the options of a table give, with the indexes of its columns. */
export interface TableLayout {
  level?: number;
  item?: number;
  group: boolean;
  merges: number[][];
  /** The columns of the detailed design, with their names as written. */
  details: Map<number, string>;
  /** The kind of the table (`kind=<name>`), which the rules of a `.mdddrc.json` check (src/rules/check.ts); empty when not given right. */
  kind?: string;
  /** The column that shows the tree of the rows, with `level`. */
  treeColumn?: number;
  /** The columns shown: not the level (but in a one-column grouped table) nor those merged into another one. */
  shown: number[];
}

/**
 * Resolves the options of a table against the names of its columns (`columnNames` of the cells of its header row),
 * telling `warn` what cannot be applied. Without tokens, so that the rules (src/rules/check.ts) find the same columns of
 * the detailed design as the preview.
 */
export function resolveTableOptions(
  options: TableOption[], names: readonly string[][], t: Translate = formatMessage, warn: (message: string) => void = () => undefined,
): TableLayout {
  const used = new Set<number>();
  const find = (name: string): number | undefined => {
    const index = names.findIndex((n) => n.includes(name));
    if (index < 0) {
      warn(t('No column "{0}" in the table.', name));
      return undefined;
    }
    return index;
  };
  /** A column shown in another way: once only. */
  const column = (name: string): number | undefined => {
    const index = find(name);
    if (index === undefined) {
      return undefined;
    }
    if (used.has(index)) {
      warn(t('Column "{0}" is given twice in the table options.', name));
      return undefined;
    }
    used.add(index);
    return index;
  };

  let level: number | undefined;
  let item: number | undefined;
  let group = false;
  let levelGiven = false;
  let itemGiven = false;
  let groupGiven = false;
  let detailGiven = false;
  /** Empty when given without one name. */
  let kind: string | undefined;
  const merges: number[][] = [];
  /** The columns of the detailed design, with their names as written. */
  const details = new Map<number, string>();
  for (const option of options) {
    if (option.key === 'detail') {
      if (detailGiven) {
        warn(t('Write "detail=" only once in the table options.'));
      } else if (option.values.length === 0) {
        warn(t('Write the columns to fold as the detailed design: "detail=<column>,<column>".'));
      } else {
        for (const name of option.values) {
          const index = column(name);
          if (index !== undefined) {
            details.set(index, name);
          }
        }
      }
      detailGiven = true;
    } else if (option.key === 'item') {
      if (itemGiven) {
        warn(t('Write "item=" only once in the table options.'));
      } else if (option.values.length !== 1) {
        warn(t('Write one column for the part numbers: "item=<column>".'));
      } else {
        // Only read: it may be merged into another one, or be the level.
        item = find(option.values[0]);
      }
      itemGiven = true;
    } else if (option.key === 'level') {
      if (levelGiven) {
        warn(t('Write "level=" only once in the table options.'));
      } else if (option.values.length !== 1) {
        warn(t('Write one column for the level: "level=<column>".'));
      } else {
        level = column(option.values[0]);
      }
      levelGiven = true;
    } else if (option.key === 'group') {
      if (groupGiven) {
        warn(t('Write "group" only once in the table options.'));
      } else if (option.assigned) {
        warn(t('Write "group" without a column: the rows with only one cell filled are the group headings.'));
      } else {
        group = true;
      }
      groupGiven = true;
    } else if (option.key === 'kind') {
      if (kind !== undefined) {
        warn(t('Write "kind=" only once in the table options.'));
      } else if (option.values.length !== 1) {
        warn(t('Write one kind for the table: "kind=<name>".'));
        kind = '';
      } else {
        kind = option.values[0];
      }
    } else if (option.key === 'merge' && option.values.length >= 2) {
      const group = option.values.map(column).filter((c): c is number => c !== undefined);
      if (group.length >= 2) {
        merges.push(group);
      }
    } else if (option.key === 'merge') {
      warn(t('Write two or more columns to merge: "merge=<column>,<column>".'));
    } else {
      warn(
        t('Unknown table option "{0}". Write "level=<column>", "merge=<column>,<column>", "item=<column>", "detail=<column>,<column>", "kind=<name>" or "group".', option.key),
      );
    }
  }
  // The part numbers link the rows to a wireframe.
  if (item !== undefined && details.has(item)) {
    warn(t('Column "{0}" is given twice in the table options.', details.get(item)!));
    details.delete(item);
  }
  let treeColumn: number | undefined;
  if (level !== undefined) {
    treeColumn = level + 1 < names.length ? level + 1 : level - 1;
    treeColumn = merges.find((merge) => merge.includes(treeColumn!))?.[0] ?? treeColumn;
    if (details.has(treeColumn)) {
      warn(t('Column "{0}" shows the tree of the rows: it cannot be folded as the detailed design.', details.get(treeColumn)!));
      details.delete(treeColumn);
    }
  }
  // The columns shown: not the level (but in a one-column grouped table) nor those merged into another one.
  const hiddenColumns = new Set(merges.flatMap(([, ...others]) => others));
  if (level !== undefined && (!group || names.length > 1)) {
    hiddenColumns.add(level);
  }
  const shown = names.flatMap((_, index) => (hiddenColumns.has(index) ? [] : [index]));
  if (details.size > 0 && shown.every((index) => details.has(index))) {
    warn(t('Leave at least one column of the table shown: not all of them can be folded as the detailed design.'));
    details.clear();
  }
  return { level, item, group, merges, details, kind, treeColumn, shown };
}

/** Applies the options of a table, and returns its warnings. */
function formatTable(
  state: StateCore, start: number, options: TableOption[], line: number, t: Translate, headings: Map<number, Token[]>,
): LinkWarning[] {
  const tokens = state.tokens;
  const warnings: LinkWarning[] = [];
  const warn = (message: string, at = line): void => {
    warnings.push({ line: at, message });
  };
  const rows = rowsOf(tokens, start);
  const header = rows.find((row) => row.head);
  if (!header) {
    return warnings;
  }
  // A column is named by the source of its header, or by its text.
  const names = header.cells.map(columnNames);
  tokens[start].meta = { ...tokens[start].meta, [COLUMN_NAMES]: names };
  const { level, item, group, merges, details, treeColumn, shown } = resolveTableOptions(options, names, t, (message) => warn(message));
  const groups = groupsOf(rows.filter((row) => !row.head), group, details);
  const body = groups.flatMap((section) => section.rows);
  if (item !== undefined) {
    tokens[start].meta = { ...tokens[start].meta, [ITEM_COLUMN]: item };
    for (const row of body) {
      const cell = row.cells[item];
      if (cell) {
        // Read the source cell before it can be merged into another one.
        tokens[row.open].meta = { ...tokens[row.open].meta, [ITEM_COLUMN]: textOf(cell.inline) };
      }
    }
  }

  const span = (html: string): Token => htmlInline(state.Token, html);
  const isEmpty = (cell: Cell | undefined): boolean => !cell || cell.inline.content.trim() === '';
  const hidden = new Set<number>();
  const hide = (cell: Cell | undefined): void => {
    if (cell && !hidden.has(cell.open)) {
      hidden.add(cell.open);
      tokens[cell.open].attrJoin('class', 'seqnotes-cell-hidden');
    }
  };
  for (const row of [header, ...body]) {
    // A one-column grouped table needs its header to keep the plain-view button accessible.
    if (level !== undefined && (!group || names.length > 1)) {
      hide(row.cells[level]);
    }
    for (const [first, ...others] of merges) {
      const main = row.cells[first];
      if (!main) {
        continue;
      }
      const children: Token[] = [span('<span class="seqnotes-cell-main">'), ...(main.inline.children ?? []), span('</span>')];
      for (const other of others) {
        const cell = row.cells[other];
        if (!isEmpty(cell)) {
          const sub = span('<span class="seqnotes-cell-sub">');
          sub.meta = { [MERGED_COLUMN]: other };
          children.push(sub, ...(cell.inline.children ?? []), span('</span>'));
        }
        hide(cell);
      }
      main.inline.children = children;
    }
  }

  if (level !== undefined && treeColumn !== undefined) {
    tokens[start].attrJoin('class', 'seqnotes-tree-table');
    const tree = header.cells[treeColumn];
    if (tree) {
      tokens[tree.open].attrJoin('class', 'seqnotes-tree-head');
    }
    const toggle = state.md.utils.escapeHtml(t('Child rows'));
    const warnAt = (row: Row, message: string): void => warn(message, tokens[row.open].map?.[0] ?? line);
    for (const group of groups) {
      formatTree(tokens, group.rows, level, treeColumn, toggle, span, {
        notInteger: (text, row) => warnAt(row, t('The level "{0}" is not an integer.', text)),
        tooDeep: (row) => warnAt(row, t('The tree of the rows is deeper than {0} levels: the deeper rows are shown at level {0}.', MAX_TREE_LEVELS)),
      });
    }
  }
  const omitDetails = (state.env as RenderEnv | undefined)?.omitDetails === true;
  for (const row of rows) {
    for (const index of details.keys()) {
      const cell = row.cells[index];
      if (!cell) {
        continue;
      }
      if (omitDetails) {
        tokens[cell.open].meta = { ...tokens[cell.open].meta, [DETAIL_CELL]: true };
      } else {
        tokens[cell.open].attrJoin('class', DETAIL_CELL_CLASS);
      }
    }
  }
  // The columns shown with the detailed design folded (or left out), and those that show the detailed design.
  const visible = shown.filter((index) => !details.has(index));
  const foldable = omitDetails ? 0 : details.size;
  const buttons: string[] = [];
  if (foldable > 0) {
    tokens[start].attrJoin('class', 'seqnotes-detail-table');
    const label = state.md.utils.escapeHtml(t('Show the columns of the detailed design'));
    const icon =
      '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 2.5h6v11h-6zM2.5 6h6M2.5 9.75h6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 8h4M12.5 6v4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
    buttons.push(`<button type="button" class="seqnotes-table-detail-toggle" aria-pressed="false" aria-label="${label}" title="${label}">${icon}</button>`);
  }
  if (merges.length > 0 || level !== undefined || group) {
    const label = state.md.utils.escapeHtml(t('Show as a plain table'));
    const icon =
      '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 2.5h11v11h-11zM2.5 6h11M2.5 9.75h11M6.5 6v7.5M10 6v7.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
    buttons.push(`<button type="button" class="seqnotes-table-plain-toggle" aria-pressed="false" aria-label="${label}" title="${label}">${icon}</button>`);
  }
  if (buttons.length > 0) {
    tokens[start].attrJoin('class', 'seqnotes-item-table');
    const last = header.cells[visible.at(-1) ?? -1];
    if (last) {
      tokens[last.open].attrJoin('class', buttons.length > 1 ? 'seqnotes-table-plain-cell seqnotes-table-buttons-2' : 'seqnotes-table-plain-cell');
      last.inline.children = [...(last.inline.children ?? []), ...buttons.map(span)];
    }
  }
  if (group) {
    const toggle = state.md.utils.escapeHtml(t('Rows of the group'));
    for (const section of groups) {
      if (section.heading) {
        const { row, cell } = section.heading;
        row.cells.forEach(hide);
        const tr = tokens[row.open];
        tr.attrJoin('class', 'seqnotes-table-group');
        const heading = groupHeadingCell(state.Token, tr.level + 1, cell.inline, visible.length + foldable, foldable, section.rows.length, toggle);
        heading[0].meta = { [GROUP_COLUMN]: row.cells.indexOf(cell) };
        headings.set(row.close, heading);
      }
    }
  }
  return warnings;
}

/** Adds a display cell to a source row without changing the row's mapping or its original cells. */
function groupHeadingCell(
  TokenClass: TokenConstructor, level: number, source: Token, columns: number, detailColumns: number, count: number, toggle: string,
): Token[] {
  const td = new TokenClass('td_open', 'td', 1);
  td.attrSet('colspan', String(columns));
  if (detailColumns > 0) {
    // Taken out of the span while they are folded (webview/details.ts).
    td.attrSet('data-seqnotes-detail-columns', String(detailColumns));
  }
  td.attrSet('class', 'seqnotes-table-group-cell');
  const inline = new TokenClass('inline', '', 0);
  // The source cell owns its anchors and footnote reference ids.
  const label = (source.children ?? []).map((original) => {
    const child = copyInline(TokenClass, original);
    if (child.type === 'footnote_ref') {
      child.meta = { ...child.meta, [GROUP_FOOTNOTE]: true };
    } else if (child.type === 'html_inline') {
      child.content = child.content.replace(/^(<[a-z][\w:-]*)(\s[^]*?)?(\/?>)$/i, (_, tag: string, attrs: string | undefined, close: string) =>
        tag + (attrs ?? '').replace(ATTR_RE, (attr, name: string) =>
          /^id$/i.test(name) || (/^<a$/i.test(tag) && /^name$/i.test(name)) ? '' : attr,
        ) + close,
      );
    }
    return child;
  });
  inline.children = [
    htmlInline(TokenClass, `<button type="button" class="seqnotes-table-group-toggle" aria-expanded="true" aria-label="${toggle}" title="${toggle}"></button>`),
    htmlInline(TokenClass, '<span class="seqnotes-table-group-label">'),
    ...label,
    htmlInline(TokenClass, `</span><span class="seqnotes-table-group-count">${count}</span>`),
  ];
  const close = new TokenClass('td_close', 'td', -1);
  td.block = inline.block = close.block = true;
  td.level = close.level = level;
  inline.level = level + 1;
  return [td, inline, close];
}

function formatTree(
  tokens: Token[], body: Row[], levelColumn: number, treeColumn: number, toggle: string,
  span: (html: string) => Token, warn: { notInteger(text: string, row: Row): void; tooDeep(row: Row): void },
): void {
  const allDepths = rowDepths(
    body.map((row) => {
      const text = toAsciiDigits(row.cells[levelColumn]?.inline.content.trim() ?? '');
      if (/^\d+$/.test(text)) {
        return Number(text);
      }
      warn.notInteger(text, row);
      return undefined;
    }),
  );
  const deep = allDepths.findIndex((depth) => depth >= MAX_TREE_LEVELS);
  if (deep >= 0) {
    warn.tooDeep(body[deep]);
  }
  const depths = allDepths.map((depth) => Math.min(depth, MAX_TREE_LEVELS - 1));
  const { guides, parent } = treeGuides(depths);
  body.forEach((row, i) => {
    const cell = row.cells[treeColumn];
    if (!cell) {
      return;
    }
    const tr = tokens[row.open];
    tr.attrSet('data-seqnotes-depth', String(depths[i]));
    const open = tokens[cell.open];
    open.attrJoin('class', 'seqnotes-tree-cell');
    const style = open.attrGet('style');
    open.attrSet('style', `${style ? `${style};` : ''}--seqnotes-depth:${depths[i]}`);
    let html = '<span class="seqnotes-tree-guides" aria-hidden="true">';
    html += guides[i].map((guide) => `<span class="seqnotes-tree-${guide}"></span>`).join('');
    if (parent[i]) {
      tr.attrJoin('class', 'seqnotes-tree-parent');
      html += '<span class="seqnotes-tree-stem"></span>';
    }
    html += '</span>';
    if (parent[i]) {
      html += `<button type="button" class="seqnotes-tree-toggle" aria-expanded="true" aria-label="${toggle}" title="${toggle}"></button>`;
    }
    cell.inline.children = [span(html), ...(cell.inline.children ?? [])];
  });
}

const WARNINGS = 'seqNotesTableWarnings';

/** Applies the options of the tables (after the inline rule, which parses the cells). */
export function tableOptions(md: MarkdownIt): void {
  const footnoteRef = md.renderer.rules.footnote_ref;
  if (footnoteRef) {
    md.renderer.rules.footnote_ref = (tokens, index, options, env, renderer) => {
      const html = footnoteRef(tokens, index, options, env, renderer);
      return tokens[index].meta?.[GROUP_FOOTNOTE] ? html.replace(/ id="[^"]*"/, '') : html;
    };
  }
  md.core.ruler.after('inline', 'seqnotes_table_options', (state: StateCore) => {
    const t = (state.env as RenderEnv | undefined)?.t ?? formatMessage;
    const tokens = state.tokens;
    const headings = new Map<number, Token[]>();
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const m = token.type === 'html_block' ? DIRECTIVE_RE.exec(token.content.trim()) : null;
      if (!m) {
        continue;
      }
      const line = token.map?.[0] ?? 0;
      const warnings =
        tokens[i + 1]?.type === 'table_open'
          ? formatTable(state, i + 1, parseTableOptions(m[1]), line, t, headings)
          : [{ line, message: t('The table options are not followed by a table.') }];
      if (warnings.length > 0) {
        token.meta = { ...token.meta, [WARNINGS]: warnings };
      }
    }
    // Insert headings once all tables have been formatted, after operations that index existing tokens.
    if (headings.size > 0) {
      state.tokens = tokens.flatMap((token, index) => {
        const heading = headings.get(index);
        return heading ? [...heading, token] : token;
      });
    }
  });
}

/**
 * The indexes of the tokens of the cells of the columns of the detailed design (`detail=`), rendered with `omitDetails`:
 * those of their opening, inline and closing tokens, to leave out (`omitDetailRanges`).
 */
export function detailCells(tokens: Token[]): number[] {
  return tokens.flatMap((token, i) =>
    (token.type === 'th_open' || token.type === 'td_open') && (token.meta as Record<string, boolean> | null)?.[DETAIL_CELL] ? [i, i + 1, i + 2] : [],
  );
}

const classesOf = (token: Token): string[] => String(token.attrGet('class') ?? '').split(/\s+/).filter(Boolean);

/** The data attribute of a cell of a previous row: the index of the column of the detailed design it is in, in the current table. */
export const DETAIL_COLUMN_ATTR = 'data-seqnotes-detail-column';

/** How the rows of the previous revision of a table are shown in the current one (`alignDetailCells`). */
export interface TableDetailLayout {
  /** The columns of the detailed design, by their index in the previous table, with their index in the current one. */
  details: ReadonlyMap<number, number>;
  /** The columns the group headings span with the columns of the detailed design shown. */
  columns: number;
}

/**
 * The columns of the detailed design of a table (`header`, the tokens of its header row), found in its previous revision
 * (`previousHeader`) by the source of their headers, so that they stay the same columns when columns are moved, added or
 * removed.
 */
export function tableDetailLayout(header: readonly Token[], previousHeader: readonly Token[]): TableDetailLayout {
  const cellsOf = (row: readonly Token[]): { classes: string[]; name: string }[] =>
    row.flatMap((token, i) => (token.type === 'th_open' ? [{ classes: classesOf(token), name: row[i + 1]?.type === 'inline' ? row[i + 1].content.trim() : '' }] : []));
  const cells = cellsOf(header);
  const previous = cellsOf(previousHeader);
  const details = new Map<number, number>();
  cells.forEach(({ classes, name }, index) => {
    if (classes.includes(DETAIL_CELL_CLASS)) {
      const before = previous.findIndex((cell, i) => cell.name === name && !details.has(i));
      if (before >= 0) {
        details.set(before, index);
      }
    }
  });
  return { details, columns: cells.filter(({ classes }) => !classes.includes('seqnotes-cell-hidden')).length };
}

/** Folds the cells of an old row according to the columns of the table it is shown in. */
export function alignDetailCells(row: Token[], { details, columns }: TableDetailLayout): void {
  let index = 0;
  for (const cell of row) {
    // A formerly merged detail column can also have a copy in a cell that stays visible.
    for (const child of cell.children ?? []) {
      const mergedColumn = child.meta?.[MERGED_COLUMN];
      if (typeof mergedColumn === 'number' && details.has(mergedColumn)) {
        child.content = `<span class="seqnotes-cell-sub ${DETAIL_CELL_CLASS}">`;
      }
    }
    if (cell.type !== 'td_open' && cell.type !== 'th_open') {
      continue;
    }
    const groupColumn = cell.meta?.[GROUP_COLUMN] as number | undefined;
    const classes = classesOf(cell).filter((name) => name !== DETAIL_CELL_CLASS);
    const column = details.get(groupColumn ?? index);
    if (column !== undefined) {
      classes.push(DETAIL_CELL_CLASS);
    }
    if (classes.length) {
      cell.attrSet('class', classes.join(' '));
    } else if (cell.attrs) {
      cell.attrs = cell.attrs.filter(([name]) => name !== 'class');
    }
    if (groupColumn === undefined) {
      if (column !== undefined) {
        // Compared with the cell of the column in the current row (webview/diff.ts).
        cell.attrSet(DETAIL_COLUMN_ATTR, String(column));
      }
      index++;
    } else {
      cell.attrSet('colspan', String(columns));
      cell.attrSet('data-seqnotes-detail-columns', String(details.size));
    }
  }
}

const isRendered = (token: Token): boolean => (token.meta as Record<string, unknown> | null)?.[RENDERED_HTML] === true;

/**
 * The options written before the table whose `table_open` is at `start` (none without them), with the line of their
 * comment. The blocks of a revision put among the tokens (`renderDiff`) are skipped.
 */
export function tableOptionsOf(tokens: Token[], start: number): { options: TableOption[]; line?: number } {
  let before = start - 1;
  while (tokens[before]?.type === 'html_block' && isRendered(tokens[before])) {
    before--;
  }
  const token = tokens[before];
  const m = token?.type === 'html_block' ? DIRECTIVE_RE.exec(token.content.trim()) : null;
  return m ? { options: parseTableOptions(m[1]), line: token.map?.[0] } : { options: [] };
}

/**
 * The names of the columns of the table whose `table_open` is at `start` (`columnNames` of the cells of its header row,
 * without the cells added to show a group heading), as the table options find them: read before the options change the
 * cells (`merge=` adds the text of the cells merged into a cell).
 */
export function tableColumnNames(tokens: Token[], start: number, header: Row): string[][] {
  return ((tokens[start].meta as Record<string, string[][]> | null)?.[COLUMN_NAMES]) ?? header.cells.filter((cell) => !isGroupHeadingCell(tokens[cell.open])).map(columnNames);
}

/** Whether the cell opened by `token` is the one added to show a group heading (`group`), not a cell of the source. */
export const isGroupHeadingCell = (token: Token): boolean => (token.meta as Record<string, unknown> | null)?.[GROUP_COLUMN] !== undefined;

/** The warnings of the table options in a document's tokens. */
export function tableWarnings(tokens: Token[]): LinkWarning[] {
  return tokens.flatMap((token) => ((token.meta as Record<string, LinkWarning[]> | null)?.[WARNINGS] ?? []));
}
