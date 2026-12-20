import { describe, expect, it } from 'vitest';
import { collectIssues } from '../src/authoring/issues';
import { quickFixes, refCandidates } from '../src/authoring/authoring';
import { diagramTitle } from '../src/diagrams/diagramTitle';
import { renderDiff } from '../src/diff/diffRender';
import { linkDiagrams } from '../src/markdown/linker';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { restoredTabIndexes } from '../webview/diagramTabs';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');
const tabLabels = (html: string): string[] =>
  Array.from(html.matchAll(/<button [^>]+ role="tab" [^>]+>([^<]*)<\/button>/g), ([, label]) => label);

const SEQUENCE = ['```mermaid', '%% @link-headings', 'sequenceDiagram', '    C->>S: 注文を受け付ける', '    S->>S: 在庫を引き当てる', '    S-->>C: 予備', '```'];
const FLOWCHART = ['```mermaid', '%% @link-headings', 'flowchart TD', '    A[注文を受け付ける] --> B{在庫あり?}', '    B -->|はい| C[在庫を引き当てる]', '```'];
const STEPS = ['## 注文を受け付ける', '', '## 在庫あり?', '', '## 在庫を引き当てる', '', '## どこにもない'];

/** Line 0 is a heading, so that the diagrams start on line 2. */
const GROUP = doc('# 注文', '', ...SEQUENCE, '', ...FLOWCHART, '', ...STEPS);

describe('diagrams written one right after the other', () => {
  it('are grouped and share the headings after the last one', () => {
    const tokens = md.parse(GROUP, {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(warnings).toEqual([]);
    const [sequence, flowchart] = diagrams;
    expect(sequence.group).toEqual([0, 1]);
    expect(flowchart.group).toEqual([0, 1]);
    expect(sequence.overviewStart).toBe(flowchart.fenceIndex + 1);
    expect(sequence.rangeEnd).toBe(flowchart.rangeEnd);
    expect(sequence.headings.map((h) => h.text)).toEqual(['注文を受け付ける', '在庫あり?', '在庫を引き当てる', 'どこにもない']);
    expect(sequence.messages.map((m) => m.target)).toEqual(['sn-注文を受け付ける', 'sn-在庫を引き当てる', undefined]);
    expect(flowchart.messages.map((m) => m.target)).toEqual(['sn-注文を受け付ける', 'sn-在庫あり', 'sn-在庫を引き当てる']);
  });

  it('mark only the headings no diagram of the group is linked to, and the items of each diagram without a heading', () => {
    const { diagrams } = linkDiagrams(md.parse(GROUP, {}));
    const [sequence, flowchart] = diagrams;
    const text = (indexes: number[]): string[] => sequence.headings.filter((h) => indexes.includes(h.index)).map((h) => h.text);
    // 在庫あり? is linked to a node of the flowchart only.
    expect(text(sequence.unlinkedHeadings)).toEqual(['どこにもない']);
    expect(flowchart.unlinkedHeadings).toEqual(sequence.unlinkedHeadings);
    expect(sequence.messages.map((m) => m.unlinked ?? false)).toEqual([false, false, true]);
    expect(flowchart.messages.some((m) => m.unlinked)).toBe(false);
  });

  it('are not grouped with a paragraph or the end marker between them', () => {
    for (const between of ['フローチャート:', '<!-- link-headings:end -->']) {
      const { diagrams } = linkDiagrams(md.parse(doc(...SEQUENCE, '', between, '', ...FLOWCHART, '', ...STEPS), {}));
      expect(diagrams.map((d) => d.group)).toEqual([undefined, undefined]);
      expect(diagrams[0].messages.every((m) => m.target === undefined)).toBe(true);
      expect(diagrams[1].messages.every((m) => m.target !== undefined)).toBe(true);
    }
  });

  it.each(['[guide]: /guide', '[^note]: A footnote'])('are not grouped across %s, even though the definition is removed from the token stream', (definition) => {
    const src = doc(...SEQUENCE, '', definition, '', ...FLOWCHART, '', ...STEPS, '', '[Guide][guide] and a note[^note].');
    const { diagrams } = linkDiagrams(md.parse(src, {}));
    expect(diagrams.map((d) => d.group)).toEqual([undefined, undefined]);
    expect(diagrams[0].messages.every((m) => m.target === undefined)).toBe(true);
    expect(diagrams[1].messages.every((m) => m.target !== undefined)).toBe(true);
  });

  it('do not take a wireframe or a diagram without the marker into the group', () => {
    const plain = FLOWCHART.filter((line) => line !== '%% @link-headings');
    const { diagrams } = linkDiagrams(md.parse(doc(...SEQUENCE, '', ...plain, '', ...STEPS), {}));
    expect(diagrams.map((d) => d.group)).toEqual([undefined, undefined]);
  });

  it('are rendered in tabs beside their steps', () => {
    const html = renderDocument(md, GROUP);
    expect(html.match(/class="seqnotes-pair[^"]*"/g)).toEqual(['class="seqnotes-pair seqnotes-pair-tabs"']);
    expect(html).toContain(
      '<div class="seqnotes-seq-col"><div class="seqnotes-diagram-tabs" role="tablist">' +
        '<button type="button" class="seqnotes-diagram-tab" role="tab" aria-selected="true">Sequence diagram</button>' +
        '<button type="button" class="seqnotes-diagram-tab" role="tab" aria-selected="false">Flowchart</button></div>' +
        '<div class="seqnotes-tab-panel seqnotes-tab-selected" role="tabpanel" data-seqnotes-tab-label="Sequence diagram"><div class="seqnotes-mermaid" data-line="2"',
    );
    expect(html).toContain('<div class="seqnotes-tab-panel" role="tabpanel" data-seqnotes-tab-label="Flowchart"><div class="seqnotes-mermaid" data-line="10"');
    // The steps are in the overview column, after the two diagrams.
    expect(html.indexOf('<h2 id="sn-注文を受け付ける"')).toBeGreaterThan(html.indexOf('<div class="seqnotes-overview-col">'));
    expect(html).toMatch(/<h2 id="sn-どこにもない" data-line="23" class="seqnotes-unlinked" title="No item of the diagrams in the tabs is linked to this heading." data-seqnotes-mark="not in diagrams">/);
    expect(html).toMatch(/<h2 id="sn-在庫あり" data-line="19">/);
  });

  it('label the tabs with the titles of the diagrams, and number the same labels', () => {
    const titled = doc('```mermaid', '---', 'title: 処理の流れ', '---', '%% @link-headings', 'flowchart TD', 'A[注文を受け付ける]', '```');
    const html = renderDocument(md, doc(...SEQUENCE.slice(0, 3), '    title 注文の処理', ...SEQUENCE.slice(3), titled, ...SEQUENCE, '', ...STEPS));
    expect(tabLabels(html)).toEqual(['注文の処理', '処理の流れ', 'Sequence diagram']);
    const twice = renderDocument(md, doc(...SEQUENCE, ...SEQUENCE, ...STEPS));
    expect(tabLabels(twice)).toEqual(['Sequence diagram 1', 'Sequence diagram 2']);
    const titledAs = (title: string): string[] => ['```mermaid', '---', `title: ${title}`, '---', '%% @link-headings', 'flowchart TD', 'A[注文を受け付ける]', '```'];
    const clash = renderDocument(md, doc(...titledAs('流れ'), ...titledAs('流れ'), ...titledAs('流れ 1'), ...STEPS));
    expect(tabLabels(clash)).toEqual(['流れ 2', '流れ 3', '流れ 1']);
  });

  it('keeps a diagram with an indented delimiter inside its YAML title in the group', () => {
    const flowchart = ['```mermaid', '---', 'title: |', '  First', '  ---', '  Last', '---', ...FLOWCHART.slice(1)];
    expect(tabLabels(renderDocument(md, doc(...SEQUENCE, ...flowchart, ...STEPS)))).toEqual(['Sequence diagram', 'First\n---\nLast']);
  });

  it.each([
    'title: {toString: broken}',
    'title: [{toString: broken}]',
    'displayMode: {toString: broken}',
  ])('uses the diagram kind when front matter preprocessing throws (%s)', (yaml) => {
    const flowchart = ['```mermaid', '---', yaml, '---', ...FLOWCHART.slice(1)];
    const html = renderDocument(md, doc(...SEQUENCE, ...flowchart, ...STEPS));
    expect(tabLabels(html)).toEqual(['Sequence diagram', 'Flowchart']);
    expect(html).toContain('<h2 id="sn-注文を受け付ける"');
  });

  it('uses a quoted overview heading to identify a group without top-level headings', () => {
    const heading = '注文を受け付ける';
    const html = renderDocument(md, doc(...SEQUENCE, ...FLOWCHART, `> ## ${heading}`));
    expect(html).toContain(`data-seqnotes-tab-heading="${heading}"`);
  });

  it('stack the group when one of the diagrams is horizontal', () => {
    const horizontal = FLOWCHART.map((line) => line.replace('flowchart TD', 'flowchart LR'));
    expect(renderDocument(md, doc(...SEQUENCE, ...horizontal, ...STEPS))).toContain('<div class="seqnotes-pair seqnotes-pair-stacked seqnotes-pair-tabs" data-diagram="0" data-seqnotes-tab-heading="注文を受け付ける">');
  });

  it('report a heading no diagram of the group is linked to once', () => {
    const issues = collectIssues(md, GROUP);
    expect(issues.filter((i) => i.message.includes('どこにもない'))).toEqual([
      { line: 23, message: 'No item of the diagrams in the tabs is linked to heading "どこにもない".', severity: 'info' },
    ]);
    expect(issues.filter((i) => i.message.includes('在庫あり'))).toEqual([]);
    expect(issues.filter((i) => i.message.includes('予備'))).toHaveLength(1);
  });

  it('report a heading no diagram is linked to when the first diagram has no link', () => {
    const unlinked = SEQUENCE.map((line) => line.replace(/: .*/, ': 無関係'));
    const issues = collectIssues(md, doc(...unlinked, ...FLOWCHART, ...STEPS));
    expect(issues.map((i) => i.message)).toContain('No item of the diagrams in the tabs is linked to heading "どこにもない".');
  });

  it('complete @ref with the headings shared by the group', () => {
    // On the line of the node of the flowchart, whose fence starts on line 10.
    const candidates = refCandidates(md, GROUP, 12);
    expect(candidates?.kind).toBe('flowchart');
    expect(candidates?.candidates.map((c) => c.text)).toEqual(['どこにもない', '注文を受け付ける', '在庫あり?', '在庫を引き当てる']);
  });

  it('offer the steps the other diagram is linked to for an unlinked item', () => {
    // The node 予備 of a flowchart after a sequence diagram that links all the steps.
    const flowchart = ['```mermaid', '%% @link-headings', 'flowchart TD', '    A[注文を受け付ける]', '    B[予備]', '    A --> B', '```'];
    const sequence = SEQUENCE.filter((line) => !line.includes('予備'));
    const src = doc(...sequence, ...flowchart, '## 注文を受け付ける', '## 在庫を引き当てる');
    const line = src.split('\n').indexOf('    B[予備]');
    expect(quickFixes(md, src, line).map((f) => f.title)).toEqual(['Link to heading "在庫を引き当てる" with @ref', 'Add heading "予備" to the overview']);
  });

  it('check the numbers of the headings against the arrows of all the diagrams, once', () => {
    const numbered = (...arrows: string[]): string[] => ['```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', ...arrows.map((a) => `A->>B: ${a}`), '```'];
    const src = doc(...numbered('受付', '引当'), ...numbered('検証', '予備', '引当'), '## 1. 受付', '## 2. 引当', '## 検証', '## 予備');
    const messages = collectIssues(md, src).filter((i) => i.message.startsWith('The number of heading'));
    expect(messages.map((i) => i.message)).toEqual([expect.stringContaining('"2. 引当" does not match the numbers of the arrows linked to it (2, 3)')]);
  });

  it('stay grouped in a comparison where a block between them was deleted', () => {
    const before = doc(...SEQUENCE, '', 'フローチャート:', '', ...FLOWCHART, '', ...STEPS);
    const after = doc(...SEQUENCE, '', ...FLOWCHART, '', ...STEPS);
    const { html } = renderDiff(md, before, after);
    expect(html.match(/class="seqnotes-pair[^"]*"/g)).toEqual(['class="seqnotes-pair seqnotes-pair-tabs"']);
    // The deleted paragraph is shown in the panel of the diagram before it.
    const panel = html.indexOf('data-seqnotes-tab-label="Sequence diagram"');
    expect(html.indexOf('フローチャート:')).toBeGreaterThan(panel);
    expect(html.indexOf('フローチャート:')).toBeLessThan(html.indexOf('data-seqnotes-tab-label="Flowchart"'));
  });
});

describe('diagramTitle', () => {
  it('reads the title of the front matter', () => {
    expect(diagramTitle('---\ntitle: "Order: flow"\nconfig:\n  title: no\n---\nflowchart TD', 'flowchart')).toBe('Order: flow');
    expect(diagramTitle("---\ntitle: 'It''s' # comment\n---\nflowchart TD", 'flowchart')).toBe("It's");
    expect(diagramTitle('---\ntitle: Plain # comment\n---\nerDiagram', 'er')).toBe('Plain');
    expect(diagramTitle('---\ntitle: >-\n  Folded\n  title\n---\nerDiagram', 'er')).toBe('Folded title');
    expect(diagramTitle('---\n"title": |\n  First\n  Second\n---\nflowchart TD', 'flowchart')).toBe('First\nSecond');
    expect(diagramTitle('---\ntitle: [\n---\nflowchart TD', 'flowchart')).toBeUndefined();
    expect(diagramTitle('---\ntitle: [First, Second]\n---\nflowchart TD', 'flowchart')).toBe('First,Second');
    // Mermaid 13 writes a list as String() does, nested ones too; a mapping would be [object Object].
    expect(diagramTitle('---\ntitle: [[First], Second]\n---\nflowchart TD', 'flowchart')).toBe('First,Second');
    expect(diagramTitle('---\ntitle: { name: Flow }\n---\nflowchart TD', 'flowchart')).toBeUndefined();
    expect(diagramTitle('---\ntitle: [First, { name: Flow }]\n---\nflowchart TD', 'flowchart')).toBeUndefined();
  });

  it('reads the front matter title with the scalars and the fences of Mermaid 13', () => {
    const title = (yaml: string): string | undefined => diagramTitle(`---\n${yaml}\n---\nflowchart TD`, 'flowchart');
    expect(title('title: ~')).toBeUndefined();
    expect(title('title: Null')).toBeUndefined();
    expect(title('title: false')).toBeUndefined();
    expect(title('title: 0')).toBeUndefined();
    expect(title('title: True')).toBe('true');
    expect(title('title: 1.50')).toBe('1.5');
    expect(title('title: 0x1F')).toBe('31');
    expect(title('title: 1_000')).toBe('1_000');
    expect(title('title: yes')).toBe('yes');
    expect(title('title: "  Spaced  "')).toBe('Spaced');
    // An alias is an error of Mermaid's reader: the front matter is not read.
    expect(title('title: &name Anchored')).toBeUndefined();
    expect(diagramTitle('  ---\n  title: Indented\n  ---\n  flowchart TD', 'flowchart')).toBe('Indented');
    expect(diagramTitle('%%{init: {}}%%\n---\ntitle: After a directive\n---\nflowchart TD', 'flowchart')).toBe('After a directive');
    expect(diagramTitle('\ufeff---\ntitle: After a BOM\n---\nflowchart TD', 'flowchart')).toBe('After a BOM');
  });

  it('reads the title statement of a sequence diagram only', () => {
    expect(diagramTitle('sequenceDiagram\n  title Login', 'sequence')).toBe('Login');
    expect(diagramTitle('sequenceDiagram\n  title: Login', 'sequence')).toBe('Login');
    expect(diagramTitle('flowchart TD\n  title Login', 'flowchart')).toBeUndefined();
    expect(diagramTitle('sequenceDiagram\n  A->>B: title', 'sequence')).toBeUndefined();
    expect(diagramTitle('sequenceDiagram\n  title Login; A->>B: Submit', 'sequence')).toBe('Login');
    expect(diagramTitle('sequenceDiagram\n  title: Login # comment', 'sequence')).toBe('Login');
    expect(diagramTitle('---\ntitle: From YAML\n---\nsequenceDiagram\n  title First\n  TITLE: Last', 'sequence')).toBe('Last');
  });
});

describe('tab selection restoration', () => {
  it('reserves the group with the same labels before using a position match', () => {
    const existing = { labels: ['Calls', 'Branches'], selected: 0 };
    const added = { labels: ['New calls', 'New branches'], selected: 0 };
    expect(restoredTabIndexes([added, existing], [{ ...existing, selected: 1 }])).toEqual([0, 1]);
    expect(restoredTabIndexes([{ ...added, heading: 'Start' }, { ...existing, heading: 'Start' }], [{ ...existing, heading: 'Start', selected: 1 }])).toEqual([0, 1]);
  });

  it('distinguishes groups with the same tab labels by their overview headings', () => {
    const existing = { heading: 'Checkout', labels: ['Sequence diagram', 'Flowchart'], selected: 0 };
    const added = { ...existing, heading: 'Login' };
    expect(restoredTabIndexes([added, existing], [{ ...existing, selected: 1 }])).toEqual([0, 1]);
  });

  it('matches a renamed group before assigning its old labels to a new group', () => {
    const existing = { heading: 'Checkout', labels: ['Calls', 'Branches'], selected: 1 };
    const renamed = { ...existing, labels: ['Calls', 'Decisions'], selected: 0 };
    const added = { ...existing, heading: 'Login', selected: 0 };
    expect(restoredTabIndexes([renamed, added], [existing])).toEqual([1, 0]);
    expect(restoredTabIndexes([added, renamed], [existing])).toEqual([0, 1]);
  });

  it('keeps an unchanged group when reordering the tabs of another group with the same heading', () => {
    const first = { heading: 'Start', labels: ['Sequence diagram', 'Flowchart'], selected: 1 };
    const second = { ...first, labels: ['Flowchart', 'Sequence diagram'] };
    const reordered = { ...second, selected: 0 };
    expect(restoredTabIndexes([reordered, { ...second, selected: 0 }], [first, second])).toEqual([0, 1]);
  });

  it('prefers the unchanged tab order when an overview heading moves between groups', () => {
    const first = { heading: 'Start', labels: ['Calls', 'Flowchart'], selected: 1 };
    const second = { heading: 'Payment', labels: ['Flowchart', 'Events'], selected: 0 };
    const edited = [{ ...first, heading: 'Checkout', selected: 0 }, { ...second, heading: 'Start' }];
    expect(restoredTabIndexes(edited, [first, second])).toEqual([1, 0]);
  });

  it('keeps a renamed tab by position and a moved tab by label', () => {
    const previous = { labels: ['Calls', 'Branches'], selected: 1 };
    expect(restoredTabIndexes([{ labels: ['Calls', 'Decisions'], selected: 0 }], [previous])).toEqual([1]);
    expect(restoredTabIndexes([{ heading: 'Start', labels: ['Branches', 'Calls'], selected: 1 }], [{ ...previous, heading: 'Start' }])).toEqual([0]);
  });
});
