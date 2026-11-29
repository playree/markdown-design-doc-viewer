/**
 * The ranges of the detailed design (`<!-- detail -->` … `<!-- detail:end -->`, or `<!-- detail -->` right before a
 * heading for its section), folded by the preview behind a bar so that the document reads at the level of the basic
 * design. Elsewhere (GitHub) the markers are comments, and the whole text is shown.
 */
import type { Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import { RENDERED_HTML } from './htmlTags';
import type { DiagramInfo, LinkWarning } from './linker';

/** The start of a range, with the text of its bar after a colon (`<!-- detail: SQL -->`). Not `detail:end`. */
export const DETAIL_START_RE = /^\s*<!--\s*detail(?:\s*:\s*([\s\S]*?))?\s*-->\s*$/;
export const DETAIL_END_RE = /^\s*<!--\s*detail:end\s*-->\s*$/;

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

const isStart = (token: Token): boolean => token.type === 'html_block' && !isRendered(token) && !DETAIL_END_RE.test(token.content) && DETAIL_START_RE.test(token.content);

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
  /** The end markers of the ranges found. */
  const ends = new Set<number>();
  const lineOf = (token: Token): number => token.map?.[0] ?? 0;
  const stops = (index: number): boolean => boundaries.has(index) || tokens[index].type === 'footnote_block_open';

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const start = isStart(token);
    const end = isEnd(token);
    if (!start && !end) {
      continue;
    }
    if (token.level > 0) {
      warnings.push({ line: lineOf(token), message: t('A detail marker inside a list or blockquote is ignored. Write it at the top level.') });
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
      if (next.level === 0 && isStart(next)) {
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
      ranges.push(range(tokens, i, close, true, label));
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
        if (stops(sectionEnd) || (next.level === 0 && (isStart(next) || isEnd(next) || (next.type === 'heading_open' && Number(next.tag.slice(1)) <= level)))) {
          break;
        }
        sectionEnd++;
      }
      // The blocks `renderDiff` adds before the end belong after it: a deleted block, or the start of the box of a changed
      // one, which is ended after it (but not the end of the box of a block of the section).
      while (sectionEnd - 1 > heading && isRendered(tokens[sectionEnd - 1]) && tokens[sectionEnd - 1].content !== '</div>\n') {
        sectionEnd--;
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
  return { ranges, warnings };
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
