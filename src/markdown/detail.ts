/**
 * The ranges of the detailed design (`<!-- detail -->` … `<!-- detail:end -->`, or `<!-- detail -->` right before a
 * heading for its section), folded by the preview behind a bar so that the document reads at the level of the basic
 * design. Elsewhere (GitHub) the markers are comments, and the whole text is shown.
 */
import type { Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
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
