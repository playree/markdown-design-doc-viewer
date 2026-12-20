import { createHash } from 'node:crypto';
import * as vscode from 'vscode';
import { readComparedFile, resolveDocumentPath, WireframeWatcher, type DocumentAnalyzer } from './documentFiles';
import { WEBVIEW_TITLES, type DiagramLook, type DiffView, type FromWebview, type PreviewTheme, type ToWebview, type WebviewState } from '../shared/protocol';
import { isExternalUrl, safeDecode, SCHEME_RE } from '../export/exportPage';
import { markdownDocumentLink } from '../shared/documentLinks';
import { parseRevision, renderDiff } from '../diff/diffRender';
import { DEFAULT_MESSAGE_WRAP_WIDTH, isWrapWidth } from '../diagrams/sequenceWrap';
import { cloneParsed, createMarkdown, escapeHtml, renderTokenContent, type ParsedDocument, type RenderEnv } from '../markdown/render';
import { SentWireframes } from '../shared/wireframeRefs';

export const PREVIEW_VIEW_TYPE = 'mdDesignDoc.preview';
/** Custom editor shown in "Reopen Editor With..." for Markdown files. */
export const EDITOR_VIEW_TYPE = 'mdDesignDoc.editor';
const UPDATE_DELAY_MS = 300;
/** Editor scroll events caused by our own reveal are ignored for this long. */
const SCROLL_SUPPRESS_MS = 500;

/** An exported document is rendered by the preview; it gives up after this long. */
const EXPORT_TIMEOUT_MS = 60_000;

export interface Settings {
  splitMinWidth: number;
  syncEditor: boolean;
  toc: boolean;
  headingNumbers: boolean;
  messageWrapWidth: number;
  frontMatter: boolean;
  diagramLook: DiagramLook;
  theme: PreviewTheme;
  limitContentWidth: boolean;
  stickyTableHeader: boolean;
  tableTreeHighlight: boolean;
  /** Opens the ranges of the detailed design (`<!-- detail -->`), else folded. */
  showDetails: boolean;
}

export function readSettings(): Settings {
  const c = vscode.workspace.getConfiguration('mdDesignDoc');
  return {
    splitMinWidth: c.get<number>('splitMinWidth', 1000),
    syncEditor: c.get<boolean>('syncEditor', true),
    toc: c.get<boolean>('toc', true),
    headingNumbers: c.get<boolean>('headingNumbers', true),
    messageWrapWidth: readWrapWidth(c.get<unknown>('messageWrapWidth')),
    frontMatter: c.get<boolean>('frontMatter', true),
    diagramLook: c.get<string>('diagramLook') === 'classic' ? 'classic' : 'neo',
    theme: readTheme(c.get<string>('theme')),
    limitContentWidth: c.get<boolean>('limitContentWidth', true),
    stickyTableHeader: c.get<boolean>('stickyTableHeader', true),
    tableTreeHighlight: c.get<boolean>('tableTreeHighlight', true),
    showDetails: c.get<boolean>('showDetails', false),
  };
}

function readWrapWidth(value: unknown): number {
  return isWrapWidth(value) ? value : DEFAULT_MESSAGE_WRAP_WIDTH;
}

function readTheme(value: string | undefined): PreviewTheme {
  return value === 'light' || value === 'dark' ? value : 'auto';
}

/**
 * The page of a webview that shows the preview (webview/main.ts): the document is sent to it with `update` once it
 * is `ready`. Also that of the list of the design documents (designDocsPanel.ts).
 */
export function webviewShell(webview: vscode.Webview, extensionUri: vscode.Uri, theme: PreviewTheme, exportOnly = false): string {
  const dist = vscode.Uri.joinPath(extensionUri, 'dist');
  const script = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'webview.js'));
  const style = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'webview.css'));
  const n = nonce();
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${n}'`,
    // mermaid writes inline <style> elements and style attributes into its SVGs
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `img-src ${webview.cspSource} https: data:`,
    // The fonts of the wireframes captured by `md-design-doc capture` are embedded in their styles
    `font-src ${webview.cspSource} data:`,
  ].join('; ');
  const titles = Object.entries(WEBVIEW_TITLES)
    .map(([name, title]) => ` data-seqnotes-${name}="${escapeHtml(vscode.l10n.t(title))}"`)
    .join('');
  const openPreview = exportOnly
    ? `<button type="button" id="seqnotes-open-preview" class="seqnotes-open-preview">${escapeHtml(vscode.l10n.t('Open Preview'))}</button>`
    : '';
  const openPreviewStyle = exportOnly ? `<style>
.seqnotes-open-preview {
  margin-top: 12px;
  padding: 4px 12px;
  font: inherit;
  color: var(--vscode-editor-foreground);
  background: var(--vscode-editorWidget-background);
  border: 1px solid var(--seqnotes-border);
  cursor: pointer;
}
.seqnotes-open-preview:hover { background: var(--vscode-toolbar-hoverBackground); }
.seqnotes-open-preview:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
</style>` : '';
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">${openPreviewStyle}
</head>
<body class="seqnotes-viewer" data-seqnotes-theme="${theme}"${titles}>
<div id="seqnotes-root" class="seqnotes-viewer-root">${openPreview}</div>
<script nonce="${n}" src="${script}"></script>
</body>
</html>`;
}

/** A line (or range) of a text editor in the fragment of a link: `L10`, `L10,5`, `L10-L20`. */
const LINE_FRAGMENT_RE = /^L\d+(?:,\d+)?(?:-L?\d+(?:,\d+)?)?$/;

/** true when `uri` is a file that exists (not a folder), so that a link to it can be opened in a preview. */
async function isFile(uri: vscode.Uri): Promise<boolean> {
  try {
    return ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.File) !== 0;
  } catch {
    return false;
  }
}

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

type PreviewKind = 'panel' | 'editor';

export class PreviewManager implements vscode.Disposable {
  /** A document can have both a panel preview and a custom editor open at once. */
  private readonly previews = new Map<string, Set<Preview>>();
  private readonly activePreviewChanged = new vscode.EventEmitter<void>();
  readonly onDidChangeActivePreview = this.activePreviewChanged.event;
  private readonly md = createMarkdown();
  private readonly disposables: vscode.Disposable[] = [this.activePreviewChanged];
  private suppressScrollUntil = 0;
  /** Cached because it is read on every editor scroll / selection event. */
  private settings = readSettings();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly analyzer: DocumentAnalyzer,
  ) {
    this.disposables.push(
      vscode.window.registerWebviewPanelSerializer(PREVIEW_VIEW_TYPE, {
        deserializeWebviewPanel: async (panel, state: WebviewState | undefined) => {
          if (state?.uri) {
            this.attach(panel, vscode.Uri.parse(state.uri), 'panel');
          } else {
            panel.dispose();
          }
        },
      }),
      vscode.window.registerCustomEditorProvider(
        EDITOR_VIEW_TYPE,
        {
          resolveCustomTextEditor: (document, panel) => {
            this.attach(panel, document.uri, 'editor');
          },
        },
        { webviewOptions: { retainContextWhenHidden: true, enableFindWidget: true }, supportsMultipleEditorsPerDocument: true },
      ),
      vscode.workspace.onDidChangeTextDocument((e) => {
        // Not when only its state changed (saved, or dirty).
        if (e.contentChanges.length > 0) {
          this.forEach(e.document.uri, (p) => p.scheduleUpdate());
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('mdDesignDoc')) {
          this.settings = readSettings();
          this.previews.forEach((set) => set.forEach((p) => p.refresh()));
        }
      }),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (this.settings.syncEditor) {
          this.forEach(e.textEditor.document.uri, (p) => p.post({ type: 'markLine', line: e.selections[0].active.line }));
        }
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
        if (!this.settings.syncEditor || Date.now() < this.suppressScrollUntil || e.visibleRanges.length === 0) {
          return;
        }
        this.forEach(e.textEditor.document.uri, (p) => p.post({ type: 'scrollToLine', line: e.visibleRanges[0].start.line }));
      }),
    );
  }

  show(uri: vscode.Uri, column: vscode.ViewColumn, { reuseCustomEditor = false, preserveFocus = true, exportOnly = false } = {}): Preview {
    const previews = [...(this.previews.get(uri.toString()) ?? [])];
    const existing = reuseCustomEditor
      ? previews.find((p) => p.panel.viewColumn === column) ?? previews[0]
      : previews.find((p) => p.kind === 'panel');
    if (existing) {
      // Shown to be read: no longer closed after the export it was opened for.
      if (!exportOnly) {
        existing.showDocument();
      }
      existing.panel.reveal(column);
      return existing;
    }
    const panel = vscode.window.createWebviewPanel(PREVIEW_VIEW_TYPE, '', { viewColumn: column, preserveFocus }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      enableFindWidget: true,
    });
    return this.attach(panel, uri, 'panel', exportOnly);
  }

  /** Whether a preview (panel or custom editor) of the document is open. */
  isShown(uri: vscode.Uri): boolean {
    return (this.previews.get(uri.toString())?.size ?? 0) > 0;
  }

  /** The document of the preview (panel or custom editor) that has the focus. */
  activeUri(): vscode.Uri | undefined {
    return this.activePreview()?.uri;
  }

  /** The preview (panel or custom editor) that has the focus. */
  activePreview(): Preview | undefined {
    for (const set of this.previews.values()) {
      for (const preview of set) {
        if (preview.panel.active && !preview.exportOnly) {
          return preview;
        }
      }
    }
    return undefined;
  }

  /** A loaded preview, opened to the side if there is none. An export-only preview loads just its webview. */
  async readyPreview(uri: vscode.Uri, { exportOnly = false } = {}): Promise<Preview> {
    const preview = this.previews.get(uri.toString())?.values().next().value ?? this.show(uri, vscode.ViewColumn.Beside, { exportOnly });
    if (!exportOnly) {
      preview.showDocument();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(vscode.l10n.t('The preview did not respond.'))), EXPORT_TIMEOUT_MS);
    });
    try {
      await Promise.race([preview.whenReady, timeout]);
    } finally {
      clearTimeout(timer);
    }
    return preview;
  }

  private forEach(uri: vscode.Uri, fn: (preview: Preview) => void): void {
    this.previews.get(uri.toString())?.forEach(fn);
  }

  private attach(panel: vscode.WebviewPanel, uri: vscode.Uri, kind: PreviewKind, exportOnly = false): Preview {
    const key = uri.toString();
    const preview = new Preview(panel, uri, kind, this.extensionUri, this.md, this.analyzer, {
      settings: () => this.settings,
      // A custom editor occupies the document's tab, so the source opens beside it.
      revealLine: (line) => this.revealLine(uri, line, kind === 'editor' ? vscode.ViewColumn.Beside : vscode.ViewColumn.One),
      show: (document, column) => this.show(document, column, { reuseCustomEditor: true, preserveFocus: false }),
      didShowDocument: () => {
        if (panel.active) {
          this.activePreviewChanged.fire();
        }
      },
    }, exportOnly);
    let set = this.previews.get(key);
    if (!set) {
      set = new Set();
      this.previews.set(key, set);
    }
    set.add(preview);
    // The panel's active state can reach the extension host after the change of active tab.
    const viewState = kind === 'panel' ? panel.onDidChangeViewState(() => this.activePreviewChanged.fire()) : undefined;
    panel.onDidDispose(() => {
      viewState?.dispose();
      preview.dispose();
      const current = this.previews.get(key);
      current?.delete(preview);
      if (current?.size === 0) {
        this.previews.delete(key);
      }
      if (kind === 'panel') {
        this.activePreviewChanged.fire();
      }
    });
    if (kind === 'panel' && panel.active) {
      this.activePreviewChanged.fire();
    }
    return preview;
  }

  private async revealLine(uri: vscode.Uri, line: number, fallbackColumn: vscode.ViewColumn): Promise<void> {
    const document = await vscode.workspace.openTextDocument(uri);
    const visible = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === uri.toString());
    const position = new vscode.Position(Math.min(line, document.lineCount - 1), 0);
    this.suppressScrollUntil = Date.now() + SCROLL_SUPPRESS_MS;
    const editor = await vscode.window.showTextDocument(document, {
      viewColumn: visible?.viewColumn ?? fallbackColumn,
      selection: new vscode.Range(position, position),
    });
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  dispose(): void {
    this.previews.forEach((set) => set.forEach((p) => p.panel.dispose()));
    this.disposables.forEach((d) => d.dispose());
  }
}

/** A revision of the document, or another file, the preview compares its document with. */
export interface Comparison {
  /** What it is compared with, for the preview (translated). */
  label: string;
  /**
   * What it is compared with, for the exported HTML (translated): the date of a revision, which tells more to its
   * readers than its commit, or the name of a file.
   */
  exportLabel: string;
  /** The content of the document in the revision, or of the file. */
  source: string;
  /** The file compared with, if not a revision: followed, its content (`source`) is read again when it changes. */
  file?: vscode.Uri;
}

interface PreviewHost {
  settings(): Settings;
  revealLine(line: number): void;
  /** Shows the preview panel of another document (a link to it), or of the same one. */
  show(uri: vscode.Uri, column: vscode.ViewColumn): Preview;
  /** An export-only panel became a normal preview. */
  didShowDocument(): void;
}

export class Preview {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private ready = false;
  private disposed = false;
  /** An update was asked while the preview was hidden: done when it is shown. */
  private outdated = false;
  /** The last `update` message posted (its HTML, and the rest in JSON), so that the same one is not sent again. */
  private lastUpdate: { html: string; rest: string } | undefined;
  /** The wireframes of the last update posted, which the next update can refer to by their IDs. */
  private readonly sentWireframes = new SentWireframes();
  private readonly listeners: vscode.Disposable;
  private setReady!: () => void;
  private setClosed!: (error: Error) => void;
  /** Resolved once the webview has loaded and, for a regular preview, received the document, rejected if closed first. */
  readonly whenReady = new Promise<void>((resolve, reject) => {
    this.setReady = resolve;
    this.setClosed = reject;
  });
  private exportId = 0;
  /** The revision or file whose differences are shown, if any. */
  private compared: Comparison | undefined;
  /** The revision or file compared with, parsed once for the renders while it does not change (`parseRevision`). */
  private revision: { source: string; parsed: ParsedDocument } | undefined;
  /** The last reading of the file compared with, so that an earlier one that ends later does not replace it. */
  private comparedReads = 0;
  /** Follows the files of the wireframes shown. */
  private readonly wireframeWatcher: WireframeWatcher;
  /** Follows the file compared with (`Comparison.file`). */
  private readonly comparedWatcher: WireframeWatcher;
  /** The last update, so that an earlier one that ends later (reading the wireframes) does not replace it. */
  private updates = 0;
  private readonly exports = new Map<number, { resolve: (body: string) => void; reject: (error: Error) => void }>();
  /**
   * The heading to scroll to after the next render, until an update has sent it: by its rendered ID, or by the
   * fragment of a link (`other.md#heading`).
   */
  private pendingReveal: { headingId: string } | { fragment: string } | undefined;

  constructor(
    readonly panel: vscode.WebviewPanel,
    readonly uri: vscode.Uri,
    readonly kind: PreviewKind,
    private readonly extensionUri: vscode.Uri,
    private readonly md: ReturnType<typeof createMarkdown>,
    private readonly analyzer: DocumentAnalyzer,
    private readonly host: PreviewHost,
    /** Opened to render an export, which closes it after the export unless it is shown meanwhile. */
    public exportOnly = false,
  ) {
    this.wireframeWatcher = new WireframeWatcher(analyzer, () => this.scheduleUpdate());
    this.comparedWatcher = new WireframeWatcher(analyzer, () => { void this.readCompared(); });
    const documentDir = vscode.Uri.joinPath(uri, '..');
    // A custom editor's tab is titled by VS Code after the document.
    if (kind === 'panel') {
      panel.title = vscode.l10n.t('Preview {0}', uri.path.split('/').pop() ?? '');
      panel.iconPath = vscode.Uri.joinPath(extensionUri, 'images', 'preview.svg');
    }
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(extensionUri, 'dist'),
        documentDir,
        ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri),
      ],
    };
    panel.webview.html = this.shell();
    let active = panel.active;
    this.listeners = vscode.Disposable.from(
      panel.webview.onDidReceiveMessage((message: FromWebview) => {
        this.onMessage(message).catch((error: unknown) => console.error('Could not handle a message of the preview', error));
      }),
      panel.onDidChangeViewState(() => {
        // A temporary panel can be active when it is created, before the user selects it.
        if (!active && panel.active) {
          this.showDocument();
        }
        active = panel.active;
        if (panel.visible && (this.outdated || this.pendingReveal)) {
          this.refresh();
        }
      }),
    );
    // Only awaited by an export.
    this.whenReady.catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.listeners.dispose();
    this.wireframeWatcher.dispose();
    this.comparedWatcher.dispose();
    const closed = new Error(vscode.l10n.t('The preview was closed.'));
    this.setClosed(closed);
    this.exports.forEach(({ reject }) => reject(closed));
    this.exports.clear();
  }

  /** Whether the preview was closed. */
  get closed(): boolean {
    return this.disposed;
  }

  /** Turns an export-only renderer into a normal preview when the user opens it. */
  showDocument(): void {
    if (this.exportOnly) {
      this.exportOnly = false;
      if (this.ready) {
        this.refresh();
        this.markEditorLine();
      }
      this.host.didShowDocument();
    }
  }

  /** The revision or file whose differences are shown, if any (exported with the document). */
  get comparison(): Comparison | undefined {
    return this.compared;
  }


  /**
   * Has the webview render `html` (from `renderForExport`, or `renderDiffForExport` with `diff`) for an exported file,
   * and returns the rendered body.
   */
  renderForExport(html: string, diagramLook: DiagramLook, diff?: DiffView): Promise<string> {
    if (this.disposed) {
      return Promise.reject(new Error(vscode.l10n.t('The preview was closed.')));
    }
    const id = ++this.exportId;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.exports.delete(id);
        reject(new Error(vscode.l10n.t('The preview did not respond.')));
      }, EXPORT_TIMEOUT_MS);
      const done = (fn: () => void) => {
        clearTimeout(timer);
        this.exports.delete(id);
        fn();
      };
      this.exports.set(id, { resolve: (body) => done(() => resolve(body)), reject: (error) => done(() => reject(error)) });
      this.post({ type: 'export', id, html, diagramLook, ...(diff ? { diff } : {}) });
    });
  }

  post(message: ToWebview): void {
    if (this.ready && !this.disposed) {
      void this.panel.webview.postMessage(message);
    }
  }

  /** Scrolls to a heading by its rendered ID once the document is rendered again. */
  revealHeading(id: string): Promise<void> {
    return this.reveal({ headingId: id });
  }

  /** Scrolls to the heading (or footnote) of the fragment of a link (`other.md#heading`, still escaped) once the document is rendered again. */
  revealFragment(fragment: string): Promise<void> {
    return this.reveal({ fragment });
  }

  private async reveal(target: NonNullable<Preview['pendingReveal']>): Promise<void> {
    this.pendingReveal = target;
    try {
      await this.update();
    } catch (error) {
      if (this.pendingReveal === target) {
        this.pendingReveal = undefined;
      }
      throw error;
    }
  }

  /** Shows the differences of the document from a revision or a file, or the document alone without. */
  async compare(comparison: Comparison | undefined): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.compared = comparison;
    this.revision = undefined;
    this.comparedReads++;
    this.comparedWatcher.watch(new Set(comparison?.file ? [comparison.file.toString()] : []));
    if (comparison?.file) {
      // The initial read preceded the watcher, and may also have preceded opening the preview.
      await this.readCompared();
    }
    if (!this.disposed && this.compared === comparison) {
      await this.update();
    }
  }

  /** Reads the file compared with again and schedules a redraw if its text changed. */
  private async readCompared(): Promise<void> {
    const compared = this.compared;
    if (!compared?.file) {
      return;
    }
    const read = ++this.comparedReads;
    // Keep the last content if the file has been deleted or is being written.
    const source = await readComparedFile(compared.file).catch(() => undefined);
    if (this.disposed || read !== this.comparedReads || source === undefined || source === compared.source) {
      return;
    }
    compared.source = source;
    this.scheduleUpdate();
  }

  scheduleUpdate(): void {
    clearTimeout(this.timer);
    if (this.deferred()) {
      return;
    }
    this.timer = setTimeout(() => this.refresh(), UPDATE_DELAY_MS);
  }

  /**
   * `update`, for the updates nothing waits for: a failure (e.g. the document deleted) is logged instead of left unhandled.
   * Left for when the preview is shown while it is hidden.
   */
  refresh(): void {
    if (this.deferred()) {
      return;
    }
    this.update().catch((error: unknown) => console.error('Could not update the preview', error));
  }

  /** true when the preview is hidden: it is updated when shown instead (`onDidChangeViewState`). */
  private deferred(): boolean {
    if (this.panel.visible) {
      return false;
    }
    this.outdated = true;
    return true;
  }

  async update(): Promise<void> {
    clearTimeout(this.timer);
    this.outdated = false;
    if (this.exportOnly) {
      return;
    }
    const update = ++this.updates;
    const document = await vscode.workspace.openTextDocument(this.uri);
    const source = document.getText();
    const analysis = await this.analyzer.analyze(document);
    if (this.disposed || update !== this.updates) {
      return;
    }
    const comparison = this.compared;
    const before = comparison?.source;
    let revision: ParsedDocument | undefined;
    if (before !== undefined) {
      if (this.revision?.source !== before) {
        this.revision = { source: before, parsed: parseRevision(this.md, before, vscode.l10n.t) };
      }
      revision = this.revision.parsed;
    }
    const additional = comparison?.file && revision
      ? await this.analyzer.readAdditionalWireframes(this.uri, revision.tokens, analysis.files)
      : undefined;
    if (this.disposed || update !== this.updates || comparison !== this.compared || before !== comparison?.source) {
      return;
    }
    const followed = this.wireframeWatcher.watch(additional ? new Set([...analysis.dependencies, ...additional.dependencies]) : analysis.dependencies);
    if (additional && revision && followed.some((file) => additional.dependencies.has(file))) {
      // Read before they were followed: a change on the disk meanwhile was not seen (`retain`), so read again.
      void this.analyzer.readAdditionalWireframes(this.uri, revision.tokens, analysis.files).then(
        (again) => {
          if (!this.disposed && update === this.updates && JSON.stringify(again.files) !== JSON.stringify(additional.files)) {
            this.scheduleUpdate();
          }
        },
        () => undefined,
      );
    }
    const { frontMatter, headingNumbers, messageWrapWidth, ...settings } = this.host.settings();
    /** The wireframes of the HTML by their IDs, the digests of their HTML: sent apart, once (`postUpdate`). */
    const wireframes = new Map<string, string>();
    const wireframeRefs = (html: string): string => {
      const id = createHash('sha1').update(html).digest('hex');
      wireframes.set(id, html);
      return id;
    };
    const env: RenderEnv = { resolveResource: (src) => this.resolveResource(src), t: vscode.l10n.t, frontMatter, headingNumbers, messageWrapWidth,
      wireframes: additional ? { ...analysis.files, ...additional.files } : analysis.files, wireframeRefs, traceSources: analysis.traceSources, rules: analysis.rules };
    const reveal = this.pendingReveal ?? {};
    // Rendered from a copy of the tokens of the analysis: rendering changes them, and they are shared.
    if (comparison && before !== undefined && revision) {
      const { html, old, stats } = renderDiff(this.md, before, source, env, { before: revision, after: analysis });
      await this.postUpdate({ type: 'update', uri: this.uri.toString(), html, ...settings, ...reveal, diff: { label: comparison.label, old, stats } }, wireframes);
    } else {
      const parsed = cloneParsed(analysis);
      // With what the diagnostics found (with the same `t` and `rules`), which is not found again.
      const { html } = renderTokenContent(this.md, parsed.tokens, { ...parsed.env, ...env }, analysis.checks());
      await this.postUpdate({ type: 'update', uri: this.uri.toString(), html, ...settings, ...reveal }, wireframes);
    }
  }

  /**
   * Posts an update, unless the webview has it already (e.g. after a change undone, or a setting of another extension),
   * with the wireframes its HTML refers to by their IDs (`wireframes`): the HTML of those the webview does not have.
   */
  private async postUpdate(message: Extract<ToWebview, { type: 'update' }>, wireframes: ReadonlyMap<string, string>): Promise<void> {
    // Revealing a background tab takes effect asynchronously; keep the scroll request until it is visible.
    if (!this.ready || this.disposed || (this.pendingReveal && !this.panel.visible)) {
      return;
    }
    const { html, headingId, fragment, ...others } = message;
    const rest = JSON.stringify(others);
    if (headingId !== undefined || fragment !== undefined || html !== this.lastUpdate?.html || rest !== this.lastUpdate.rest) {
      const update = this.lastUpdate = { html, rest };
      const reveal = this.pendingReveal;
      this.pendingReveal = undefined;
      // postMessage can fail while the webview is unavailable. A newer update may already have been posted while
      // awaiting it: in that case the webview itself asks for the HTML if any of its references are missing.
      let posted = false;
      try {
        posted = await this.panel.webview.postMessage({ ...message, wireframes: this.sentWireframes.message(wireframes) });
      } finally {
        if (!posted && this.lastUpdate === update) {
          // A failed post must not suppress the next update or cause it to refer to unsent wireframes.
          this.lastUpdate = undefined;
          this.sentWireframes.reset();
          this.outdated = true;
          this.pendingReveal ??= reveal;
        }
      }
    }
  }

  /** Marks the cursor of the visible editor when the preview starts showing its document. */
  private markEditorLine(): void {
    const editor = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === this.uri.toString());
    if (editor && this.host.settings().syncEditor) {
      this.post({ type: 'markLine', line: editor.selection.active.line });
    }
  }

  private async onMessage(message: FromWebview): Promise<void> {
    switch (message.type) {
      case 'ready': {
        this.ready = true;
        // A new page (e.g. the webview reloaded), which has nothing yet.
        this.lastUpdate = undefined;
        this.sentWireframes.reset();
        try {
          await this.update();
        } finally {
          // Also when the document could not be shown: an export does not wait for it.
          this.setReady();
        }
        if (!this.exportOnly) {
          this.markEditorLine();
        }
        break;
      }
      case 'wireframesMissing':
        // An update with their HTML might not have reached the webview. Resend the latest document in full.
        this.lastUpdate = undefined;
        this.sentWireframes.reset();
        this.refresh();
        break;
      case 'showDocument':
        this.showDocument();
        break;
      case 'revealLine':
        this.host.revealLine(message.line);
        break;
      case 'openLink':
        await this.openLink(message.href);
        break;
      case 'closeDiff':
        await this.compare(undefined);
        break;
      case 'exported': {
        const pending = this.exports.get(message.id);
        if (message.body !== undefined) {
          pending?.resolve(message.body);
        } else {
          pending?.reject(new Error(message.error ?? ''));
        }
        break;
      }
    }
  }

  private async openLink(href: string): Promise<void> {
    if (SCHEME_RE.test(href)) {
      if (/^(https?|mailto):/i.test(href)) {
        await vscode.env.openExternal(vscode.Uri.parse(href));
      }
      return;
    }
    // Another design doc opens in its preview, in the group of this one, at the heading of the fragment; this one
    // scrolls to it. A line of VS Code (`#L10`) is still opened in the editor.
    const document = markdownDocumentLink(href);
    if (document && !LINE_FRAGMENT_RE.test(document.fragment ?? '')) {
      const target = resolveDocumentPath(this.uri, document.path);
      if (target.toString() === this.uri.toString()) {
        if (document.fragment) {
          await this.revealFragment(document.fragment);
        }
        return;
      }
      if (await isFile(target)) {
        const preview = this.host.show(target, this.panel.viewColumn ?? vscode.ViewColumn.Active);
        if (document.fragment) {
          await preview.revealFragment(document.fragment);
        }
        return;
      }
    }
    const [path, fragment] = href.split('#', 2);
    const target = resolveDocumentPath(this.uri, safeDecode(path));
    await vscode.commands.executeCommand('vscode.open', fragment ? target.with({ fragment }) : target);
  }

  private resolveResource(src: string): string {
    if (isExternalUrl(src)) {
      return src;
    }
    const [path] = src.split(/[?#]/, 1);
    return this.panel.webview.asWebviewUri(resolveDocumentPath(this.uri, safeDecode(path))).toString();
  }

  private shell(): string {
    return webviewShell(this.panel.webview, this.extensionUri, this.host.settings().theme, this.exportOnly);
  }
}
