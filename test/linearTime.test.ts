/**
 * Documents that took a time or an amount of memory that is the square (or the cube) of their size. The patterns that read
 * them were replaced by others, compared here with those they replaced.
 */
import markdownit, { type Token } from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { describe, expect, it } from 'vitest';
import { parseFlowchart } from '../src/diagrams/flowchart';
import { parseSequence, readArrow, REF_RE } from '../src/diagrams/sequence';
import { footnotes } from '../src/markdown/footnotes';
import { createMarkdown } from '../src/markdown/render';

/** A fixed sequence (a linear congruential generator), so that a failure can be reproduced. */
function randomTexts(parts: string[], maxParts: number, count: number): string[] {
  let seed = 1;
  const next = (): number => (seed = (seed * 48271) % 2147483647);
  return Array.from({ length: count }, () => Array.from({ length: 1 + (next() % maxParts) }, () => parts[next() % parts.length]).join(''));
}

/** Those of `texts` read differently, with both results. Compared at once: an `expect` for each would take most of the time. */
function differences<T>(texts: string[], actual: (text: string) => T, expected: (text: string) => T): [string, T, T][] {
  return texts
    .map((text): [string, T, T] => [text, actual(text), expected(text)])
    .filter(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b))
    .slice(0, 5);
}

describe('the readers without backtracking', () => {
  const ARROWS =
    '<<-->>|<<->>|-->>|->>|-->|->|--x|-x|--\\)|-\\)|--\\|\\\\|--\\|\\/|--\\\\\\\\|--\\/\\/|\\/\\|--|\\\\\\|--|\\/\\/--|\\\\\\\\--|-\\|\\\\|-\\|\\/|-\\\\\\\\|-\\/\\/|\\/\\|-|\\\\\\|-|\\/\\/-|\\\\\\\\-';
  const MESSAGE_RE = new RegExp(`^\\s*([^:]+?)\\s*(?:\\(\\)\\s*)?(${ARROWS})(?:\\s*\\(\\))?\\s*[+-]?\\s*([^:]+?)\\s*:(.*)$`);

  it('reads the arrows as the pattern does', () => {
    const texts = randomTexts(['A', 'B', ' ', '  ', '()', '(', ')', '+', '-', '>', '->>', '-->', '->', '--x', 'x', ':', '|', '/', '\\', '<<', '\u2028'], 10, 60_000);
    const expected = (text: string): ReturnType<typeof readArrow> => {
      const m = MESSAGE_RE.exec(text);
      return m ? { from: m[1].trim(), to: m[3].trim(), label: m[4] } : undefined;
    };
    expect(texts.filter((text) => MESSAGE_RE.test(text)).length).toBeGreaterThan(1000);
    expect(differences(texts, readArrow, expected)).toEqual([]);
  });

  it('reads the text of a directive as the pattern does', () => {
    const texts = randomTexts(['a', ' ', '  ', '\t', 'b:'], 8, 5000).map((text) => `%% @ref${text}`);
    const read = (re: RegExp) => (text: string): string | undefined => re.exec(text)?.[1];
    expect(differences(texts, read(REF_RE), read(/^\s*%%\s*@ref\s+(.+?)\s*$/))).toEqual([]);
  });

  it('reads the participants, notes and blocks with runs of spaces', () => {
    const parsed = parseSequence(
      ['sequenceDiagram', 'participant  A  as  Big  name  ', 'participant B  C ', 'note over  A , B :  a  note ', 'alt  x  y  ', 'else', 'end', 'loop   ', 'end'].join('\n'),
      0,
    );
    expect(parsed.participants.map(({ id, display }) => [id, display])).toEqual([['A', 'Big name'], ['B  C', 'B C'], ['B', 'B']]);
    expect(parsed.notes.map(({ text }) => text)).toEqual(['a  note']);
    expect(parsed.blocks.map(({ kind, condition, sections }) => [kind, condition, sections.length])).toEqual([['alt', 'x  y', 1], ['loop', '', 0]]);
  });

  it('counts the sections with the same condition', () => {
    const { anchors } = parseSequence(['sequenceDiagram', 'alt Ⓐ x', 'else Ⓑ', 'else Ⓐ  x', 'end', 'opt Ⓐ x', 'end'].join('\n'), 0);
    expect(anchors.map(({ title, occurrence }) => [title, occurrence])).toEqual([['Ⓐ x', 0], ['Ⓑ', 0], ['Ⓐ  x', 1], ['Ⓐ x', 2]]);
  });

  it('reads the links of a flowchart as the patterns do', () => {
    const LINK_RES = [
      /^\s*(?:[^\s"]+@)?(?:[xo<]?--+[-xo>]|[xo<]?==+[=xo>]|[xo<]?-?\.+-[xo>]?|~~~+)\s*(?:\|(?:"[^"]*"|[^|"])*\|\s*)?/,
      /^\s*[xo<]?--(?![-xo>])(.*?)--+[-xo>]\s*/,
      /^\s*[xo<]?==(?![=xo>])(.*?)==+[=xo>]\s*/,
      /^\s*[xo<]?-\.(.*?)\.+-[xo>]?\s*/,
    ];
    const NODE_RE = /^\s*((?:[^\s[\](){}<>|&;:"@,~=-]|-(?![->.]))+)\s*(&?)/u;
    /** The ids of the nodes of a line without shapes. */
    const expected = (text: string): string[] => {
      const nodes = new Set<string>();
      let rest = text;
      for (;;) {
        const node = NODE_RE.exec(rest);
        if (!node) {
          return [...nodes];
        }
        nodes.add(node[1]);
        rest = rest.slice(node[0].length);
        if (node[2] === '') {
          const link = LINK_RES.map((re) => re.exec(rest)).find((m) => m);
          if (!link) {
            return [...nodes];
          }
          rest = rest.slice(link[0].length);
        }
      }
    };
    const parts = ['-->B', '-->C', ' --> B', '==>C', '-.->D', '-. t .->C', '-- t -->B', '== t ==>D', '-...-B', '~~~C', '-..', ' e1@-->C', ' e1@', 'e2@', '@', '|t|', '-->|t @|', ' & B', '&C', '"', ' '];
    const texts = randomTexts(parts, 7, 40_000).map((text) => `A${text}`);
    const actual = (text: string): string[] => parseFlowchart(`graph TD\n${text}`, 0).nodes.map((node) => node.nodeId);
    expect(texts.filter((text) => /@.*@-->/.test(text) && expected(text).length > 2).length).toBeGreaterThan(100);
    expect(differences(texts, actual, expected)).toEqual([]);
  });

  it('gathers the same footnotes as markdown-it-footnote', () => {
    const upstream = markdownit({ html: true }).use(footnote);
    const own = markdownit({ html: true }).use(footnotes);
    const plain = (tokens: Token[]): unknown => JSON.parse(JSON.stringify(tokens));
    const texts = randomTexts(
      ['[^a]', '[^b]', '[^c]', '^[note *x* [^a]]', ' text ', '\n\n', '\n\n[^a]: One\n\n', '\n\n[^b]: Two\n\n    - item\n\n', '\n\n[^b]: Two\n\n    More\n\n', '\n\n[^c]: [^a]: Nested\n\n    [^b]\n\n', '\n\n> [^c]: Quoted ^[in]\n\n', '\n\n[^a]:\n\n'],
      10,
      1500,
    );
    const read = (md: typeof own) => (text: string): unknown => {
      const env = {};
      return [plain(md.parse(text, env)), md.render(text), env];
    };
    expect(differences(texts, read(own), read(upstream))).toEqual([]);
  });
});

describe('the time to read a document', () => {
  const LIMIT_MS = 3000;
  const elapsed = (read: () => unknown): number => {
    const start = performance.now();
    read();
    return performance.now() - start;
  };
  const sequence = (...lines: string[]) => (): unknown => parseSequence(['sequenceDiagram', ...lines].join('\n'), 0);
  const flowchart = (line: string) => (): unknown => parseFlowchart(`graph TD\n${line}`, 0);
  const md = createMarkdown();
  const markdown = (source: string) => (): unknown => md.parse(source, {});
  const spaces = (count: number): string => ' '.repeat(count);

  // Each of a size read in a fraction of a second, which took well over the limit when it grew with the square (or the
  // cube, for the smaller ones) of the size.
  it.each<[string, () => unknown]>([
    ['spaces without an arrow', sequence(`A${spaces(300_000)}x`)],
    ['spaces before a text', sequence(`${spaces(6000)}x`)],
    ['spaces after an arrow without a label', sequence(`A->>${spaces(1000)}x`)],
    ['arrows without a label', sequence(`A${'->>B'.repeat(75_000)}`)],
    ['spaces in a @ref', sequence(`%% @ref a${spaces(300_000)}b`)],
    ['spaces in a participant', sequence(`participant a${spaces(300_000)}b`)],
    ['spaces in a note without a text', sequence(`note over${spaces(300_000)}x`)],
    ['spaces in a condition', sequence(`alt a${spaces(300_000)}b`)],
    ['sections with the same condition', sequence(...Array.from({ length: 80_000 }, () => 'alt x'))],
    ['links of a flowchart without spaces', flowchart(`A${'-->B'.repeat(75_000)}`)],
    ['links of a flowchart with spaces', flowchart(`A${' --> B'.repeat(50_000)}`)],
    ['dots of a link of a flowchart without an end', flowchart(`A-. ${'.'.repeat(300_000)}`)],
    ['inline footnotes', markdown('^[a] '.repeat(20_000))],
    ['footnotes', markdown(Array.from({ length: 12_000 }, (_, i) => `[^${i}]\n\n[^${i}]: x`).join('\n\n'))],
  ])('is short with %s', (_, read) => {
    expect(elapsed(read)).toBeLessThan(LIMIT_MS);
  });
});
