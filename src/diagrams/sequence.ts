/**
 * Minimal parser for mermaid `sequenceDiagram` sources.
 * Only extracts what the preview needs: the messages (arrows) in drawing order,
 * their source line and `autonumber` number, any `%% @ref` or `%% @ref-pair` directive
 * attached to them and the `%% @link-headings` marker that opts the diagram into the side-by-side layout.
 * Also the notes that label a place of the diagram (`Note over A: Ⓒ`, `else Ⓒ Error`, `%% @anchor`) and the notes that
 * jump to such a label (`Note over A: … → Ⓒ`, `%% @goto`).
 */
import { isYamlMap, parseYaml } from '@mermaid-js/core/preprocess';
import { compactLabel, normalizeLabel, toAsciiDigits, withoutLabelFormatting } from './labels';

export { compactLabel, normalizeLabel, toAsciiDigits, withoutLabelFormatting } from './labels';

/** An item of a diagram that can be linked to a heading: an arrow of a sequence diagram, or a node of the other diagrams. */
export interface DiagramItem {
  /** Drawing order (0-based) among all messages in the diagram. */
  index: number;
  /** 0-based line in the Markdown document. */
  line: number;
  /** Message label as written after the colon. */
  text: string;
  /** Heading text given by a preceding `%% @ref` or `%% @ref-pair` comment. */
  ref?: string;
  /** 0-based line of the comment that gives the heading text. */
  refLine?: number;
  /** Index of the call when this arrow inherits its `@ref-pair`. */
  pairOf?: number;
  /** false when a `%% @ref` above this line would apply to an earlier arrow or node on the same line. */
  refable?: boolean;
  /** Number drawn by `autonumber`, if numbering is on for this message. */
  number?: number;
}

/** An arrow of a sequence diagram. */
export interface SequenceMessage extends DiagramItem {
  /** The participant the arrow starts from, as written (its id). */
  from: string;
  /** The participant the arrow goes to, as written (its id). */
  to: string;
  /**
   * The number of characters from the start of `text` to the end of its source line, which finds it in the line of the
   * document (`line.length - textFromLineEnd`), whatever precedes the fence content (an indent, `> `).
   */
  textFromLineEnd: number;
}

/** A participant (or actor) of the diagram: declared, or created by an arrow or a note. */
export interface SequenceParticipant {
  /** Its id, which the arrows use. */
  id: string;
  /** The name drawn for it: after `as` (or the `alias` of its metadata), else its id; normalized (`normalizeLabel`). */
  display: string;
  /** 0-based line of the declaration that names it, or of the first arrow or note that creates it. */
  line: number;
  /** true when a `participant` / `actor` line declares it. */
  declared: boolean;
}

export interface SequenceNote {
  /** Drawing order (0-based) among all notes in the diagram. */
  index: number;
  /** 0-based line in the Markdown document. */
  line: number;
  /** Note text as written after the colon. */
  text: string;
  /** The label the note defines: its text is only a label (`Ⓒ`), or it follows `%% @anchor`. */
  anchor?: string;
  /** The label the note jumps to: one defined in the diagram that its text has, or the one of a `%% @goto` above it. */
  goto?: string;
  /** 0-based line of the `%% @goto` above the note. */
  gotoLine?: number;
}

/** A label of a place of the diagram, which notes can jump to. */
export interface SequenceAnchor {
  name: string;
  /** 0-based line of the note or of the line of the block (`else Ⓒ Error`) that defines it. */
  line: number;
  /** 0-based line of the `%% @anchor` that names it. */
  markerLine?: number;
  /** Index of the note that defines it. Without it, a section of a block (`alt` / `else` / …) defines it. */
  note?: number;
  /** The condition of the section of a block that defines it, as written (`Ⓒ Error`). */
  title?: string;
  /** The number of sections before it with the same displayed condition, to tell them apart. */
  occurrence?: number;
  /** The block's index in `ParsedSequence.blocks` and the section's index in it (0 for the first section). */
  section?: { block: number; index: number };
  /** Index of the first message after the label. */
  firstMessage: number;
  /** Index after the last message of the section (or diagram) of the label. */
  endMessage: number;
}

/**
 * A `%% @anchor` or `%% @goto` directive that applies to nothing: the next line is not a note (or a block section), or
 * (`gotoOnLabel`) the note of the `%% @goto` is made a label by a `%% @anchor`.
 */
export interface StrayNoteDirective {
  line: number;
  directive: 'anchor' | 'goto' | 'gotoOnLabel';
}

/** The `autonumber <start>` that gives the diagram's first numbered message its number. */
export interface SequenceStartNumber {
  /** 0-based line in the Markdown document. */
  line: number;
  /** The number of characters from the start of the statement to the end of its source line. */
  fromLineEnd: number;
  value: number;
}

/** Another section of a block: `else` / `and` / `option`, with its condition. */
export interface SequenceBlockSection {
  /** The keyword, lowercased. */
  keyword: string;
  /** The condition as written after the keyword ('' without one). */
  condition: string;
  /** 0-based line in the Markdown document. */
  line: number;
}

/** A block of the diagram (`alt`, `break`, `loop`…, up to its `end`), with the arrows and notes in it. */
export interface SequenceBlock {
  /** The keyword, lowercased: alt, opt, loop, par, par_over, critical, break, rect or box. */
  kind: string;
  /** The condition as written after the keyword ('' without one). */
  condition: string;
  /** 0-based line of the line that opens it. */
  line: number;
  /** 0-based line of its `end`; none when the diagram ends before it. */
  endLine?: number;
  /** Its other sections, in order. */
  sections: SequenceBlockSection[];
  /** The indexes of the messages in it (in its nested blocks too): [firstMessage, endMessage). */
  firstMessage: number;
  endMessage: number;
  /** The indexes of the notes in it (in its nested blocks too): [firstNote, endNote). */
  firstNote: number;
  endNote: number;
  /** Index in `blocks` of the block it is in. */
  parent?: number;
}

export interface ParsedSequence {
  messages: SequenceMessage[];
  /** In the order of their first appearance. */
  participants: SequenceParticipant[];
  notes: SequenceNote[];
  /** In source order; a name may be defined more than once, of which the first is used. */
  anchors: SequenceAnchor[];
  /** In the order of the lines that open them. */
  blocks: SequenceBlock[];
  /** The `%% @anchor` / `%% @goto` directives that apply to nothing. */
  strayDirectives: StrayNoteDirective[];
  /** `%% @ref-pair` directives whose arrows have no return. */
  unpairedRefs?: { line: number; ref: string }[];
  /** The last `%% @ref-pair` if there is no arrow after it. */
  unusedRefPair?: { line: number; ref: string };
  /** 0-based document line of the `%% @link-headings` marker, if present. */
  markerLine?: number;
  /** 0-based document line of an old `%% @seq-notes` marker, if present. */
  legacyMarkerLine?: number;
  /**
   * The last `autonumber <start>` (other than 0, which keeps the number) before the first numbered message, when that
   * message has the number `<start>`.
   */
  startNumber?: SequenceStartNumber;
  /** true when an `autonumber <start>` after the first numbered message numbers the next ones from `<start>`. */
  restartsNumbers?: boolean;
  /** The last number drawn plus its step, when numbering is on at the end of the diagram. */
  nextNumber?: number;
}

// Longest tokens first so that e.g. `-->>` is not read as `-->` + `>`.
const ARROWS = [
  '<<-->>', '<<->>', '-->>', '->>', '-->', '->',
  '--x', '-x', '--)', '-)',
  '--|\\', '--|/', '--\\\\', '--//', '/|--', '\\|--', '//--', '\\\\--',
  '-|\\', '-|/', '-\\\\', '-//', '/|-', '\\|-', '//-', '\\\\-',
];

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** An arrow with something after it: `->` of `A->>` when the statement ends there. */
const ARROW_RE = new RegExp(`(?:${ARROWS.map(escapeRegExp).join('|')})(?=[^])`, 'g');
/** What may be written between an arrow and its participant: a central connection (`()`), an activation (`+` / `-`). */
const AFTER_ARROW_RE = /(?:\s*\(\))?\s*[+-]?\s*/y;

/**
 * Reads a statement `<from><arrow><to>:<label>`, as this pattern does (with the arrows for `->`, and the participants trimmed):
 * `^\s*([^:]+?)\s*(?:\(\)\s*)?(->)(?:\s*\(\))?\s*[+-]?\s*([^:]+?)\s*:(.*)$`
 * Not with the pattern, which tries every way to share a run of spaces among its parts: a line with thousands of
 * spaces would take minutes.
 */
export function readArrow(statement: string): { from: string; to: string; label: string } | undefined {
  const colon = statement.indexOf(':');
  const label = statement.slice(colon + 1);
  if (colon < 0 || /[\n\r\u2028\u2029]/.test(label)) {
    return undefined;
  }
  const head = statement.slice(0, colon);
  const start = head.search(/\S/);
  if (start < 0) {
    return undefined;
  }
  ARROW_RE.lastIndex = start + 1;
  let arrow = ARROW_RE.exec(head);
  if (!arrow && start > 0) {
    // Only an arrow without a participant before it, in an indented line.
    ARROW_RE.lastIndex = start;
    arrow = ARROW_RE.exec(head);
  }
  if (!arrow) {
    return undefined;
  }
  let from = head.slice(start, arrow.index).trimEnd();
  if (from.length > 2 && from.endsWith('()')) {
    from = from.slice(0, -2).trimEnd();
  }
  const after = head.slice(arrow.index + arrow[0].length);
  AFTER_ARROW_RE.lastIndex = 0;
  AFTER_ARROW_RE.exec(after);
  // Without a participant, the last sign is taken as one.
  const to = after.slice(AFTER_ARROW_RE.lastIndex).trimEnd() || (/(?:\(\)|[+-])$/.exec(after)?.[0] ?? '');
  return { from, to, label };
}

// The patterns below read a text up to the spaces at the end of the line as `\S(?:.*\S)?`, not as `.+?` before `\s*$`,
// which looks for the end of the line again from each space of a run in the text. `|\s$` is a text of spaces only.
export const REF_RE = /^\s*%%\s*@ref\s+(\S(?:.*\S)?|\s$)\s*$/;
const REF_PAIR_RE = /^\s*%%\s*@ref-pair\s+(\S(?:.*\S)?|\s$)\s*$/;

export const LINK_HEADINGS_RE = /^\s*%%\s*@link-headings\s*$/;

export const ANCHOR_RE = /^\s*%%\s*@anchor\s+(\S(?:.*\S)?|\s$)\s*$/;

export const GOTO_RE = /^\s*%%\s*@goto\s+(\S(?:.*\S)?|\s$)\s*$/;

/** A declaration of a participant: `participant A`, `actor A as Alice`, `create participant A`, `participant A@{`. */
const PARTICIPANT_RE = /^\s*(?:create\s+)?(?:participant|actor)\s+(\S(?:.*\S)?|\s$)\s*$/i;
const PARTICIPANT_ALIAS_RE = /^(\S+(?:\s+\S+)*?)\s+as\s+(.*)$/i;
/**
 * The `alias` of the metadata of a participant (`@{ "type": "actor", "alias": "Name" }`, or `alias: Name` on its own line),
 * read as YAML with Mermaid's own reader.
 */
function metadataAliasOf(metadata: string): string | undefined {
  const content = metadata.trim();
  const { value, diagnostics } = parseYaml(content.includes('\n') ? `${content}\n` : `{\n${content}\n}`);
  if (diagnostics.some((diagnostic) => diagnostic.severity === 'error') || !isYamlMap(value)) {
    return undefined;
  }
  // Mermaid ignores an alias that is not a string (a number, true, a list).
  const { alias } = value;
  return typeof alias === 'string' && alias !== '' ? alias : undefined;
}

/**
 * The name drawn for a participant `id`: after `as`, or the `alias` of its metadata when it has no `as` or one that is its
 * id (as in Mermaid); '' when it has neither.
 */
function participantDisplay(id: string, as: string | undefined, metadata: string | undefined): string {
  const described = normalizeLabel(as ?? '');
  const alias = metadata === undefined ? undefined : metadataAliasOf(metadata);
  const aliased = alias === undefined ? '' : normalizeLabel(alias);
  return aliased && (!described || described === normalizeLabel(id)) ? aliased : described;
}

/** The `as` after the metadata of a participant: `} as Name`. */
const AFTER_METADATA_AS_RE = /^\s+as\s+(.*)$/i;

/** A note: `Note over A: text`, `Note right of A: text`, `Note over A,B: text`. */
const NOTE_RE = /^\s*note\s+(?:left\s+of|right\s+of|over)\s+([^\s:][^:]*|\s):(.*)$/i;

/** The lines that open a block (ended by `end`), and those that start another section of one, with their condition. */
const BLOCK_OPEN_RE = /^\s*(alt|opt|loop|par|par_over|critical|break|rect|box)(?:\s+(\S(?:.*\S)?))?\s*$/i;
const BLOCK_SECTION_RE = /^\s*(else|and|option)(?:\s+(\S(?:.*\S)?))?\s*$/i;
const BLOCK_END_RE = /^\s*end\s*$/i;
/** The start of a line of a block, after whose keyword a hash starts a comment (Mermaid reads the rest up to `#`). */
const BLOCK_LINE_RE = /^\s*(?:(?:alt|opt|loop|par|par_over|critical|break|rect|box|else|and|option)\b|end\s*$)/i;
/** Blocks whose condition is not a text of a section (a color, a group of participants). */
const UNLABELED_BLOCKS = new Set(['rect', 'box']);
export const hasSequenceCondition = (keyword: string): boolean => !UNLABELED_BLOCKS.has(keyword.toLowerCase());

/** The circled letters that label places of a diagram without a directive: `Ⓐ`–`Ⓩ`, `ⓐ`–`ⓩ`. */
const LABEL_CHARS = '\u24B6-\u24E9';
const LABEL_ONLY_RE = new RegExp(`^[${LABEL_CHARS}]$`);
const LEADING_LABEL_RE = new RegExp(`^([${LABEL_CHARS}])(?![${LABEL_CHARS}])`);
const LABEL_CHAR_RE = new RegExp(`[${LABEL_CHARS}]`, 'g');

/** The label a note's text defines by itself: a single circled letter (`Ⓒ`). */
export const labelOfNote = (text: string): string | undefined => {
  const label = normalizeLabel(withoutLabelFormatting(text));
  return LABEL_ONLY_RE.test(label) ? label : undefined;
};

/** The label a block section's condition starts with (`Ⓒ Error`). */
export const labelOfCondition = (text: string): string | undefined => LEADING_LABEL_RE.exec(normalizeLabel(withoutLabelFormatting(text)))?.[1];

/** The circled letters of a text, in order. */
export const labelsIn = (text: string): string[] => text.match(LABEL_CHAR_RE) ?? [];

/** The marker before it was renamed to `@link-headings`. No longer recognized, only reported. */
export const LEGACY_MARKER_RE = /^\s*%%\s*@seq-notes\s*$/;

// Numbers as mermaid's lexer reads them: up to two decimals.
const NUM = '(\\d+(?:\\.\\d{1,2})?|\\.\\d{1,2})';
const AUTONUMBER_RE = new RegExp(`^\\s*autonumber(?:\\s+(off)|\\s+${NUM}(?:\\s+${NUM})?)?\\s*$`, 'i');

/** The start number of an `autonumber <start>` line, with what precedes it. */
const AUTONUMBER_START_RE = new RegExp(`^(\\s*autonumber\\s+)${NUM}`, 'i');

/** The metadata of a participant (`@{ … }`) on the line of its statement: all of it, or the start of a block (`open`). */
interface Metadata {
  text: string;
  open: boolean;
}

/** The statements of one line, preserving the source offsets and Mermaid entity codes such as `#59;`. */
function* statementsOf(line: string, state: { inBlock: boolean }): Generator<{ text: string; offset: number; metadata?: Metadata }> {
  const delimiter = /#\w+;|[;#%]/g;
  const block = /\s*(?:(?:create\s+)?(?:participant|actor)\s+[^<>:,;@\s]+\s*@\{|accDescr\s*\{)/iy;
  const textLine = /\s*(?:accTitle|accDescr)\s*:/iy;
  let offset = 0;
  if (state.inBlock) {
    const close = line.indexOf('}');
    if (close < 0) {
      return;
    }
    state.inBlock = false;
    offset = close + 1;
  }
  while (offset < line.length) {
    textLine.lastIndex = offset;
    if (textLine.test(line)) {
      // A one-line accessibility title or description takes the rest of the line.
      yield { text: line.slice(offset), offset };
      return;
    }
    block.lastIndex = offset;
    let scanFrom = offset;
    let metadata: Metadata | undefined;
    const opensBlock = block.test(line);
    const contentStart = block.lastIndex;
    if (opensBlock) {
      const close = line.indexOf('}', contentStart);
      if (close < 0) {
        state.inBlock = true;
        yield { text: line.slice(offset, contentStart), offset, metadata: { text: line.slice(contentStart), open: true } };
        return;
      }
      metadata = { text: line.slice(contentStart, close), open: false };
      scanFrom = close + 1;
    }
    delimiter.lastIndex = scanFrom;
    let match: RegExpExecArray | null;
    while ((match = delimiter.exec(line))) {
      const token = match[0];
      if (token === ';') {
        break;
      }
      if (token === '#' || token === '%') {
        const beforeComment = line.slice(scanFrom, match.index);
        // A hash in a participant ID precedes the colon and stays part of the ID.
        const afterLabel = token === '#' && beforeComment.includes(':');
        const afterKeyword = token === '#' && BLOCK_LINE_RE.test(beforeComment);
        if (beforeComment.trim() === '' || afterLabel || (scanFrom === offset && (AUTONUMBER_RE.test(beforeComment) || afterKeyword))) {
          break;
        }
      }
    }
    // A participant with metadata: up to its `@{`, and the `as Name` that follows its `}`.
    const afterBlock = opensBlock ? line.slice(scanFrom, match?.index) : '';
    const text = opensBlock ? line.slice(offset, contentStart) + (AFTER_METADATA_AS_RE.test(afterBlock) ? afterBlock : '') : line.slice(offset, match?.index);
    if (text.trim()) {
      // A hash-prefixed arrow label can be the text of a linked heading.
      const hashLabel = match?.[0] === '#' && readArrow(text)?.label.trim() === '';
      yield { text: hashLabel ? line.slice(offset) : text, offset, ...(metadata !== undefined ? { metadata } : {}) };
    }
    if (match?.[0] !== ';') {
      return;
    }
    offset = match.index + 1;
  }
}

/** The character range of the start number of an `autonumber <start>` statement, for replacing it. */
export function autonumberStartRange(line: string, offset = 0): { start: number; end: number } | undefined {
  const entry = statementsOf(line.slice(offset), { inBlock: false }).next().value;
  const match = entry?.offset === 0 && AUTONUMBER_RE.test(entry.text) ? AUTONUMBER_START_RE.exec(entry.text) : null;
  if (match) {
    const start = offset + match[1].length;
    return { start, end: start + match[2].length };
  }
  return undefined;
}

/** A number of `autonumber` as mermaid draws it: with up to two decimals. */
export const roundNumber = (n: number): number => Math.round(n * 100) / 100;

// A keyword must be followed by whitespace or the line end. Metadata such as `link A: …` has its colon before
// any arrow in the text, so `readArrow` already skips it and can still read an arrow from a participant named `Link`.
const NON_MESSAGE_KEYWORDS = /^\s*(note|participant|actor|create|destroy|alt|else|opt|loop|par|and|critical|option|break|rect|box|end|activate|deactivate|autonumber|title)(?=\s|$)/i;

/** Index of the first line after a leading `---` YAML frontmatter block (0 if there is none). */
export function skipFrontmatter(lines: string[]): number {
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first < 0 || lines[first].trim() !== '---') {
    return 0;
  }
  // A more deeply indented `---` can be content in a YAML block scalar.
  const delimiter = lines[first].trimEnd();
  const close = lines.findIndex((line, i) => i > first && line.trimEnd() === delimiter);
  return close < 0 ? lines.length : close + 1;
}

export function isSequenceDiagram(source: string): boolean {
  const lines = source.split(/\r?\n/);
  for (const raw of lines.slice(skipFrontmatter(lines))) {
    const line = raw.trim();
    if (line === '' || line.startsWith('%%')) {
      continue;
    }
    return /^sequenceDiagram\b/.test(line);
  }
  return false;
}

/**
 * @param source  fence content (without the ``` lines)
 * @param firstLine  0-based document line of the first content line
 */
export function parseSequence(source: string, firstLine: number): ParsedSequence {
  const messages: SequenceMessage[] = [];
  const participants = new Map<string, SequenceParticipant>();
  /** The participant whose metadata block (`@{`) runs on the next lines, with the text of it so far. */
  let openMetadata: { participant: SequenceParticipant; line: number; text: string } | undefined;
  /** A participant created by an arrow or a note, unless it is known. */
  const implicitParticipant = (id: string, line: number): void => {
    if (id !== '' && !participants.has(id)) {
      participants.set(id, { id, display: normalizeLabel(id), line, declared: false });
    }
  };
  let markerLine: number | undefined;
  let legacyMarkerLine: number | undefined;
  let pendingRef: { text: string; line: number; pair: boolean } | undefined;
  const calls: { from: string; to: string; index: number; line: number; ref: string }[] = [];
  const notes: SequenceNote[] = [];
  const anchors: SequenceAnchor[] = [];
  const strayDirectives: StrayNoteDirective[] = [];
  let pendingAnchor: { name: string; line: number } | undefined;
  let pendingGoto: { name: string; line: number } | undefined;
  // The open blocks, each with the labels of its current section, whose end is that of the section; the first is the diagram.
  const blocks: SequenceAnchor[][] = [[]];
  const sequenceBlocks: SequenceBlock[] = [];
  /** The indexes in `sequenceBlocks` of the open blocks, the innermost last. */
  const openBlocks: number[] = [];
  /** Ends the innermost open block, at `endLine` if it has an `end`. */
  const closeBlock = (endLine?: number): void => {
    const block = sequenceBlocks[openBlocks.pop()!];
    block.endMessage = messages.length;
    block.endNote = notes.length;
    if (endLine !== undefined) {
      block.endLine = endLine;
    }
  };
  const endSection = (): void => {
    for (const anchor of blocks[blocks.length - 1]) {
      anchor.endMessage = messages.length;
    }
    blocks[blocks.length - 1] = [];
  };
  /** Drops the pending `%% @anchor` / `%% @goto` that the current line does not take, as stray. */
  const dropPending = (takesAnchor: boolean, takesGoto: boolean): void => {
    if (pendingAnchor && !takesAnchor) {
      strayDirectives.push({ line: pendingAnchor.line, directive: 'anchor' });
      pendingAnchor = undefined;
    }
    if (pendingGoto && !takesGoto) {
      strayDirectives.push({ line: pendingGoto.line, directive: 'goto' });
      pendingGoto = undefined;
    }
  };
  /** The number of sections so far with each displayed condition, for `SequenceAnchor.occurrence`. */
  const conditions = new Map<string, number>();
  /** Adds the label of a section that starts on `line`, if it has one. */
  const sectionLabel = (keyword: string, condition: string | undefined, line: number): void => {
    // mermaid draws no condition for a section without one, which then cannot be found in its drawing.
    const labeled = hasSequenceCondition(keyword) && condition !== undefined && condition !== '';
    dropPending(labeled, false);
    if (!labeled) {
      return;
    }
    const key = compactLabel(withoutLabelFormatting(condition));
    const occurrence = conditions.get(key) ?? 0;
    conditions.set(key, occurrence + 1);
    const name = pendingAnchor?.name ?? labelOfCondition(condition);
    if (name !== undefined) {
      const block = openBlocks.at(-1);
      const section = block === undefined ? undefined : { block, index: sequenceBlocks[block].sections.length };
      const anchor: SequenceAnchor = { name, line, title: condition, occurrence, section, firstMessage: messages.length, endMessage: messages.length };
      if (pendingAnchor) {
        anchor.markerLine = pendingAnchor.line;
      }
      anchors.push(anchor);
      blocks[blocks.length - 1].push(anchor);
    }
    pendingAnchor = undefined;
  };
  // Same as mermaid's sequenceRenderer: every message advances the counter, even while numbering is off.
  let sequenceIndex = 1;
  let sequenceStep = 1;
  let numbering = false;
  /** The last `autonumber <start>` before the first numbered message, which becomes `startNumber` if it numbers it. */
  let pendingStart: SequenceStartNumber | undefined;
  let startNumber: SequenceStartNumber | undefined;
  let nextNumber: number | undefined;
  let pendingRestart = false;
  let restartsNumbers = false;

  const readStatement = (raw: string, line: number, fromLineEnd: number, metadata?: Metadata): void => {
    const note = NOTE_RE.exec(raw);
    if (note) {
      for (const id of note[1].split(',')) {
        implicitParticipant(id.trim(), line);
      }
      const text = note[2].trim();
      const entry: SequenceNote = { index: notes.length, line, text };
      // A `%% @goto` makes it a jump, even when its text is only a label.
      const name = pendingAnchor?.name ?? (pendingGoto ? undefined : labelOfNote(text));
      if (name !== undefined) {
        entry.anchor = name;
        const anchor: SequenceAnchor = { name, line: entry.line, note: entry.index, firstMessage: messages.length, endMessage: messages.length };
        if (pendingAnchor) {
          anchor.markerLine = pendingAnchor.line;
        }
        anchors.push(anchor);
        blocks[blocks.length - 1].push(anchor);
      }
      if (pendingGoto && entry.anchor !== undefined) {
        // A note is a label or a jump, not both.
        strayDirectives.push({ line: pendingGoto.line, directive: 'gotoOnLabel' });
      } else if (pendingGoto) {
        entry.goto = pendingGoto.name;
        entry.gotoLine = pendingGoto.line;
      }
      pendingAnchor = undefined;
      pendingGoto = undefined;
      notes.push(entry);
      return;
    }
    const open = BLOCK_OPEN_RE.exec(raw);
    if (open) {
      const block: SequenceBlock = {
        kind: open[1].toLowerCase(),
        condition: open[2] ?? '',
        line,
        sections: [],
        firstMessage: messages.length,
        endMessage: messages.length,
        firstNote: notes.length,
        endNote: notes.length,
      };
      if (openBlocks.length > 0) {
        block.parent = openBlocks[openBlocks.length - 1];
      }
      openBlocks.push(sequenceBlocks.length);
      sequenceBlocks.push(block);
      blocks.push([]);
      sectionLabel(open[1], open[2], line);
      return;
    }
    const section = BLOCK_SECTION_RE.exec(raw);
    if (section) {
      if (openBlocks.length > 0) {
        sequenceBlocks[openBlocks[openBlocks.length - 1]].sections.push({ keyword: section[1].toLowerCase(), condition: section[2] ?? '', line });
      }
      endSection();
      sectionLabel(section[1], section[2], line);
      return;
    }
    dropPending(false, false);
    if (BLOCK_END_RE.test(raw)) {
      endSection();
      if (blocks.length > 1) {
        blocks.pop();
      }
      if (openBlocks.length > 0) {
        closeBlock(line);
      }
      return;
    }
    const autonumber = AUTONUMBER_RE.exec(raw);
    if (autonumber) {
      // mermaid keeps the previous value for 0 (`start || sequenceIndex`).
      const start = Number(autonumber[2] ?? 0);
      if (start !== 0 && nextNumber === undefined) {
        pendingStart = { line, fromLineEnd, value: start };
      } else if (start !== 0) {
        pendingRestart = true;
      }
      sequenceIndex = start || sequenceIndex;
      // A start without a step resets the step to 1; a step of 0 keeps the previous one.
      if (autonumber[2] !== undefined) {
        sequenceStep = autonumber[3] === undefined ? 1 : Number(autonumber[3]) || sequenceStep;
      }
      numbering = autonumber[1] === undefined;
      return;
    }
    const declaration = PARTICIPANT_RE.exec(raw);
    if (declaration) {
      // The id of a participant with metadata ends before its `@{`, and its `as` follows the `}`.
      const written = metadata ? declaration[1].replace(/\s*@\{\s*/, ' ').trim() : declaration[1];
      const alias = PARTICIPANT_ALIAS_RE.exec(written);
      const id = (alias?.[1] ?? written).trim();
      if (id !== '') {
        const previous = participants.get(id);
        const display = participantDisplay(id, alias?.[2], metadata?.open ? undefined : metadata?.text);
        // An unaliased redeclaration leaves the previously declared display name in place, as in Mermaid.
        const participant: SequenceParticipant = !display && previous?.declared
          ? previous
          : { id, display: display || normalizeLabel(id), line, declared: true };
        participants.set(id, participant);
        if (metadata?.open) {
          openMetadata = { participant, line, text: metadata.text };
        }
      }
      return;
    }
    if (NON_MESSAGE_KEYWORDS.test(raw)) {
      return;
    }
    const arrow = readArrow(raw);
    if (!arrow) {
      return;
    }
    const { from, to, label } = arrow;
    // The label runs to the end of the statement.
    const labelStart = raw.length - label.length + (label.length - label.trimStart().length);
    const message: SequenceMessage = { index: messages.length, line, text: label.trim(), from, to, textFromLineEnd: fromLineEnd - labelStart };
    implicitParticipant(from, line);
    implicitParticipant(to, line);
    if (messages.at(-1)?.line === line) {
      message.refable = false;
    }
    const next = roundNumber(sequenceIndex + sequenceStep);
    if (numbering) {
      message.number = sequenceIndex;
      if (nextNumber === undefined && pendingStart?.value === sequenceIndex) {
        startNumber = pendingStart;
      }
      // A reset or step change only affects continuation once a numbered arrow uses it.
      restartsNumbers ||= pendingRestart;
      nextNumber = next;
    }
    sequenceIndex = next;
    // An arrow consumes the latest matching call even if it has a directive of its own.
    for (let i = calls.length - 1; i >= 0; i--) {
      const call = calls[i];
      if (call.from === to && call.to === from) {
        if (!pendingRef) {
          message.ref = call.ref;
          message.refLine = call.line;
          message.pairOf = call.index;
        }
        calls.splice(i, 1);
        break;
      }
    }
    if (pendingRef) {
      message.ref = pendingRef.text;
      message.refLine = pendingRef.line;
      if (pendingRef.pair) {
        calls.push({ from, to, index: message.index, line: pendingRef.line, ref: pendingRef.text });
      }
      pendingRef = undefined;
    }
    messages.push(message);
  };

  const lines = source.split(/\r?\n/);
  const start = skipFrontmatter(lines);
  const state = { inBlock: false };
  lines.forEach((raw, i) => {
    if (i < start) {
      return;
    }
    if (state.inBlock && openMetadata) {
      // A line of the metadata of a participant, up to the end of its block.
      const close = raw.indexOf('}');
      openMetadata.text += `\n${close < 0 ? raw : raw.slice(0, close)}`;
      if (close >= 0) {
        // The block ends here, possibly followed by `as Name` up to the end of the statement.
        const { participant, line, text } = openMetadata;
        const rest = statementsOf(raw.slice(close + 1), { inBlock: false }).next().value;
        const as = rest?.offset === 0 ? AFTER_METADATA_AS_RE.exec(rest.text)?.[1] : undefined;
        const display = participantDisplay(participant.id, as, text);
        if (display) {
          participant.display = display;
          participant.line = line;
        }
        openMetadata = undefined;
      }
    }
    if (!state.inBlock) {
      if (LINK_HEADINGS_RE.test(raw)) {
        markerLine ??= firstLine + i;
        return;
      }
      if (LEGACY_MARKER_RE.test(raw)) {
        legacyMarkerLine ??= firstLine + i;
        return;
      }
      const pair = REF_PAIR_RE.exec(raw);
      const ref = pair ?? REF_RE.exec(raw);
      if (ref) {
        pendingRef = { text: ref[1], line: firstLine + i, pair: pair !== null };
        return;
      }
      const anchorDirective = ANCHOR_RE.exec(raw);
      if (anchorDirective) {
        dropPending(false, true);
        pendingAnchor = { name: normalizeLabel(anchorDirective[1]), line: firstLine + i };
        return;
      }
      const gotoDirective = GOTO_RE.exec(raw);
      if (gotoDirective) {
        dropPending(true, false);
        pendingGoto = { name: normalizeLabel(gotoDirective[1]), line: firstLine + i };
        return;
      }
    }
    for (const { text, offset, metadata } of statementsOf(raw, state)) {
      readStatement(text, firstLine + i, raw.length - offset, metadata);
    }
    if (!state.inBlock) {
      openMetadata = undefined;
    }
  });
  dropPending(false, false);
  while (blocks.length > 0) {
    endSection();
    blocks.pop();
  }
  while (openBlocks.length > 0) {
    closeBlock();
  }

  // Without a directive, a note jumps to the first label of its text that the diagram defines.
  const defined = new Set(anchors.map((a) => a.name));
  for (const note of notes) {
    if (note.goto === undefined && note.anchor === undefined) {
      const name = labelsIn(withoutLabelFormatting(note.text)).find((label) => defined.has(label));
      if (name !== undefined) {
        note.goto = name;
      }
    }
  }

  const parsed: ParsedSequence = { messages, participants: [...participants.values()], notes, anchors, blocks: sequenceBlocks, strayDirectives, markerLine, legacyMarkerLine };
  if (pendingRef?.pair) {
    parsed.unusedRefPair = { line: pendingRef.line, ref: pendingRef.text };
  }
  if (calls.length > 0) {
    parsed.unpairedRefs = calls.map(({ line, ref }) => ({ line, ref }));
  }
  if (startNumber) {
    parsed.startNumber = startNumber;
  }
  if (restartsNumbers) {
    parsed.restartsNumbers = true;
  }
  if (numbering && nextNumber !== undefined) {
    parsed.nextNumber = nextNumber;
  }
  return parsed;
}

export interface StepNumber {
  /** Heading text without the number. */
  text: string;
  /** The number as written, with ASCII digits (`3`, `1.2`). */
  value: string;
}

const STEP_NUMBER_RES = [
  // `3.` `3)` `1.2.` `3．` `3）` (a dot directly before a digit is a decimal, not a separator)
  /^(\d+(?:\.\d+)*)[.)．）](?!\d)\s*(.+)$/,
  // `1.2.3 `
  /^(\d+(?:\.\d+)+)\s+(.+)$/,
  // `(3)` `（3）`
  /^[(（](\d+)[)）]\s*(.+)$/,
];

/** Splits a leading step number like `3.` off a heading. Labels such as `200 OK` are not numbered. */
export function stripStepNumber(heading: string): StepNumber | undefined {
  const text = heading.trim();
  // Full-width digits keep the string length, so the match positions apply to `text` as well.
  const ascii = toAsciiDigits(text);
  for (const re of STEP_NUMBER_RES) {
    const m = re.exec(ascii);
    if (m) {
      return { text: text.slice(ascii.length - m[2].length), value: m[1] };
    }
  }
  // `①`–`⑳`
  const circled = /^([\u2460-\u2473])\s*(.+)$/.exec(text);
  if (circled) {
    return { text: circled[2], value: String(circled[1].charCodeAt(0) - 0x2460 + 1) };
  }
  return undefined;
}
