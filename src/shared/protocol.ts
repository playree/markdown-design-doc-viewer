/** Messages exchanged between the extension host and the preview webview. */

/** Look of the mermaid diagrams: mermaid's default (`neo`, with shadows), or the flat `classic` one. */
export type DiagramLook = 'neo' | 'classic';

/** Color theme of the preview: VS Code's (`auto`), or always light / dark. */
export type PreviewTheme = 'auto' | 'light' | 'dark';

/** The differences from a revision shown by an `update` (`renderDiff` in diffRender.ts). */
export interface DiffView {
  /** What the document is compared with, translated (e.g. the commit). */
  label: string;
  /** HTML of the revision's blocks that changed, by their `data-seqnotes-diff-old`. */
  old: string[];
  stats: { added: number; changed: number; deleted: number };
}

/**
 * The wireframes of an `update` by their IDs: all those its HTML refers to, with their HTML, or null for those of the
 * update before it (which the webview keeps until the next update).
 */
export type WireframeRefs = Record<string, string | null>;

export type ToWebview =
  /**
   * Render this document. With another `uri` than the previous update (another document opened in the same
   * window, by the desktop app), the preview starts at the top, or at the link's `fragment` when given.
   * `fragment` (a link from another document to this one, `other.md#heading`) and `headingId` (a rendered heading by
   * its exact ID) also scroll on updates of the same document.
   * With `diff`, the HTML is that of `renderDiff`, and the preview shows the differences.
   * With `wireframes`, the HTML (and that of `diff`) has the wireframes by their IDs (`wireframeRefs` of `RenderEnv`).
   */
  | { type: 'update'; uri: string; html: string; splitMinWidth: number; syncEditor: boolean; toc: boolean; diagramLook: DiagramLook; theme: PreviewTheme; limitContentWidth: boolean; stickyTableHeader: boolean; tableTreeHighlight: boolean; showDetails: boolean; fragment?: string; headingId?: string; diff?: DiffView; wireframes?: WireframeRefs }
  /** Editor scrolled: align the preview so that this line is at the top. */
  | { type: 'scrollToLine'; line: number }
  /** Editor cursor moved: mark the element for this line. */
  | { type: 'markLine'; line: number }
  /** Render this HTML for an exported file and send it back with `exported`. With `diff`, the HTML is that of `renderDiff`. */
  | { type: 'export'; id: number; html: string; diagramLook: DiagramLook; diff?: DiffView };

export type FromWebview =
  | { type: 'ready' }
  /** An update referred to wireframes the webview does not have: send the current document with their HTML again. */
  | { type: 'wireframesMissing' }
  /** The user opened the document of a temporary export-only preview. */
  | { type: 'showDocument' }
  /** Double-click in the preview: reveal this line in the editor. */
  | { type: 'revealLine'; line: number }
  | { type: 'openLink'; href: string }
  /**
   * The rendered body of an `export` request, or why it failed. `diagramErrors` are the messages of the diagrams
   * mermaid could not render (shown in the body in their place), `warnings` the problems found while rendering it
   * (the selectors of the parts of the wireframes that match nothing), with their 0-based lines.
   */
  | { type: 'exported'; id: number; body?: string; diagramErrors?: string[]; warnings?: { line?: number; message: string }[]; error?: string }
  /** The differences shown are closed: back to the document alone. */
  | { type: 'closeDiff' };

export interface WebviewState {
  uri: string;
  /** Width of the diagram column in percent. */
  split?: number;
  /** The search and the order of a list of documents (webview/indexList.ts). */
  indexList?: IndexListState;
  /** The selected diagram in each group of the document. */
  diagramTabs?: { uri: string; groups: DiagramTabState[] };
  /** What is shown in the code blocks (webview/codeView.ts). */
  codeView?: CodeViewState;
}

/** What the buttons of the code blocks show in all of them (webview/codeView.ts): nothing without it. */
export interface CodeViewState {
  lineNumbers?: boolean;
  /** The marks of the spaces, the tabs and the line breaks. */
  whitespace?: boolean;
}

export interface DiagramTabState {
  heading?: string;
  labels: string[];
  selected: number;
}

/** What a list of documents shows (webview/indexList.ts): kept while the list is updated. */
export interface IndexListState {
  query: string;
  /**
   * The column the rows are sorted by (its `data-seqnotes-column`: `title`, `file` or a key of the front matter),
   * and the order; the order of the list without it.
   */
  sort?: { column: string; descending: boolean };
}

/**
 * The marks of a heading in the table of contents (webview/toc.ts), in this order: an open question, an omission and a
 * change in its section. The renderer gives the heading a `data-seqnotes-trace-<mark>` attribute with the mark's
 * translated name (`analyzeTraceability` in traceability.ts).
 */
export const TRACE_MARKS = ['todo', 'omit', 'change'] as const;

export type TraceMark = (typeof TRACE_MARKS)[number];

/**
 * Titles (tooltips) and labels of the preview's controls, in English: the host translates them and writes them on the
 * body as `data-seqnotes-<name>` attributes, which the webview reads (and fills in their `{0}`).
 */
export const WEBVIEW_TITLES: Record<string, string> = {
  'splitter-title': 'Drag to resize, double-click to reset',
  'hide-warnings-title': 'Hide warnings',
  'toc-title': 'Contents',
  'zoom-title': 'Zoom diagram',
  'zoom-image-title': 'Zoom image',
  'zoom-in-title': 'Zoom in',
  'zoom-out-title': 'Zoom out',
  'zoom-fit-title': 'Fit to window',
  'zoom-close-title': 'Close',
  'copy-code-title': 'Copy code',
  'copy-code-done-title': 'Copied',
  'code-line-numbers-title': 'Line numbers',
  'code-whitespace-title': 'Spaces and line breaks',
  'diff-added': '{0} added',
  'diff-changed': '{0} changed',
  'diff-deleted': '{0} deleted',
  'diff-no-changes': 'No changes',
  'diff-previous-title': 'Previous change',
  'diff-next-title': 'Next change',
  'diff-close-title': 'Stop comparing',
  'diff-hide-title': 'Hide changes',
  'diff-show-title': 'Show changes',
  'diff-old-diagram': 'Diagram before the change',
  'diff-old-wireframe': 'Wireframe before the change',
  'diff-old-code-block': 'Code block before the change',
  'details-show-title': 'Show details',
  'details-hide-title': 'Hide details',
};
