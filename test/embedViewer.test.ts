import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportHtml } from '../embed/export';
import { createViewer, type ViewerOptions } from '../embed/viewer';
import type { ToWebview } from '../src/shared/protocol';
import type { ViewerContext } from '../webview/viewerContext';

// Keep the host's Markdown renderer and export pipeline, and stand in for the browser preview.
type Update = Extract<ToWebview, { type: 'update' }>;
const updates: Update[] = [];
const posts: ViewerContext['post'][] = [];
vi.mock('../webview/preview', () => ({
  createPreview: (ctx: ViewerContext) => {
    posts.push(ctx.post);
    return {
      async handle(message: ToWebview) {
        if (message.type === 'update') {
          updates.push(message);
        } else if (message.type === 'export') {
          ctx.post({ type: 'exported', id: message.id, body: message.html });
        }
      },
      async drawn() {},
      destroy() {},
    };
  },
}));
vi.mock('../embed/exportAssets', () => ({ exportScript: '/* test */', exportCss: '', webviewCss: '' }));

function element(): HTMLElement {
  return { append() {}, remove() {}, setAttribute() {}, dataset: {}, classList: { toggle() {} }, style: {} } as unknown as HTMLElement;
}

const viewers: ReturnType<typeof createViewer>[] = [];
function view(options: Omit<ViewerOptions, 'lang'>): ReturnType<typeof createViewer> {
  const viewer = createViewer(element(), { ...options, lang: 'en' });
  viewers.push(viewer);
  return viewer;
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: element, body: element(), baseURI: 'https://docs.example.test/demo/index.html' });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});

afterEach(() => {
  viewers.splice(0).forEach((viewer) => viewer.destroy());
  updates.length = 0;
  posts.length = 0;
  vi.unstubAllGlobals();
});

const traced = `---
trace-sources: ["steps/Order #1%20.tsv"]
---
# Checkout

## Pay
<!-- trace: src=A -->
`;
const baseUrl = 'https://docs.example.test/example/';

describe('createViewer', () => {
  it('reuses rules for the same config object and reparses a replacement', async () => {
    const config = { rules: { patterns: [{ id: 'term', pattern: 'Checkout', message: 'Use the standard term.' }] } };
    const markdown = '# Payment\n\nCheckout';
    const viewer = view({ markdown, config });
    await viewer.ready;
    expect(updates.at(-1)?.html).toContain('Use the standard term.');

    config.rules.patterns[0].message = 'Use the updated term.';
    await viewer.update({ config });
    expect(updates).toHaveLength(1);
    await viewer.update({ markdown: `${markdown}.` });
    expect(updates.at(-1)?.html).toContain('Use the standard term.');

    await viewer.update({ config: { ...config } });
    expect(updates.at(-1)?.html).toContain('Use the updated term.');
    await viewer.update({ config: undefined });
    expect(updates.at(-1)?.html).not.toContain('Use the updated term.');
  });

  it('passes each literal ledger path to readFile on each render and respects unreadable files', async () => {
    const fetch = vi.fn();
    const readFile = vi.fn<(path: string) => Promise<string | undefined>>()
      .mockResolvedValueOnce('A\tCollect payment')
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('fetch', fetch);
    const viewer = view({ markdown: traced, baseUrl, readFile });
    await viewer.ready;
    expect(updates.at(-1)?.html).toContain('title="Source A (steps/Order #1%20.tsv): Collect payment"');

    await viewer.update({ markdown: `${traced}\nPay online.` });
    expect(updates.at(-1)?.html).toContain('Could not read source ledger');
    expect(readFile.mock.calls).toEqual([['steps/Order #1%20.tsv'], ['steps/Order #1%20.tsv']]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([baseUrl, '/example/', 'https://docs.example.test/example'])('fetches the ledger by its encoded path from %s', async (baseUrlOption) => {
    const fetch = vi.fn(async () => new Response('A\tCollect payment'));
    vi.stubGlobal('fetch', fetch);
    await view({ markdown: traced, baseUrl: baseUrlOption }).ready;
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`${baseUrl}steps/Order%20%231%2520.tsv`, { redirect: 'error' });
    expect(updates.at(-1)?.html).toContain('title="Source A (steps/Order #1%20.tsv): Collect payment"');
  });

  it('leaves ledgers outside the document folder to the host callback', async () => {
    const markdown = traced.replace('steps/', '../');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const viewer = view({ markdown, baseUrl: '/example' });
    await viewer.ready;
    expect(fetch).not.toHaveBeenCalled();
    expect(updates.at(-1)?.html).toContain('Could not read source ledger');

    const readFile = vi.fn(async () => 'A\tCollect payment');
    await viewer.update({ readFile });
    expect(readFile).toHaveBeenCalledExactlyOnceWith('../Order #1%20.tsv');
    expect(updates.at(-1)?.html).toContain('Collect payment');
  });

  it('reads and caches wireframes and stylesheets referenced only by the compared version', async () => {
    const markdown = '# Checkout\n\nCurrent instructions.';
    const compareWith = `${markdown}\n\n![Old checkout](screens/old.html)`;
    const readFile = vi.fn(async (path: string) => path.endsWith('.html')
      ? '<link rel="stylesheet" href="old.css"><button>Continue to payment</button>'
      : 'button { color: teal; }');
    const viewer = view({ markdown, readFile });
    await viewer.ready;
    expect(readFile).not.toHaveBeenCalled();

    await viewer.update({ compareWith });
    expect(updates.at(-1)?.html).toContain('Continue to payment');
    expect(updates.at(-1)?.html).toContain('color: teal');
    await viewer.update({ markdown: `${markdown}\n\nPay online.` });
    expect(readFile.mock.calls).toEqual([['screens/old.html'], ['screens/old.css']]);
    await viewer.update({ compareWith: undefined });
    expect(updates.at(-1)?.html).not.toContain('Continue to payment');
  });

  it('keeps the latest wireframe in the cache when an earlier comparison finishes reading', async () => {
    const markdown = '# Checkout';
    let finishPrevious!: (html: string) => void;
    const previousFile = new Promise<string>((resolve) => { finishPrevious = resolve; });
    const readFile = vi.fn(async (path: string) => path === 'previous.html' ? previousFile : '<p>Latest wireframe</p>');
    const viewer = view({ markdown, readFile });
    await viewer.ready;

    const previous = viewer.update({ compareWith: '![Previous](previous.html)' });
    await viewer.update({ compareWith: '![Latest](latest.html)' });
    finishPrevious('<p>Previous wireframe</p>');
    await previous;
    expect(updates.at(-1)?.html).toContain('Latest wireframe');

    await viewer.update({ markdown: `${markdown}\n\nPay online.` });
    expect(readFile.mock.calls).toEqual([['previous.html'], ['latest.html']]);
  });

  it('closes the comparison while a wireframe used only by it is still loading', async () => {
    let finish!: (html: string) => void;
    const readFile = () => new Promise<string>((resolve) => { finish = resolve; });
    const viewer = view({ markdown: '# Checkout', compareWith: '# Cart', readFile });
    await viewer.ready;
    expect(updates.at(-1)?.diff).toBeDefined();

    const comparison = viewer.update({ compareWith: '![Old checkout](old.html)' });
    posts[0]({ type: 'closeDiff' });
    await vi.waitFor(() => expect(updates.at(-1)?.diff).toBeUndefined());
    finish('<p>Previous checkout</p>');
    await comparison;
    expect(updates.at(-1)?.diff).toBeUndefined();
  });
});

describe('exportHtml', () => {
  it('fetches ledgers and wireframes used only by the compared version', async () => {
    const fetch = vi.fn(async (url: string) => new Response(url.endsWith('.html') ? '<button>Legacy checkout</button>' : 'A\tCollect payment'));
    vi.stubGlobal('fetch', fetch);
    const compareWith = `${traced}\n![Legacy checkout](legacy.html)`;
    const html = await exportHtml({ markdown: traced, compareWith, baseUrl, lang: 'en' });
    expect(fetch).toHaveBeenCalledWith(`${baseUrl}legacy.html`);
    expect(fetch).toHaveBeenCalledWith(`${baseUrl}steps/Order%20%231%2520.tsv`, { redirect: 'error' });
    expect(html).toContain('&lt;button&gt;Legacy checkout&lt;/button&gt;');
    expect(html).toContain('title="Source A (steps/Order #1%20.tsv): Collect payment"');
  });

  it('omits detailed sections and detail columns from the exported file', async () => {
    const markdown = `# Checkout

<!-- table: detail=Rule -->
| Item | Rule |
| --- | --- |
| Total price | Internal validation |

<!-- detail -->
## Charge implementation

Internal payment notes.
`;
    const options = { markdown, lang: 'en' } as const;
    const full = await exportHtml(options);
    expect(full).toContain('Charge implementation');
    expect(full).toContain('Internal validation');

    const html = await exportHtml({ ...options, omitDetails: true });
    expect(html).toContain('Total price');
    expect(html).not.toContain('Charge implementation');
    expect(html).not.toContain('Internal payment notes.');
    expect(html).not.toContain('Internal validation');
  });

  it('rejects omitDetails with compareWith even when the compared document is empty', async () => {
    await expect(exportHtml({ markdown: traced, compareWith: '', omitDetails: true, lang: 'en' }))
      .rejects.toThrow('omitDetails cannot be used with compareWith.');
  });
});
