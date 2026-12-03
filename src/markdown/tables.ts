/**
 * Options of a table, written in an HTML comment right before it (`<!-- table: level=階層 merge=項目名,物理名 -->`),
 * so that the Markdown stays a plain table elsewhere (e.g. on GitHub):
 * - `merge=A,B…` shows the cells of columns B… under those of column A, in one column.
 * - `level=L` takes the integers of column L as the depth of each row, hides that column and shows the rows as a tree
 *   in the column right of it: indented with lines, the rows with children emphasized and foldable.
 * - `group=G` hides column G and gives each consecutive run of the same value a foldable heading row.
 * - `item=N` takes the texts of column N as the numbers of the parts of a wireframe (src/markdown/wireframe.ts) the rows are linked to.
 * The columns are hidden (`seqnotes-cell-hidden`), not removed, so that a button in the header shows the table as it is
 * (`seqnotes-table-plain`, in webview/tableTree.ts and preview.css).
 */
import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import type { ItemRow, LinkWarning } from './linker';
import type { RenderEnv } from './render';
import { toAsciiDigits } from '../diagrams/sequence';
import { ATTR_RE } from './htmlTags';

const DIRECTIVE_RE = /^<!--\s*table:([^]*?)-->\s*$/;
/**
 * In the `meta` of the `table_open` of a table with `item=`: the index of the column of the part numbers; in that of
 * the `tr_open` of each of its body rows: the text of its cell in that column.
 */
const ITEM_COLUMN = 'seqNotesItemColumn';

/** In table and row metadata, respectively. Used to place deleted rows in a table diff. */
export const TABLE_GROUPING = 'seqNotesTableGrouping';
export const TABLE_ROW_GROUP = 'seqNotesTableRowGroup';

export interface TableGrouping {
  column: number;
  colspan: number;
  names: string[];
}

export interface TableRowGroup {
  value: string;
  label: string;
  heading: Token[];
}

export interface TableOption {
  key: string;
  values: string[];
}

/** Reads `key=value,value key=value`, where a value with spaces or commas is quoted (`"桁 最小"`). */
export function parseTableOptions(text: string): TableOption[] {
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
      options.push({ key: key || text[pos++], values: [] });
      continue;
    }
    pos++;
    const values: string[] = [];
    for (;;) {
      let value: string;
      if (text[pos] === '"') {
        const end = text.indexOf('"', pos + 1);
        value = text.slice(pos + 1, end < 0 ? text.length : end);
        pos = end < 0 ? text.length : end + 1;
      } else {
        value = read(/[^\s,"]+/g);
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
    options.push({ key, values: values.filter((v) => v !== '') });
  }
  return options;
}

/** A cell of a row: its `th_open`/`td_open`, `inline` and closing tokens. */
interface Cell {
  open: number;
  inline: Token;
}

interface Row {
  open: number;
  head: boolean;
  cells: Cell[];
}

interface RowGroup {
  value: string;
  rows: Row[];
}

type TokenConstructor = StateCore['Token'];

/** Guides drawn in front of a row of the tree, one per level above it: a line going on (│), nothing, or its own (├ └). */
type Guide = 'pipe' | 'blank' | 'tee' | 'elbow';

/**
 * The depth of each row (0 for the top), from the level of each row (undefined when it is not an integer, taken as the top).
 * A row is a child of the last row above it with a lower level, so a row more than one level deeper is a child too.
 */
export function rowDepths(levels: (number | undefined)[]): number[] {
  const valid = levels.filter((l): l is number => l !== undefined);
  const top = valid.length === 0 ? 0 : Math.min(...valid);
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

function rowsOf(tokens: Token[], start: number): Row[] {
  const rows: Row[] = [];
  let head = false;
  for (let i = start + 1; i < tokens.length && tokens[i].type !== 'table_close'; i++) {
    const token = tokens[i];
    if (token.type === 'thead_open' || token.type === 'thead_close') {
      head = token.type === 'thead_open';
    } else if (token.type === 'tr_open') {
      rows.push({ open: i, head, cells: [] });
    } else if ((token.type === 'th_open' || token.type === 'td_open') && tokens[i + 1]?.type === 'inline') {
      rows[rows.length - 1]?.cells.push({ open: i, inline: tokens[i + 1] });
    }
  }
  return rows;
}

function groupsOf(body: Row[], column: number): RowGroup[] {
  const groups: RowGroup[] = [];
  for (const row of body) {
    const value = row.cells[column]?.inline.content.trim() ?? '';
    const previous = groups.at(-1);
    if (previous?.value === value) {
      previous.rows.push(row);
    } else {
      groups.push({ value, rows: [row] });
    }
  }
  return groups;
}

function htmlInline(TokenClass: TokenConstructor, html: string): Token {
  const token = new TokenClass('html_inline', '', 0);
  token.content = html;
  return token;
}

/** The text of a cell without its Markdown (`**Level**`, `` `Item` ``). */
const textOf = (inline: Token): string =>
  (inline.children ?? [])
    .filter((child) => child.type === 'text' || child.type === 'code_inline' || child.type === 'text_special')
    .map((child) => child.content)
    .join('')
    .trim();

const columnNames = (cell: Cell): string[] => [cell.inline.content.trim(), textOf(cell.inline)];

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
  let groupName: string | undefined;
  let levelGiven = false;
  let itemGiven = false;
  let groupGiven = false;
  const merges: number[][] = [];
  for (const option of options) {
    if (option.key === 'item') {
      if (itemGiven) {
        warn(t('Write "item=" only once in the table options.'));
      } else if (option.values.length !== 1) {
        warn(t('Write one column for the part numbers: "item=<column>".'));
      } else {
        // Only read: it may be merged into another one, or be the level.
        item = find(option.values[0]);
        if (item !== undefined) {
          tokens[start].meta = { ...tokens[start].meta, [ITEM_COLUMN]: item };
          for (const row of rows) {
            const cell = row.cells[item];
            // Before its cell is merged into another one.
            if (!row.head && cell) {
              tokens[row.open].meta = { ...tokens[row.open].meta, [ITEM_COLUMN]: textOf(cell.inline) };
            }
          }
        }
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
        warn(t('Write "group=" only once in the table options.'));
      } else if (option.values.length !== 1) {
        warn(t('Write one column for the groups: "group=<column>".'));
      } else {
        groupName = option.values[0];
      }
      groupGiven = true;
    } else if (option.key === 'merge' && option.values.length >= 2) {
      const group = option.values.map(column).filter((c): c is number => c !== undefined);
      if (group.length >= 2) {
        merges.push(group);
      }
    } else if (option.key === 'merge') {
      warn(t('Write two or more columns to merge: "merge=<column>,<column>".'));
    } else {
      warn(t('Unknown table option "{0}". Write "level=<column>", "merge=<column>,<column>", "group=<column>" or "item=<column>".', option.key));
    }
  }
  let groupColumn: number | undefined;
  if (groupName !== undefined) {
    // item= only reads a column and can share it with level= or merge=. The grouping column must be distinct.
    const index = find(groupName);
    if (index !== undefined) {
      if (index === item || used.has(index)) {
        warn(t('Column "{0}" is given twice in the table options.', groupName));
      } else {
        groupColumn = index;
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
  for (const row of rows) {
    if (groupColumn !== undefined) {
      hide(row.cells[groupColumn]);
    }
    if (level !== undefined) {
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
          children.push(span('<span class="seqnotes-cell-sub">'), ...(cell.inline.children ?? []), span('</span>'));
        }
        hide(cell);
      }
      main.inline.children = children;
    }
  }

  const body = rows.filter((row) => !row.head);
  const groups = groupColumn === undefined ? [{ value: '', rows: body }] : groupsOf(body, groupColumn);
  if (level !== undefined) {
    let treeColumn = level + 1 < names.length ? level + 1 : level - 1;
    treeColumn = merges.find((merge) => merge.includes(treeColumn))?.[0] ?? treeColumn;
    if (treeColumn === groupColumn) {
      const visible = header.cells.flatMap((cell, i) => hidden.has(cell.open) ? [] : [i]);
      treeColumn = visible.find((i) => i > treeColumn) ?? visible.at(-1) ?? -1;
    }
    tokens[start].attrJoin('class', 'seqnotes-tree-table');
    const tree = header.cells[treeColumn];
    if (tree) {
      tokens[tree.open].attrJoin('class', 'seqnotes-tree-head');
    }
    const toggle = state.md.utils.escapeHtml(t('Child rows'));
    for (const group of groups) {
      formatTree(tokens, group.rows, level, treeColumn, toggle, span, (text, row) =>
        warn(t('The level "{0}" is not an integer.', text), tokens[row.open].map?.[0] ?? line),
      );
    }
  }
  const visible = header.cells.filter((cell) => !hidden.has(cell.open));
  if (merges.length > 0 || level !== undefined || groupColumn !== undefined) {
    tokens[start].attrJoin('class', 'seqnotes-item-table');
    const last = visible.at(-1) ?? (groupColumn === undefined ? undefined : header.cells[groupColumn]);
    if (last) {
      tokens[last.open].attrJoin('class', 'seqnotes-table-plain-cell');
      if (visible.length === 0) {
        // Keep the button accessible when the table has no other column to show.
        tokens[last.open].attrJoin('class', 'seqnotes-group-only-head');
        last.inline.children = [span('<span class="seqnotes-group-only-label">'), ...(last.inline.children ?? []), span('</span>')];
      }
      const label = state.md.utils.escapeHtml(t('Show as a plain table'));
      const icon =
        '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 2.5h11v11h-11zM2.5 6h11M2.5 9.75h11M6.5 6v7.5M10 6v7.5" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
      last.inline.children = [
        ...(last.inline.children ?? []),
        span(`<button type="button" class="seqnotes-table-plain-toggle" aria-pressed="false" aria-label="${label}" title="${label}">${icon}</button>`),
      ];
    }
  }
  if (groupColumn !== undefined) {
    tokens[start].attrJoin('class', 'seqnotes-group-table');
    const grouping = { column: groupColumn, colspan: Math.max(1, visible.length), names: names[groupColumn] };
    tokens[start].meta = { ...tokens[start].meta, [TABLE_GROUPING]: grouping };
    const toggle = state.md.utils.escapeHtml(t('Rows of the group'));
    for (const group of groups) {
      headings.set(group.rows[0].open, groupHeading(state.Token, tokens, group, grouping, toggle));
    }
  }
  return warnings;
}

/** Builds a heading for a group and records it on its rows. With no source map, the heading is skipped in row comparison. */
function groupHeading(TokenClass: TokenConstructor, tokens: Token[], group: RowGroup, grouping: TableGrouping, toggle: string): Token[] {
  const first = group.rows[0];
  const rowLevel = tokens[first.open].level;
  const token = (type: string, tag: string, nesting: -1 | 0 | 1, level: number): Token => {
    const result = new TokenClass(type, tag, nesting);
    result.level = rowLevel + level;
    result.block = true;
    return result;
  };
  const tr = token('tr_open', 'tr', 1, 0);
  tr.attrSet('class', 'seqnotes-table-group');
  tr.attrSet('data-seqnotes-group', group.value);
  const td = token('td_open', 'td', 1, 1);
  td.attrSet('colspan', String(grouping.colspan));
  td.attrSet('class', 'seqnotes-table-group-cell');
  const inline = token('inline', '', 0, 2);
  const source = first.cells[grouping.column]?.inline;
  const label = (source?.children ?? []).flatMap((child) => {
    if (child.type === 'footnote_ref') {
      return [];
    }
    if (child.type !== 'html_inline') {
      return [child];
    }
    const content = child.content.replace(/^(<[a-z][\w:-]*)(\s[^]*?)?(\/?>)$/i, (_, tag: string, attrs: string | undefined, close: string) =>
      tag + (attrs ?? '').replace(ATTR_RE, (attr, name: string) =>
        /^(?:id)$/i.test(name) || (/^<a$/i.test(tag) && /^name$/i.test(name)) ? '' : attr,
      ) + close,
    );
    return [content === child.content ? child : htmlInline(TokenClass, content)];
  });
  inline.children = [
    htmlInline(TokenClass, `<button type="button" class="seqnotes-table-group-toggle" aria-expanded="true" aria-label="${toggle}" title="${toggle}"></button>`),
    ...label,
    htmlInline(TokenClass, `<span class="seqnotes-table-group-count">${group.rows.length}</span>`),
  ];
  const heading = [tr, td, inline, token('td_close', 'td', -1, 1), token('tr_close', 'tr', -1, 0)];
  const info: TableRowGroup = { value: group.value, label: (source && textOf(source)) || group.value, heading };
  for (const row of group.rows) {
    const tr = tokens[row.open];
    tr.meta = { ...tr.meta, [TABLE_ROW_GROUP]: info };
  }
  return heading;
}

/** Gives the revision's source rows the current table's grouping, so deleted rows fit the displayed columns. */
export function regroupOldTable(
  TokenClass: TokenConstructor, tokens: Token[], start: number, current: TableGrouping | undefined, toggle: string,
): void {
  const previous = tokens[start].meta?.[TABLE_GROUPING] as TableGrouping | undefined;
  const rows = rowsOf(tokens, start).filter((row) => tokens[row.open].map);
  const header = rows.find((row) => row.head);
  let column: number | undefined;
  if (current) {
    const names = header?.cells.map(columnNames) ?? [];
    const exact = names.findIndex(([source]) => source === current.names[0]);
    column = exact >= 0 ? exact : names.findIndex((aliases) => aliases.some((name) => current.names.includes(name)));
  }
  if (previous?.column === column) {
    return;
  }
  for (const row of rows) {
    if (previous && row.cells[previous.column]) {
      const cell = tokens[row.cells[previous.column].open];
      const classes = String(cell.attrGet('class') ?? '').split(/\s+/).filter((className) => className && className !== 'seqnotes-cell-hidden');
      if (classes.length > 0) {
        cell.attrSet('class', classes.join(' '));
      } else {
        cell.attrs = cell.attrs?.filter(([name]) => name !== 'class') ?? null;
      }
    }
    if (column !== undefined && row.cells[column]) {
      const cell = tokens[row.cells[column].open];
      if (!String(cell.attrGet('class') ?? '').split(/\s+/).includes('seqnotes-cell-hidden')) {
        cell.attrJoin('class', 'seqnotes-cell-hidden');
      }
    }
  }
  if (current && column !== undefined) {
    for (const group of groupsOf(rows.filter((row) => !row.head), column)) {
      groupHeading(TokenClass, tokens, group, { ...current, column }, toggle);
    }
  }
}

function formatTree(
  tokens: Token[], body: Row[], levelColumn: number, treeColumn: number, toggle: string,
  span: (html: string) => Token, warn: (text: string, row: Row) => void,
): void {
  const depths = rowDepths(
    body.map((row) => {
      const text = toAsciiDigits(row.cells[levelColumn]?.inline.content.trim() ?? '');
      if (/^\d+$/.test(text)) {
        return Number(text);
      }
      warn(text, row);
      return undefined;
    }),
  );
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

/** The warnings of the table options in a document's tokens. */
export function tableWarnings(tokens: Token[]): LinkWarning[] {
  return tokens.flatMap((token) => ((token.meta as Record<string, LinkWarning[]> | null)?.[WARNINGS] ?? []));
}
