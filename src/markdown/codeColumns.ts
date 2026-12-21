/**
 * The columns of the characters of code blocks, as in a terminal: two for a wide character (such as Japanese), one for the
 * others. The preview lays the characters on them (`alignCodeColumns`), and the boxes drawn with box-drawing characters
 * whose right border is not at the column of their top are warned of (`boxBorderProblems`), with a quick fix
 * (src/authoring/authoring.ts).
 */
import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import type { RenderEnv } from './render';

/** The main ranges of the wide and fullwidth characters (East Asian Width W and F), sorted. */
const WIDE_RANGES: readonly [number, number][] = [
  [0x1100, 0x115f], // Hangul Jamo
  [0x2e80, 0x303e], // CJK radicals, punctuation
  [0x3041, 0x33ff], // Kana, CJK symbols
  [0x3400, 0x4dbf], // CJK Extension A
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0xa000, 0xa4cf], // Yi
  [0xac00, 0xd7a3], // Hangul syllables
  [0xf900, 0xfaff], // CJK Compatibility Ideographs
  [0xfe30, 0xfe4f], // CJK Compatibility Forms
  [0xff00, 0xff60], // Fullwidth forms
  [0xffe0, 0xffe6],
  [0x1f200, 0x1f2ff], // Enclosed ideographs (the emoji are told by Emoji_Presentation)
  [0x20000, 0x3fffd], // CJK Extensions B and later
];

const EMOJI_RE = /^\p{Emoji_Presentation}$/u;
const ZERO_WIDTH_RE = /^[\p{M}\p{Cf}]$/u;

/** Whether the character takes two columns in a terminal (East Asian Width W or F, approximately). */
export function isWideChar(char: string): boolean {
  const codePoint = char.codePointAt(0)!;
  return WIDE_RANGES.some(([from, to]) => codePoint >= from && codePoint <= to) || EMOJI_RE.test(char);
}

/** The columns that the character takes in a terminal: none for a combining mark or a format character (ZWJ). */
const columnsOf = (char: string): number => (ZERO_WIDTH_RE.test(char) ? 0 : isWideChar(char) ? 2 : 1);

/** The columns that the text takes in a terminal. */
export function textColumns(text: string): number {
  let columns = 0;
  for (const char of text) {
    columns += columnsOf(char);
  }
  return columns;
}

const hasWideChar = (text: string): boolean => {
  for (const char of text) {
    if (isWideChar(char)) {
      return true;
    }
  }
  return false;
};

// A tag (left as it is: its attributes may hold the non-ASCII name of a language), a run of box-drawing characters, or a
// word (between spaces, tags and box-drawing characters). Read the whole word before checking whether it needs a span:
// searching for a non-ASCII character within this pattern would backtrack over long ASCII words.
const CODE_RUN_RE = /(<[^>]*>)|([\u2500-\u257f]+)|[^ \t\r\n<\u2500-\u257f]+/gu;
const NON_ASCII_RE = /[^\x00-\x7f]/;
/** An entity of the escaped code, which shows one character. */
const ENTITY_RE = /&(?:#\d+|#x[\da-f]+|[a-z]+);/gi;

const BOX_DRAWING_RE = /[\u2500-\u257f]/;

/** Whether the characters of a code block are laid on columns: when it has a wide or a box-drawing character. */
const needsColumns = (text: string): boolean => BOX_DRAWING_RE.test(text) || hasWideChar(text);

/**
 * Lays the characters of a code block on the columns of a terminal, so that the lines drawn with box-drawing characters
 * (or `|` and `-`) around Japanese text line up whatever font draws them: when the block has a wide or a box-drawing
 * character, wraps each word with a non-ASCII character in a span as wide as the columns it takes, two for a wide
 * character and one for the others (`--seqnotes-cols`, webview/preview.css), over which its characters are spread, and
 * each box-drawing character in a span of one column, which centers it and cuts what overflows: a Japanese font draws
 * them two columns wide, and their lines still meet. The words are not split, so that they can still be found in the page
 * (but not across the spaces next to them). `html` is the HTML of the block (escaped or highlighted). The copied text is
 * unchanged.
 */
export function alignCodeColumns(html: string): string {
  if (!needsColumns(html)) {
    return html;
  }
  return html.replace(CODE_RUN_RE, (match, tag: string | undefined, box: string | undefined) => {
    if (tag !== undefined) {
      return match;
    }
    if (box !== undefined) {
      return Array.from(box, (char) => `<span class="seqnotes-box">${char}</span>`).join('');
    }
    if (!NON_ASCII_RE.test(match)) {
      return match;
    }
    return `<span class="seqnotes-cols" style="--seqnotes-cols:${textColumns(match.replace(ENTITY_RE, '_'))}">${match}</span>`;
  });
}

const TOP_RIGHT = '┐┓╗╖╕╮';
const BOTTOM_RIGHT = '┘┛╝╜╛╯';
const TOP_LEFT = '┌┏╔╓╒╭';
const TOP_RIGHT_RE = /[┐┓╗╖╕╮]/;
/** What fills a line up to its right border, added or removed to move it. */
const FILLERS = ' ─━═┄┅┈┉╌╍';
const isBoxDrawing = (char: string): boolean => char >= '\u2500' && char <= '\u257f';

/** An edit of a line of a code block that moves its right border: at a UTF-16 offset, removes characters and inserts others. */
export interface BorderFix {
  at: number;
  remove: number;
  insert: string;
}

export interface BorderProblem {
  /** The 0-based line in the code block. */
  line: number;
  /** The column of its right border (the columns of the line up to it). */
  column: number;
  /** The column of the right border at the top of its box. */
  expected: number;
  /** Moves the border by the fillers before it, when there are enough of them to remove. */
  fix?: BorderFix;
}

function borderFix(text: string, border: number, column: number, expected: number): BorderFix | undefined {
  const filler = text[border - 1];
  if (filler === undefined || !FILLERS.includes(filler)) {
    return undefined;
  }
  if (expected > column) {
    return { at: border, remove: 0, insert: filler.repeat(expected - column) };
  }
  let start = border;
  while (start > 0 && text[start - 1] === filler) {
    start--;
  }
  // At least one filler is kept, so that the border does not touch the text.
  const remove = column - expected;
  return border - start > remove ? { at: border - remove, remove, insert: '' } : undefined;
}

/** How far (in columns) from the right border of its box a border is taken as its right border drawn at the wrong column. */
const MAX_SHIFT = 4;

interface Border {
  /** Its UTF-16 offset in the line. */
  index: number;
  char: string;
  /** The columns of the line up to it. */
  column: number;
}

/** The box-drawing characters of a line that can be a right border (not the horizontal lines), with the columns up to them. */
function bordersOf(text: string): Border[] {
  const borders: Border[] = [];
  let column = 0;
  let index = 0;
  for (const char of text) {
    column += columnsOf(char);
    if (isBoxDrawing(char) && !FILLERS.includes(char)) {
      borders.push({ index, char, column });
    }
    index += char.length;
  }
  return borders;
}

/**
 * The lines of a code block whose right border is not at the column of the right border at the top of their box, with a
 * wide character counted as two columns and the others as one: a box starts at a line ending with a top right corner
 * (`┐`) after a top left one (`┌`), and ends at the line with a bottom right corner (`┘`) at its right border. A line of
 * the box is fine with a border at that column, whatever follows it (a box or a line beside it). Without, the border
 * nearest to it (by at most `MAX_SHIFT` columns, and right of the left border of the box) is taken as its right border
 * drawn at the wrong column. A new row of top corners starts a new box even if the previous bottom was too far from
 * its expected column. A top beside a row of an existing box does not replace that box. The lines without a border
 * near it, and those with a tab, are not checked.
 */
export function boxBorderProblems(content: string): BorderProblem[] {
  const problems: BorderProblem[] = [];
  if (!TOP_RIGHT_RE.test(content)) {
    return problems;
  }
  let expected: number | undefined;
  // The column of the left border of the box: the borders up to it are not its right border.
  let left = 0;
  content.split('\n').forEach((line, index) => {
    const text = line.trimEnd();
    if (text.includes('\t')) {
      return;
    }
    if (text === '') {
      expected = undefined;
      return;
    }
    const borders = bordersOf(text);
    const last = borders.at(-1);
    const topLeft = borders.filter((border) => TOP_LEFT.includes(border.char)).at(-1);
    if (last && topLeft && last.index + last.char.length === text.length && TOP_RIGHT.includes(last.char) &&
        (expected === undefined || TOP_LEFT.includes(borders[0].char))) {
      expected = last.column;
      left = topLeft.column;
      return;
    }
    if (expected === undefined) {
      return;
    }
    const target = expected;
    const nearest = borders.filter((border) => border.column > left).reduce<Border | undefined>(
      (best, border) => (Math.abs(border.column - target) < Math.abs((best?.column ?? Infinity) - target) ? border : best),
      undefined,
    );
    if (!nearest || Math.abs(nearest.column - expected) > MAX_SHIFT) {
      return;
    }
    if (nearest.column !== expected) {
      const fix = borderFix(text, nearest.index, nearest.column, expected);
      problems.push({ line: index, column: nearest.column, expected, ...(fix ? { fix } : {}) });
    }
    if (BOTTOM_RIGHT.includes(nearest.char)) {
      expected = undefined;
    }
  });
  return problems;
}

/** The code blocks that are checked and laid on columns: the indented ones and the fences, but for the diagrams. */
const isCodeBlock = (token: Token): boolean =>
  token.type === 'code_block' || (token.type === 'fence' && token.info.trim().split(/\s+/)[0] !== 'mermaid');

/** The problems of the right borders of a code block (`boxBorderProblems`), with the line of the document where its code starts. */
export function codeBlockBorders(token: Token): { start: number; problems: BorderProblem[] } | undefined {
  if (!isCodeBlock(token) || !token.map) {
    return undefined;
  }
  const problems = boxBorderProblems(token.content);
  return problems.length > 0 ? { start: token.map[0] + (token.type === 'fence' ? 1 : 0), problems } : undefined;
}

const WARNINGS = 'seqNotesCodeWarnings';

interface CodeWarning {
  line: number;
  message: string;
}

/** The warnings of the right borders of the code blocks, found when they are parsed. */
export function codeBlockWarnings(tokens: Token[]): CodeWarning[] {
  return tokens.flatMap((token) => ((token.meta as Record<string, CodeWarning[]> | null)?.[WARNINGS] ?? []));
}

/** Lays the characters of the code blocks (fenced or indented) on columns (`alignCodeColumns`), and checks their boxes. */
export function codeColumns(md: MarkdownIt): void {
  for (const type of ['fence', 'code_block']) {
    const render = md.renderer.rules[type]!;
    md.renderer.rules[type] = (tokens, idx, options, env, self) => {
      const html = render(tokens, idx, options, env, self);
      return isCodeBlock(tokens[idx]) && needsColumns(tokens[idx].content) ? alignCodeColumns(html) : html;
    };
  }
  md.core.ruler.push('seqnotes_code_borders', (state: StateCore) => {
    const t: Translate = (state.env as RenderEnv | undefined)?.t ?? formatMessage;
    for (const token of state.tokens) {
      const borders = codeBlockBorders(token);
      if (borders) {
        const warnings = borders.problems.map(({ line, column, expected }) => ({
          line: borders.start + line,
          message: t(
            'The right border of this line is at column {0}, not at column {1} as at the top of the box. A wide character (such as Japanese) takes two columns, and the others one.',
            column,
            expected,
          ),
        }));
        token.meta = { ...token.meta, [WARNINGS]: warnings };
      }
    }
  });
}
