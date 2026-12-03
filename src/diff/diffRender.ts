/**
 * Renders a document with its differences from a revision (from git): the blocks added, changed and deleted since,
 * marked for the webview, which shows the words changed in a block (webview/diff.ts). No dependency on vscode or Node.
 */
import { diffArrays } from 'diff';
import markdownit, { type MarkdownIt, type Token } from 'markdown-it';
import { columnBoundaries, DELETED_DETAIL_OWNER, findDetailRanges, isDetailStart, type DetailRange } from '../markdown/detail';
import { isMermaidFence, linkDiagrams } from '../markdown/linker';
import { RENDERED_HTML, renderTokens, type RenderEnv } from '../markdown/render';
import { regroupOldTable, TABLE_GROUPING, TABLE_ROW_GROUP, type TableGrouping, type TableRowGroup } from '../markdown/tables';
import { formatMessage } from '../shared/l10n';
import { similarity, wordSegmenter } from './textDiff';

/** `data-seqnotes-diff` of a block. A changed one has `data-seqnotes-diff-old`, the index of the revision's block in `DiffRender.old`. */
export type DiffMark = 'added' | 'changed' | 'deleted';

export interface DiffStats {
  added: number;
  changed: number;
  deleted: number;
}

export interface DiffRender {
  html: string;
  /** HTML of the revision's blocks that changed, by `data-seqnotes-diff-old`. */
  old: string[];
  stats: DiffStats;
}

/** Two blocks of a kind are the same block changed when they have this much in common (`similarity`). */
const SIMILAR = 0.4;

/** Blocks compared item by item: their items or rows are added, changed or deleted, rather than the whole block. */
const CONTAINERS = new Set(['bullet_list_open', 'ordered_list_open', 'table_open']);

/** Blocks whose renderer leaves out the attributes of their token: they are marked by a <div> around them. */
const WRAPPED = new Set(['fence', 'html_block', 'front_matter']);

/** A mermaid block has the attributes (`mermaidFence` in render.ts), and must stay a block of its own to be laid out with its steps. */
const isWrapped = (token: Token): boolean => WRAPPED.has(token.type) && !isMermaidFence(token);

/**
 * true for an HTML block of comments only (such as `<!-- link-headings:end -->`), which shows nothing. Read without a
 * regular expression, which would take exponential time on many comments followed by something else.
 */
function isCommentsOnly(html: string): boolean {
  let s = html.trim();
  if (!s.startsWith('<!--')) {
    return false;
  }
  while (s.startsWith('<!--')) {
    // A comment ends at its first `-->`, as in HTML.
    const end = s.indexOf('-->', 4);
    if (end < 0) {
      return false;
    }
    s = s.slice(end + 3).trimStart();
  }
  return s === '';
}

/** A list item's marker, left out of the comparison so that numbering the items again does not change them. */
const LIST_MARKER_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]?/;

/** Blocks whose spaces are part of their content. In the others, wrapping the lines again is not a change. */
const SPACED = new Set(['fence', 'mermaid', 'code_block', 'html_block']);

/**
 * Beyond this many pairs of removed and added blocks in one place, they are not compared word by word (only
 * lists, tables and diagrams of a kind are taken as changed), so that a document rewritten does not take long.
 */
const MAX_COMPARED_PAIRS = 2500;

/** A block of a document: its tokens `[start, end)`. */
interface Unit {
  start: number;
  end: number;
  /** Its source, compared with the other document's blocks. */
  key: string;
  kind: string;
  /**
   * A block that shows nothing (comments, or the front matter when hidden): it keeps the place of the blocks around
   * it (e.g. the end of the steps of a diagram), but its changes are not shown.
   */
  hidden: boolean;
}

type Op =
  | { type: 'equal'; before: Unit; after: Unit }
  | { type: 'added'; after: Unit }
  | { type: 'changed'; before: Unit; after: Unit }
  | { type: 'deleted'; before: Unit };

function kindOf(token: Token): string {
  if (token.type === 'heading_open') {
    return token.tag;
  }
  if (token.type === 'fence') {
    return isMermaidFence(token) ? 'mermaid' : 'fence';
  }
  return token.type;
}

/** The blocks at `level` among `tokens[start, end)`: the top-level ones, or the items of a list or the rows of a table. */
function unitsOf(tokens: Token[], lines: string[], start: number, end: number, level: number, env: RenderEnv): Unit[] {
  const units: Unit[] = [];
  for (let i = start; i < end; ) {
    const token = tokens[i];
    if (token.level !== level || token.nesting === -1 || !token.block) {
      i++;
      continue;
    }
    let close = i;
    if (token.nesting === 1) {
      while (close < end && !(tokens[close].level === level && tokens[close].nesting === -1)) {
        close++;
      }
    }
    if (token.map) {
      const kind = kindOf(token);
      let key = lines.slice(token.map[0], token.map[1]).join('\n');
      if (token.type === 'list_item_open') {
        key = key.replace(LIST_MARKER_RE, '');
      }
      key = SPACED.has(kind) ? key.trimEnd() : key.replace(/\s+/g, ' ').trim();
      const hidden = (token.type === 'html_block' && isCommentsOnly(token.content)) || (token.type === 'front_matter' && env.frontMatter === false);
      units.push({ start: i, end: close + 1, key, kind, hidden });
    }
    i = close + 1;
  }
  return units;
}

/** The blocks of both documents in the order of the new one, each deleted block before the block that followed it. */
function align(before: Unit[], after: Unit[], alike: (a: Unit, b: Unit, compareText: boolean) => boolean): Op[] {
  const ops: Op[] = [];
  let removed: Unit[] = [];
  let added: Unit[] = [];
  const flush = (): void => {
    // Pairs the removed and added blocks that are the same block changed, keeping their order.
    const pairs: [number, number][] = [];
    const compareText = removed.length * added.length <= MAX_COMPARED_PAIRS;
    let next = 0;
    added.forEach((b, j) => {
      const i = removed.findIndex((a, k) => k >= next && alike(a, b, compareText));
      if (i >= 0) {
        pairs.push([i, j]);
        next = i + 1;
      }
    });
    let i = 0;
    let j = 0;
    for (const [pi, pj] of [...pairs, [removed.length, added.length] as [number, number]]) {
      while (i < pi) {
        ops.push({ type: 'deleted', before: removed[i++] });
      }
      while (j < pj) {
        ops.push({ type: 'added', after: added[j++] });
      }
      if (pi < removed.length) {
        ops.push({ type: 'changed', before: removed[pi], after: added[pj] });
        i = pi + 1;
        j = pj + 1;
      }
    }
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  for (const change of diffArrays(
    before.map((u) => u.key),
    after.map((u) => u.key),
  )) {
    if (change.removed) {
      removed.push(...before.slice(i, (i += change.count)));
    } else if (change.added) {
      added.push(...after.slice(j, (j += change.count)));
    } else {
      flush();
      for (let k = 0; k < change.count; k++) {
        ops.push({ type: 'equal', before: before[i++], after: after[j++] });
      }
    }
  }
  flush();
  return ops;
}

export function renderDiff(md: MarkdownIt, beforeSource: string, afterSource: string, env: RenderEnv = {}): DiffRender {
  const segmenter = wordSegmenter();
  const alike = (a: Unit, b: Unit, compareText: boolean): boolean =>
    a.kind === b.kind && (CONTAINERS.has(a.kind) || a.kind === 'mermaid' || (compareText && similarity(a.key, b.key, segmenter) >= SIMILAR));
  // Without source lines (`forExport`), so that the revision's blocks do not take part in the editor sync, and with
  // other ids for its footnotes (`docId`), which would be taken for those of the document.
  // The wireframes are those of the document: their files are not compared.
  const beforeEnv: RenderEnv = {
    resolveResource: env.resolveResource,
    t: env.t,
    frontMatter: env.frontMatter,
    headingNumbers: env.headingNumbers,
    messageWrapWidth: env.messageWrapWidth,
    wireframes: env.wireframes,
    forExport: true,
    docId: 'seqnotes-old',
  };
  const beforeTokens = md.parse(beforeSource, beforeEnv);
  const afterTokens = md.parse(afterSource, env);
  for (const token of beforeTokens) {
    // Not targets of links nor of the contents, and not in conflict with the ids of the document.
    if (token.type === 'heading_open' && token.attrs) {
      token.attrs = token.attrs.filter(([name]) => name !== 'id');
    }
  }
  const beforeLines = beforeSource.split(/\r\n?|\n/);
  const afterLines = afterSource.split(/\r\n?|\n/);
  const afterBlocks = unitsOf(afterTokens, afterLines, 0, afterTokens.length, 0, env);
  const blocks = align(
    unitsOf(beforeTokens, beforeLines, 0, beforeTokens.length, 0, beforeEnv),
    afterBlocks,
    alike,
  );
  // Old detail blocks, with the marker or heading that survived when one could be matched.
  const detailOwners = new Map<number, Token | undefined>();
  const detailsAt = new Map<number, DetailRange>();
  if (blocks.some((op) => op.type === 'deleted' && !op.before.hidden) && afterTokens.some(isDetailStart)) {
    const { diagrams } = linkDiagrams(afterTokens);
    for (const range of findDetailRanges(afterTokens, columnBoundaries(diagrams)).ranges) {
      // Insertions go before the token at the index, including at the end of the range.
      for (let i = range.start + 1; i <= range.end; i++) {
        detailsAt.set(i, range);
      }
    }
    if (detailsAt.size > 0 && beforeTokens.some(isDetailStart)) {
      const surviving = new Map<number, Token>();
      for (const op of blocks) {
        if (op.type === 'equal' || op.type === 'changed') {
          surviving.set(op.before.start, afterTokens[op.after.start]);
        }
      }
      const { diagrams } = linkDiagrams(beforeTokens);
      for (const range of findDetailRanges(beforeTokens, columnBoundaries(diagrams)).ranges) {
        // The heading is more specific than the marker when several ranges have the same label.
        const heading = range.heading === undefined ? undefined : surviving.get(range.heading);
        const owner = heading ?? surviving.get(range.start);
        for (let i = range.start + 1; i < range.end; i++) {
          detailOwners.set(i, owner);
        }
      }
    }
  }

  const old: string[] = [];
  const stats: DiffStats = { added: 0, changed: 0, deleted: 0 };
  /** Tokens to add before the token at an index of `afterTokens` (or at its end). */
  const inserted = new Map<number, Token[]>();
  const insert = (index: number, token: Token): void => {
    const at = inserted.get(index);
    if (at) {
      at.push(token);
    } else {
      inserted.set(index, [token]);
    }
  };
  const htmlToken = (content: string, level: number): Token => {
    const token = new markdownit.Token('html_block', '', 0);
    token.content = content;
    token.block = true;
    token.level = level;
    // Its images, if any, are resolved by `renderBefore`.
    token.meta = { [RENDERED_HTML]: true };
    return token;
  };
  const wrapped = (mark: DiffMark, html: string): string => `<div class="seqnotes-diff-block" data-seqnotes-diff="${mark}">\n${html}</div>\n`;

  const renderBefore = (unit: Unit): string => md.renderer.render(beforeTokens.slice(unit.start, unit.end), md.options, beforeEnv);

  /** Places removed rows within the group they belonged to, or under the heading of a removed group. */
  const compareGroupedRows = (ops: Op[], rows: Unit[], table: Unit, columns: number): void => {
    const oldGroup = (row: Unit): TableRowGroup | undefined => beforeTokens[row.start].meta?.[TABLE_ROW_GROUP] as TableRowGroup | undefined;
    const newGroup = (index: number): TableRowGroup | undefined => afterTokens[index]?.meta?.[TABLE_ROW_GROUP] as TableRowGroup | undefined;
    const ranges = new Map<TableRowGroup, { start: number; end: number }>();
    for (const row of rows) {
      const group = newGroup(row.start);
      if (!group) {
        continue;
      }
      const range = ranges.get(group);
      if (range) {
        range.end = row.end;
      } else {
        ranges.set(group, { start: row.start - group.heading.length, end: row.end });
      }
    }
    const matches = new Map<TableRowGroup, Set<TableRowGroup>>();
    const claimed = new Set<TableRowGroup>();
    for (const op of ops) {
      if (op.type === 'equal' || op.type === 'changed') {
        const old = oldGroup(op.before);
        const next = newGroup(op.after.start);
        if (old && next && old.value === next.value) {
          const groups = matches.get(old) ?? new Set<TableRowGroup>();
          groups.add(next);
          matches.set(old, groups);
          claimed.add(next);
        }
      }
    }

    // A table without source body rows has no tbody to insert deletions into.
    const end = ranges.size > 0 ? rows.at(-1)!.end : table.end - 1;
    const removed = new Map<TableRowGroup, { at: number; rows: Token[] }>();
    const place = (unit: Unit, rendered: Token, index: number, previous: Unit | undefined): void => {
      const old = oldGroup(unit);
      if (!old) {
        insert(index, rendered);
        return;
      }
      const next = newGroup(index);
      const prior = previous && newGroup(previous.start);
      const matched = matches.get(old);
      // A repeated value can belong to separate runs. Keep a completely removed run separate from an already matched one.
      const fits = (group: TableRowGroup): boolean => matched ? matched.has(group) : !claimed.has(group) && old.value === group.value;
      if (next && fits(next)) {
        insert(index, rendered);
      } else if (prior && fits(prior)) {
        insert(ranges.get(prior)!.end, rendered);
      } else if (matched) {
        insert(ranges.get(matched.values().next().value!)!.end, rendered);
      } else {
        const nextRange = next && ranges.get(next)!;
        const at = nextRange ? (nextRange.start + next!.heading.length === index ? nextRange.start : nextRange.end) : end;
        const group = removed.get(old) ?? { at, rows: [] as Token[] };
        group.rows.push(rendered);
        removed.set(old, group);
      }
    };

    const bodyLevel = afterTokens[table.start].level + 1;
    const needsBody = ranges.size === 0 && ops.some((op) => op.type === 'deleted' && oldGroup(op.before));
    if (needsBody) {
      insert(end, htmlToken('<tbody>\n', bodyLevel));
    }
    compare(ops, end, bodyLevel + 1, place);
    // Insert these after deletions in surviving groups that end at the same position.
    for (const [group, { at, rows: deleted }] of removed) {
      group.heading[0].attrJoin('class', 'seqnotes-table-group-deleted');
      group.heading[1].attrSet('colspan', String(columns));
      insert(at, htmlToken(md.renderer.render(group.heading, md.options, beforeEnv), bodyLevel + 1));
      for (const row of deleted) {
        insert(at, row);
      }
    }
    if (needsBody) {
      insert(end, htmlToken('</tbody>\n', bodyLevel));
    }
  };

  const mark = (unit: Unit, value: DiffMark, oldIndex?: number): void => {
    const token = afterTokens[unit.start];
    if (isWrapped(token)) {
      const attrs = oldIndex === undefined ? '' : ` data-seqnotes-diff-old="${oldIndex}"`;
      insert(unit.start, htmlToken(`<div class="seqnotes-diff-block" data-seqnotes-diff="${value}"${attrs}>\n`, token.level));
      insert(unit.end, htmlToken('</div>\n', token.level));
      return;
    }
    token.attrSet('data-seqnotes-diff', value);
    if (oldIndex !== undefined) {
      token.attrSet('data-seqnotes-diff-old', String(oldIndex));
    }
  };

  /** Numbers the items of an ordered list, so that a deleted item put among them does not number them again. */
  const numberItems = (tokens: Token[], list: Unit, items: Unit[]): void => {
    const start = Number(tokens[list.start].attrGet('start') ?? 1);
    items.forEach((item, i) => tokens[item.start].attrSet('value', String(start + i)));
  };

  /** Marks the blocks of `after` against those of `before`, which are at `level` of their tokens. */
  const compare = (
    ops: Op[], end: number, level: number,
    placeDeleted?: (unit: Unit, rendered: Token, index: number, previous: Unit | undefined) => void,
  ): void => {
    // A deleted block goes before the block after it, or after the last block.
    let deleted: Unit[] = [];
    let previous: Unit | undefined;
    const flushDeleted = (index: number): void => {
      const range = level === 0 ? detailsAt.get(index) : undefined;
      const endHeading = range?.end === index && range.heading !== undefined ? afterTokens[range.heading] : undefined;
      const outside: Token[] = [];
      for (const unit of deleted) {
        const token = beforeTokens[unit.start];
        let html: string;
        if (isWrapped(token)) {
          html = wrapped('deleted', renderBefore(unit));
        } else {
          token.attrSet('data-seqnotes-diff', 'deleted');
          html = renderBefore(unit);
        }
        const rendered = htmlToken(html, level);
        const detailOwner = detailOwners.get(unit.start);
        if (detailOwner) {
          rendered.meta = { ...rendered.meta, [DELETED_DETAIL_OWNER]: detailOwner };
        }
        const inDetail = range && endHeading
          ? detailOwner === endHeading || detailOwner === afterTokens[range.start]
          : detailOwners.has(unit.start);
        if (placeDeleted) {
          placeDeleted(unit, rendered, index, previous);
        } else if (range && !inDetail) {
          // Keep basic design visible, and preserve the order of all deletions outside an implicit range's end.
          if (index === range.end) {
            outside.push(rendered);
          } else {
            insert(range.start, rendered);
          }
        } else {
          insert(index, rendered);
        }
        stats.deleted++;
      }
      // The section parser closes an implicit range before trailing deletions that did not belong to it.
      for (const token of outside) {
        insert(range?.explicit ? index + 1 : index, token);
      }
      deleted = [];
    };
    for (const op of ops) {
      if (op.type === 'deleted') {
        if (!op.before.hidden) {
          deleted.push(op.before);
        }
        continue;
      }
      flushDeleted(op.after.start);
      previous = op.after;
      if (op.after.hidden) {
        continue;
      }
      if (op.type === 'added') {
        mark(op.after, 'added');
        stats.added++;
      } else if (op.type === 'changed') {
        const kind = op.after.kind;
        if (CONTAINERS.has(kind)) {
          // The items of a list, or the rows of a table (in its head and body).
          const depth = kind === 'table_open' ? 2 : 1;
          const beforeItems = unitsOf(beforeTokens, beforeLines, op.before.start + 1, op.before.end - 1, level + depth, beforeEnv);
          const afterItems = unitsOf(afterTokens, afterLines, op.after.start + 1, op.after.end - 1, level + depth, env);
          if (kind === 'ordered_list_open') {
            numberItems(beforeTokens, op.before, beforeItems);
            numberItems(afterTokens, op.after, afterItems);
          }
          const items = align(beforeItems, afterItems, alike);
          const grouping = afterTokens[op.after.start].meta?.[TABLE_GROUPING] as TableGrouping | undefined;
          if (grouping || beforeTokens[op.before.start].meta?.[TABLE_GROUPING]) {
            const toggle = md.utils.escapeHtml((env.t ?? formatMessage)('Rows of the group'));
            regroupOldTable(markdownit.Token, beforeTokens, op.before.start, grouping, toggle);
          }
          if (grouping) {
            compareGroupedRows(items, afterItems, op.after, grouping.colspan);
          } else {
            compare(items, afterItems.at(-1)?.end ?? 0, level + depth);
          }
        } else {
          old.push(renderBefore(op.before));
          mark(op.after, 'changed', old.length - 1);
          const from = beforeTokens[op.before.start].meta?.[TABLE_ROW_GROUP] as TableRowGroup | undefined;
          const to = afterTokens[op.after.start].meta?.[TABLE_ROW_GROUP] as TableRowGroup | undefined;
          if (from && to && from.value !== to.value) {
            const token = afterTokens[op.after.start];
            const blank = (env.t ?? formatMessage)('(blank)');
            const sameLabel = from.label === to.label;
            token.attrSet('data-seqnotes-group-from', (sameLabel ? from.value : from.label) || blank);
            token.attrSet('data-seqnotes-group-to', (sameLabel ? to.value : to.label) || blank);
          }
          stats.changed++;
        }
      }
    }
    flushDeleted(end);
  };

  compare(blocks, afterBlocks.at(-1)?.end ?? 0, 0);

  const tokens: Token[] = [];
  for (let i = 0; i <= afterTokens.length; i++) {
    tokens.push(...(inserted.get(i) ?? []));
    if (i < afterTokens.length) {
      tokens.push(afterTokens[i]);
    }
  }
  return { html: renderTokens(md, tokens, env), old, stats };
}
