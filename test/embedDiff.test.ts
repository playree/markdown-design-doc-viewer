import { describe, expect, it, vi } from 'vitest';
import { viewerContent } from '../embed/viewer';
import { formatMessage } from '../src/shared/l10n';
import { markChanges } from '../webview/diff';

const env = { t: formatMessage };

const before = `# Login

The user signs in with a password.

## Steps

Removed paragraph.
`;

const after = `# Login

The user signs in with a passkey.

## Steps

Added paragraph.

Another added paragraph.
`;

describe('viewerContent', () => {
  it('renders the document alone without a version to compare with', () => {
    const { html, diff } = viewerContent(after, env);
    expect(diff).toBeUndefined();
    expect(html).not.toContain('data-seqnotes-diff');
    expect(html).toContain('passkey');
  });

  it('renders the differences from the version to compare with', () => {
    const { html, diff } = viewerContent(after, env, before, 'Version 3');
    expect(diff?.label).toBe('Version 3');
    expect(diff?.stats.changed).toBeGreaterThan(0);
    expect(diff?.stats.added).toBeGreaterThan(0);
    expect(html).toContain('data-seqnotes-diff="changed"');
    expect(html).toContain('data-seqnotes-diff="added"');
    // The changed block is shown with the words of the version it is compared with.
    expect(diff?.old.some((block) => block.includes('password'))).toBe(true);
  });

  it('has an empty label without one', () => {
    expect(viewerContent(after, env, before).diff?.label).toBe('');
  });

  it('shows no changes when the versions are the same', () => {
    const { html, diff } = viewerContent(after, env, after);
    expect(diff?.stats).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(html).not.toContain('data-seqnotes-diff=');
  });

  it('places the previous wireframe under a changed wireframe in folded details', () => {
    const markdown = '![Checkout](checkout-new.html)';
    const compareWith = '![Checkout](checkout-old.html)';
    const wireframes = {
      'checkout-new.html': { html: '<button>Current action</button>', stylesheets: {} },
      'checkout-old.html': { html: '<button>Previous action</button>', stylesheets: {} },
    };
    const { html, diff } = viewerContent(markdown, { ...env, wireframes }, compareWith);
    expect(diff?.stats).toEqual({ added: 0, changed: 1, deleted: 0 });
    expect(html).toContain('Current action');

    const previousWireframe = { matches: (selector: string) => selector === '.seqnotes-wireframe' };
    const block = { dataset: { seqnotesDiffOld: '0' }, matches: (selector: string) => selector.includes('.seqnotes-wireframe'), after: vi.fn() };
    const content = { querySelectorAll: () => [block] } as unknown as HTMLElement;
    const before = { append: vi.fn(), querySelector: () => previousWireframe };
    const details = { className: '', append: vi.fn() };
    const summary = { textContent: '' };
    const elements: Record<string, object> = { div: before, details, summary };
    const sanitize = vi.fn(() => ({}) as DocumentFragment);
    vi.stubGlobal('document', { createElement: (tag: string) => elements[tag] });
    try {
      markChanges(content, diff!, sanitize, { seqnotesDiffOldWireframe: 'Wireframe before the change' });
      expect(sanitize).toHaveBeenCalledWith(expect.stringContaining('Previous action'));
      expect(summary.textContent).toBe('Wireframe before the change');
      expect(details.className).toBe('seqnotes-diff-old-diagram');
      expect(details.append).toHaveBeenCalledWith(summary, previousWireframe);
      expect(block.after).toHaveBeenCalledWith(details);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { oldText: '│ 本文 │', text: '│ 本文 │', oldColumns: true, columns: true },
    { oldText: '│ 旧版 │', text: '│ 新版 │', oldColumns: true, columns: true },
    { oldText: '| text |', text: '│ 本文 │', oldColumns: false, columns: true },
    { oldText: '│ 本文 │', text: '| text |', oldColumns: true, columns: false },
  ])('keeps column code in a changed list item: $oldText → $text', ({ oldText, text, oldColumns, columns }) => {
    const source = (label: string, code: string) => `- Check the account details (${label}) before saving.\n\n  \`\`\`text\n  ${code}\n  \`\`\``;
    const { diff } = viewerContent(source('current', text), env, source('previous', oldText));
    expect(diff?.stats.changed).toBe(1);
    const codeBlock = (textContent: string, hasColumns: boolean) => {
      // An element with an id in raw HTML, which the previous version shown in the document must not keep.
      const child = { removeAttribute: vi.fn() };
      return {
        textContent,
        matches: (selector: string) => selector === 'pre' || (selector === 'pre:has(.seqnotes-cols, .seqnotes-box)' && hasColumns),
        classList: { add: vi.fn() },
        after: vi.fn(),
        removeAttribute: vi.fn(),
        querySelectorAll: (selector: string) => selector === '[id]' ? [child] : [],
        child,
      };
    };
    const current = codeBlock(text, columns);
    const previous = codeBlock(oldText, oldColumns);
    const block = {
      dataset: { seqnotesDiffOld: '0' },
      matches: () => false,
      querySelectorAll: (selector: string) => selector === 'pre:has(> code)' ? [current] : [],
      querySelector: () => null,
    };
    const content = { querySelectorAll: () => [block] } as unknown as HTMLElement;
    const before = {
      append: vi.fn(),
      querySelectorAll: (selector: string) => selector === 'pre:has(> code)' ? [previous] : [],
      querySelector: () => null,
    };
    const details = { className: '', append: vi.fn() };
    const summary = { textContent: '' };
    const elements: Record<string, object> = { div: before, details, summary };
    vi.stubGlobal('document', {
      createElement: (tag: string) => elements[tag],
      createTreeWalker: () => ({ nextNode: () => null }),
    });
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
    try {
      markChanges(content, diff!, () => ({}) as DocumentFragment, { seqnotesDiffOldCodeBlock: 'Code block before the change' });
      expect(current.classList.add).toHaveBeenCalledWith('seqnotes-diff-code');
      if (oldText === text) {
        expect(previous.classList.add).toHaveBeenCalledWith('seqnotes-diff-code');
        expect(current.after).not.toHaveBeenCalled();
      } else {
        expect(details.className).toBe('seqnotes-diff-old-diagram');
        expect(summary.textContent).toBe('Code block before the change');
        expect(details.append).toHaveBeenCalledWith(summary, previous);
        expect(current.after).toHaveBeenCalledWith(details);
        expect(previous.removeAttribute).toHaveBeenCalledWith('id');
        expect(previous.child.removeAttribute).toHaveBeenCalledWith('id');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
