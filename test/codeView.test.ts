import { describe, expect, it } from 'vitest';
import { codeParts, lineStarts } from '../webview/codeView';

const kinds = (code: string): string[] => codeParts(code).map(({ kind, text }) => `${kind}:${JSON.stringify(text)}`);

describe('codeParts', () => {
  it('splits the runs of spaces, and each fullwidth space, tab and line break', () => {
    expect(kinds('\t\ta  b\u3000\u3000c \n\n')).toEqual([
      'tab:"\\t"', 'tab:"\\t"', 'text:"a"', 'space:"  "', 'text:"b"', 'wide:"\u3000"', 'wide:"\u3000"', 'text:"c"', 'space:" "', 'break:"\\n"', 'break:"\\n"',
    ]);
  });

  it('keeps the whole text', () => {
    const code = ' a\r\n\rb\u00a0\u3000日本語\t \n';
    expect(codeParts(code).map((part) => part.text).join('')).toBe(code);
    expect(codeParts('')).toEqual([]);
  });
});

describe('lineStarts', () => {
  const starts = (...pieces: (string | { del: string })[]): string[] =>
    lineStarts(pieces.map((piece) => (typeof piece === 'string' ? { text: piece, deleted: false } : { text: piece.del, deleted: true }))).map(
      ({ piece, offset }) => `${piece}:${offset}`,
    );

  it('starts a line after each line break but the last one', () => {
    expect(starts('a\nb\n')).toEqual(['0:0', '0:2']);
    expect(starts('a\nb')).toEqual(['0:0', '0:2']);
    expect(starts('')).toEqual([]);
  });

  it('counts the empty lines', () => {
    expect(starts('\n\na\n\n')).toEqual(['0:0', '0:1', '0:2', '0:4']);
  });

  it('goes on through the pieces of a line', () => {
    expect(starts('a', ' b', '\n', 'c')).toEqual(['0:0', '3:0']);
  });

  it('leaves out the deleted words, and starts a line after them', () => {
    expect(starts('a\n', { del: 'x\ny ' }, 'b\nc')).toEqual(['0:0', '2:0', '2:2']);
    expect(starts('a ', { del: 'x\n' }, 'b\n', { del: 'c\n' })).toEqual(['0:0']);
  });
});
