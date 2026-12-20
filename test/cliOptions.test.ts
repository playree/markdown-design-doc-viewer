import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { collectDocuments, indexPath, linkResolver, isInFolder, outputPath, parseCommandLine, readDiffWith, sharedAssetsDir, splitFill, UsageError } from '../src/cli/cliOptions';

const cwd = join(tmpdir(), 'work');

describe('parseCommandLine new', () => {
  it('resolves the file, the rules and the root', () => {
    expect(parseCommandLine(['new', 'docs/a.md'], cwd)).toEqual({ command: 'new', file: join(cwd, 'docs', 'a.md'), schema: undefined, config: undefined, root: cwd });
    expect(parseCommandLine(['new', 'a.md', '--schema', 'Basic design', '--config', 'rules.json', '--root', 'docs'], cwd)).toEqual({
      command: 'new',
      file: join(cwd, 'a.md'),
      schema: 'Basic design',
      config: join(cwd, 'rules.json'),
      root: join(cwd, 'docs'),
    });
    expect(parseCommandLine(['new', '-h'], cwd)).toEqual({ command: 'help' });
  });

  it.each([[['new']], [['new', 'a.md', 'b.md']], [['new', 'a.md', '--schema', ' ']], [['new', 'a.md', '--config', '']], [['new', 'a.md', '--strict']]])('rejects %j', (args) => {
    expect(() => parseCommandLine(args, cwd)).toThrow(UsageError);
  });
});

describe('parseCommandLine trace', () => {
  it('uses Markdown by default and resolves paths in order', () => {
    expect(parseCommandLine(['trace', 'docs', 'other.md'], cwd)).toEqual({
      command: 'trace',
      inputs: [join(cwd, 'docs'), join(cwd, 'other.md')],
      format: 'md',
      root: cwd,
    });
  });

  it('resolves the separate ledger root', () => {
    expect(parseCommandLine(['trace', '--root', 'shared', 'docs'], cwd)).toMatchObject({ root: join(cwd, 'shared') });
  });

  it.each(['md', 'csv', 'json'])('accepts the %s format', (format) => {
    expect(parseCommandLine(['trace', '--format', format, 'docs'], cwd)).toMatchObject({ command: 'trace', format });
  });

  it('supports help and version', () => {
    expect(parseCommandLine(['trace', '--help'], cwd)).toEqual({ command: 'help' });
    expect(parseCommandLine(['trace', '-v'], cwd)).toEqual({ command: 'version' });
  });

  it.each([
    [['trace']],
    [['trace', 'docs', '--format', 'html']],
    [['trace', 'docs', '--chrome', 'other']],
    [['trace', 'docs', '--format']],
  ])('rejects invalid arguments %j', (args) => {
    expect(() => parseCommandLine(args, cwd)).toThrow(UsageError);
  });
});

describe('parseCommandLine capture', () => {
  it('uses the defaults', () => {
    expect(parseCommandLine(['capture', 'http://localhost:3000/signin', '-o', 'screens/signin.html'], cwd)).toEqual({
      command: 'capture',
      url: 'http://localhost:3000/signin',
      out: join(cwd, 'screens/signin.html'),
      width: 1280,
      height: 800,
      colorScheme: 'light',
      storageState: undefined,
      script: undefined,
      actions: [],
      waitFor: undefined,
      wait: undefined,
      chrome: undefined,
    });
  });

  it('reads the options, and the actions in their order', () => {
    expect(
      parseCommandLine(
        ['capture', 'https://example.com/', '--out', 'a.html', '--width', '375', '--height', '667', '--color-scheme', 'dark', '--storage-state', 'state.json', '--script', 'steps.mjs', '--click', '#open', '--fill', 'input[name=email]=a=b@example.com', '--hover', '.menu', '--fill', '#code=', '--press', 'Enter', '--wait-for', '.error', '--wait', '500', '--chrome', 'chromium'],
        cwd,
      ),
    ).toEqual({
      command: 'capture',
      url: 'https://example.com/',
      out: join(cwd, 'a.html'),
      width: 375,
      height: 667,
      colorScheme: 'dark',
      storageState: join(cwd, 'state.json'),
      script: join(cwd, 'steps.mjs'),
      actions: [
        { action: 'click', selector: '#open' },
        { action: 'fill', selector: 'input[name=email]', text: 'a=b@example.com' },
        { action: 'hover', selector: '.menu' },
        { action: 'fill', selector: '#code', text: '' },
        { action: 'press', key: 'Enter' },
      ],
      waitFor: '.error',
      wait: 500,
      chrome: 'chromium',
    });
  });

  it('splits --fill at the first = outside brackets and quotes', () => {
    expect(splitFill(`input[value="a]=b"]=y`)).toEqual({ selector: `input[value="a]=b"]`, text: 'y' });
    expect(splitFill(':is([a=b])=c')).toEqual({ selector: ':is([a=b])', text: 'c' });
    expect(splitFill('#email')).toBeUndefined();
    expect(splitFill('=x')).toBeUndefined();
  });

  it.each([
    [['capture']],
    [['capture', 'http://a', 'http://b', '-o', 'a.html']],
    [['capture', 'localhost:3000', '-o', 'a.html']],
    [['capture', 'http://a']],
    [['capture', 'http://a', '-o', 'a.html', '--width', '0']],
    [['capture', 'http://a', '-o', 'a.html', '--height', '1.5']],
    [['capture', 'http://a', '-o', 'a.html', '--wait', '-1']],
    [['capture', 'http://a', '-o', 'a.html', '--color-scheme', 'blue']],
    [['capture', 'http://a', '-o', 'a.html', '--fill', '#email']],
    [['capture', 'http://a', '-o', 'a.html', '--strict']],
  ])('rejects %j', (args) => {
    expect(() => parseCommandLine(args, cwd)).toThrow(UsageError);
  });
});

describe('parseCommandLine', () => {
  it('uses the defaults of the settings', () => {
    expect(parseCommandLine(['export', 'docs', 'a.md'], cwd)).toEqual({
      command: 'export',
      inputs: [join(cwd, 'docs'), join(cwd, 'a.md')],
      outDir: undefined,
      root: cwd,
      lang: 'en',
      diagramLook: 'neo',
      headingNumbers: true,
      messageWrapWidth: 40,
      frontMatter: true,
      omitDetails: false,
      settings: { limitContentWidth: true, stickyTableHeader: true, tableTreeHighlight: true, splitMinWidth: 1000, toc: true, showDetails: false },
      chrome: undefined,
      strict: false,
      config: undefined,
      index: false,
      indexTitle: undefined,
      indexDesignDocs: false,
      sharedAssets: false,
    });
  });

  it('reads the options', () => {
    expect(
      parseCommandLine(
        ['export', 'a.md', '-o', 'out', '--root', 'docs', '--lang', 'ja', '--diagram-look', 'classic', '--split-min-width', '800', '--full-width', '--no-heading-numbers', '--message-wrap-width', '0', '--no-front-matter', '--no-sticky-table-header', '--no-table-tree-highlight', '--no-toc', '--details', '--chrome', './chrome', '--strict', '--config', 'rules/team.json', '--index', '--index-title', 'Docs', '--index-design-docs', '--shared-assets'],
        cwd,
      ),
    ).toEqual({
      command: 'export',
      inputs: [join(cwd, 'a.md')],
      outDir: join(cwd, 'out'),
      root: join(cwd, 'docs'),
      lang: 'ja',
      diagramLook: 'classic',
      headingNumbers: false,
      messageWrapWidth: 0,
      frontMatter: false,
      omitDetails: false,
      settings: { limitContentWidth: false, stickyTableHeader: false, tableTreeHighlight: false, splitMinWidth: 800, toc: false, showDetails: true },
      chrome: join(cwd, 'chrome'),
      strict: true,
      config: join(cwd, 'rules', 'team.json'),
      index: true,
      indexTitle: 'Docs',
      indexDesignDocs: true,
      sharedAssets: true,
    });
  });

  it('reads the revision to compare with', () => {
    expect(parseCommandLine(['export', 'a.md', '--diff-base', 'v1.0'], cwd)).toMatchObject({ diffBase: 'v1.0' });
    expect(parseCommandLine(['export', 'a.md'], cwd)).toMatchObject({ diffBase: undefined });
  });

  it('reads the file to compare with', () => {
    expect(parseCommandLine(['export', 'a.md', '--diff-with', 'old/a.md'], cwd)).toMatchObject({ diffWith: join(cwd, 'old', 'a.md') });
    expect(parseCommandLine(['export', 'a.md', '--diff-with', 'b.md', '-o', 'out', '--index'], cwd)).toMatchObject({ diffWith: join(cwd, 'b.md'), index: true });
    expect(parseCommandLine(['export', 'a.md'], cwd)).toMatchObject({ diffWith: undefined });
  });

  it('leaves the details out with --no-details', () => {
    expect(parseCommandLine(['export', 'a.md', '--no-details'], cwd)).toMatchObject({ omitDetails: true, settings: { showDetails: false } });
  });

  it('rejects a width of the labels that is not a whole number of characters', () => {
    for (const width of ['', '-1', '1.5', 'x', '0x1e', '1e1', ' 30']) {
      expect(() => parseCommandLine(['export', 'a.md', '--message-wrap-width', width], cwd)).toThrow(UsageError);
    }
    expect(parseCommandLine(['export', 'a.md', '--message-wrap-width', '24'], cwd)).toMatchObject({ messageWrapWidth: 24 });
  });

  it('does not check the rules with --no-config', () => {
    expect(parseCommandLine(['export', 'a.md', '--no-config'], cwd)).toMatchObject({ config: false });
  });

  it('keeps a command name given to --chrome', () => {
    expect(parseCommandLine(['export', 'a.md', '--chrome', 'google-chrome'], cwd)).toMatchObject({ chrome: 'google-chrome' });
  });

  it('shows the help and the version', () => {
    expect(parseCommandLine(['--help'], cwd)).toEqual({ command: 'help' });
    expect(parseCommandLine(['export', '-v'], cwd)).toEqual({ command: 'version' });
  });

  it.each([
    [[]],
    [['convert', 'a.md']],
    [['export']],
    [['export', 'a.md', '--unknown']],
    [['export', 'a.md', '--diagram-look', 'flat']],
    [['export', 'a.md', '--split-min-width', 'wide']],
    [['export', 'a.md', '--index']],
    [['export', 'a.md', '-o', 'out', '--index-title', 'Docs']],
    [['export', 'a.md', '-o', 'out', '--index-design-docs']],
    [['export', 'a.md', '--shared-assets']],
    [['export', 'a.md', '--diff-base', ' ']],
    [['export', 'a.md', '--no-details', '--details']],
    [['export', 'a.md', '--no-details', '--diff-base', 'v1.0']],
    [['export', 'a.md', '--diff-with', ' ']],
    [['export', 'a.md', '--diff-with', 'b.md', '--diff-base', 'v1.0']],
    [['export', 'a.md', '--diff-with', 'b.md', '--no-details']],
    [['export', 'a.md', 'c.md', '--diff-with', 'b.md']],
    [['export', 'a.md', '--config', 'a.json', '--no-config']],
    [['export', 'a.md', '--config', ' ']],
  ])('rejects %j', (args) => {
    expect(() => parseCommandLine(args, cwd)).toThrow(UsageError);
  });
});

describe('collectDocuments', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdai-cli-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ['b.md', 'a.markdown', 'notes.txt', 'sub/c.MD', 'node_modules/x.md', '.git/y.md']) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), '');
  }

  it('finds the Markdown files of the folders, and takes the files given as they are', () => {
    expect(collectDocuments([dir, join(dir, 'notes.txt'), join(dir, 'b.md')])).toEqual([
      join(dir, 'a.markdown'),
      join(dir, 'b.md'),
      join(dir, 'sub/c.MD'),
      join(dir, 'notes.txt'),
    ]);
  });

  it('follows symbolic links, without searching a folder twice', () => {
    const linked = mkdtempSync(join(tmpdir(), 'mdai-cli-links-'));
    try {
      writeFileSync(join(linked, 'a.md'), '');
      mkdirSync(join(linked, 'docs'));
      symlinkSync(join(linked, 'a.md'), join(linked, 'docs/link.md'));
      symlinkSync(linked, join(linked, 'docs/loop'));
      symlinkSync(join(linked, 'missing.md'), join(linked, 'docs/broken.md'));
      expect(collectDocuments([join(linked, 'docs')])).toEqual([join(linked, 'docs/link.md'), join(linked, 'docs/loop/a.md')]);
    } finally {
      rmSync(linked, { recursive: true, force: true });
    }
  });

  it('rejects a missing file', () => {
    expect(() => collectDocuments([join(dir, 'missing.md')])).toThrow(UsageError);
  });
});

describe('readDiffWith', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mdai-cli-diff-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const document = join(dir, 'a.md');
  const other = join(dir, 'b.md');
  writeFileSync(document, '# A\n');
  writeFileSync(other, '\uFEFF# B\n');

  it('reads the file without its BOM', () => {
    expect(readDiffWith(other, [document], [document])).toBe('# B\n');
  });

  it('rejects a missing file, a folder and the document itself', () => {
    expect(() => readDiffWith(join(dir, 'missing.md'), [document], [document])).toThrow(UsageError);
    expect(() => readDiffWith(dir, [document], [document])).toThrow(UsageError);
    expect(() => readDiffWith(join(dir, '.', 'a.md'), [document], [document])).toThrow(UsageError);
  });

  it('rejects a folder to export, even with one document', () => {
    expect(() => readDiffWith(other, [dir], collectDocuments([dir]))).toThrow(UsageError);
    const single = mkdtempSync(join(tmpdir(), 'mdai-cli-diff-single-'));
    try {
      writeFileSync(join(single, 'a.md'), '');
      expect(() => readDiffWith(other, [single], collectDocuments([single]))).toThrow(UsageError);
    } finally {
      rmSync(single, { recursive: true, force: true });
    }
  });
});

describe('outputPath', () => {
  const root = join(cwd, 'repo');

  it('writes next to the document by default', () => {
    expect(outputPath(join(root, 'docs/login.md'), undefined, root)).toBe(join(root, 'docs/login.html'));
  });

  it('keeps the folders under the root in the output folder', () => {
    expect(outputPath(join(root, 'docs/api/login.md'), join(cwd, 'out'), root)).toBe(join(cwd, 'out/docs/api/login.html'));
    expect(outputPath(join(cwd, 'other/login.md'), join(cwd, 'out'), root)).toBe(join(cwd, 'out/login.html'));
  });
});

describe('linkResolver', () => {
  const root = join(cwd, 'repo');
  const documents = [join(root, 'docs/login.md'), join(root, 'docs/api/order.md'), join(root, 'top.md')];
  const out = join(cwd, 'out');
  const targets = documents.map((document) => outputPath(document, out, root));
  const links = linkResolver(documents, targets, root);

  it('leads to the exported files of the documents exported together', () => {
    const fromLogin = links(documents[0], targets[0]);
    expect(fromLogin('api/order.md')).toEqual({ destinations: [{ target: targets[1], href: 'api/order.html' }], fallback: '../../repo/docs/api/order.md' });
    expect(fromLogin('../top.md')).toMatchObject({ destinations: [{ href: '../top.html' }] });
    expect(fromLogin('login.md')).toMatchObject({ destinations: [{ href: 'login.html' }] });
    expect(links(documents[1], targets[1])('../login.md')).toMatchObject({ destinations: [{ href: '../login.html' }] });
  });

  it('resolves a leading / from the root, as the images', () => {
    expect(links(documents[2], targets[2])('/docs/api/order.md')).toMatchObject({ destinations: [{ href: 'docs/api/order.html' }] });
  });

  it('leads to the other files from the output folder', () => {
    expect(links(documents[0], targets[0])('other.md')).toBe('../../repo/docs/other.md');
    expect(links(documents[0], targets[0])('files/仕様.pdf')).toBe('../../repo/docs/files/%E4%BB%95%E6%A7%98.pdf');
  });

  it('leaves the other files where they are without an output folder', () => {
    const nextTo = documents.map((document) => outputPath(document, undefined, root));
    const fromLogin = linkResolver(documents, nextTo, root)(documents[0], nextTo[0]);
    expect(fromLogin('../top.md')).toMatchObject({ destinations: [{ href: '../top.html' }], fallback: '../top.md' });
    expect(fromLogin('./files/spec.pdf')).toBe('files/spec.pdf');
    expect(fromLogin('./')).toBe('./');
  });

  it.skipIf(process.platform === 'win32')('finds the exported document through either name of a symlinked folder', () => {
    const site = mkdtempSync(join(tmpdir(), 'mddv-export-links-'));
    try {
      mkdirSync(join(site, 'sub'));
      writeFileSync(join(site, 'sub', 'b.md'), '# B');
      writeFileSync(join(site, 'a.md'), '# A');
      symlinkSync(join(site, 'sub'), join(site, 'alias'), 'dir');
      const sources = collectDocuments([site]);
      const outputs = sources.map((file) => outputPath(file, join(site, 'out'), site));
      const fromA = linkResolver(sources, outputs, site)(join(site, 'a.md'), join(site, 'out', 'a.html'));
      expect(fromA('alias/b.md')).toMatchObject({ destinations: [{ href: 'alias/b.html' }], fallback: '../alias/b.md' });
      expect(fromA('sub/b.md')).toMatchObject({ destinations: [{ href: 'alias/b.html' }], fallback: '../sub/b.md' });

      symlinkSync(join(site, 'sub'), join(site, 'third'), 'dir');
      const explicit = ['alias/b.md', 'sub/b.md', 'a.md'].map((file) => join(site, file));
      const explicitOutputs = explicit.map((file) => outputPath(file, join(site, 'out'), site));
      const fromExplicit = linkResolver(explicit, explicitOutputs, site)(explicit[2], explicitOutputs[2]);
      expect(fromExplicit('third/b.md')).toMatchObject({ destinations: [{ href: 'alias/b.html' }, { href: 'sub/b.html' }] });
      expect(fromExplicit('sub/b.md')).toMatchObject({ destinations: [{ href: 'sub/b.html' }, { href: 'alias/b.html' }] });
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });

  it('tells apart documents whose names differ only in case on a file system that does', () => {
    const site = mkdtempSync(join(tmpdir(), 'mddv-export-case-'));
    try {
      writeFileSync(join(site, 'A.md'), '# A');
      writeFileSync(join(site, 'a.md'), '# a');
      writeFileSync(join(site, 'c.md'), '# C');
      // Skipped where both names are the same file.
      if (collectDocuments([site]).length !== 3) {
        return;
      }
      const sources = ['A.md', 'a.md', 'c.md'].map((file) => join(site, file));
      const outputs = sources.map((file) => join(site, 'out', file.endsWith('A.md') ? 'upper.html' : file.endsWith('a.md') ? 'lower.html' : 'c.html'));
      const fromC = linkResolver(sources, outputs, site)(sources[2], outputs[2]);
      expect(fromC('A.md')).toMatchObject({ destinations: [{ href: 'upper.html' }] });
      expect(fromC('a.md')).toMatchObject({ destinations: [{ href: 'lower.html' }] });
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });
});

describe('sharedAssetsDir', () => {
  it('writes the assets in a folder of the output folder', () => {
    expect(sharedAssetsDir(join(cwd, 'out'))).toBe(join(cwd, 'out/assets'));
  });
});

describe('indexPath', () => {
  it('writes index.html in the output folder', () => {
    expect(indexPath(join(cwd, 'out'))).toBe(join(cwd, 'out/index.html'));
  });
});

describe('isInFolder', () => {
  it('compares whole folder names', () => {
    expect(isInFolder(join(cwd, 'a/b.png'), join(cwd, 'a'))).toBe(true);
    expect(isInFolder(join(cwd, 'a'), join(cwd, 'a'))).toBe(true);
    expect(isInFolder(join(cwd, 'ab/b.png'), join(cwd, 'a'))).toBe(false);
    expect(isInFolder(join(cwd, 'b.png'), join(cwd, 'a'))).toBe(false);
    expect(isInFolder(join(cwd, '..x/b.png'), cwd)).toBe(true);
  });
});
