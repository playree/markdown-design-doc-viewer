import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ja from '../l10n/bundle.l10n.ja.json';
import { issuesOf } from '../src/authoring/issues';
import { renderDiff } from '../src/diff/diffRender';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { checkRules } from '../src/rules/check';
import { CONFIG_KEYS, matchedSchemaNames, parseRulesConfig, RULE_IDS } from '../src/rules/config';
import { compilePattern } from '../src/rules/regex';
import { translatorFor } from '../src/shared/l10n';

const md = createMarkdown();
const doc = (...lines: string[]): string => lines.join('\n');
const config = (data: object): ReturnType<typeof parseRulesConfig> => parseRulesConfig(data, '.mdddrc.json');
/** The issues by the rules, as [line, rule, message]. */
const check = (source: string, data: object): [number, string | undefined, string][] =>
  checkRules(md.parse(source, {}), config(data)).map((issue) => [issue.line, issue.rule, issue.message]);
const rulesOf = (source: string, data: object): (string | undefined)[] => check(source, data).map(([, rule]) => rule);

describe('regular expressions', () => {
  it('matches with RE2 and rejects what RE2 does not have', () => {
    const pattern = compilePattern('`[^`]+`');
    expect('error' in pattern ? undefined : pattern.find('a `b` c')).toBe('`b`');
    for (const source of ['a(?=b)', '(?<=a)b', '(a)\\1', '[']) {
      expect(compilePattern(source)).toEqual({ error: expect.any(String) });
    }
  });
});

describe('the rules config', () => {
  it('reports its errors on the first line as config warnings, without applying any rule', () => {
    const source = doc('# Title', '', 'Text');
    expect(checkRules(md.parse(source, {}), parseRulesConfig('{ "rules": ', '.mdddrc.json'))).toEqual([
      { line: 0, severity: 'warning', rule: 'config', message: expect.stringMatching(/^Rules config "\.mdddrc\.json": It is not valid JSON: /) },
    ]);
    const issues = check(source, {
      rules: { frontMatter: { required: ['title'] }, patterns: [{ id: 'look', pattern: 'a(?=b)' }, { id: 'back', pattern: '(a)\\1' }, { id: 'behind', pattern: '(?<=a)b' }] },
      schemas: [{ match: {}, unknown: 1 }],
      extra: true,
    });
    expect(issues.every(([line, rule]) => line === 0 && rule === 'config')).toBe(true);
    expect(issues.map(([, , message]) => message)).toEqual([
      expect.stringContaining('Unknown key "extra".'),
      expect.stringContaining('"rules.patterns[0].pattern" is not a valid regular expression'),
      expect.stringContaining('"rules.patterns[1].pattern" is not a valid regular expression'),
      expect.stringContaining('"rules.patterns[2].pattern" is not a valid regular expression'),
      expect.stringContaining('Unknown key "schemas[0].unknown".'),
      expect.stringContaining('"schemas[0].name" is required.'),
    ]);
  });

  it('checks the shape of each rule', () => {
    const messages = (data: object): string[] => check('', data).map(([, , message]) => message.replace(/^Rules config "\.mdddrc\.json": /, ''));
    expect(messages({ rules: { frontMatter: { required: 'title', properties: { status: { enum: 'draft' } } } } })).toEqual([
      '"rules.frontMatter.properties.status.enum" must be a list of strings.',
      '"rules.frontMatter.required" must be a list of strings.',
    ]);
    expect(messages({ rules: { headings: { chapters: [{ level: 7, text: 'A' }, { level: 2 }, { level: 2, text: 'A', pattern: 'A' }], order: 'yes' } } })).toEqual([
      '"rules.headings.chapters[0].level" must be an integer from 1 to 6.',
      '"rules.headings.chapters[1]": write either "text" or "pattern".',
      '"rules.headings.chapters[2]": write either "text" or "pattern".',
      '"rules.headings.order" must be true or false.',
    ]);
    expect(messages({ rules: { patterns: [{ id: 'a', pattern: 'a', scope: 'all', severity: 'error' }], severity: { config: 'info', 'table.kinds': 'off', 'pattern:a': 'never' } } })).toEqual([
      '"rules.patterns[0].scope" must be "body", "basic" or "headings".',
      '"rules.patterns[0].severity" must be "warning", "info" or "off".',
      '"rules.severity.config": the errors of the rules config are always warnings.',
      expect.stringMatching(/^"rules\.severity\.table\.kinds": unknown rule\. Write one of front-matter\.required, .*, error-code\.unused or "pattern:<id>"\.$/),
      '"rules.severity.pattern:a" must be "warning", "info" or "off".',
    ]);
    expect(messages({ rules: { frontMatter: { properties: { status: { default: 1 } } }, headings: { chapters: [{ level: 2, text: 'A', template: '' }] } } })).toEqual([
      '"rules.frontMatter.properties.status.default" must be a nonempty string.',
      '"rules.headings.chapters[0].template" must be a nonempty string.',
    ]);
    // The values of the templates are not checked.
    expect(messages({ rules: { frontMatter: { properties: { status: { enum: ['draft'], default: 'done' } } }, headings: { chapters: [{ level: 2, text: 'A', template: 'B' }] } } })).toEqual([
      'No chapter "A" (a level 2 heading).',
    ]);
    expect(messages({ $schema: './schemas/mdddrc.schema.json', rules: {}, schemas: [] })).toEqual([]);
  });

  it('keeps the keys of the JSON Schema', () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '../schemas/mdddrc.schema.json'), 'utf8')) as {
      properties: Record<string, unknown>;
      $defs: Record<string, { properties?: Record<string, unknown>; additionalProperties?: { properties?: Record<string, unknown> } }>;
    };
    const keysOf = (properties: Record<string, unknown> | undefined): string[] => Object.keys(properties ?? {}).sort();
    expect(keysOf(schema.properties)).toEqual([...CONFIG_KEYS.root].sort());
    expect(keysOf(schema.$defs.ruleSet.properties)).toEqual([...CONFIG_KEYS.ruleSet].sort());
    expect(keysOf(schema.$defs.schema.properties)).toEqual([...CONFIG_KEYS.schema].sort());
    expect(keysOf(schema.$defs.frontMatter.properties)).toEqual([...CONFIG_KEYS.frontMatter].sort());
    expect(keysOf(schema.$defs.property.properties)).toEqual([...CONFIG_KEYS.property].sort());
    expect(keysOf(schema.$defs.headings.properties)).toEqual([...CONFIG_KEYS.headings].sort());
    expect(keysOf(schema.$defs.chapter.properties)).toEqual([...CONFIG_KEYS.chapter].sort());
    expect(keysOf(schema.$defs.format.properties)).toEqual([...CONFIG_KEYS.format].sort());
    expect(keysOf(schema.$defs.table.properties)).toEqual([...CONFIG_KEYS.table].sort());
    expect(keysOf(schema.$defs.pattern.properties)).toEqual([...CONFIG_KEYS.pattern].sort());
    expect(keysOf(schema.$defs.vocabulary.properties)).toEqual([...CONFIG_KEYS.vocabulary].sort());
    expect(keysOf(schema.$defs.term.properties)).toEqual([...CONFIG_KEYS.term].sort());
    expect(keysOf(schema.$defs.trace.properties)).toEqual([...CONFIG_KEYS.trace].sort());
    expect(keysOf(schema.$defs.errorCodes.properties)).toEqual([...CONFIG_KEYS.errorCodes].sort());
    expect(keysOf(schema.$defs.errorCodeTable.properties)).toEqual([...CONFIG_KEYS.errorCodeTable].sort());
    const ruleIds = (schema.$defs.severities as unknown as { propertyNames: { anyOf: [{ enum: string[] }] } }).propertyNames.anyOf[0].enum;
    expect(ruleIds).toEqual(RULE_IDS.filter((id) => id !== 'config'));
  });

  it('accepts the example of examples/rules', () => {
    const example = parseRulesConfig(readFileSync(join(__dirname, '../examples/rules/.mdddrc.json'), 'utf8'), '.mdddrc.json');
    expect(example.errors).toEqual([]);
    const source = readFileSync(join(__dirname, '../examples/rules/basic-design.md'), 'utf8');
    expect(matchedSchemaNames(example, md.parse(source, {}))).toEqual(['Basic design']);
    expect(checkRules(md.parse(source, {}), example)).toEqual([]);
  });

  it.each(['README.md', 'README.ja.md', 'docs/team-rules.md', 'docs/team-rules.ja.md'])('accepts the team rules example in %s as JSON', (file) => {
    const text = readFileSync(join(__dirname, '..', file), 'utf8');
    // The README has the example in the section of the rules, the guide is all about them: the first JSON block of either.
    const section = file.startsWith('README')
      ? text.split(/^## /m).find((section) => section.split('\n', 1)[0].includes('.mdddrc.json'))
      : text;
    const example = /^```json\r?\n([^]*?)^```/m.exec(section ?? '');
    expect(example?.[1]).toContain('"rules"');
    expect(parseRulesConfig(example?.[1] ?? '', file).errors).toEqual([]);
  });

  it('applies the schemas whose match the front matter matches, items of a list one by one', () => {
    const rules = config({
      schemas: [
        { name: 'All', match: {} },
        { name: 'Design', match: { type: 'design_doc' } },
        { name: 'Basic', match: { type: 'design_doc', phase: ['basic', 'outline'] } },
        { name: 'Tagged', match: { tags: 'api' } },
      ],
    });
    const names = (frontMatter: string): string[] => matchedSchemaNames(rules, md.parse(`---\n${frontMatter}\n---\n# A`, {}));
    expect(names('type: design_doc\nphase: basic')).toEqual(['All', 'Design', 'Basic']);
    expect(names('type: design_doc\nphase: detail')).toEqual(['All', 'Design']);
    expect(names('type: note\ntags: [web, api]')).toEqual(['All', 'Tagged']);
    expect(matchedSchemaNames(rules, md.parse('# No front matter', {}))).toEqual(['All']);
  });
});

describe('front matter rules', () => {
  const rules = {
    rules: {
      frontMatter: {
        required: ['title', 'status', 'updated'],
        properties: { status: { enum: ['draft', 'approved'] }, updated: { pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, tags: { pattern: '^[a-z]+$' } },
      },
    },
  };

  it('reports the keys missing or empty, and the values not allowed, at their lines', () => {
    expect(check(doc('---', 'status: review', 'updated:', 'tags: [web, Api]', '---', '# A'), rules)).toEqual([
      [0, 'front-matter.required', 'Write "title" in the front matter.'],
      [1, 'front-matter.value', '"status" in the front matter is "review": write one of draft, approved.'],
      [2, 'front-matter.required', 'Fill in "updated" in the front matter.'],
      [3, 'front-matter.value', '"tags" in the front matter is "Api", which does not match ^[a-z]+$.'],
    ]);
    expect(check(doc('---', 'title: A', 'status: draft # first', 'updated: 2026-12-06', 'tags:', '  - web', '---'), rules)).toEqual([]);
  });

  it('reports a document without front matter on its first line', () => {
    expect(check('# A', { rules: { frontMatter: { required: ['title'] } } })).toEqual([[0, 'front-matter.required', 'Write "title" in the front matter.']]);
  });

  it('checks quoted flow list items as individual values for enum, pattern and match', () => {
    const source = doc('---', `status: ["needs, review", 'ready, with notes', approved] # status`, '---');
    const statuses = ['needs, review', 'ready, with notes', 'approved'];
    const data = {
      rules: { frontMatter: { properties: { status: { enum: statuses, pattern: '^(needs, review|ready, with notes|approved)$' } } } },
      schemas: [{ name: 'Review', match: { status: 'needs, review' } }, { name: 'Notes', match: { status: 'ready, with notes' } }],
    };
    expect(check(source, data)).toEqual([]);
    expect(matchedSchemaNames(config(data), md.parse(source, {}))).toEqual(['Review', 'Notes']);
  });

  it('decodes the escapes of the quotes the same in a flow list, a block list and a single value', () => {
    const rules = config({ schemas: [{ name: 'Ready', match: { status: "it's ready" } }, { name: 'Quoted', match: { status: 'say "go"' } }] });
    const names = (frontMatter: string): string[] => matchedSchemaNames(rules, md.parse(`---\n${frontMatter}\n---\n# A`, {}));
    expect(names("status: ['it''s ready']")).toEqual(['Ready']);
    expect(names("status:\n  - 'it''s ready'\n  - \"say \\\"go\\\"\"")).toEqual(['Ready', 'Quoted']);
    expect(names("status: 'it''s ready' # done")).toEqual(['Ready']);
    expect(names('status: "say \\"go\\""')).toEqual(['Quoted']);
  });
});

describe('chapter rules', () => {
  const rules = {
    rules: {
      headings: {
        chapters: [{ level: 2, text: 'Overview' }, { level: 2, pattern: '^Process' }, { level: 2, text: 'Errors' }],
        order: true,
        format: [{ level: 2, pattern: '^\\d+\\. ' }],
      },
    },
  };

  it('finds the chapters by their names without their numbers, and checks their order', () => {
    expect(check(doc('# Title', '## 2. Process of orders', '## 1. Overview', '- ## Errors'), rules)).toEqual([
      [0, 'heading.chapter', 'No chapter "Errors" (a level 2 heading).'],
      [1, 'heading.order', 'Chapter "^Process" comes before chapter "Overview": move it after it.'],
    ]);
    expect(check(doc('## 1. Overview', '## (2) Process', '## ③ Errors'), { rules: { headings: { ...rules.rules.headings, format: [] } } })).toEqual([]);
  });

  it('finds a separate heading after the preceding chapter for an overlapping pattern', () => {
    const data = { rules: { headings: { chapters: [{ level: 2, text: 'Process result' }, { level: 2, pattern: '^Process' }], order: true } } };
    expect(check('## Process result', data)).toEqual([[0, 'heading.chapter', 'No chapter "^Process" (a level 2 heading).']]);
    expect(check(doc('## Process notes', '## Process result', '## Process details'), data)).toEqual([]);
    expect(check(doc('## Process notes', '## Process result'), data)).toEqual([
      [0, 'heading.order', 'Chapter "^Process" comes before chapter "Process result": move it after it.'],
    ]);
  });

  it('checks the form of the headings as written, with their numbers', () => {
    expect(check(doc('## 1. Overview', '## Process', '## 3) Errors'), rules)).toEqual([
      [1, 'heading.pattern', 'Heading "Process" does not match ^\\d+\\. .'],
      [2, 'heading.pattern', 'Heading "3) Errors" does not match ^\\d+\\. .'],
    ]);
    expect(check('## Process', { rules: { headings: { format: [{ level: 2, pattern: '^\\d', message: 'Number the chapter.' }] } } })).toEqual([[0, 'heading.pattern', 'Number the chapter.']]);
  });

  it('checks the chapters of each schema on its own', () => {
    expect(
      check(doc('---', 'type: design_doc', '---', '## B', '## A'), {
        rules: { headings: { chapters: [{ level: 2, text: 'B' }], order: true } },
        schemas: [{ name: 'Design', match: { type: 'design_doc' }, headings: { chapters: [{ level: 2, text: 'A' }], order: true } }],
      }),
    ).toEqual([]);
  });
});

describe('table rules', () => {
  const rules = { rules: { tables: { message: { requiredColumns: ['Item', 'Type', 'Length'], nonEmpty: ['Item', 'Length'] } } } };

  it('checks the columns of the tables by their kind, and their empty cells', () => {
    const source = doc(
      '<!-- table: kind=message -->',
      '| **Item** | Type | Note |',
      '|---|---|---|',
      '| id | number | |',
      '| | text | x |',
      '',
      '<!-- table: kind=file -->',
      '| A |',
      '|---|',
      '| 1 |',
      '',
      '| No kind |',
      '|---|',
      '| |',
    );
    expect(check(source, rules)).toEqual([
      [1, 'table.column', 'The table of kind "message" has no column "Length".'],
      [4, 'table.empty-cell', 'Column "Item" of the table of kind "message" is empty.'],
      [6, 'table.kind', 'Unknown kind of table "file". Write one of message.'],
    ]);
    // Without any rule of tables (or an empty one), the kinds are free.
    expect(check(source, { rules: {} })).toEqual([]);
    expect(check(source, { rules: { tables: {} } })).toEqual([]);
  });

  it('warns of a kind written wrong with the table options', () => {
    expect(issuesOf(md.parse(doc('<!-- table: kind=a,b kind=c -->', '| A |', '|---|', '| 1 |'), {})).map((issue) => issue.message)).toEqual([
      'Write one kind for the table: "kind=<name>".',
      'Write "kind=" only once in the table options.',
    ]);
  });

  it('reads the cells as written, before merge= and group change them', () => {
    const source = doc(
      '<!-- table: kind=message merge=Item,Name group -->',
      '| Item | Name | Length |',
      '|---|---|---|',
      '| Header | | |',
      '| id | ID | 10 |',
      '| code | | 5 |',
      '| tel | TEL | |',
    );
    expect(check(source, { rules: { tables: { message: { requiredColumns: ['Item', 'Name'], nonEmpty: ['Name', 'Length'] } } } })).toEqual([
      [5, 'table.empty-cell', 'Column "Name" of the table of kind "message" is empty.'],
      [6, 'table.empty-cell', 'Column "Length" of the table of kind "message" is empty.'],
    ]);
  });

  it('names the columns as the table options do, before merge= changes the header', () => {
    const source = doc(
      '<!-- table: kind=message merge=Item,Note detail="code value" -->',
      '| **Item** | `code` value | Note |',
      '|---|---|---|',
      '| `a` | `b` | c |',
    );
    expect(check(source, { rules: { tables: { message: { requiredColumns: ['Item', 'code value'] } }, patterns: [{ id: 'code', pattern: '`b`', scope: 'basic' }] } })).toEqual([]);
  });

  it('joins the columns of the kinds of the schemas, and knows the kinds of all of them', () => {
    const source = doc('---', 'type: design_doc', '---', '<!-- table: kind=message -->', '| Item |', '|---|', '| |', '', '<!-- table: kind=screen -->', '| A |', '|---|', '| 1 |');
    expect(
      check(source, {
        rules: { tables: { message: { requiredColumns: ['Item'] } } },
        schemas: [
          { name: 'Design', match: { type: 'design_doc' }, tables: { message: { requiredColumns: ['Type'], nonEmpty: ['Item'] }, screen: {} } },
          { name: 'Other', match: { type: 'other' }, tables: { report: {} } },
        ],
      }),
    ).toEqual([
      [4, 'table.column', 'The table of kind "message" has no column "Type".'],
      [6, 'table.empty-cell', 'Column "Item" of the table of kind "message" is empty.'],
    ]);
  });
});

describe('pattern rules', () => {
  const patterns = (scope: string): object => ({ rules: { patterns: [{ id: 'code', pattern: '`[^`]+`', scope }] } });
  const source = doc(
    '## Check `order`',
    '',
    'The `api` is called.',
    'Then the stock.',
    '',
    '```js',
    'const `x` = 1;',
    '```',
    '',
    '<!-- `comment` -->',
    '',
    '<!-- table: detail=Code -->',
    '| Item | Code |',
    '|---|---|',
    '| `id` | `orderId` |',
    '',
    '<!-- detail -->',
    '### Detail',
    '',
    'Uses `stock_check`.',
  );

  it('matches the text of the paragraphs and the cells with body, not the code nor the HTML', () => {
    expect(check(source, patterns('body'))).toEqual([
      [2, 'pattern:code', '"`api`" matches the pattern "code".'],
      [14, 'pattern:code', '"`id`" matches the pattern "code".'],
      [14, 'pattern:code', '"`orderId`" matches the pattern "code".'],
      [19, 'pattern:code', '"`stock_check`" matches the pattern "code".'],
    ]);
  });

  it('leaves the detailed design out with basic: its ranges, and the cells of the columns of detail= in the same row', () => {
    expect(check(source, patterns('basic'))).toEqual([
      [2, 'pattern:code', '"`api`" matches the pattern "code".'],
      [14, 'pattern:code', '"`id`" matches the pattern "code".'],
    ]);
  });

  it('matches the headings as written with headings', () => {
    expect(check(source, patterns('headings'))).toEqual([[0, 'pattern:code', '"`order`" matches the pattern "code".']]);
    expect(check('## 1. Title', { rules: { patterns: [{ id: 'number', pattern: '^\\d', scope: 'headings', message: 'No numbers.' }] } })).toEqual([[0, 'pattern:number', 'No numbers.']]);
  });

  it('matches Markdown headings in lists and quotes', () => {
    expect(check(doc('- ## Check `order`', '', '> ## Get `stock`', '', '> Use `api` here.'), patterns('headings'))).toEqual([
      [0, 'pattern:code', '"`order`" matches the pattern "code".'],
      [2, 'pattern:code', '"`stock`" matches the pattern "code".'],
    ]);
  });
});

describe('vocabulary rules', () => {
  const vocabulary = {
    rules: {
      vocabulary: {
        terms: [
          { name: '利用者' },
          { name: '注文API', aliases: ['注文サービス'] },
          { name: '在庫システム', aliases: ['在庫サーバ', '在庫', '在庫サーバ群'] },
        ],
      },
    },
  };

  it('checks the names drawn for the participants, not their ids', () => {
    const source = doc(
      '```mermaid',
      'sequenceDiagram',
      '  actor user as 利用者',
      '  participant api as 注文API',
      '  participant inv as 在庫サーバ',
      '  participant 決済',
      '  user->>api: 注文',
      '  api->>Mail: 通知',
      '  participant api',
      '  Note over Cache: 在庫のキャッシュ',
      '```',
    );
    expect(check(source, vocabulary)).toEqual([
      [4, 'vocabulary.participant', 'Participant "在庫サーバ" is an alias of "在庫システム": name it "在庫システム".'],
      [5, 'vocabulary.participant', 'Participant "決済" is not a name of the vocabulary.'],
      // Created by an arrow or a note, named by its id.
      [7, 'vocabulary.participant', 'Participant "Mail" is not a name of the vocabulary.'],
      [9, 'vocabulary.participant', 'Participant "Cache" is not a name of the vocabulary.'],
    ]);
  });

  it('finds the aliases in the labels of the arrows of every sequence diagram and in every heading, not inside a name', () => {
    const source = doc(
      '```mermaid',
      'sequenceDiagram',
      '  participant A as 注文API',
      '  participant B as 在庫システム',
      '  A->>B: 在庫サーバに在庫を照会',
      '  B-->>A: 在庫システムの応答',
      '  A->>B: 在庫サーバ群へ通知',
      '```',
      '',
      '## 注文サービスの処理',
      '',
      '- ### 在庫システムの照会',
    );
    expect(check(source, vocabulary)).toEqual([
      [4, 'vocabulary.alias', '"在庫サーバ" is an alias of "在庫システム": write "在庫システム".'],
      [4, 'vocabulary.alias', '"在庫" is an alias of "在庫システム": write "在庫システム".'],
      // The longest alias, once.
      [6, 'vocabulary.alias', '"在庫サーバ群" is an alias of "在庫システム": write "在庫システム".'],
      [9, 'vocabulary.alias', '"注文サービス" is an alias of "注文API": write "注文API".'],
    ]);
  });

  it('does not find an alias of English words inside another word', () => {
    const terms = { rules: { vocabulary: { terms: [{ name: 'Member', aliases: ['User'] }] } } };
    expect(check(doc('# Username of the User', '', '## 登録User', '', '## Users'), terms)).toEqual([
      [0, 'vocabulary.alias', '"User" is an alias of "Member": write "Member".'],
      [2, 'vocabulary.alias', '"User" is an alias of "Member": write "Member".'],
    ]);
  });

  it('finds an alias that contains a whole name, and not one in a name written as a label', () => {
    const terms = { rules: { vocabulary: { terms: [{ name: '注文API', aliases: ['旧注文API'] }, { name: 'Stock System', aliases: ['Stock'] }] } } };
    const source = doc('```mermaid', 'sequenceDiagram', '  A->>B: Stock<br/>System', '  A->>B: Stock#32;  System', '  A->>B: Stock', '  A->>B: Stock<System', '```', '', '## 旧注文APIの廃止');
    expect(check(source, terms).filter(([, rule]) => rule === 'vocabulary.alias')).toEqual([
      [4, 'vocabulary.alias', '"Stock" is an alias of "Stock System": write "Stock System".'],
      // A `<` alone is not a line break.
      [5, 'vocabulary.alias', '"Stock" is an alias of "Stock System": write "Stock System".'],
      [8, 'vocabulary.alias', '"旧注文API" is an alias of "注文API": write "注文API".'],
    ]);
  });

  it('compares the names of the participants as labels, with whitespace normalized', () => {
    const terms = { rules: { vocabulary: { terms: [{ name: '注文　API', aliases: ['注文　サービス'] }] } } };
    const source = doc('```mermaid', 'sequenceDiagram', '  participant A as 注文　API', '  participant B as 注文　サービス', '```');
    expect(check(source, terms)).toEqual([
      [3, 'vocabulary.participant', 'Participant "注文 サービス" is an alias of "注文　API": name it "注文　API".'],
    ]);
  });

  it('puts the terms of the schemas together, with their severities', () => {
    const source = doc('---', 'type: design_doc', '---', '# 決済代行の処理');
    const data = {
      rules: { vocabulary: { terms: [{ name: '決済システム', aliases: ['決済代行'] }] } },
      schemas: [{ name: 'A', match: { type: 'design_doc' }, vocabulary: { terms: [{ name: '決済システム', aliases: ['PSP'] }] }, severity: { 'vocabulary.alias': 'info' } }],
    };
    expect(checkRules(md.parse(`${source}\n## PSP`, {}), config(data)).map(({ line, severity, rule }) => [line, severity, rule])).toEqual([
      [3, 'info', 'vocabulary.alias'],
      [4, 'info', 'vocabulary.alias'],
    ]);
  });

  it('reports the aliases that are names or of two terms as errors of the config', () => {
    const messages = check('', {
      rules: { vocabulary: { terms: [{ name: 'A', aliases: ['B', 'X'] }, { name: 'B', aliases: ['X', ''] }, { aliases: [] }] } },
    }).map(([, , message]) => message.replace(/^Rules config "\.mdddrc\.json": /, ''));
    expect(messages).toEqual([
      '"rules.vocabulary.terms[1].aliases" must be a list of nonempty strings.',
      '"rules.vocabulary.terms[2].name" is required.',
      'The alias "B" is the name of a term of the vocabulary.',
      'The alias "X" is given to two terms of the vocabulary: "A" and "B".',
    ]);
    // Schemas each with its own vocabulary, which may not apply to the same documents.
    expect(check('', { schemas: [
      { name: 'A', match: { phase: 'basic' }, vocabulary: { terms: [{ name: 'Inventory System', aliases: ['DB'] }] } },
      { name: 'B', match: { phase: 'detail' }, vocabulary: { terms: [{ name: 'Order DB', aliases: ['DB'] }] } },
    ] })).toEqual([]);
  });

  it('reports alias collisions between schemas only when both apply to the document', () => {
    const schemas = [
      { name: 'design', match: { type: 'design_doc' }, vocabulary: { terms: [{ name: 'Inventory', aliases: ['DB'] }] } },
      { name: 'orders', match: { product: 'orders' }, vocabulary: { terms: [{ name: 'Orders', aliases: ['DB', 'Inventory'] }] } },
    ];
    expect(check(doc('---', 'type: design_doc', 'product: orders', '---', '## DB'), { schemas })).toEqual([
      [0, 'config', 'Rules config ".mdddrc.json": The alias "DB" is given to two terms of the vocabulary: "Inventory" and "Orders".'],
      [0, 'config', 'Rules config ".mdddrc.json": The alias "Inventory" is the name of a term of the vocabulary.'],
    ]);
    expect(check(doc('---', 'type: design_doc', 'product: shipping', '---', '## DB'), { schemas })).toEqual([
      [4, 'vocabulary.alias', '"DB" is an alias of "Inventory": write "Inventory".'],
    ]);
  });
});

describe('trace rules', () => {
  const source = doc('---', 'type: design_doc', '---', '## A', '<!-- trace: change=新規 -->', '', '## B', '<!-- trace: change=変更 -->', '', '## C', '<!-- trace: req=R-1 -->');

  it('checks the values of change against each list given', () => {
    expect(check(source, { rules: { trace: { change: ['新規', '改修', '削除'] } } })).toEqual([[7, 'trace.change', 'The change "変更" is not one of 新規, 改修, 削除.']]);
    expect(check(source, { rules: { trace: { change: ['新規', '改修', '変更'] } }, schemas: [{ name: 'A', match: { type: 'design_doc' }, trace: { change: ['新規', '改修'] } }] })).toEqual([
      [7, 'trace.change', 'The change "変更" is not one of 新規, 改修.'],
    ]);
    expect(check(source, { rules: { trace: {} } })).toEqual([]);
    expect(check(source, { rules: { trace: { change: [] } } })).toEqual([[0, 'config', 'Rules config ".mdddrc.json": "rules.trace.change" must not be empty.']]);
  });
});

describe('error code rules', () => {
  const codes = { rules: { errorCodes: { pattern: 'E\\d{5}', table: { kind: 'エラーコード', column: 'コード' } } } };
  const breaks = { rules: { errorCodes: { pattern: 'E\\d{5}' } } };
  const sequence = (...lines: string[]): string => doc('```mermaid', 'sequenceDiagram', ...lines, '```');

  it('warns of a break without a code in its condition, its arrows or its notes', () => {
    const source = sequence(
      '  A->>B: 照会',
      '  break E10001 残高不足',
      '    B-->>A: 失敗',
      '  end',
      '  break 応答なし',
      '    B-->>A: E10002 タイムアウト',
      '  end',
      '  break 認証エラー',
      '    Note over A: E10003',
      '  end',
      '  break 想定外',
      '    B-->>A: エラー',
      '  end',
    );
    expect(check(source, breaks)).toEqual([[12, 'error-code.break', 'The break has no error code (matching E\\d{5}) in its condition, nor in a condition, an arrow or a note in it.']]);
  });

  it('counts the arrows of the blocks nested in a break, not those of a nested break', () => {
    const source = sequence(
      '  break 失敗',
      '    alt 一時的',
      '      opt 再試行',
      '        B-->>A: E10001 再試行',
      '      end',
      '    end',
      '  end',
      '  break 外側',
      '    break E10002 内側',
      '      B-->>A: E10003 内側の応答',
      '    end',
      '  end',
    );
    expect(check(source, breaks)).toEqual([[9, 'error-code.break', expect.stringContaining('The break has no error code')]]);
  });

  it('counts the conditions of the blocks nested in a break, not those in a nested break', () => {
    const source = sequence(
      '  break 失敗',
      '    alt 一時的',
      '      B-->>A: 再試行',
      '    else E10001 恒久的',
      '      B-->>A: 中止',
      '    end',
      '  end',
      '  break 外側',
      '    break 内側',
      '      opt E10002',
      '        B-->>A: 応答',
      '      end',
      '    end',
      '  end',
    );
    expect(check(source, breaks).map(([line]) => line)).toEqual([9]);
  });

  it('checks the breaks of every sequence diagram, with or without %% @link-headings', () => {
    const source = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  break 失敗', '    B-->>A: エラー', '  end', '```', '', '```mermaid', 'flowchart TD', '  A --> B', '```');
    expect(rulesOf(source, breaks)).toEqual(['error-code.break']);
  });

  const table = (...rows: string[]): string[] => ['<!-- table: kind=エラーコード -->', '| コード | 内容 |', '|---|---|', ...rows];

  it('warns of the codes not in the table and tells of those not used', () => {
    const source = doc(
      '# エラー',
      '',
      '残高が足りなければ E10001 を返す。E19999 は未定義。',
      '',
      '## E10002 の場合',
      '',
      ...table('| E10001 | 残高不足 |', '| E10002 | タイムアウト |', '| `E10003` | 認証エラー |'),
    );
    expect(checkRules(md.parse(source, {}), config(codes)).map(({ line, severity, rule, message }) => [line, severity, rule, message])).toEqual([
      [2, 'warning', 'error-code.undefined', 'The error code "E19999" is not in the tables of kind "エラーコード".'],
      [11, 'info', 'error-code.unused', 'The error code "E10003" is not used in the document.'],
    ]);
  });

  it('does not count the cells of the column of the codes as uses, but the other cells of the table', () => {
    const source = doc(...table('| E10001 | 残高不足 |', '| E10002 | E10001 の後に返す |'));
    expect(check(source, codes)).toEqual([[4, 'error-code.unused', 'The error code "E10002" is not used in the document.']]);
  });

  it('does not find a code as part of a longer text', () => {
    const source = doc('E100011 XE10001 E10001_ E10001a', '', ...table('| E10001 | 残高不足 |'));
    expect(rulesOf(source, codes)).toEqual(['error-code.unused']);
    expect(check(doc('(E10001)・「E10001」', '', ...table('| E10001 | 残高不足 |')), codes)).toEqual([]);
  });

  it('finds a code in a match refused for what is around it', () => {
    const prefixed = { rules: { errorCodes: { ...codes.rules.errorCodes, pattern: '(ERR-)?E\\d{5}' } } };
    expect(check(doc('XERR-E10001', '', ...table('| E10001 | 残高不足 |')), prefixed)).toEqual([]);
    expect(rulesOf(doc('XERR-E10001 E10002', '', ...table('| E10001 | 残高不足 |')), prefixed)).toEqual(['error-code.undefined']);
    // A pattern that cannot be put in a group is matched as it is, its matches filtered.
    const quoted = { rules: { errorCodes: { ...codes.rules.errorCodes, pattern: '\\QE10001' } } };
    expect(rulesOf(doc('XE10001 E10001', '', ...table('| E10001 | 残高不足 |')), quoted)).toEqual([]);
    expect(rulesOf(doc('XE10001', '', ...table('| E10001 | 残高不足 |')), quoted)).toEqual(['error-code.unused']);
    // A match it refuses does not hide one in it.
    const dashes = { rules: { errorCodes: { pattern: '\\Q--', table: { kind: 'エラーコード', column: 'コード' } } } };
    expect(check(doc('X---', '', ...table('| -- | 区切り |')), dashes)).toEqual([]);
  });

  it('does not count a code after a hash on the line of a block, a Mermaid comment', () => {
    const source = sequence('  break 失敗 # E10001', '    B-->>A: エラー', '  end', '  break E10002 # 理由', '    B-->>A: エラー', '  end');
    expect(check(source, breaks)).toEqual([[2, 'error-code.break', expect.stringContaining('The break has no error code')]]);
  });

  it('counts the codes of the diagrams and of the code blocks', () => {
    const source = doc(
      '```mermaid',
      'sequenceDiagram',
      '  break E10001',
      '    B-->>A: 失敗',
      '  end',
      '```',
      '',
      '```json',
      '{ "code": "E10002" }',
      '```',
      '',
      '    E10003',
      '',
      ...table('| E10001 | a |', '| E10002 | b |'),
    );
    expect(check(source, codes)).toEqual([[11, 'error-code.undefined', 'The error code "E10003" is not in the tables of kind "エラーコード".']]);
  });

  it('checks anchored patterns against the conditions, arrows and notes of sequence diagrams', () => {
    const source = doc(
      sequence(
        '  participant A as E10005',
        '  break E10001',
        '    A-->>B: 失敗',
        '  end',
        '  break 失敗',
        '    alt 一時的',
        '      B-->>A: E10002',
        '    else E10003',
        '      Note over A: E10004',
        '    end',
        '  end',
        '  A->>B: E19999',
      ),
      '',
      ...table('| E10001 | a |', '| E10002 | b |', '| E10003 | c |', '| E10004 | d |', '| E10005 | e |'),
    );
    const anchored = { rules: { errorCodes: { ...codes.rules.errorCodes, pattern: '^E\\d{5}$' } } };
    expect(check(source, anchored)).toEqual([[13, 'error-code.undefined', 'The error code "E19999" is not in the tables of kind "エラーコード".']]);
  });

  it('skips Mermaid comment lines while checking code blocks and other diagrams', () => {
    const source = doc(
      sequence('  A->>B: 確認', '  %% 旧コード E10001 E19999'),
      '',
      '```mermaid',
      'flowchart TD',
      '  %% 旧コード E19998',
      '  A[E10002] --> B',
      '```',
      '',
      '```text',
      '%% E10003',
      '```',
      '',
      ...table('| E10001 | a |', '| E10002 | b |', '| E10003 | c |'),
    );
    expect(check(source, codes)).toEqual([[19, 'error-code.unused', 'The error code "E10001" is not used in the document.']]);
  });

  it('excludes rect colors from code checks but counts the arrows inside a rect', () => {
    const source = doc(
      sequence(
        '  break 残高不足; rect #E10001',
        '    B-->>A: 失敗',
        '  end; end',
        '  break 中止',
        '    rect #E19999',
        '      B-->>A: E10002',
        '    end',
        '  end',
      ),
      '',
      ...table('| E10001 | a |', '| E10002 | b |'),
    );
    expect(check(source, codes)).toEqual([
      [2, 'error-code.break', expect.stringContaining('The break has no error code')],
      [15, 'error-code.unused', 'The error code "E10001" is not used in the document.'],
    ]);
  });

  it('checks only the breaks of a document without a table of the kind', () => {
    const source = doc('E19999 を返す。', '', sequence('  break 失敗', '  end'));
    expect(rulesOf(source, codes)).toEqual(['error-code.break']);
  });

  it('knows the kind of the error code tables, and warns of one without the column of the codes', () => {
    const data = { rules: { ...codes.rules, tables: { 電文: { requiredColumns: ['項目名'] } } } };
    expect(check(doc('E10001', '', ...table('| E10001 | a |')), data)).toEqual([]);
    expect(check(doc('<!-- table: kind=エラーコード -->', '| 番号 | 内容 |', '|---|---|', '| E10001 | a |'), data)).toEqual([
      [1, 'table.column', 'The table of kind "エラーコード" has no column "コード".'],
      // The table is there, without any code in it.
      [3, 'error-code.undefined', 'The error code "E10001" is not in the tables of kind "エラーコード".'],
    ]);
  });

  it('takes the pattern and the table of the last rules that give them, with their severities', () => {
    const source = doc('---', 'type: design_doc', '---', 'X-1 と E10001', '', '<!-- table: kind=codes -->', '| Code |', '|---|', '| X-1 |', '| X-2 |');
    const data = {
      rules: { errorCodes: { pattern: 'E\\d{5}', table: { kind: 'codes', column: 'Code' } } },
      schemas: [{ name: 'A', match: { type: 'design_doc' }, errorCodes: { pattern: 'X-\\d' }, severity: { 'error-code.unused': 'warning' } }],
    };
    expect(checkRules(md.parse(source, {}), config(data)).map(({ line, severity, rule }) => [line, severity, rule])).toEqual([[9, 'warning', 'error-code.unused']]);
    expect(check(source, { ...data, schemas: [{ ...data.schemas[0], severity: { 'error-code.unused': 'off' } }] })).toEqual([]);
  });

  it('reports the errors of its config', () => {
    const messages = (errorCodes: object): string[] => check('', { rules: { errorCodes } }).map(([, , message]) => message.replace(/^Rules config "\.mdddrc\.json": /, ''));
    expect(messages({ table: { kind: 'エラーコード' } })).toEqual(['"rules.errorCodes.pattern" is required.', '"rules.errorCodes.table.column" is required.']);
    expect(messages({ pattern: '\\d*' })).toEqual(['"rules.errorCodes.pattern" must not match an empty text.']);
    expect(messages({ pattern: 'E(?=1)', extra: 1 })).toEqual(['Unknown key "rules.errorCodes.extra".', expect.stringContaining('"rules.errorCodes.pattern" is not a valid regular expression')]);
  });
});

describe('several schemas', () => {
  const source = doc('---', 'type: design_doc', 'status: draft', '---', '## A', '', 'TODO later, FIXME now');

  it('requires the keys of all of them, and checks all the conditions of the same key', () => {
    expect(
      check(source, {
        rules: { frontMatter: { required: ['title'], properties: { status: { enum: ['draft', 'review'] } } } },
        schemas: [{ name: 'Design', match: { type: 'design_doc' }, frontMatter: { required: ['title', 'version'], properties: { status: { pattern: '^r' } } } }],
      }),
    ).toEqual([
      [0, 'front-matter.required', 'Write "title" in the front matter.'],
      [0, 'front-matter.required', 'Write "version" in the front matter.'],
      [2, 'front-matter.value', '"status" in the front matter is "draft", which does not match ^r.'],
    ]);
  });

  it('replaces a pattern by a later one of the same id, and takes the last severity of a rule', () => {
    const rules = {
      rules: {
        patterns: [{ id: 'todo', pattern: 'TODO' }, { id: 'fixme', pattern: 'FIXME', severity: 'info' }],
        severity: { 'front-matter.required': 'info' },
      },
      schemas: [
        {
          name: 'Design',
          match: { type: 'design_doc' },
          frontMatter: { required: ['title'] },
          patterns: [{ id: 'todo', pattern: 'later', message: 'Do it now.' }],
          severity: { 'front-matter.required': 'warning', 'pattern:fixme': 'off' },
        },
      ],
    };
    expect(checkRules(md.parse(source, {}), config(rules))).toEqual([
      { line: 0, rule: 'front-matter.required', severity: 'warning', message: 'Write "title" in the front matter.' },
      { line: 6, rule: 'pattern:todo', severity: 'warning', message: 'Do it now.' },
    ]);
    // A pattern replaced without a severity of its own is a warning again, unless a table gives it one.
    const replaced = config({
      rules: { patterns: [{ id: 'todo', pattern: 'TODO', severity: 'off' }, { id: 'fixme', pattern: 'FIXME' }], severity: { 'pattern:fixme': 'info' } },
      schemas: [{ name: 'Design', match: { type: 'design_doc' }, patterns: [{ id: 'todo', pattern: 'later' }, { id: 'fixme', pattern: 'now' }] }],
    });
    expect(checkRules(md.parse(source, {}), replaced).map(({ rule, severity }) => [rule, severity])).toEqual([
      ['pattern:todo', 'warning'],
      ['pattern:fixme', 'info'],
    ]);
    rules.schemas[0].severity = { 'front-matter.required': 'off', 'pattern:fixme': 'info' };
    expect(checkRules(md.parse(source, {}), config(rules)).map(({ rule, severity }) => [rule, severity])).toEqual([
      ['pattern:fixme', 'info'],
      ['pattern:todo', 'warning'],
    ]);
  });

  it('restores the latest severity by rule ID after replacing a pattern with its own severity', () => {
    const data = {
      rules: { severity: { 'pattern:todo': 'off', 'pattern:fixme': 'off' } },
      schemas: [
        { name: 'First', severity: { 'pattern:fixme': 'info' } },
        { name: 'Second', patterns: [{ id: 'todo', pattern: 'TODO', severity: 'info' }, { id: 'fixme', pattern: 'FIXME', severity: 'warning' }] },
        { name: 'Third', patterns: [{ id: 'todo', pattern: 'later' }, { id: 'fixme', pattern: 'now' }] },
      ],
    };
    expect(checkRules(md.parse(source, {}), config(data))).toEqual([
      { line: 6, rule: 'pattern:fixme', severity: 'info', message: '"now" matches the pattern "fixme".' },
    ]);
  });
});

describe('the rules in the diagnostics and the preview', () => {
  const rules = config({ rules: { frontMatter: { required: ['title'] }, patterns: [{ id: 'todo', pattern: 'TODO', severity: 'info' }] } });
  const source = doc('# A', '', 'TODO');

  it('adds them to the issues with their rule IDs, translated', () => {
    expect(issuesOf(md.parse(source, {}), translatorFor(ja), rules)).toEqual([
      { line: 0, severity: 'warning', rule: 'front-matter.required', message: 'front matter に "title" を書いてください。' },
      { line: 2, severity: 'info', rule: 'pattern:todo', message: '"TODO" がパターン "todo" に一致します。' },
    ]);
  });

  it('shows their warnings in the preview, also with the differences of a revision, but not in an exported page', () => {
    expect(renderDocument(md, source, { rules })).toContain('⚠ Line 1: Write &quot;title&quot; in the front matter. [front-matter.required]');
    expect(renderDocument(md, source, { rules })).not.toContain('TODO&quot;');
    expect(renderDiff(md, '# B', source, { rules }).html).toContain('[front-matter.required]');
    // The blocks of the revision put among the tokens do not hide the front matter nor the table options.
    const document = doc('---', 'title: New', '---', '<!-- table: kind=message -->', '| Item |', '|---|', '| x |');
    const before = doc('---', 'title: Old', '---', '| Item |', '|---|', '| x |');
    const tableRules = config({ rules: { frontMatter: { required: ['title'] }, tables: { message: { requiredColumns: ['Item', 'Type'] } } } });
    const html = renderDiff(md, before, document, { rules: tableRules }).html;
    expect(html).not.toContain('[front-matter.required]');
    expect(html).toContain('The table of kind &quot;message&quot; has no column &quot;Type&quot;. [table.column]');
    expect(renderDocument(md, source, { rules, forExport: true })).not.toContain('seqnotes-warnings');
  });
});
