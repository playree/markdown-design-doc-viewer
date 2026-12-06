/**
 * The template of a design document made from the rules config (`md-design-doc new`): the front matter of the keys its
 * schema matches and requires, the chapters, and the tables of each kind with their required columns, which the same
 * config checks without a warning when it gives all their values (`default` of a key, `template` of a chapter). What it
 * cannot tell is written with a placeholder and warned of. The template is checked with the config once written, to
 * report what still breaks a rule (e.g. a default not in `enum`).
 */
import { issuesOf } from '../authoring/issues';
import { formatMessage, type Translate } from '../shared/l10n';
import { createMarkdown } from '../markdown/render';
import { matchedSchemaNames, type RuleSchema, type RuleSet, type RulesConfig } from './config';
import { errorCodesOf } from './errorCodes';

/** A problem of the template: on its 0-based line, with the rule it breaks when the check found it. */
export interface TemplateWarning {
  line?: number;
  message: string;
  rule?: string;
}

export interface Template {
  text: string;
  warnings: TemplateWarning[];
}

/** The schema chosen by its name, or the only one without a name; none without schemas (only `rules` apply). */
export type SchemaChoice = { schema: RuleSchema | undefined } | { error: 'unknown' | 'ambiguous'; names: string[] };

export function chooseSchema(config: RulesConfig, name: string | undefined): SchemaChoice {
  const names = config.schemas.map((schema) => schema.name);
  if (name !== undefined) {
    const schema = config.schemas.find((schema) => schema.name === name);
    return schema ? { schema } : { error: 'unknown', names };
  }
  if (config.schemas.length > 1) {
    return { error: 'ambiguous', names };
  }
  return { schema: config.schemas[0] };
}

/**
 * A key or a value of the front matter: plain when the front matter is read with the same text (`frontMatterFields`,
 * `frontMatterValues`; a number as written), else quoted as JSON.
 */
function yamlScalar(value: string): string {
  const plain = /^[\p{L}\p{N}_][\p{L}\p{N}_ ./+()-]*$/u.test(value) && !/\s$/.test(value) && !/^(?:true|false|yes|no|on|off|null|~)$/i.test(value);
  return plain ? value : JSON.stringify(value);
}

/**
 * The keys of the front matter of a document of `schema`, with the schemas `applied` (`schema` first in them): those of
 * their `match`, then those required, each once. Their values: that of `match` (`schema`'s first), else the `default`
 * of the rules (the last one), else the first value of `enum` (that all the lists have); undefined when none.
 */
function frontMatterOf(config: RulesConfig, schema: RuleSchema | undefined, applied: RuleSchema[]): Map<string, string | undefined> {
  const schemas = schema ? [schema, ...applied.filter((other) => other !== schema)] : applied;
  const sets: RuleSet[] = [...(config.rules ? [config.rules] : []), ...applied];
  const keys = new Set([...schemas.flatMap((other) => [...other.match.keys()]), ...sets.flatMap((set) => set.frontMatter?.required ?? [])]);
  const properties = sets.flatMap((set) => set.frontMatter?.properties ?? []);
  const values = new Map<string, string | undefined>();
  for (const key of keys) {
    const rules = properties.filter(([k]) => k === key).map(([, rule]) => rule);
    const enums = rules.flatMap((rule) => (rule.enum ? [rule.enum] : []));
    values.set(
      key,
      schemas.map((other) => other.match.get(key)?.[0]).find((value) => value !== undefined) ??
        rules.reduce<string | undefined>((found, rule) => rule.default ?? found, undefined) ??
        enums[0]?.find((item) => enums.every((list) => list.includes(item))),
    );
  }
  return values;
}

/** A cell of a header row, with its `|` escaped. */
const cell = (text: string): string => text.replace(/\|/g, '\\|');

/**
 * The template of a document of `schema` (one of `config.schemas`, or none for only `rules`). `title` is the title written
 * when the rules do not give one (e.g. the name of the file). `config` is to have no errors.
 */
export function generateTemplate(config: RulesConfig, schema: RuleSchema | undefined, title: string, t: Translate = formatMessage): Template {
  // The schemas that apply to the template: `schema`, and those whose match its front matter matches too, in their order.
  const matches = (other: RuleSchema, values: Map<string, string | undefined>): boolean =>
    other === schema ||
    [...other.match].every(([key, allowed]) => {
      const value = values.get(key);
      return value !== undefined && allowed.includes(value);
    });
  let applied: RuleSchema[] = schema ? [schema] : [];
  let frontMatter = frontMatterOf(config, schema, applied);
  for (let i = 0; i < config.schemas.length; i++) {
    const matched = config.schemas.filter((other) => matches(other, frontMatter));
    if (matched.length === applied.length && matched.every((other, k) => other === applied[k])) {
      break;
    }
    applied = matched;
    frontMatter = frontMatterOf(config, schema, applied);
  }
  // Without the schemas that the values of the last ones (their defaults) do not match after all: the check reports
  // what the others would need.
  applied = applied.filter((other) => matches(other, frontMatter));
  const sets: RuleSet[] = [...(config.rules ? [config.rules] : []), ...applied];

  const warnings: TemplateWarning[] = [];
  const lines: string[] = [];
  /** The lines of the placeholders, warned of: the check does not report them again. */
  const placeholderLines = new Set<number>();
  /** The messages of the chapters not found because their heading is a placeholder. */
  const placeholderChapters = new Set<string>();

  if (frontMatter.size > 0) {
    lines.push('---');
    for (const [key, value] of frontMatter) {
      if (value === undefined) {
        const placeholder = `<${key}>`;
        placeholderLines.add(lines.length);
        warnings.push({ line: lines.length, message: t('No value of "{0}" in the rules: "{1}" is written in its place. Give it a default, or write the value.', key, placeholder) });
        lines.push(`${yamlScalar(key)}: ${yamlScalar(placeholder)}`);
      } else {
        lines.push(`${yamlScalar(key)}: ${yamlScalar(value)}`);
      }
    }
    lines.push('---', '');
  }

  const chapters = sets.flatMap((set) => set.headings?.chapters ?? []);
  if (!chapters.some((chapter) => chapter.level === 1)) {
    lines.push(`# ${frontMatter.get('title') ?? title}`, '');
  }
  const written = new Set<string>();
  for (const chapter of chapters) {
    let text = chapter.template ?? chapter.text;
    const placeholder = text === undefined;
    if (text === undefined) {
      // A chapter of a pattern only.
      text = chapter.pattern?.source ?? '';
      placeholderChapters.add(t('No chapter "{0}" (a level {1} heading).', text, chapter.level));
    }
    const heading = `${'#'.repeat(chapter.level)} ${text}`;
    if (written.has(heading)) {
      continue;
    }
    written.add(heading);
    if (placeholder) {
      placeholderLines.add(lines.length);
      warnings.push({ line: lines.length, message: t('No heading of the chapter "{0}" in the rules: the pattern is written in its place. Give the chapter a template, or write the heading.', text) });
    }
    lines.push(heading, '');
  }

  // Tables: the required columns of each kind, of all the rules, and the table of the error codes.
  const tables = new Map<string, string[]>();
  for (const set of sets) {
    for (const [kind, rule] of set.tables ?? []) {
      tables.set(kind, [...new Set([...(tables.get(kind) ?? []), ...rule.requiredColumns])]);
    }
  }
  // As the check, only with a pattern of the codes.
  const errorCodes = errorCodesOf(sets);
  const codeTable = errorCodes?.pattern ? errorCodes.table : undefined;
  if (codeTable) {
    const columns = tables.get(codeTable.kind) ?? [];
    tables.set(codeTable.kind, columns.includes(codeTable.column) ? columns : [codeTable.column, ...columns]);
  }
  for (const [kind, columns] of tables) {
    if (columns.length === 0) {
      continue;
    }
    // The table options read a value up to a space, a comma or a quote, or in quotes without any.
    if (/"|-->/.test(kind)) {
      warnings.push({ message: t('The kind of table "{0}" cannot be written in the table options: its table is not written.', kind) });
      continue;
    }
    const option = /[\s,]/.test(kind) ? `"${kind}"` : kind;
    lines.push(`<!-- table: kind=${option} -->`, `| ${columns.map(cell).join(' | ')} |`, `|${columns.map(() => '---').join('|')}|`, '');
  }

  const text = `${lines.join('\n').trimEnd()}\n`;

  // What the config still finds in it, besides the placeholders.
  const tokens = createMarkdown().parse(text, { t });
  for (const issue of issuesOf(tokens, t, config)) {
    if (issue.severity === 'warning' && !placeholderLines.has(issue.line) && !(issue.rule === 'heading.chapter' && placeholderChapters.has(issue.message))) {
      warnings.push({ line: issue.line, message: issue.message, rule: issue.rule });
    }
  }
  if (schema && !matchedSchemaNames(config, tokens).includes(schema.name)) {
    warnings.push({ line: 0, message: t('The schema "{0}" does not apply to the front matter written: write the values of its match.', schema.name) });
  }
  return { text, warnings: warnings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)) };
}
