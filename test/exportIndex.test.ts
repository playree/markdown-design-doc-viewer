import { describe, expect, it } from 'vitest';
import { documentInfo, groupByFolder, indexBody, isDesignDocSource, mayHaveFrontMatter, traceCounts, type IndexEntry } from '../src/export/exportIndex';
import { traceSummary } from '../src/markdown/traceability';
import { formatMessage, type Translate } from '../src/shared/l10n';
import { createMarkdown } from '../src/markdown/render';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');

describe('documentInfo', () => {
  it('takes the title and the main entries of the front matter', () => {
    const source = doc('---', 'type: design_doc', 'title: Login', 'version: "1.2"', 'status: draft', 'updated:', 'owner: me', '---', '', '# Heading');
    expect(documentInfo(md, source, 'login.md')).toEqual({ title: 'Login', meta: { version: '1.2', status: 'draft' }, designDoc: true });
  });

  it('hides the entries without the front matter', () => {
    expect(documentInfo(md, doc('---', 'title: Login', 'status: draft', '---'), 'login.md', false)).toEqual({ title: 'Login', meta: {}, designDoc: false });
  });

  it('tells a design document by its type, also without the front matter', () => {
    expect(documentInfo(md, doc('---', 'type: "design_doc"', '---'), 'a.md').designDoc).toBe(true);
    expect(documentInfo(md, doc('---', 'type: design_doc', 'status: draft', '---'), 'a.md', false)).toEqual({ title: 'a.md', meta: {}, designDoc: true });
    expect(documentInfo(md, doc('---', 'type: api', '---'), 'a.md').designDoc).toBe(false);
    expect(documentInfo(md, doc('# A', '', 'type: design_doc'), 'a.md').designDoc).toBe(false);
  });

  it('falls back to the first h1, then the file name', () => {
    expect(documentInfo(md, '# Main', 'doc.md')).toEqual({ title: 'Main', meta: {}, designDoc: false });
    expect(documentInfo(md, 'text', 'doc.md')).toEqual({ title: 'doc.md', meta: {}, designDoc: false });
  });
});

describe('mayHaveFrontMatter', () => {
  it('tells the documents that start with ---', () => {
    expect(mayHaveFrontMatter('---\ntype: design_doc\n---')).toBe(true);
    expect(mayHaveFrontMatter('\uFEFF---\r\ntitle: A')).toBe(true);
    expect(mayHaveFrontMatter('# A\n---\n')).toBe(false);
    expect(mayHaveFrontMatter('----\n')).toBe(false);
  });
});

describe('groupByFolder', () => {
  it('puts the top folder first, each folder before its subfolders, and the files by name', () => {
    const entries = [
      { folder: 'b', file: 'x.md' },
      { folder: '', file: 'z.md' },
      { folder: 'a-b', file: 'w.md' },
      { folder: 'a/c', file: 'y.md' },
      { folder: 'a', file: 'v.md' },
      { folder: '', file: 'a.md' },
    ];
    expect(groupByFolder(entries).map(({ folder, entries: files }) => [folder, files.map((entry) => entry.file)])).toEqual([
      ['', ['a.md', 'z.md']],
      ['a', ['v.md']],
      ['a/c', ['y.md']],
      ['a-b', ['w.md']],
      ['b', ['x.md']],
    ]);
  });
});

describe('indexBody', () => {
  const entry = (folder: string, file: string, meta: Record<string, string> = {}): IndexEntry => ({
    href: `${folder ? `${folder}/` : ''}${file.replace(/\.md$/, '.html')}`,
    folder,
    file,
    title: file.replace(/\.md$/, ''),
    meta,
  });

  it('makes a table for each folder, the top one first', () => {
    const html = indexBody('Docs', [entry('b', 'x.md'), entry('', 'z.md'), entry('a-b', 'w.md'), entry('a/c', 'y.md'), entry('a', 'v.md'), entry('', 'a.md')], formatMessage);
    expect(html).toContain('<h1>Docs</h1>');
    const order = ['href="a.html"', 'href="z.html"', '<h2>a/</h2>', '<h2>a/c/</h2>', '<h2>a-b/</h2>', '<h2>b/</h2>'].map((s) => html.indexOf(s));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(html.match(/<table>/g)).toHaveLength(5);
  });

  it('shows only the columns that a document has', () => {
    const html = indexBody('Docs', [entry('', 'a.md', { status: 'draft' }), entry('', 'b.md')], formatMessage);
    expect(html).toContain('<thead><tr><th data-seqnotes-column="title">Title</th><th data-seqnotes-column="file">File</th><th data-seqnotes-column="status">Status</th></tr></thead>');
    expect(html).toContain('<td class="seqnotes-index-status"><span>draft</span></td>');
    expect(html).toContain('<td class="seqnotes-index-status"></td>');
    expect(html).not.toContain('Version');
  });

  it('shows the numbers of open questions and changes when a document has some', () => {
    const trace = { todos: 2, changes: [{ change: '改修', count: 3 }, { change: 'New <api>', count: 1 }] };
    const html = indexBody('Docs', [{ ...entry('', 'a.md', { status: 'draft' }), trace }, { ...entry('', 'b.md'), trace: { todos: 0, changes: [] } }, entry('', 'c.md')], formatMessage);
    expect(html).toContain('<th data-seqnotes-column="status">Status</th><th data-seqnotes-column="todos">To verify</th><th data-seqnotes-column="trace-changes">Change</th></tr>');
    expect(html).toContain('<td class="seqnotes-index-todos" data-seqnotes-sort="2"><span>2</span></td><td class="seqnotes-index-trace-changes" data-seqnotes-sort="4" title="改修: 3\nNew &lt;api&gt;: 1"><span>4</span></td>');
    // None, or not known.
    expect(html).toContain('<td class="seqnotes-index-todos" data-seqnotes-sort="0"></td><td class="seqnotes-index-trace-changes" data-seqnotes-sort="0"></td>');
    expect(html).toContain('<td class="seqnotes-index-todos"></td><td class="seqnotes-index-trace-changes"></td>');
  });

  it('leaves out the columns of open questions and changes when no document has any', () => {
    const html = indexBody('Docs', [{ ...entry('', 'a.md'), trace: { todos: 0, changes: [] } }], formatMessage);
    expect(html).not.toContain('seqnotes-index-todos');
    expect(html).not.toContain('To verify');
  });

  it('counts the changes by their value', () => {
    const tokens = md.parse(doc('# A', '<!-- trace: change=改修 -->', '# B', '<!-- trace: change=__proto__ -->', '# C', '<!-- trace: change=改修 -->', '', '> [!TODO]', '> Check.'), {});
    expect(traceCounts(traceSummary(tokens))).toEqual({ todos: 1, changes: [{ change: '改修', count: 2 }, { change: '__proto__', count: 1 }] });
  });

  it('escapes the texts and translates the headers', () => {
    const t: Translate = (message) => ({ Title: 'タイトル', File: 'ファイル', Version: '版数' })[message] ?? message;
    const html = indexBody('A & B', [{ ...entry('<x>', 'a.md', { version: '"1"' }), title: '<b>' }], t);
    expect(html).toContain('<h1>A &amp; B</h1>');
    expect(html).toContain('<h2>&lt;x&gt;/</h2>');
    expect(html).toContain('>&lt;b&gt;</a>');
    expect(html).toContain('<span>&quot;1&quot;</span>');
    expect(html).toContain('>タイトル</th><th data-seqnotes-column="file">ファイル</th><th data-seqnotes-column="version">版数</th>');
  });

  it('gives the texts of the search box to the script', () => {
    const t: Translate = (message) => ({ '{0} of {1} documents': '{1} 件中 {0} 件' })[message] ?? message;
    const html = indexBody('Docs', [entry('', 'a.md')], t);
    expect(html).toMatch(/^<div class="seqnotes-index" data-seqnotes-filter-label="Filter" [^>]*data-seqnotes-count="\{1\} 件中 \{0\} 件"/);
  });

  it('shows the changes of the documents when they were compared with a revision', () => {
    const t: Translate = (message, ...args) => formatMessage(({ New: '新規', '{0} added': '追加 {0}' } as Record<string, string>)[message] ?? message, ...args);
    const html = indexBody(
      'Docs',
      [
        { ...entry('', 'a.md'), changes: { stats: { added: 1, changed: 0, deleted: 2 }, isNew: false } },
        { ...entry('', 'b.md'), changes: { stats: { added: 3, changed: 0, deleted: 0 }, isNew: true } },
        { ...entry('', 'c.md'), changes: { stats: { added: 0, changed: 0, deleted: 0 }, isNew: false } },
        entry('', 'd.md'),
      ],
      t,
    );
    expect(html).toContain('<th data-seqnotes-column="changes">Changes</th>');
    expect(html).toContain(
      '<td class="seqnotes-index-changes" data-seqnotes-sort="3"><span class="seqnotes-diff-counts"><span class="seqnotes-diff-count" data-kind="added">追加 1</span><span class="seqnotes-diff-count" data-kind="deleted">2 deleted</span></span></td>',
    );
    expect(html).toContain(`data-seqnotes-sort="${Number.MAX_SAFE_INTEGER}"><span class="seqnotes-index-new">新規</span>`);
    expect(html).toContain('data-seqnotes-sort="0"><span class="seqnotes-index-unchanged">No changes</span>');
    expect(html).toContain('<td class="seqnotes-index-changes"></td>');
    expect(indexBody('Docs', [entry('', 'a.md')], formatMessage)).not.toContain('Changes');
  });

  it('takes the header of the file names and the placeholder of the search box', () => {
    const html = indexBody('Docs', [entry('', 'a.md')], formatMessage, { fileLabel: 'No.', filterPlaceholder: 'Filter <docs>' });
    expect(html).toContain('<th data-seqnotes-column="file">No.</th>');
    expect(html).toContain('data-seqnotes-filter-placeholder="Filter &lt;docs&gt;"');
  });

  it('keeps the order of the entries when asked to', () => {
    const html = indexBody('Docs', [entry('', 'z.md'), entry('b', 'y.md'), entry('', 'a.md'), entry('a', 'x.md')], formatMessage, { keepOrder: true });
    const order = ['href="z.html"', 'href="a.html"', '<h2>b/</h2>', '<h2>a/</h2>'].map((s) => html.indexOf(s));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  it('shows a text in place of the tables without documents', () => {
    const html = indexBody('Docs', [], formatMessage, { empty: 'No <docs>.' });
    expect(html).toContain('<p class="seqnotes-index-empty">No &lt;docs&gt;.</p>');
    expect(html).not.toContain('<table>');
  });
});

describe('isDesignDocSource', () => {
  it('tells a design document by its front matter alone, as documentInfo does', () => {
    const sources = [
      '---\ntype: design_doc\ntitle: A\n---\n# B',
      '---\r\ntype: design_doc\r\n...\r\n# B',
      '---\ntype: other\n---\n# B',
      '---\ntitle: A\n---',
      '---  \ntype: design_doc\n---  ',
      '---\ntype: design_doc\n',
      '---\n\ntype: design_doc\n---',
      '---\ntype: design_doc\n  ---\nb: c\n---',
      '# A\n---\ntype: design_doc\n---',
      '',
    ];
    for (const source of sources) {
      expect(isDesignDocSource(md, source), source).toBe(documentInfo(md, source, 'x').designDoc);
    }
    expect(isDesignDocSource(md, sources[0])).toBe(true);
    expect(isDesignDocSource(md, sources[1])).toBe(true);
  });
});
