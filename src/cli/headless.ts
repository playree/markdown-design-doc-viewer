/**
 * Runs the preview webview (dist/webview.js) in headless Chrome, for what needs a browser outside VS Code:
 * rendering the mermaid diagrams of an exported file (cli.ts) and the README screenshots (scripts/screenshots.ts).
 */
import { existsSync, globSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserType, Page } from 'playwright-core';
import { formatMessage, type Translate } from '../shared/l10n';
import { WEBVIEW_TITLES, type DiagramLook, type DiffView, type FromWebview, type ToWebview } from '../shared/protocol';
import { escapeHtml } from '../markdown/render';

/** An exported document is given up after this long. */
const EXPORT_TIMEOUT_MS = 60_000;

/** Prefers Playwright's current Chromium, then searches its cache for other revisions. */
function cachedChromium(chromium: BrowserType): string | undefined {
  let executable: string;
  try {
    executable = chromium.executablePath();
  } catch {
    return undefined;
  }
  if (existsSync(executable)) {
    return executable;
  }
  // Playwright has already resolved both the cache directory and the platform-specific layout.
  const cachedPath = /^(.*[/\\])chromium-\d+[/\\](chrome-([^/\\]+)[/\\].+)$/.exec(executable);
  if (!cachedPath) {
    return undefined;
  }
  const [, cache, pathInRevision, platform] = cachedPath;
  const chrome = [pathInRevision, ...(platform.startsWith('linux') ? [join('chrome-linux', 'chrome')] : [])];
  const shellName = platform.startsWith('win') ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
  const shell = [join(`chrome-headless-shell-${platform}`, shellName)];
  // Search the revision names so the executable check also works in symlinked cache entries.
  const candidates = globSync(['chromium-*', 'chromium_headless_shell-*'], { cwd: cache });
  const revision = (p: string): number => Number(/^chromium(?:_headless_shell)?-(\d+)/.exec(p)?.[1] ?? 0);
  for (const candidate of candidates.sort((a, b) => revision(b) - revision(a))) {
    const layouts = candidate.startsWith('chromium_headless_shell-') ? shell : chrome;
    const found = layouts.map((layout) => join(cache, candidate, layout)).find(existsSync);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/**
 * Launches headless Chrome: `executablePath` or $CHROME_PATH when given, else a Chromium of the Playwright cache,
 * else the Google Chrome installed on the system (as on the GitHub Actions runners).
 */
export async function launchChrome(executablePath = process.env.CHROME_PATH || undefined): Promise<Browser> {
  // Loaded only to launch Chrome: it takes a while, which the commands that need no browser (`trace`, `new`) skip.
  const { chromium } = await import('playwright-core');
  if (executablePath) {
    return chromium.launch({ executablePath });
  }
  const cached = cachedChromium(chromium);
  if (cached) {
    return chromium.launch({ executablePath: cached });
  }
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch (error) {
    throw new Error(
      'Chrome was not found. Install Google Chrome, give its path with --chrome or $CHROME_PATH, or install a Chromium with `npx playwright-core install chromium`.',
      { cause: error },
    );
  }
}

/** Defines `acquireVsCodeApi` for webview.js, its messages going to `post`. */
function vscodeApiStub(post: string): string {
  return `let state;
window.acquireVsCodeApi = () => ({
  getState: () => state,
  setState: (s) => (state = s),
  postMessage: (m) => window.${post}(m),
});`;
}

export interface ExportedBody {
  body: string;
  /** Messages of the diagrams mermaid could not render. */
  diagramErrors: string[];
  /** Problems found while rendering it (`warnings` of the `exported` message). */
  warnings: { line?: number; message: string }[];
}

/** One page of the webview in headless Chrome, which renders the bodies of exported files one after another. */
class WebviewPage {
  private readonly pending = new Map<number, { resolve: (body: ExportedBody) => void; reject: (error: Error) => void }>();
  private page!: Page;

  constructor(
    private readonly browser: Browser,
    private readonly dist: string,
    private readonly lang: string,
    private readonly t: Translate,
  ) {}

  /** Loads the webview into a new page, and waits for it to be ready. */
  async open(): Promise<void> {
    // A page of its own context, which Chrome renders in a process of its own: the pages render at the same time.
    const page = await this.browser.newPage();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      let started!: () => void;
      const ready = new Promise<void>((resolve, reject) => {
        started = resolve;
        timer = setTimeout(() => reject(new Error('The preview script did not start.')), EXPORT_TIMEOUT_MS);
        page.on('pageerror', (error) => reject(new Error(`The preview script failed: ${error.message}`)));
      });
      // Not to be left unhandled while the page loads.
      ready.catch(() => undefined);
      await page.exposeFunction('mdDesignDocPost', (message: FromWebview) => {
        if (message.type === 'ready') {
          started();
        } else if (message.type === 'exported') {
          this.onExported(message);
        }
      });
      const titles = Object.entries(WEBVIEW_TITLES)
        .map(([name, title]) => ` data-seqnotes-${name}="${escapeHtml(this.t(title))}"`)
        .join('');
      await page.setContent(`<!DOCTYPE html>
<html lang="${escapeHtml(this.lang)}">
<head><meta charset="UTF-8"></head>
<body class="seqnotes-viewer vscode-light" data-seqnotes-theme="light"${titles}>
<div id="seqnotes-root" class="seqnotes-viewer-root"></div>
<script>${vscodeApiStub('mdDesignDocPost')}</script>
</body>
</html>`);
      await page.addStyleTag({ path: join(this.dist, 'webview.css') });
      await page.addStyleTag({ path: join(this.dist, 'export.css') });
      await page.addScriptTag({ path: join(this.dist, 'webview.js') });
      await ready;
    } catch (error) {
      await page.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    this.page = page;
  }

  /** Renders `html` with the message `id` (unique among the pages). */
  render(id: number, html: string, diagramLook: DiagramLook, diff?: DiffView): Promise<ExportedBody> {
    return new Promise<ExportedBody>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // The webview renders one document at a time, so the next ones would wait for this one: they get a new page.
        const page = this.page;
        void page
          .close()
          .then(() => this.open())
          .then(
            () => reject(new Error('The diagrams were not rendered in time.')),
            (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))),
          );
      }, EXPORT_TIMEOUT_MS);
      const done = (fn: () => void) => {
        clearTimeout(timer);
        this.pending.delete(id);
        fn();
      };
      this.pending.set(id, { resolve: (body) => done(() => resolve(body)), reject: (error) => done(() => reject(error)) });
      const message: ToWebview = { type: 'export', id, html, diagramLook, ...(diff ? { diff } : {}) };
      this.page.evaluate((m) => window.postMessage(m, '*'), message).catch((error: unknown) => this.pending.get(id)?.reject(error instanceof Error ? error : new Error(String(error))));
    });
  }

  private onExported(message: Extract<FromWebview, { type: 'exported' }>): void {
    const pending = this.pending.get(message.id);
    if (message.body !== undefined) {
      pending?.resolve({ body: message.body, diagramErrors: message.diagramErrors ?? [], warnings: message.warnings ?? [] });
    } else {
      pending?.reject(new Error(message.error ?? 'The diagrams could not be rendered.'));
    }
  }
}

/** The number of pages that render at the same time: up to 4, fewer with fewer processors. */
export function renderPageCount(): number {
  return Math.max(1, Math.min(4, availableParallelism()));
}

/**
 * Pages of the webview in headless Chrome (`renderPageCount`), which render the bodies of exported files: each one
 * after another, the pages at the same time.
 */
export class HeadlessRenderer {
  private nextId = 0;
  /** The pages that render nothing now, and the renders that wait for one. */
  private readonly idle: WebviewPage[];
  private readonly waiting: ((page: WebviewPage) => void)[] = [];
  /** The number of pages: the renders done at the same time. */
  readonly size: number;

  private constructor(
    private readonly browser: Browser,
    pages: WebviewPage[],
  ) {
    this.idle = [...pages];
    this.size = pages.length;
  }

  /**
   * Opens the webview with the styles of an exported file in `pages` pages, so that the diagrams are measured with its
   * fonts. `dist` is the folder of webview.js, webview.css and export.css; `lang` the language of the documents, and `t`
   * that of the texts the webview adds (e.g. above the diagram before a change).
   */
  static async open(dist: string, options: { lang: string; chrome?: string; t?: Translate; pages?: number }): Promise<HeadlessRenderer> {
    const browser = await launchChrome(options.chrome);
    try {
      const pages = Array.from({ length: options.pages ?? renderPageCount() }, () => new WebviewPage(browser, dist, options.lang, options.t ?? formatMessage));
      await Promise.all(pages.map((page) => page.open()));
      return new HeadlessRenderer(browser, pages);
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  /**
   * Renders `html` (from `renderForExport`, or `renderDiffForExport` with `diff`) like the preview does for the export
   * command, in the first page that is free. The body is the same whichever page renders it: its ids follow the order the
   * renders were asked for in.
   */
  async render(html: string, diagramLook: DiagramLook, diff?: DiffView): Promise<ExportedBody> {
    // In the order of the calls: the ids of the elements of the body (`seqnotes-export-<id>-…`) follow the renders asked for.
    const id = ++this.nextId;
    const page = this.idle.pop() ?? (await new Promise<WebviewPage>((resolve) => this.waiting.push(resolve)));
    try {
      return await page.render(id, html, diagramLook, diff);
    } finally {
      const next = this.waiting.shift();
      if (next) {
        next(page);
      } else {
        this.idle.push(page);
      }
    }
  }

  close(): Promise<void> {
    return this.browser.close();
  }
}
