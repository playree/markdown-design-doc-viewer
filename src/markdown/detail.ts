/**
 * The ranges of the detailed design (`<!-- detail -->` … `<!-- detail:end -->`, or `<!-- detail -->` right before a
 * heading for its section), folded by the preview behind a bar so that the document reads at the level of the basic
 * design. Elsewhere (GitHub) the markers are comments, and the whole text is shown.
 */
import type { Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import { HEADING_ID_PREFIX, slugify } from '../shared/slug';
import { RAW_TEXT, RENDERED_HTML } from './htmlTags';
import type { DiagramInfo, LinkWarning } from './linker';

/** The start of a range, with the text of its bar after a colon (`<!-- detail: SQL -->`). The first comment must fill the line. */
const DETAIL_START_RE = /^[ \t]*<!--[ \t]*detail[ \t]*(?::((?:(?!--!?>)[^\r\n])*))?-->\s*$/;
const DETAIL_END_RE = /^[ \t]*<!--[ \t]*detail:end[ \t]*-->\s*$/;

/** On a deleted diff token, the surviving detail marker or heading that owned the block in the old version. */
export const DELETED_DETAIL_OWNER = 'seqnotesDeletedDetailOwner';

export interface DetailRange {
  /** The index of the token of its start marker. */
  start: number;
  /**
   * The index of the token of its end marker (`explicit`), or of the token after it (a section: the next heading at its
   * level or above, a marker, the end of its column, or the length of the tokens).
   */
  end: number;
  /** Ended by `<!-- detail:end -->`, rather than the section of the heading after its start. */
  explicit: boolean;
  /** The text of its bar, when given. */
  label?: string;
  /** The index of the token of the heading whose section it is, unless `explicit`. */
  heading?: number;
  /** The 0-based line of its start marker. */
  line: number;
  /** The 0-based last line of its content. */
  endLine: number;
  /** The number of lines of its blocks (without the blank lines between them). */
  lines: number;
}

export interface DetailResult {
  ranges: DetailRange[];
  warnings: LinkWarning[];
}

const isRendered = (token: Token): boolean => (token.meta as Record<string, unknown> | null)?.[RENDERED_HTML] === true;

const isEnd = (token: Token): boolean => token.type === 'html_block' && !isRendered(token) && DETAIL_END_RE.test(token.content);

export const isDetailStart = (token: Token): boolean =>
  token.type === 'html_block' && !isRendered(token) && !DETAIL_END_RE.test(token.content) && DETAIL_START_RE.test(token.content);

const isTopLevelHtml = (token: Token): boolean => token.type === 'html_block' && token.level === 0 && !isRendered(token);

// A raw HTML block can contain an opening tag while a different block contains its closing tag. Markdown-it does not
// reflect those containers in its token levels. Ignore comments, text-only elements, and tags whose end can be omitted.
const TAG_ATTRIBUTES = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const HTML_TAG_RE = new RegExp(
  `<!--[\\s\\S]*?(?:-->|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>|$)|<(${RAW_TEXT})(?=[\\s/>])(?!${TAG_ATTRIBUTES}/>)${TAG_ATTRIBUTES}>[\\s\\S]*?(?:</\\1\\s*>|$)|<(/?)([a-z][\\w.:-]*)(?=[\\s/>])(${TAG_ATTRIBUTES})>`,
  'gi',
);
const WITHOUT_REQUIRED_END = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
  'html', 'head', 'body', 'li', 'dt', 'dd', 'p', 'rt', 'rp', 'optgroup', 'option', 'colgroup', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
]);

/** Token boundaries inside a raw HTML container. Complete HTML elements inside a detail range are allowed. */
function htmlInterior(tokens: Token[], warn?: (line: number) => void): Set<number> {
  const inside = new Set<number>();
  const open: string[] = [];
  for (const [i, token] of tokens.entries()) {
    if (open.length > 0) {
      inside.add(i);
    }
    const block = isTopLevelHtml(token);
    // A closing tag written after Markdown text (e.g. "Text.</div>") is an inline token. It can close a raw block,
    // while tags opened only inside the paragraph do not by themselves establish a new raw block boundary.
    const html = block
      ? token.content
      : token.type === 'inline' && token.level === 1 && open.length > 0
        ? token.children?.filter((child) => child.type === 'html_inline').map((child) => child.content).join('\n')
        : undefined;
    if (!html) {
      continue;
    }
    const standalone = block && (isDetailStart(token) || isEnd(token));
    let line = token.map?.[0] ?? 0;
    let lineStart = 0;
    let nextLine = html.indexOf('\n');
    let carried = open.length;
    for (const match of html.matchAll(HTML_TAG_RE)) {
      const [text, , closing, tag, attrs] = match;
      if (warn && block && !standalone && open.length > 0 && (DETAIL_START_RE.test(text) || DETAIL_END_RE.test(text))) {
        // Markdown-it can put a marker on its own line in the same token as the surrounding raw HTML.
        const offset = match.index;
        while (nextLine >= 0 && nextLine < offset) {
          lineStart = nextLine + 1;
          nextLine = html.indexOf('\n', lineStart);
          line++;
        }
        const end = offset + text.length;
        const newline = html.indexOf('\n', end);
        if (html.slice(lineStart, offset).trim() === '' && html.slice(end, newline < 0 ? html.length : newline).trim() === '') {
          warn(line);
        }
      }
      const name = tag?.toLowerCase();
      if (!name || WITHOUT_REQUIRED_END.has(name)) {
        continue;
      }
      if (closing) {
        const last = open.lastIndexOf(name);
        if (last >= 0) {
          open.length = last;
          carried = Math.min(carried, last);
        }
      } else if (!attrs.endsWith('/') || (name !== 'svg' && name !== 'math' && !open.includes('svg') && !open.includes('math'))) {
        open.push(name);
      }
    }
    if (!block) {
      open.length = carried;
    }
  }
  if (open.length > 0) {
    inside.add(tokens.length);
  }
  return inside;
}

/** Whether an HTML comment starting on `line` can be a detail marker, even while it is being typed. */
export function canPlaceDetailMarker(tokens: Token[], line: number): boolean {
  const index = tokens.findIndex((token) => isTopLevelHtml(token) && token.map?.[0] === line);
  return index >= 0 && !htmlInterior(tokens.slice(0, index)).has(index);
}

/**
 * The indexes where the columns of the diagrams shown beside their steps start and end (`renderTokens` slices the
 * tokens there), which a range may not span.
 */
export function columnBoundaries(diagrams: DiagramInfo[]): Set<number> {
  const boundaries = new Set<number>();
  for (const diagram of diagrams.filter((d) => d.paired)) {
    boundaries.add(diagram.fenceIndex);
    boundaries.add(diagram.fenceIndex + 1);
    boundaries.add(diagram.rangeEnd);
  }
  return boundaries;
}

/**
 * The ranges of the detailed design in `tokens`, and the problems of their markers. A start marker followed by an end
 * marker (before another start marker and the end of its column) starts a range up to it. Otherwise, followed by a
 * heading, it starts the range of the section of that heading. A range that cannot be told is not folded.
 */
export function findDetailRanges(tokens: Token[], boundaries: ReadonlySet<number>, t: Translate = formatMessage): DetailResult {
  const ranges: DetailRange[] = [];
  const warnings: LinkWarning[] = [];
  if (!tokens.some((token) => token.type === 'html_block' && !isRendered(token) && token.content.includes('detail'))) {
    return { ranges, warnings };
  }
  /** The end markers of the ranges found. */
  const ends = new Set<number>();
  const lineOf = (token: Token): number => token.map?.[0] ?? 0;
  const stops = (index: number): boolean => boundaries.has(index) || tokens[index].type === 'footnote_block_open';
  const htmlWarning = (line: number): void => {
    warnings.push({ line, message: t('Write the detail markers outside raw HTML elements, and keep each HTML element wholly inside or outside the detail range.') });
  };
  const insideHtml = htmlInterior(tokens, htmlWarning);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const start = isDetailStart(token);
    const end = isEnd(token);
    if (!start && !end) {
      continue;
    }
    if (token.level > 0) {
      warnings.push({ line: lineOf(token), message: t('A detail marker inside a list or blockquote is ignored. Write it at the top level.') });
      continue;
    }
    if (insideHtml.has(i)) {
      htmlWarning(lineOf(token));
      continue;
    }
    if (end) {
      if (!ends.has(i)) {
        warnings.push({ line: lineOf(token), message: t('"<!-- detail:end -->" has no "<!-- detail -->" before it.') });
      }
      continue;
    }

    const label = DETAIL_START_RE.exec(token.content)?.[1]?.trim() || undefined;
    let reason: 'column' | 'nested' | 'unclosed' = 'unclosed';
    let close: number | undefined;
    for (let j = i + 1; j < tokens.length; j++) {
      if (stops(j)) {
        reason = boundaries.has(j) ? 'column' : 'unclosed';
        break;
      }
      const next = tokens[j];
      if (next.level === 0 && !insideHtml.has(j) && isDetailStart(next)) {
        reason = 'nested';
        break;
      }
      if (next.level === 0 && isEnd(next)) {
        close = j;
        break;
      }
    }
    if (close !== undefined) {
      ends.add(close);
      if (!insideHtml.has(close)) {
        ranges.push(range(tokens, i, close, true, label));
      }
      continue;
    }

    // The section of the heading right after it (but the blocks `renderDiff` adds, such as the start of the box of an added heading).
    let heading = i + 1;
    while (heading < tokens.length && !stops(heading) && isRendered(tokens[heading])) {
      heading++;
    }
    const headingToken = tokens[heading];
    if (headingToken && !stops(heading) && headingToken.type === 'heading_open' && headingToken.level === 0) {
      const level = Number(headingToken.tag.slice(1));
      let sectionEnd = heading + 1;
      while (sectionEnd < tokens.length) {
        const next = tokens[sectionEnd];
        if (stops(sectionEnd) || (next.level === 0 && (isDetailStart(next) || isEnd(next) || (next.type === 'heading_open' && Number(next.tag.slice(1)) <= level)))) {
          break;
        }
        sectionEnd++;
      }
      // Before the next block, the diff can insert deletions or open its wrapper. Keep only the preceding wrapper's
      // closing tag and deletions of blocks that were part of this detail in the old document.
      while (sectionEnd - 1 > heading) {
        const previous = tokens[sectionEnd - 1];
        const owner = previous.meta?.[DELETED_DETAIL_OWNER];
        if (!isRendered(previous) || previous.content === '</div>\n' || owner === token || owner === headingToken) {
          break;
        }
        sectionEnd--;
      }
      if (insideHtml.has(sectionEnd)) {
        htmlWarning(lineOf(token));
        continue;
      }
      ranges.push({ ...range(tokens, i, sectionEnd, false, label), heading });
      continue;
    }

    warnings.push({
      line: lineOf(token),
      message:
        reason === 'nested'
          ? t('A detail range cannot contain another one. Write "<!-- detail:end -->" before the next "<!-- detail -->".')
          : reason === 'column'
            ? t('A detail range must end in its column: write "<!-- detail:end -->" before "<!-- link-headings:end -->" or the next diagram with %% @link-headings.')
            : t('"<!-- detail -->" is not closed. Write "<!-- detail:end -->" after the details, or put a heading right after it to fold its section.'),
    });
  }
  return { ranges, warnings: warnings.sort((a, b) => a.line - b.line) };
}

function range(tokens: Token[], start: number, end: number, explicit: boolean, label: string | undefined): DetailRange {
  const line = tokens[start].map?.[0] ?? 0;
  let endLine = tokens[start].map?.[1] ?? line + 1;
  let lines = 0;
  for (const token of tokens.slice(start + 1, end)) {
    if (token.level === 0 && token.nesting !== -1 && token.map) {
      lines += token.map[1] - token.map[0];
      endLine = Math.max(endLine, token.map[1]);
    }
  }
  return { start, end, explicit, ...(label ? { label } : {}), line, endLine: endLine - 1, lines };
}

/** The `id` and the number of the reference (`subId`) of a footnote reference or of its back link. */
type FootnoteMeta = { id: number; subId?: number };

/**
 * Leaves the ranges of the detailed design out of an exported file (`omitDetails`): returns the indexes of the tokens
 * not to render (the ranges with their markers, and the footnotes only they refer to), after taking out what would point
 * into them. The arrows (nodes, parts of wireframes) linked to a heading or row left out are no longer linked, a link
 * written in Markdown to a heading left out is left as its text, and the footnotes left are numbered again from 1. The tokens are
 * changed (`tokens` and `diagrams` are those of one rendering). `cells` are the indexes of other tokens to leave out with
 * them: those of the cells of the columns of the detailed design (`detailCells` in tables.ts).
 */
export function omitDetailRanges(
  tokens: Token[],
  ranges: readonly DetailRange[],
  diagrams: readonly DiagramInfo[],
  footnoteAnchorName: (token: Token) => string,
  cells: Iterable<number> = [],
): Set<number> {
  const omitted = new Set<number>(cells);
  for (const range of ranges) {
    // An end marker is left out with its range; the end of a section is the block after it.
    for (let i = range.start; i < (range.explicit ? range.end + 1 : range.end); i++) {
      omitted.add(i);
    }
  }
  if (omitted.size === 0) {
    return omitted;
  }

  const footnoteBlock = tokens.findIndex((token) => token.type === 'footnote_block_open');
  const footnoteIds = footnoteBlock < 0 ? undefined : omitFootnotes(tokens, omitted, footnoteBlock, footnoteAnchorName);

  // All heading ids, with whether their token was omitted (including headings inside omitted footnotes).
  const headings = new Map<string, boolean>();
  for (const [i, token] of tokens.entries()) {
    const id = token.type === 'heading_open' ? token.attrGet('id') : null;
    if (id !== null) {
      headings.set(String(id), omitted.has(i));
    }
  }

  // What the diagrams highlight: a heading, or the rows of an item table with the number of a part.
  const targets = new Set([...headings].filter(([, leftOut]) => !leftOut).map(([id]) => id));
  for (const diagram of diagrams) {
    diagram.rows.filter((row) => row.target !== undefined && !omitted.has(row.index)).forEach((row) => targets.add(row.target!));
  }
  for (const diagram of diagrams) {
    for (const message of diagram.messages) {
      if (message.target !== undefined && !targets.has(message.target)) {
        message.target = undefined;
        message.numberInHeading = undefined;
      }
    }
    for (const anchor of diagram.anchors ?? []) {
      anchor.firstTarget = diagram.messages.slice(anchor.firstMessage, anchor.endMessage).find((m) => m.target)?.target;
    }
  }

  // Resolve against the original document, in the order of the webview's `scrollToFragment`. A null target is omitted.
  const linkTarget = (href: string): string | null => {
    if (!href.startsWith('#')) {
      return href;
    }
    let name = href.slice(1);
    try {
      name = decodeURIComponent(name);
    } catch {
      // keep the raw fragment
    }
    const footnoteId = footnoteIds?.get(name);
    if (footnoteId !== undefined) {
      return footnoteId === null ? null : footnoteId === name ? href : `#${footnoteId}`;
    }
    const heading = headings.get(HEADING_ID_PREFIX + name) ?? headings.get(HEADING_ID_PREFIX + slugify(name)) ?? headings.get(name);
    return heading === true ? null : href;
  };
  for (const [i, token] of tokens.entries()) {
    if (omitted.has(i) || token.type !== 'inline' || !token.children) {
      continue;
    }
    let unlinked = false;
    token.children = token.children.filter((child) => {
      if (child.type === 'link_open') {
        const href = String(child.attrGet('href') ?? '');
        const target = linkTarget(href);
        unlinked = target === null;
        if (target !== null && target !== href) {
          child.attrSet('href', target);
        }
        return !unlinked;
      }
      if (child.type === 'link_close' && unlinked) {
        unlinked = false;
        return false;
      }
      return true;
    });
  }
  return omitted;
}

/** The footnote references in `token` and its children, at any depth (an inline footnote can refer to another one). */
function footnoteRefs(token: Token): Token[] {
  return (token.children ?? []).flatMap((child) => (child.type === 'footnote_ref' ? [child] : footnoteRefs(child)));
}

/**
 * Leaves out the footnotes only referred to in the tokens `omitted`, and the back links of their references there: adds
 * them to `omitted`, and numbers the footnotes left again in their order. Returns the new fragment ids of the footnotes
 * and their references, by the old id, with null for those left out.
 */
function omitFootnotes(
  tokens: Token[],
  omitted: Set<number>,
  block: number,
  anchorName: (token: Token) => string,
): Map<string, string | null> {
  /** The tokens of each footnote in the block (from its `footnote_open` to its `footnote_close`), by its id. */
  const items = new Map<number, number[]>();
  let item: number[] | undefined;
  for (let i = block + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'footnote_open') {
      item = [];
      items.set((token.meta as FootnoteMeta).id, item);
    }
    item?.push(i);
    if (token.type === 'footnote_close') {
      item = undefined;
    }
  }

  /** The references kept (their `subId`s) of the footnotes they refer to, found from the text kept and then from those footnotes. */
  const refs = new Map<number, number[]>();
  const queue = tokens.slice(0, block).filter((_, i) => !omitted.has(i));
  for (let i = 0; i < queue.length; i++) {
    for (const ref of footnoteRefs(queue[i])) {
      const { id, subId } = ref.meta as FootnoteMeta;
      if (!refs.has(id)) {
        refs.set(id, []);
        // But for what is left out in the footnote too (the cells of the columns of the detailed design of its tables).
        queue.push(...(items.get(id) ?? []).filter((i) => !omitted.has(i)).map((i) => tokens[i]));
      }
      refs.get(id)!.push(subId ?? 0);
    }
  }

  // The footnotes and their references are numbered again in their order: a reference numbered after one left out
  // would otherwise show its number (`[1:1]`) as if there were several.
  const numbers = new Map([...items.keys()].filter((id) => refs.has(id)).map((id, n) => [id, n]));
  const subNumbers = new Map([...refs].map(([id, subs]) => [id, new Map([...subs].sort((a, b) => a - b).map((sub, n) => [sub, n]))]));
  const renumber = (token: Token): void => {
    const meta = token.meta as FootnoteMeta;
    const subId = token.type === 'footnote_open' ? meta.subId : subNumbers.get(meta.id)?.get(meta.subId ?? 0);
    token.meta = { ...meta, id: numbers.get(meta.id), subId };
  };
  // Match the ids rendered by markdown-it-footnote, using its own numbering (including any document prefix).
  const fragmentId = (token: Token): string => {
    const { subId = 0 } = token.meta as FootnoteMeta;
    const prefix = token.type === 'footnote_open' ? 'fn' : 'fnref';
    return prefix + anchorName(token) + (subId > 0 ? `:${subId}` : '');
  };
  const ids = new Map<string, string | null>();
  for (const [id, indexes] of items) {
    for (const i of indexes) {
      const token = tokens[i];
      const hasFragment = token.type === 'footnote_open' || token.type === 'footnote_anchor';
      const oldId = hasFragment ? fragmentId(token) : undefined;
      if (!refs.has(id) || (token.type === 'footnote_anchor' && !subNumbers.get(id)?.has((token.meta as FootnoteMeta).subId ?? 0))) {
        omitted.add(i);
        if (oldId !== undefined) {
          ids.set(oldId, null);
        }
      } else if (oldId !== undefined) {
        renumber(token);
        ids.set(oldId, fragmentId(token));
      }
    }
  }
  for (const token of tokens.filter((_, i) => !omitted.has(i))) {
    footnoteRefs(token).forEach(renumber);
  }
  if (refs.size === 0) {
    for (let i = block; i < tokens.length; i++) {
      omitted.add(i);
      if (tokens[i].type === 'footnote_block_close') {
        break;
      }
    }
  }
  return ids;
}
