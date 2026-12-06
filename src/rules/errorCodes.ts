/**
 * The error codes of the rules of a `.mdddrc.json` (`errorCodes`): the `break` blocks of the sequence diagrams without a
 * code, the codes used that the error code tables do not define, and those they define that are not used. Called by
 * `checkRules` (src/rules/check.ts) with the texts it reads from the document.
 */
import type { Token } from 'markdown-it';
import type { Translate } from '../shared/l10n';
import { diagramKind, isMermaidFence } from '../markdown/linker';
import { hasSequenceCondition, parseSequence, type SequenceBlock } from '../diagrams/sequence';
import type { ErrorCodeRule, RuleSet } from './config';
import type { RulePattern } from './regex';

/** A text the codes are looked for in, with its 0-based line; `cell` is the token index of its cell in a table. */
export interface CodeText {
  line: number;
  text: string;
  cell?: number;
}

/** A cell of the column of the codes in an error code table. */
export interface DefinitionCell {
  line: number;
  text: string;
  /** Its token index (`Cell.open`). */
  cell: number;
}

type Report = (line: number, rule: string, message: string) => void;

const WORD_CHAR = /[A-Za-z0-9_]/;

/** The codes written in `text`: the matches of `pattern` not right after nor before a letter or digit of ASCII or `_`. */
export function codesIn(text: string, pattern: RulePattern): string[] {
  return pattern
    .findAll(text)
    .filter(({ index, text: code }) => !WORD_CHAR.test(text[index - 1] ?? '') && !WORD_CHAR.test(text[index + code.length] ?? ''))
    .map(({ text: code }) => code);
}

/** The error codes of the applied rule sets: their pattern and their table, each of the last set that gives it. */
export function errorCodesOf(sets: readonly RuleSet[]): ErrorCodeRule | undefined {
  let rule: ErrorCodeRule | undefined;
  for (const set of sets) {
    if (set.errorCodes) {
      rule = { pattern: set.errorCodes.pattern ?? rule?.pattern, table: set.errorCodes.table ?? rule?.table };
    }
  }
  return rule;
}

/**
 * Checks the error codes of the document. `texts` are the texts where the codes are used (the paragraphs, the cells, the
 * headings); the code blocks and the diagrams are read here. `definitions` are the cells of the column of the codes of
 * the tables of the kind, or undefined when the document has none of them: then only the `break` blocks are checked.
 */
export function checkErrorCodes(
  tokens: Token[],
  rule: ErrorCodeRule,
  texts: readonly CodeText[],
  definitions: readonly DefinitionCell[] | undefined,
  report: Report,
  t: Translate,
): void {
  const { pattern } = rule;
  if (!pattern) {
    return;
  }
  const used: CodeText[] | undefined = definitions && rule.table ? [...texts] : undefined;
  for (const token of tokens) {
    if (token.type !== 'fence' && token.type !== 'code_block') {
      continue;
    }
    const first = (token.map?.[0] ?? 0) + (token.type === 'fence' ? 1 : 0);
    if (diagramKind(token) !== 'sequence') {
      if (used) {
        const mermaid = isMermaidFence(token);
        token.content.split('\n').forEach((text, k) => {
          if (!mermaid || !text.trimStart().startsWith('%%')) {
            used.push({ line: first + k, text });
          }
        });
      }
      continue;
    }
    // Each break needs a code of its own: in its condition, or in a condition, an arrow or a note in it, not in a break
    // nested in it.
    const { blocks, messages, notes, participants } = parseSequence(token.content, first);
    const breaks = blocks.filter((block) => block.kind === 'break');
    const coded = new Set<SequenceBlock>();
    const checkText = (source: CodeText, owner?: SequenceBlock): void => {
      used?.push(source);
      if (owner && codesIn(source.text, pattern).length > 0) {
        coded.add(owner);
      }
    };
    // Nested blocks follow their parents. Remember the innermost break for each condition, arrow and note.
    const blockBreaks: (SequenceBlock | undefined)[] = [];
    const messageBreak = new Map<number, SequenceBlock>();
    const noteBreak = new Map<number, SequenceBlock>();
    for (const block of blocks) {
      const owner = block.kind === 'break' ? block : block.parent === undefined ? undefined : blockBreaks[block.parent];
      blockBreaks.push(owner);
      if (hasSequenceCondition(block.kind)) {
        checkText({ line: block.line, text: block.condition }, owner);
        for (const section of block.sections) {
          checkText({ line: section.line, text: section.condition }, owner);
        }
      }
    }
    for (const block of breaks) {
      for (let i = block.firstMessage; i < block.endMessage; i++) {
        messageBreak.set(i, block);
      }
      for (let i = block.firstNote; i < block.endNote; i++) {
        noteBreak.set(i, block);
      }
    }
    messages.forEach((message, i) => checkText(message, messageBreak.get(i)));
    notes.forEach((note, i) => checkText(note, noteBreak.get(i)));
    if (used) {
      for (const { line, id, display } of participants) {
        used.push({ line, text: id });
        if (display !== id) {
          used.push({ line, text: display });
        }
      }
    }
    for (const block of breaks.filter((block) => !coded.has(block))) {
      report(block.line, 'error-code.break', t('The break has no error code (matching {0}) in its condition, nor in a condition, an arrow or a note in it.', pattern.source));
    }
  }

  if (!used || !definitions || !rule.table) {
    return;
  }
  const { kind } = rule.table;
  const defined = new Map<string, number>();
  for (const { line, text } of definitions) {
    for (const code of codesIn(text, pattern)) {
      if (!defined.has(code)) {
        defined.set(code, line);
      }
    }
  }
  const definitionCells = new Set(definitions.map((definition) => definition.cell));
  const usedCodes = new Set<string>();
  for (const { line, text, cell } of used) {
    if (cell !== undefined && definitionCells.has(cell)) {
      continue;
    }
    for (const code of codesIn(text, pattern)) {
      usedCodes.add(code);
      if (!defined.has(code)) {
        report(line, 'error-code.undefined', t('The error code "{0}" is not in the tables of kind "{1}".', code, kind));
      }
    }
  }
  for (const [code, line] of defined) {
    if (!usedCodes.has(code)) {
      report(line, 'error-code.unused', t('The error code "{0}" is not used in the document.', code));
    }
  }
}
