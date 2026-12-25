import { describe, expect, it } from 'vitest';
import { exportLinks, updateExportLinks } from '../src/export/exportLinks';
import { controlTitles, documentTitle, exportDiff, exportFileName, exportPage, imagePath, imageType, isExternalUrl, parseForExport, renderDiffForExport, renderForExport, sharedAssets, stripSourceMap } from '../src/export/exportPage';
import { formatMessage, type Translate } from '../src/shared/l10n';
import { createMarkdown } from '../src/markdown/render';
import { attachTraceSources } from '../src/markdown/traceability';
import { attachWireframes } from '../src/markdown/wireframe';
import { exampleDocuments } from './exampleDocuments';

const md = createMarkdown();

const doc = (...lines: string[]): string => lines.join('\n');

describe('documentTitle', () => {
  it('takes the title of the front matter first', () => {
    expect(documentTitle(md, doc('---', 'title: Login', '---', '', '# Heading'), 'login.md')).toBe('Login');
  });

  it('takes the first h1, then the file name', () => {
    expect(documentTitle(md, doc('## Sub', '', '# Main', '', '# Other'), 'doc.md')).toBe('Main');
    expect(documentTitle(md, '## Sub', 'doc.md')).toBe('doc.md');
  });
});

describe('exportFileName', () => {
  it('replaces the Markdown extension with .html', () => {
    expect(exportFileName('login.md')).toBe('login.html');
    expect(exportFileName('Login.MARKDOWN')).toBe('Login.html');
    expect(exportFileName('notes.txt')).toBe('notes.txt.html');
  });
});

describe('images', () => {
  it('tells external URLs from local paths', () => {
    expect(['https://example.com/a.png', 'data:image/png;base64,AA', '//host/a.png', '#top'].every(isExternalUrl)).toBe(true);
    expect(['a.png', '/img/a.png', '../a.png'].some(isExternalUrl)).toBe(false);
  });

  it('decodes the path without its query and fragment', () => {
    expect(imagePath('my%20image.png?v=1#x')).toBe('my image.png');
    expect(imagePath('100%.png')).toBe('100%.png');
  });

  it('knows the types that are embedded', () => {
    expect(imageType('a/b.PNG')).toBe('image/png');
    expect(imageType('a.svg')).toBe('image/svg+xml');
    expect(imageType('a.pdf')).toBeUndefined();
  });
});

describe('renderForExport', () => {
  it('renders a document parsed before (parseForExport) with its files attached as it renders its source', async () => {
    const t: Translate = (message, ...args) => `[${formatMessage(message, ...args)}]`;
    for (const { name, source, wireframes, traceSources } of await exampleDocuments(md)) {
      for (const omitDetails of [false, true]) {
        const env = { t, omitDetails, frontMatter: !omitDetails, headingNumbers: omitDetails, messageWrapWidth: 20 };
        const image = async (path: string): Promise<string> => `image:${path}`;
        const expected = await renderForExport(md, source, { ...env, wireframes, traceSources }, image, { checkOmittedWireframes: true });
        const parsed = parseForExport(md, source, env);
        attachWireframes(md, parsed.tokens, wireframes);
        attachTraceSources(parsed.tokens, traceSources, t);
        const actual = await renderForExport(md, parsed, { ...env, wireframes, traceSources }, image, { checkOmittedWireframes: true });
        expect(actual, `${name} omitDetails=${omitDetails}`).toEqual(expected);
      }
    }
  });

  it('uses a placeholder for a cross-drive Markdown link until the page body is rendered', async () => {
    const links = exportLinks(() => 'file:///C:/docs/b.html');
    const source = '[design](b.md?v=1&mode=2#overview) <a href="b.md">raw</a> [web](https://example.com)';
    const { html } = await renderForExport(md, source, { resolveLink: links.resolveLink }, async (path) => path);
    expect(html).not.toContain('file:');
    expect(links.finish(html)).toContain('<a href="file:///C:/docs/b.html?v=1&amp;mode=2#overview">design</a>');
    expect(links.finish(html)).toContain('<a href="b.md">raw</a> <a href="https://example.com">web</a>');
  });

  it('decides a link when the page is prepared, not when the document is rendered', async () => {
    const saved = new Set<string>();
    const decisions: string[] = [];
    const links = exportLinks((path) => {
      const link = { fallback: `../src/${path}`, destinations: [{ target: path, href: path.replace('.md', '.html') }] };
      return { ...link, decide: () => (decisions.push(path), saved.has(path) ? link.destinations[0].href : link) };
    });
    const { html } = await renderForExport(md, '[b](b.md) [c](c.md#x) [b again](b.md)', { resolveLink: links.resolveLink }, async (path) => path);
    expect(decisions).toEqual([]);
    // Saved after the document was rendered, before its page is.
    saved.add('b.md');
    const page = links.prepare(html);
    expect(decisions).toEqual(['b.md', 'c.md']);
    expect(page.html).toContain('<a href="b.html">b</a> <a href="../src/c.md#x">c</a> <a href="b.html">b again</a>');
    expect(page.updates.map((update) => update.destinations.map((d) => d.target))).toEqual([['c.md']]);
  });

  it('updates only the Markdown links to documents that were saved in the batch', async () => {
    const links = exportLinks((path) => ({ fallback: `../src/${path}`, destinations: [{ target: path, href: path.replace('.md', '.html') }] }));
    const source = '設計書 [saved](b.md?view=1#overview) [missing](c.md) <a href="../src/b.md">raw</a> [saved again](b.md)';
    const { html } = await renderForExport(md, source, { resolveLink: links.resolveLink }, async (path) => path);
    const saved = links.prepare(html);
    expect(saved.html).toContain('<a href="../src/b.md?view=1#overview">saved</a>');
    const updated = updateExportLinks(saved.html, saved.updates, new Set(['b.md']));
    expect(updated).toContain('<a href="b.html?view=1#overview">saved</a> <a href="../src/c.md">missing</a> <a href="../src/b.md">raw</a>');
    expect(updated).toContain('<a href="b.html">saved again</a>');
    const edited = saved.html.replace('b.md?view=1', 'a.md?view=1');
    expect(updateExportLinks(edited, saved.updates, new Set(['b.md']))).toContain('<a href="../src/a.md?view=1#overview">saved</a>');
  });

  it('chooses the first saved HTML destination when a document has multiple output paths', async () => {
    const destinations = [{ target: 'alias.html', href: 'alias.html' }, { target: 'actual.html', href: 'actual.html' }];
    const links = exportLinks(() => ({ fallback: 'document.md', destinations }));
    const { html } = await renderForExport(md, '[design](document.md#overview)', { resolveLink: links.resolveLink }, async (path) => path);
    const saved = links.prepare(html);
    expect(updateExportLinks(saved.html, saved.updates, new Set(['actual.html']))).toContain('href="actual.html#overview"');
    expect(updateExportLinks(saved.html, saved.updates, new Set(['alias.html', 'actual.html']))).toContain('href="alias.html#overview"');
  });

  it('resolves the local images and leaves the external ones', async () => {
    const seen: string[] = [];
    const { html } = await renderForExport(md, doc('![a](a.png) ![b](https://example.com/b.png) ![c](c%20d.png)'), {}, async (src) => {
      seen.push(src);
      return `resolved/${src}?"`;
    });
    expect(seen).toEqual(['a.png', 'c%20d.png']);
    expect(html).toContain('src="resolved/a.png?&quot;"');
    expect(html).toContain('src="https://example.com/b.png"');
    expect(html).not.toContain('seqnotes-export-resource');
  });

  it('resolves the local images of raw HTML', async () => {
    const { html } = await renderForExport(md, doc('<p><img src="a.png" width="49%"></p>', '', 'text <img src="https://example.com/b.png">'), {}, async (src) =>
      src === 'a.png' ? 'data:image/png;base64,AA' : src,
    );
    expect(html).toContain('<img src="data:image/png;base64,AA" width="49%">');
    expect(html).toContain('<img src="https://example.com/b.png">');
  });

  it('keeps the query and fragment of a link, not of a data URI', async () => {
    const { html } = await renderForExport(md, '![a](icons.svg#save) ![b](a.png?v=1) ![c](c.png#x)', {}, async (src) =>
      src.startsWith('c') ? 'data:image/png;base64,AA' : `../${imagePath(src)}`,
    );
    expect(html).toContain('src="../icons.svg#save"');
    expect(html).toContain('src="../a.png?v=1"');
    expect(html).toContain('src="data:image/png;base64,AA"');
  });

  it('renders without the source lines', async () => {
    const { html } = await renderForExport(md, '# Title', {}, async (src) => src);
    expect(html).not.toContain('data-line');
  });

  it('uses a heading left in the body as the title, with front matter still taking priority', async () => {
    const first = doc('<!-- detail -->', '# Hidden', '', 'Detail.', '<!-- detail:end -->');
    const kept = doc(first, '', '# Visible');
    const image = async (src: string): Promise<string> => src;
    expect((await renderForExport(md, kept, {}, image)).title).toBe('Hidden');
    expect(await renderForExport(md, kept, { omitDetails: true }, image)).toMatchObject({
      title: 'Visible',
      html: '<h1 id="sn-visible">Visible</h1>\n',
    });
    expect((await renderForExport(md, first, { omitDetails: true }, image)).title).toBe('');
    expect((await renderForExport(md, doc('---', 'title: Template', '---', '', kept), { omitDetails: true }, image)).title).toBe('Template');
  });

  it('gives the CLI the omitted wireframes with selectors for checking outside the exported body', async () => {
    const source = doc(
      '<!-- detail -->', '', '<!-- wireframe: item.1="#absent" -->', '', '![Omitted](omit.html)', '',
      '![No selectors](plain.html)', '', '<!-- detail:end -->', '', '![Kept](keep.html)',
    );
    const env = {
      omitDetails: true,
      wireframes: {
        'omit.html': { html: '<img src="icon.svg">', stylesheets: {} },
        'plain.html': { html: '<p>Also omitted</p>', stylesheets: {} },
        'keep.html': { html: '<p>Visible</p>', stylesheets: {} },
      },
    };
    const image = async (src: string): Promise<string> => `resolved/${src}`;
    const { html, omittedWireframes } = await renderForExport(md, source, env, image, { checkOmittedWireframes: true });
    expect(html).toContain('aria-label="Kept"');
    expect(html).not.toContain('Omitted');
    expect(omittedWireframes).toContain('data-seqnotes-item-line="2"');
    expect(omittedWireframes).toContain('resolved/icon.svg');
    expect(omittedWireframes).not.toContain('Also omitted');
    expect(omittedWireframes).not.toContain('Visible');
    expect((await renderForExport(md, source, env, image)).omittedWireframes).toBe('');
  });
});

describe('renderDiffForExport', () => {
  it('resolves the images of the document and of the blocks of the revision', async () => {
    const { html, old, stats } = await renderDiffForExport(md, 'Old text with ![a](old.png) here.', 'New text with ![a](new.png) here.', {}, async (src) => `data:${src}`);
    expect(stats).toEqual({ added: 0, changed: 1, deleted: 0 });
    expect(html).toContain('src="data:new.png"');
    expect(html).toContain('data-seqnotes-diff="changed"');
    expect(old).toHaveLength(1);
    expect(old[0]).toContain('src="data:old.png"');
    expect([html, ...old].join('')).not.toContain('seqnotes-export-resource');
  });

  it('renders without the source lines, and marks nothing without changes', async () => {
    const { html, stats } = await renderDiffForExport(md, '# Title', '# Title', {}, async (src) => src);
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(html).not.toContain('data-line');
    expect(html).not.toContain('data-seqnotes-diff');
  });
});

describe('sharedAssets', () => {
  it('names the files with the digest of their content', () => {
    const hash = (text: string): string => `${text.length.toString(16).padStart(4, '0')}0123456789abcdef`;
    const { css, js } = sharedAssets(['a{}', 'b{}'], 'x()', hash);
    expect(css).toEqual({ name: 'md-design-doc.000701234567.css', text: 'a{}\nb{}' });
    expect(js).toEqual({ name: 'md-design-doc.000301234567.js', text: 'x()' });
  });
});

describe('stripSourceMap', () => {
  it('removes the source map comment at the end', () => {
    expect(stripSourceMap('code();\n//# sourceMappingURL=webview.js.map\n')).toBe('code();');
    expect(stripSourceMap('a{}\n/*# sourceMappingURL=webview.css.map */')).toBe('a{}');
    expect(stripSourceMap('code();')).toBe('code();');
  });
});

describe('exportPage', () => {
  const page = (settings = { limitContentWidth: true, stickyTableHeader: true, tableTreeHighlight: true, splitMinWidth: 1000, toc: false }) =>
    exportPage({ lang: 'ja', title: 'A < B', body: '<p>body</p>', styles: ['a{}', 'b{}</style>'], script: 'x("</script>")', settings, tocTitle: '目次' });

  it('inlines the styles and the script, so that they cannot close their elements', () => {
    const html = page();
    expect(html).toContain('<html lang="ja">');
    expect(html).toContain('<title>A &lt; B</title>');
    expect(html).toContain('a{}\nb{}<\\/style>');
    expect(html).toContain('x("<\\/script>")');
    expect(html).toContain('<div id="seqnotes-root" class="seqnotes-viewer-root"><p>body</p></div>');
  });

  it('refers to the files of the styles and the script, where the inlined ones would be', () => {
    const settings = { limitContentWidth: true, stickyTableHeader: true, tableTreeHighlight: true, splitMinWidth: 1000, toc: false };
    const inline = exportPage({ lang: 'ja', title: 'A', body: '<p>body</p>', styles: ['a{}'], script: 'x()', settings });
    const linked = exportPage({ lang: 'ja', title: 'A', body: '<p>body</p>', assets: { css: '../assets/a&b.css', js: '../assets/"c".js' }, settings });
    expect(linked).toContain('<link rel="stylesheet" href="../assets/a&amp;b.css">\n</head>');
    expect(linked).toContain('</div>\n<script src="../assets/&quot;c&quot;.js"></script>\n</body>');
    expect(linked).not.toContain('<style>');
    expect(linked).toBe(inline
      .replace('<style>\na{}\n</style>', '<link rel="stylesheet" href="../assets/a&amp;b.css">')
      .replace('<script>\nx()\n</script>', '<script src="../assets/&quot;c&quot;.js"></script>'));
  });

  it('gives the differences and the texts of their bar to the script', () => {
    const settings = { limitContentWidth: true, stickyTableHeader: true, tableTreeHighlight: true, splitMinWidth: 1000, toc: false };
    const t: Translate = (message) => ({ 'Hide changes': '差分を隠す' })[message] ?? message;
    const diff = exportDiff({ label: 'v1 "a" & b', old: ['<p>x</p>'], stats: { added: 1, changed: 2, deleted: 3 } }, t);
    const html = exportPage({ lang: 'ja', title: 'A', body: '', styles: [], script: '', settings, diff });
    expect(html).toContain(' data-seqnotes-diff-label="v1 &quot;a&quot; &amp; b" data-seqnotes-diff-stats="1,2,3"');
    expect(html).toContain(' data-seqnotes-diff-hide-title="差分を隠す"');
    expect(html).toContain(' data-seqnotes-diff-added="{0} added"');
    expect(html).not.toContain('data-seqnotes-diff-close-title');
    expect(html).not.toContain('&lt;p&gt;x');
    expect(page()).not.toContain('data-seqnotes-diff');
  });

  it('gives the texts of the buttons to the script in the language of the page', () => {
    const settings = { limitContentWidth: true, stickyTableHeader: true, tableTreeHighlight: true, splitMinWidth: 1000, toc: false };
    const t: Translate = (message) => ({ 'Copy code': 'コードをコピー', Copied: 'コピーしました', 'Line numbers': '行番号', 'Spaces and line breaks': '空白と改行の記号', 'Show details': '詳細を表示' })[message] ?? message;
    const html = exportPage({ lang: 'ja', title: 'A', body: '', styles: [], script: '', settings, controlTitles: controlTitles(t) });
    expect(html).toContain(' data-seqnotes-copy-code-title="コードをコピー" data-seqnotes-copy-code-done-title="コピーしました"');
    expect(html).toContain(' data-seqnotes-code-line-numbers-title="行番号" data-seqnotes-code-whitespace-title="空白と改行の記号"');
    expect(html).toContain(' data-seqnotes-details-show-title="詳細を表示"');
  });

  it('applies the settings to the body', () => {
    expect(page()).toContain('class="seqnotes-viewer seqnotes-export seqnotes-limit-width seqnotes-sticky-table-header seqnotes-table-tree-highlight" data-seqnotes-split-min-width="1000"');
    expect(page({ limitContentWidth: false, stickyTableHeader: false, tableTreeHighlight: false, splitMinWidth: 800, toc: false })).toContain('class="seqnotes-viewer seqnotes-export" data-seqnotes-split-min-width="800">');
    expect(page({ limitContentWidth: false, stickyTableHeader: false, tableTreeHighlight: false, splitMinWidth: NaN, toc: false })).toContain('data-seqnotes-split-min-width="1000"');
  });

  it('shows the table of contents with its title in the language of the page', () => {
    const settings = { limitContentWidth: true, stickyTableHeader: true, tableTreeHighlight: true, splitMinWidth: 1000, toc: true };
    expect(page(settings)).toContain('data-seqnotes-split-min-width="1000" data-seqnotes-toc data-seqnotes-toc-title="目次">');
    const html = exportPage({ lang: 'en', title: 'A', body: '', styles: [], script: '', settings, tocTitle: 'A "B" & C' });
    expect(html).toContain(' data-seqnotes-toc-title="A &quot;B&quot; &amp; C"');
    expect(page()).not.toContain('data-seqnotes-toc');
  });

  it('gives the title of the boundary of the diagrams beside their steps to the script', () => {
    const settings = { limitContentWidth: false, stickyTableHeader: false, tableTreeHighlight: false, splitMinWidth: 1000, toc: false };
    const html = exportPage({ lang: 'en', title: 'A', body: '', styles: [], script: '', settings, splitterTitle: 'Drag "here" & <reset>' });
    expect(html).toContain('data-seqnotes-split-min-width="1000" data-seqnotes-splitter-title="Drag &quot;here&quot; &amp; &lt;reset&gt;">');
    expect(page()).not.toContain('data-seqnotes-splitter-title');
  });
});
