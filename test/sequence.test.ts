import { describe, expect, it } from 'vitest';
import { autonumberStartRange, compactLabel, isSequenceDiagram, normalizeLabel, parseSequence, stripStepNumber, withoutLabelFormatting, type SequenceMessage } from '../src/diagrams/sequence';

/** The messages without their participants and the places of their labels, tested on their own. */
const items = (messages: SequenceMessage[]): Omit<SequenceMessage, 'from' | 'to' | 'textFromLineEnd'>[] =>
  messages.map(({ from: _from, to: _to, textFromLineEnd: _end, ...item }) => item);

describe('isSequenceDiagram', () => {
  it('detects sequenceDiagram after comments and blank lines', () => {
    expect(isSequenceDiagram('%% comment\n\nsequenceDiagram\n  A->>B: hi')).toBe(true);
    expect(isSequenceDiagram('flowchart TD\n  A-->B')).toBe(false);
    expect(isSequenceDiagram('%% @link-headings\nsequenceDiagram')).toBe(true);
  });

  it('skips a leading YAML frontmatter block', () => {
    expect(isSequenceDiagram('---\ntitle: Login\nconfig:\n  theme: dark\n---\nsequenceDiagram\n  A->>B: hi')).toBe(true);
    expect(isSequenceDiagram('---\ntitle: Flow\n---\nflowchart TD')).toBe(false);
  });
});

describe('parseSequence', () => {
  it('extracts messages with document line numbers', () => {
    const src = ['sequenceDiagram', '  actor U as User', '  U->>FE: 入力', '  FE-->>U: 結果'].join('\n');
    expect(items(parseSequence(src, 10).messages)).toEqual([
      { index: 0, line: 12, text: '入力' },
      { index: 1, line: 13, text: '結果' },
    ]);
  });

  it('recognizes all arrow kinds and activation markers', () => {
    const arrows = ['->>', '-->>', '->', '-->', '-x', '--x', '-)', '--)', '<<->>', '<<-->>', '-|\\', '--|/', '/|-', '\\\\--'];
    const src = ['sequenceDiagram', ...arrows.map((a, i) => `A${a}+B: m${i}`)].join('\n');
    expect(parseSequence(src, 0).messages.map((m) => m.text)).toEqual(arrows.map((_, i) => `m${i}`));
  });

  it('skips notes, blocks and other statements', () => {
    const src = [
      'sequenceDiagram',
      '  participant A',
      '  Note over A,B: A->>B: not a message',
      '  alt ok',
      '  A->>B: yes',
      '  else ng',
      '  A-->>B: no',
      '  end',
      '  activate A',
      '  loop every 1m',
      '  A->>A: self',
      '  end',
    ].join('\n');
    expect(parseSequence(src, 0).messages.map((m) => m.text)).toEqual(['yes', 'no', 'self']);
  });

  it('attaches %% @ref to the next message only', () => {
    const src = ['sequenceDiagram', '  %% @ref 認証処理 ', '', '  %% other comment', '  A->>B: auth', '  A->>B: next'].join('\n');
    const { messages } = parseSequence(src, 5);
    expect(messages[0]).toMatchObject({ text: 'auth', ref: '認証処理', refLine: 6 });
    expect(messages[1].ref).toBeUndefined();
  });

  it('links a call and its first reverse arrow, keeping a numeric suffix in the heading', () => {
    const src = [
      'sequenceDiagram', '  %% @ref-pair 手順 2', '  A ->>+ B: request',
      '  B-->>C: unrelated', '  B -->>- A: response', '  B-->>A: another response',
    ].join('\n');
    const { messages, unpairedRefs } = parseSequence(src, 5);
    expect(items(messages)).toEqual([
      { index: 0, line: 7, text: 'request', ref: '手順 2', refLine: 6 },
      { index: 1, line: 8, text: 'unrelated' },
      { index: 2, line: 9, text: 'response', ref: '手順 2', refLine: 6, pairOf: 0 },
      { index: 3, line: 10, text: 'another response' },
    ]);
    expect(unpairedRefs).toBeUndefined();
  });

  it('uses the latest matching call for a return, even when another call is newer', () => {
    const src = [
      'sequenceDiagram',
      '%% @ref-pair Outer', 'A->>B: outer call',
      '%% @ref-pair Inner', 'A->>B: inner call',
      '%% @ref-pair Other', 'B->>C: other call',
      'B-->>A: inner return', 'C-->>B: other return', 'B-->>A: outer return',
    ].join('\n');
    const { messages, unpairedRefs } = parseSequence(src, 0);
    expect(messages.slice(3).map((m) => [m.ref, m.pairOf])).toEqual([['Inner', 1], ['Other', 2], ['Outer', 0]]);
    expect(unpairedRefs).toBeUndefined();
  });

  it.each(['B () -->> A', 'B -->> () A'])('matches the return with a spaced central connection marker: %s', (arrow) => {
    const src = ['sequenceDiagram', '%% @ref-pair Call', 'A->>B: Request', `${arrow}: Response`].join('\n');
    const { messages, unpairedRefs } = parseSequence(src, 0);
    expect(messages[1]).toMatchObject({ ref: 'Call', refLine: 1, pairOf: 0 });
    expect(unpairedRefs).toBeUndefined();
  });

  it.each(['@ref', '@ref-pair'])('lets %s on the return override the call and consumes the pair', (directive) => {
    const src = [
      'sequenceDiagram', '%% @ref-pair Call', 'A->>B: call',
      `%% ${directive} Return`, 'B-->>A: return', 'A->>B: follow-up', 'B-->>A: later return',
    ].join('\n');
    const { messages, unpairedRefs } = parseSequence(src, 0);
    expect(items(messages)[1]).toEqual({ index: 1, line: 4, text: 'return', ref: 'Return', refLine: 3 });
    expect(messages[2].pairOf).toBe(directive === '@ref-pair' ? 1 : undefined);
    expect(messages[3].ref).toBeUndefined();
    expect(unpairedRefs).toBeUndefined();
  });

  it('records the directive of a call whose return is missing', () => {
    const src = ['sequenceDiagram', '%% @ref-pair Call', 'A->>B: call', 'A-->>B: same direction'].join('\n');
    expect(parseSequence(src, 3).unpairedRefs).toEqual([{ line: 4, ref: 'Call' }]);
  });

  it('reads messages from participants named like keywords', () => {
    const src = ['sequenceDiagram', '  %% @ref 送信処理', '  Link->>API: 送信', '  End-->>Box: 完了', '  end'].join('\n');
    expect(items(parseSequence(src, 0).messages)).toEqual([
      { index: 0, line: 2, text: '送信', ref: '送信処理', refLine: 1 },
      { index: 1, line: 3, text: '完了' },
    ]);
  });

  it('distinguishes participant metadata from a spaced return arrow sent by Link', () => {
    const src = ['sequenceDiagram', '%% @ref-pair Call', 'A->>Link: Request', 'link Link: Details ->> Report', 'Link -->> A: Response'].join('\n');
    const { messages, unpairedRefs } = parseSequence(src, 0);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ line: 4, ref: 'Call', pairOf: 0 });
    expect(unpairedRefs).toBeUndefined();
  });

  it('ignores frontmatter lines and keeps document line numbers', () => {
    const src = ['---', 'title: A->>B: not a message', '---', 'sequenceDiagram', 'A->>B: x'].join('\n');
    expect(items(parseSequence(src, 10).messages)).toEqual([{ index: 0, line: 14, text: 'x' }]);
  });

  it('keeps colons inside the label', () => {
    expect(parseSequence('sequenceDiagram\nA->>B: GET /a?x=1: ok', 0).messages[0].text).toBe('GET /a?x=1: ok');
  });

  it('finds the %% @link-headings marker before or after the diagram type', () => {
    expect(parseSequence('%% @link-headings\nsequenceDiagram\nA->>B: x', 3).markerLine).toBe(3);
    const after = parseSequence('sequenceDiagram\n  %%  @link-headings \nA->>B: x', 3);
    expect({ ...after, messages: items(after.messages) }).toEqual({ messages: [{ index: 0, line: 5, text: 'x' }], participants: [{ id: 'A', display: 'A', line: 5, declared: false }, { id: 'B', display: 'B', line: 5, declared: false }], notes: [], anchors: [], blocks: [], strayDirectives: [], markerLine: 4 });
    expect(parseSequence('sequenceDiagram\n%% @link-headings-x\nA->>B: x', 0).markerLine).toBeUndefined();
  });

  it('numbers messages like mermaid autonumber', () => {
    const numbers = (...lines: string[]) => parseSequence(['sequenceDiagram', ...lines].join('\n'), 0).messages.map((m) => m.number);
    expect(numbers('A->>B: a', 'autonumber', 'A->>B: b', 'Note over A: n', 'A->>B: c')).toEqual([undefined, 2, 3]);
    expect(numbers('autonumber 10 5', 'A->>B: a', 'A->>B: b')).toEqual([10, 15]);
    // the counter keeps going while numbering is off
    expect(numbers('AUTONUMBER', 'A->>B: a', 'autonumber off', 'A->>B: b', 'autonumber', 'A->>B: c')).toEqual([1, undefined, 3]);
    expect(numbers('autonumber 1 0.1', 'A->>B: a', 'A->>B: b', 'A->>B: c')).toEqual([1, 1.1, 1.2]);
    expect(numbers('autonumber 5', 'A->>B: a', 'autonumber 0 2', 'A->>B: b', 'A->>B: c')).toEqual([5, 6, 8]);
    expect(numbers('autonumber 10 %% start', 'A->>B: a', 'autonumber off # pause', 'A->>B: b')).toEqual([10, undefined]);
  });

  it('gives the start number before the first message and the number after the last one', () => {
    const parse = (...lines: string[]) => {
      const { startNumber, restartsNumbers, nextNumber } = parseSequence(['sequenceDiagram', ...lines].join('\n'), 10);
      return { startNumber, restartsNumbers, nextNumber };
    };
    expect(parse('autonumber 6', 'A->>B: a', 'A->>B: b')).toEqual({ startNumber: { line: 11, fromLineEnd: 'autonumber 6'.length, value: 6 }, restartsNumbers: undefined, nextNumber: 8 });
    expect(parse('autonumber', 'A->>B: a')).toEqual({ startNumber: undefined, restartsNumbers: undefined, nextNumber: 2 });
    // The last one before the first message; 0 keeps the number.
    expect(parse('autonumber 3', 'autonumber 7 2 %% c', 'autonumber 0', 'A->>B: a').startNumber).toEqual({ line: 12, fromLineEnd: 'autonumber 7 2 %% c'.length, value: 7 });
    expect(parse('autonumber 1 0.1', 'A->>B: a', 'A->>B: b').nextNumber).toBe(1.2);
    // After the first message, it numbers the next ones again.
    expect(parse('autonumber', 'A->>B: a', 'autonumber 20', 'A->>B: b')).toEqual({ startNumber: undefined, restartsNumbers: true, nextNumber: 21 });
    expect(parse('autonumber 5', 'A->>B: a', 'autonumber 0 2', 'A->>B: b').restartsNumbers).toBeUndefined();
    // The start of the first numbered message, after unnumbered ones.
    expect(parse('A->>B: a', 'autonumber 9', 'A->>B: b')).toEqual({ startNumber: { line: 12, fromLineEnd: 'autonumber 9'.length, value: 9 }, restartsNumbers: undefined, nextNumber: 10 });
    // Not the number of the first numbered message.
    expect(parse('autonumber 5', 'autonumber off', 'A->>B: a', 'A->>B: b').startNumber).toBeUndefined();
    expect(parse('autonumber 5', 'autonumber off', 'A->>B: a', 'autonumber', 'A->>B: b').startNumber).toBeUndefined();
    // Not numbering at the end.
    expect(parse('autonumber 5', 'A->>B: a', 'autonumber off', 'A->>B: b').nextNumber).toBeUndefined();
    expect(parse('A->>B: a').nextNumber).toBeUndefined();
  });

  it('finds the start number of an autonumber line', () => {
    expect(autonumberStartRange('    autonumber 12 2 %% c')).toEqual({ start: 15, end: 17 });
    expect(autonumberStartRange('autonumber 1.5')).toEqual({ start: 11, end: 14 });
    expect(autonumberStartRange('autonumber')).toBeUndefined();
    expect(autonumberStartRange('autonumber off')).toBeUndefined();
    expect(autonumberStartRange('autonumber 12x')).toBeUndefined();
  });

  it('continues from the last drawn number and its step', () => {
    const parse = (...lines: string[]) => parseSequence(['sequenceDiagram', ...lines].join('\n'), 0);
    const trailing = parse('autonumber 1 2', 'A->>B: a', 'autonumber 20 5');
    expect(trailing.nextNumber).toBe(3);
    expect(trailing.restartsNumbers).toBeUndefined();
    expect(parse('autonumber', 'A->>B: a', 'autonumber 0 5').nextNumber).toBe(2);
    // Like mermaid, a start without a step resets the step to 1; bare autonumber and 0 keep it.
    const restarted = parse('autonumber 1 2', 'A->>B: a', 'autonumber 10', 'A->>B: b');
    expect(restarted.messages.map(m => m.number)).toEqual([1, 10]);
    expect(restarted.nextNumber).toBe(11);
    expect(parse('autonumber 1 2', 'A->>B: a', 'autonumber off', 'autonumber', 'A->>B: b').nextNumber).toBe(5);
    expect(parse('autonumber 1 2', 'A->>B: a', 'autonumber 5 0', 'A->>B: b').nextNumber).toBe(7);
    expect(parse('autonumber', 'A->>B: a', 'autonumber 20', 'autonumber off').nextNumber).toBeUndefined();
    expect(parse('autonumber', 'Note over A: review').nextNumber).toBeUndefined();
    expect(parse('A->>B: a', 'autonumber 20').nextNumber).toBeUndefined();
  });

  it('reads semicolon-separated statements in order and ignores commented-out arrows', () => {
    const parsed = parseSequence([
      'sequenceDiagram',
      'participant A@{ "type": "actor", "alias": "A; B" }; autonumber 3 2 ;',
      '%% @ref Latency; result',
      'A#1->>B#2: 100% done #59; OK; B#2->>A#1: Back # ignored; B->>A: No',
      '  # A->>B: Disabled; A->>B: No',
      'Note over A: Note; %% B->>A: No',
      'autonumber 0 5 %% B->>A: No; B->>A: No',
      'B->>A: Last',
    ].join('\n'), 10);
    expect(parsed.startNumber).toEqual({ line: 11, fromLineEnd: ' autonumber 3 2 ;'.length, value: 3 });
    expect(items(parsed.messages)).toEqual([
      { index: 0, line: 13, text: '100% done #59; OK', number: 3, ref: 'Latency; result', refLine: 12 },
      { index: 1, line: 13, text: 'Back', number: 5, refable: false },
      { index: 2, line: 17, text: 'Last', number: 7 },
    ]);
    expect(parsed.nextNumber).toBe(12);
    const line = '   participant A;  autonumber 12 2 ; B->>A: Next';
    const range = autonumberStartRange(line, line.indexOf(';') + 1);
    expect(range && line.slice(range.start, range.end)).toBe('12');
    expect(autonumberStartRange(line)).toBeUndefined();
  });

  it('does not read statements from accessibility text or actor configuration', () => {
    const { messages, nextNumber } = parseSequence([
      'sequenceDiagram',
      'autonumber',
      'accTitle: This is a title; A->>B: Not an arrow',
      'accDescr: This is a description; A->>B: Not an arrow',
      'accDescr {',
      '  A title; A->>B: Not an arrow',
      '} ; A->>B: First',
      'accDescr{ A->>B: Not an arrow; description } ; A->>B: Second',
      'participant A@{ "type": "actor" } % comment; A->>B: Not an arrow',
      'participant A@{',
      'type: actor',
      'alias: "Alias; A->>B: Not an arrow"',
      '} ; A->>B: Third',
    ].join('\n'), 0);
    expect(messages.map(({ text, number }) => [text, number])).toEqual([['First', 1], ['Second', 2], ['Third', 3]]);
    expect(nextNumber).toBe(4);
  });

  it('ignores the marker inside frontmatter and does not attach it as a @ref', () => {
    expect(parseSequence('---\n%% @link-headings\n---\nsequenceDiagram\nA->>B: x', 0).markerLine).toBeUndefined();
    const { messages } = parseSequence('sequenceDiagram\n%% @ref y\n%% @link-headings\nA->>B: x', 0);
    expect(messages[0].ref).toBe('y');
  });
});

describe('stripStepNumber', () => {
  it('splits a leading step number off', () => {
    expect(stripStepNumber('3. 取得')).toEqual({ text: '取得', value: '3' });
    expect(stripStepNumber('3) 取得')).toEqual({ text: '取得', value: '3' });
    expect(stripStepNumber('3．取得')).toEqual({ text: '取得', value: '3' });
    expect(stripStepNumber('３．取得１件')).toEqual({ text: '取得１件', value: '3' });
    expect(stripStepNumber('(12) 取得')).toEqual({ text: '取得', value: '12' });
    expect(stripStepNumber('（3）取得')).toEqual({ text: '取得', value: '3' });
    expect(stripStepNumber('③ 取得')).toEqual({ text: '取得', value: '3' });
    expect(stripStepNumber('1.2. 取得')).toEqual({ text: '取得', value: '1.2' });
    expect(stripStepNumber('1.2.3 取得')).toEqual({ text: '取得', value: '1.2.3' });
  });

  it('leaves labels that only start with a number alone', () => {
    expect(stripStepNumber('200 OK')).toBeUndefined();
    expect(stripStepNumber('1.5倍に拡大')).toBeUndefined();
    expect(stripStepNumber('3.')).toBeUndefined();
  });
});

describe('normalizeLabel', () => {
  it('normalizes line breaks, entities and whitespace', () => {
    expect(normalizeLabel('  ユーザー<br/>情報  を取得 ')).toBe('ユーザー 情報 を取得');
    expect(normalizeLabel('a#59; b')).toBe('a; b');
  });
});

describe('parseSequence notes', () => {
  const SRC = [
    'sequenceDiagram',
    '  S->>S: 応答作成',
    '  Note over S: HNY90000 → 503 → Ⓒ エラー応答',
    '  alt 正常',
    '    Note over S: Ⓑ',
    '    S->>S: 正常応答作成',
    '    S-->>C: 200',
    '  else Ⓒ エラー',
    '    S->>S: エラー応答作成',
    '    loop 再試行',
    '      S->>S: 再送',
    '    end',
    '    S-->>C: 400',
    '  end',
    '  S->>S: 後処理',
  ].join('\n');

  it('reads the labels of notes and of block sections, with the messages of their sections', () => {
    const parsed = parseSequence(SRC, 0);
    expect(parsed.messages.map((m) => m.text)).toEqual(['応答作成', '正常応答作成', '200', 'エラー応答作成', '再送', '400', '後処理']);
    expect(parsed.anchors).toEqual([
      { name: 'Ⓑ', line: 4, note: 1, firstMessage: 1, endMessage: 3 },
      { name: 'Ⓒ', line: 7, title: 'Ⓒ エラー', occurrence: 0, section: { block: 0, index: 1 }, firstMessage: 3, endMessage: 6 },
    ]);
  });

  it('makes a note with a defined label in its text jump to it', () => {
    const { notes } = parseSequence(SRC, 0);
    expect(notes).toEqual([
      { index: 0, line: 2, text: 'HNY90000 → 503 → Ⓒ エラー応答', goto: 'Ⓒ' },
      { index: 1, line: 4, text: 'Ⓑ', anchor: 'Ⓑ' },
    ]);
    // A circled letter no label has is only text.
    expect(parseSequence('sequenceDiagram\nNote over A: Ⓩ を参照', 0).notes[0].goto).toBeUndefined();
  });

  it('ends the label of a note outside the blocks at the end of the diagram', () => {
    const src = ['sequenceDiagram', 'A->>B: 一', 'Note over A: ⓐ', 'A->>B: 二', 'A->>B: 三'].join('\n');
    expect(parseSequence(src, 0).anchors).toEqual([{ name: 'ⓐ', line: 2, note: 0, firstMessage: 1, endMessage: 3 }]);
  });

  it('names labels and jumps with %% @anchor and %% @goto', () => {
    const src = [
      'sequenceDiagram',
      '  %% @anchor 認証エラー',
      '  Note over A: 認証エラー',
      '  A->>B: 一',
      '  %% @anchor リトライ',
      '  loop 3 回まで',
      '  A->>B: 二',
      '  end',
      '  %% @goto 認証エラー',
      '  Note over A: 401 の場合',
    ].join('\n');
    const parsed = parseSequence(src, 0);
    expect(parsed.anchors).toEqual([
      { name: '認証エラー', line: 2, markerLine: 1, note: 0, firstMessage: 0, endMessage: 2 },
      { name: 'リトライ', line: 5, markerLine: 4, title: '3 回まで', occurrence: 0, section: { block: 0, index: 0 }, firstMessage: 1, endMessage: 2 },
    ]);
    expect(parsed.notes[1]).toEqual({ index: 1, line: 9, text: '401 の場合', goto: '認証エラー', gotoLine: 8 });
    expect(parsed.strayDirectives).toEqual([]);
  });

  it('reports %% @anchor and %% @goto that apply to nothing', () => {
    const src = ['sequenceDiagram', '%% @goto Ⓐ', 'A->>B: 一', '%% @anchor Ⓑ', 'rect rgb(0, 0, 0)', 'end', '%% @goto Ⓒ', 'alt x', 'end', '%% @anchor Ⓓ'].join('\n');
    expect(parseSequence(src, 0).strayDirectives).toEqual([
      { line: 1, directive: 'goto' },
      { line: 3, directive: 'anchor' },
      { line: 6, directive: 'goto' },
      { line: 9, directive: 'anchor' },
    ]);
  });

  it('counts the sections with the same condition before a labeled one', () => {
    const src = ['sequenceDiagram', 'alt エラー', 'end', 'alt 正常', '%% @anchor X', 'else エラー', 'end'].join('\n');
    expect(parseSequence(src, 0).anchors).toEqual([{ name: 'X', line: 5, markerLine: 4, title: 'エラー', occurrence: 1, section: { block: 1, index: 1 }, firstMessage: 0, endMessage: 0 }]);
  });

  it('counts repeated conditions by the text Mermaid draws, regardless of formatting', () => {
    const src = [
      'sequenceDiagram',
      'alt Error', 'end',
      'alt OK',
      '%% @anchor X', 'else <b>Error</b>', 'end',
      '%% @anchor Y', 'alt Error', 'end',
      '%% @anchor Z', 'alt #60;b#62;Error#60;/b#62;', 'end',
    ].join('\n');
    expect(parseSequence(src, 0).anchors.map(({ name, title, occurrence }) => ({ name, title, occurrence }))).toEqual([
      { name: 'X', title: '<b>Error</b>', occurrence: 1 },
      { name: 'Y', title: 'Error', occurrence: 2 },
      { name: 'Z', title: '#60;b#62;Error#60;/b#62;', occurrence: 0 },
    ]);
  });

  it('records block and section positions even with empty, nested and formatted conditions', () => {
    const src = [
      'sequenceDiagram',
      'box Group', 'participant A', 'end',
      'rect rgb(0, 0, 0)',
      'alt',
      'loop Ⓐ Error\\nDetails', 'A->>B: first', 'end',
      'else', 'A->>B: second',
      'else Ⓑ **Error**', 'A->>B: third', 'end',
      'end',
      '%% @anchor X', 'opt "`**Error**`"', 'A->>B: fourth', 'end',
    ].join('\n');
    const parsed = parseSequence(src, 0);
    expect(parsed.anchors.map(({ name, section, firstMessage, endMessage }) => ({ name, section, firstMessage, endMessage }))).toEqual([
      { name: 'Ⓐ', section: { block: 3, index: 0 }, firstMessage: 0, endMessage: 1 },
      { name: 'Ⓑ', section: { block: 2, index: 2 }, firstMessage: 2, endMessage: 3 },
      { name: 'X', section: { block: 4, index: 0 }, firstMessage: 3, endMessage: 4 },
    ]);
  });

  it('recognizes circled labels with Mermaid text formatting', () => {
    const src = [
      'sequenceDiagram',
      'Note over A: <b>Go to Ⓐ</b>',
      'alt <b>Ⓐ</b> <i>Error</i>', 'A->>B: Abort', 'end',
      'Note over A: <strong>Ⓑ</strong>',
      'Note over A: <i class="Ⓐ">Go to Ⓑ</i>',
    ].join('\n');
    const parsed = parseSequence(src, 0);
    expect(parsed.anchors.map(({ name }) => name)).toEqual(['Ⓐ', 'Ⓑ']);
    expect(parsed.notes.map(({ anchor, goto }) => ({ anchor, goto }))).toEqual([
      { anchor: undefined, goto: 'Ⓐ' },
      { anchor: 'Ⓑ', goto: undefined },
      { anchor: undefined, goto: 'Ⓑ' },
    ]);
  });

  it('keeps literal tags when comparing rendered labels', () => {
    expect(compactLabel(withoutLabelFormatting('[Ⓐ <B>Error</B><br><em class="x">detail</em> x<sub>1</sub> y<sup>2</sup>]')))
      .toBe(compactLabel('[Ⓐ Error detail x1 y2]'));
    expect(withoutLabelFormatting('<span>text</span> List<Item> #60;b#62;')).toBe('<span>text</span> List<Item> #60;b#62;');
    expect(withoutLabelFormatting('<strong>A</strong><i>B</i><u>C</u><ins>D</ins><s>E</s><strike>F</strike><del>G</del>')).toBe('ABCDEFG');
  });

  it('compares a label with a link by its text, as mermaid draws it', () => {
    expect(withoutLabelFormatting('Ⓐ <a href="https://example.com">Error</a> <A HREF=\'javascript:x\'>bad</A>')).toBe('Ⓐ Error bad');
    expect(withoutLabelFormatting('<abbr>x</abbr> <a>y</a>')).toBe('<abbr>x</abbr> y');
    const parsed = parseSequence(
      ['sequenceDiagram', 'alt Ⓐ <a href="https://example.com">Error</a>', 'A->>B: x', 'end', 'Note over A: See <a href="https://example.com">Ⓐ</a>'].join('\n'),
      0,
    );
    expect(parsed.anchors.map((a) => a.name)).toEqual(['Ⓐ']);
    expect(parsed.notes[0].goto).toBe('Ⓐ');
  });

  it('takes %% @anchor only on a section with a condition, which mermaid draws', () => {
    const parsed = parseSequence(['sequenceDiagram', 'alt x', '%% @anchor Ⓐ', 'else', 'end'].join('\n'), 0);
    expect(parsed.anchors).toEqual([]);
    expect(parsed.strayDirectives).toEqual([{ line: 2, directive: 'anchor' }]);
  });

  it('makes a note with only a label jump with %% @goto', () => {
    const parsed = parseSequence(['sequenceDiagram', 'Note over A: Ⓑ', '%% @goto Ⓑ', 'Note over A: Ⓒ'].join('\n'), 0);
    expect(parsed.notes[1]).toEqual({ index: 1, line: 3, text: 'Ⓒ', goto: 'Ⓑ', gotoLine: 2 });
    expect(parsed.anchors.map((a) => a.name)).toEqual(['Ⓑ']);
  });

  it('reports a %% @goto on a note that %% @anchor makes a label', () => {
    const parsed = parseSequence(['sequenceDiagram', '%% @anchor X', '%% @goto Y', 'Note over A: x'].join('\n'), 0);
    expect(parsed.notes).toEqual([{ index: 0, line: 3, text: 'x', anchor: 'X' }]);
    expect(parsed.strayDirectives).toEqual([{ line: 2, directive: 'gotoOnLabel' }]);
  });

  it('does not count notes as messages nor give them @ref', () => {
    const src = ['sequenceDiagram', '%% @ref 見出し', 'Note over A: Ⓐ', 'A->>B: 一'].join('\n');
    const parsed = parseSequence(src, 0);
    expect(items(parsed.messages)).toEqual([{ index: 0, line: 3, text: '一', ref: '見出し', refLine: 1 }]);
  });
});

describe('parseSequence participants and arrows', () => {
  it('reads the declared participants with their display names, and those the arrows create', () => {
    const { participants } = parseSequence([
      'sequenceDiagram',
      '  actor U as 利用者',
      '  participant api as 注文<br/>API',
      '  participant DB',
      '  create participant Mail as メール送信',
      '  participant S@{ "type": "database", "description": "x, alias: 旧名", "alias": "在庫\\"DB\\"" }',
      // Mermaid trims the block and reads it as YAML, so its lines are not indented.
      '  participant M@{',
      'type: queue',
      'alias: 通知キュー',
      '  }',
      '  U->>api: 注文',
      '  api->>Stock: 照会',
      '  participant Stock as 在庫システム',
    ].join('\n'), 10);
    expect(participants).toEqual([
      { id: 'U', display: '利用者', line: 11, declared: true },
      { id: 'api', display: '注文 API', line: 12, declared: true },
      { id: 'DB', display: 'DB', line: 13, declared: true },
      { id: 'Mail', display: 'メール送信', line: 14, declared: true },
      { id: 'S', display: '在庫"DB"', line: 15, declared: true },
      { id: 'M', display: '通知キュー', line: 16, declared: true },
      // Declared after the arrow that created it: named by the declaration.
      { id: 'Stock', display: '在庫システム', line: 22, declared: true },
    ]);
  });

  it('reads the metadata of a participant as Mermaid does: as YAML, after an `as` that is not its id', () => {
    const { participants } = parseSequence([
      'sequenceDiagram',
      '  participant A@{ "alias": "\\u5229\\u7528\\u8005" }',
      '  participant B@{ "type": "boundary" } as Public API',
      '  participant C@{ "alias": "別名" } as C',
      '  participant D@{ "alias": "別名" } as 表示名',
      '  participant E@{',
      'type: queue',
      '  } as 通知',
      '  participant F@{ alias: [broken }',
      // A description that closes a block on the line of its end is not metadata of the participant.
      '  participant G@{',
      'type: queue',
      '}; accDescr {',
      'alias: Wrong',
      '}',
    ].join('\n'), 0);
    expect(participants.map(({ id, display }) => [id, display])).toEqual([
      ['A', '利用者'], ['B', 'Public API'], ['C', '別名'], ['D', '表示名'], ['E', '通知'], ['F', 'F'], ['G', 'G'],
    ]);
  });

  it('uses only an alias that is a non-empty string, as Mermaid 13 does', () => {
    const { participants } = parseSequence([
      'sequenceDiagram',
      '  participant A@{ "alias": 123 }',
      '  participant B@{ alias: true }',
      '  participant C@{ "alias": "" }',
      '  participant D@{ alias: [List] }',
      '  participant E@{ alias: 0x10 } as Described',
      '  participant F@{ alias: yes }',
      '  participant G@{',
      'alias: ~',
      '}',
    ].join('\n'), 0);
    expect(participants.map(({ id, display }) => [id, display])).toEqual([
      ['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D'], ['E', 'Described'], ['F', 'yes'], ['G', 'G'],
    ]);
  });

  it('gives each arrow its participants and the place of its label in the source line', () => {
    const lines = ['sequenceDiagram', '  A ->>+ B :  注文を登録  ', '  B-->>-A: OK; A->>C: 通知'];
    const { messages } = parseSequence(lines.join('\n'), 0);
    expect(messages.map(({ from, to, text }) => [from, to, text])).toEqual([['A', 'B', '注文を登録'], ['B', 'A', 'OK'], ['A', 'C', '通知']]);
    // Found from the end of the line, also when the document line has more before it (a quote, an indent).
    for (const message of messages) {
      const line = `> ${lines[message.line]}`;
      const start = line.length - message.textFromLineEnd;
      expect(line.slice(start, start + message.text.length)).toBe(message.text);
    }
  });

  it('keeps the displayed name after a redeclaration that gives no new alias', () => {
    const { participants } = parseSequence([
      'sequenceDiagram',
      'actor A as Alice',
      'participant A',
      'participant A@{type: actor}',
      'participant B as Old',
      'participant B@{',
      '  alias: New',
      '}',
      'participant B',
    ].join('\n'), 0);
    expect(participants).toEqual([
      { id: 'A', display: 'Alice', line: 1, declared: true },
      { id: 'B', display: 'New', line: 5, declared: true },
    ]);
  });

  it('includes participants created by notes and keeps their first appearance order', () => {
    const { participants } = parseSequence([
      'sequenceDiagram',
      'Note over A, B: Two participants',
      'Note right of C: One participant',
      'participant A as Alice',
      'A->>C: Hello',
    ].join('\n'), 0);
    expect(participants).toEqual([
      { id: 'A', display: 'Alice', line: 3, declared: true },
      { id: 'B', display: 'B', line: 1, declared: false },
      { id: 'C', display: 'C', line: 2, declared: false },
    ]);
  });
});

describe('parseSequence blocks', () => {
  it('reads the blocks with their kinds, conditions, lines, sections, arrows, notes and parents', () => {
    const src = [
      'sequenceDiagram',
      '  A->>B: 1',
      '  ALT E1 失敗',
      '    B-->>A: 2',
      '    Note over A: n1',
      '  else 成功',
      '    break E2',
      '      B-->>A: 3',
      '    end',
      '    opt',
      '      B-->>A: 4; Note over B: n2',
      '    end',
      '  end',
      '  rect rgb(0, 0, 0)',
      '    A->>B: 5',
      '  end',
    ].join('\n');
    expect(parseSequence(src, 10).blocks).toEqual([
      { kind: 'alt', condition: 'E1 失敗', line: 12, endLine: 22, sections: [{ keyword: 'else', condition: '成功', line: 15 }], firstMessage: 1, endMessage: 4, firstNote: 0, endNote: 2 },
      { kind: 'break', condition: 'E2', line: 16, endLine: 18, sections: [], firstMessage: 2, endMessage: 3, firstNote: 1, endNote: 1, parent: 0 },
      { kind: 'opt', condition: '', line: 19, endLine: 21, sections: [], firstMessage: 3, endMessage: 4, firstNote: 1, endNote: 2, parent: 0 },
      { kind: 'rect', condition: 'rgb(0, 0, 0)', line: 23, endLine: 25, sections: [], firstMessage: 4, endMessage: 5, firstNote: 2, endNote: 2 },
    ]);
  });

  it('leaves out of the conditions a hash comment, and reads an end before one', () => {
    const src = ['sequenceDiagram', '  break 失敗 # E1', '    B-->>A: 1 #35; 2', '  else E2#x', '  end # 閉じる', '  rect rgb(0, 0, 0) #c'].join('\n');
    expect(parseSequence(src, 0).blocks).toEqual([
      { kind: 'break', condition: '失敗', line: 1, endLine: 4, sections: [{ keyword: 'else', condition: 'E2', line: 3 }], firstMessage: 0, endMessage: 1, firstNote: 0, endNote: 0 },
      { kind: 'rect', condition: 'rgb(0, 0, 0)', line: 5, sections: [], firstMessage: 1, endMessage: 1, firstNote: 0, endNote: 0 },
    ]);
  });

  it('ends the blocks without an end at the end of the diagram, and ignores an end without a block', () => {
    const src = ['sequenceDiagram', '  end', '  par A', '    A->>B: 1', '  and B', '    loop', '      B->>A: 2'].join('\n');
    expect(parseSequence(src, 0).blocks).toEqual([
      { kind: 'par', condition: 'A', line: 2, sections: [{ keyword: 'and', condition: 'B', line: 4 }], firstMessage: 0, endMessage: 2, firstNote: 0, endNote: 0 },
      { kind: 'loop', condition: '', line: 5, sections: [], firstMessage: 1, endMessage: 2, firstNote: 0, endNote: 0, parent: 0 },
    ]);
  });
});
