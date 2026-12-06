/**
 * The error codes of the rules of a `.mdddrc.json` (`errorCodes`): the `break` blocks of the sequence diagrams without a
 * code, the codes used that the error code tables do not define, and those they define that are not used. Called by
 * `checkRules` (src/rules/check.ts) with the texts it reads from the document.
 */
import type { Token } from 'markdown-it';
import type { Translate } from '../shared/l10n';
import { diagramKind } from '../markdown/linker';
import { parseSequence } from '../diagrams/sequence';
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
  const has = (text: string): boolean => codesIn(text, pattern).length > 0;

  const used: CodeText[] = [...texts];
  for (const token of tokens) {
    if (token.type === 'fence' || token.type === 'code_block') {
      const first = (token.map?.[0] ?? 0) + (token.type === 'fence' ? 1 : 0);
      token.content.split('\n').forEach((text, k) => used.push({ line: first + k, text }));
    }
    if (diagramKind(token) !== 'sequence') {
      continue;
    }
    // Each break needs a code of its own: in its condition, or in a condition, an arrow or a note in it, not in a break
    // nested in it.
    const { blocks, messages, notes } = parseSequence(token.content, (token.map?.[0] ?? 0) + 1);
    const breaks = blocks.filter((block) => block.kind === 'break');
    // The innermost break of each arrow and note: a nested block comes after the block it is in.
    const messageBreak = new Map<number, (typeof breaks)[number]>();
    const noteBreak = new Map<number, (typeof breaks)[number]>();
    for (const block of breaks) {
      for (let i = block.firstMessage; i < block.endMessage; i++) {
        messageBreak.set(i, block);
      }
      for (let i = block.firstNote; i < block.endNote; i++) {
        noteBreak.set(i, block);
      }
    }
    const coded = new Set(breaks.filter((block) => has(block.condition)));
    // The conditions of the other blocks (and of their sections) in a break count for the innermost break around them.
    for (const block of blocks.filter((block) => block.kind !== 'break')) {
      let parent = block.parent;
      while (parent !== undefined && blocks[parent].kind !== 'break') {
        parent = blocks[parent].parent;
      }
      if (parent !== undefined && [block.condition, ...block.sections.map((section) => section.condition)].some(has)) {
        coded.add(blocks[parent]);
      }
    }
    messages.forEach((message, i) => {
      const block = messageBreak.get(i);
      if (block && has(message.text)) {
        coded.add(block);
      }
    });
    notes.forEach((note, i) => {
      const block = noteBreak.get(i);
      if (block && has(note.text)) {
        coded.add(block);
      }
    });
    for (const block of breaks.filter((block) => !coded.has(block))) {
      report(block.line, 'error-code.break', t('The break has no error code (matching {0}) in its condition, nor in a condition, an arrow or a note in it.', pattern.source));
    }
  }

  if (!definitions || !rule.table) {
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
