/**
 * A viewer of a design document embedded in an element of another page (a React app, for instance: embed/react.tsx):
 * the preview of the extension (webview/preview.ts), in the element, which it scrolls by itself. It renders the
 * Markdown it is given as the desktop app does (desktop/host.ts), with the files of the wireframes read by `readFile`.
 * Its styles are embed/viewer.css.
 *
 *   const viewer = createViewer(element, { markdown, baseUrl: 'https://example.com/docs/' });
 *   await viewer.update({ markdown: edited });
 *   viewer.destroy();
 *
 * The element needs a height: the viewer fills it and scrolls inside it.
 *
 * With `compareWith` (the Markdown of another version), it shows the differences from that version, as the extension
 * does when the document is compared with a commit.
 *
 * `createDesignDocList` shows a list of design documents in the same way, as high as the list.
 */
import ja from '../l10n/bundle.l10n.ja.json';
import { formatMessage, translatorFor, type Translate } from '../src/shared/l10n';
import { WEBVIEW_TITLES, type DiagramLook, type DiffView, type FromWebview, type WebviewState } from '../src/shared/protocol';
import { renderDiff } from '../src/diff/diffRender';
import { detailsTitles, documentTitle, exportDiff, exportPage, renderDiffForExport, renderForExport } from '../src/export/exportPage';
import { createMarkdown, renderDocument, renderTokens, type RenderEnv } from '../src/markdown/render';
import { attachWireframes, loadWireframes, wireframeSources, type WireframeFiles } from '../src/markdown/wireframe';
import { attachTraceSources, traceSourcePaths } from '../src/markdown/traceability';
import { loadTraceSources, type TraceSourceFiles } from '../src/markdown/traceSources';
import { parseRulesConfig, RULES_CONFIG_FILE, type RulesConfig } from '../src/rules/config';
import { createPreview } from '../webview/preview';
import { elementScrollHost, writeTitles } from '../webview/viewerContext';
import { designDocListHtml, type DesignDocListContent } from './designDocList';

export type { DiagramLook };
export type { DesignDocListContent, DesignDocListDocument } from './designDocList';

export interface ViewerOptions {
  /** The Markdown of the design document. */
  markdown: string;
  /**
   * Tells the documents apart: when it changes, the viewer shows another document, from its top. While it stays the
   * same, an update keeps the scrolling, as when the document is edited.
   */
  documentId?: string;
  /**
   * The URL of the folder of the document, from which image paths are resolved and, without `readFile`, wireframes
   * and source ledgers are fetched. Automatic ledger reads stay within this folder and its subfolders.
   */
  baseUrl?: string;
  /**
   * Reads wireframes (decoded paths) or source ledgers (literal paths relative to the document). Return undefined
   * for files the document cannot read. When supplied, this callback takes precedence over `baseUrl` for both.
   */
  readFile?: (path: string) => Promise<string | undefined>;
  /**
   * The rules the document is checked with: those of a `.mdddrc.json`, as its object or its JSON text (the viewer does
   * not look for the file). What breaks them is shown with the warnings above the document. None by default.
   */
  config?: object | string;
  /** The URL of an image `src` of the document. By default, resolved from `baseUrl`. */
  resolveResource?: (src: string) => string;
  /** The language of the texts of the viewer (`en` by default, or that of the browser). Only read by `createViewer`. */
  lang?: 'en' | 'ja';
  /** Light or dark colors, or those of the system (`auto`, the default). */
  theme?: 'light' | 'dark' | 'auto';
  /** `neo` (the default, mermaid's) or `classic` (the flat look of mermaid 12 and earlier) diagrams. */
  diagramLook?: DiagramLook;
  /** The width (px) from which the diagrams and their steps are side by side. 1000 by default. */
  splitMinWidth?: number;
  /** The table of contents at the right. true by default. */
  toc?: boolean;
  /** Limits the width of the document. true by default. */
  limitContentWidth?: boolean;
  /** Keeps the header row of a long table at the top while it scrolls. true by default. */
  stickyTableHeader?: boolean;
  /** Highlights the parent and children of a row of a table shown as a tree. true by default. */
  tableTreeHighlight?: boolean;
  /** Opens the ranges of the detailed design (`<!-- detail -->`) and shows the columns of tables with `detail=`, else folded. false by default. */
  showDetails?: boolean;
  /** Shows the front matter (as the header of a design document, or as a table). true by default. */
  frontMatter?: boolean;
  /** Shows the `autonumber` numbers on the linked headings. true by default. */
  headingNumbers?: boolean;
  /**
   * Breaks the labels of the arrows of the sequence diagrams into lines at this many characters (a full-width one
   * counts as 2). 0 does not break them. 40 by default.
   */
  messageWrapWidth?: number;
  /**
   * Restricts the raw HTML of the document to what does not reach the page around the viewer, for a document written by
   * someone else than the user of the app: without <style>, <link>, <meta>, <base>, forms (<form>, <textarea>,
   * <select>, <input> and <button> other than the checkboxes of the task lists and the buttons of the tables), image maps
   * (<map>, <area>) and <dialog>, with only the alignment of the table cells left of the `style` attributes, and only the
   * classes of the viewer left of the `class` attributes (the styles of the page apply to them). The `@font-face` and
   * `@property` rules of the wireframes are not added to the page either. false by default.
   */
  restrictHtml?: boolean;
  /**
   * Opens a link of the document (other than `#heading`, which the viewer scrolls to). By default, http(s) and mailto
   * links open in a new tab, and the others do nothing.
   */
  onOpenLink?: (href: string) => void;
  /** Called with the line (0-based) of the Markdown double-clicked in the viewer, e.g. to show it in an editor. */
  onRevealLine?: (line: number) => void;
  /**
   * The Markdown of another version of the document (an older one, for instance). With it, the viewer shows `markdown`
   * with its differences from that version: the blocks added, changed (with the words changed) and deleted, the
   * diagrams before the change, and a bar with their numbers and buttons to go from one change to the next. Without it,
   * the document alone.
   */
  compareWith?: string;
  /** What the document is compared with (e.g. `Compared with version 3 (2026-11-01)`), shown on the bar of the differences. */
  compareLabel?: string;
  /**
   * Called when the bar of the differences is closed (its × button), e.g. to remove `compareWith`. Without it, the
   * viewer shows the document alone until `compareWith` changes.
   */
  onCloseDiff?: () => void;
}

export interface Viewer {
  /** Resolves once the document is shown, with its diagrams (that of `createViewer`, or of an update made meanwhile). */
  ready: Promise<void>;
  /** Changes some options (all but `lang`) and renders the document again. Resolves once it is shown (or superseded). */
  update(options: Partial<Omit<ViewerOptions, 'lang'>>): Promise<void>;
  /** Scrolls the viewer so that this line (0-based) of the Markdown is at the top. */
  scrollToLine(line: number): void;
  /** Marks the element of this line (0-based), and scrolls it into view: e.g. the line of the cursor of an editor. */
  markLine(line: number): void;
  /** Removes the viewer from its element. */
  destroy(): void;
}

/** What `onOpenLink` does by default: opens http(s) and mailto links in a new tab. */
export function openLinkInNewTab(href: string): void {
  if (/^(?:https?|mailto):/i.test(href)) {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
}

const md = createMarkdown();

/** The number of viewers created, which starts the ids of their elements. */
let viewers = 0;

/** The language of the texts of a viewer: `lang`, or that of the browser. */
function langOf(lang: ViewerOptions['lang']): 'en' | 'ja' {
  return lang ?? (navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en');
}

/** The translation of the texts into `lang`. */
function translator(lang: 'en' | 'ja'): Translate {
  return lang === 'ja' ? translatorFor(ja) : formatMessage;
}

/** Resolves `path` from `baseUrl`, or undefined when it is not a URL. */
function resolveUrl(path: string, baseUrl: string): string | undefined {
  try {
    return new URL(path, baseUrl).href;
  } catch {
    return undefined;
  }
}

/** Resolves a document folder against the embedding page, with a trailing slash for relative paths. */
function documentFolder(baseUrl: string | undefined): string | undefined {
  const resolved = baseUrl === undefined ? undefined : resolveUrl(baseUrl, document.baseURI);
  if (resolved === undefined) {
    return undefined;
  }
  const folder = new URL(resolved);
  if (!folder.pathname.endsWith('/')) {
    folder.pathname += '/';
  }
  folder.search = '';
  folder.hash = '';
  return folder.href;
}

/** Reads a file with `fetch`, from `baseUrl`. */
function fetchFrom(baseUrl: string, withinFolder: boolean): (path: string) => Promise<string | undefined> {
  return async (path) => {
    // Wireframe paths are already decoded. Ledger paths are literal. Encode both as file names for the URL.
    const url = resolveUrl(path.split('/').map(encodeURIComponent).join('/'), baseUrl);
    if (url === undefined || (withinFolder && !url.startsWith(baseUrl))) {
      return undefined;
    }
    try {
      const response = withinFolder ? await fetch(url, { redirect: 'error' }) : await fetch(url);
      return response.ok ? await response.text() : undefined;
    } catch {
      return undefined;
    }
  };
}

function fileReader(readFile: ViewerOptions['readFile'], baseUrl: string | undefined, withinFolder = false): ViewerOptions['readFile'] {
  return readFile ?? (baseUrl === undefined ? undefined : fetchFrom(baseUrl, withinFolder));
}

/** The text of the files of the wireframes read by a viewer, by their path (`readWireframes`). */
type FileCache = Map<string, Promise<string | undefined>>;

function readTraceSources(paths: string[], readFile: ViewerOptions['readFile'], baseUrl: string | undefined): Promise<TraceSourceFiles> {
  const read = fileReader(readFile, baseUrl, true);
  return read ? loadTraceSources(paths, read) : Promise.resolve(new Map());
}

/**
 * Reads the wireframes and their stylesheets. With `cache`, shares pending and successful reads across renders.
 * Only the current render can add files to the cache or prune it to the files it used.
 */
async function readWireframes(srcs: string[], read: ViewerOptions['readFile'], cache?: { files: FileCache; isCurrent: () => boolean }): Promise<WireframeFiles | undefined> {
  if (!read) {
    return undefined;
  }
  const readNow = (path: string): Promise<string | undefined> => Promise.resolve().then(() => read(path)).catch(() => undefined);
  if (!cache) {
    return loadWireframes(md, srcs, readNow);
  }
  const used = new Set<string>();
  const files = await loadWireframes(md, srcs, (path) => {
    used.add(path);
    const cached = cache.files.get(path);
    if (cached) {
      return cached;
    }
    const reading = readNow(path);
    if (cache.isCurrent()) {
      cache.files.set(path, reading);
      // Read again next time.
      void reading.then((value) => value === undefined && cache.files.get(path) === reading && cache.files.delete(path));
    }
    return reading;
  });
  if (cache.isCurrent()) {
    for (const path of cache.files.keys()) {
      if (!used.has(path)) {
        cache.files.delete(path);
      }
    }
  }
  return files;
}

/**
 * The HTML of `markdown` for the preview, with its differences from `compareWith` when given (and what the preview
 * needs to show them).
 * @internal
 */
export function viewerContent(markdown: string, env: RenderEnv, compareWith?: string, compareLabel?: string): { html: string; diff?: DiffView } {
  if (compareWith === undefined) {
    return { html: renderDocument(md, markdown, env) };
  }
  const result = renderDiff(md, compareWith, markdown, env);
  return { html: result.html, diff: diffView(result, compareLabel) };
}

/** The differences of `renderDiff` (or `renderDiffForExport`) for the preview, with the label of the bar. */
function diffView({ old, stats }: Pick<DiffView, 'old' | 'stats'>, compareLabel: string | undefined): DiffView {
  return { label: compareLabel ?? '', old, stats };
}

/** The options that change the HTML of the document: it is rendered again when one of them changes. */
/** `documentId` too: the files of the wireframes of another document are read again (`files`), even if their paths are the same. */
const CONTENT_OPTIONS = ['markdown', 'documentId', 'baseUrl', 'readFile', 'config', 'resolveResource', 'frontMatter', 'headingNumbers', 'messageWrapWidth', 'compareWith', 'restrictHtml'] as const;
/** The options of the preview, sent with the HTML rendered last when only they change. */
const VIEW_OPTIONS = ['documentId', 'splitMinWidth', 'toc', 'diagramLook', 'limitContentWidth', 'stickyTableHeader', 'tableTreeHighlight', 'showDetails'] as const;

/** What the element of a viewer (`mountViewer`) reads from its options each time. */
type MountOptions = Pick<ViewerOptions, 'theme' | 'onOpenLink' | 'onRevealLine' | 'onCloseDiff' | 'restrictHtml'>;

/** The element of a viewer in `container`, with its preview and colors. */
interface MountedViewer {
  preview: ReturnType<typeof createPreview>;
  /** Sets the colors of the theme of now (`options().theme`). */
  applyTheme(): void;
  /** Removes the element. */
  destroy(): void;
}

/**
 * Creates the element of a viewer in `container` (`.seqnotes-viewer.seqnotes-embedded`, with `className`) and its
 * preview, whose links and double-clicks go to the callbacks of `options()`.
 */
function mountViewer(container: HTMLElement, lang: 'en' | 'ja', t: Translate, options: () => MountOptions, className = ''): MountedViewer {
  const el = document.createElement('div');
  el.className = `seqnotes-viewer seqnotes-embedded ${className}`.trim();
  el.lang = lang;
  el.dataset.seqnotesTheme = 'auto';
  writeTitles(el, t);
  const scroller = document.createElement('div');
  scroller.className = 'seqnotes-viewer-scroller';
  const root = document.createElement('div');
  root.className = 'seqnotes-viewer-root';
  scroller.append(root);
  el.append(scroller);
  container.append(el);

  const scroll = elementScrollHost(scroller);
  // For embed/viewer.css: the height of the sticky diagram columns, and the place of the table of contents.
  const stopSizing = scroll.onResize(() => {
    el.style.setProperty('--seqnotes-viewport-height', `${scroller.clientHeight}px`);
    el.style.setProperty('--seqnotes-scrollbar-width', `${scroller.offsetWidth - scroller.clientWidth - scroller.clientLeft * 2}px`);
  });

  let state: WebviewState | undefined;
  const post = (message: FromWebview): void => {
    if (message.type === 'openLink') {
      (options().onOpenLink ?? openLinkInNewTab)(message.href);
    } else if (message.type === 'revealLine') {
      options().onRevealLine?.(message.line);
    } else if (message.type === 'closeDiff') {
      options().onCloseDiff?.();
    }
  };
  const preview = createPreview({
    el,
    root,
    scroll,
    idPrefix: `seqnotes-viewer-${++viewers}`,
    restrictHtml: () => options().restrictHtml === true,
    post,
    getState: () => state,
    setState: (next) => (state = next),
  });

  // The colors: the class VS Code sets on the body for its theme, read by preview.css, webview/theme.css and the
  // diagrams, which the preview renders again when it changes.
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const applyTheme = (): void => {
    const { theme } = options();
    const dark = theme === 'dark' || (theme !== 'light' && systemDark.matches);
    el.classList.toggle('vscode-dark', dark);
    el.classList.toggle('vscode-light', !dark);
  };
  systemDark.addEventListener('change', applyTheme);
  applyTheme();

  return {
    preview,
    applyTheme,
    destroy() {
      preview.destroy();
      systemDark.removeEventListener('change', applyTheme);
      stopSizing();
      el.remove();
    },
  };
}

/** Shows the design document of `options` in `container`, which it fills. */
export function createViewer(container: HTMLElement, options: ViewerOptions): Viewer {
  let current: ViewerOptions = { ...options };
  const lang = langOf(options.lang);
  const t = translator(lang);

  let destroyed = false;
  let resolveReady!: () => void;
  const ready = new Promise<void>((resolve) => (resolveReady = resolve));
  /** The HTML rendered last, and its differences from `compareWith`, if any. */
  let html: string | undefined;
  let diff: DiffView | undefined;
  /** The wireframes of the last render, available when closing the comparison. */
  let wireframesRead: { files: WireframeFiles | undefined } | undefined;
  /**
   * The files of the wireframes, kept until `readFile`, `baseUrl` or `documentId` changes: not read again when the
   * Markdown changes. Replaced then, so that a render under way with the files before does not add them to it.
   */
  let files: FileCache = new Map();
  /** The last render started, whether it is under way, and its number: an older one that ends later is not shown. */
  let rendering: Promise<void> = Promise.resolve();
  let pending = false;
  let renders = 0;
  /** The number of the last HTML sent to the preview. */
  let shown = 0;
  /**
   * The `compareWith` whose differences were closed without `onCloseDiff`: the document is shown alone until it
   * changes.
   */
  let dismissed: string | undefined;

  /** The × of the bar of the differences: `onCloseDiff`, or the document alone. */
  const closeDiff = (): void => {
    if (current.onCloseDiff) {
      current.onCloseDiff();
    } else if (!destroyed && current.compareWith !== undefined && current.compareWith !== dismissed) {
      dismissed = current.compareWith;
      // Supersede a pending comparison so its assets do not delay showing the document alone.
      rendering = render(!pending);
    }
  };
  const { preview, applyTheme, destroy: unmount } = mountViewer(container, lang, t, () => ({ ...current, onCloseDiff: closeDiff }));

  /** Sends the HTML to the preview with the options of now. Resolves once it is shown, or superseded by another. */
  async function show(rendered: string, differences: DiffView | undefined): Promise<void> {
    const seq = ++shown;
    await preview.handle({
      type: 'update',
      uri: current.documentId ?? '',
      html: rendered,
      splitMinWidth: current.splitMinWidth ?? 1000,
      syncEditor: current.onRevealLine !== undefined,
      toc: current.toc ?? true,
      diagramLook: current.diagramLook ?? 'neo',
      // The colors follow the class of the viewer (applyTheme).
      theme: 'auto',
      limitContentWidth: current.limitContentWidth ?? true,
      stickyTableHeader: current.stickyTableHeader ?? true,
      tableTreeHighlight: current.tableTreeHighlight ?? true,
      showDetails: current.showDetails ?? false,
      ...(differences ? { diff: differences } : {}),
    });
    // With its diagrams, which the preview draws once it shows the document.
    if (seq === shown) {
      await preview.drawn();
    }
    if (seq === shown) {
      resolveReady();
    }
  }

  /** The rules of `config`, parsed again only when it changes. */
  let parsedRules: { config: object | string; rules: RulesConfig } | undefined;
  const rulesOf = (config: object | string | undefined): RulesConfig | undefined => {
    if (config === undefined) {
      // Not kept: the same object given again may have been changed meanwhile.
      parsedRules = undefined;
      return undefined;
    }
    if (parsedRules?.config !== config) {
      parsedRules = { config, rules: parseRulesConfig(config, RULES_CONFIG_FILE) };
    }
    return parsedRules.rules;
  };

  /** Renders the document, with the wireframes of the last render (`sameWireframes`) or read again. */
  async function render(sameWireframes = false): Promise<void> {
    const seq = ++renders;
    pending = true;
    const { markdown, readFile } = current;
    const baseUrl = documentFolder(current.baseUrl);
    const compareWith = current.compareWith === dismissed ? undefined : current.compareWith;
    const resolveResource = current.resolveResource ?? (baseUrl === undefined ? undefined : (src: string) => resolveUrl(src, baseUrl) ?? src);
    const rules = rulesOf(current.config);
    const env = (): RenderEnv => ({ t, frontMatter: current.frontMatter, headingNumbers: current.headingNumbers, messageWrapWidth: current.messageWrapWidth, resolveResource, rules });
    // Parsed once: for its wireframes, and rendered with their files when it is shown alone.
    const parsedEnv = env();
    const tokens = md.parse(markdown, parsedEnv);
    const isCurrent = (): boolean => !destroyed && seq === renders;
    const [wireframes, traceSources] = await Promise.all([
      sameWireframes && wireframesRead
        ? wireframesRead.files
        : readWireframes(wireframeSources(tokens, compareWith === undefined ? [] : md.parse(compareWith, {})), fileReader(readFile, baseUrl), { files, isCurrent }),
      readTraceSources(traceSourcePaths(tokens), readFile, baseUrl),
    ]);
    if (!isCurrent()) {
      return;
    }
    pending = false;
    wireframesRead = { files: wireframes };
    if (compareWith === undefined) {
      attachWireframes(md, tokens, wireframes ?? {});
      attachTraceSources(tokens, traceSources, t);
      html = renderTokens(md, tokens, { ...parsedEnv, wireframes });
      diff = undefined;
    } else {
      // Parsed again with the revision (`renderDiff`), with an env of its own (the footnotes of a parse are kept in it).
      ({ html, diff } = viewerContent(markdown, { ...env(), wireframes, traceSources }, compareWith, current.compareLabel));
    }
    await show(html, diff);
  }

  rendering = render();

  return {
    ready,
    update(changes) {
      if (destroyed) {
        return Promise.resolve();
      }
      const previous = current;
      current = { ...current, ...changes, lang: current.lang };
      applyTheme();
      if (current.compareWith !== previous.compareWith) {
        dismissed = undefined;
      }
      // Another document's files may have the same paths.
      if (current.readFile !== previous.readFile || current.baseUrl !== previous.baseUrl || current.documentId !== previous.documentId) {
        files = new Map();
      }
      if (html === undefined || CONTENT_OPTIONS.some((name) => current[name] !== previous[name])) {
        rendering = render();
        return rendering;
      }
      // The render under way takes the options of now.
      if (pending) {
        return rendering;
      }
      // Only the label of the bar, if the differences are shown: the document is not rendered again.
      if (diff !== undefined && current.compareLabel !== previous.compareLabel) {
        diff = diffView(diff, current.compareLabel);
        preview.relabelDiff(diff.label);
      }
      const revealing = (options: ViewerOptions): boolean => options.onRevealLine !== undefined;
      if (VIEW_OPTIONS.some((name) => current[name] !== previous[name]) || revealing(current) !== revealing(previous)) {
        return show(html, diff);
      }
      return Promise.resolve();
    },
    scrollToLine(line) {
      void preview.handle({ type: 'scrollToLine', line });
    },
    markLine(line) {
      void preview.handle({ type: 'markLine', line });
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      unmount();
      resolveReady();
    },
  };
}

// ---------------------------------------------------------------------------
// The list of the design documents, as in the extension and the desktop app.

/** The options of `createDesignDocList`. */
export interface DesignDocListOptions extends DesignDocListContent, Pick<ViewerOptions, 'theme' | 'limitContentWidth'> {
  /** The language of the texts of the list (`en` by default, or that of the browser). Only read by `createDesignDocList`. */
  lang?: 'en' | 'ja';
  /** Opens the link of a title (`href` of its document). By default, goes to it in the page (`openLinkInPage`). */
  onOpenLink?: (href: string) => void;
}

export interface DesignDocList {
  /** Resolves once the list is shown. */
  ready: Promise<void>;
  /** Changes some options (all but `lang`) and shows the list again, keeping its search and order. */
  update(options: Partial<Omit<DesignDocListOptions, 'lang'>>): Promise<void>;
  /** Removes the list from its element. */
  destroy(): void;
}

/** The document of a list, which stays the same so that the search and order of the list are kept across updates. */
const LIST_URI = 'seqnotes-design-doc-list';

/** The options that change the HTML of a list: it is made again when one of them changes. */
const LIST_CONTENT_OPTIONS = ['documents', 'title', 'fileLabel', 'filterPlaceholder', 'empty', 'keepOrder'] as const;

/** The schemes of the links that run a script, which a list does not go to. */
const SCRIPT_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:']);

/**
 * What `onOpenLink` of a list does by default: goes to the link in the page, as the links of a list are those of the
 * app (except `javascript:`, `data:` and `vbscript:` ones).
 */
export function openLinkInPage(href: string): void {
  // From the URL as the browser parses it, which removes tabs and newlines (`java\tscript:`).
  let url: URL;
  try {
    url = new URL(href, document.baseURI);
  } catch {
    return;
  }
  if (!SCRIPT_SCHEMES.has(url.protocol)) {
    window.location.assign(url.href);
  }
}

/**
 * Shows the list of the design documents of `options` in `container`: a table for each folder, with the main entries
 * of their front matter, a search box and sortable columns. Unlike a viewer, it does not scroll inside the element:
 * it is as high as the list.
 */
export function createDesignDocList(container: HTMLElement, options: DesignDocListOptions): DesignDocList {
  let current: DesignDocListOptions = { ...options };
  const lang = langOf(options.lang);
  const t = translator(lang);
  const { preview, applyTheme, destroy: unmount } = mountViewer(
    container,
    lang,
    t,
    () => ({ ...current, onOpenLink: current.onOpenLink ?? openLinkInPage }),
    'seqnotes-embedded-list',
  );

  let destroyed = false;
  let resolveReady!: () => void;
  const ready = new Promise<void>((resolve) => (resolveReady = resolve));
  /** The HTML of the list, made again only when its content changes (not for the theme, for instance). */
  let html = designDocListHtml(md, current, t);
  /** The number of the last HTML sent to the preview: an older one that ends later does not resolve `ready`. */
  let shown = 0;
  async function show(): Promise<void> {
    if (destroyed) {
      return;
    }
    const seq = ++shown;
    await preview.handle({
      type: 'update',
      uri: LIST_URI,
      html,
      splitMinWidth: 1000,
      syncEditor: false,
      toc: false,
      diagramLook: 'neo',
      theme: 'auto',
      limitContentWidth: current.limitContentWidth ?? true,
      stickyTableHeader: false,
      tableTreeHighlight: false,
      showDetails: false,
    });
    if (seq === shown) {
      resolveReady();
    }
  }
  void show();

  return {
    ready,
    update(changes) {
      if (destroyed) {
        return Promise.resolve();
      }
      const previous = current;
      current = { ...current, ...changes, lang: current.lang };
      applyTheme();
      if (LIST_CONTENT_OPTIONS.some((name) => current[name] !== previous[name])) {
        html = designDocListHtml(md, current, t);
      }
      return show();
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      unmount();
      resolveReady();
    },
  };
}

// ---------------------------------------------------------------------------
// HTML export: exportHtml of export.js (embed/export.ts), which imports index.js to share the state of the viewers
// (mermaid, configured globally, renders the diagrams of one viewer at a time). The styles and script of the exported
// page are only in export.js.

/** The options of `exportHtml` (`markdown-design-doc-viewer-embed/export`). */
export interface ExportOptions
  extends Pick<
    ViewerOptions,
    | 'markdown'
    | 'baseUrl'
    | 'readFile'
    | 'diagramLook'
    | 'splitMinWidth'
    | 'toc'
    | 'limitContentWidth'
    | 'stickyTableHeader'
    | 'tableTreeHighlight'
    | 'showDetails'
    | 'frontMatter'
    | 'headingNumbers'
    | 'messageWrapWidth'
    | 'compareWith'
    | 'compareLabel'
    | 'restrictHtml'
  > {
  /** The language of the texts of the exported file: `en`, or `ja`. That of the browser by default. */
  lang?: 'en' | 'ja';
  /** The title of the page when the document has none (neither `title` in its front matter nor a `#` heading). */
  title?: string;
  /**
   * Leaves the ranges of the detailed design (`<!-- detail -->`), and the columns of tables with `detail=`, out of the
   * exported file, rather than folding them: the headings of the ranges are not in the table of contents, and the arrows
   * and Markdown links to them are no longer linked. `showDetails` has no effect with it. Not with `compareWith` (an error). false by default.
   */
  omitDetails?: boolean;
  /**
   * What an image of the document (a path, not a URL) becomes in the exported file: a data URI to embed it, or a URL to
   * link it. It is given the `src` of the image without its query and fragment (`icons.svg` of `icons.svg#save`), which
   * are added back to a URL. By default, resolved from `baseUrl` (or left as it is without it). When it fails, the
   * `src` is kept.
   */
  resolveImage?: (path: string) => string | Promise<string>;
}

/**
 * The styles and script of an exported page: dist/webview.css and dist/export.css, and dist/export.js.
 * @internal
 */
export interface ExportAssets {
  styles: string[];
  script: string;
}

/** The number of documents exported, which starts the ids of their elements. */
let exportCount = 0;

/**
 * Renders the HTML of an exported file (`renderForExport`) with its diagrams, as the preview does for the export
 * command: in a viewer out of sight, removed once it is done (or failed). A diagram that fails is in the body, with
 * its error, as in an exported file.
 */
async function renderExportBody(html: string, t: Translate, diagramLook: DiagramLook, diff: DiffView | undefined, restrictHtml: boolean): Promise<string> {
  const el = document.createElement('div');
  el.className = 'seqnotes-viewer seqnotes-embedded vscode-light';
  el.dataset.seqnotesTheme = 'light';
  el.setAttribute('aria-hidden', 'true');
  // Rendered (mermaid measures the diagrams in it), but not seen: with the styles of viewer.css, as a viewer.
  el.style.cssText = 'position: fixed; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none;';
  writeTitles(el, t);
  const root = document.createElement('div');
  root.className = 'seqnotes-viewer-root';
  el.append(root);
  document.body.append(el);
  let state: WebviewState | undefined;
  let preview: ReturnType<typeof createPreview> | undefined;
  try {
    const exported = new Promise<Extract<FromWebview, { type: 'exported' }>>((resolve) => {
      preview = createPreview({
        el,
        root,
        scroll: elementScrollHost(root),
        idPrefix: `seqnotes-export-${++exportCount}`,
        restrictHtml: () => restrictHtml,
        post: (message) => message.type === 'exported' && resolve(message),
        getState: () => state,
        setState: (next) => (state = next),
      });
    });
    await preview!.handle({ type: 'export', id: 1, html, diagramLook, ...(diff ? { diff } : {}) });
    const { body, error } = await exported;
    if (body === undefined) {
      throw new Error(error ?? 'The diagrams could not be rendered.');
    }
    return body;
  } finally {
    preview?.destroy();
    el.remove();
  }
}

/**
 * The exported HTML file of `options.markdown`, with `assets`: what `exportHtml` (embed/export.ts) returns.
 * @internal
 */
export async function exportDocument(options: ExportOptions, assets: ExportAssets): Promise<string> {
  if (options.omitDetails && options.compareWith !== undefined) {
    throw new Error('omitDetails cannot be used with compareWith.');
  }
  const lang = langOf(options.lang);
  const t = translator(lang);
  const { markdown, compareWith, readFile } = options;
  const baseUrl = documentFolder(options.baseUrl);
  const tokens = md.parse(markdown, {});
  const [wireframes, traceSources] = await Promise.all([
    readWireframes(wireframeSources(tokens, compareWith === undefined ? [] : md.parse(compareWith, {})), fileReader(readFile, baseUrl)),
    readTraceSources(traceSourcePaths(tokens), readFile, baseUrl),
  ]);
  const resolveImage = options.resolveImage ?? ((path: string) => (baseUrl === undefined ? path : (resolveUrl(path, baseUrl) ?? path)));
  // Without its query and fragment, which renderForExport adds back to a URL.
  const image = (src: string): Promise<string> => {
    const [path] = src.split(/[?#]/, 1);
    return Promise.resolve()
      .then(() => resolveImage(path))
      .then(
        (url) => (typeof url === 'string' ? url : path),
        () => path,
      );
  };
  const env = { t, frontMatter: options.frontMatter, headingNumbers: options.headingNumbers, messageWrapWidth: options.messageWrapWidth, wireframes, traceSources };
  // With the differences from `compareWith`, if any, as the viewer shows them.
  let html: string;
  let title: string;
  let diff: DiffView | undefined;
  if (compareWith !== undefined) {
    const result = await renderDiffForExport(md, compareWith, markdown, env, image);
    html = result.html;
    title = documentTitle(md, markdown, '');
    diff = diffView(result, options.compareLabel);
  } else {
    ({ html, title } = await renderForExport(md, markdown, { ...env, omitDetails: options.omitDetails }, image));
  }
  const body = await renderExportBody(html, t, options.diagramLook ?? 'neo', diff, options.restrictHtml === true);
  return exportPage({
    lang,
    title: title || (options.title ?? ''),
    body,
    styles: assets.styles,
    script: assets.script,
    settings: {
      limitContentWidth: options.limitContentWidth ?? true,
      stickyTableHeader: options.stickyTableHeader ?? true,
      tableTreeHighlight: options.tableTreeHighlight ?? true,
      showDetails: options.showDetails ?? false,
      splitMinWidth: options.splitMinWidth ?? 1000,
      toc: options.toc ?? true,
    },
    tocTitle: t(WEBVIEW_TITLES['toc-title']),
    splitterTitle: t(WEBVIEW_TITLES['splitter-title']),
    detailsTitles: detailsTitles(t),
    ...(diff ? { diff: exportDiff(diff, t) } : {}),
  });
}
