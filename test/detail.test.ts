import { describe, expect, it } from 'vitest';
import { collectIssues } from '../src/authoring/issues';
import { columnBoundaries, findDetailRanges } from '../src/markdown/detail';
import { linkDiagrams } from '../src/markdown/linker';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { renderDiff } from '../src/diff/diffRender';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');

function detailsOf(source: string) {
  const tokens = md.parse(source, {});
  const { diagrams } = linkDiagrams(tokens);
  const { ranges, warnings } = findDetailRanges(tokens, columnBoundaries(diagrams));
  return { tokens, ranges, warnings };
}

/** The text of the blocks of `html` between each <details> and its </details>, without the tags. */
function folded(html: string): string[] {
  return Array.from(html.matchAll(/<details class="seqnotes-detail"[^>]*>([\s\S]*?)<\/details>/g), ([, inner]) =>
    inner
      .replace(/<summary>[\s\S]*?<\/summary>/, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

const PAIRED = doc(
  '```mermaid',
  '%% @link-headings',
  'sequenceDiagram',
  '    A->>B: 照合',
  '    B-->>A: 応答',
  '```',
  '',
  '### 照合',
  '',
  '基本の説明',
  '',
  '<!-- detail -->',
  '詳細の説明',
  '<!-- detail:end -->',
  '',
  '<!-- detail: エラー -->',
  '### 応答',
  '',
  '応答の詳細',
  '',
  '<!-- link-headings:end -->',
  '',
  '後書き',
);

describe('findDetailRanges', () => {
  it('finds a range up to its end marker, and the section of the heading after a marker', () => {
    const { ranges, warnings } = detailsOf(PAIRED);
    expect(warnings).toEqual([]);
    expect(ranges.map(({ explicit, label, line, endLine, lines }) => ({ explicit, label, line, endLine, lines }))).toEqual([
      { explicit: true, label: undefined, line: 11, endLine: 12, lines: 1 },
      { explicit: false, label: 'エラー', line: 15, endLine: 18, lines: 2 },
    ]);
  });

  it('prefers the end marker to the section of the heading after the start', () => {
    const { ranges, warnings } = detailsOf(doc('<!-- detail -->', '## A', '', 'a', '', '## B', '', '<!-- detail:end -->', '', '## C'));
    expect(warnings).toEqual([]);
    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({ explicit: true, line: 0, endLine: 5 });
  });

  it('takes the heading after blank lines, and ends a section at the next marker or a heading of its level', () => {
    const { ranges, warnings } = detailsOf(
      doc('<!-- detail -->', '', '', '## A', '', '### A1', '', 'a', '<!-- detail -->', '## B', '', 'b', '', '# C', '', 'c'),
    );
    expect(warnings).toEqual([]);
    expect(ranges.map((r) => [r.line, r.endLine])).toEqual([
      [0, 7],
      [8, 11],
    ]);
  });

  it('warns about a start that is neither closed nor before a heading, and does not fold it', () => {
    const { ranges, warnings } = detailsOf(doc('<!-- detail -->', 'text'));
    expect(ranges).toEqual([]);
    expect(warnings).toEqual([{ line: 0, message: expect.stringContaining('is not closed') }]);
  });

  it('warns about an end marker without a start', () => {
    const { ranges, warnings } = detailsOf(doc('text', '', '<!-- detail:end -->'));
    expect(ranges).toEqual([]);
    expect(warnings).toEqual([{ line: 2, message: expect.stringContaining('has no') }]);
  });

  it('warns about nested ranges, keeping the inner one', () => {
    const { ranges, warnings } = detailsOf(doc('<!-- detail -->', 'a', '', '<!-- detail -->', 'b', '<!-- detail:end -->', '', '<!-- detail:end -->'));
    expect(ranges.map((r) => r.line)).toEqual([3]);
    expect(warnings.map((w) => w.line)).toEqual([0, 7]);
    expect(warnings[0].message).toContain('cannot contain another');
  });

  it('warns about a range across the end of the step descriptions', () => {
    const { ranges, warnings } = detailsOf(PAIRED.replace('<!-- detail:end -->', '').replace('<!-- link-headings:end -->', '<!-- link-headings:end -->\n\n<!-- detail:end -->'));
    // The first start reaches the second, which folds the section of its heading up to the end of the column.
    expect(ranges.map((r) => r.line)).toEqual([15]);
    expect(warnings.map((w) => w.message)).toEqual([expect.stringContaining('cannot contain another'), expect.stringContaining('has no')]);
  });

  it('warns about a range that starts before a linked diagram and ends after it', () => {
    const source = doc('<!-- detail -->', '', 'text', '', PAIRED.replace(/<!-- detail[^>]*-->\n/g, ''), '', '<!-- detail:end -->');
    const { ranges, warnings } = detailsOf(source);
    expect(ranges).toEqual([]);
    expect(warnings.map((w) => w.message)).toEqual([expect.stringContaining('must end in its column'), expect.stringContaining('has no')]);
  });

  it('ignores markers in a list or blockquote, with a warning', () => {
    const { ranges, warnings } = detailsOf(doc('- item', '', '  <!-- detail -->', '  text', '  <!-- detail:end -->'));
    expect(ranges).toEqual([]);
    expect(warnings.map((w) => w.line)).toEqual([2, 4]);
  });

  it('warns about a section marker inside raw HTML without moving the following text into it', () => {
    const source = doc('<details>', '<summary>History</summary>', '', '<!-- detail -->', '### Internals', '', 'Old design', '', '</details>', '', 'Basic design', '', '## Next');
    const html = renderDocument(md, source);

    expect(collectIssues(md, source)).toEqual([{ line: 3, message: expect.stringContaining('outside raw HTML elements'), severity: 'warning' }]);
    expect(html).not.toContain('class="seqnotes-detail"');
    expect(html).toMatch(/<\/details>\s*<p data-line="10">Basic design<\/p>/);
  });

  it('warns if a range ends before a raw HTML container closes', () => {
    const explicit = doc('<!-- detail -->', '<div>', '', 'Text', '', '<!-- detail:end -->', '', '</div>');
    const shorthand = doc('<!-- detail -->', '## Internals', '', '<div>', '', 'Text', '', '## Next', '', '</div>');

    for (const source of [explicit, shorthand]) {
      const { ranges, warnings } = detailsOf(source);
      expect(ranges).toEqual([]);
      expect(warnings).toEqual([expect.objectContaining({ message: expect.stringContaining('outside raw HTML elements') })]);
    }
  });

  it('warns about the marker lines in a single raw HTML block', () => {
    const source = doc('<div>', '<!-- detail -->', 'Text', '<!-- detail:end -->', '</div>');
    const { ranges, warnings } = detailsOf(source);

    expect(ranges).toEqual([]);
    expect(warnings.map((warning) => warning.line)).toEqual([1, 3]);
    expect(warnings.every((warning) => warning.message.includes('outside raw HTML elements'))).toBe(true);
  });

  it('allows complete raw HTML containers inside an explicit range', () => {
    const source = doc('<!-- detail -->', '<div title="x > y">', '', '<!-- <span> -->', '<img src="pic.png">', '', '</div>', '', '<!-- detail:end -->');
    const { ranges, warnings } = detailsOf(source);

    expect(ranges).toHaveLength(1);
    expect(warnings).toEqual([]);
    expect(renderDocument(md, source)).toMatch(/<\/div>\s*<\/details>/);
  });

  it('allows a detail marker after a raw HTML container closed in a paragraph', () => {
    const source = doc('<div>', '', 'Text.</div>', '', '<!-- detail -->', '## Internals', '', 'Details.');
    const { ranges, warnings } = detailsOf(source);

    expect(ranges).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  it('allows a detail marker after a complete SVG with a self-closing title', () => {
    const source = doc('<svg>', '<title/>', '<circle r="10"/>', '</svg>', '', '<!-- detail -->', '## Internals', '', 'Details.');
    const { ranges, warnings } = detailsOf(source);

    expect(ranges).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  it('does not take other comments for markers', () => {
    const { ranges, warnings } = detailsOf(doc('<!-- details -->', '## A', '<!-- detailed -->', '<!-- link-headings:end -->'));
    expect(ranges).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('leaves text after the first comment on a labeled marker line in the document', () => {
    const line = '<!-- detail: SQL --> Keep this text <!-- note -->';
    const source = doc(line, '', '## Query', '', 'Text.', '', '<!-- detail:end -->');
    const html = renderDocument(md, source);

    expect(folded(html)).toEqual([]);
    expect(html).toContain(line);
    expect(collectIssues(md, source)).toEqual([{ line: 6, message: expect.stringContaining('has no'), severity: 'warning' }]);
  });

  it('ends a section before the end of the footnotes', () => {
    const { ranges } = detailsOf(doc('<!-- detail -->', '## A', '', 'a[^1]', '', '[^1]: note'));
    expect(ranges).toHaveLength(1);
    const html = renderDocument(md, doc('<!-- detail -->', '## A', '', 'a[^1]', '', '[^1]: note'));
    expect(folded(html)).toEqual(['A a [1]']);
    expect(html.indexOf('</details>')).toBeLessThan(html.indexOf('footnotes'));
  });
});

describe('renderDocument with detail ranges', () => {
  it('folds the ranges in the step descriptions, with their lines, text and size', () => {
    const html = renderDocument(md, PAIRED);
    expect(folded(html)).toEqual(['詳細の説明', '応答 応答の詳細']);
    expect(html).toContain(
      '<details class="seqnotes-detail" data-line="11" data-seqnotes-end-line="13"><summary><span class="seqnotes-detail-label">Details</span><span class="seqnotes-detail-size">1 line</span></summary>',
    );
    expect(html).toContain('<details class="seqnotes-detail" data-line="15" data-seqnotes-end-line="19" data-seqnotes-detail-heading="sn-応答">');
    expect(html).toContain('<span class="seqnotes-detail-label">エラー</span><span class="seqnotes-detail-size">2 lines</span>');
    // In the column of the steps, and without the markers.
    const overview = html.slice(html.indexOf('seqnotes-overview-col'), html.indexOf('後書き'));
    expect(overview.match(/<details/g)).toHaveLength(2);
    expect(overview.match(/<\/details>/g)).toHaveLength(2);
    expect(html).not.toContain('<!-- detail');
    expect(html).toContain('<!-- link-headings:end -->');
  });

  it('closes a section folded at the end of the column inside it', () => {
    const html = renderDocument(md, PAIRED);
    const end = html.indexOf('</div></div>');
    expect(html.lastIndexOf('</details>')).toBeLessThan(end);
  });

  it('shows the text of the heading of a section on its bar', () => {
    const html = renderDocument(md, doc('<!-- detail -->', '## Retry **policy**', '', 'text'));
    expect(html).toContain('<span class="seqnotes-detail-label">Retry policy</span><span class="seqnotes-detail-size">2 lines</span>');
  });

  it('translates the bar, and leaves out the lines for an export', () => {
    const t = (message: string, ...args: (string | number)[]): string =>
      ({ Details: '詳細', '1 line': '1 行', '{0} lines': `${args[0]} 行` } as Record<string, string>)[message] ?? message;
    const html = renderDocument(md, doc('<!-- detail -->', 'a', '', 'b', '<!-- detail:end -->'), { t, forExport: true });
    expect(html).toContain('<details class="seqnotes-detail"><summary><span class="seqnotes-detail-label">詳細</span><span class="seqnotes-detail-size">2 行</span></summary>');
  });

  it('shows the content of a range that cannot be folded', () => {
    const html = renderDocument(md, doc('<!-- detail -->', 'text'));
    expect(html).not.toContain('<details');
    expect(html).toContain('<p data-line="1">text</p>');
    expect(html).toContain('&quot;&lt;!-- detail --&gt;&quot; is not closed');
  });

  it('folds sections that follow one another', () => {
    const html = renderDocument(md, doc('<!-- detail -->', '## A', 'a', '<!-- detail -->', '## B', 'b', '', '## C', 'c'));
    expect(folded(html)).toEqual(['A a', 'B b']);
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html.match(/<\/details>/g)).toHaveLength(2);
  });

  it('closes the boxes of the differences inside a folded section', () => {
    const before = doc('<!-- detail -->', '## A', '', 'a', '', '## B', '', 'b');
    const after = doc('<!-- detail -->', '## A', '', 'a', '', 'added', '', '## B2', '', 'b');
    const { html } = renderDiff(md, before, after, {});
    const detail = html.slice(html.indexOf('<details'), html.indexOf('</details>'));
    expect(detail).toContain('added');
    expect(detail.match(/<div/g)?.length ?? 0).toBe(detail.match(/<\/div>/g)?.length ?? 0);
    expect(html.slice(html.indexOf('</details>'))).toContain('B2');
  });

  it('keeps only deletions from the old section inside its folded range', () => {
    const before = doc('<!-- detail -->', '## A', '', 'Keep this paragraph.', '', 'Old detail.', '', '## Old heading', '', 'Old basic design.', '', '## B', '', 'Keep this too.');
    const after = doc('<!-- detail -->', '## A', '', 'Keep this paragraph.', '', '## B', '', 'Keep this too.');
    const { html, stats } = renderDiff(md, before, after, {});

    expect(stats.deleted).toBe(3);
    expect(folded(html)).toEqual(['A Keep this paragraph. Old detail.']);
    expect(html).toContain('data-line="0" data-seqnotes-end-line="4"');
    expect(html).toMatch(/<\/details>\s*<h2[^>]*>Old heading<\/h2>\s*<p[^>]*>Old basic design\.<\/p>/);
  });

  it('keeps a deleted public section outside the next folded section when its heading takes over the marker', () => {
    const before = doc('## Overview', '', '<!-- detail -->', '### Old implementation', '', 'Old detail.', '', '### Public behavior', '', 'Old basic design.', '', '### Implementation', '', 'Implementation text.');
    const after = doc('## Overview', '', '<!-- detail -->', '### Implementation', '', 'Implementation text.');
    const { html, stats } = renderDiff(md, before, after);

    expect(stats.deleted).toBe(4);
    expect(folded(html)).toEqual(['Old implementation Old detail. Implementation Implementation text.']);
    expect(html).toMatch(/<h3 data-seqnotes-diff="deleted">Public behavior<\/h3>\s*<p data-seqnotes-diff="deleted">Old basic design\.<\/p>\s*<details/);
  });

  it('keeps deleted public blocks outside a newly marked explicit range', () => {
    const before = doc('## Overview', '', 'Keep this.', '', 'Old basic design.', '', 'Keep this too.');
    const after = doc('## Overview', '', '<!-- detail: Implementation -->', 'Keep this.', '', 'Keep this too.', '<!-- detail:end -->');
    const { html, stats } = renderDiff(md, before, after);

    expect(stats.deleted).toBe(1);
    expect(folded(html)).toEqual(['Keep this. Keep this too.']);
    expect(html).toMatch(/<p data-seqnotes-diff="deleted">Old basic design\.<\/p>\s*<details/);
  });

  it('moves a deleted public block past the new explicit end marker', () => {
    const before = doc('Keep this.', '', 'Old basic design.', '', '## After');
    const after = doc('<!-- detail -->', 'Keep this.', '<!-- detail:end -->', '', '## After');
    const { html, stats } = renderDiff(md, before, after);

    expect(stats.deleted).toBe(1);
    expect(folded(html)).toEqual(['Keep this.']);
    expect(html).toMatch(/<\/details>\s*<p data-seqnotes-diff="deleted">Old basic design\.<\/p>\s*<h2/);
  });

  it('keeps consecutive deletions outside a folded section in source order', () => {
    const before = doc('<!-- detail: A -->', '## A', '', 'Kept A.', '', '## Public', '', 'Old basic design.', '', '<!-- detail: B -->', '## B', '', 'Old detail.', '', '## After');
    const after = doc('<!-- detail: A -->', '## A', '', 'Kept A.', '', '## After');
    const { html } = renderDiff(md, before, after);

    expect(folded(html)).toEqual(['A Kept A.']);
    expect(html).toMatch(/<\/details>\s*<h2[^>]*>Public<\/h2>\s*<p[^>]*>Old basic design\.<\/p>\s*<h2[^>]*>B<\/h2>\s*<p[^>]*>Old detail\.<\/p>/);
  });

  it.each([
    ['<!-- detail: Notes for synchronization and cache invalidation -->', '<!-- detail: Transactional error recovery and invalid request handling -->', true],
    ['<!-- detail -->', '<!-- detail -->', false],
  ])('keeps a deleted detail block when the explicit range changes (%s → %s)', (oldMarker, newMarker, wasExplicit) => {
    const before = doc(oldMarker, '## Implementation', '', 'Keep this.', '', 'Deleted detail.', '', 'Keep this too.', ...(wasExplicit ? ['<!-- detail:end -->'] : []));
    const after = doc(newMarker, '## Implementation', '', 'Keep this.', '', 'Keep this too.', '<!-- detail:end -->');
    const { html, stats } = renderDiff(md, before, after);

    expect(stats.deleted).toBe(1);
    expect(folded(html)).toEqual(['Implementation Keep this. Deleted detail. Keep this too.']);
  });
});

describe('renderDocument with omitDetails', () => {
  const omit = (source: string): string => renderDocument(md, source, { forExport: true, omitDetails: true });
  const metas = (html: string): { messages: { text: string; target?: string }[] }[] =>
    [...html.matchAll(/data-seqnotes-meta="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')));

  it('leaves the ranges and their markers out, without bars', () => {
    const html = omit(PAIRED);
    expect(html).not.toContain('<details');
    expect(html).not.toContain('詳細の説明');
    expect(html).not.toContain('応答の詳細');
    expect(html).not.toContain('<h3 id="sn-応答">');
    expect(html).not.toContain('<!-- detail');
    expect(html).toContain('基本の説明');
    expect(html).toContain('<h3 id="sn-照合">照合</h3>');
    // The column of the steps is closed as before, and what follows it is kept.
    expect(html).toContain('<p>基本の説明</p>\n</div></div>\n<!-- link-headings:end -->\n<p>後書き</p>');
  });

  it('unlinks the arrows linked to a heading left out', () => {
    const [meta] = metas(omit(PAIRED));
    expect(meta.messages.map((m) => [m.text, m.target])).toEqual([
      ['照合', 'sn-照合'],
      ['応答', undefined],
    ]);
    // Linked as before without omitDetails.
    expect(metas(renderDocument(md, PAIRED, { forExport: true }))[0].messages[1].target).toBe('sn-応答');
  });

  it('leaves the links to a heading left out as their text', () => {
    const html = omit(
      doc('## Kept', '', 'See [the detail](#removed), [its id](#sn-removed), [kept](#kept) and [a site](https://example.com).', '', '<!-- detail -->', '## Removed', '', 'x'),
    );
    expect(html).toContain('See the detail, its id, <a href="#kept">kept</a> and <a href="https://example.com">a site</a>.');
    expect(html).not.toContain('Removed');
  });

  it('tells the headings with the same text by their ids', () => {
    const html = omit(doc('[first](#same) [second](#same-1)', '', '## Same', '', '<!-- detail -->', '## Same', '', 'x'));
    expect(html).toContain('<a href="#same">first</a> second');
  });

  it('leaves out the footnotes only referred to in the ranges, and numbers the others again', () => {
    const html = omit(
      doc('Text[^a].', '', '<!-- detail -->', 'Detail[^c] and again[^a].', '<!-- detail:end -->', '', 'Last[^b].', '', '[^a]: Note A', '[^b]: Note B', '[^c]: Note C'),
    );
    expect(html).not.toContain('Note C');
    expect(html).toContain('Text<sup class="footnote-ref"><a href="#fn1" id="fnref1">[1]</a></sup>.');
    expect(html).toContain('Last<sup class="footnote-ref"><a href="#fn2" id="fnref2">[2]</a></sup>.');
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Note A <a href="#fnref1" class="footnote-backref">');
    expect(html).toContain('<li id="fn2" class="footnote-item"><p>Note B <a href="#fnref2" class="footnote-backref">');
    // Not the back link of the reference left out.
    expect(html).not.toContain('fnref1:1');
    expect(html).not.toContain('fn3');
  });

  it('numbers the references kept of a footnote again', () => {
    const html = omit(doc('<!-- detail -->', 'Detail[^a].', '<!-- detail:end -->', '', 'Text[^a] and[^a].', '', '[^a]: Note A'));
    expect(html).toContain('Text<sup class="footnote-ref"><a href="#fn1" id="fnref1">[1]</a></sup> and<sup class="footnote-ref"><a href="#fn1" id="fnref1:1">[1:1]</a></sup>.');
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Note A <a href="#fnref1" class="footnote-backref">↩︎</a> <a href="#fnref1:1" class="footnote-backref">↩︎</a></p>');
    expect(html).not.toContain('fnref1:2');
  });

  it('rewrites Markdown links to a renumbered footnote and its references and unlinks omitted ones', () => {
    const html = omit(doc(
      '<!-- detail -->', 'Detail[^a] and[^b].', '<!-- detail:end -->', '',
      'Text[^b] and[^b] with [a note](#fn2), [a reference](#fnref2%3A2), [a removed reference](#fnref2), and [a removed note](#fn1).', '',
      '[^a]: Note A', '[^b]: Note B',
    ));
    expect(html).toContain('with <a href="#fn1">a note</a>, <a href="#fnref1:1">a reference</a>, a removed reference, and a removed note.');
    expect(html).toContain('id="fnref1:1"');
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Note B');
  });

  it('resolves a footnote before a heading with the same fragment and unlinks headings in omitted footnotes', () => {
    const html = omit(doc(
      'Text[^a] with [its footnote](#fn1) and [extra notes](#extra-notes).', '',
      '<!-- detail -->', '## fn1', '', 'Detail[^b].', '<!-- detail:end -->', '',
      '[^a]: Note A', '[^b]: Note B', '', '    ## Extra notes',
    ));
    expect(html).toContain('with <a href="#fn1">its footnote</a> and extra notes.');
    expect(html).not.toContain('id="sn-extra-notes"');
  });

  it('keeps a footnote referred to by a footnote kept', () => {
    const html = omit(doc('Text[^b].', '', '<!-- detail -->', 'Detail[^a].', '<!-- detail:end -->', '', '[^a]: Note A', '[^b]: Note B[^c]', '[^c]: Note C'));
    expect(html).not.toContain('Note A');
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Note B<sup class="footnote-ref"><a href="#fn2" id="fnref2">[2]</a></sup>');
    expect(html).toContain('<li id="fn2" class="footnote-item"><p>Note C');
  });

  it('leaves the list of footnotes out when they are all in the ranges', () => {
    const html = omit(doc('Text.', '', '<!-- detail -->', 'Detail[^a].', '<!-- detail:end -->', '', '[^a]: Note A'));
    expect(html).not.toContain('footnotes');
    expect(html).toContain('<p>Text.</p>');
  });
});

describe('collectIssues of detail markers', () => {
  it('reports the problems of the markers', () => {
    expect(collectIssues(md, doc('<!-- detail -->', 'text', '', '<!-- detail:end -->', '', '<!-- detail:end -->'))).toEqual([
      { line: 5, message: expect.stringContaining('has no'), severity: 'warning' },
    ]);
    expect(collectIssues(md, doc('<!-- detail -->', 'text'))).toEqual([{ line: 0, message: expect.stringContaining('is not closed'), severity: 'warning' }]);
  });
});
