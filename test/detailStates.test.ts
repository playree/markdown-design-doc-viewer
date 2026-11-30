import { describe, expect, it } from 'vitest';
import { matchDetailStates, type DetailState } from '../webview/details';

const section = (label: string, body: string, line?: string, open = false): DetailState =>
  ({ label, body, content: label + body, line, open });

describe('matching detail states', () => {
  it('keeps the state with the body when section headings swap', () => {
    const previous = [section('A', 'X', '0', true), section('B', 'Y', '4')];
    const next = [section('B', 'X', '0'), section('A', 'Y', '4'), section('C', 'Z', '8')];

    expect(matchDetailStates(previous, next, false)).toEqual([true, false, false]);
  });

  it('keeps the previous range open when a new range copies its former text and position', () => {
    const previous = [{ label: 'SQL', content: 'SELECT 1', line: '0', open: true }];
    const next = [
      { label: 'Example', content: 'SELECT 1', line: '0', open: false },
      { label: 'SQL', content: 'SELECT 2', line: '4', open: false },
    ];

    expect(matchDetailStates(previous, next, false)).toEqual([false, true]);
  });

  it('prefers the label when line numbers are unavailable', () => {
    const previous = [section('A', 'X', undefined, true), section('B', 'Y')];
    const next = [section('A', 'Y'), section('B', 'X')];

    expect(matchDetailStates(previous, next, false)).toEqual([true, false]);
  });
});
