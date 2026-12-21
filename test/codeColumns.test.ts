import { describe, expect, it } from 'vitest';
import { alignCodeColumns, boxBorderProblems, isWideChar } from '../src/markdown/codeColumns';
import { collectIssues } from '../src/authoring/issues';
import { quickFixes, quickFixesByLine } from '../src/authoring/authoring';
import { createMarkdown, renderDocument } from '../src/markdown/render';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');

describe('code columns', () => {
  const cols = (n: number, text: string): string => `<span class="seqnotes-cols" style="--seqnotes-cols:${n}">${text}</span>`;
  const box = (text: string): string => Array.from(text, (c) => `<span class="seqnotes-box">${c}</span>`).join('');

  it('tells the wide characters', () => {
    expect(['あ', 'ア', '漢', '、', '・', 'Ａ', '가', '😀', '✅', '🈁', '𠮷'].every((c) => isWideChar(c))).toBe(true);
    expect(['a', 'ｱ', '─', '│', '…', '◆', '·', 'é', '☑', '⟳'].some((c) => isWideChar(c))).toBe(false);
  });

  it('leaves the code without a wide or a box-drawing character as it is', () => {
    expect(alignCodeColumns('+--+\n| é|\n')).toBe('+--+\n| é|\n');
  });

  it('lays each word with a non-ASCII character, and each box-drawing character, on its columns', () => {
    expect(alignCodeColumns('│ 本文 …│')).toBe(`${box('│')} ${cols(4, '本文')} ${cols(1, '…')}${box('│')}`);
    expect(alignCodeColumns('MCP Apps でチケット・ボードを… 1,200本 ├──┤')).toBe(
      `MCP Apps ${cols(21, 'でチケット・ボードを…')} ${cols(7, '1,200本')} ${box('├──┤')}`,
    );
    // Without a wide character, in a Japanese font.
    expect(alignCodeColumns('┌─┐ é')).toBe(`${box('┌─┐')} ${cols(1, 'é')}`);
    // The ideographic space is wide: in a word.
    expect(alignCodeColumns('本\u3000文')).toBe(cols(6, '本\u3000文'));
  });

  it('keeps the tags, entities and the characters that combine', () => {
    expect(alignCodeColumns('<code class="language-日本語">&lt;か\u3099&gt;</code>')).toBe(
      `<code class="language-日本語">${cols(4, '&lt;か\u3099&gt;')}</code>`,
    );
    expect(alignCodeColumns('e\u0301 👍🏻 😀\u200d🔥 𠮷')).toBe(`${cols(1, 'e\u0301')} ${cols(4, '👍🏻')} ${cols(4, '😀\u200d🔥')} ${cols(2, '𠮷')}`);
  });

  it('scans a long ASCII word only once in a block with wide characters', () => {
    const ascii = 'A'.repeat(100_000);
    const start = performance.now();
    expect(alignCodeColumns(`${ascii}\n本文\n`)).toBe(`${ascii}\n${cols(4, '本文')}\n`);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it('lays the characters of the code blocks on columns', () => {
    expect(renderDocument(md, doc('```text', '│ 本 │', '```'))).toContain(
      `<code data-line="0" class="language-text">${box('│')} ${cols(2, '本')} ${box('│')}\n</code>`,
    );
    expect(renderDocument(md, doc('    │ 本 │'))).toContain(`${cols(2, '本')} ${box('│')}`);
    expect(renderDocument(md, doc('```js', "const s = '本文'; // 注", '```'))).toContain(`<span class="hljs-string">${cols(6, '&#x27;本文&#x27;')}</span>`);
  });

  it('leaves the other blocks as they are', () => {
    expect(renderDocument(md, doc('```text', '| é |', '```'))).toContain('<code data-line="0" class="language-text">| é |\n</code>');
    expect(renderDocument(md, doc('```mermaid', 'flowchart LR', '  A[本] --> B["┌┐"]', '```'))).not.toMatch(/seqnotes-(cols|box)/);
    expect(renderDocument(md, doc('本 `本` …'))).not.toContain('seqnotes-cols');
  });
});

describe('boxBorderProblems', () => {
  it('finds nothing in a box that lines up', () => {
    expect(boxBorderProblems(doc('┌────────┐', '│ 本文 … │', '├────────┤', '│ abc    │', '└────────┘'))).toEqual([]);
  });

  it('finds the lines whose right border is not at the column of the top, with a fix', () => {
    expect(boxBorderProblems(doc('┌────────┐', '│ 本文  │', '│ 本文   │  ', '│ ab      │', '└─────────┘'))).toEqual([
      { line: 1, column: 9, expected: 10, fix: { at: 6, remove: 0, insert: ' ' } },
      { line: 3, column: 11, expected: 10, fix: { at: 9, remove: 1, insert: '' } },
      { line: 4, column: 11, expected: 10, fix: { at: 9, remove: 1, insert: '' } },
    ]);
  });

  it('has no fix without a filler to remove', () => {
    expect(boxBorderProblems(doc('┌──────┐', '│ 本文の│', '└──────┘'))).toEqual([{ line: 1, column: 9, expected: 8 }]);
    expect(boxBorderProblems(doc('┌──────┐', '│ 長い文 │', '└──────┘'))).toEqual([{ line: 1, column: 10, expected: 8 }]);
  });

  it('takes the border nearest to the column of the box, right of its left border', () => {
    expect(boxBorderProblems(doc('┌──────┐', '│ ab    │ ┌──┐', '│ ab   │ └──┘', '└──────┘'))).toEqual([
      { line: 1, column: 9, expected: 8, fix: { at: 7, remove: 1, insert: '' } },
    ]);
    // Too far from it, or at the left border: not taken as its right border.
    expect(boxBorderProblems(doc('┌──────┐', '│ 長い文字列 │', '│ a', '└──────┘'))).toEqual([]);
    expect(boxBorderProblems(doc('┌──┐', '│ a', '└──┘'))).toEqual([]);
  });

  it('starts a new box after a bottom border too far from its expected column', () => {
    const malformed = ['┌──────┐', '│ a    │', '└────────────┘'];
    const aligned = ['┌────────┐', '│ b      │', '└────────┘'];
    expect(boxBorderProblems(doc(...malformed, '', ...aligned))).toEqual([]);
    expect(boxBorderProblems(doc(...malformed, ...aligned))).toEqual([]);
    expect(boxBorderProblems(doc(...malformed, '┌────────┐', '│ b     │', '└────────┘'))).toEqual([
      { line: 4, column: 9, expected: 10, fix: { at: 8, remove: 0, insert: ' ' } },
    ]);
  });

  it('checks only the lines in a box with a border near its right border', () => {
    const code = doc(
      '│ before │',
      '┌────┐',
      '│ ab │ ← note',
      '│ abc',
      '│ a\t│',
      '└────┘ ──┐',
      '         │',
      '┌──┐ ┌──────┐',
      '│  │ │ 本文 │',
      '└──┘ │      │',
      '     └──────┘',
      '┌──────┐',
      '│ a    │ ┌──┐',
      '│ b    │ └──┘',
      '└──────┘',
      'x ─┐',
      '   └─┐',
      '├── src',
      '└── test',
    );
    expect(boxBorderProblems(code)).toEqual([]);
  });
});

describe('right borders of the code blocks', () => {
  const box = doc('# Screen', '', '- Item', '', '  ```text', '  ┌──────┐', '  │ 本文 │', '  │ 本文   │', '  │ 本  │', '  └──────┘', '  ```');

  it('warns of them in the diagnostics and the preview', () => {
    const issues = collectIssues(md, box);
    expect(issues.map((i) => [i.line, i.severity])).toEqual([[7, 'warning'], [8, 'warning']]);
    expect(issues[0].message).toBe(
      'The right border of this line is at column 10, not at column 8 as at the top of the box. A wide character (such as Japanese) takes two columns, and the others one.',
    );
    expect(renderDocument(md, box)).toContain('The right border of this line is at column 7');
    expect(renderDocument(md, box, { forExport: true })).not.toContain('The right border');
    expect(collectIssues(md, doc('```mermaid', 'flowchart LR', '  A["┌──┐"]', '  B["│ x │"]', '```'))).toEqual([]);
  });

  it('fixes one line or all those of the block', () => {
    const fixes = quickFixes(md, box, 7);
    expect(fixes.map((f) => f.title)).toEqual(['Align the right border at column 8', 'Align all the right borders of the code block']);
    expect(fixes[0].edit).toEqual({ start: { line: 7, character: 7 }, end: { line: 7, character: 9 }, text: '' });
    expect(fixes[1].otherEdits).toEqual([{ start: { line: 8, character: 7 }, end: { line: 8, character: 7 }, text: ' ' }]);
    expect(fixes[1].fixedLines).toEqual([8]);
    // Asked for several lines (a range), the fix of the block goes with the first one only.
    const byLine = quickFixesByLine(md, box, [7, 8]);
    expect(byLine.get(7)?.length).toBe(2);
    expect(byLine.get(8)?.map((f) => f.title)).toEqual(['Align the right border at column 8']);
  });

  it('says how many lines the fix of the block aligns when some cannot be fixed', () => {
    const partial = doc('```text', '┌──────┐', '│ 本文   │', '│ 本  │', '│ 本文本 │', '└──────┘', '```');
    expect(collectIssues(md, partial).map((i) => i.line)).toEqual([2, 3, 4]);
    const fixes = quickFixes(md, partial, 2);
    expect(fixes.map((f) => f.title)).toEqual(['Align the right border at column 8', 'Align the right borders of 2 of the 3 misaligned lines of the code block']);
    expect(fixes[1].fixedLines).toEqual([3]);
    expect(quickFixes(md, partial, 4)).toEqual([]);
  });
});
