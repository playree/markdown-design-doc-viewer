import { describe, expect, it, vi } from 'vitest';
import { detailMarkerCompletions, gotoCandidates, linkableDiagramAt, prepareQuickFixes, quickFixes, quickFixesByLine, refCandidates, type TextEdit } from '../src/authoring/authoring';
import { collectIssues } from '../src/authoring/issues';
import { createMarkdown } from '../src/markdown/render';
import { fragmentName, headingForFragment } from '../src/shared/slug';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');

function apply(source: string, edit: TextEdit): string {
  const lines = source.split('\n');
  const offset = (p: TextEdit['start']): number => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
  return source.slice(0, offset(edit.start)) + edit.text + source.slice(offset(edit.end));
}

/** Applies edits that do not overlap, from the last one. */
function applyAll(source: string, edits: TextEdit[]): string {
  const position = (e: TextEdit): number => e.start.line * 1e6 + e.start.character;
  return [...edits].sort((a, b) => position(b) - position(a)).reduce(apply, source);
}

// Line numbers:          0             1                 2                  3                   4                  5                    6                  7
const base = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    A->>B: 二', '    %% @ref ない', '    A->>B: 三', '```',
  // 8   9       10  11      12  13
  '', '## 一', '', '本文', '', '## 予備');

describe('linkableDiagramAt', () => {
  it('gives the kind on the content lines of the diagrams that can be linked only', () => {
    expect([0, 1, 3, 6, 7, 9].map((line) => linkableDiagramAt(md, base, line))).toEqual([undefined, 'sequence', 'sequence', 'sequence', undefined, undefined]);
    expect(linkableDiagramAt(md, doc('```mermaid', 'flowchart LR', '  A --> B', '```'), 2)).toBe('flowchart');
    expect(linkableDiagramAt(md, doc('```mermaid', 'erDiagram', '  A ||--o{ B : has', '```'), 2)).toBe('er');
    expect(linkableDiagramAt(md, doc('```mermaid', 'stateDiagram-v2', '  A --> B', '```'), 2)).toBe('state');
    expect(linkableDiagramAt(md, doc('```mermaid', 'pie', '  "A": 1', '```'), 2)).toBeUndefined();
  });
});

describe('refCandidates', () => {
  it('lists the overview headings, unlinked first', () => {
    expect(refCandidates(md, base, 5)).toEqual({
      kind: 'sequence',
      candidates: [
        { text: '予備', linked: false },
        { text: '一', linked: true },
      ],
    });
  });

  it('is undefined outside a paired diagram', () => {
    expect(refCandidates(md, base, 9)).toBeUndefined();
    expect(refCandidates(md, doc('```mermaid', 'sequenceDiagram', '    A->>B: 一', '```', '## 一'), 2)).toBeUndefined();
  });
});

describe('quickFixes', () => {
  it('links an unlinked arrow with a new @ref above it, keeping the indent', () => {
    const fixes = quickFixes(md, base, 4);
    expect(fixes.map((f) => f.title)).toEqual(['Link to heading "予備" with @ref', 'Add heading "二" to the overview']);
    const fixed = apply(base, fixes[0].edit);
    expect(fixed.split('\n').slice(4, 6)).toEqual(['    %% @ref 予備', '    A->>B: 二']);
    expect(collectIssues(md, fixed).map((i) => i.line)).not.toContain(5);
  });

  it('adds the heading after the steps of the earlier arrows', () => {
    const fixed = apply(base, quickFixes(md, base, 4)[1].edit);
    expect(fixed.split('\n').slice(11, 16)).toEqual(['本文', '', '## 二', '', '## 予備']);
    expect(collectIssues(md, fixed).some((i) => i.message.includes('"二"'))).toBe(false);
  });

  it('rewrites a @ref to a missing heading, or adds that heading', () => {
    const fixes = quickFixes(md, base, 5);
    expect(fixes.map((f) => f.title)).toEqual(['Change @ref to heading "予備"', 'Add heading "ない" to the overview']);
    expect(apply(base, fixes[0].edit).split('\n')[5]).toBe('    %% @ref 予備');
    // The same fixes on the arrow line.
    expect(quickFixes(md, base, 6)).toEqual(fixes);
  });

  it('offers one set of fixes for a pair, rewriting the directive and placing a new heading at the call', () => {
    const src = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', '  %%  @ref-pair Missing',
      'A->>B: Call', 'B->>C: Other', 'B-->>A: Return', '```', '', '## Other', '', '## Spare',
    );
    const fixes = quickFixes(md, src, 3);
    expect(fixes).toHaveLength(2);
    expect(quickFixes(md, src, 4)).toEqual(fixes);
    expect(quickFixes(md, src, 6)).toEqual(fixes);
    expect(apply(src, fixes[0].edit).split('\n')[3]).toBe('  %%  @ref-pair Spare');
    expect(apply(src, fixes[1].edit).split('\n').slice(9, 12)).toEqual(['## Missing', '', '## Other']);
    const headingFixes = quickFixes(md, src, 11);
    expect(headingFixes).toHaveLength(1);
    expect(headingFixes[0].edit).toEqual(fixes[0].edit);
    expect(refCandidates(md, src, 3)?.candidates).toEqual([{ text: 'Spare', linked: false }, { text: 'Other', linked: true }]);
  });

  it('links an unlinked arrow to a heading without an arrow', () => {
    const fixes = quickFixes(md, base, 13);
    expect(fixes.map((f) => f.title)).toEqual(['Link arrow "二" to this heading with @ref', 'Link arrow "三" to this heading with @ref']);
    expect(apply(base, fixes[0].edit).split('\n').slice(4, 6)).toEqual(['    %% @ref 予備', '    A->>B: 二']);
    // An arrow with a @ref gets it rewritten.
    expect(apply(base, fixes[1].edit).split('\n')[5]).toBe('    %% @ref 予備');
  });

  it('adds a heading at the end of the overview: before the end marker, a parent heading or at the end', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    A->>B: 二', '```', '', '### 一', '本文');
    expect(apply(src, quickFixes(md, src, 4)[0].edit)).toBe(src + '\n\n### 二\n');
    expect(apply(src + '\n', quickFixes(md, src + '\n', 4)[0].edit)).toBe(src + '\n\n### 二\n');

    const marker = doc(src, '<!-- link-headings:end -->', '', '## 次');
    expect(apply(marker, quickFixes(md, marker, 4)[0].edit)).toBe(doc(src, '', '### 二', '', '<!-- link-headings:end -->', '', '## 次'));

    // Above the footnote definitions at the end, which are gathered at the end of the preview.
    const footnotes = doc(src + '[^1]', '', '[^1]: 注釈');
    expect(apply(footnotes, quickFixes(md, footnotes, 4)[0].edit)).toBe(doc(src + '[^1]', '', '### 二', '', '[^1]: 注釈'));

    const parent = doc(src, '', '## 次の章');
    expect(apply(parent, quickFixes(md, parent, 4)[0].edit)).toBe(doc(src, '', '### 二', '', '## 次の章'));
  });

  it('adds the heading of the first arrow before the first step', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    A->>B: 二', '```', '', '## 概要', '', '### 二');
    expect(apply(src, quickFixes(md, src, 3)[0].edit)).toBe(doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    A->>B: 二', '```', '', '## 概要', '', '### 一', '', '### 二'));
  });

  it('does not offer a @ref to a heading with the text of an earlier one, which @ref cannot tell apart', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    A->>B: 二', '```', '', '## 一', '### 確認', '## 三', '### 確認');
    // `### 確認` are below the step level; the unlinked step is `三`.
    expect(quickFixes(md, src, 4).map((f) => f.title)).toEqual(['Link to heading "三" with @ref', 'Add heading "二" to the overview']);
    const steps = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    A->>B: 二', '```', '', '## 一', '## 確認', '## 確認');
    expect(quickFixes(md, steps, 4).map((f) => f.title)).toEqual(['Link to heading "確認" with @ref', 'Add heading "二" to the overview']);
    expect(quickFixes(md, steps, 9)).toEqual([]);
    expect(refCandidates(md, steps, 4)?.candidates.map((c) => c.text)).toEqual(['確認', '一']);
  });

  it('gives the fixes of several lines at once', () => {
    const fixes = quickFixesByLine(md, base, [4, 13, 3]);
    expect([...fixes.keys()]).toEqual([4, 13, 3]);
    expect(fixes.get(4)).toEqual(quickFixes(md, base, 4));
    expect(fixes.get(13)).toEqual(quickFixes(md, base, 13));
    expect(fixes.get(3)).toEqual([]);
  });

  it('works on flowchart nodes', () => {
    // Line numbers:      0             1                    2               3            4                    5                    6      7   8         9
    const flow = doc('```mermaid', '%% @link-headings', 'flowchart TD', '    A[一]', '    A --> B[二]', '    B --> C[三]', '```', '', '## 一', '## 予備');
    expect(quickFixes(md, flow, 4).map((f) => f.title)).toEqual(['Link to heading "予備" with @ref', 'Add heading "二" to the overview']);
    expect(apply(flow, quickFixes(md, flow, 4)[0].edit).split('\n').slice(4, 6)).toEqual(['    %% @ref 予備', '    A --> B[二]']);
    expect(quickFixes(md, flow, 9).map((f) => f.title)).toEqual(['Link node "二" to this heading with @ref', 'Link node "三" to this heading with @ref']);
    expect(refCandidates(md, flow, 5)).toEqual({
      kind: 'flowchart',
      candidates: [
        { text: '予備', linked: false },
        { text: '一', linked: true },
      ],
    });
  });

  it('gives the fixes of every node of a flowchart line, but @ref only for the node it would go to', () => {
    const flow = doc('```mermaid', '%% @link-headings', 'flowchart TD', '    S[開始] --> A[一] --> B[二]', '```', '', '## 開始', '## 予備');
    // A `%% @ref` above line 3 would go to S, so it is offered for neither A nor B.
    expect(quickFixes(md, flow, 3).map((f) => f.title)).toEqual(['Add heading "一" to the overview', 'Add heading "二" to the overview']);
    expect(quickFixes(md, flow, 7)).toEqual([]);
  });

  it('works on the entities of an ER diagram and the states of a state diagram', () => {
    // Line numbers:    0             1                    2            3                                  4                5      6   7             8
    const er = doc('```mermaid', '%% @link-headings', 'erDiagram', '    CUSTOMER ||--o{ ORDER : places', '    ORDER { int id }', '```', '', '## CUSTOMER', '## 注文テーブル');
    expect(quickFixes(md, er, 4).map((f) => f.title)).toEqual(['Link to heading "注文テーブル" with @ref', 'Add heading "ORDER" to the overview']);
    expect(apply(er, quickFixes(md, er, 4)[0].edit).split('\n').slice(4, 6)).toEqual(['    %% @ref 注文テーブル', '    ORDER { int id }']);
    expect(quickFixes(md, er, 8).map((f) => f.title)).toEqual(['Link entity "ORDER" to this heading with @ref']);
    const state = doc('```mermaid', '%% @link-headings', 'stateDiagram-v2', '    [*] --> Idle', '    Idle --> Busy', '```', '', '## Idle', '## 処理中');
    expect(quickFixes(md, state, 8).map((f) => f.title)).toEqual(['Link state "Busy" to this heading with @ref']);
    expect(refCandidates(md, state, 4)?.kind).toBe('state');
  });

  it('removes the number of a step heading numbered unlike its arrows', () => {
    const numbered = (heading: string): string =>
      doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 一', '    A->>B: 二', '```', '', '## 一', '', heading);
    const fixed = (heading: string): string | undefined => {
      const src = numbered(heading);
      const fix = quickFixes(md, src, 10).find((f) => f.title === 'Remove the number from the heading');
      return fix && apply(src, fix.edit).split('\n')[10];
    };
    expect(fixed('## 3. 二')).toBe('## 二');
    expect(fixed('##   (3)  二 ##')).toBe('##   二 ##');
    expect(fixed('### ③二')).toBe('### 二');
    expect(fixed('## 1.2.3 二')).toBe('## 二');
    // The number matches: nothing to fix.
    expect(fixed('## 2. 二')).toBeUndefined();
    // Not plain text at the start of the line.
    expect(fixed('## **3.** 二')).toBeUndefined();
    // Another heading would have the text.
    const twice = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 応答', '    A->>B: 応答', '```', '', '## 3. 応答', '', '## 4. 応答');
    expect(collectIssues(md, twice).map((i) => i.line)).toEqual([8, 10]);
    expect(quickFixes(md, twice, 8)).toEqual([]);
    // A setext heading (`3. 一` would be a list item).
    const setext = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 一', '```', '', ' (3) 一', '---');
    const fix = quickFixes(md, setext, 7).find((f) => f.title === 'Remove the number from the heading');
    expect(fix && apply(setext, fix.edit).split('\n')[7]).toBe(' 一');
    // Without the number, the line would be an ATX heading and the underline a thematic break.
    const block = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: # 一', '```', '', '(3) # 一', '---');
    expect(collectIssues(md, block).map((i) => i.line)).toEqual([7]);
    expect(quickFixes(md, block, 7)).toEqual([]);
    // A @ref names the heading with its number.
    const ref = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 一', '    %% @ref 3. 一', '    B-->>A: 応答', '```', '', '## 3. 一');
    expect(collectIssues(md, ref).map((i) => i.line)).toEqual([9]);
    expect(quickFixes(md, ref, 9)).toEqual([]);
  });

  it('removes the numbers of all the step headings numbered unlike their arrows that can be removed', () => {
    const all = 'Remove the numbers from all mismatched headings';
    // Line numbers: 0-9, then 11, 13 and 15; 17-24, then 26, 28 and 30.
    const src = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 一', '    A->>B: 二', '    %% @ref 7. 二', '    B-->>A: 応答', '    A->>B: 三', '```',
      '', '## 3. 一', '', '## 7. 二', '', '## (5) 三',
      '', '```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 応答', '    A->>B: 応答', '    A->>B: 四', '```',
      '', '## 3. 応答', '', '## 4. 応答', '', '## 9. 四', '', '[二](#7-二)',
    );
    expect(collectIssues(md, src).map((i) => i.line)).toEqual([11, 13, 15, 26, 28, 30]);
    const fixes = quickFixesByLine(md, src, [11, 13, 15, 26, 28, 30]);
    // Offered with the fix of each heading whose number can be removed, and only there.
    expect(quickFixes(md, src, 11).map((f) => f.title)).toEqual(['Remove the number from the heading', all]);
    expect(quickFixes(md, src, 30).map((f) => f.title)).toEqual(['Remove the number from the heading', all]);
    expect([13, 26, 28].map((line) => fixes.get(line))).toEqual([[], [], []]);
    // Once for a range of several lines.
    expect([11, 15, 30].map((line) => fixes.get(line)!.filter((f) => f.title === all).length)).toEqual([1, 0, 0]);
    const fix = quickFixes(md, src, 30)[1];
    expect(fix.otherEdits!.map((e) => e.start.line)).toEqual([11, 15]);
    const fixed = applyAll(src, [fix.edit, ...fix.otherEdits!]).split('\n');
    expect([11, 13, 15, 26, 28, 30].map((line) => fixed[line])).toEqual(['## 一', '## 7. 二', '## 三', '## 3. 応答', '## 4. 応答', '## 四']);
    expect(collectIssues(md, fixed.join('\n')).map((i) => i.line)).toEqual([13, 26, 28]);
    // Only one number can be removed: its own fix does it.
    const one = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 一', '    A->>B: 二', '```', '', '## 1. 一', '', '## 3. 二');
    expect(quickFixes(md, one, 10).map((f) => f.title)).toEqual(['Remove the number from the heading']);
  });

  /** The lines of the headings the `#fragment` links of a document lead to, in the order of the webview's `scrollToFragment`. */
  const linkTargets = (src: string): (number | undefined)[] => {
    const tokens = md.parse(src, {});
    const headings = new Map(tokens.filter((t) => t.type === 'heading_open').map((t) => [String(t.attrGet('id')), t.map![0]]));
    const hrefs = tokens.flatMap((t) => (t.children ?? []).filter((c) => c.type === 'link_open').map((c) => String(c.attrGet('href'))));
    return hrefs.filter((href) => href.startsWith('#')).map((href) => {
      const name = fragmentName(href);
      return headingForFragment(name, (id) => headings.get(id)) ?? headings.get(name);
    });
  };

  it('rewrites the links of the document to a heading whose number it removes', () => {
    // Line numbers: 0-6, the headings on 8 and 10, the links on 12-18 and a code block on 20-22.
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 一', '    A->>B: 二', '```',
      '', '## 一', '', '## 3. 二',
      '', '[a](#3-二) [b](#sn-3-二) [c](<#3-二> "title") [d](#3-%E4%BA%8C) [e][r] `[f](#3-二)` [g](#一)',
      '', '| 列 |', '|---|', '| [h](#3-二) |',
      '', '> [r]: #3-二',
      '', '```md', '[i](#3-二)', '```');
    const fix = quickFixes(md, src, 10).find((f) => f.title === 'Remove the number from the heading')!;
    const fixed = applyAll(src, [fix.edit, ...fix.otherEdits!]);
    expect(fixed.split('\n').slice(10)).toEqual([
      '## 二',
      '', '[a](#二) [b](#sn-二) [c](<#二> "title") [d](#%E4%BA%8C) [e][r] `[f](#3-二)` [g](#一)',
      '', '| 列 |', '|---|', '| [h](#二) |',
      '', '> [r]: #二',
      '', '```md', '[i](#3-二)', '```',
    ]);
    expect(linkTargets(fixed)).toEqual(linkTargets(src));
    expect(linkTargets(src)).toEqual([10, 10, 10, 10, 10, 8, 10]);
    // Only its own line has its problem.
    expect(fix.fixedLines).toBeUndefined();
  });

  it('keeps the links to headings with the same text leading to the same headings', () => {
    // Line numbers: 0-6, the step headings on 8 and 10, the headings after the overview on 14 and 16 and the links on 18.
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: Retry', '    A->>B: Cancel', '```',
      '', '## 7. Retry', '', '## 8. Cancel', '', '<!-- link-headings:end -->', '', '## Retry', '', '## Retry 1',
      '', '[a](#7-retry) [b](#retry) [c](#retry-1) [d](#8-cancel) [e](#Retry%201)');
    expect(collectIssues(md, src).map((i) => i.line)).toEqual([8, 10]);
    const [one, all] = quickFixes(md, src, 8);
    expect([one.title, all.title]).toEqual(['Remove the number from the heading', 'Remove the numbers from all mismatched headings']);

    const single = applyAll(src, [one.edit, ...one.otherEdits!]).split('\n');
    expect([single[8], single[18]]).toEqual(['## Retry', '[a](#retry) [b](#retry-1) [c](#retry-1-1) [d](#8-cancel) [e](#retry-1-1)']);
    expect(linkTargets(single.join('\n'))).toEqual(linkTargets(src));

    const bulk = applyAll(src, [all.edit, ...all.otherEdits!]).split('\n');
    expect([bulk[8], bulk[10], bulk[18]]).toEqual(['## Retry', '## Cancel', '[a](#retry) [b](#retry-1) [c](#retry-1-1) [d](#cancel) [e](#retry-1-1)']);
    expect(linkTargets(bulk.join('\n'))).toEqual(linkTargets(src));
    expect(linkTargets(src)).toEqual([8, 14, 16, 10, 16]);
    expect(all.fixedLines).toEqual([10]);
  });

  it('rewrites only the destinations of links, wherever markdown-it finds them', () => {
    const step = (text: string): string => doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: fn1', '```', '', '## 7. fn1', '', text);
    const fixedDoc = (src: string): string | undefined => {
      const fix = quickFixes(md, src, 7).find((f) => f.title === 'Remove the number from the heading');
      return fix && applyAll(src, [fix.edit, ...(fix.otherEdits ?? [])]);
    };
    const fixed = (src: string): string[] | undefined => fixedDoc(src)?.split('\n').slice(9);
    // Not escaped text, an image or a reference definition markdown-it does not take; a list item; an inline footnote.
    const src = step(doc('[e][r] \\[lit](#7-fn1) ![i](#7-fn1) [a](#7-fn1)', '', '- [r]: #7-fn1', '', '[r]: #other', '', 'text ^[see [x](#7-fn1)]'));
    expect(fixed(src)).toEqual(['[e][r] \\[lit](#7-fn1) ![i](#7-fn1) [a](#sn-fn1)', '', '- [r]: #sn-fn1', '', '[r]: #other', '', 'text ^[see [x](#sn-fn1)]']);
    expect(linkTargets(fixedDoc(src)!)).toEqual(linkTargets(src));
    // With the prefix, as the webview would go to a footnote `fn1` before the heading (one may be added later).
    expect(fixed(step('[a](#7-fn1)'))).toEqual(['[a](#sn-fn1)']);
    // An `id` in an HTML comment is not one.
    expect(fixed(step('[a](#7-fn1)\n\n<!-- <span id="fn1"></span> -->'))?.[0]).toBe('[a](#sn-fn1)');
  });

  const retryDocument = (body: string, intro = ''): string => doc(
    intro, '```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: Retry', '```', '',
    '## 7. Retry', '', '<!-- link-headings:end -->', '', body,
  );

  it.each(['<a href="&#35;7-retry">Retry</a>', '<a title="x > y" href="#7-retry">Retry</a>', '<textarea><!--</textarea><a href="#7-retry">Retry</a>'])(
    'withholds the fix when it would break the HTML link %s', (html) => {
      expect(quickFixes(md, retryDocument(html), 8)).toEqual([]);
    },
  );

  it('keeps links to a raw HTML id that precedes a heading with the same id', () => {
    const source = retryDocument('[Raw target](#7-retry)', '<span title="x > y" id="sn-7&#45;retry">Raw</span>');
    const [fix] = quickFixes(md, source, 8);
    expect(applyAll(source, [fix.edit, ...(fix.otherEdits ?? [])])).toBe(source.replace('## 7. Retry', '## Retry'));
  });

  it('only gives priority to footnote anchors and references that exist', () => {
    const source = retryDocument('[Footnote](#fn1) [Back](#fnref1%3A1) [Heading](#fn2)\n\n## fn2\n\na[^note] b[^note]\n\n[^note]: Note')
      .replace('A->>B: Retry', 'A->>B: fn2').replace('## 7. Retry', '## 7. fn2');
    const [fix] = quickFixes(md, source, 8);
    expect(applyAll(source, [fix.edit, ...fix.otherEdits!])).toBe(
      source.replace('## 7. fn2', '## fn2').replace('[Heading](#fn2)', '[Heading](#fn2-1)'),
    );
  });

  it.each([
    ['[ref]:\n  #7-retry', '[ref]:\n  #retry'],
    ['> [ref]:\n>   <#7-retry>', '> [ref]:\n>   <#retry>'],
    ['- [ref]:\n    #7-retry', '- [ref]:\n    #retry'],
  ])('rewrites the destination on the next line of a reference definition', (before, after) => {
    const source = retryDocument(`[a][ref] [b][ref]\n\n${before}`);
    const [fix] = quickFixes(md, source, 8);
    expect(applyAll(source, [fix.edit, ...fix.otherEdits!])).toBe(
      retryDocument(`[a][ref] [b][ref]\n\n${after}`).replace('## 7. Retry', '## Retry'),
    );
  });

  it.each([
    ['> [Retry](#7-retry)', '> [Retry](#retry)'],
    ['> [Retry](\n>   #7-retry)', '> [Retry](\n>   #retry)'],
    ['> - [Retry](\n>   #7-retry)', '> - [Retry](\n>   #retry)'],
  ])('rewrites the destination of a link in a block quote: %s', (before, after) => {
    const source = retryDocument(before);
    const [fix] = quickFixes(md, source, 8);
    expect(applyAll(source, [fix.edit, ...fix.otherEdits!])).toBe(retryDocument(after).replace('## 7. Retry', '## Retry'));
  });

  it('does not confuse an existing fragment link with a marker for an image destination', () => {
    const source = retryDocument('![img](#7-retry) [r](#7-retry)\n\n> [x](\n>   #mddv-link-site-0)');
    const [fix] = quickFixes(md, source, 8);
    expect(applyAll(source, [fix.edit, ...fix.otherEdits!])).toBe(
      source.replace('## 7. Retry', '## Retry').replace('[r](#7-retry)', '[r](#retry)'),
    );
  });

  it('keeps image destinations that share a reference definition with a link', () => {
    const source = retryDocument('![img][ref] [link][ref]\n\n[ref]: #7-retry');
    expect(quickFixes(md, source, 8)).toEqual([]);
  });

  it('reuses the document parse across a range of plain heading fixes', () => {
    const count = 20;
    const steps = Array.from({ length: count }, (_, i) => i);
    const source = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber',
      ...steps.map((i) => `    A->>B: Step ${i}`), '```', '',
      ...steps.flatMap((i) => [`## ${count + i}. Step ${i}`, '']),
      ...steps.flatMap((i) => [`[Step ${i}](#${count + i}-step-${i})`, '']));
    const parser = createMarkdown();
    const parse = vi.spyOn(parser, 'parse');
    const lines = steps.map((i) => count + 6 + i * 2);
    const fixes = quickFixesByLine(parser, source, lines);
    const all = fixes.get(lines[0])![1];
    expect(all.otherEdits).toHaveLength(count * 2 - 1);
    for (const [i, line] of lines.entries()) {
      const [fix] = fixes.get(line)!;
      expect(fix.otherEdits?.map((edit) => edit.text)).toEqual([`#step-${i}`]);
    }
    // The original document and the marked link scan are the only full-document parses.
    expect(parse.mock.calls.filter(([text]) => text.includes('```mermaid'))).toHaveLength(2);
  });

  it('finds the fixes of other lines of a prepared document without parsing it again', () => {
    const steps = [0, 1, 2];
    const source = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: Login', '    A->>B: Logout',
      ...steps.map((i) => `    A->>B: Step ${i}`), '```', '',
      ...steps.flatMap((i) => [`## ${i + 3}. Step ${i}`, '']), '## Orphan', '', '[Step 0](#3-step-0)');
    const lines = Array.from({ length: source.split('\n').length }, (_, i) => i);
    const expected = quickFixesByLine(md, source, lines);
    const parser = createMarkdown();
    const prepared = prepareQuickFixes(parser, source);
    const parse = vi.spyOn(parser, 'parse');
    // Asked for line by line (as the cursor moves), and twice: the same fixes as all the lines at once.
    for (const line of [...lines, ...lines]) {
      expect(quickFixesByLine(parser, prepared, [line]).get(line)).toEqual(expected.get(line));
    }
    expect(expected.get(source.split('\n').indexOf('## Orphan'))?.length).toBeGreaterThan(0);
    expect(parse.mock.calls.filter(([text]) => text.includes('```mermaid'))).toHaveLength(0);
  });

  it('withholds a fix when a link to an id written in HTML would go to a heading', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: Retry', '    A->>B: Cancel', '```', '',
      '## 7. Retry', '', '## 8. Cancel', '', '<a id="retry"></a>', '', '[Retry](#retry)');
    expect(collectIssues(md, src).map((i) => i.line)).toEqual([8, 10]);
    expect(quickFixes(md, src, 8)).toEqual([]);
    expect(quickFixes(md, src, 10).map((fix) => fix.title)).toEqual(['Remove the number from the heading']);
  });

  it.each([
    ['a link written in HTML would lead elsewhere', '<a href="#7-retry">Retry</a>'],
    ['rewriting a link would change the id of its heading', '## Notes on [retry](#7-retry)'],
    ['the new id is also written in HTML', '[Retry](#7-retry)\n\n<span id="retry"></span>'],
  ])('withholds a fix when %s', (_, text) => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: Retry', '    A->>B: Cancel', '```', '',
      '## 7. Retry', '', '## 8. Cancel', '', '<!-- link-headings:end -->', '', text);
    expect(collectIssues(md, src).map((i) => i.line)).toEqual([8, 10]);
    expect(quickFixes(md, src, 8)).toEqual([]);
    expect(quickFixes(md, src, 10).map((fix) => fix.title)).toEqual(['Remove the number from the heading']);
  });

  it('changes the start number of autonumber to continue the sequence diagram before it', () => {
    const fence = (autonumber: string, ...arrows: string[]): string[] => ['```mermaid', '%% @link-headings', 'sequenceDiagram', autonumber, ...arrows.map((a) => `    A->>B: ${a}`), '```', ...arrows.map((a) => `## ${a}`)];
    // Line 3 and line 12.
    const src = doc(...fence('    autonumber', '一', '二'), ...fence('  autonumber 5 2 %% 続き', '三'));
    expect(collectIssues(md, src).map((i) => i.line)).toEqual([12]);
    const fixes = quickFixes(md, src, 12);
    expect(fixes.map((f) => f.title)).toEqual(['Change to autonumber 3']);
    expect(apply(src, fixes[0].edit).split('\n')[12]).toBe('  autonumber 3 2 %% 続き');
    expect(quickFixes(md, src, 3)).toEqual([]);
    expect(quickFixes(md, src, 12, (m, ...args) => `${m}|${args.join(',')}`)[0].title).toBe('Change to autonumber {0}|3');
  });

  it.each([
    ['participant A;', []],
    ['};', ['    participant A@{', '    type: actor', '    alias: "Alias; A->>B: Not an arrow"']],
  ])('replaces only the autonumber value after %s', (prefix, declaration) => {
    const line = `    ${prefix} autonumber 9 2 ; A->>B: Third`;
    const src = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', 'A->>B: First; A->>B: Second', '```',
      '## First', '## Second', '',
      '  ```mermaid', '  %% @link-headings', '  sequenceDiagram', ...declaration, line, '  ```', '## Third',
    );
    const lineNumber = src.split('\n').indexOf(line);
    expect(collectIssues(md, src).map((i) => i.line)).toEqual([lineNumber]);
    const [fix] = quickFixes(md, src, lineNumber);
    expect(fix.title).toBe('Change to autonumber 3');
    expect(apply(src, fix.edit).split('\n')[lineNumber]).toBe(line.replace('9', '3'));
  });

  it('offers nothing for linked lines and translates the titles', () => {
    expect(quickFixes(md, base, 3)).toEqual([]);
    expect(quickFixes(md, base, 9)).toEqual([]);
    expect(quickFixes(md, base, 4, (m, ...args) => `${m}|${args.join(',')}`)[0].title).toBe('Link to heading "{0}" with @ref|予備');
  });
});

describe('gotoCandidates', () => {
  it('lists the labels of the sequence diagram with the marker around the line', () => {
    const src = ['```mermaid', '%% @link-headings', 'sequenceDiagram', 'Note over A: Ⓐ', 'alt Ⓑ x', 'end', '%% @goto ', '```', '```mermaid', 'sequenceDiagram', 'Note over A: Ⓐ', '```'].join('\n');
    expect(gotoCandidates(md, src, 6)).toEqual(['Ⓐ', 'Ⓑ']);
    expect(gotoCandidates(md, src, 10)).toBeUndefined();
  });

  it('adds the labels of the other diagrams that only one of them has', () => {
    const fence = (...lines: string[]): string[] => ['```mermaid', '%% @link-headings', 'sequenceDiagram', ...lines, '```'];
    const src = [
      ...fence('Note over A: Ⓐ', '%% @goto '),
      ...fence('Note over A: Ⓐ', '%% @anchor 決済', 'Note over A: 決済', 'Note over A: Ⓒ'),
      ...fence('Note over A: Ⓒ', '%% @anchor 保存', 'Note over A: 保存'),
    ].join('\n');
    expect(gotoCandidates(md, src, 4)).toEqual(['Ⓐ', '決済', '保存']);
  });
});

describe('detailMarkerCompletions', () => {
  const at = (source: string, line: number, character: number) => detailMarkerCompletions(md, source.split('\n')[line], { line, character }, () => source);

  it('completes the markers in a comment at the start of a top-level line, closing it', () => {
    const result = at(doc('# T', '', '<!-- d'), 2, 6);
    expect(result?.start).toBe(5);
    expect(result?.items.map((i) => i.snippet)).toEqual(['detail -->', 'detail: ${1:label} -->', 'detail:end -->']);
    expect(at(doc('text', '<!--'), 1, 4)?.start).toBe(4);
  });

  it('does not close a comment the editor closed', () => {
    expect(at(doc('<!--  -->'), 0, 5)).toMatchObject({ start: 5, end: 5, items: [{ snippet: 'detail' }, {}, {}] });
    expect(at(doc('<!-- de -->'), 0, 7)?.items[2].snippet).toBe('detail:end');
  });

  it('replaces the rest of the word, and the > the editor put after <', () => {
    expect(at(doc('<!-- de -->'), 0, 7)).toMatchObject({ start: 5, end: 7 });
    expect(at(doc('<!-- detail -->'), 0, 5)).toMatchObject({ start: 5, end: 11 });
    expect(at(doc('<!-- >'), 0, 5)).toMatchObject({ start: 5, end: 6, items: [{ snippet: 'detail -->' }, {}, {}] });
    expect(at(doc('<!-- d>'), 0, 6)).toMatchObject({ start: 5, end: 7 });
  });

  it.each([
    ['<!-- detail: SQL -->', 12, '<!-- detail -->'],
    ['<!-- detail: SQL', 12, '<!-- detail -->'],
    ['<!-- d-->', 6, '<!-- detail -->'],
    ['<!-- d --!>', 6, '<!-- detail -->'],
  ])('completes %s to a standalone Markdown marker', (source, cursor, expected) => {
    const completion = at(source, 0, cursor);

    expect(completion).toBeDefined();
    const { start, end, items } = completion!;
    expect(source.slice(0, start) + items[0].snippet + source.slice(end)).toBe(expected);
  });

  it('uses the renderer’s HTML boundaries to allow only top-level comments', () => {
    expect(at(doc('<div>', '', '<!-- d -->', '', '</div>'), 2, 6)).toBeUndefined();
    expect(at(doc('<div>', '', '<!-- d'), 2, 6)).toBeUndefined();
    expect(at(doc('<div>', '', 'Text.</div>', '', '<!-- d'), 4, 6)?.items).toHaveLength(3);
  });

  it('completes nothing elsewhere', () => {
    expect(at(doc('text <!-- d'), 0, 11)).toBeUndefined();
    expect(at(doc('- item', '  <!-- d'), 1, 8)).toBeUndefined();
    expect(at(doc('> <!-- d'), 0, 8)).toBeUndefined();
    expect(at(doc('```', '<!-- d', '```'), 1, 6)).toBeUndefined();
    expect(at(doc('<!-- detail -->'), 0, 15)).toBeUndefined();
    expect(at(doc('<!-- d --> visible text'), 0, 6)).toBeUndefined();
    expect(at(doc('text'), 0, 4)).toBeUndefined();
  });
});
