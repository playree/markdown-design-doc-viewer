import type { Token } from 'markdown-it';
import { formatMessage, type Translate } from '../shared/l10n';
import type { ParsedNodeDiagram } from '../diagrams/diagramNodes';
import { diagramWording, noteJumpWording, type DiagramKind, type LinkWording, type MermaidKind } from '../diagrams/diagramWording';
import { isErDiagram, parseErDiagram } from '../diagrams/erDiagram';
import { isFlowchart, parseFlowchart } from '../diagrams/flowchart';
import { hasSequenceCondition, isSequenceDiagram, type DiagramItem, normalizeLabel, parseSequence, roundNumber, stripStepNumber, type ParsedSequence, type SequenceAnchor, type SequenceMessage, type SequenceNote, type SequenceStartNumber, type StepNumber } from '../diagrams/sequence';
import { isStateDiagram, parseStateDiagram } from '../diagrams/stateDiagram';
import { RENDERED_HTML } from './htmlTags';
import { itemRows } from './tables';
import { partNumber, sourcePath, wireframeOf, wireframeWarnings } from './wireframe';

export const END_MARKER_RE = /^\s*<!--\s*link-headings:end\s*-->\s*$/;

/** The end marker before it was renamed. No longer recognized, only reported. */
const LEGACY_END_MARKER_RE = /^\s*<!--\s*seq-notes:end\s*-->\s*$/;

export type { DiagramKind, MermaidKind };

/** What only the arrows of a sequence diagram have. */
type SequenceArrowKey = 'from' | 'to' | 'textFromLineEnd';

/** The diagrams whose items are nodes, with their parsers. */
const NODE_DIAGRAMS: { kind: Exclude<MermaidKind, 'sequence'>; is: (source: string) => boolean; parse: (source: string, firstLine: number) => ParsedNodeDiagram }[] = [
  { kind: 'flowchart', is: isFlowchart, parse: parseFlowchart },
  { kind: 'er', is: isErDiagram, parse: parseErDiagram },
  { kind: 'state', is: isStateDiagram, parse: parseStateDiagram },
];

/** An arrow of a sequence diagram (with its participants and the place of its label), or a node of the other diagrams. */
export interface LinkedMessage extends DiagramItem, Partial<Pick<SequenceMessage, SequenceArrowKey>> {
  /** Node id (all but sequence diagrams). */
  nodeId?: string;
  /** false for a flowchart node without a label of its own. */
  labeled?: boolean;
  /** id of the heading this message is linked to. */
  target?: string;
  /** true when the message has no target although other messages of the diagram have one. */
  unlinked?: boolean;
  /** true when the target heading already starts with the message's `autonumber` number. */
  numberInHeading?: boolean;
}

/** A top-level heading in the overview range of a paired diagram. */
export interface OverviewHeading {
  /** Token index of the `heading_open`. */
  index: number;
  id: string;
  level: number;
  /** 0-based line in the Markdown document. */
  line: number;
  /** Normalized heading text, as compared with the arrows. */
  text: string;
  /** true when `%% @ref <text>` links to this heading: it is the first heading of the range with the text. */
  refTarget: boolean;
}

/** A label of a place of a sequence diagram, which notes jump to. */
export interface LinkedAnchor extends SequenceAnchor {
  /** The `target` of the first linked message from the label to the end of its section. */
  firstTarget?: string;
  /** true when a note of another diagram of the document jumps to the label. */
  jumpedFrom?: boolean;
}

/** A note of a sequence diagram, which may label a place of it or jump to a label. */
export interface LinkedNote extends SequenceNote {
  /** The `id` of the other diagram of the document whose label the note jumps to. Undefined for one of its own diagram. */
  gotoDiagram?: number;
}

/** A row of an item table (`item=` in its options) in the overview range of a wireframe. */
export interface ItemRow {
  /** Token index of the `tr_open`. */
  index: number;
  /** Token index of the `td_open` of its cell in the column of the part numbers. */
  cell: number;
  /** 0-based line in the Markdown document. */
  line: number;
  /** The text of its cell in the column of the part numbers. */
  item: string;
  /** The `target` of the part with its number. */
  target?: string;
  /** true when no part has its number although other rows or headings are linked. */
  unlinked?: boolean;
}

/** The `autonumber` numbers of a sequence diagram with a `%% @link-headings` marker, which may continue those of the one before it. */
export interface DiagramNumbers {
  /** The `autonumber <start>` that numbers its first numbered arrow. */
  start?: SequenceStartNumber;
  /** true when an `autonumber <start>` after its first arrow numbers the next ones from `<start>`. */
  restarts: boolean;
  /** The last number drawn plus its step, when numbering is on at the end of the diagram. */
  next?: number;
  /** true when its `start` (above 1) is checked against the numbers of the sequence diagram before it. */
  continues?: boolean;
  /** The start it should have to continue the numbers of the sequence diagram before it, when `start` differs from it. */
  expected?: number;
}

export interface DiagramInfo {
  /** Sequential number of the linkable diagram in the document. */
  id: number;
  kind: DiagramKind;
  /** Token index of the mermaid fence, or of the wireframe. */
  fenceIndex: number;
  /**
   * Start of the overview range (token index): after the fence, or after the last diagram of its `group`. Only meaningful
   * when `paired`.
   */
  overviewStart: number;
  /** Exclusive end of the overview range (token index). Only meaningful when `paired`. */
  rangeEnd: number;
  /**
   * The `id`s of the diagrams laid out with the same overview, in document order, when the diagram is one of several
   * paired mermaid diagrams written one right after the other (`groupDiagrams`). Shown in tabs, they share the headings.
   */
  group?: number[];
  /** The overview heading used to recognize the group again after an edit. */
  tabHeading?: string;
  messages: LinkedMessage[];
  /**
   * Token indices of the top-level overview headings no message links to, at the level
   * most linked headings have. Empty when the diagram links to no heading at all.
   */
  unlinkedHeadings: number[];
  /** Top-level headings of the overview range, in document order. Only filled when `paired`. */
  headings: OverviewHeading[];
  /** Heading level of the steps (see `stepLevel`). Undefined when no message is linked. */
  stepLevel?: number;
  /** true when the diagram has a `%% @link-headings` marker and is top-level, so it is laid out with its overview. */
  paired: boolean;
  /** true when the overview is always put below the diagram instead of beside it (a horizontal diagram). */
  stacked: boolean;
  /** The rows of the item tables of the overview range (wireframes only). */
  rows: ItemRow[];
  /** The notes of a sequence diagram with a `%% @link-headings` marker, with the labels they define and jump to. */
  notes?: LinkedNote[];
  /** The labels of the notes (and block sections) of a sequence diagram with a `%% @link-headings` marker; one per name. */
  anchors?: LinkedAnchor[];
  /** The fragment blocks, in source order, with their indexes in the parsed blocks and counts of additional sections. */
  fragments?: { block: number; kind: string; sectionCount: number }[];
  /** The `autonumber` numbers of a sequence diagram laid out with its overview (`paired`). */
  numbers?: DiagramNumbers;
}

export interface LinkWarning {
  line: number;
  message: string;
}

export interface LinkResult {
  diagrams: DiagramInfo[];
  warnings: LinkWarning[];
}

export function isMermaidFence(token: Token): boolean {
  return token.type === 'fence' && token.info.trim().split(/\s+/)[0] === 'mermaid';
}

/** The kind of a mermaid fence whose items can be linked to headings, if it is one. */
export function diagramKind(token: Token): MermaidKind | undefined {
  if (!isMermaidFence(token)) {
    return undefined;
  }
  if (isSequenceDiagram(token.content)) {
    return 'sequence';
  }
  return NODE_DIAGRAMS.find((d) => d.is(token.content))?.kind;
}

/** Plain text of a heading's inline token. */
export function headingText(inline: Token | undefined): string {
  if (!inline) {
    return '';
  }
  if (!inline.children) {
    return inline.content;
  }
  return inline.children
    .map((child) => {
      switch (child.type) {
        case 'text':
        case 'code_inline':
          return child.content;
        case 'softbreak':
        case 'hardbreak':
          return ' ';
        default:
          return '';
      }
    })
    .join('');
}

/**
 * The heading level of the steps: the one most linked headings have (the shallowest on a tie),
 * so that a single `@ref` to e.g. a parent heading does not change it.
 */
function stepLevel(linkedLevels: number[]): number | undefined {
  const counts = new Map<number, number>();
  for (const level of linkedLevels) {
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  let best: number | undefined;
  for (const [level, count] of counts) {
    const bestCount = best === undefined ? 0 : counts.get(best)!;
    if (count > bestCount || (count === bestCount && level < best!)) {
      best = level;
    }
  }
  return best;
}

/** A diagram of the mermaid fence `token`, of `kind`, with its arrows / nodes, and the problems of its directives. */
function mermaidDiagram(token: Token, index: number, kind: MermaidKind, id: number, translate: Translate, warnings: LinkWarning[]): DiagramInfo {
  const firstLine = (token.map?.[0] ?? 0) + 1;
  const wording = diagramWording(kind, translate);
  const nodes = NODE_DIAGRAMS.find((d) => d.kind === kind)?.parse(token.content, firstLine);
  let sequence: ParsedSequence | undefined;
  let parsed: { messages: LinkedMessage[]; markerLine?: number; legacyMarkerLine?: number };
  if (nodes) {
    parsed = { messages: nodes.nodes, markerLine: nodes.markerLine, legacyMarkerLine: nodes.legacyMarkerLine };
  } else {
    parsed = sequence = parseSequence(token.content, firstLine);
  }
  const { messages, markerLine, legacyMarkerLine } = parsed;
  if (legacyMarkerLine !== undefined) {
    warnings.push({ line: legacyMarkerLine, message: translate('"%% @seq-notes" is no longer supported. Write "%% @link-headings" instead.') });
  }
  if (markerLine === undefined) {
    const refLines = new Set(messages.filter((m) => m.ref !== undefined).map((m) => m.refLine ?? m.line));
    if (sequence?.unusedRefPair) {
      refLines.add(sequence.unusedRefPair.line);
    }
    for (const line of refLines) {
      warnings.push({ line, message: wording.refWithoutMarker });
    }
  } else if (token.level !== 0) {
    warnings.push({ line: markerLine, message: wording.markerNotTopLevel });
  }
  const paired = markerLine !== undefined && token.level === 0;
  const stacked = nodes?.horizontal ?? false;
  const diagram: DiagramInfo = { id, kind, fenceIndex: index, overviewStart: index + 1, rangeEnd: index + 1, messages, unlinkedHeadings: [], headings: [], paired, stacked, rows: [] };
  // Like `@ref`, not in a diagram inside a list or blockquote, for which the marker is reported.
  if (sequence && (markerLine === undefined || paired)) {
    Object.assign(diagram, noteJumps(sequence, markerLine !== undefined, translate, warnings));
  }
  if (sequence && paired) {
    diagram.numbers = { start: sequence.startNumber, restarts: sequence.restartsNumbers === true, next: sequence.nextNumber };
    if (sequence.unusedRefPair && wording.refPairWithoutCall) {
      const { line, ref } = sequence.unusedRefPair;
      warnings.push({ line, message: wording.refPairWithoutCall(ref) });
    }
    if (wording.refPairWithoutReturn) {
      for (const { line, ref } of sequence.unpairedRefs ?? []) {
        warnings.push({ line, message: wording.refPairWithoutReturn(ref) });
      }
    }
  }
  return diagram;
}

/**
 * The notes and labels of a sequence diagram for jumping between them, with the problems of their directives. Only with
 * the `%% @link-headings` marker (`marked`), like `%% @ref`.
 */
function noteJumps(
  sequence: ParsedSequence,
  marked: boolean,
  translate: Translate,
  warnings: LinkWarning[],
): Pick<DiagramInfo, 'notes' | 'anchors' | 'fragments'> {
  const wording = noteJumpWording(translate);
  const { notes, anchors, strayDirectives } = sequence;
  if (!marked) {
    const lines = [...anchors.map((a) => a.markerLine), ...notes.map((n) => n.gotoLine), ...strayDirectives.map((d) => d.line)];
    for (const line of lines.filter((l) => l !== undefined).sort((a, b) => a - b)) {
      warnings.push({ line, message: wording.withoutMarker });
    }
    return {};
  }
  for (const stray of strayDirectives) {
    const messages = { anchor: wording.strayAnchor, goto: wording.strayGoto, gotoOnLabel: wording.gotoOnLabel };
    warnings.push({ line: stray.line, message: messages[stray.directive] });
  }
  const byName = new Map<string, LinkedAnchor>();
  for (const anchor of anchors) {
    if (byName.has(anchor.name)) {
      warnings.push({ line: anchor.markerLine ?? anchor.line, message: wording.duplicateAnchor(anchor.name) });
      // Only the first one is a label: the note of another one is shown as it is.
      const note = anchor.note === undefined ? undefined : notes[anchor.note];
      if (note) {
        delete note.anchor;
      }
    } else {
      byName.set(anchor.name, { ...anchor });
    }
  }
  // A `goto` to a label the diagram does not have is kept for `jumpsBetweenDiagrams`, which looks in the other diagrams.
  const linkedAnchors = [...byName.values()];
  const fragments = linkedAnchors.some((anchor) => anchor.section !== undefined)
    ? sequence.blocks.flatMap(({ kind, sections }, block) => hasSequenceCondition(kind) ? [{ block, kind, sectionCount: sections.length }] : [])
    : undefined;
  return { notes, anchors: linkedAnchors, fragments };
}

/**
 * Resolves the jumps of the notes to labels their own diagram does not have: to the label of the one other diagram of the
 * document that has it. Reports those no other diagram has, or more than one has.
 */
function jumpsBetweenDiagrams(diagrams: DiagramInfo[], translate: Translate, warnings: LinkWarning[]): void {
  const wording = noteJumpWording(translate);
  const byName = new Map<string, { diagram: DiagramInfo; anchor: LinkedAnchor }[]>();
  for (const diagram of diagrams) {
    for (const anchor of diagram.anchors ?? []) {
      const found = byName.get(anchor.name) ?? [];
      found.push({ diagram, anchor });
      byName.set(anchor.name, found);
    }
  }
  for (const diagram of diagrams) {
    const own = new Set(diagram.anchors?.map((a) => a.name));
    for (const note of diagram.notes ?? []) {
      if (note.goto === undefined || own.has(note.goto)) {
        continue;
      }
      const found = byName.get(note.goto) ?? [];
      if (found.length === 1) {
        note.gotoDiagram = found[0].diagram.id;
        found[0].anchor.jumpedFrom = true;
        continue;
      }
      const line = note.gotoLine ?? note.line;
      warnings.push({ line, message: found.length === 0 ? wording.gotoNotFound(note.goto) : wording.gotoAmbiguous(note.goto) });
      delete note.goto;
    }
  }
}

/**
 * Checks that a sequence diagram (laid out with its overview) starting with `autonumber <start>` above 1 continues the
 * numbers of the one before it in the document, as a long sequence split into diagrams does: `<start>` is the number an
 * arrow after the last numbered arrow of the diagram before would have used, with the same step. A diagram starting
 * with `autonumber` or `autonumber 1`
 * numbers its arrows again, and is not checked. The numbers of a diagram whose start differs are taken as if it were
 * corrected, so that all the diagrams after an arrow added or removed are reported at once.
 */
function numbersBetweenDiagrams(diagrams: DiagramInfo[], translate: Translate, warnings: LinkWarning[]): void {
  /** The number after the last arrow of the diagram before, as corrected. */
  let next: number | undefined;
  for (const diagram of diagrams) {
    const numbers = diagram.numbers;
    if (!numbers) {
      continue;
    }
    const { start } = numbers;
    let shift = 0;
    if (start && start.value > 1 && next !== undefined) {
      numbers.continues = true;
    }
    if (start && next !== undefined && numbers.continues && start.value !== next) {
      numbers.expected = next;
      shift = next - start.value;
      warnings.push({
        line: start.line,
        message: translate(
          'autonumber {0} does not continue the numbers of the sequence diagram before it, whose next number is {1}.',
          start.value,
          next,
        ),
      });
    }
    // Numbered again by an `autonumber <start>` after its first numbered arrow, its last numbers do not move with its start.
    next = numbers.next === undefined ? undefined : roundNumber(numbers.next + (numbers.restarts ? 0 : shift));
  }
}

/**
 * A diagram of the wireframe token `token`, with a part (node) per number of its `data-item`s and of the selectors of its
 * options, and the problems of its file and options. The parts written in its file have the line of the wireframe, those
 * of its options the line of the options.
 */
function wireframeDiagram(token: Token, index: number, id: number, translate: Translate, warnings: LinkWarning[]): DiagramInfo {
  const { src, options, file, parts } = wireframeOf(token)!;
  const line = token.map?.[0] ?? 0;
  const messages: LinkedMessage[] = [];
  if (file === null) {
    warnings.push({ line, message: translate('The wireframe "{0}" could not be read.', sourcePath(src)) });
  }
  for (const part of parts ?? []) {
    const number = partNumber(part.item);
    if (number === undefined) {
      warnings.push({ line, message: translate('data-item "{0}" of the wireframe "{1}" is not a number.', part.item, sourcePath(src)) });
    } else if (!messages.some((m) => m.nodeId === String(number))) {
      // Several elements with a number are one part: e.g. the options of a radio button.
      messages.push({ index: messages.length, line, text: String(number), nodeId: String(number), ...(part.ref !== undefined ? { ref: part.ref } : {}) });
    }
  }
  // The parts numbered by selectors, which the webview finds in the page: like those of the HTML, only with its file.
  for (const { number } of file ? (options.items ?? []) : []) {
    if (!messages.some((m) => m.nodeId === String(number))) {
      messages.push({ index: messages.length, line: options.line ?? line, text: String(number), nodeId: String(number) });
    }
  }
  if (options.linkHeadings && token.level !== 0) {
    warnings.push({ line: options.line ?? line, message: diagramWording('wireframe', translate).markerNotTopLevel });
  }
  const paired = options.linkHeadings && token.level === 0;
  return { id, kind: 'wireframe', fenceIndex: index, overviewStart: index + 1, rangeEnd: index + 1, messages, unlinkedHeadings: [], headings: [], paired, stacked: options.stacked, rows: [] };
}

/** Records the blank lines before each fence. Reference and footnote definitions can disappear from the token stream. */
export function markDiagramGaps(tokens: Token[], source: string): void {
  let lines: string[] | undefined;
  for (const token of tokens) {
    if (token.level !== 0 || !token.map || !isMermaidFence(token)) {
      continue;
    }
    lines ??= source.split('\n');
    let gapStart = token.map[0];
    while (gapStart > 0 && /^[ \t]*$/.test(lines[gapStart - 1])) {
      gapStart--;
    }
    token.meta = { ...token.meta, diagramGapStart: gapStart };
  }
}

/**
 * The paired diagrams (in document order) grouped with those laid out with the same overview: mermaid diagrams written
 * one right after the other (nothing but blank lines between them, or the blocks of a revision put there by
 * `renderDiff`). A wireframe is never grouped.
 */
function groupDiagrams(tokens: Token[], paired: DiagramInfo[]): DiagramInfo[][] {
  const groups: DiagramInfo[][] = [];
  for (const diagram of paired) {
    const group = groups[groups.length - 1];
    const previous = group?.[group.length - 1];
    if (previous && previous.kind !== 'wireframe' && diagram.kind !== 'wireframe' && diagramsAreAdjacent(tokens, previous.fenceIndex, diagram.fenceIndex)) {
      group.push(diagram);
    } else {
      groups.push([diagram]);
    }
  }
  return groups;
}

/** Both the current Markdown and its rendered tokens must be clear between the fences, apart from diff deletions. */
function diagramsAreAdjacent(tokens: Token[], previous: number, next: number): boolean {
  const previousEnd = tokens[previous].map?.[1];
  const gapStart = tokens[next].meta?.diagramGapStart;
  if (typeof gapStart === 'number' && previousEnd !== undefined && gapStart > previousEnd) {
    return false;
  }
  return tokens.slice(previous + 1, next).every((t) => (t.meta as Record<string, unknown> | null)?.[RENDERED_HTML] === true);
}

/** Links the arrows / nodes (or parts) of `diagram` to the headings of its overview. */
function linkItems(
  diagram: DiagramInfo,
  tokens: Token[],
  headings: Map<string, string>,
  numberedHeadings: Map<string, string[]>,
  steps: Map<string, StepNumber>,
  translate: Translate,
  warnings: LinkWarning[],
): void {
  const wording = diagramWording(diagram.kind, translate);
  if (diagram.kind === 'wireframe') {
    linkParts(diagram, tokens, headings, numberedHeadings, steps, wording, warnings);
  } else {
    const reportedRefLines = new Set<number>();
    for (const message of diagram.messages) {
      const label = normalizeLabel(message.ref ?? message.text);
      const number = message.number;
      // Compared as numbers, so that `01.` matches arrow 1.
      const numbered = numberedHeadings.get(label) ?? [];
      // A return follows its call even when its number would match a different numbered heading.
      const target = message.pairOf === undefined
        ? headings.get(label) ?? numbered.find((id) => Number(steps.get(id)!.value) === number) ?? numbered[0]
        : diagram.messages[message.pairOf].target;
      if (target) {
        message.target = target;
        const step = steps.get(target);
        if (step && number !== undefined) {
          message.numberInHeading = Number(step.value) === number;
        }
      } else if (message.ref !== undefined) {
        const line = message.refLine ?? message.line;
        if (!reportedRefLines.has(line)) {
          warnings.push({ line, message: wording.refNotFound(message.ref) });
          reportedRefLines.add(line);
        }
      }
    }
  }

  for (const anchor of diagram.anchors ?? []) {
    anchor.firstTarget = diagram.messages.slice(anchor.firstMessage, anchor.endMessage).find((m) => m.target)?.target;
  }
}

/**
 * Finds the diagrams whose items can be linked and resolves the arrow / node → heading links of the ones
 * marked with `%% @link-headings` (or the option `link-headings` of a wireframe). Headings must already carry an `id` attribute.
 *
 * Only top-level (level 0) fences are paired, so the overview range always
 * starts and ends on a top-level block boundary and can be rendered on its own.
 */
export function linkDiagrams(tokens: Token[], translate: Translate = formatMessage): LinkResult {
  const warnings: LinkWarning[] = [...wireframeWarnings(tokens)];

  const diagrams: DiagramInfo[] = [];
  tokens.forEach((token, index) => {
    const kind = diagramKind(token);
    if (kind) {
      diagrams.push(mermaidDiagram(token, index, kind, diagrams.length, translate, warnings));
    } else if (wireframeOf(token)) {
      diagrams.push(wireframeDiagram(token, index, diagrams.length, translate, warnings));
    }
  });

  jumpsBetweenDiagrams(diagrams, translate, warnings);
  numbersBetweenDiagrams(diagrams, translate, warnings);

  const pairedFences = new Set(diagrams.filter((d) => d.paired).map((d) => d.fenceIndex));

  for (const token of tokens) {
    if (token.level === 0 && token.type === 'html_block' && LEGACY_END_MARKER_RE.test(token.content)) {
      warnings.push({
        line: token.map?.[0] ?? 0,
        message: translate('"<!-- seq-notes:end -->" is no longer supported. Write "<!-- link-headings:end -->" instead.'),
      });
    }
  }

  for (const group of groupDiagrams(tokens, diagrams.filter((d) => d.paired))) {
    const last = group[group.length - 1];
    const start = last.fenceIndex + 1;
    let end = start;
    while (end < tokens.length) {
      const t = tokens[end];
      if (
        pairedFences.has(end) ||
        (t.level === 0 && t.type === 'html_block' && END_MARKER_RE.test(t.content)) ||
        // The footnotes gathered at the end of the document are not part of the steps.
        t.type === 'footnote_block_open'
      ) {
        break;
      }
      end++;
    }

    const headings = new Map<string, string>();
    // Numbered headings (`3. Fetch user`) by their text without the number, used when no heading matches exactly.
    const numberedHeadings = new Map<string, string[]>();
    const steps = new Map<string, StepNumber>();
    const headingTokens: OverviewHeading[] = [];
    let firstHeading: string | undefined;
    for (let i = start; i < end; i++) {
      const t = tokens[i];
      const id = t.type === 'heading_open' ? t.attrGet('id') : null;
      if (id) {
        // Headings inside lists or blockquotes are not steps of the overview.
        const key = normalizeLabel(headingText(tokens[i + 1]));
        firstHeading ??= key || undefined;
        if (t.level === 0) {
          headingTokens.push({ index: i, id: String(id), level: Number(t.tag.slice(1)), line: t.map?.[0] ?? 0, text: key, refTarget: !headings.has(key) });
        }
        if (!headings.has(key)) {
          headings.set(key, String(id));
        }
        const step = stripStepNumber(key);
        if (step) {
          steps.set(String(id), step);
          numberedHeadings.set(step.text, [...(numberedHeadings.get(step.text) ?? []), String(id)]);
        }
      }
    }

    for (const diagram of group) {
      diagram.overviewStart = start;
      diagram.rangeEnd = end;
      diagram.headings = headingTokens;
      if (group.length > 1) {
        diagram.group = group.map((d) => d.id);
        diagram.tabHeading = headingTokens[0]?.text || firstHeading;
      }
      linkItems(diagram, tokens, headings, numberedHeadings, steps, translate, warnings);
    }

    // The headings of a group are steps when an item of any of its diagrams is linked to them.
    const targets = new Set(group.flatMap((d) => d.messages.map((m) => m.target)).filter((t) => t !== undefined));
    if (targets.size === 0) {
      continue;
    }
    const level = stepLevel(headingTokens.filter((h) => targets.has(h.id)).map((h) => h.level));
    const unlinkedHeadings = headingTokens.filter((h) => h.level === level && !targets.has(h.id)).map((h) => h.index);
    for (const diagram of group) {
      diagram.stepLevel = level;
      diagram.unlinkedHeadings = unlinkedHeadings;
      // A diagram with no link at all is reported as a whole (`nothingLinked`), not item by item.
      if (diagram.messages.some((m) => m.target)) {
        // A flowchart node without a label is not a step, like an arrow without a label.
        for (const message of diagram.messages.filter((m) => !m.target && m.labeled !== false)) {
          message.unlinked = true;
        }
        for (const row of diagram.rows.filter((r) => !r.target)) {
          row.unlinked = true;
        }
      }
    }
  }

  warnings.sort((a, b) => a.line - b.line);
  return { diagrams, warnings };
}

/** The diagrams of the group of `diagram` (found in `diagrams` by their ids), or `diagram` alone. */
export function groupOf(diagram: DiagramInfo, diagrams: readonly DiagramInfo[]): DiagramInfo[] {
  return diagram.group?.map((id) => diagrams.find((d) => d.id === id) ?? diagram).filter((d, i, all) => all.indexOf(d) === i) ?? [diagram];
}

/** A step heading numbered by hand (`### 3. Fetch user`) with a number other than that of an arrow linked to it. */
export interface NumberMismatch {
  heading: OverviewHeading;
  /** The `autonumber` numbers of the arrows linked to the heading, in ascending order. */
  numbers: number[];
}

/**
 * The headings of a diagram with `autonumber` whose own number differs from that of an arrow linked to them, where the
 * preview shows the arrow's number next to the heading's: the numbers drift apart as arrows are added or removed.
 * A heading with the very text of the arrow (or of its `%% @ref`), such as `2.0 Upgrade`, is not numbered by hand.
 */
export function numberMismatches(diagram: DiagramInfo, diagrams: readonly DiagramInfo[] = [diagram]): NumberMismatch[] {
  // Those of a group, whose diagrams share the headings, with the first one.
  if (diagram.group && diagram.group[0] !== diagram.id) {
    return [];
  }
  const messages = groupOf(diagram, diagrams).flatMap((d) => d.messages);
  const text = new Map(diagram.headings.map((h) => [h.id, h.text]));
  const mismatched = new Set(
    messages
      .filter((m) => m.numberInHeading === false && normalizeLabel(m.ref ?? m.text) !== text.get(m.target!))
      .map((m) => m.target),
  );
  const numbersByHeading = new Map<string, number[]>();
  for (const { target, number } of messages) {
    if (target !== undefined && number !== undefined && mismatched.has(target)) {
      const numbers = numbersByHeading.get(target);
      if (numbers) {
        numbers.push(number);
      } else {
        numbersByHeading.set(target, [number]);
      }
    }
  }
  return diagram.headings
    .filter((h) => mismatched.has(h.id))
    .map((heading) => ({
      heading,
      numbers: (numbersByHeading.get(heading.id) ?? []).sort((a, b) => a - b),
    }));
}

/**
 * Links the parts of a wireframe to the headings of its overview range numbered like them (or to the heading of their
 * `data-ref`, as `%% @ref`), and to the rows of its item tables with their numbers. A part linked to rows only gets a target of its own,
 * which the rows share.
 */
function linkParts(
  diagram: DiagramInfo,
  tokens: Token[],
  headings: Map<string, string>,
  numberedHeadings: Map<string, string[]>,
  steps: Map<string, StepNumber>,
  wording: LinkWording,
  warnings: LinkWarning[],
): void {
  // The first heading of the range with each number.
  const numbered = new Map<number, string>();
  for (const [id, step] of steps) {
    const number = Number(step.value);
    if (!numbered.has(number)) {
      numbered.set(number, id);
    }
  }
  const parts = new Map(diagram.messages.map((m) => [Number(m.nodeId), m]));
  for (const [number, part] of parts) {
    if (part.ref === undefined) {
      part.target = numbered.get(number);
      continue;
    }
    // Like `%% @ref`, a numbered heading by its text without the number when no heading has the text.
    const label = normalizeLabel(part.ref);
    part.target = headings.get(label) ?? numberedHeadings.get(label)?.[0];
    if (part.target === undefined) {
      warnings.push({ line: part.line, message: wording.refNotFound(part.ref) });
    }
  }
  diagram.rows = itemRows(tokens, diagram.overviewStart, diagram.rangeEnd);
  for (const row of diagram.rows) {
    const number = partNumber(row.item);
    const part = number === undefined ? undefined : parts.get(number);
    if (part) {
      part.target ??= `seqnotes-part-${diagram.id}-${number}`;
      row.target = part.target;
    }
  }
}
