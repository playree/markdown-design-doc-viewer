import { describe, expect, it } from 'vitest';
import { createMarkdown } from '../src/markdown/render';
import { isMarkdownPath, localLink, markdownDocumentLink, markdownLinkPaths } from '../src/shared/documentLinks';

describe('isMarkdownPath', () => {
  it('tells Markdown files by their extension', () => {
    expect(isMarkdownPath('docs/a.md')).toBe(true);
    expect(isMarkdownPath('docs/A.MARKDOWN')).toBe(true);
    expect(isMarkdownPath('docs/a.html')).toBe(false);
    expect(isMarkdownPath('docs/a.md.txt')).toBe(false);
  });
});

describe('markdownDocumentLink', () => {
  it('finds the path and the fragment of a link to another Markdown document', () => {
    expect(markdownDocumentLink('other.md')).toEqual({ path: 'other.md' });
    expect(markdownDocumentLink('../api/%E8%A8%AD%E8%A8%88.markdown#%E6%A6%82%E8%A6%81')).toEqual({ path: '../api/設計.markdown', fragment: '%E6%A6%82%E8%A6%81' });
    expect(markdownDocumentLink('/docs/a.md?plain=1#x')).toEqual({ path: '/docs/a.md', fragment: 'x' });
    expect(markdownDocumentLink('a.md#')).toEqual({ path: 'a.md', fragment: '' });
  });

  it('leaves out URLs, fragments of the document and other files', () => {
    expect(markdownDocumentLink('https://example.com/a.md')).toBeUndefined();
    expect(markdownDocumentLink('//example.com/a.md')).toBeUndefined();
    expect(markdownDocumentLink('#a.md')).toBeUndefined();
    expect(markdownDocumentLink('screens/login.html')).toBeUndefined();
    expect(markdownDocumentLink('files/spec.pdf#page=2')).toBeUndefined();
  });
});

describe('localLink', () => {
  it('splits the path of a local file from its query and fragment', () => {
    expect(localLink('files/%E4%BB%95%E6%A7%98.pdf?v=1#page=2')).toEqual({ path: 'files/仕様.pdf', suffix: '?v=1#page=2' });
    expect(localLink('/docs/a.md')).toEqual({ path: '/docs/a.md', suffix: '' });
  });

  it('leaves out URLs, fragments of the document and empty paths', () => {
    expect(localLink('mailto:a@example.com')).toBeUndefined();
    expect(localLink('//example.com/a')).toBeUndefined();
    expect(localLink('#a')).toBeUndefined();
    expect(localLink('?x=1')).toBeUndefined();
  });
});

describe('markdownLinkPaths', () => {
  it('lists the Markdown documents the Markdown links lead to, once each', () => {
    const tokens = createMarkdown().parse('[a](a.md) [a again](a.md#x) [b](sub/b.markdown)\n\n| [c](c.md) |\n|---|\n\n[pdf](a.pdf) <a href="raw.md">raw</a>', {});
    expect(markdownLinkPaths(tokens)).toEqual(['a.md', 'sub/b.markdown', 'c.md']);
  });
});
