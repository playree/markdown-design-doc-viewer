/**
 * The rules config (`.mdddrc.json`) that a team checks its design documents with: rules for every document (`rules`),
 * and schemas (`schemas`) applied to the documents whose front matter matches theirs (`match`). Read once by the host,
 * with its regular expressions compiled (src/rules/regex.ts); checked by `checkRules` (src/rules/check.ts).
 * The shape is that of schemas/mdddrc.schema.json, which a test keeps the same.
 */
import type { Token } from 'markdown-it';
import type { Translate } from '../shared/l10n';
import { RENDERED_HTML } from '../markdown/htmlTags';
import { frontMatterFields, frontMatterValues, type FrontMatterField } from '../markdown/markdownExtras';
import { compilePattern, type RulePattern } from './regex';

/** The file name of the rules config, looked for from the folder of a document up. */
export const RULES_CONFIG_FILE = '.mdddrc.json';

/** The IDs of the rules, given to the diagnostics, besides `pattern:<id>` for those of `patterns`. */
export const RULE_IDS = [
  'front-matter.required',
  'front-matter.value',
  'heading.chapter',
  'heading.order',
  'heading.pattern',
  'table.kind',
  'table.column',
  'table.empty-cell',
  'vocabulary.participant',
  'vocabulary.alias',
  'trace.change',
  'error-code.break',
  'error-code.undefined',
  'error-code.unused',
  'config',
] as const;

/** The severities of the rules that are not warnings unless the config says so. */
export const DEFAULT_SEVERITIES: ReadonlyMap<string, Severity> = new Map([['error-code.unused', 'info']]);

/** The rule of the errors of the rules config itself, always warnings. */
export const CONFIG_RULE = 'config';

export type Severity = 'warning' | 'info' | 'off';
export type PatternScope = 'body' | 'basic' | 'headings';

/** A message translated when it is shown. */
export type ConfigMessage = (t: Translate) => string;

export interface PropertyRule {
  enum?: string[];
  pattern?: RulePattern;
  /** The value written by `md-design-doc new` (src/rules/template.ts), not checked. */
  default?: string;
}

export interface ChapterRule {
  level: number;
  text?: string;
  pattern?: RulePattern;
  /** The heading written by `md-design-doc new` (src/rules/template.ts) instead of `text`, not checked. */
  template?: string;
}

export interface HeadingFormatRule {
  level: number;
  pattern: RulePattern;
  message?: string;
}

export interface TableRule {
  requiredColumns: string[];
  nonEmpty: string[];
}

export interface PatternRule {
  id: string;
  pattern: RulePattern;
  scope: PatternScope;
  message?: string;
  severity?: Severity;
}

/** A term of the vocabulary: the name to write, and the other names of the same thing, to be replaced by it. */
export interface Term {
  name: string;
  aliases: string[];
}

/** The error codes: how they are written, and the table that defines them. */
export interface ErrorCodeRule {
  pattern?: RulePattern;
  /** The tables of kind `kind` (`kind=`) define the codes in their column `column`. */
  table?: { kind: string; column: string };
}

/** The rules of `rules` or of a schema. */
export interface RuleSet {
  frontMatter?: { required: string[]; properties: [string, PropertyRule][] };
  headings?: { chapters: ChapterRule[]; order: boolean; format: HeadingFormatRule[] };
  tables?: Map<string, TableRule>;
  vocabulary?: { terms: Term[] };
  /** The values `change` of `<!-- trace: … -->` can have. */
  trace?: { change?: string[] };
  errorCodes?: ErrorCodeRule;
  patterns: PatternRule[];
  severity: Map<string, Severity>;
}

export interface RuleSchema extends RuleSet {
  name: string;
  /** The values of the front matter it applies to, by key: one of them each. */
  match: Map<string, string[]>;
}

export interface RulesConfig {
  /** The file, as shown in the messages (e.g. a path relative to the document). */
  name: string;
  rules?: RuleSet;
  schemas: RuleSchema[];
  /** Its errors: with any, no rule is applied, and they are reported instead (`config`). */
  errors: ConfigMessage[];
}

const SEVERITIES: readonly string[] = ['warning', 'info', 'off'];
const SCOPES: readonly string[] = ['body', 'basic', 'headings'];

/** The keys of each object of the config, as in schemas/mdddrc.schema.json (checked by a test). */
export const CONFIG_KEYS = {
  root: ['$schema', 'rules', 'schemas'],
  ruleSet: ['frontMatter', 'headings', 'tables', 'vocabulary', 'trace', 'errorCodes', 'patterns', 'severity'],
  schema: ['name', 'match', 'frontMatter', 'headings', 'tables', 'vocabulary', 'trace', 'errorCodes', 'patterns', 'severity'],
  frontMatter: ['required', 'properties'],
  property: ['enum', 'pattern', 'default'],
  headings: ['chapters', 'order', 'format'],
  chapter: ['level', 'text', 'pattern', 'template'],
  format: ['level', 'pattern', 'message'],
  table: ['requiredColumns', 'nonEmpty'],
  vocabulary: ['terms'],
  term: ['name', 'aliases'],
  trace: ['change'],
  errorCodes: ['pattern', 'table'],
  errorCodeTable: ['kind', 'column'],
  pattern: ['id', 'pattern', 'scope', 'message', 'severity'],
} as const;

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** A config that cannot be read (e.g. not UTF-8 text): reported, without applying any rule. */
export function unreadableRulesConfig(name: string, reason: ConfigMessage): RulesConfig {
  return { name, schemas: [], errors: [reason] };
}

/** Reads the config from its text (or the object of it, from the embeddable viewer), compiling its patterns. */
export function parseRulesConfig(source: string | object, name: string): RulesConfig {
  const errors: ConfigMessage[] = [];
  const config: RulesConfig = { name, schemas: [], errors };
  let data: unknown = source;
  if (typeof source === 'string') {
    try {
      data = JSON.parse(source.replace(/^﻿/, ''));
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      errors.push((t) => t('It is not valid JSON: {0}', reason));
      return config;
    }
  }
  const error = (message: ConfigMessage): void => {
    errors.push(message);
  };

  const keys = (value: Record<string, unknown>, allowed: readonly string[], path: string): void => {
    for (const key of Object.keys(value).filter((key) => !allowed.includes(key))) {
      const at = path ? `${path}.${key}` : key;
      error((t) => t('Unknown key "{0}".', at));
    }
  };
  const object = (value: unknown, path: string): Record<string, unknown> | undefined => {
    if (isObject(value)) {
      return value;
    }
    error((t) => t('"{0}" must be an object.', path));
    return undefined;
  };
  const stringList = (value: unknown, path: string): string[] => {
    if (value === undefined) {
      return [];
    }
    if (isStringList(value)) {
      return value;
    }
    error((t) => t('"{0}" must be a list of strings.', path));
    return [];
  };
  const string = (value: unknown, path: string, required = false): string | undefined => {
    if (value === undefined && !required) {
      return undefined;
    }
    if (typeof value === 'string' && value !== '') {
      return value;
    }
    error((t) => (value === undefined ? t('"{0}" is required.', path) : t('"{0}" must be a nonempty string.', path)));
    return undefined;
  };
  const pattern = (value: unknown, path: string, required = false): RulePattern | undefined => {
    const source = string(value, path, required);
    if (source === undefined) {
      return undefined;
    }
    const compiled = compilePattern(source);
    if ('error' in compiled) {
      error((t) =>
        t('"{0}" is not a valid regular expression ({1}). The patterns are those of RE2: without lookahead, lookbehind nor backreferences.', path, compiled.error),
      );
      return undefined;
    }
    return compiled;
  };
  const level = (value: unknown, path: string): number => {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6) {
      return value;
    }
    error((t) => (value === undefined ? t('"{0}" is required.', path) : t('"{0}" must be an integer from 1 to 6.', path)));
    return 0;
  };
  const severity = (value: unknown, path: string): Severity | undefined => {
    if (value === undefined) {
      return undefined;
    }
    if (typeof value === 'string' && SEVERITIES.includes(value)) {
      return value as Severity;
    }
    error((t) => t('"{0}" must be "warning", "info" or "off".', path));
    return undefined;
  };

  const ruleSet = (value: Record<string, unknown>, path: string): RuleSet => {
    const at = (key: string): string => (path ? `${path}.${key}` : key);
    const set: RuleSet = { patterns: [], severity: new Map() };

    if (value.frontMatter !== undefined) {
      const frontMatter = object(value.frontMatter, at('frontMatter'));
      if (frontMatter) {
        keys(frontMatter, CONFIG_KEYS.frontMatter, at('frontMatter'));
        const properties: [string, PropertyRule][] = [];
        if (frontMatter.properties !== undefined) {
          const all = object(frontMatter.properties, at('frontMatter.properties'));
          for (const [key, rule] of Object.entries(all ?? {})) {
            const propertyPath = `${at('frontMatter.properties')}.${key}`;
            const property = object(rule, propertyPath);
            if (property) {
              keys(property, CONFIG_KEYS.property, propertyPath);
              properties.push([
                key,
                {
                  enum: property.enum === undefined ? undefined : stringList(property.enum, `${propertyPath}.enum`),
                  pattern: pattern(property.pattern, `${propertyPath}.pattern`),
                  default: string(property.default, `${propertyPath}.default`),
                },
              ]);
            }
          }
        }
        set.frontMatter = { required: stringList(frontMatter.required, at('frontMatter.required')), properties };
      }
    }

    if (value.headings !== undefined) {
      const headings = object(value.headings, at('headings'));
      if (headings) {
        keys(headings, CONFIG_KEYS.headings, at('headings'));
        const list = (key: string): unknown[] => {
          const items = headings[key];
          if (items === undefined) {
            return [];
          }
          if (Array.isArray(items)) {
            return items;
          }
          error((t) => t('"{0}" must be a list.', at(`headings.${key}`)));
          return [];
        };
        const chapters: ChapterRule[] = [];
        list('chapters').forEach((item, i) => {
          const chapterPath = at(`headings.chapters[${i}]`);
          const chapter = object(item, chapterPath);
          if (!chapter) {
            return;
          }
          keys(chapter, CONFIG_KEYS.chapter, chapterPath);
          if ((chapter.text === undefined) === (chapter.pattern === undefined)) {
            error((t) => t('"{0}": write either "text" or "pattern".', chapterPath));
          }
          chapters.push({
            level: level(chapter.level, `${chapterPath}.level`),
            text: string(chapter.text, `${chapterPath}.text`),
            pattern: pattern(chapter.pattern, `${chapterPath}.pattern`),
            template: string(chapter.template, `${chapterPath}.template`),
          });
        });
        const format: HeadingFormatRule[] = [];
        list('format').forEach((item, i) => {
          const formatPath = at(`headings.format[${i}]`);
          const rule = object(item, formatPath);
          if (!rule) {
            return;
          }
          keys(rule, CONFIG_KEYS.format, formatPath);
          const compiled = pattern(rule.pattern, `${formatPath}.pattern`, true);
          const message = string(rule.message, `${formatPath}.message`);
          const ruleLevel = level(rule.level, `${formatPath}.level`);
          if (compiled) {
            format.push({ level: ruleLevel, pattern: compiled, message });
          }
        });
        if (headings.order !== undefined && typeof headings.order !== 'boolean') {
          error((t) => t('"{0}" must be true or false.', at('headings.order')));
        }
        set.headings = { chapters, order: headings.order === true, format };
      }
    }

    if (value.tables !== undefined) {
      const tables = object(value.tables, at('tables'));
      if (tables) {
        set.tables = new Map();
        for (const [kind, rule] of Object.entries(tables)) {
          const tablePath = `${at('tables')}.${kind}`;
          const table = object(rule, tablePath);
          if (table) {
            keys(table, CONFIG_KEYS.table, tablePath);
            set.tables.set(kind, { requiredColumns: stringList(table.requiredColumns, `${tablePath}.requiredColumns`), nonEmpty: stringList(table.nonEmpty, `${tablePath}.nonEmpty`) });
          }
        }
      }
    }

    if (value.vocabulary !== undefined) {
      const vocabulary = object(value.vocabulary, at('vocabulary'));
      if (vocabulary) {
        keys(vocabulary, CONFIG_KEYS.vocabulary, at('vocabulary'));
        const terms: Term[] = [];
        if (vocabulary.terms !== undefined && !Array.isArray(vocabulary.terms)) {
          error((t) => t('"{0}" must be a list.', at('vocabulary.terms')));
        } else {
          (vocabulary.terms ?? []).forEach((item: unknown, i: number) => {
            const termPath = at(`vocabulary.terms[${i}]`);
            const term = object(item, termPath);
            if (!term) {
              return;
            }
            keys(term, CONFIG_KEYS.term, termPath);
            const name = string(term.name, `${termPath}.name`, true);
            const aliases = stringList(term.aliases, `${termPath}.aliases`);
            if (aliases.some((alias) => alias === '')) {
              error((t) => t('"{0}" must be a list of nonempty strings.', `${termPath}.aliases`));
            }
            if (name !== undefined) {
              terms.push({ name, aliases: aliases.filter((alias) => alias !== '') });
            }
          });
        }
        set.vocabulary = { terms };
      }
    }

    if (value.trace !== undefined) {
      const trace = object(value.trace, at('trace'));
      if (trace) {
        keys(trace, CONFIG_KEYS.trace, at('trace'));
        const change = trace.change === undefined ? undefined : stringList(trace.change, at('trace.change'));
        if (Array.isArray(trace.change) && trace.change.length === 0) {
          error((t) => t('"{0}" must not be empty.', at('trace.change')));
        }
        set.trace = change === undefined ? {} : { change };
      }
    }

    if (value.errorCodes !== undefined) {
      const errorCodes = object(value.errorCodes, at('errorCodes'));
      if (errorCodes) {
        keys(errorCodes, CONFIG_KEYS.errorCodes, at('errorCodes'));
        const rule: ErrorCodeRule = {};
        const compiled = pattern(errorCodes.pattern, at('errorCodes.pattern'), true);
        if (compiled?.find('') !== undefined) {
          error((t) => t('"{0}" must not match an empty text.', at('errorCodes.pattern')));
        } else if (compiled) {
          rule.pattern = compiled;
        }
        if (errorCodes.table !== undefined) {
          const table = object(errorCodes.table, at('errorCodes.table'));
          if (table) {
            keys(table, CONFIG_KEYS.errorCodeTable, at('errorCodes.table'));
            const kind = string(table.kind, at('errorCodes.table.kind'), true);
            const column = string(table.column, at('errorCodes.table.column'), true);
            if (kind !== undefined && column !== undefined) {
              rule.table = { kind, column };
            }
          }
        }
        set.errorCodes = rule;
      }
    }

    if (value.patterns !== undefined) {
      if (!Array.isArray(value.patterns)) {
        error((t) => t('"{0}" must be a list.', at('patterns')));
      } else {
        value.patterns.forEach((item, i) => {
          const patternPath = at(`patterns[${i}]`);
          const rule = object(item, patternPath);
          if (!rule) {
            return;
          }
          keys(rule, CONFIG_KEYS.pattern, patternPath);
          const id = string(rule.id, `${patternPath}.id`, true);
          const compiled = pattern(rule.pattern, `${patternPath}.pattern`, true);
          let scope: PatternScope = 'body';
          if (rule.scope !== undefined) {
            if (typeof rule.scope === 'string' && SCOPES.includes(rule.scope)) {
              scope = rule.scope as PatternScope;
            } else {
              error((t) => t('"{0}" must be "body", "basic" or "headings".', `${patternPath}.scope`));
            }
          }
          const message = string(rule.message, `${patternPath}.message`);
          const ruleSeverity = severity(rule.severity, `${patternPath}.severity`);
          if (id !== undefined && compiled) {
            set.patterns.push({ id, pattern: compiled, scope, message, severity: ruleSeverity });
          }
        });
      }
    }

    if (value.severity !== undefined) {
      const table = object(value.severity, at('severity'));
      for (const [rule, given] of Object.entries(table ?? {})) {
        const rulePath = `${at('severity')}.${rule}`;
        if (rule === CONFIG_RULE) {
          error((t) => t('"{0}": the errors of the rules config are always warnings.', rulePath));
        } else if (!(RULE_IDS as readonly string[]).includes(rule) && !/^pattern:./.test(rule)) {
          error((t) => t('"{0}": unknown rule. Write one of {1} or "pattern:<id>".', rulePath, RULE_IDS.filter((id) => id !== CONFIG_RULE).join(', ')));
        } else {
          const chosen = severity(given, rulePath);
          if (chosen) {
            set.severity.set(rule, chosen);
          }
        }
      }
    }
    return set;
  };

  const root = object(data, '(root)');
  if (!root) {
    return config;
  }
  keys(root, CONFIG_KEYS.root, '');
  if (root.rules !== undefined) {
    const rules = object(root.rules, 'rules');
    if (rules) {
      keys(rules, CONFIG_KEYS.ruleSet, 'rules');
      config.rules = ruleSet(rules, 'rules');
    }
  }
  if (root.schemas !== undefined) {
    if (!Array.isArray(root.schemas)) {
      error((t) => t('"{0}" must be a list.', 'schemas'));
    } else {
      root.schemas.forEach((item, i) => {
        const path = `schemas[${i}]`;
        const schema = object(item, path);
        if (!schema) {
          return;
        }
        keys(schema, CONFIG_KEYS.schema, path);
        const name = string(schema.name, `${path}.name`, true) ?? '';
        const match = new Map<string, string[]>();
        if (schema.match !== undefined) {
          for (const [key, value] of Object.entries(object(schema.match, `${path}.match`) ?? {})) {
            if (typeof value === 'string') {
              match.set(key, [value]);
            } else if (isStringList(value)) {
              match.set(key, value);
            } else {
              error((t) => t('"{0}" must be a string or a list of strings.', `${path}.match.${key}`));
            }
          }
        }
        config.schemas.push({ name, match, ...ruleSet(schema, path) });
      });
    }
  }
  const base = config.rules?.vocabulary?.terms ?? [];
  // Validate each scope even before any document matches it. Check overlapping schemas when they are applied.
  const groups = config.schemas.length > 0 ? config.schemas.map((schema) => [...base, ...(schema.vocabulary?.terms ?? [])]) : [base];
  errors.push(...vocabularyErrors(groups));
  return config;
}

/** The aliases that are the name of a term or are given to different terms within a group. */
function vocabularyErrors(groups: readonly Term[][]): ConfigMessage[] {
  const errors = new Map<string, ConfigMessage>();
  for (const terms of groups) {
    const names = new Set(terms.map((term) => term.name));
    const owners = new Map<string, string>();
    for (const { name, aliases } of terms) {
      for (const alias of aliases) {
        const owner = owners.get(alias);
        if (names.has(alias)) {
          errors.set(`name\n${alias}`, (t) => t('The alias "{0}" is the name of a term of the vocabulary.', alias));
        } else if (owner === undefined) {
          owners.set(alias, name);
        } else if (owner !== name) {
          errors.set(`owner\n${alias}\n${owner}\n${name}`, (t) => t('The alias "{0}" is given to two terms of the vocabulary: "{1}" and "{2}".', alias, owner, name));
        }
      }
    }
  }
  return [...errors.values()];
}

/** The fields of the front matter of a document (with their 0-based lines in it), if it has one. */
export function frontMatterOf(tokens: Token[]): { fields: FrontMatterField[]; firstLine: number } | undefined {
  // The first token of the document, after those of a revision put before it (`renderDiff`).
  const token = tokens.find((token) => !(token.type === 'html_block' && (token.meta as Record<string, unknown> | null)?.[RENDERED_HTML] === true));
  if (token?.type !== 'front_matter') {
    return undefined;
  }
  return { fields: frontMatterFields(token.content), firstLine: (token.map?.[0] ?? 0) + 1 };
}

/** The schemas of `config` whose `match` the front matter of the document matches, in their order. */
export function matchedSchemas(config: RulesConfig, tokens: Token[]): RuleSchema[] {
  if (config.errors.length > 0) {
    return [];
  }
  const fields = frontMatterOf(tokens)?.fields ?? [];
  const valuesOf = (key: string): string[] => fields.filter((field) => field.key === key).flatMap(frontMatterValues);
  return config.schemas.filter((schema) => [...schema.match].every(([key, values]) => valuesOf(key).some((value) => values.includes(value))));
}

/** `rules` and the matching schemas, or the config errors, including conflicts between the matching schemas. */
export function appliedRuleSets(config: RulesConfig, tokens: Token[]): { sets: RuleSet[]; errors: ConfigMessage[] } {
  if (config.errors.length > 0) {
    return { sets: [], errors: config.errors };
  }
  const sets = [...(config.rules ? [config.rules] : []), ...matchedSchemas(config, tokens)];
  const errors = vocabularyErrors([sets.flatMap((set) => set.vocabulary?.terms ?? [])]);
  return { sets: errors.length > 0 ? [] : sets, errors };
}

/** The names of the schemas applied to the document (`matchedSchemas`). */
export function matchedSchemaNames(config: RulesConfig, tokens: Token[]): string[] {
  return matchedSchemas(config, tokens).map((schema) => schema.name);
}
