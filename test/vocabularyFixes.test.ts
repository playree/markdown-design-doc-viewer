import { describe, expect, it } from 'vitest';
import type { QuickFix, TextEdit } from '../src/authoring/authoring';
import { collectIssues } from '../src/authoring/issues';
import { vocabularyFixesByLine } from '../src/authoring/vocabularyFixes';
import { createMarkdown } from '../src/markdown/render';
import type { WireframeFiles } from '../src/markdown/wireframe';
import { parseRulesConfig } from '../src/rules/config';

const md = createMarkdown();
const doc = (...lines: string[]): string => lines.join('\n');
const rules = parseRulesConfig(
  {
    rules: {
      vocabulary: {
        terms: [
          { name: '注文API', aliases: ['注文サービス'] },
          { name: '在庫システム', aliases: ['在庫サーバ', '在庫'] },
        ],
      },
    },
  },
  '.mdddrc.json',
);

/** Applies edits that do not overlap, each of them within a line. */
function applyAll(source: string, edits: TextEdit[]): string {
  const lines = source.split('\n');
  for (const edit of [...edits].sort((a, b) => b.start.line - a.start.line || b.start.character - a.start.character)) {
    const line = lines[edit.start.line];
    lines[edit.start.line] = line.slice(0, edit.start.character) + edit.text + line.slice(edit.end.character);
  }
  return lines.join('\n');
}

const fixesAt = (source: string, line: number): QuickFix[] => vocabularyFixesByLine(md, source, [line], rules).get(line) ?? [];
const applyFix = (source: string, fix: QuickFix): string => applyAll(source, [fix.edit, ...(fix.otherEdits ?? [])]);
/** The problems of the links and of the vocabulary of a document. */
const problems = (source: string): string[] => collectIssues(md, source, undefined, undefined, rules).map((issue) => `${issue.line}: ${issue.rule ?? ''} ${issue.message}`);

// Line numbers:      0              1                     2                  3                           4                     5
const linked = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  participant A as 注文API', '  participant B as 在庫システム', '  A->>B: 在庫サーバに照会',
  // 6                         7                   8                         9      10  11
  '  %% @ref 在庫サーバに照会', '  B-->>A: 照会結果', '  A->>B: 在庫サーバに照会', '```', '', '## 在庫サーバに照会',
  // 12  13                                      14  15
  '', '[照会の詳細](#在庫サーバに照会)', '', '## 照会結果');

describe('vocabularyFixesByLine', () => {
  it('replaces the alias of an arrow with its heading, the other arrows and the @ref linked to it, and the fragment links', () => {
    const [fix] = fixesAt(linked, 5);
    expect(fix.title).toBe('Replace "在庫サーバ" with "在庫システム"');
    expect(fix.edit).toEqual({ start: { line: 5, character: 9 }, end: { line: 5, character: 14 }, text: '在庫システム' });
    expect(fix.fixedLines).toEqual([6, 8, 11]);
    const fixed = applyFix(linked, fix);
    expect(fixed.split('\n').filter((_, i) => [5, 6, 8, 11, 13].includes(i))).toEqual([
      '  A->>B: 在庫システムに照会',
      '  %% @ref 在庫システムに照会',
      '  A->>B: 在庫システムに照会',
      '## 在庫システムに照会',
      '[照会の詳細](#在庫システムに照会)',
    ]);
    // Linked as before (the heading of the return is linked by the @ref), without any alias left.
    const unlinked = '15:  No arrow in the sequence diagram is linked to heading "照会結果".';
    expect(problems(fixed)).toEqual([unlinked]);
    expect(problems(linked).filter((p) => p !== unlinked)).toHaveLength(3);
  });

  it('gives the same fix from the heading', () => {
    const [fix] = fixesAt(linked, 11);
    expect(fix.edit.start.line).toBe(11);
    expect(applyFix(linked, fix)).toBe(applyFix(linked, fixesAt(linked, 5)[0]));
  });

  it('replaces only the label of an arrow linked by @ref, and only the alias of the fix', () => {
    const source = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  %% @ref 照会', '  A->>B: 在庫サーバの注文サービス', '```', '', '## 照会');
    const fixes = fixesAt(source, 4);
    expect(fixes.map((fix) => fix.title)).toEqual(['Replace "在庫サーバ" with "在庫システム"', 'Replace "注文サービス" with "注文API"']);
    expect(fixes[0].otherEdits).toBeUndefined();
    expect(applyFix(source, fixes[0]).split('\n')[4]).toBe('  A->>B: 在庫システムの注文サービス');
  });

  it('replaces only the text of an arrow or a heading that is not linked', () => {
    const source = doc('```mermaid', 'sequenceDiagram', '  A->>B: 在庫に照会', '```', '', '# 在庫の画面');
    expect(applyFix(source, fixesAt(source, 2)[0])).toBe(doc('```mermaid', 'sequenceDiagram', '  A->>B: 在庫システムに照会', '```', '', '# 在庫の画面'));
    expect(applyFix(source, fixesAt(source, 5)[0])).toBe(doc('```mermaid', 'sequenceDiagram', '  A->>B: 在庫に照会', '```', '', '# 在庫システムの画面'));
  });

  it('rewrites the fragment links to a heading that is not linked to an arrow', () => {
    const source = doc('# 在庫の画面', '', '[画面](#在庫の画面)');
    expect(applyFix(source, fixesAt(source, 0)[0])).toBe(doc('# 在庫システムの画面', '', '[画面](#在庫システムの画面)'));
  });

  it('replaces visible heading text without changing links, reference labels or HTML attributes', () => {
    const source = doc(
      '## [在庫](docs/在庫.md "在庫") [在庫][在庫] <span title="在庫">在庫</span>',
      '',
      '[在庫]: docs/在庫.md',
    );
    expect(applyFix(source, fixesAt(source, 0)[0])).toBe(doc(
      '## [在庫システム](docs/在庫.md "在庫") [在庫システム][在庫] <span title="在庫">在庫システム</span>',
      '',
      '[在庫]: docs/在庫.md',
    ));
  });

  it('keeps a working fragment destination inside an edited heading', () => {
    const source = doc('## [在庫](#在庫)', '', '## 在庫');
    expect(applyFix(source, fixesAt(source, 0)[0])).toBe(doc('## [在庫システム](#在庫)', '', '## 在庫'));
    // Rewriting the destination in the other heading would change that heading's own slug too.
    expect(fixesAt(source, 2)).toEqual([]);
  });

  it('finds the labels in quotes and lists, and the headings after their markers', () => {
    const source = doc('> ```mermaid', '> sequenceDiagram', '> A->>B: 在庫を照会', '> ```', '', '- ## 在庫の一覧');
    expect(applyFix(source, fixesAt(source, 2)[0]).split('\n')[2]).toBe('> A->>B: 在庫システムを照会');
    expect(applyFix(source, fixesAt(source, 5)[0]).split('\n')[5]).toBe('- ## 在庫システムの一覧');
  });

  it('is not offered when the links would change', () => {
    // The heading replaced would have the text of another heading, to which the arrow would then be linked.
    const taken = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  A->>B: 在庫サーバに照会', '  A->>B: 在庫システムに照会', '```', '', '## 在庫サーバに照会', '', '## 在庫システムに照会');
    expect(fixesAt(taken, 3)).toEqual([]);
    expect(fixesAt(taken, 7)).toEqual([]);
    // A node of a flowchart of the same group is linked to the heading by its label, which is not replaced.
    const node = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', '  A->>B: 在庫に照会', '```',
      '```mermaid', '%% @link-headings', 'flowchart TD', '  Q[在庫に照会]', '```', '', '## 在庫に照会',
    );
    expect(fixesAt(node, 3)).toEqual([]);
  });

  it('rewrites an explicit flowchart ref while retaining the node label', () => {
    const source = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', '  A->>B: 在庫に照会', '```',
      '```mermaid', '%% @link-headings', 'flowchart TD', '  %% @ref 在庫に照会', '  Q[在庫に照会]', '```', '', '## 在庫に照会',
    );
    const fixed = applyFix(source, fixesAt(source, 3)[0]);
    expect(fixed.split('\n').filter((_, i) => [3, 8, 9, 12].includes(i))).toEqual([
      '  A->>B: 在庫システムに照会', '  %% @ref 在庫システムに照会', '  Q[在庫に照会]', '## 在庫システムに照会',
    ]);
  });

  it('keeps wireframe links when renaming a heading, or withholds the fix when its data-ref would break', () => {
    const source = doc('<!-- wireframe: link-headings -->', '![Screen](screen.html)', '', '## 1. 在庫に照会');
    const files: WireframeFiles = { 'screen.html': { html: '<button data-item="1" data-ref="在庫に照会">Go</button>', stylesheets: {} } };
    expect(vocabularyFixesByLine(md, source, [3], rules, undefined, files).size).toBe(0);

    const numbered: WireframeFiles = { 'screen.html': { html: '<button data-item="1">Go</button>', stylesheets: {} } };
    const [fix] = vocabularyFixesByLine(md, source, [3], rules, undefined, numbered).get(3) ?? [];
    expect(applyFix(source, fix)).toBe(source.replace('在庫', '在庫システム'));
  });

  it('is not offered when the alias is not plain text in the heading', () => {
    const source = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  A->>B: 在庫サーバに照会', '```', '', '## **在庫**サーバに照会');
    expect(fixesAt(source, 3)).toEqual([]);
  });

  it('replaces an alias that contains a name, and not a name written as a label', () => {
    const terms = parseRulesConfig({ rules: { vocabulary: { terms: [{ name: '注文API', aliases: ['旧注文API'] }, { name: 'Stock System', aliases: ['Stock'] }] } } }, '.mdddrc.json');
    const source = doc('```mermaid', 'sequenceDiagram', '  A->>B: Stock<br/>System', '```', '', '## 旧注文APIの廃止');
    const [fix] = vocabularyFixesByLine(md, source, [5], terms).get(5) ?? [];
    expect(applyFix(source, fix).split('\n')[5]).toBe('## 注文APIの廃止');
    expect(vocabularyFixesByLine(md, source, [2], terms).size).toBe(0);
  });

  it('gives nothing without a vocabulary', () => {
    expect(vocabularyFixesByLine(md, linked, [5], undefined).size).toBe(0);
    expect(vocabularyFixesByLine(md, linked, [5], parseRulesConfig({}, '.mdddrc.json')).size).toBe(0);
  });

  it('does not offer a replacement for a conflict between matching schemas', () => {
    const source = doc('---', 'type: design_doc', 'product: orders', '---', '## 在庫');
    const config = parseRulesConfig({ schemas: [
      { name: 'design', match: { type: 'design_doc' }, vocabulary: { terms: [{ name: '在庫システム', aliases: ['在庫'] }] } },
      { name: 'orders', match: { product: 'orders' }, vocabulary: { terms: [{ name: '倉庫', aliases: ['在庫'] }] } },
    ] }, '.mdddrc.json');
    expect(vocabularyFixesByLine(md, source, [4], config).size).toBe(0);
  });
});
