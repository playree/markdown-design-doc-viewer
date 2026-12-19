import { describe, expect, it } from 'vitest';
import { parseRevision, renderDiff } from '../src/diff/diffRender';
import { createMarkdown, renderDocument, type RenderEnv } from '../src/markdown/render';
import { attachTraceSources } from '../src/markdown/traceability';
import { attachWireframes, loadWireframes, wireframeSources } from '../src/markdown/wireframe';
import { formatMessage, type Translate } from '../src/shared/l10n';
import { exampleDocuments } from './exampleDocuments';

const md = createMarkdown();
const doc = (...lines: string[]): string => lines.join('\n');

/** The opening tags with a diff mark, in order. */
const marks = (html: string): string[] => Array.from(html.matchAll(/<(\w+)[^>]*data-seqnotes-diff="(\w+)"/g), (m) => `${m[1]}:${m[2]}`);

describe('renderDiff', () => {
  it('marks nothing when the document did not change', () => {
    const source = doc('# Title', '', 'Text.', '', '- a', '- b');
    const result = renderDiff(md, source, source);
    expect(result.html).toBe(renderDocument(md, source));
    expect(result.stats).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(result.old).toEqual([]);
  });

  it('marks the paragraphs added, changed and deleted', () => {
    const before = doc('# Title', '', 'ユーザー情報を取得する。', '', 'Removed text.');
    const after = doc('# Title', '', 'ユーザー情報を更新する。', '', 'Something else entirely.');
    const result = renderDiff(md, before, after);
    expect(marks(result.html)).toEqual(['p:changed', 'p:deleted', 'p:added']);
    expect(result.old).toEqual(['<p>ユーザー情報を取得する。</p>\n']);
    expect(result.html).toContain('data-seqnotes-diff-old="0"');
    expect(result.stats).toEqual({ added: 1, changed: 1, deleted: 1 });
  });

  it('puts a deleted block where it was, without source line nor heading id', () => {
    const result = renderDiff(md, doc('# A', '', '## Removed', '', '# B'), doc('# A', '', '# B'));
    expect(result.html).toMatch(/<h1 id="sn-a"[^>]*>A<\/h1>\n<h2 data-seqnotes-diff="deleted">Removed<\/h2>\n<h1 id="sn-b"/);
  });

  it('rewrites the local links of the deleted and old blocks for an export', () => {
    const resolveLink = (path: string): string => `out/${path}`;
    const result = renderDiff(md, doc('# A', '', '[Spec](spec.pdf#p2)', '', 'Old [b](b.md) text.'), doc('# A', '', 'New [b](b.md) words here.'), { resolveLink });
    expect(result.html).toContain('href="out/spec.pdf#p2"');
    expect(result.old.join('')).toContain('href="out/b.md"');
    expect(result.html).toContain('href="out/b.md"');
  });

  it('resolves the images of a deleted block once', () => {
    const resolveResource = (src: string): string => `res:${src}`;
    const result = renderDiff(md, doc('# A', '', '<img src="a.png">', '', '![b](b.png)', '', '# B'), doc('# A', '', '# B'), { resolveResource });
    expect(result.html).toContain('src="res:a.png"');
    expect(result.html).toContain('src="res:b.png"');
    expect(result.html).not.toContain('res:res:');
  });

  it('renders a deleted wireframe when only the compared document refers to it', async () => {
    const before = doc('# Design', '', '[Legacy screen](screens/legacy.html)', '', '[Shared screen](screens/shared.html)');
    const after = doc('# Design', '', '[Shared screen](screens/shared.html)');
    const sources = wireframeSources(md.parse(after, {}), md.parse(before, {}));
    expect(sources).toEqual(['screens/shared.html', 'screens/legacy.html']);
    const wireframes = await loadWireframes(md, sources, async (src) => src === 'screens/legacy.html' ? '<button>Legacy action</button>' : '<button>Shared action</button>');
    const { html, stats } = renderDiff(md, before, after, { wireframes });
    expect(html).toMatch(/data-seqnotes-diff="deleted"[^]*?&lt;button&gt;Legacy action&lt;\/button&gt;/);
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 1 });
  });

  it('compares the items of a list and the rows of a table inside them', () => {
    const before = doc('- a', '- b', '- c', '', '| h | i |', '|---|---|', '| 1 | 2 |', '| 3 | 4 |');
    const after = doc('- a', '- c', '- d', '', '| h | i |', '|---|---|', '| 1 | 2 |', '| 5 | 6 |', '| 3 | 4 |');
    const { html, stats } = renderDiff(md, before, after);
    expect(marks(html)).toEqual(['li:deleted', 'li:added', 'tr:added']);
    expect(html).toMatch(/<ul[^>]*>\n<li[^>]*>a<\/li>\n<li data-seqnotes-diff="deleted">b<\/li>/);
    expect(html).toMatch(/<tbody[^>]*>[^]*<tr[^>]*data-seqnotes-diff="added">\n<td>5<\/td>[^]*<\/tbody>/);
    expect(stats).toEqual({ added: 2, changed: 0, deleted: 1 });
  });

  it('uses the current detail columns for the previous cells of changed and deleted rows', () => {
    const columns = ['| Item | Rule |', '| --- | --- |'];
    const before = doc(...columns, '| Account name is required | Previous rule |', '| B | Deleted rule |');
    const after = doc('<!-- table: detail=Rule -->', ...columns, '| Account name is required | |');
    const { html, old } = renderDiff(md, before, after);
    expect(old[0]).toContain('<td class="seqnotes-cell-detail" data-seqnotes-detail-column="1">Previous rule</td>');
    expect(html).toMatch(/<tr data-seqnotes-diff="deleted">\n<td>B<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="1">Deleted rule<\/td>/);
  });

  it('finds a detail column moved to another index, or after a column removed, in the previous cells', () => {
    const rows = ['| A | Old rule |', '| B | Deleted rule |'];
    // Moved from the second column to the first one.
    const moved = renderDiff(md, doc('| Item | Rule |', '| --- | --- |', ...rows), doc('<!-- table: detail=Rule -->', '| Rule | Item |', '| --- | --- |', '| New rule | A |'));
    expect(moved.old[1]).toMatch(/<td>A<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="0">Old rule<\/td>/);
    expect(moved.html).toMatch(/<td>B<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="0">Deleted rule<\/td>/);
    // The third column now the second one; the removed column is not folded.
    const removed = renderDiff(
      md,
      doc('| Note | Item | Rule |', '| --- | --- | --- |', '| x | A | Old rule |', '| y | B | Deleted rule |'),
      doc('<!-- table: detail=Rule -->', '| Item | Rule |', '| --- | --- |', '| A | New rule |'),
    );
    expect(removed.old[1]).toMatch(/<td>x<\/td>\n<td>A<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="1">Old rule<\/td>/);
    expect(removed.html).toMatch(/<td>y<\/td>\n<td>B<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="1">Deleted rule<\/td>/);
  });

  it('finds the detail columns in the previous cells by their headers when columns are moved or added', () => {
    const before = doc('| Item | Rule |', '| --- | --- |', '| A | Old rule |', '| B | Deleted rule |');
    const after = doc('<!-- table: detail=Rule -->', '| Note | Rule | Item |', '| --- | --- | --- |', '| x | New rule | A |');
    const { html, old } = renderDiff(md, before, after);
    // The header row is changed too.
    expect(old[1]).toMatch(/<td>A<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="1">Old rule<\/td>/);
    expect(html).toMatch(/<td>B<\/td>\n<td class="seqnotes-cell-detail" data-seqnotes-detail-column="1">Deleted rule<\/td>/);
  });

  it('folds a deleted group heading whose label comes from a new detail column', () => {
    const columns = ['| Item | Rule |', '| --- | --- |'];
    const before = doc('<!-- table: group -->', ...columns, '| | Old heading |', '| Account | Required |');
    const after = doc('<!-- table: group detail=Rule -->', ...columns, '| Account | Required |');
    const { html } = renderDiff(md, before, after);
    expect(html).toMatch(/<td colspan="2" class="seqnotes-table-group-cell seqnotes-cell-detail" data-seqnotes-detail-columns="1">[^]*Old heading/);
  });

  it('folds a deleted cell and its formerly merged copy', () => {
    const columns = ['| Item | Rule |', '| --- | --- |'];
    const before = doc('<!-- table: merge=Item,Rule -->', ...columns, '| A | Required |', '| B | Deleted rule |');
    const after = doc('<!-- table: detail=Rule -->', ...columns, '| A | Required |');
    const { html } = renderDiff(md, before, after);
    expect(html).toContain('<span class="seqnotes-cell-sub seqnotes-cell-detail">Deleted rule</span>');
    expect(html).toContain('<td class="seqnotes-cell-hidden seqnotes-cell-detail" data-seqnotes-detail-column="1">Deleted rule</td>');
  });

  it('does not take numbering the items of a list again as a change', () => {
    const { html } = renderDiff(md, doc('1. a', '2. b'), doc('1. new', '2. a', '3. b'));
    expect(marks(html)).toEqual(['li:added']);
  });

  it('wraps a changed code block, whose renderer leaves out the attributes', () => {
    const { html, old } = renderDiff(md, doc('```js', 'x = 1;', '```'), doc('```js', 'x = 2;', '```'));
    expect(html).toMatch(/^<div class="seqnotes-diff-block" data-seqnotes-diff="changed" data-seqnotes-diff-old="0">\n<pre><code[^]*<\/pre>\n<\/div>\n$/);
    expect(old[0]).toContain('<pre><code');
  });

  it('ignores the changes of HTML comments', () => {
    const { stats } = renderDiff(md, doc('Text.', '', '<!-- link-headings:end -->'), doc('Text.'));
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(renderDiff(md, doc('Text.', '', '<!-- a -->  <!-- b -->'), doc('Text.')).stats).toEqual({ added: 0, changed: 0, deleted: 0 });
  });

  it('shows the changes of an HTML block with something after its comments, at once', () => {
    const block = '<!-- a -->'.repeat(30) + '<b>x</b>';
    expect(renderDiff(md, doc('Text.', '', block), doc('Text.')).stats).toEqual({ added: 0, changed: 0, deleted: 1 });
    // Text after the end of a comment is shown, though it ends with `-->`.
    expect(renderDiff(md, doc('Text.', '', '<!-- a --> b -->'), doc('Text.')).stats).toEqual({ added: 0, changed: 0, deleted: 1 });
  });

  it('keeps a diagram beside its steps, and the deleted steps out of the links', () => {
    const diagram = (arrow: string): string[] => ['```mermaid', '%% @link-headings', 'sequenceDiagram', `  A->>B: ${arrow}`, '```', ''];
    const before = doc('# Flow', '', ...diagram('ユーザー情報を取得'), '## ユーザー情報を取得', '', '## 古い処理', '', '<!-- link-headings:end -->');
    const after = doc('# Flow', '', ...diagram('ユーザー情報を更新'), '## ユーザー情報を更新', '', '<!-- link-headings:end -->');
    const { html, old } = renderDiff(md, before, after);
    expect(html).toContain('<div class="seqnotes-pair"');
    expect(html).toMatch(/<div class="seqnotes-seq-col"><div class="seqnotes-mermaid" data-line="2" data-seqnotes-diff="changed" data-seqnotes-diff-old="0" data-seqnotes-meta=/);
    // The revision's diagram is drawn as it was, without links.
    expect(old[0]).toMatch(/^<div class="seqnotes-mermaid"><pre/);
    expect(html).toMatch(/<div class="seqnotes-overview-col">[^]*<h2 data-seqnotes-diff="deleted">古い処理<\/h2>/);
    // The same warnings as the document alone (none).
    expect(html).not.toContain('seqnotes-warnings');
    expect(html).not.toContain('seqnotes-unlinked');
  });
});

describe('renderDiff around the blocks that show nothing', () => {
  it('keeps a deleted block after the end of the steps out of them', () => {
    const before = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  A->>B: x', '```', '', '## x', '', '<!-- link-headings:end -->', '', 'Tail paragraph.');
    const after = doc('```mermaid', '%% @link-headings', 'sequenceDiagram', '  A->>B: x', '```', '', '## x', '', '<!-- link-headings:end -->');
    const { html } = renderDiff(md, before, after);
    expect(html).toMatch(/<\/div><\/div>\n<!-- link-headings:end -->\n?<p data-seqnotes-diff="deleted">Tail paragraph.<\/p>/);
  });

  it('does not show the changes of a hidden front matter', () => {
    const { html, stats } = renderDiff(md, doc('---', 'title: a', '---', '', 'Text.'), doc('---', 'title: b', '---', '', 'Text.'), { frontMatter: false });
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(html).not.toContain('data-seqnotes-diff');
  });

  it('does not take lines wrapped again as a change', () => {
    const { stats } = renderDiff(md, doc('A long sentence', 'that wraps.'), doc('A long sentence that', 'wraps.'));
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 0 });
  });

  it('keeps the numbers of an ordered list with a deleted item', () => {
    const { html } = renderDiff(md, doc('1. A', '2. B', '3. C'), doc('1. B', '2. C'));
    expect(html).toMatch(/<li value="1" data-seqnotes-diff="deleted">A<\/li>\n<li[^>]* value="1">B<\/li>\n<li[^>]* value="2">C<\/li>/);
  });

  it('gives the footnotes of the revision ids of their own', () => {
    const { html } = renderDiff(md, doc('Old text here[^1].', '', '[^1]: old note'), doc('Different words entirely[^1].', '', '[^1]: new note'));
    expect(html.match(/id="fnref1"/g)).toHaveLength(1);
  });
});

describe('renderDiff of documents parsed before', () => {
  it('renders the revision parsed once (parseRevision) and the document parsed with its files as their sources', async () => {
    const t: Translate = (message, ...args) => `[${formatMessage(message, ...args)}]`;
    const docs = await exampleDocuments(md);
    // Each document compared with itself edited (every 5th line left out, with others changed), and with another one.
    const edited = (source: string): string => source.split('\n').filter((_, i) => i % 5 !== 3).map((line, i) => (i % 9 === 4 ? `${line} changed` : line)).join('\n');
    for (const [i, doc] of docs.entries()) {
      const other = docs[(i + 1) % docs.length];
      for (const before of [edited(doc.source), other.source, doc.source]) {
        const wireframes = { ...other.wireframes, ...doc.wireframes };
        const env: RenderEnv = { t, wireframes, traceSources: doc.traceSources, rules: doc.rules, frontMatter: i % 2 === 0, messageWrapWidth: 24, resolveResource: (src) => `res:${src}` };
        const expected = renderDiff(md, before, doc.source, env);
        const afterEnv: RenderEnv = { t };
        const after = { tokens: md.parse(doc.source, afterEnv), env: afterEnv };
        attachWireframes(md, after.tokens, doc.wireframes);
        attachTraceSources(after.tokens, doc.traceSources, t);
        const revision = parseRevision(md, before, t);
        const snapshot = JSON.stringify([revision.tokens, after.tokens]);
        for (let k = 0; k < 2; k++) {
          expect(renderDiff(md, before, doc.source, env, { before: revision, after }), doc.name).toEqual(expected);
        }
        expect(JSON.stringify([revision.tokens, after.tokens]), doc.name).toBe(snapshot);
      }
    }
  });
});
