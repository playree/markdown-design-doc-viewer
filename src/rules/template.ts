/**
 * The template of a design document made from the rules config (`md-design-doc new`): the front matter of the keys its
 * schema matches and requires, the chapters, and the tables with columns given by the rules. Missing values are
 * written with placeholders and reported. The template is checked against the config to report what still breaks a
 * rule (e.g. a default not in `enum`).
 */
import { issuesOf } from '../authoring/issues';
import { formatMessage, type Translate } from '../shared/l10n';
import { createMarkdown } from '../markdown/render';
import { matchedSchemaNames, type ChapterRule, type RuleSchema, type RuleSet, type RulesConfig, type TableRule } from './config';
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
 * A key of the front matter, or none when it cannot be written: `frontMatterFields` takes a quoted key as it is between
 * its quotes, without escapes, so a key that needs one (`"`, `\`) is put in single quotes, which have none for them.
 */
function yamlKey(key: string): string | undefined {
  if (/\p{Cc}/u.test(key)) {
    return undefined;
  }
  if (!/["\\]/.test(key)) {
    return yamlScalar(key);
  }
  return key.includes("'") ? undefined : `'${key}'`;
}

/**
 * The keys of the front matter of a document of `schema`, with the schemas `applied` (`schema` first in them): those of
 * their `match`, then those required, each once. Keep a value already matching all constraints on the key. Otherwise
 * take its first `match` value (`schema`'s first), the last `default` or the first value common to all its enums.
 */
function frontMatterOf(
  config: RulesConfig,
  schema: RuleSchema | undefined,
  applied: RuleSchema[],
  previous?: Map<string, string | undefined>,
): Map<string, string | undefined> {
  const schemas = schema ? [schema, ...applied.filter((other) => other !== schema)] : applied;
  const sets: RuleSet[] = [...(config.rules ? [config.rules] : []), ...applied];
  const keys = new Set([...schemas.flatMap((other) => [...other.match.keys()]), ...sets.flatMap((set) => set.frontMatter?.required ?? [])]);
  const properties = sets.flatMap((set) => set.frontMatter?.properties ?? []);
  const values = new Map<string, string | undefined>();
  for (const key of keys) {
    const matches = schemas.flatMap((other) => {
      const allowed = other.match.get(key);
      return allowed ? [allowed] : [];
    });
    const value = previous?.get(key);
    if (matches.length > 0 && value !== undefined && matches.every((allowed) => allowed.includes(value))) {
      values.set(key, value);
      continue;
    }
    const rules = properties.filter(([k]) => k === key).map(([, rule]) => rule);
    const enums = rules.flatMap((rule) => (rule.enum ? [rule.enum] : []));
    values.set(
      key,
      matches.find((allowed) => allowed.length > 0)?.[0] ??
        rules.reduce<string | undefined>((found, rule) => rule.default ?? found, undefined) ??
        enums[0]?.find((item) => enums.every((list) => list.includes(item))),
    );
  }
  return values;
}

const chapterText = (chapter: ChapterRule): string => chapter.template ?? chapter.text ?? chapter.pattern?.source ?? '';

/** Merge shared chapters, bringing forward the predecessors required by each ordered list. */
function orderedChapters(sets: RuleSet[]): ChapterRule[] {
  const chapters = new Map<string, ChapterRule>();
  const predecessors = new Map<string, Set<string>>();
  for (const { headings } of sets) {
    if (!headings) {
      continue;
    }
    const occurrences = new Map<string, number>();
    let previous: string | undefined;
    for (const chapter of headings.chapters) {
      const heading = `${'#'.repeat(chapter.level)} ${chapterText(chapter)}`;
      const occurrence = occurrences.get(heading) ?? 0;
      // Ordered lists require distinct headings even when they give the same chapter twice.
      if (headings.order) {
        occurrences.set(heading, occurrence + 1);
      }
      const key = JSON.stringify([heading, occurrence]);
      if (!chapters.has(key)) {
        chapters.set(key, chapter);
      }
      if (headings.order && previous !== undefined) {
        const before = predecessors.get(key) ?? new Set<string>();
        before.add(previous);
        predecessors.set(key, before);
      }
      previous = key;
    }
  }

  const ordered: ChapterRule[] = [];
  const written = new Set<string>();
  const active = new Set<string>();
  const visit = (key: string): boolean => {
    if (written.has(key)) {
      return true;
    }
    if (active.has(key)) {
      return false;
    }
    active.add(key);
    for (const before of predecessors.get(key) ?? []) {
      if (!visit(before)) {
        return false;
      }
    }
    active.delete(key);
    written.add(key);
    ordered.push(chapters.get(key)!);
    return true;
  };
  // Contradictory orders for shared headings are diagnosed by the normal rules check.
  return [...chapters.keys()].every(visit) ? ordered : [...chapters.values()];
}

/** A header cell, with a literal backslash preserved after both table splitting and inline parsing. */
const cell = (text: string): string => text.replace(/[\\|]/g, '\\$&');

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
  // Each iteration can add schemas because the values that matched previous schemas are retained.
  for (let i = 0; i < config.schemas.length; i++) {
    const matched = config.schemas.filter((other) => matches(other, frontMatter));
    if (matched.length === applied.length && matched.every((other, k) => other === applied[k])) {
      break;
    }
    applied = matched;
    frontMatter = frontMatterOf(config, schema, applied, frontMatter);
  }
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
      const written = yamlKey(key);
      if (written === undefined) {
        warnings.push({ message: t('The key "{0}" cannot be written in the front matter: it is not written.', key) });
      } else if (value === undefined) {
        const placeholder = `<${key}>`;
        placeholderLines.add(lines.length);
        warnings.push({ line: lines.length, message: t('No value of "{0}" in the rules: "{1}" is written in its place. Give it a default, or write the value.', key, placeholder) });
        lines.push(`${written}: ${yamlScalar(placeholder)}`);
      } else {
        lines.push(`${written}: ${yamlScalar(value)}`);
      }
    }
    lines.push('---', '');
  }

  const chapters = orderedChapters(sets);
  if (!chapters.some((chapter) => chapter.level === 1)) {
    lines.push(`# ${frontMatter.get('title') ?? title}`, '');
  }
  for (const chapter of chapters) {
    const text = chapterText(chapter);
    if (chapter.template === undefined && chapter.text === undefined) {
      placeholderChapters.add(t('No chapter "{0}" (a level {1} heading).', text, chapter.level));
      placeholderLines.add(lines.length);
      warnings.push({ line: lines.length, message: t('No heading of the chapter "{0}" in the rules: the pattern is written in its place. Give the chapter a template, or write the heading.', text) });
    }
    lines.push(`${'#'.repeat(chapter.level)} ${text}`, '');
  }

  const tableRules = new Map<string, TableRule>();
  for (const set of sets) {
    for (const [kind, rule] of set.tables ?? []) {
      const known = tableRules.get(kind);
      tableRules.set(kind, {
        requiredColumns: [...new Set([...(known?.requiredColumns ?? []), ...rule.requiredColumns])],
        nonEmpty: [...new Set([...(known?.nonEmpty ?? []), ...rule.nonEmpty])],
      });
    }
  }
  const tables = new Map([...tableRules].map(([kind, rule]) => [kind, rule.requiredColumns.length > 0 ? rule.requiredColumns : rule.nonEmpty]));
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
    // A kind must round-trip through the HTML comment and the table options, which trim values and cannot quote quotes.
    if (!kind || kind !== kind.trim() || /["\r\n\0]|<!--|--!?>/.test(kind)) {
      warnings.push({ message: t('The kind of table "{0}" cannot be written in the table options: its table is not written.', kind) });
      continue;
    }
    const option = /[\s,]/.test(kind) ? `"${kind}"` : kind;
    lines.push(`<!-- table: kind=${option} -->`, `| ${columns.map(cell).join(' | ')} |`, `|${columns.map(() => '---').join('|')}|`, '');
  }

  const text = `${lines.join('\n').trimEnd()}\n`;

  // What the config still finds in it, besides the placeholders. The rules of the whole document report on its first
  // line (or that of the front matter), where a placeholder can be too: only their messages tell those of a placeholder.
  const tokens = createMarkdown().parse(text, { t });
  const ofPlaceholder = (issue: { line: number; rule?: string; message: string }): boolean =>
    issue.rule === 'heading.chapter' ? placeholderChapters.has(issue.message) : issue.rule !== 'front-matter.required' && placeholderLines.has(issue.line);
  for (const issue of issuesOf(tokens, t, config)) {
    if (issue.severity === 'warning' && !ofPlaceholder(issue)) {
      warnings.push({ line: issue.line, message: issue.message, rule: issue.rule });
    }
  }
  if (schema && !matchedSchemaNames(config, tokens).includes(schema.name)) {
    warnings.push({ line: 0, message: t('The schema "{0}" does not apply to the front matter written: write the values of its match.', schema.name) });
  }
  return { text, warnings: warnings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)) };
}
