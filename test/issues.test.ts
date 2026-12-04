import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { collectIssues } from '../src/authoring/issues';
import { createMarkdown } from '../src/markdown/render';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');

describe('collectIssues', () => {
  it('reports nothing for a fully linked document', () => {
    const src = doc(
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      '    Auth->>DB: ユーザー取得',
      '    %% @ref トークン発行',
      '    Auth-->>API: トークンを返す',
      '```',
      '',
      '## ユーザー取得',
      '',
      '## 2. トークン発行',
    );
    expect(collectIssues(md, src)).toEqual([]);
  });

  it('reports link warnings, unlinked arrows and unlinked headings by line', () => {
    const src = doc(
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      '    A->>B: 一',
      '    A->>B: 二<br/>行目',
      '    %% @ref ない見出し',
      '    A->>B: 三',
      '```',
      '',
      '## 一',
      '',
      '## 余分な見出し',
    );
    expect(collectIssues(md, src)).toEqual([
      { line: 4, severity: 'info', message: 'Arrow "二 行目" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the arrow.' },
      { line: 5, severity: 'warning', message: '@ref target heading "ない見出し" was not found after the sequence diagram.' },
      { line: 6, severity: 'info', message: 'Arrow "三" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the arrow.' },
      { line: 11, severity: 'info', message: 'No arrow in the sequence diagram is linked to heading "余分な見出し".' },
    ]);
  });

  it('reports a marked diagram without any link once, at the fence', () => {
    const src = doc('# 図', '', '```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '```', '', '## 別の見出し');
    expect(collectIssues(md, src)).toEqual([
      {
        line: 2,
        severity: 'info',
        message: 'No arrow in the sequence diagram is linked to a heading. Write the steps as headings after the diagram, with the same text as the arrows.',
      },
    ]);
  });

  it('leaves a diagram whose only links are broken @refs to their warnings', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    %% @ref ない', '    A->>B: 一', '```');
    expect(collectIssues(md, src).map((i) => i.severity)).toEqual(['warning']);
  });

  it('reports a missing @ref-pair heading once, on the directive', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '%% @ref-pair Missing', 'A->>B: call', 'B-->>A: return', '```');
    expect(collectIssues(md, src)).toEqual([
      { line: 3, severity: 'warning', message: '@ref target heading "Missing" was not found after the sequence diagram.' },
    ]);
  });

  it('reports a missing return on the @ref-pair directive', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '%% @ref-pair Call', 'A->>B: call', '```', '## Call');
    expect(collectIssues(md, src)).toEqual([
      { line: 3, severity: 'warning', message: '@ref-pair "Call" has no arrow back (with the participants swapped) after its arrow in the sequence diagram.' },
    ]);
  });

  it('reports a trailing @ref-pair when there is no arrow to attach it to', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', 'A->>B: Call', '%% @ref-pair Missing', '```', '## Call');
    expect(collectIssues(md, src)).toEqual([
      { line: 4, severity: 'warning', message: '@ref-pair "Missing" has no following arrow in the sequence diagram.' },
    ]);
    expect(collectIssues(md, src.replace('%% @link-headings', ''))).toEqual([
      { line: 4, severity: 'warning', message: '@ref is ignored because the sequence diagram has no "%% @link-headings" marker.' },
    ]);
  });

  it.each([true, false])('reports @ref-pair without a marker once, with a return present: %s', (hasReturn) => {
    const src = doc('```mermaid', 'sequenceDiagram', '%% @ref-pair Call', 'A->>B: call', ...(hasReturn ? ['B-->>A: return'] : []), '```');
    expect(collectIssues(md, src)).toEqual([
      { line: 2, severity: 'warning', message: '@ref is ignored because the sequence diagram has no "%% @link-headings" marker.' },
    ]);
  });

  it('ignores @ref-pair in a flowchart', () => {
    const src = doc('```mermaid', '%% @link-headings', 'flowchart TD', '%% @ref-pair Missing', 'A[Call]', '```', '## Call');
    expect(collectIssues(md, src)).toEqual([]);
  });

  it('still reports a diagram without links when broken @refs and plain arrows are mixed', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    %% @ref ない', '    A->>B: 一', '    A->>B: 二', '```');
    expect(collectIssues(md, src).map((i) => [i.line, i.severity])).toEqual([
      [0, 'info'],
      [3, 'warning'],
    ]);
  });

  it('does not report unlinked arrows without a label', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '    B-->>A: ', '```', '', '## 一');
    expect(collectIssues(md, src)).toEqual([]);
  });

  it('reports unlinked nodes and headings of a flowchart, but not nodes without a label', () => {
    const src = doc('```mermaid', '%% @link-headings', 'flowchart TD', '    A[一] --> B{二}', '    B --> C', '```', '', '## 一', '## 余分');
    expect(collectIssues(md, src)).toEqual([
      { line: 3, severity: 'info', message: 'Node "二" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the node.' },
      { line: 8, severity: 'info', message: 'No node in the flowchart is linked to heading "余分".' },
    ]);
  });

  it('reports a marked flowchart without any link once, at the fence', () => {
    const src = doc('```mermaid', '%% @link-headings', 'graph LR', '    A[一] --> B[二]', '```', '## 別');
    expect(collectIssues(md, src).map((i) => [i.line, i.message])).toEqual([
      [0, 'No node in the flowchart is linked to a heading. Write the steps as headings after the diagram, with the same text as the nodes.'],
    ]);
  });

  it('reports the unlinked entities and states with their words', () => {
    const er = doc('```mermaid', '%% @link-headings', 'erDiagram', '    CUSTOMER ||--o{ ORDER : places', '```', '', '## CUSTOMER', '## 余分');
    expect(collectIssues(md, er).map((i) => [i.line, i.message])).toEqual([
      [3, 'Entity "ORDER" is not linked to any heading. Add a heading with the same text after the diagram, or write "%% @ref <heading>" above the entity.'],
      [7, 'No entity in the ER diagram is linked to heading "余分".'],
    ]);
    const state = doc('```mermaid', '%% @link-headings', 'stateDiagram-v2', '    [*] --> A', '    A --> B', '```', '## 別');
    expect(collectIssues(md, state).map((i) => [i.line, i.message])).toEqual([
      [0, 'No state in the state diagram is linked to a heading. Write a heading for each state after the diagram, with the same text as the state.'],
    ]);
  });

  it('reports the step headings numbered unlike the autonumber of their arrows', () => {
    const src = doc(
      '```mermaid',
      '%% @link-headings',
      'sequenceDiagram',
      '    autonumber',
      '    A->>B: 一',
      '    A->>B: 二',
      '    %% @ref 二',
      '    B-->>A: 応答',
      '    A->>B: 三',
      '```',
      '',
      '## 1. 一',
      '',
      '## 2. 二',
      '',
      '## 5. 三',
    );
    const t = (message: string, ...args: (string | number)[]): string => `${message}|${args.join(';')}`;
    expect(collectIssues(md, src, t)).toEqual([
      { line: 13, message: expect.stringMatching(/^The number of heading "\{0\}" .*\|2\. 二;2, 3$/), severity: 'info' },
      { line: 15, message: expect.stringMatching(/\|5\. 三;4$/), severity: 'info' },
    ]);
  });

  it('does not report numbered headings without autonumber, of flowcharts or of wireframes', () => {
    const seq = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '```', '', '## 3. 一');
    expect(collectIssues(md, seq)).toEqual([]);
    const flow = doc('```mermaid', '%% @link-headings', 'flowchart TD', '    A[一] --> B[二]', '```', '', '## 3. 一', '', '## 二');
    expect(collectIssues(md, flow)).toEqual([]);
    // The number is part of the text of the arrow or of its @ref.
    const label = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    autonumber', '    A->>B: 2.0 移行', '    %% @ref 5. 応答', '    B-->>A: 応答', '```', '', '## 2.0 移行', '', '## 5. 応答');
    expect(collectIssues(md, label)).toEqual([]);
  });

  describe('autonumber of a sequence split into diagrams', () => {
    /** A part with its diagram (starting with `autonumber`), with the arrows `<name>1`… and their headings. */
    const part = (name: string, autonumber: string, arrows: number, marker = '%% @link-headings'): string[] => {
      const labels = Array.from({ length: arrows }, (_, i) => `${name}${i + 1}`);
      return [`## ${name}`, '', '```mermaid', marker, 'sequenceDiagram', `    ${autonumber}`, ...labels.map((l) => `    A->>B: ${l}`), '```', '', ...labels.map((l) => `### ${l}`), '', '<!-- link-headings:end -->', ''];
    };
    const issues = (...parts: string[][]) => collectIssues(md, doc(...parts.flat()), (m, ...args) => `${m}|${args.join(';')}`);
    const lineOf = (parts: string[][], text: string): number => parts.flat().indexOf(text);

    it('reports a start number that does not continue the diagram before it', () => {
      const parts = [part('一', 'autonumber', 3), part('二', 'autonumber 5', 2), part('三', 'autonumber 6', 2)];
      // The third continues the second as if it were corrected (4, 5): not reported.
      expect(issues(...parts)).toEqual([
        { line: lineOf(parts, '    autonumber 5'), message: expect.stringMatching(/^autonumber \{0\} does not continue .*\|5;4$/), severity: 'warning' },
      ]);
      expect(issues(part('一', 'autonumber', 3), part('二', 'autonumber 4', 2), part('三', 'autonumber 6', 2))).toEqual([]);
    });

    it('follows the arrows added to or removed from the diagrams before', () => {
      const added = [part('一', 'autonumber', 4), part('二', 'autonumber 4', 2), part('三', 'autonumber 6 2', 2)];
      expect(issues(...added).map((i) => [i.line, i.message.split('|')[1]])).toEqual([
        [lineOf(added, '    autonumber 4'), '4;5'],
        [lineOf(added, '    autonumber 6 2'), '6;7'],
      ]);
      const removed = [part('一', 'autonumber 10', 1), part('二', 'autonumber 13', 2)];
      expect(issues(...removed).map((i) => i.message.split('|')[1])).toEqual(['13;11']);
      expect(issues(part('一', 'autonumber 1 0.5', 3), part('二', 'autonumber 2.5', 1))).toEqual([]);
      // A start without a step numbers by 1 again, as mermaid does.
      const stepReset = part('一', 'autonumber 1 2', 2);
      stepReset.splice(stepReset.indexOf('    A->>B: 一2'), 0, '    autonumber 10');
      expect(issues(stepReset, part('二', 'autonumber 11', 1))).toEqual([]);
    });

    it('does not check the diagrams that number their arrows again or have nothing to continue', () => {
      // A single diagram, `autonumber` and `autonumber 1`.
      expect(issues(part('一', 'autonumber 5', 2))).toEqual([]);
      expect(issues(part('一', 'autonumber', 3), part('二', 'autonumber', 2), part('三', 'autonumber 1', 2))).toEqual([]);
      // The diagram before has no numbers, or not at its end.
      expect(issues(part('一', '%% none', 3), part('二', 'autonumber 9', 2))).toEqual([]);
      const off = part('一', 'autonumber', 3);
      off.splice(off.indexOf('```', 3), 0, '    autonumber off');
      expect(issues(off, part('二', 'autonumber 9', 2))).toEqual([]);
      // Not laid out with its overview: neither checked nor continued.
      expect(issues(part('一', 'autonumber', 3), part('二', 'autonumber 9', 2, '%% none'))).toEqual([]);
      expect(issues(part('一', 'autonumber', 3), part('二', 'autonumber 9', 2, '%% none'), part('三', 'autonumber 4', 1))).toEqual([]);
    });

    it('checks the start of the first numbered arrow only', () => {
      const off = part('二', 'autonumber 5', 2);
      off.splice(off.indexOf('    A->>B: 二1'), 0, '    autonumber off');
      expect(issues(part('一', 'autonumber', 2), off)).toEqual([]);
      const later = part('二', '%% none', 2);
      later.splice(later.indexOf('    A->>B: 二2'), 0, '    autonumber 9');
      expect(issues(part('一', 'autonumber', 3), later).map((i) => i.message.split('|')[1])).toEqual(['9;4']);
    });

    it('compares with the sequence diagram before, past the other diagrams', () => {
      const flow = ['## 流れ', '', '```mermaid', '%% @link-headings', 'flowchart TD', '    X[X1] --> Y[Y1]', '```', '', '### X1', '', '### Y1', ''];
      expect(issues(part('一', 'autonumber', 3), flow, part('二', 'autonumber 4', 1))).toEqual([]);
      expect(issues(part('一', 'autonumber', 3), flow, part('二', 'autonumber 5', 1)).map((i) => i.message.split('|')[1])).toEqual(['5;4']);
    });

    it('takes the numbers restarted in the diagram before as they are', () => {
      const restarted = part('一', 'autonumber 5', 2);
      restarted.splice(restarted.indexOf('    A->>B: 一2'), 0, '    autonumber 20');
      // 一1 is 5, 一2 is 20: continued from 21, even when the start 5 is wrong.
      expect(issues(part('〇', 'autonumber', 2), restarted, part('二', 'autonumber 21', 1)).map((i) => i.message.split('|')[1])).toEqual(['5;3']);
    });

    it('requires a drawn number before checking the next diagram', () => {
      const notes = part('一', 'autonumber', 0);
      notes.splice(notes.indexOf('```', 3), 0, '    Note over A: Review');
      const unnumbered = part('二', '%% unnumbered', 1);
      unnumbered.splice(unnumbered.indexOf('```', 3), 0, '    autonumber');
      expect(issues(notes, part('三', 'autonumber 12', 1))).toEqual([]);
      expect(issues(unnumbered, part('三', 'autonumber 12', 1))).toEqual([]);
    });

    it('ignores a trailing reset even while calculating corrected starts for later diagrams', () => {
      const middle = part('二', 'autonumber 5 2', 1);
      middle.splice(middle.indexOf('```', 3), 0, '    autonumber 20 5');
      expect(issues(part('一', 'autonumber', 2), middle, part('三', 'autonumber 5', 1)).map((i) => i.message.split('|')[1])).toEqual(['5;3']);
    });

    it('counts arrows in semicolon-separated statements and skips comments for continuation', () => {
      const first = part('一', 'autonumber', 2);
      const arrow = first.indexOf('    A->>B: 一1');
      first.splice(arrow, 2, '    A->>B: 一1; A->>B: 一2', '    # A->>B: Skipped; A->>B: Skipped');
      expect(issues(first, part('二', 'autonumber 3', 1))).toEqual([]);
      expect(issues(first, part('二', 'autonumber 4', 1)).map((i) => i.message.split('|')[1])).toEqual(['4;3']);
    });
  });

  it('ignores diagrams without the marker', () => {
    expect(collectIssues(md, doc('```mermaid', 'sequenceDiagram', '    A->>B: 一', '```'))).toEqual([]);
  });

  it('passes the messages through the translate function', () => {
    const src = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '    A->>B: 一', '```');
    expect(collectIssues(md, src, (message) => `t:${message}`)[0].message).toMatch(/^t:/);
  });

  it.each(['ai-authoring-guide.md', 'ai-authoring-guide.ja.md'])('reports nothing for the template in docs/%s', (name) => {
    const guide = readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const template = /^````markdown\n([\s\S]*?)^````$/m.exec(guide)?.[1];
    expect(template).toContain('%% @link-headings');
    expect(collectIssues(md, template!)).toEqual([]);
  });
});
