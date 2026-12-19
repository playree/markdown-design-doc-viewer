import { describe, expect, it } from 'vitest';
import { linkDiagrams } from '../src/markdown/linker';
import { createMarkdown, HEADING_ID_PREFIX, renderDocument, slugify } from '../src/markdown/render';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');
const hid = (text: string): string => HEADING_ID_PREFIX + slugify(text);

const REF_PAIR = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', '%% @ref-pair 取得', 'A->>B: 要求', 'B-->>A: 応答', '```');

const SAMPLE = doc(
  '# シーケンス',
  '',
  '```mermaid',
  '%% @link-headings',
  'sequenceDiagram',
  '    Auth->>DB: ユーザー情報を取得',
  '    %% @ref トークン発行処理',
  '    Auth-->>API: トークン発行',
  '    API-->>FE: 200 OK',
  '```',
  '',
  '# 処理概要',
  '',
  '## ユーザー情報を取得',
  '',
  'テキスト',
  '',
  '## トークン発行処理',
  '',
  '<!-- link-headings:end -->',
  '',
  '# 補足',
);

describe('linkDiagrams', () => {
  it('links by text and by @ref and stops at the end marker', () => {
    const tokens = md.parse(SAMPLE, {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(warnings).toEqual([]);
    expect(diagrams).toHaveLength(1);
    const [d] = diagrams;
    expect(d.paired).toBe(true);
    expect(d.messages.map((m) => m.target)).toEqual([hid('ユーザー情報を取得'), hid('トークン発行処理'), undefined]);
    expect(tokens[d.rangeEnd].type).toBe('html_block');
  });

  it('stops the overview range at the next sequence diagram', () => {
    const src = doc(
      '```mermaid', 'sequenceDiagram', '%% @link-headings', 'A->>B: 一', '```',
      '## 一',
      '```mermaid', 'sequenceDiagram', '%% @link-headings', 'A->>B: 二', '```',
      '## 二',
    );
    const tokens = md.parse(src, {});
    const { diagrams } = linkDiagrams(tokens);
    expect(diagrams.map((d) => d.messages[0].target)).toEqual([hid('一'), hid('二')]);
    expect(diagrams[0].rangeEnd).toBe(diagrams[1].fenceIndex);
  });

  it('extends the overview range over unmarked diagrams', () => {
    const src = doc(
      '```mermaid', 'sequenceDiagram', '%% @link-headings', 'A->>B: 一', '```',
      '```mermaid', 'sequenceDiagram', 'A->>B: 二', '```',
      '## 二',
    );
    const tokens = md.parse(src, {});
    const { diagrams } = linkDiagrams(tokens);
    expect(diagrams.map((d) => d.paired)).toEqual([true, false]);
    expect(diagrams[0].rangeEnd).toBe(tokens.length);
    expect(diagrams[0].messages[0].target).toBeUndefined();
    expect(diagrams[1].messages[0].target).toBeUndefined();
  });

  it('pairs a marked diagram without links and warns on unresolved @ref', () => {
    const src = doc('```mermaid', 'sequenceDiagram', '%% @link-headings', '%% @ref 無い見出し', 'A->>B: x', '```', '## y');
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(diagrams[0].paired).toBe(true);
    expect(warnings).toEqual([{ line: 3, message: expect.stringContaining('無い見出し') }]);
  });

  it('does not pair or link unmarked diagrams and warns on their @ref', () => {
    const src = doc('```mermaid', 'sequenceDiagram', '%% @ref x', 'A->>B: x', 'A->>B: y', '```', '## x', '## y');
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(diagrams[0].paired).toBe(false);
    expect(diagrams[0].messages.map((m) => m.target)).toEqual([undefined, undefined]);
    expect(warnings).toEqual([{ line: 2, message: expect.stringContaining('@link-headings') }]);
  });

  it('warns on a marked diagram nested in a list', () => {
    const src = doc('- item', '', '  ```mermaid', '  sequenceDiagram', '  %% @link-headings', '  A->>B: x', '  ```', '## x');
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(diagrams[0].paired).toBe(false);
    expect(warnings).toEqual([{ line: 4, message: expect.stringContaining('list or blockquote') }]);
  });

  it('ignores headings before the diagram and other mermaid diagrams', () => {
    const src = doc('## x', '```mermaid', 'pie', '%% @link-headings', '"x": 1', '```', '```mermaid', 'sequenceDiagram', '%% @link-headings', 'A->>B: x', '```');
    const { diagrams } = linkDiagrams(md.parse(src, {}));
    expect(diagrams).toHaveLength(1);
    expect(diagrams[0].messages[0].target).toBeUndefined();
  });

  it('does not recognize the old @seq-notes markers but reports them', () => {
    const src = doc('```mermaid', '%% @seq-notes', 'sequenceDiagram', 'A->>B: x', '```', '## x', '<!-- seq-notes:end -->');
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(diagrams[0].paired).toBe(false);
    expect(warnings).toEqual([
      { line: 1, message: '"%% @seq-notes" is no longer supported. Write "%% @link-headings" instead.' },
      { line: 6, message: '"<!-- seq-notes:end -->" is no longer supported. Write "<!-- link-headings:end -->" instead.' },
    ]);
  });

  it('links flowchart nodes and marks horizontal flowcharts as stacked', () => {
    const src = doc(
      '```mermaid', '%% @link-headings', 'flowchart TD', '  A[取得] --> B{判定}', '  %% @ref 終了処理', '  B --> C([終了])', '  B --> D', '```',
      '## 取得', '## 判定', '## 終了処理', '## 予備',
      '```mermaid', 'graph LR', '  %% @link-headings', '  X[二つ目]', '```',
      '## 二つ目',
    );
    const tokens = md.parse(src, {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(warnings).toEqual([]);
    expect(diagrams.map((d) => [d.kind, d.paired, d.stacked])).toEqual([
      ['flowchart', true, false],
      ['flowchart', true, true],
    ]);
    const [flow, lr] = diagrams;
    expect(flow.messages.map((m) => [m.nodeId, m.target, m.unlinked])).toEqual([
      ['A', hid('取得'), undefined],
      ['B', hid('判定'), undefined],
      ['C', hid('終了処理'), undefined],
      // A node without a label is not marked.
      ['D', undefined, undefined],
    ]);
    expect(flow.rangeEnd).toBe(lr.fenceIndex);
    expect(flow.unlinkedHeadings.map((i) => tokens[i].attrGet('id'))).toEqual([hid('予備')]);
    expect(lr.messages[0].target).toBe(hid('二つ目'));
  });

  it('ends the overview of a sequence diagram at a marked flowchart', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: 一', '```', '## 一', '```mermaid', '%% @link-headings', 'flowchart TD', 'A[二]', '```', '## 二');
    const { diagrams } = linkDiagrams(md.parse(src, {}));
    expect(diagrams.map((d) => d.kind)).toEqual(['sequence', 'flowchart']);
    expect(diagrams[0].rangeEnd).toBe(diagrams[1].fenceIndex);
    expect(diagrams.map((d) => d.messages[0].target)).toEqual([hid('一'), hid('二')]);
  });

  it('words the flowchart warnings for flowcharts', () => {
    const src = doc('```mermaid', 'flowchart TD', '%% @ref x', 'A[a]', '```', '```mermaid', '%% @link-headings', 'flowchart TD', '%% @ref 無い', 'B[b]', '```');
    expect(linkDiagrams(md.parse(src, {})).warnings.map((w) => w.message)).toEqual([
      '@ref is ignored because the flowchart has no "%% @link-headings" marker.',
      '@ref target heading "無い" was not found after the flowchart.',
    ]);
  });

  it('links the entities of an ER diagram and the states of a state diagram', () => {
    const src = doc(
      '```mermaid', '%% @link-headings', 'erDiagram', '  CUSTOMER ||--o{ ORDER : places', '  %% @ref 明細テーブル', '  ITEM["明細"] {', '    int id', '  }', '```',
      '## CUSTOMER', '## 明細テーブル', '## 予備',
      '```mermaid', '%% @link-headings', 'stateDiagram-v2', '  direction LR', '  [*] --> Idle', '  state "実行中" as Running {', '    [*] --> 受付', '  }', '  Idle --> Running : 開始', '```',
      '## Idle', '## 実行中',
    );
    const tokens = md.parse(src, {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(warnings).toEqual([]);
    expect(diagrams.map((d) => [d.kind, d.paired, d.stacked])).toEqual([
      ['er', true, false],
      ['state', true, true],
    ]);
    const [er, state] = diagrams;
    expect(er.messages.map((m) => [m.nodeId, m.target, m.unlinked])).toEqual([
      ['CUSTOMER', hid('CUSTOMER'), undefined],
      // Entities and states without a label of their own are steps too.
      ['ORDER', undefined, true],
      ['ITEM', hid('明細テーブル'), undefined],
    ]);
    expect(er.unlinkedHeadings.map((i) => tokens[i].attrGet('id'))).toEqual([hid('予備')]);
    expect(er.rangeEnd).toBe(state.fenceIndex);
    expect(state.messages.map((m) => [m.nodeId, m.target, m.unlinked])).toEqual([
      ['Idle', hid('Idle'), undefined],
      ['Running', hid('実行中'), undefined],
      ['受付', undefined, true],
    ]);
  });

  it('words the warnings for ER diagrams and state diagrams', () => {
    const src = doc(
      '```mermaid', 'erDiagram', '%% @ref x', 'A ||--o{ B : has', '```',
      '```mermaid', '%% @link-headings', 'stateDiagram-v2', '%% @ref 無い', 'S1 --> S2', '```',
      '- ```mermaid', '  %% @link-headings', '  erDiagram', '  A', '  ```',
    );
    expect(linkDiagrams(md.parse(src, {})).warnings.map((w) => w.message)).toEqual([
      '@ref is ignored because the ER diagram has no "%% @link-headings" marker.',
      '@ref target heading "無い" was not found after the state diagram.',
      '@link-headings is ignored for an ER diagram inside a list or blockquote.',
    ]);
  });

  it('collects the unlinked headings at the level most linked headings have', () => {
    const src = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: 一', 'B->>C: 二', '%% @ref 概要', 'C-->>A: 応答', 'A->>A: 無し', '```',
      '# 概要', '## 一', '### 詳細', '## 二', '#### 深い', '## 三', '> ## 引用', '',
      '<!-- link-headings:end -->',
      '## 範囲外',
    );
    const tokens = md.parse(src, {});
    const [d] = linkDiagrams(tokens).diagrams;
    // `# 概要` is linked by @ref but does not change the step level; headings in blockquotes and after the end marker are ignored
    expect(d.unlinkedHeadings.map((i) => tokens[i].attrGet('id'))).toEqual([hid('三')]);
    expect(d.messages.map((m) => m.unlinked)).toEqual([undefined, undefined, undefined, true]);
  });

  it('marks nothing in a diagram without any link', () => {
    const tokens = md.parse(doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: x', '```', '## 見出し'), {});
    const [d] = linkDiagrams(tokens).diagrams;
    expect(d.unlinkedHeadings).toEqual([]);
    expect(d.messages[0].unlinked).toBeUndefined();
  });
});

describe('numbered headings', () => {
  const src = doc(
    '```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', 'A->>B: 取得', 'B-->>A: 結果', 'A->>A: 保存', '```',
    '## 1. 取得', '## 2) 結果', '## 保存', '## 4. 保存',
  );

  it('links arrows to headings without their step number and prefers exact matches', () => {
    const tokens = md.parse(src, {});
    const { diagrams } = linkDiagrams(tokens);
    expect(diagrams[0].messages.map((m) => [m.number, m.target])).toEqual([
      [1, hid('1. 取得')],
      [2, hid('2) 結果')],
      [3, hid('保存')],
    ]);
  });

  it('links a numbered heading even when its number differs from the arrow number', () => {
    const tokens = md.parse(src.replace('## 2) 結果', '## 5) 結果'), {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(diagrams[0].messages[1].target).toBe(hid('5) 結果'));
    expect(warnings).toEqual([]);
  });

  it('tells whether the heading already shows the arrow number', () => {
    const tokens = md.parse(src.replace('## 2) 結果', '## 5) 結果'), {});
    expect(linkDiagrams(tokens).diagrams[0].messages.map((m) => m.numberInHeading)).toEqual([true, false, undefined]);
  });

  it('compares the numbers as numbers', () => {
    const tokens = md.parse(src.replace('## 1. 取得', '## 01. 取得'), {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(diagrams[0].messages[0].numberInHeading).toBe(true);
    expect(warnings).toEqual([]);
  });

  it('picks the heading with the arrow number among headings with the same text', () => {
    const tokens = md.parse(doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', 'A->>B: 取得', 'B->>C: 取得', '```', '## 1. 取得', '## 2. 取得'), {});
    const { diagrams, warnings } = linkDiagrams(tokens);
    expect(diagrams[0].messages.map((m) => m.target)).toEqual([hid('1. 取得'), hid('2. 取得')]);
    expect(warnings).toEqual([]);
  });

  it('keeps the return on the call heading among headings with the same text', () => {
    const { diagrams, warnings } = linkDiagrams(md.parse(doc(REF_PAIR, '## 1. 取得', '## 2. 取得'), {}));
    expect(diagrams[0].messages.map((m) => [m.target, m.numberInHeading])).toEqual([
      [hid('1. 取得'), true],
      [hid('1. 取得'), false],
    ]);
    expect(warnings).toEqual([]);
  });
});

describe('renderDocument', () => {
  it('sends both arrow numbers to the same heading for @ref-pair', () => {
    const html = renderDocument(md, doc(REF_PAIR, '## 取得'));
    expect(html).toContain('&quot;number&quot;:1,&quot;target&quot;:&quot;sn-取得&quot;');
    expect(html).toContain('&quot;number&quot;:2,&quot;target&quot;:&quot;sn-取得&quot;');
  });

  it('wraps paired diagrams and their overview', () => {
    const html = renderDocument(md, SAMPLE);
    const pairStart = html.indexOf('<div class="seqnotes-pair"');
    expect(pairStart).toBeGreaterThan(html.indexOf('<h1 id="sn-シーケンス"'));
    expect(html.indexOf('<div class="seqnotes-seq-col">')).toBeGreaterThan(pairStart);
    const overview = html.indexOf('<div class="seqnotes-overview-col">');
    expect(html.indexOf('<h1 id="sn-処理概要" data-line="11">')).toBeGreaterThan(overview);
    // content after the end marker is outside the pair
    expect(html.lastIndexOf('</div>', html.indexOf('<h1 id="sn-補足"'))).toBeGreaterThan(overview);
    expect(html).toMatch(/<div class="seqnotes-mermaid" data-line="2" data-seqnotes-meta="\{&quot;id&quot;:0,/);
  });

  it('marks the unlinked headings', () => {
    const html = renderDocument(md, doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: 一', '```', '## 一', '## 二'));
    expect(html).toContain('<h2 id="sn-一" data-line="5">');
    expect(html).toMatch(/<h2 id="sn-二" data-line="6" class="seqnotes-unlinked" title="[^"]+" data-seqnotes-mark="no arrow">/);
  });

  it('renders flowcharts with their node ids and stacks horizontal ones', () => {
    const html = renderDocument(md, doc('```mermaid', '%% @link-headings', 'graph LR', 'A[一] --> B[二]', '```', '## 一', '## 予備'));
    expect(html).toContain('<div class="seqnotes-pair seqnotes-pair-stacked" data-diagram="0">');
    expect(html).toContain('&quot;kind&quot;:&quot;flowchart&quot;');
    expect(html).toContain('&quot;nodeId&quot;:&quot;A&quot;');
    expect(html).toMatch(/<h2 id="sn-予備" data-line="6" class="seqnotes-unlinked" title="No node in the flowchart is linked to this heading." data-seqnotes-mark="no node">/);
    expect(renderDocument(md, doc('```mermaid', '%% @link-headings', 'graph TD', 'A[一]', '```', '## 一'))).toContain('<div class="seqnotes-pair" data-diagram="0">');
  });

  it('marks the unlinked headings of ER diagrams and state diagrams with their words', () => {
    const er = renderDocument(md, doc('```mermaid', '%% @link-headings', 'erDiagram', 'A ||--o{ B : has', '```', '## A', '## 予備'));
    expect(er).toContain('&quot;kind&quot;:&quot;er&quot;');
    expect(er).toMatch(/<h2 id="sn-予備" data-line="6" class="seqnotes-unlinked" title="No entity in the ER diagram is linked to this heading." data-seqnotes-mark="no entity">/);
    const state = renderDocument(md, doc('```mermaid', '%% @link-headings', 'stateDiagram', 'A --> B', '```', '## A', '## 予備'));
    expect(state).toContain('&quot;kind&quot;:&quot;state&quot;');
    expect(state).toMatch(/<h2 id="sn-予備" data-line="6" class="seqnotes-unlinked" title="No state in the state diagram is linked to this heading." data-seqnotes-mark="no state">/);
  });

  it('leaves out the warnings, marks and source lines for an export', () => {
    const src = doc('---', 'title: T', '---', '```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: 一', '%% @ref 無い', 'A->>B: 二', '```', '## 一', '## 三');
    const html = renderDocument(md, src, { forExport: true });
    expect(html).not.toContain('seqnotes-warnings');
    expect(html).not.toContain('seqnotes-unlinked');
    expect(html).not.toContain('data-line');
    expect(html).not.toContain('unlinked&quot;');
    expect(html).toContain('<table class="seqnotes-front-matter">');
    expect(html).toContain('<div class="seqnotes-mermaid" data-seqnotes-meta=');
    expect(html).toContain('<h2 id="sn-三">三</h2>');
    // The preview still has them.
    expect(renderDocument(md, src)).toContain('unlinked&quot;:true');
  });

  it('leaves out the autonumber numbers when headingNumbers is false', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', 'A->>B: 一', '```', '## 一');
    expect(renderDocument(md, src)).toContain('&quot;number&quot;:1');
    expect(renderDocument(md, src, { headingNumbers: false })).not.toContain('&quot;number&quot;');
  });

  it('shows the range of the numbers of the sequence diagrams of a sequence split into several', () => {
    const fence = (autonumber: string, ...arrows: string[]): string[] => ['```mermaid', '%% @link-headings', 'sequenceDiagram', autonumber, ...arrows.map((a) => `A->>B: ${a}`), '```', ...arrows.map((a) => `## ${a}`)];
    const ranges = (html: string): string[] => [...html.matchAll(/<div class="seqnotes-number-range">([^<]*)<\/div>/g)].map((m) => m[1]);
    const split = doc(...fence('autonumber', '一', '二'), ...fence('autonumber 3', '三'), ...fence('%% none', '四'), ...fence('autonumber 10 5', '五', '六', '七'));
    expect(ranges(renderDocument(md, split))).toEqual(['Numbers 1–2', 'Number 3', 'Numbers 10–20']);
    expect(ranges(renderDocument(md, split, { forExport: true, headingNumbers: false }))).toEqual(['Numbers 1–2', 'Number 3', 'Numbers 10–20']);
    expect(renderDocument(md, split, { t: (m, ...args) => `${m}|${args.join(',')}` })).toContain('<div class="seqnotes-number-range">Numbers {0}–{1}|1,2</div>');
    // A single diagram with numbers, or diagrams numbered on their own.
    expect(ranges(renderDocument(md, doc(...fence('autonumber 3', '一', '二'), ...fence('%% none', '三'))))).toEqual([]);
    expect(ranges(renderDocument(md, doc(...fence('autonumber', '一', '二'), ...fence('autonumber 1', '三'))))).toEqual([]);
    // A first diagram starting above 1 continues nothing.
    expect(ranges(renderDocument(md, doc(...fence('autonumber 100', '一', '二'), ...fence('autonumber', '三'))))).toEqual([]);
    // Not a range for a diagram that numbers its arrows again.
    const third = fence('autonumber', '三', '四');
    third.splice(third.indexOf('A->>B: 四'), 0, 'autonumber 1');
    const restarted = doc(...fence('autonumber', '一'), ...fence('autonumber 2', '二'), ...third);
    expect(ranges(renderDocument(md, restarted))).toEqual(['Number 1', 'Number 2']);
  });

  it('uses drawn arrows for the number range on a split sequence diagram', () => {
    const src = doc(
      '```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber', 'A->>B: First; B->>A: Second',
      '# A->>B: Disabled', 'autonumber 50', '```', '## First', '## Second',
      '```mermaid', '%% @link-headings', 'sequenceDiagram', 'autonumber 3', 'A->>B: Third', '```', '## Third',
    );
    const html = renderDocument(md, src, { forExport: true });
    expect([...html.matchAll(/seqnotes-number-range">([^<]*)/g)].map((m) => m[1])).toEqual(['Numbers 1–2', 'Number 3']);
  });

  it('escapes the mermaid source and embedded metadata', () => {
    const html = renderDocument(md, doc('```mermaid', 'sequenceDiagram', 'A->>B: "</pre><b>', '```'));
    expect(html).not.toMatch(/<b>/);
    expect(html).toContain('A-&gt;&gt;B: &quot;&lt;/pre&gt;&lt;b&gt;');
    expect(html).toContain('&quot;text&quot;:&quot;\\&quot;&lt;/pre&gt;&lt;b&gt;&quot;');
  });

  it('breaks the long labels of the arrows of the sequence diagrams into lines', () => {
    const src = doc('```mermaid', 'sequenceDiagram', 'A->>B: オーソリを取消してから注文をキャンセル済みで保存', '```');
    expect(renderDocument(md, src)).toContain('A-&gt;&gt;B: オーソリを取消してから注&lt;br&gt;文をキャンセル済みで保存');
    expect(renderDocument(md, src, { messageWrapWidth: 0 })).toContain('A-&gt;&gt;B: オーソリを取消してから注文をキャンセル済みで保存');
  });

  it('adds data-line to blocks and rewrites image sources', () => {
    const html = renderDocument(md, doc('para', '', '![x](img/a.png)'), { resolveResource: (s) => `res:${s}` });
    expect(html).toContain('<p data-line="0">para</p>');
    expect(html).toContain('src="res:img/a.png"');
  });

  it('rewrites the image sources of raw HTML', () => {
    const src = doc(
      '<p>',
      '  <img src="docs/a.webp" alt="A" width="49%">',
      "  <IMG alt='x > y' SRC='b.png'>",
      '</p>',
      '',
      'text <img src=c.png data-src="d.png"> <a href="e.md">e</a> <img data-src="f.png">',
      '',
      '<img src="g.png?a=1&amp;b=&quot;2&quot;">',
      '',
      '<p><img alt="see src=x" src="h.png"> <img/src="i.png"> <img-card src="j.png"></img-card></p>',
      '',
      '<!-- <img src="k.png"> -->',
      '',
      '<img src="caf&eacute;\\_&#x41;.png">',
      '',
      '<textarea>',
      '<img src="l.png">',
      '</textarea>',
      '',
      'text <textarea><img src="m.png"></textarea> <img src="n.png">',
    );
    const seen: string[] = [];
    const html = renderDocument(md, src, { resolveResource: (s) => (seen.push(s), `res:${s}`) });
    expect(seen).toEqual(['docs/a.webp', 'b.png', 'c.png', 'g.png?a=1&b="2"', 'h.png', 'i.png', 'café\\_A.png', 'n.png']);
    expect(html).toContain('<img src="res:docs/a.webp" alt="A" width="49%">');
    expect(html).toContain('<IMG alt=\'x > y\' SRC="res:b.png">');
    expect(html).toContain('<img src="res:c.png" data-src="d.png">');
    expect(html).toContain('<a href="e.md">e</a> <img data-src="f.png">');
    expect(html).toContain('<img src="res:g.png?a=1&amp;b=&quot;2&quot;">');
    expect(html).toContain('<p><img alt="see src=x" src="res:h.png"> <img/src="res:i.png"> <img-card src="j.png">');
    expect(html).toContain('<!-- <img src="k.png"> -->');
    expect(html).toContain('<textarea>\n<img src="l.png">\n</textarea>');
    expect(html).toContain('<textarea><img src="m.png"></textarea> <img src="res:n.png">');
  });

  it('tells the images inside a textarea of a long paragraph with many inline tags, in linear time', () => {
    const spans = Array.from({ length: 4000 }, (_, i) => `<span>${i}</span>`).join(' ');
    const src = `${spans} <textarea><img src="m.png"></textarea> <img src="n.png"> <textarea>x</textarea> <img src="o.png">`;
    const seen: string[] = [];
    const started = performance.now();
    const html = renderDocument(md, src, { resolveResource: (s) => (seen.push(s), `res:${s}`) });
    expect(seen).toEqual(['n.png', 'o.png']);
    expect(html).toContain('<textarea><img src="m.png"></textarea> <img src="res:n.png">');
    // Quadratic in the number of inline tags, it took about three seconds.
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('renders footnotes at the end, outside the pairs and without data-line', () => {
    const html = renderDocument(md, doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: 一', '```', '## 一', '', '本文[^1]', '', '[^1]: 注釈', '', 'その後'));
    expect(html).toContain('<sup class="footnote-ref"><a href="#fn1" id="fnref1">[1]</a></sup>');
    const footnotes = html.indexOf('<section class="footnotes">');
    expect(footnotes).toBeGreaterThan(html.lastIndexOf('</div>'));
    expect(html.slice(footnotes)).toContain('<li id="fn1" class="footnote-item"><p>注釈 <a href="#fnref1" class="footnote-backref">');
    expect(html.slice(footnotes)).not.toContain('data-line');
    // The text after the definition is still in the overview.
    expect(html.indexOf('<p data-line="11">その後</p>')).toBeLessThan(html.lastIndexOf('</div>'));
  });

  it('keeps the data-line of a mermaid diagram in a footnote out of the document order', () => {
    const html = renderDocument(md, doc('本文[^1]', '', '[^1]: 注釈', '', '    ```mermaid', '    sequenceDiagram', '    A->>B: x', '    ```', '', '後'));
    expect(html).toContain('<div class="seqnotes-mermaid" data-seqnotes-meta=');
    expect(html).not.toMatch(/seqnotes-mermaid" data-line/);
  });

  it('leaves the footnote references out of the heading ids', () => {
    const html = renderDocument(md, doc('## Update password[^race]', '', '[^race]: 注釈', '', '## A [^x]', '', '## Inline^[注釈]'));
    expect(html).toContain('<h2 id="sn-update-password" data-line="0">');
    // Not a footnote without its definition.
    expect(html).toContain('<h2 id="sn-a-x" data-line="4">');
    expect(html).toContain('<h2 id="sn-inline" data-line="6">');
  });

  it('makes heading ids unique, including against literal suffixed headings', () => {
    const html = renderDocument(md, doc('## A', '## A', '## A-1', '## Title'));
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['sn-a', 'sn-a-1', 'sn-a-1-1', 'sn-title']);
  });

  it('puts warnings above the content without data-line', () => {
    const html = renderDocument(md, doc('para', '', '```mermaid', 'sequenceDiagram', '%% @link-headings', '%% @ref 無い', 'A->>B: x', '```'));
    expect(html).toMatch(/^<div class="seqnotes-warnings" data-seqnotes-key="[^"]+"><p data-seqnotes-jump="5">/);
    expect(html.indexOf('data-line')).toBeGreaterThan(html.indexOf('</div>'));
  });

  it('keys the warnings by their messages, without the line numbers', () => {
    const src = doc('```mermaid', 'sequenceDiagram', '%% @link-headings', '%% @ref 無い', 'A->>B: x', '```');
    const key = (html: string): string | undefined => /data-seqnotes-key="([^"]*)"/.exec(html)?.[1];
    expect(key(renderDocument(md, src))).toBe('@ref target heading &quot;無い&quot; was not found after the sequence diagram.');
    expect(key(renderDocument(md, doc('para', '', src)))).toBe(key(renderDocument(md, src)));
    expect(renderDocument(md, doc('para'))).not.toContain('seqnotes-warnings');
  });

  it('translates the warnings and marks with env.t', () => {
    const t = (message: string, ...args: (string | number)[]): string => `[${message}|${args.join('|')}]`;
    const html = renderDocument(
      md,
      doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: 一', '%% @ref 無い', 'A->>B: 二', '```', '## 一', '## 三'),
      { t },
    );
    expect(html).toContain(
      '<p data-seqnotes-jump="4">[⚠ Line {0}: {1}|5|[@ref target heading &quot;{0}&quot; was not found after the sequence diagram.|無い]]</p>',
    );
    expect(html).toContain('title="[No arrow in the sequence diagram is linked to this heading.|]" data-seqnotes-mark="[no arrow|]"');
  });
});

describe('note jumps', () => {
  const JUMPS = doc(
    '```mermaid',
    '%% @link-headings',
    'sequenceDiagram',
    'C->>S: 要求',
    'Note over S: 503 → Ⓒ エラー応答',
    'alt 正常',
    '  Note over S: Ⓑ',
    '  S->>S: 正常応答作成',
    'else Ⓒ エラー',
    '  S->>S: 未定義の処理',
    '  S->>S: エラー応答作成',
    'end',
    '```',
    '## 要求',
    '## 正常応答作成',
    '## エラー応答作成',
  );

  it('gives the labels the step of the first linked arrow of their sections', () => {
    const { diagrams, warnings } = linkDiagrams(md.parse(JUMPS, {}));
    expect(warnings).toEqual([]);
    const [d] = diagrams;
    expect(d.anchors?.map((a) => [a.name, a.firstTarget])).toEqual([
      ['Ⓑ', hid('正常応答作成')],
      ['Ⓒ', hid('エラー応答作成')],
    ]);
    expect(d.notes?.map((n) => n.goto ?? n.anchor)).toEqual(['Ⓒ', 'Ⓑ']);
  });

  it('puts the notes and labels into the data of the diagram', () => {
    const html = renderDocument(md, JUMPS);
    expect(html).toContain('&quot;notes&quot;:[{&quot;index&quot;:0,&quot;line&quot;:4,&quot;text&quot;:&quot;503 → Ⓒ エラー応答&quot;,&quot;goto&quot;:&quot;Ⓒ&quot;}');
    expect(html).toContain('{&quot;name&quot;:&quot;Ⓒ&quot;,&quot;title&quot;:&quot;Ⓒ エラー&quot;,&quot;occurrence&quot;:0,&quot;section&quot;:{&quot;block&quot;:0,&quot;index&quot;:1},&quot;firstTarget&quot;:&quot;sn-エラー応答作成&quot;}');
    expect(html).toContain('&quot;jumpTitles&quot;:{&quot;goto&quot;:&quot;Go to {0}&quot;');
    // Without a note that labels or jumps, nothing is added.
    expect(renderDocument(md, doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'Note over A: メモ', 'A->>B: 一', '```', '## 一'))).not.toContain('notes&quot;');
  });

  it('includes the fragment structure and positions of conditions that change when Mermaid draws them', () => {
    const src = doc(
      '```mermaid', '---', 'config:', '  markdownAlwaysOn: true', '---', '%% @link-headings', 'sequenceDiagram',
      'Note over A: Go to Ⓐ or Ⓑ',
      'rect rgb(0, 0, 0)',
      'alt', 'loop Ⓐ Error\\nDetails', 'A->>B: First', 'end',
      'else', 'A->>B: Second', 'else Ⓑ **Error**', 'A->>B: Third', 'end', 'end',
      '```', '## First', '## Second', '## Third',
    );
    const html = renderDocument(md, src);
    const meta = JSON.parse(html.match(/data-seqnotes-meta="([^"]*)"/)![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    expect(meta.fragments).toEqual([
      { block: 1, kind: 'alt', sectionCount: 2 },
      { block: 2, kind: 'loop', sectionCount: 0 },
    ]);
    expect(meta.anchors.map(({ name, section, firstTarget }: { name: string; section: unknown; firstTarget: string }) => ({ name, section, firstTarget }))).toEqual([
      { name: 'Ⓐ', section: { block: 2, index: 0 }, firstTarget: hid('First') },
      { name: 'Ⓑ', section: { block: 1, index: 2 }, firstTarget: hid('Third') },
    ]);
  });

  it('warns about labels defined twice, unknown @goto labels and stray directives', () => {
    const src = doc(
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      'Note over A: Ⓐ',
      'Note over A: Ⓐ',
      '%% @goto Ⓩ',
      'Note over A: 未定義へ',
      '%% @anchor X',
      'A->>B: 一',
      '```',
      '## 一',
    );
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(warnings.map((w) => [w.line, w.message])).toEqual([
      [4, 'Label "Ⓐ" is already defined in the sequence diagram.'],
      [5, '@goto target label "Ⓩ" was not found in the sequence diagrams of the document.'],
      [7, '@anchor is ignored because the next line is not a note or a section of a block with a condition (alt, else, …).'],
    ]);
    expect(diagrams[0].anchors?.map((a) => a.name)).toEqual(['Ⓐ']);
    expect(diagrams[0].notes?.map((n) => [n.anchor, n.goto])).toEqual([['Ⓐ', undefined], [undefined, undefined], [undefined, undefined]]);
  });

  /** Three diagrams: the first jumps to labels of the others, which both label `共通`. */
  const SPLIT = doc(
    '```mermaid',
    '%% @link-headings',
    'sequenceDiagram',
    'C->>API: 注文登録',
    '%% @goto 決済処理',
    'Note over C,API: → 決済処理へ続く',
    '%% @goto 共通',
    'Note over C,API: 共通へ',
    '%% @goto Ⓑ',
    'Note over C,API: 自分の Ⓑ へ',
    'Note over C: Ⓑ',
    '```',
    '## 注文登録',
    '```mermaid',
    '%% @link-headings',
    'sequenceDiagram',
    '%% @anchor 決済処理',
    'alt 決済処理',
    '  API->>Pay: 与信',
    'end',
    '%% @anchor 共通',
    'Note over API: 共通',
    'Note over API: Ⓑ',
    '```',
    '## 与信',
    '```mermaid',
    '%% @link-headings',
    'sequenceDiagram',
    '%% @anchor 共通',
    'Note over API: 共通',
    'API->>DB: 保存',
    '```',
    '## 保存',
  );

  it('jumps to the label of another diagram of the document, preferring one of its own diagram', () => {
    const { diagrams, warnings } = linkDiagrams(md.parse(SPLIT, {}));
    expect(warnings.map((w) => [w.line, w.message])).toEqual([
      [6, '@goto target label "共通" is defined in more than one other sequence diagram. Name the label to jump to uniquely with @anchor.'],
    ]);
    expect(diagrams[0].notes?.map((n) => [n.goto, n.gotoDiagram])).toEqual([
      ['決済処理', 1],
      [undefined, undefined],
      ['Ⓑ', undefined],
      [undefined, undefined],
    ]);
    expect(diagrams[1].anchors?.map((a) => [a.name, a.jumpedFrom, a.firstTarget])).toEqual([
      ['決済処理', true, hid('与信')],
      ['共通', undefined, undefined],
      ['Ⓑ', undefined, undefined],
    ]);
    expect(diagrams[2].anchors?.map((a) => [a.name, a.jumpedFrom])).toEqual([['共通', undefined]]);
  });

  it('puts the jumps between diagrams into their data', () => {
    const html = renderDocument(md, SPLIT);
    expect(html).toContain('&quot;goto&quot;:&quot;決済処理&quot;,&quot;gotoDiagram&quot;:1}');
    expect(html).toContain('{&quot;name&quot;:&quot;決済処理&quot;,&quot;title&quot;:&quot;決済処理&quot;,&quot;occurrence&quot;:0,&quot;section&quot;:{&quot;block&quot;:0,&quot;index&quot;:0},&quot;firstTarget&quot;:&quot;sn-与信&quot;,&quot;jumpedFrom&quot;:true}');
    // A diagram with only a block label that another diagram jumps to has the data of its labels.
    const blockOnly = doc(
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      '%% @goto 決済処理',
      'Note over C: 決済へ',
      '```',
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      '%% @anchor 決済処理',
      'alt 決済処理',
      '  API->>Pay: 与信',
      'end',
      '```',
      '## 与信',
    );
    const metas = [...renderDocument(md, blockOnly).matchAll(/data-seqnotes-meta="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')));
    expect(metas[1].anchors).toEqual([{ name: '決済処理', title: '決済処理', occurrence: 0, section: { block: 0, index: 0 }, firstTarget: 'sn-与信', jumpedFrom: true }]);
    expect(metas[1].notes).toEqual([]);
  });

  it('does not jump to the labels of a diagram inside a list or without the marker', () => {
    const src = doc(
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      '%% @goto X',
      'Note over C: X へ',
      '```',
      '- item',
      '',
      '  ```mermaid',
      '  %% @link-headings',
      '  sequenceDiagram',
      '  Note over A: X',
      '  ```',
      '',
      '```mermaid',
      'sequenceDiagram',
      'Note over A: X',
      '```',
    );
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(warnings.map((w) => [w.line, w.message])).toEqual([
      [3, '@goto target label "X" was not found in the sequence diagrams of the document.'],
      [9, '@link-headings is ignored for a sequence diagram inside a list or blockquote.'],
    ]);
    expect(diagrams[0].notes?.[0].goto).toBeUndefined();
  });

  it('ignores the notes of a diagram inside a list, for which only the marker is reported', () => {
    const src = doc('- item', '', '  ```mermaid', '  %% @link-headings', '  sequenceDiagram', '  %% @goto Ⓩ', '  Note over A: Ⓐ', '  ```');
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(warnings.map((w) => w.message)).toEqual(['@link-headings is ignored for a sequence diagram inside a list or blockquote.']);
    expect(diagrams[0].notes).toBeUndefined();
    expect(diagrams[0].anchors).toBeUndefined();
  });

  it('ignores the notes of a diagram without the marker, warning about its directives', () => {
    const src = doc('```mermaid', 'sequenceDiagram', '%% @anchor X', 'Note over A: x', 'Note over A: Ⓐ', 'Note over A: → Ⓐ', '```');
    const { diagrams, warnings } = linkDiagrams(md.parse(src, {}));
    expect(warnings.map((w) => [w.line, w.message])).toEqual([[2, '@anchor and @goto are ignored because the sequence diagram has no "%% @link-headings" marker.']]);
    expect(diagrams[0].notes).toBeUndefined();
  });
});

describe('resolveLink', () => {
  const exported = (path: string): string | undefined => (path.startsWith('missing') ? undefined : `out/${path.replace(/\.(md|markdown)$/, '.html')}`);

  it('rewrites the Markdown links to local files, keeping their query and fragment', () => {
    const html = renderDocument(md, doc('[a](a.md) [b](sub/b.markdown#%E6%A6%82%E8%A6%81) [c](c.md?plain=1#x) [pdf](spec.pdf#page=2)'), { resolveLink: exported });
    expect(html).toContain('href="out/a.html"');
    expect(html).toContain('href="out/sub/b.html#%E6%A6%82%E8%A6%81"');
    expect(html).toContain('href="out/c.html?plain=1#x"');
    expect(html).toContain('href="out/spec.pdf#page=2"');
  });

  it('gives the decoded path', () => {
    const paths: string[] = [];
    renderDocument(md, doc('[a](%E8%A8%AD%E8%A8%88.md)'), { resolveLink: (path: string) => (paths.push(path), undefined) });
    expect(paths).toEqual(['設計.md']);
  });

  it('leaves URLs, fragments, links written in HTML and those the host does not rewrite as they are', () => {
    const html = renderDocument(
      md,
      doc('[web](https://example.com/a.md) [here](#a) [missing](missing.md) <a href="raw.md">raw</a>', '', '![img](a.png)'),
      { resolveLink: exported },
    );
    expect(html).toContain('href="https://example.com/a.md"');
    expect(html).toContain('href="#a"');
    expect(html).toContain('href="missing.md"');
    expect(html).toContain('href="raw.md"');
    expect(html).toContain('src="a.png"');
  });

  it('leaves the links as they are without it', () => {
    expect(renderDocument(md, doc('[a](a.md#x)'))).toContain('href="a.md#x"');
  });
});
