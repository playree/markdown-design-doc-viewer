import type { MarkdownIt, Token } from 'markdown-it';
import { diagramWording } from '../diagrams/diagramWording';
import { formatMessage, type Translate } from '../shared/l10n';
import { canPlaceDetailMarker } from '../markdown/detail';
import { codeBlockBorders } from '../markdown/codeColumns';
import { diagramKind, groupOf, linkDiagrams, numberMismatches, type DiagramInfo, type LinkedMessage, type MermaidKind, type OverviewHeading } from '../markdown/linker';
import { autonumberStartRange, normalizeLabel, stripStepNumber } from '../diagrams/sequence';
import { fragmentLinksOf, linkEditsFor, type FragmentLinks } from './fragmentLinks';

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
  /** Edits applied together with `edit`, none of them overlapping: on the other lines it fixes, or of the links it keeps. */
  otherEdits?: TextEdit[];
  /** The other lines whose problems it fixes too. */
  fixedLines?: number[];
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

/**
 * Headings an unlinked arrow can be linked to: the unlinked steps, or any heading when nothing is linked yet. In a group,
 * the steps no item of its own diagram is linked to, also those of the other diagrams, which share the headings.
 */
function linkableHeadings(diagram: DiagramInfo): OverviewHeading[] {
  const own = new Set(diagram.messages.map((m) => m.target));
  const headings =
    diagram.stepLevel === undefined
      ? diagram.headings
      : diagram.group
        ? diagram.headings.filter((h) => h.level === diagram.stepLevel && !own.has(h.id))
        : diagram.headings.filter((h) => diagram.unlinkedHeadings.includes(h.index));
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
 * Removes a plain-text number from the start of a heading, provided the rest still parses as the same kind of heading.
 */
function removeNumberEdit(
  md: MarkdownIt,
  lines: string[],
  tokens: Token[],
  heading: OverviewHeading,
  number: string,
): TextEdit | undefined {
  const source = lines[heading.line] ?? '';
  // The `#`s of an ATX heading, or the indent of the first line of a setext heading.
  const marker = /^ {0,3}(?:#{1,6}[ \t]+)?/.exec(source)![0];
  const rest = source.slice(marker.length);
  const written = stripStepNumber(rest);
  if (!written || written.value !== number) {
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
  return { start: { line: heading.line, character: start }, end: { line: heading.line, character: end }, text: '' };
}

/** Checks heading text and explicit arrow names once per overview for all the removal candidates. */
function numberRemovalEdits(md: MarkdownIt, lines: string[], tokens: Token[], diagram: DiagramInfo, group: DiagramInfo[], headings: OverviewHeading[]): TextEdit[] {
  const textById = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const { id, text } of diagram.headings) {
    textById.set(id, text);
    const unnumbered = stripStepNumber(text)?.text ?? text;
    counts.set(unnumbered, (counts.get(unnumbered) ?? 0) + 1);
  }
  const named = new Set<string>();
  // Those of all the diagrams of its group, which share the headings.
  for (const { target, ref, text } of group.flatMap((d) => d.messages)) {
    if (target !== undefined && normalizeLabel(ref ?? text) === textById.get(target)) {
      named.add(target);
    }
  }
  const edits: TextEdit[] = [];
  for (const heading of headings) {
    const shown = stripStepNumber(heading.text);
    if (!shown || counts.get(shown.text) !== 1 || named.has(heading.id)) {
      continue;
    }
    const edit = removeNumberEdit(md, lines, tokens, heading, shown.value);
    if (edit) {
      edits.push(edit);
    }
  }
  return edits;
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
 * `autonumber <start>` that does not continue the numbers of the sequence diagram before it. When several heading numbers
 * can be removed, a fix removes them all at once. Removing numbers rewrites the Markdown `#fragment` links of the document
 * to the new ids of the headings, and is not offered when the links cannot be kept (`linkEditsFor`).
 */
export function quickFixes(md: MarkdownIt, source: string, line: number, t: Translate = formatMessage): QuickFix[] {
  return quickFixesByLine(md, source, [line], t).get(line) ?? [];
}

/**
 * What the quick fixes of a version of a document are found from (`quickFixesByLine`): parsed once, so that the fixes of
 * its lines can be asked for again (e.g. as the cursor moves) without parsing it again. Not changed by the fixes.
 */
export interface QuickFixDocument {
  readonly source: string;
  readonly sourceLines: string[];
  readonly tokens: Token[];
  readonly referenceDefinitionLines: [number, number][];
  readonly diagrams: (DiagramInfo & { kind: MermaidKind })[];
  readonly mismatches: { diagram: DiagramInfo & { kind: MermaidKind }; headings: OverviewHeading[] }[];
  readonly t: Translate;
  /** The `#fragment` links of the document, found once when needed. */
  links?: FragmentLinks;
}

/** Parses `source` for its quick fixes (`quickFixesByLine`). */
export function prepareQuickFixes(md: MarkdownIt, source: string, t: Translate = formatMessage): QuickFixDocument {
  const referenceDefinitionLines: [number, number][] = [];
  const tokens = md.parse(source, { referenceDefinitionLines });
  const diagrams = mermaidDiagrams(tokens, t).filter((d) => d.paired);
  const mismatches = diagrams.map((diagram) => ({ diagram, headings: numberMismatches(diagram, diagrams).map(({ heading }) => heading) }));
  return { source, sourceLines: source.split(/\r?\n/), tokens, referenceDefinitionLines, diagrams, mismatches, t };
}

/** `quickFixes` for several lines, parsing the document once (or not at all, given what `prepareQuickFixes` found). */
export function quickFixesByLine(md: MarkdownIt, source: string | QuickFixDocument, lines: number[], t: Translate = formatMessage): Map<number, QuickFix[]> {
  const document = typeof source === 'string' ? prepareQuickFixes(md, source, t) : source;
  return fixesByLine(md, document, lines);
}

function fixesByLine(md: MarkdownIt, document: QuickFixDocument, lines: number[]): Map<number, QuickFix[]> {
  const { sourceLines, tokens, referenceDefinitionLines, diagrams, mismatches, t } = document;
  const requested = new Set(lines);
  const removals = new Map<number, TextEdit>();
  if (mismatches.some(({ headings }) => headings.some((heading) => requested.has(heading.line)))) {
    for (const { diagram, headings } of mismatches) {
      if (headings.length > 0) {
        for (const edit of numberRemovalEdits(md, sourceLines, tokens, diagram, groupOf(diagram, diagrams), headings)) {
          removals.set(edit.start.line, edit);
        }
      }
    }
  }
  const linkEdits = (edits: TextEdit[]): TextEdit[] | undefined =>
    linkEditsFor(md, sourceLines, (document.links ??= fragmentLinksOf(md, sourceLines, tokens, referenceDefinitionLines)), edits);
  // The fix that removes them all goes with the first line that has one only, not repeated for a range of several.
  const firstRemoval = removals.size > 1 ? lines.find((line) => removals.has(line)) : undefined;
  const removeAllLinks = firstRemoval !== undefined ? linkEdits([...removals.values()]) : undefined;
  const starts = new Map(diagrams.filter((d) => d.numbers?.expected !== undefined).map((d) => [d.numbers!.start!.line, d] as const));
  const borders = borderFixes(sourceLines, tokens, lines, t);
  return new Map(
    lines.map((line) => {
      const fixes = fixesAt(sourceLines, tokens, diagrams, line, t);
      const edit = removals.get(line);
      const removeLinks = edit && linkEdits([edit]);
      const remove: QuickFix | undefined = edit && removeLinks && {
        title: t('Remove the number from the heading'),
        edit,
        ...(removeLinks.length > 0 ? { otherEdits: removeLinks } : {}),
      };
      let removeAll: QuickFix | undefined;
      if (edit && line === firstRemoval && removeAllLinks) {
        const others = [...removals.values()].filter((other) => other !== edit);
        removeAll = {
          title: t('Remove the numbers from all mismatched headings'),
          edit,
          otherEdits: [...others, ...removeAllLinks],
          fixedLines: others.map((other) => other.start.line),
        };
      }
      const start = starts.get(line);
      const renumber = start && continueNumbersFix(sourceLines, start, t);
      return [line, [...fixes, ...(borders.get(line) ?? []), ...(remove ? [remove] : []), ...(removeAll ? [removeAll] : []), ...(renumber ? [renumber] : [])]];
    }),
  );
}

/**
 * The fixes of the right borders of the boxes in the code blocks (`boxBorderProblems`) on the requested lines: to the column
 * of the top of the box, and with the first line of a block with several, all those of the block that can be fixed.
 */
function borderFixes(lines: string[], tokens: Token[], requested: number[], t: Translate): Map<number, QuickFix[]> {
  const fixes = new Map<number, QuickFix[]>();
  const wanted = new Set(requested);
  for (const token of tokens) {
    const borders = codeBlockBorders(token);
    if (!borders || !borders.problems.some((p) => wanted.has(borders.start + p.line))) {
      continue;
    }
    const code = token.content.split('\n');
    const edits = new Map<number, { edit: TextEdit; expected: number }>();
    for (const { line: index, expected, fix } of borders.problems) {
      const line = borders.start + index;
      const text = code[index].trimEnd();
      const source = lines[line]?.trimEnd();
      // The code is the end of its line, after the indentation of a list or the `>` of a quote.
      if (!fix || source === undefined || !source.endsWith(text)) {
        continue;
      }
      const at = source.length - text.length + fix.at;
      edits.set(line, { edit: { start: { line, character: at }, end: { line, character: at + fix.remove }, text: fix.insert }, expected });
    }
    const first = requested.find((line) => edits.has(line));
    for (const [line, { edit, expected }] of edits) {
      if (!wanted.has(line)) {
        continue;
      }
      const lineFixes: QuickFix[] = [{ title: t('Align the right border at column {0}', expected), edit }];
      if (edits.size > 1 && line === first) {
        const others = [...edits.entries()].filter(([other]) => other !== line);
        lineFixes.push({
          // The lines without a fix keep their warnings: say how many are fixed.
          title: edits.size === borders.problems.length ?
            t('Align all the right borders of the code block') :
            t('Align the right borders of {0} of the {1} misaligned lines of the code block', edits.size, borders.problems.length),
          edit,
          otherEdits: others.map(([, other]) => other.edit),
          fixedLines: others.map(([other]) => other),
        });
      }
      fixes.set(line, lineFixes);
    }
  }
  return fixes;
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
