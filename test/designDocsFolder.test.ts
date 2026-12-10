import { describe, expect, it } from 'vitest';
import { designDocsSearchGlob, normalizeDesignDocsFolder, relativeToFolder } from '../src/extension/designDocsFolder';

describe('normalizeDesignDocsFolder', () => {
  it('is empty without a folder', () => {
    expect(normalizeDesignDocsFolder(undefined)).toBe('');
    expect(normalizeDesignDocsFolder(1)).toBe('');
    expect(normalizeDesignDocsFolder('')).toBe('');
    expect(normalizeDesignDocsFolder('  ')).toBe('');
    expect(normalizeDesignDocsFolder('.')).toBe('');
    expect(normalizeDesignDocsFolder('./')).toBe('');
  });

  it('takes a path from the workspace folder', () => {
    expect(normalizeDesignDocsFolder('docs')).toBe('docs');
    expect(normalizeDesignDocsFolder(' docs/design/ ')).toBe('docs/design');
    expect(normalizeDesignDocsFolder('./docs//design')).toBe('docs/design');
    expect(normalizeDesignDocsFolder('docs\\design')).toBe('docs/design');
    expect(normalizeDesignDocsFolder('.design')).toBe('.design');
  });

  it('ignores the paths outside the workspace folder', () => {
    expect(normalizeDesignDocsFolder('/home/docs')).toBe('');
    expect(normalizeDesignDocsFolder('C:\\docs')).toBe('');
    expect(normalizeDesignDocsFolder('c:/docs')).toBe('');
    expect(normalizeDesignDocsFolder('../docs')).toBe('');
    expect(normalizeDesignDocsFolder('docs/../../other')).toBe('');
  });
});

describe('designDocsSearchGlob', () => {
  it('limits the workspace-root search to an ordinary base folder', () => {
    expect(designDocsSearchGlob('')).toBe('**/*.{md,markdown}');
    expect(designDocsSearchGlob('docs/design')).toBe('docs/design/**/*.{md,markdown}');
  });

  it('leaves literal folder names containing glob characters for filtering after the workspace-root search', () => {
    const base = 'docs/[design]';
    expect(designDocsSearchGlob(base)).toBe('**/*.{md,markdown}');
    expect(relativeToFolder('docs/[design]/spec.md', base)).toBe('spec.md');
    expect(relativeToFolder('docs/d/spec.md', base)).toBeUndefined();
  });
});

describe('relativeToFolder', () => {
  it('is the path from the folder', () => {
    expect(relativeToFolder('examples/login.md', 'examples')).toBe('login.md');
    expect(relativeToFolder('examples/rules/basic-design.md', 'examples')).toBe('rules/basic-design.md');
    expect(relativeToFolder('a/b/c.md', 'a/b')).toBe('c.md');
  });

  it('is the same path without a folder', () => {
    expect(relativeToFolder('examples/login.md', '')).toBe('examples/login.md');
  });

  it('is undefined outside the folder', () => {
    expect(relativeToFolder('README.md', 'examples')).toBeUndefined();
    expect(relativeToFolder('examples2/login.md', 'examples')).toBeUndefined();
    expect(relativeToFolder('examples', 'examples')).toBeUndefined();
  });
});
