import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { issuesOf } from '../src/authoring/issues';
import { UsageError } from '../src/cli/cliOptions';
import { writeNewDocument } from '../src/cli/newDocument';
import { createMarkdown } from '../src/markdown/render';
import { checkRules } from '../src/rules/check';
import { matchedSchemaNames, parseRulesConfig, type RulesConfig } from '../src/rules/config';
import { chooseSchema, generateTemplate } from '../src/rules/template';

const md = createMarkdown();
const config = (data: object): RulesConfig => {
  const parsed = parseRulesConfig(data, '.mdddrc.json');
  expect(parsed.errors.map((error) => error((s) => s))).toEqual([]);
  return parsed;
};
const schemaOf = (rules: RulesConfig, name?: string) => {
  const choice = chooseSchema(rules, name);
  if ('error' in choice) {
    throw new Error(choice.error);
  }
  return choice.schema;
};
const generate = (data: object, name?: string, title = 'doc') => {
  const rules = config(data);
  return generateTemplate(rules, schemaOf(rules, name), title);
};

/** A config that gives every value of the template. */
const complete = {
  rules: {
    frontMatter: {
      required: ['title', 'version', 'status', 'updated'],
      properties: {
        title: { default: 'New design' },
        version: { default: '0.1' },
        status: { enum: ['Draft', 'Review'] },
        updated: { pattern: '^\\d{4}-\\d{2}-\\d{2}$', default: '2026-01-01' },
      },
    },
    patterns: [{ id: 'todo', pattern: 'TODO|TBD' }],
  },
  schemas: [
    {
      name: 'Basic design',
      match: { type: 'design_doc', phase: ['basic', 'outline'] },
      frontMatter: { required: ['owner'], properties: { owner: { default: 'team-a' } } },
      headings: {
        chapters: [
          { level: 2, text: 'Overview', template: '1. Overview' },
          { level: 2, text: 'Messages', template: '2. Messages' },
          { level: 2, pattern: '^Errors?$', template: '3. Errors' },
        ],
        order: true,
        format: [{ level: 2, pattern: '^\\d+\\. ' }],
      },
      tables: {
        message: { requiredColumns: ['Item', 'Type', 'Length'], nonEmpty: ['Item', 'Type'] },
      },
      errorCodes: { pattern: 'E\\d{5}', table: { kind: 'error', column: 'Code' } },
    },
    { name: 'Detailed design', match: { type: 'design_doc', phase: 'detail' }, headings: { chapters: [{ level: 2, text: 'Classes' }] } },
  ],
};

describe('generateTemplate', () => {
  it('writes a template that the schema applies to and the same rules check without a warning', () => {
    const rules = config(complete);
    const { text, warnings } = generateTemplate(rules, schemaOf(rules, 'Basic design'), 'doc');
    expect(warnings).toEqual([]);
    const tokens = md.parse(text, {});
    expect(matchedSchemaNames(rules, tokens)).toEqual(['Basic design']);
    expect(checkRules(tokens, rules)).toEqual([]);
    expect(issuesOf(tokens, undefined, rules).filter((issue) => issue.severity === 'warning')).toEqual([]);
    expect(text).toBe(
      [
        '---',
        'type: design_doc',
        'phase: basic',
        'title: New design',
        'version: 0.1',
        'status: Draft',
        'updated: 2026-01-01',
        'owner: team-a',
        '---',
        '',
        '# New design',
        '',
        '## 1. Overview',
        '',
        '## 2. Messages',
        '',
        '## 3. Errors',
        '',
        '<!-- table: kind=message -->',
        '| Item | Type | Length |',
        '|---|---|---|',
        '',
        '<!-- table: kind=error -->',
        '| Code |',
        '|---|',
        '',
      ].join('\n'),
    );
  });

  it('accepts the example of examples/rules, warning of the values it does not give', () => {
    const rules = parseRulesConfig(readFileSync(join(__dirname, '../examples/rules/.mdddrc.json'), 'utf8'), '.mdddrc.json');
    const { text, warnings } = generateTemplate(rules, schemaOf(rules), 'redemption');
    expect(warnings.map(({ line, rule }) => [line, rule])).toEqual([
      [3, undefined],
      [6, undefined],
    ]);
    expect(warnings[0].message).toBe('No value of "title" in the rules: "<title>" is written in its place. Give it a default, or write the value.');
    const tokens = md.parse(text, {});
    expect(matchedSchemaNames(rules, tokens)).toEqual(['Basic design']);
    // Only the placeholders break the rules.
    expect(checkRules(tokens, rules).map((issue) => [issue.line, issue.rule])).toEqual([[6, 'front-matter.value']]);
  });

  it('takes the value of match, then the default (the last one), then the first value of enum that all the lists have', () => {
    const { text } = generate({
      rules: { frontMatter: { required: ['type', 'a', 'b', 'c'], properties: { type: { default: 'other' }, a: { default: 'x' }, b: { enum: ['p', 'q'] }, c: { enum: ['p', 'q'] } } } },
      schemas: [{ name: 'S', match: { type: ['design_doc', 'spec'] }, frontMatter: { properties: { a: { default: 'y' }, c: { enum: ['q'] } } } }],
    });
    expect(text.split('\n').slice(0, 6)).toEqual(['---', 'type: design_doc', 'a: y', 'b: p', 'c: q', '---']);
  });

  it('writes a placeholder for a value or a chapter the rules do not give, and warns of it', () => {
    const { text, warnings } = generate({
      rules: { frontMatter: { required: ['updated', 'note'], properties: { updated: { pattern: '^\\d{4}$' } } } },
      schemas: [{ name: 'S', match: {}, headings: { chapters: [{ level: 2, text: 'Overview' }, { level: 2, pattern: '^Errors?$' }] } }],
    });
    expect(text).toContain('updated: "<updated>"\nnote: "<note>"\n');
    expect(text).toContain('# doc\n\n## Overview\n\n## ^Errors?$\n');
    expect(warnings.map(({ line, message, rule }) => [line, rule, message])).toEqual([
      [1, undefined, 'No value of "updated" in the rules: "<updated>" is written in its place. Give it a default, or write the value.'],
      [2, undefined, 'No value of "note" in the rules: "<note>" is written in its place. Give it a default, or write the value.'],
      [9, undefined, 'No heading of the chapter "^Errors?$" in the rules: the pattern is written in its place. Give the chapter a template, or write the heading.'],
    ]);
  });

  it('reports what the rules still find in the template', () => {
    const { warnings } = generate({
      rules: { frontMatter: { required: ['status'], properties: { status: { enum: ['Draft'], default: 'Done' } } } },
      schemas: [{ name: 'S', match: {}, headings: { chapters: [{ level: 2, text: 'Overview', template: 'Summary' }] } }],
    });
    expect(warnings.map(({ line, rule }) => [line, rule])).toEqual([
      [0, 'heading.chapter'],
      [1, 'front-matter.value'],
    ]);
  });

  it('applies the other schemas that the front matter written matches too', () => {
    const { text, warnings } = generate(
      {
        schemas: [
          { name: 'All', match: {}, frontMatter: { required: ['type'], properties: { type: { default: 'design_doc' } } }, headings: { chapters: [{ level: 2, text: 'History' }] } },
          { name: 'Design', match: { type: 'design_doc' }, headings: { chapters: [{ level: 2, text: 'Overview' }] }, tables: { api: { requiredColumns: ['Path'] } } },
          { name: 'Spec', match: { type: 'spec' }, headings: { chapters: [{ level: 2, text: 'Scope' }] } },
        ],
      },
      'Design',
    );
    expect(warnings).toEqual([]);
    expect(text).toBe('---\ntype: design_doc\n---\n\n# doc\n\n## History\n\n## Overview\n\n<!-- table: kind=api -->\n| Path |\n|---|\n');
  });

  it('orders shared chapters according to the requirements of all applied rules', () => {
    const overview = { level: 2, text: 'Overview' };
    const history = { level: 2, text: 'Change History' };
    const { text, warnings } = generate({
      rules: { headings: { order: true, chapters: [{ level: 2, text: 'Scope' }, history] } },
      schemas: [{ name: 'Basic design', match: { type: 'design_doc' }, headings: { order: true, chapters: [overview, history] } }],
    });
    expect(text).toBe('---\ntype: design_doc\n---\n\n# doc\n\n## Scope\n\n## Overview\n\n## Change History\n');
    expect(warnings).toEqual([]);
  });

  it('writes distinct headings when the same chapter is required twice in an ordered list', () => {
    const review = { level: 2, text: 'Review' };
    const { text, warnings } = generate({
      rules: { headings: { order: true, chapters: [review, { level: 2, text: 'Process' }, review] } },
    });
    expect(text).toBe('# doc\n\n## Review\n\n## Process\n\n## Review\n');
    expect(warnings).toEqual([]);
  });

  it('keeps a value that already matches additional schemas and writes their chapters', () => {
    const rules = config({
      rules: { frontMatter: { required: ['phase'], properties: { phase: { default: 'basic' } } } },
      schemas: [
        { name: 'Design', match: { type: 'design_doc' } },
        { name: 'Lifecycle', match: { phase: ['detail', 'basic'] } },
        { name: 'Basic design', match: { phase: 'basic' }, headings: { chapters: [{ level: 2, text: 'Overview' }] } },
      ],
    });
    const { text, warnings } = generateTemplate(rules, schemaOf(rules, 'Design'), 'doc');
    expect(text).toBe('---\ntype: design_doc\nphase: basic\n---\n\n# doc\n\n## Overview\n');
    expect(matchedSchemaNames(rules, md.parse(text, {}))).toEqual(['Design', 'Lifecycle', 'Basic design']);
    expect(warnings).toEqual([]);
  });

  it('writes no title of its own when a chapter is of level 1, and quotes the values YAML would read otherwise', () => {
    const { text } = generate({
      rules: { frontMatter: { required: ['title', 'flag', 'note'], properties: { title: { default: 'A: B' }, flag: { default: 'yes' }, note: { default: '設計書 0.1' } } }, headings: { chapters: [{ level: 1, text: 'Title' }] } },
    });
    expect(text).toBe('---\ntitle: "A: B"\nflag: "yes"\nnote: 設計書 0.1\n---\n\n# Title\n');
  });
  it('quotes a kind with a space, and leaves out one the table options cannot have', () => {
    const { text, warnings } = generate({ rules: { tables: { 'Error codes': { requiredColumns: ['Code'] }, 'a"b': { requiredColumns: ['X'] } } } });
    expect(text).toBe('# doc\n\n<!-- table: kind="Error codes" -->\n| Code |\n|---|\n');
    expect(warnings).toEqual([{ message: 'The kind of table "a"b" cannot be written in the table options: its table is not written.' }]);
  });

  it('uses nonEmpty across applied rules when a table kind has no required columns', () => {
    const { text, warnings } = generate({
      rules: { tables: { history: { nonEmpty: ['Date'] }, messages: { requiredColumns: ['Type'], nonEmpty: ['Description'] } } },
      schemas: [{ name: 'Design', match: {}, tables: { history: { nonEmpty: ['Date', 'Author'] } } }],
    });
    expect(text).toBe('# doc\n\n<!-- table: kind=history -->\n| Date | Author |\n|---|---|\n\n<!-- table: kind=messages -->\n| Type |\n|---|\n');
    expect(warnings).toEqual([]);
  });

  it('preserves pipes and backslashes in parsed table column names', () => {
    const columns = ['Home\\Folder', 'Item|Type', 'Separator \\|'];
    const { text, warnings } = generate({ rules: { tables: { paths: { requiredColumns: columns } } } });
    expect(md.parse(text, {}).filter((token) => token.type === 'inline').slice(1).map((token) => token.children?.[0]?.content)).toEqual(columns);
    expect(warnings).toEqual([]);
  });

  it('quotes the keys the front matter would not read as keys', () => {
    const rules = config({ rules: { frontMatter: { required: ['a:b', '-draft'], properties: { 'a:b': { default: 'x' }, '-draft': { default: 'y' } } } } });
    const { text, warnings } = generateTemplate(rules, undefined, 'doc');
    expect(text).toContain('---\n"a:b": x\n"-draft": y\n---\n');
    expect(warnings).toEqual([]);
  });

  it('writes the keys with a backslash or a double quote in single quotes, and leaves out those it cannot write', () => {
    const keys = ['a\\b', 'say "hi"', 'it\'s "x"', 'a\nb'];
    const rules = config({ rules: { frontMatter: { required: keys, properties: Object.fromEntries(keys.map((key) => [key, { default: 'v' }])) } } });
    const { text, warnings } = generateTemplate(rules, undefined, 'doc');
    expect(text).toContain('---\n\'a\\b\': v\n\'say "hi"\': v\n---\n');
    expect(checkRules(md.parse(text, {}), rules).map(({ message }) => message)).toEqual([
      'Write "it\'s "x"" in the front matter.',
      'Write "a\nb" in the front matter.',
    ]);
    expect(warnings.map(({ line, message, rule }) => [line, rule, message])).toEqual([
      [undefined, undefined, 'The key "it\'s "x"" cannot be written in the front matter: it is not written.'],
      [undefined, undefined, 'The key "a\nb" cannot be written in the front matter: it is not written.'],
      [0, 'front-matter.required', 'Write "it\'s "x"" in the front matter.'],
      [0, 'front-matter.required', 'Write "a\nb" in the front matter.'],
    ]);
  });

  it('takes the last default of the rules that apply, in the order of the schemas', () => {
    const schemas = (first: string, second: string) =>
      [first, second].map((name) => ({ name, match: {}, frontMatter: { required: ['owner'], properties: { owner: { default: name.toLowerCase() } } } }));
    expect(generate({ rules: { frontMatter: { properties: { owner: { default: 'r' } } } }, schemas: schemas('S', 'T') }, 'S').text).toContain('owner: t\n');
    expect(generate({ rules: { frontMatter: { properties: { owner: { default: 'r' } } } }, schemas: schemas('T', 'S') }, 'S').text).toContain('owner: s\n');
  });

  it('keeps the warnings of the whole document on the line of a placeholder heading', () => {
    const { text, warnings } = generate({ rules: { headings: { chapters: [{ level: 1, pattern: '^Title$' }, { level: 2, text: 'Overview', template: 'Summary' }] } } });
    expect(text).toBe('# ^Title$\n\n## Summary\n');
    expect(warnings.map(({ line, message, rule }) => [line, rule, message])).toEqual([
      [0, undefined, 'No heading of the chapter "^Title$" in the rules: the pattern is written in its place. Give the chapter a template, or write the heading.'],
      [0, 'heading.chapter', 'No chapter "Overview" (a level 2 heading).'],
    ]);
  });

  it('writes the values of the match of the other schemas that apply, before the defaults', () => {
    const rules = config({
      schemas: [
        { name: 'S', match: {}, frontMatter: { required: ['phase'], properties: { phase: { default: 'basic' } } } },
        { name: 'U', match: { phase: 'basic' }, headings: { chapters: [{ level: 2, text: 'Basic' }] } },
        { name: 'T', match: {}, frontMatter: { properties: { phase: { default: 'detail' } } } },
      ],
    });
    const { text, warnings } = generateTemplate(rules, schemaOf(rules, 'S'), 'doc');
    expect(warnings).toEqual([]);
    expect(text).toBe('---\nphase: basic\n---\n\n# doc\n\n## Basic\n');
    expect(matchedSchemaNames(rules, md.parse(text, {}))).toEqual(['S', 'U', 'T']);
  });
});

describe('chooseSchema', () => {
  const rules = config(complete);
  it('chooses the schema by its name, or the only one', () => {
    expect(schemaOf(rules, 'Detailed design')?.name).toBe('Detailed design');
    expect(chooseSchema(rules, 'Other')).toEqual({ error: 'unknown', names: ['Basic design', 'Detailed design'] });
    expect(chooseSchema(rules, undefined)).toEqual({ error: 'ambiguous', names: ['Basic design', 'Detailed design'] });
    expect(schemaOf(config({ schemas: [{ name: 'Only', match: {} }] }))?.name).toBe('Only');
    expect(schemaOf(config({ rules: {} }))).toBeUndefined();
  });
});

describe('writeNewDocument', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'mddv-new-'));
  afterAll(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'docs'));
  writeFileSync(join(cwd, 'docs', '.mdddrc.json'), JSON.stringify(complete));

  it('writes the template with the rules found from its folder up, in a folder made for it', () => {
    const file = join(cwd, 'docs', 'new', 'order.md');
    expect(writeNewDocument({ file, schema: 'Basic design', root: cwd }, cwd)).toEqual({ config: 'docs/.mdddrc.json', schema: 'Basic design', warnings: [] });
    expect(readFileSync(file, 'utf8')).toContain('# New design\n');
  });

  it('does not look above a new folder outside the root', () => {
    expect(() => writeNewDocument({ file: join(cwd, 'docs', 'new2', 'a.md'), schema: 'Basic design', root: join(cwd, 'other') }, cwd)).toThrow(/^No \.mdddrc\.json was found/);
  });

  it('does not overwrite a file', () => {
    const file = join(cwd, 'docs', 'exists.md');
    writeFileSync(file, 'mine');
    expect(() => writeNewDocument({ file, schema: 'Basic design', root: cwd }, cwd)).toThrow(/^The file exists, and is not overwritten/);
    expect(readFileSync(file, 'utf8')).toBe('mine');
  });

  it('fails without rules, with errors in them, or without a schema among several', () => {
    expect(() => writeNewDocument({ file: join(cwd, 'a.md'), root: cwd }, cwd)).toThrow(/^No \.mdddrc\.json was found/);
    expect(() => writeNewDocument({ file: join(cwd, 'docs', 'b.md'), root: cwd }, cwd)).toThrow(UsageError);
    expect(() => writeNewDocument({ file: join(cwd, 'docs', 'b.md'), schema: 'Other', root: cwd }, cwd)).toThrow(/No schema "Other" in docs\/\.mdddrc\.json/);
    writeFileSync(join(cwd, 'none.json'), '{"rules": {}}');
    expect(() => writeNewDocument({ file: join(cwd, 'd.md'), schema: 'S', config: join(cwd, 'none.json'), root: cwd }, cwd)).toThrow('No schema "S" in none.json, which has none: leave --schema out.');
    writeFileSync(join(cwd, 'broken.json'), '{');
    expect(() => writeNewDocument({ file: join(cwd, 'c.md'), config: join(cwd, 'broken.json'), root: cwd }, cwd)).toThrow(/^Rules config "broken\.json": It is not valid JSON/);
    expect(existsSync(join(cwd, 'docs', 'b.md')) || existsSync(join(cwd, 'c.md'))).toBe(false);
  });
});
