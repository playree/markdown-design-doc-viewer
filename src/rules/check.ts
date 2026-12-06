/**
 * Checks a document with the rules of its `.mdddrc.json` (src/rules/config.ts): its front matter, its chapters, the
 * columns of its tables by their kind (`kind=`), the names of its sequence diagrams and headings by the vocabulary, the
 * values of the `change` of its traces, its error codes (src/rules/errorCodes.ts), and patterns. Reads the tokens without changing them, with the
 * values of the source: the cells as written (`inline.content`, before `merge=` and `group` rewrite their children).
 */
import type { Token } from 'markdown-it';
import type { Issue } from '../authoring/issues';
import { formatMessage, type Translate } from '../shared/l10n';
import { columnBoundaries, findDetailRanges, type DetailRange } from '../markdown/detail';
import { diagramKind, headingText, linkDiagrams } from '../markdown/linker';
import { frontMatterValues } from '../markdown/markdownExtras';
import { groupsOf, isGroupHeadingCell, resolveTableOptions, rowsOf, tableColumnNames, tableOptionsOf, type Cell } from '../markdown/tables';
import { traceabilityOf } from '../markdown/traceability';
import { parseSequence, stripStepNumber } from '../diagrams/sequence';
import { aliasOccurrences, termOfLabel, vocabularyOf, type Vocabulary } from './vocabulary';
import { checkErrorCodes, errorCodesOf, type DefinitionCell } from './errorCodes';
import { appliedRuleSets, CONFIG_RULE, DEFAULT_SEVERITIES, frontMatterOf, type PatternRule, type PatternScope, type RulesConfig, type Severity, type TableRule } from './config';

/** A text the patterns are matched with: a line of a paragraph, a cell of a table or a heading. */
interface Unit {
  line: number;
  text: string;
  /** Left out of `basic`: in a range of the detailed design, or in a column of it (`detail=`). */
  detail: boolean;
  /** The token index of its cell, for a cell of a table. */
  cell?: number;
}

interface Heading {
  level: number;
  topLevel: boolean;
  /** As written, with its number and its Markdown. */
  source: string;
  /** Its text (without its Markdown), the name of a chapter without its number. */
  text: string;
  line: number;
}

/**
 * The problems of the document by the rules of `config`, with their rule IDs and severities (none for the rules turned
 * off). The errors of the config itself are reported on the first line instead, without applying any rule.
 * `detailRanges` are those of `findDetailRanges`, when the caller has them.
 */
export function checkRules(tokens: Token[], config: RulesConfig | undefined, t: Translate = formatMessage, detailRanges?: DetailRange[]): Issue[] {
  if (!config) {
    return [];
  }
  const { sets, errors } = appliedRuleSets(config, tokens);
  if (errors.length > 0) {
    return errors.map((error) => ({ line: 0, severity: 'warning', rule: CONFIG_RULE, message: t('Rules config "{0}": {1}', config.name, error(t)) }));
  }
  const patterns = new Map<string, PatternRule>();
  for (const set of sets) {
    for (const pattern of set.patterns) {
      // Keep the surviving pattern at the position of its last definition.
      patterns.delete(pattern.id);
      patterns.set(pattern.id, pattern);
    }
  }

  // Apply the surviving patterns' own severities and each set's severity overrides in their original order.
  const severities = new Map<string, Severity>();
  for (const set of sets) {
    for (const pattern of set.patterns) {
      if (pattern.severity && patterns.get(pattern.id) === pattern) {
        severities.set(`pattern:${pattern.id}`, pattern.severity);
      }
    }
    set.severity.forEach((severity, rule) => severities.set(rule, severity));
  }

  const found: { line: number; rule: string; message: string }[] = [];
  const report = (line: number, rule: string, message: string): void => {
    found.push({ line, rule, message });
  };

  // Front matter: the keys required by any set, and the values of each set (all of them for the same key).
  const frontMatter = frontMatterOf(tokens);
  const fields = frontMatter?.fields ?? [];
  const fieldOf = (key: string): (typeof fields)[number] | undefined => fields.find((field) => field.key === key);
  const fieldLine = (field: (typeof fields)[number]): number => frontMatter!.firstLine + field.line;
  for (const key of new Set(sets.flatMap((set) => set.frontMatter?.required ?? []))) {
    const field = fieldOf(key);
    if (!field) {
      report(frontMatter ? frontMatter.firstLine - 1 : 0, 'front-matter.required', t('Write "{0}" in the front matter.', key));
    } else if (frontMatterValues(field).length === 0) {
      report(fieldLine(field), 'front-matter.required', t('Fill in "{0}" in the front matter.', key));
    }
  }
  for (const [key, rule] of sets.flatMap((set) => set.frontMatter?.properties ?? [])) {
    const field = fieldOf(key);
    if (!field) {
      continue;
    }
    for (const value of frontMatterValues(field)) {
      if (rule.enum && !rule.enum.includes(value)) {
        report(fieldLine(field), 'front-matter.value', t('"{0}" in the front matter is "{1}": write one of {2}.', key, value, rule.enum.join(', ')));
      }
      if (rule.pattern && rule.pattern.find(value) === undefined) {
        report(fieldLine(field), 'front-matter.value', t('"{0}" in the front matter is "{1}", which does not match {2}.', key, value, rule.pattern.source));
      }
    }
  }

  const headings: Heading[] = tokens.flatMap((token, i) =>
    token.type === 'heading_open'
      ? [{
        level: Number(token.tag.slice(1)),
        topLevel: token.level === 0,
        source: tokens[i + 1]?.content.trim() ?? '',
        text: headingText(tokens[i + 1]).trim(),
        line: token.map?.[0] ?? 0,
      }]
      : [],
  );
  // Chapter rules use top-level headings. Patterns with scope 'headings' use all of them.
  const topLevelHeadings = headings.filter((heading) => heading.topLevel);
  const chapterName = (heading: Heading): string => stripStepNumber(heading.text)?.text ?? heading.text;
  for (const set of sets) {
    if (!set.headings) {
      continue;
    }
    let previous: { line: number; name: string } | undefined;
    const used = new Set<Heading>();
    for (const chapter of set.headings.chapters) {
      const name = chapter.text ?? chapter.pattern?.source ?? '';
      const matches = (heading: Heading): boolean => {
        if (heading.level !== chapter.level || used.has(heading)) {
          return false;
        }
        const text = chapterName(heading);
        return chapter.text !== undefined ? text === chapter.text : chapter.pattern?.find(text) !== undefined;
      };
      const previousLine = previous?.line ?? -1;
      const heading = topLevelHeadings.find((heading) => heading.line > previousLine && matches(heading));
      if (heading) {
        if (set.headings.order) {
          used.add(heading);
          previous = { line: heading.line, name };
        }
        continue;
      }
      const earlier = previous && topLevelHeadings.find(matches);
      if (earlier && previous) {
        used.add(earlier);
        report(earlier.line, 'heading.order', t('Chapter "{0}" comes before chapter "{1}": move it after it.', name, previous.name));
      } else {
        report(0, 'heading.chapter', t('No chapter "{0}" (a level {1} heading).', name, chapter.level));
      }
    }
    for (const rule of set.headings.format) {
      for (const heading of topLevelHeadings.filter((h) => h.level === rule.level && rule.pattern.find(h.source) === undefined)) {
        report(heading.line, 'heading.pattern', rule.message ?? t('Heading "{0}" does not match {1}.', heading.source, rule.pattern.source));
      }
    }
  }

  // Tables: the columns of each kind required by any set; their kinds known when a set has tables.
  const kinds = new Map<string, TableRule>();
  let kindsGiven = false;
  for (const set of sets) {
    if (!set.tables) {
      continue;
    }
    // Kinds given (an empty `tables` gives none).
    kindsGiven ||= set.tables.size > 0;
    for (const [kind, rule] of set.tables) {
      const known = kinds.get(kind) ?? { requiredColumns: [], nonEmpty: [] };
      kinds.set(kind, {
        requiredColumns: [...new Set([...known.requiredColumns, ...rule.requiredColumns])],
        nonEmpty: [...new Set([...known.nonEmpty, ...rule.nonEmpty])],
      });
    }
  }
  const errorCodes = errorCodesOf(sets);
  const codeTable = errorCodes?.pattern ? errorCodes.table : undefined;
  /** The cells of the column of the codes of the error code tables; undefined without any of them. */
  let definitions: DefinitionCell[] | undefined;
  const scopes = new Set([...patterns.values()].map((pattern) => pattern.scope));
  const units: Record<PatternScope, Unit[]> = { body: [], basic: [], headings: headings.map(({ line, source }) => ({ line, text: source, detail: false })) };
  const textUnits: Unit[] = [];

  const inDetail = new Set<number>();
  if (scopes.has('basic')) {
    const ranges = detailRanges ?? findDetailRanges(tokens, columnBoundaries(linkDiagrams(tokens, t).diagrams), t).ranges;
    for (const range of ranges) {
      for (let i = range.start + 1; i < range.end; i++) {
        inDetail.add(i);
      }
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'inline' && tokens[i - 1]?.type === 'paragraph_open') {
      const start = token.map?.[0] ?? tokens[i - 1].map?.[0] ?? 0;
      token.content.split('\n').forEach((text, k) => textUnits.push({ line: start + k, text, detail: inDetail.has(i) }));
    }
    if (token.type !== 'table_open') {
      continue;
    }
    const rows = rowsOf(tokens, i);
    const header = rows.find((row) => row.head);
    if (!header) {
      continue;
    }
    const cellsOf = (row: (typeof rows)[number]): Cell[] => row.cells.filter((cell) => !isGroupHeadingCell(tokens[cell.open]));
    const names = tableColumnNames(tokens, i, header);
    const directive = tableOptionsOf(tokens, i);
    const layout = resolveTableOptions(directive.options, names);
    for (const row of rows) {
      cellsOf(row).forEach((cell, column) =>
        textUnits.push({ line: tokens[row.open].map?.[0] ?? 0, text: cell.inline.content, detail: inDetail.has(cell.open) || layout.details.has(column), cell: cell.open }),
      );
    }
    const kind = layout.kind;
    if (!kind) {
      continue;
    }
    const tableLine = token.map?.[0] ?? 0;
    const columnOf = (name: string): number => names.findIndex((n) => n.includes(name));
    if (kind === codeTable?.kind) {
      definitions ??= [];
      const column = columnOf(codeTable.column);
      if (column < 0) {
        report(tableLine, 'table.column', t('The table of kind "{0}" has no column "{1}".', kind, codeTable.column));
      }
      for (const row of column < 0 ? [] : rows.filter((row) => !row.head)) {
        const cell = cellsOf(row)[column];
        if (cell) {
          definitions.push({ line: tokens[row.open].map?.[0] ?? tableLine, text: cell.inline.content, cell: cell.open });
        }
      }
    }
    const rule = kinds.get(kind);
    if (!rule) {
      if (kindsGiven && kind !== codeTable?.kind) {
        report(directive.line ?? tableLine, 'table.kind', t('Unknown kind of table "{0}". Write one of {1}.', kind, [...new Set([...kinds.keys(), ...(codeTable ? [codeTable.kind] : [])])].join(', ')));
      }
      continue;
    }
    for (const name of rule.requiredColumns.filter((name) => columnOf(name) < 0)) {
      report(tableLine, 'table.column', t('The table of kind "{0}" has no column "{1}".', kind, name));
    }
    const body = rows.filter((row) => !row.head);
    // The group headings have one cell only.
    const groupHeadings = new Set(layout.group ? groupsOf(body, true, layout.details).flatMap((group) => (group.heading ? [group.heading.row] : [])) : []);
    for (const name of rule.nonEmpty) {
      const column = columnOf(name);
      if (column < 0) {
        continue;
      }
      for (const row of body.filter((row) => !groupHeadings.has(row))) {
        if ((cellsOf(row)[column]?.inline.content.trim() ?? '') === '') {
          report(tokens[row.open].map?.[0] ?? tableLine, 'table.empty-cell', t('Column "{0}" of the table of kind "{1}" is empty.', name, kind));
        }
      }
    }
  }
  units.body = textUnits;
  units.basic = textUnits.filter((unit) => !unit.detail);

  const vocabulary = vocabularyOf(sets);
  if (vocabulary) {
    checkVocabulary(tokens, headings, vocabulary, report, t);
  }
  // The values of `change`: in the list of each set that has one.
  const changes = sets.flatMap((set) => (set.trace?.change ? [set.trace.change] : []));
  for (const { line, change } of changes.length > 0 ? traceabilityOf(tokens).traces : []) {
    for (const list of changes.filter((list) => change !== undefined && !list.includes(change))) {
      report(line, 'trace.change', t('The change "{0}" is not one of {1}.', change!, list.join(', ')));
    }
  }

  if (errorCodes) {
    checkErrorCodes(tokens, errorCodes, [...textUnits, ...units.headings], definitions, report, t);
  }

  for (const pattern of patterns.values()) {
    for (const unit of units[pattern.scope]) {
      const match = pattern.pattern.find(unit.text);
      if (match !== undefined) {
        report(unit.line, `pattern:${pattern.id}`, pattern.message ?? t('"{0}" matches the pattern "{1}".', match, pattern.id));
      }
    }
  }

  const seen = new Set<string>();
  const issues: Issue[] = [];
  for (const { line, rule, message } of found) {
    const severity = severities.get(rule) ?? DEFAULT_SEVERITIES.get(rule) ?? 'warning';
    const key = `${line}\n${rule}\n${message}`;
    if (severity !== 'off' && !seen.has(key)) {
      seen.add(key);
      issues.push({ line, message, severity, rule });
    }
  }
  return issues.sort((a, b) => a.line - b.line);
}

/**
 * The names of the participants of the sequence diagrams that are not those of the vocabulary (only the names drawn:
 * not the ids of `participant <id> as <name>`), and the aliases written in their arrows and in the headings.
 */
function checkVocabulary(tokens: Token[], headings: Heading[], vocabulary: Vocabulary, report: (line: number, rule: string, message: string) => void, t: Translate): void {
  const aliases = (line: number, text: string): void => {
    for (const { alias, name } of aliasOccurrences(text, vocabulary)) {
      report(line, 'vocabulary.alias', t('"{0}" is an alias of "{1}": write "{1}".', alias, name));
    }
  };
  for (const token of tokens.filter((token) => diagramKind(token) === 'sequence')) {
    const { participants, messages } = parseSequence(token.content, (token.map?.[0] ?? 0) + 1);
    for (const { display, line } of participants) {
      const term = termOfLabel(display, vocabulary);
      if (!term?.isName) {
        report(
          line,
          'vocabulary.participant',
          term === undefined ? t('Participant "{0}" is not a name of the vocabulary.', display) : t('Participant "{0}" is an alias of "{1}": name it "{1}".', display, term.name),
        );
      }
    }
    for (const message of messages) {
      aliases(message.line, message.text);
    }
  }
  for (const heading of headings) {
    aliases(heading.line, heading.text);
  }
}
