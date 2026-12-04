import type { MarkdownIt } from 'markdown-it';
import { diagramWording } from '../diagrams/diagramWording';
import { formatMessage, type Translate } from '../shared/l10n';
import { canPlaceDetailMarker } from '../markdown/detail';
import { diagramKind, linkDiagrams, numberMismatches, type DiagramInfo, type LinkedMessage, type MermaidKind, type OverviewHeading } from '../markdown/linker';
import { autonumberStartRange, normalizeLabel, stripStepNumber } from '../diagrams/sequence';

/** A 0-based position in the Markdown document. */
export interface Position {
  line: number;
  character: number;
}

export interface TextEdit {
  start: Position;
  end: Position;
  text: string;
}

export interface QuickFix {
  title: string;
  edit: TextEdit;
  /** Edits on other lines applied together with `edit`, none of them overlapping. */
  otherEdits?: TextEdit[];
}

export interface RefCandidate {
  /** Heading text to write after `@ref`. */
  text: string;
  /** true when an arrow (node) of the diagram is already linked to the heading. */
  linked: boolean;
}

export interface RefCandidates {
  /** Kind of the diagram the `@ref` is in. */
  kind: MermaidKind;
  candidates: RefCandidate[];
}

/** true when `line` is a content line of the fence whose source lines are [start, end). */
function inFence(lines: string[], map: [number, number] | null, line: number): boolean {
  if (!map || line <= map[0] || line >= map[1]) {
    return false;
  }
  // The closing fence, if there is one, is the last line of the map.
  return !(line === map[1] - 1 && /^\s*(`{3,}|~{3,})\s*$/.test(lines[line]));
}

/**
 * The kind of the diagram `line` is inside, when it is one whose items can be linked,
 * where `%% @link-headings` and `%% @ref` can be written.
 */
export function linkableDiagramAt(md: MarkdownIt, source: string, line: number): MermaidKind | undefined {
  const lines = source.split(/\r?\n/);
  const fence = md.parse(source, {}).find((t) => diagramKind(t) !== undefined && inFence(lines, t.map, line));
  return fence && diagramKind(fence);
}

/**
 * The headings a `%% @ref` on `line` can link to: the headings of the overview of the paired diagram
 * containing the line, those no arrow is linked to first. Undefined when the line is not in a paired diagram.
 */
export function refCandidates(md: MarkdownIt, source: string, line: number): RefCandidates | undefined {
  const lines = source.split(/\r?\n/);
  const tokens = md.parse(source, {});
  const diagram = mermaidDiagrams(tokens).find((d) => d.paired && inFence(lines, tokens[d.fenceIndex].map, line));
  if (!diagram) {
    return undefined;
  }
  const targets = new Set(diagram.messages.map((m) => m.target));
  // A heading with the text of an earlier one cannot be written as a `@ref`.
  const candidates = diagram.headings.filter((h) => h.text !== '' && h.refTarget).map((h) => ({ text: h.text, linked: targets.has(h.id) }));
  return { kind: diagram.kind, candidates: [...candidates.filter((c) => !c.linked), ...candidates.filter((c) => c.linked)] };
}

/**
 * The labels a `%% @goto` on `line` can jump to: those of the sequence diagram (with a `%% @link-headings` marker)
 * containing the line, in source order, then those of the other such diagrams of the document that only one of them
 * has, in document order. Undefined when the line is not in such a diagram.
 */
export function gotoCandidates(md: MarkdownIt, source: string, line: number): string[] | undefined {
  const lines = source.split(/\r?\n/);
  const tokens = md.parse(source, {});
  const diagrams = mermaidDiagrams(tokens).filter((d) => d.kind === 'sequence' && d.anchors);
  const diagram = diagrams.find((d) => inFence(lines, tokens[d.fenceIndex].map, line));
  if (!diagram) {
    return undefined;
  }
  const own = diagram.anchors!.map((a) => a.name);
  const others = diagrams.filter((d) => d !== diagram).flatMap((d) => d.anchors!.map((a) => a.name));
  const unique = others.filter((name) => !own.includes(name) && others.indexOf(name) === others.lastIndexOf(name));
  return [...own, ...unique];
}

/**
 * The mermaid diagrams of a document (`linkDiagrams`), whose `%% @ref`s are written in it. Those of the wireframes are in
 * their files.
 */
function mermaidDiagrams(tokens: ReturnType<MarkdownIt['parse']>, t?: Translate): (DiagramInfo & { kind: MermaidKind })[] {
  return linkDiagrams(tokens, t).diagrams.filter((d): d is DiagramInfo & { kind: MermaidKind } => d.kind !== 'wireframe');
}

/** A completion of a marker comment: its label, the snippet it inserts (`${1:…}` placeholders) and what it does. */
export interface MarkerCompletion {
  label: string;
  snippet: string;
  documentation: string;
}

/** `<!--` at the start of a line, then the word being written (after the cursor, up to `-->`, is not part of it). */
const DETAIL_PREFIX_RE = /^ {0,3}<!--\s*([\w:-]*)$/;

/**
 * The markers of the ranges of the detailed design (`<!-- detail -->`, src/markdown/detail.ts) to complete at `position`
 * of `text`, its line in the document (`source`, read only then): in a comment written at the start of a top-level line.
 * They replace the comment body in `[start, end)`, including an old label and any incomplete closer. A standard
 * `-->` stays in place. The HTML alternative `--!>` is replaced with `-->` for Markdown.
 */
export function detailMarkerCompletions(
  md: MarkdownIt,
  text: string,
  position: Position,
  source: () => string,
  t: Translate = formatMessage,
): { start: number; end: number; items: MarkerCompletion[] } | undefined {
  const word = DETAIL_PREFIX_RE.exec(text.slice(0, position.character));
  if (!word || !canPlaceDetailMarker(md.parse(source(), {}), position.line)) {
    return undefined;
  }
  const rest = text.slice(position.character);
  const closing = /--!?>/.exec(rest);
  if (closing && rest.slice(closing.index + closing[0].length).trim() !== '') {
    return undefined; // A detail marker needs its own line.
  }
  const keepClosing = closing?.[0] === '-->';
  const replacedLength = (keepClosing ? rest.slice(0, closing.index) : rest).trimEnd().length;
  const close = keepClosing ? (replacedLength === closing.index ? ' ' : '') : ' -->';
  return {
    start: position.character - word[1].length,
    end: position.character + replacedLength,
    items: [
      { label: 'detail', snippet: `detail${close}`, documentation: t('Fold the detailed design from here to <!-- detail:end -->, or the section of the heading right after.') },
      { label: 'detail: label', snippet: `detail: \${1:label}${close}`, documentation: t('Fold the detailed design, with the label shown on its bar.') },
      { label: 'detail:end', snippet: `detail:end${close}`, documentation: t('End the range of the detailed design.') },
    ],
  };
}

const indentOf = (line: string): string => /^\s*/.exec(line)![0];

/** Headings an unlinked arrow can be linked to: the unlinked steps, or any heading when nothing is linked yet. */
function linkableHeadings(diagram: DiagramInfo): OverviewHeading[] {
  const headings = diagram.stepLevel === undefined ? diagram.headings : diagram.headings.filter((h) => diagram.unlinkedHeadings.includes(h.index));
  return headings.filter((h) => h.text !== '' && h.refTarget);
}

/** Links `message` to `heading` by rewriting its directive, or by writing a `%% @ref` above it. */
function linkFix(lines: string[], message: LinkedMessage, heading: string, title: string): QuickFix {
  if (message.refLine !== undefined) {
    const line = message.refLine;
    const prefix = /^(\s*%%\s*@ref(?:-pair)?)\s/.exec(lines[line])?.[1] ?? `${indentOf(lines[line])}%% @ref`;
    return {
      title,
      edit: { start: { line, character: 0 }, end: { line, character: lines[line].length }, text: `${prefix} ${heading}` },
    };
  }
  const position = { line: message.line, character: 0 };
  return { title, edit: { start: position, end: position, text: `${indentOf(lines[message.line])}%% @ref ${heading}\n` } };
}

/**
 * When the overview runs to the footnotes gathered at the end of the document, which have no line:
 * the line after the last block of the overview, so that the heading goes above the footnote definitions after it.
 */
function beforeFootnotes(lines: string[], tokens: ReturnType<MarkdownIt['parse']>, diagram: DiagramInfo): number | undefined {
  if (tokens[diagram.rangeEnd]?.type !== 'footnote_block_open') {
    return undefined;
  }
  let line: number | undefined;
  for (let i = diagram.fenceIndex; i < diagram.rangeEnd; i++) {
    const map = tokens[i].map;
    if (tokens[i].level === 0 && map) {
      line = map[1];
    }
  }
  while (line !== undefined && line < lines.length && lines[line].trim() === '') {
    line++;
  }
  // Nothing but blank lines after it: at the end of the document.
  return line !== undefined && line < lines.length ? line : undefined;
}

/**
 * Adds a step heading for `message` to the overview: after the steps of the earlier arrows, before the next
 * step or the heading above the steps that follows them, or at the end of the overview.
 */
function addHeadingFix(lines: string[], tokens: ReturnType<MarkdownIt['parse']>, diagram: DiagramInfo, message: LinkedMessage, t: Translate): QuickFix | undefined {
  const level = diagram.stepLevel;
  const text = normalizeLabel(message.ref ?? message.text);
  if (level === undefined || text === '') {
    return undefined;
  }
  // Only the steps: an `@ref` to e.g. a parent heading does not tell where the step goes.
  const lineOf = new Map(diagram.headings.filter((h) => h.level === level).map((h) => [h.id, h.line]));
  const earlier = diagram.messages.filter((m) => m.index < message.index && m.target !== undefined).map((m) => lineOf.get(m.target!) ?? -1);
  const after = Math.max(-1, ...earlier);
  // The next step, or else the heading above the steps that ends them.
  const next = diagram.headings.find((h) => h.line > after && h.level === level) ?? diagram.headings.find((h) => h.line > after && h.level < level);
  const heading = `${'#'.repeat(level)} ${text}`;
  const title = t('Add heading "{0}" to the overview', text);

  const line = next?.line ?? tokens[diagram.rangeEnd]?.map?.[0] ?? beforeFootnotes(lines, tokens, diagram);
  if (line !== undefined) {
    const blankBefore = line === 0 || lines[line - 1].trim() === '';
    const position = { line, character: 0 };
    return { title, edit: { start: position, end: position, text: `${blankBefore ? '' : '\n'}${heading}\n\n` } };
  }
  // At the end of the document.
  const last = lines.length - 1;
  const endsWithNewline = lines[last] === '';
  const lastText = endsWithNewline ? lines[last - 1] : lines[last];
  const position = { line: last, character: lines[last].length };
  return { title, edit: { start: position, end: position, text: `${endsWithNewline ? '' : '\n'}${lastText?.trim() ? '\n' : ''}${heading}\n` } };
}

/**
 * Removes the number written at the start of a step heading (`### 3. Fetch user` → `### Fetch user`), so that the preview shows
 * the numbers of its arrows instead. Undefined when the number is not plain text at the start of the line (e.g. emphasized),
 * when another heading would have the text without the number, when an arrow or a `%% @ref` names the heading with its number,
 * or when the rest of the line would no longer be the heading (`(3) # Fetch user` of a setext heading).
 */
function removeNumberFix(
  md: MarkdownIt,
  lines: string[],
  tokens: ReturnType<MarkdownIt['parse']>,
  diagram: DiagramInfo,
  heading: OverviewHeading,
  t: Translate,
): QuickFix | undefined {
  const shown = stripStepNumber(heading.text);
  // Another heading with the text would take the links of this one.
  if (!shown || diagram.headings.some((h) => h !== heading && (stripStepNumber(h.text)?.text ?? h.text) === shown.text)) {
    return undefined;
  }
  // Linked by its text with the number, which removing it would break.
  if (diagram.messages.some((m) => m.target === heading.id && normalizeLabel(m.ref ?? m.text) === heading.text)) {
    return undefined;
  }
  const source = lines[heading.line] ?? '';
  // The `#`s of an ATX heading, or the indent of the first line of a setext heading.
  const marker = /^ {0,3}(?:#{1,6}[ \t]+)?/.exec(source)![0];
  const rest = source.slice(marker.length);
  const written = stripStepNumber(rest);
  if (!written || written.value !== shown.value) {
    return undefined;
  }
  // `stripStepNumber` trims the text it is given.
  const start = marker.length + rest.length - rest.trimStart().length;
  const end = start + rest.trim().length - written.text.length;
  // The heading (with the underline of a setext one) without the number must still be the same heading.
  const open = tokens[heading.index];
  const last = open.map?.[1] ?? heading.line + 1;
  const edited = [source.slice(0, start) + source.slice(end), ...lines.slice(heading.line + 1, last)];
  const reparsed = md.parse(edited.join('\n'), {});
  if (reparsed[0]?.type !== 'heading_open' || reparsed[0].tag !== open.tag || reparsed[0].map?.[1] !== edited.length) {
    return undefined;
  }
  return {
    title: t('Remove the number from the heading'),
    edit: { start: { line: heading.line, character: start }, end: { line: heading.line, character: end }, text: '' },
  };
}

/** Replaces the start number of the `autonumber <start>` of a sequence diagram that does not continue the one before it. */
function continueNumbersFix(lines: string[], diagram: DiagramInfo, t: Translate): QuickFix | undefined {
  const { start, expected } = diagram.numbers ?? {};
  if (!start || expected === undefined) {
    return undefined;
  }
  const line = lines[start.line] ?? '';
  // markdown-it strips the leading fence indentation, so the statement's offset from the end is stable.
  const offset = line.length - start.fromLineEnd;
  const range = offset >= 0 ? autonumberStartRange(line, offset) : undefined;
  if (!range || Number(line.slice(range.start, range.end)) !== start.value) {
    return undefined;
  }
  return {
    title: t('Change to autonumber {0}', expected),
    edit: { start: { line: start.line, character: range.start }, end: { line: start.line, character: range.end }, text: String(expected) },
  };
}

/**
 * Fixes for the link problems reported on `line` by `collectIssues`: an arrow without a heading,
 * a `%% @ref` to a missing heading, a step heading without an arrow, a step heading numbered unlike its arrows and an
 * `autonumber <start>` that does not continue the numbers of the sequence diagram before it. A numbered heading whose
 * number can be removed also gets a fix that removes the numbers of all such headings of the document, when there are several.
 */
export function quickFixes(md: MarkdownIt, source: string, line: number, t: Translate = formatMessage): QuickFix[] {
  return quickFixesByLine(md, source, [line], t).get(line) ?? [];
}

/** `quickFixes` for several lines, parsing the document once. */
export function quickFixesByLine(md: MarkdownIt, source: string, lines: number[], t: Translate = formatMessage): Map<number, QuickFix[]> {
  const sourceLines = source.split(/\r?\n/);
  const tokens = md.parse(source, {});
  const diagrams = mermaidDiagrams(tokens, t).filter((d) => d.paired);
  // The step headings numbered unlike their arrows, by line: found once for all the lines.
  const mismatches = new Map(diagrams.flatMap((diagram) => numberMismatches(diagram).map(({ heading }) => [heading.line, { diagram, heading }] as const)));
  // The numbers that can be removed, by line: all of them, when a line asks for one, for the fix that removes them all.
  // Each fix checks the heading against the others without their numbers, so they can be applied together.
  const removals = new Map<number, QuickFix>();
  if (lines.some((line) => mismatches.has(line))) {
    for (const [line, { diagram, heading }] of mismatches) {
      const remove = removeNumberFix(md, sourceLines, tokens, diagram, heading, t);
      if (remove) {
        removals.set(line, remove);
      }
    }
  }
  // The fix that removes them all goes with the first line that has one only, not repeated for a range of several.
  const removeAllLine = removals.size > 1 ? lines.find((line) => removals.has(line)) : undefined;
  const starts = new Map(diagrams.filter((d) => d.numbers?.expected !== undefined).map((d) => [d.numbers!.start!.line, d] as const));
  return new Map(
    lines.map((line) => {
      const fixes = fixesAt(sourceLines, tokens, diagrams, line, t);
      const remove = removals.get(line);
      const removeAll: QuickFix | undefined = remove && line === removeAllLine
        ? {
            title: t('Remove the numbers from all mismatched headings'),
            edit: remove.edit,
            otherEdits: [...removals].filter(([other]) => other !== line).map(([, fix]) => fix.edit),
          }
        : undefined;
      const start = starts.get(line);
      const renumber = start && continueNumbersFix(sourceLines, start, t);
      return [line, [...fixes, ...(remove ? [remove] : []), ...(removeAll ? [removeAll] : []), ...(renumber ? [renumber] : [])]];
    }),
  );
}

/** false when a `%% @ref` written above the line would go to another arrow or node on it. */
const canWriteRef = (message: LinkedMessage): boolean => message.refLine !== undefined || message.refable !== false;

function fixesAt(lines: string[], tokens: ReturnType<MarkdownIt['parse']>, diagrams: (DiagramInfo & { kind: MermaidKind })[], line: number, t: Translate): QuickFix[] {
  const fixes: QuickFix[] = [];
  for (const diagram of diagrams) {
    // Arrows / nodes without a heading, or the directive of one. A pair has one directive and one place for its heading.
    const messages = diagram.messages.filter((m) => !m.target && (m.refLine === line || (m.line === line && (m.unlinked || m.ref !== undefined))));
    const links = new Set(messages.map((m) => m.pairOf === undefined ? m : diagram.messages[m.pairOf]));
    for (const message of links) {
      for (const heading of canWriteRef(message) ? linkableHeadings(diagram) : []) {
        const title = message.ref !== undefined ? t('Change @ref to heading "{0}"', heading.text) : t('Link to heading "{0}" with @ref', heading.text);
        fixes.push(linkFix(lines, message, heading.text, title));
      }
      const add = addHeadingFix(lines, tokens, diagram, message, t);
      if (add) {
        fixes.push(add);
      }
    }

    // A step heading without an arrow.
    const step = diagram.headings.find((h) => h.line === line && diagram.unlinkedHeadings.includes(h.index));
    if (step && step.text !== '' && step.refTarget) {
      const wording = diagramWording(diagram.kind, t);
      for (const m of diagram.messages.filter((m) => m.unlinked && m.pairOf === undefined && canWriteRef(m))) {
        const label = normalizeLabel(m.text) || `#${m.index + 1}`;
        fixes.push(linkFix(lines, m, step.text, wording.linkItemFix(label)));
      }
    }
  }
  return fixes;
}
