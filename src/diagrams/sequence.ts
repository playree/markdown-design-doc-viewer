/**
 * Minimal parser for mermaid `sequenceDiagram` sources.
 * Only extracts what the preview needs: the messages (arrows) in drawing order,
 * their source line and `autonumber` number, any `%% @ref` or `%% @ref-pair` directive
 * attached to them and the `%% @link-headings` marker that opts the diagram into the side-by-side layout.
 * Also the notes that label a place of the diagram (`Note over A: Ⓒ`, `else Ⓒ Error`, `%% @anchor`) and the notes that
 * jump to such a label (`Note over A: … → Ⓒ`, `%% @goto`).
 */

export interface SequenceMessage {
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
  /** The number of sections before it with the same condition (compared by `compactLabel`), to tell them apart. */
  occurrence?: number;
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

export interface ParsedSequence {
  messages: SequenceMessage[];
  notes: SequenceNote[];
  /** In source order; a name may be defined more than once, of which the first is used. */
  anchors: SequenceAnchor[];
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

const MESSAGE_RE = new RegExp(
  '^\\s*([^:]+?)\\s*(?:\\(\\)\\s*)?(' + ARROWS.map(escapeRegExp).join('|') + ')(?:\\s*\\(\\))?\\s*[+-]?\\s*([^:]+?)\\s*:(.*)$',
);

export const REF_RE = /^\s*%%\s*@ref\s+(.+?)\s*$/;
const REF_PAIR_RE = /^\s*%%\s*@ref-pair\s+(.+?)\s*$/;

export const LINK_HEADINGS_RE = /^\s*%%\s*@link-headings\s*$/;

export const ANCHOR_RE = /^\s*%%\s*@anchor\s+(.+?)\s*$/;

export const GOTO_RE = /^\s*%%\s*@goto\s+(.+?)\s*$/;

/** A note: `Note over A: text`, `Note right of A: text`, `Note over A,B: text`. */
const NOTE_RE = /^\s*note\s+(?:left\s+of|right\s+of|over)\s+[^:]+:(.*)$/i;

/** The lines that open a block (ended by `end`), and those that start another section of one, with their condition. */
const BLOCK_OPEN_RE = /^\s*(alt|opt|loop|par|par_over|critical|break|rect|box)(?:\s+(.*?))?\s*$/i;
const BLOCK_SECTION_RE = /^\s*(else|and|option)(?:\s+(.*?))?\s*$/i;
const BLOCK_END_RE = /^\s*end\s*$/i;
/** Blocks whose condition is not a text of a section (a color, a group of participants). */
const UNLABELED_BLOCKS = new Set(['rect', 'box']);

/** The circled letters that label places of a diagram without a directive: `Ⓐ`–`Ⓩ`, `ⓐ`–`ⓩ`. */
const LABEL_CHARS = '\u24B6-\u24E9';
const LABEL_ONLY_RE = new RegExp(`^[${LABEL_CHARS}]$`);
const LEADING_LABEL_RE = new RegExp(`^([${LABEL_CHARS}])(?![${LABEL_CHARS}])`);
const LABEL_CHAR_RE = new RegExp(`[${LABEL_CHARS}]`, 'g');

/** The label a note's text defines by itself: a single circled letter (`Ⓒ`). */
export const labelOfNote = (text: string): string | undefined => {
  const label = normalizeLabel(text);
  return LABEL_ONLY_RE.test(label) ? label : undefined;
};

/** The label a block section's condition starts with (`Ⓒ Error`). */
export const labelOfCondition = (text: string): string | undefined => LEADING_LABEL_RE.exec(normalizeLabel(text))?.[1];

/** The circled letters of a text, in order. */
export const labelsIn = (text: string): string[] => text.match(LABEL_CHAR_RE) ?? [];

/** The marker before it was renamed to `@link-headings`. No longer recognized, only reported. */
export const LEGACY_MARKER_RE = /^\s*%%\s*@seq-notes\s*$/;

// Numbers as mermaid's lexer reads them: up to two decimals.
const NUM = '(\\d+(?:\\.\\d{1,2})?|\\.\\d{1,2})';
const AUTONUMBER_RE = new RegExp(`^\\s*autonumber(?:\\s+(off)|\\s+${NUM}(?:\\s+${NUM})?)?\\s*$`, 'i');

/** The start number of an `autonumber <start>` line, with what precedes it. */
const AUTONUMBER_START_RE = new RegExp(`^(\\s*autonumber\\s+)${NUM}`, 'i');

/** The statements of one line, preserving the source offsets and Mermaid entity codes such as `#59;`. */
function* statementsOf(line: string, state: { inBlock: boolean }): Generator<{ text: string; offset: number }> {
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
    const opensBlock = block.test(line);
    const contentStart = block.lastIndex;
    if (opensBlock) {
      const close = line.indexOf('}', contentStart);
      if (close < 0) {
        state.inBlock = true;
        yield { text: line.slice(offset, contentStart), offset };
        return;
      }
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
        if (beforeComment.trim() === '' || afterLabel || (scanFrom === offset && AUTONUMBER_RE.test(beforeComment))) {
          break;
        }
      }
    }
    const text = line.slice(offset, opensBlock ? contentStart : match?.index);
    if (text.trim()) {
      // A hash-prefixed arrow label can be the text of a linked heading.
      const hashLabel = match?.[0] === '#' && MESSAGE_RE.exec(text)?.[4].trim() === '';
      yield { text: hashLabel ? line.slice(offset) : text, offset };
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
// any arrow in the text, so MESSAGE_RE already skips it and can still read an arrow from a participant named `Link`.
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
  /** The conditions of the sections so far (`compactLabel`), for `SequenceAnchor.occurrence`. */
  const conditions: string[] = [];
  /** Adds the label of a section that starts on `line`, if it has one. */
  const sectionLabel = (keyword: string, condition: string | undefined, line: number): void => {
    // mermaid draws no condition for a section without one, which then cannot be found in its drawing.
    const labeled = !UNLABELED_BLOCKS.has(keyword.toLowerCase()) && condition !== undefined && condition !== '';
    dropPending(labeled, false);
    if (!labeled) {
      return;
    }
    const key = compactLabel(condition);
    const occurrence = conditions.filter((c) => c === key).length;
    conditions.push(key);
    const name = pendingAnchor?.name ?? labelOfCondition(condition);
    if (name !== undefined) {
      const anchor: SequenceAnchor = { name, line, title: condition, occurrence, firstMessage: messages.length, endMessage: messages.length };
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

  const readStatement = (raw: string, line: number, fromLineEnd: number): void => {
    const note = NOTE_RE.exec(raw);
    if (note) {
      const text = note[1].trim();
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
      blocks.push([]);
      sectionLabel(open[1], open[2], line);
      return;
    }
    const section = BLOCK_SECTION_RE.exec(raw);
    if (section) {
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
    if (NON_MESSAGE_KEYWORDS.test(raw)) {
      return;
    }
    const m = MESSAGE_RE.exec(raw);
    if (!m) {
      return;
    }
    const message: SequenceMessage = { index: messages.length, line, text: m[4].trim() };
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
    const from = m[1].trim();
    const to = m[3].trim();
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
    for (const { text, offset } of statementsOf(raw, state)) {
      readStatement(text, firstLine + i, raw.length - offset);
    }
  });
  dropPending(false, false);
  while (blocks.length > 0) {
    endSection();
    blocks.pop();
  }

  // Without a directive, a note jumps to the first label of its text that the diagram defines.
  const defined = new Set(anchors.map((a) => a.name));
  for (const note of notes) {
    if (note.goto === undefined && note.anchor === undefined) {
      const name = labelsIn(note.text).find((label) => defined.has(label));
      if (name !== undefined) {
        note.goto = name;
      }
    }
  }

  const parsed: ParsedSequence = { messages, notes, anchors, strayDirectives, markerLine, legacyMarkerLine };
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

/** A label without any whitespace: as mermaid draws it, which may break it into lines. */
export const compactLabel = (text: string): string => normalizeLabel(text).replace(/\s+/g, '');

/** Normalizes label/heading text for comparison. */
export function normalizeLabel(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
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

/** Replaces the full-width digits (`１２`) with ASCII ones, keeping the length of the string. */
export const toAsciiDigits = (s: string): string => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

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
