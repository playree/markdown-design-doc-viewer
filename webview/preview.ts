import DOMPurify from 'dompurify';
import mermaid, { type MermaidConfig } from 'mermaid';
import type { DiagramLook, DiffView, PreviewTheme, ToWebview } from '../src/shared/protocol';
import { receivedWireframes } from '../src/shared/wireframeRefs';
import type { DiagramMeta } from '../src/markdown/render';
import { compactLabel, normalizeLabel, withoutLabelFormatting } from '../src/diagrams/labels';
import {
  detailColumnStates,
  detailStates,
  isHiddenByDetails,
  restoreDetailColumns,
  restoreDetails,
  revealHidden,
  setDetailsOpen,
  setupDetailColumns,
  spanDetailColumnsForPrint,
} from './details';
import { setUpCodeCopy } from './codeCopy';
import { createCodeView } from './codeView';
import { initTabs, markTabChanges, setUpDiagramTabs, tabStates } from './diagramTabs';
import { markChanges, markDetailChanges } from './diff';
import { setupDiffBar } from './diffBar';
import { setupFootnotePopup } from './footnotePopup';
import { setUpIndexList } from './indexList';
import { activeFor, elementById, endsDrag, isSideBySide, revealCounterpart, scrollColumnTo, scrollToFragment, showActive as showActiveIn, trackPresses, type Active } from './linking';
import { foldedRows, plainTables, restoreFolded, restorePlain, setupTableTree, tableRowShownAt } from './tableTree';
import { addSplitter, applySplit } from './splitter';
import { setupToc } from './toc';
import type { ViewerContext } from './viewerContext';
import { annotateNotes, setupNoteJumps } from './noteJumps';
import { sanitizeRestricted } from './restrictHtml';
import { adoptWireframe, linkTarget, mountWireframe, PreparedPages, unwatchWireframes, watchWireframe, watchWireframes } from './wireframe';
import { textLines } from './svgText';

const CURRENT = 'seqnotes-current';
/**
 * The classes of the state of the elements of a diagram shown, which its next content does not have yet (`resetShown`):
 * the cursor's line (`markLine`), the notes hovered and flashed (noteJumps.ts). Not the highlighted step, which
 * `showActive` clears and sets again in the whole content.
 */
const SHOWN_STATES = [CURRENT, 'seqnotes-jump-hover', 'seqnotes-flash'];
/** The attributes of a wireframe's block that its frame and notes are mounted with (`mountWireframe`), besides its HTML. */
const WIREFRAME_ATTRS = ['data-seqnotes-meta', 'data-seqnotes-items', 'data-seqnotes-item-unmatched', 'data-seqnotes-item-invalid'];
const HEADING_RE = /^H([1-6])$/;

/** mermaid is configured globally, so renders run one at a time, those of all the viewers of the page. */
let renderQueue: Promise<unknown> = Promise.resolve();

function queueRender<T>(render: () => Promise<T>): Promise<T> {
  const result = renderQueue.then(render);
  renderQueue = result.catch(() => undefined);
  return result;
}

/**
 * Resolves after the tasks waiting in the page, and its rendering when it is due: with a message, which is not delayed
 * in a hidden page as a timer or an animation frame is.
 */
function yieldToPage(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

/** What mermaid was configured with last (`settings` of `renderDiagrams`), by any viewer of the page. */
let mermaidSettings: string | undefined;

/** The class of a mermaid block of the content shown whose diagram is drawn after it is shown (`drawPending`). */
const PENDING = 'seqnotes-mermaid-pending';
/** How long the diagrams drawn after their content is shown are drawn in a row, in ms, before the page is painted. */
const TURN_MS = 12;
/** The attribute of the viewer's element once all the diagrams of the content shown are drawn. */
const RENDERED = 'data-seqnotes-rendered';

/**
 * The height kept for a diagram drawn after its content is shown, in px: about that of its SVG, so that the content
 * moves less when it is drawn.
 */
function pendingHeight(meta: DiagramMeta | undefined): number {
  const rows = meta?.kind === 'sequence' ? meta.messages.length + (meta.notes?.length ?? 0) : 0;
  return meta?.kind === 'sequence' ? Math.min(1200, 120 + 44 * rows) : 240;
}

/** A preview of a document, which its host updates with its messages. */
export interface Preview {
  /**
   * Handles a message of the host (`ToWebview`). Resolves once an `update` is shown (or superseded), which may be before
   * its diagrams are drawn (`drawn`).
   */
  handle(message: ToWebview): Promise<void>;
  /** Resolves once the diagrams of the content shown are drawn, or the content is replaced (or the preview destroyed). */
  drawn(): Promise<void>;
  /**
   * Removes what the preview added outside its root (and the classes it put on the viewer's element), and its listeners.
   * Its pending renders and exports are dropped. The document rendered in the root is left there.
   */
  destroy(): void;
  /**
   * Changes the label of the bar of the differences shown (or being rendered), without rendering the document again
   * (the embedded viewer's `compareLabel`).
   */
  relabelDiff(label: string): void;
}

/**
 * Sets up the preview in `ctx.root`. It renders the documents the host sends with `update` messages, and sends back
 * its messages (`FromWebview`) with `ctx.post`.
 */
export function createPreview(ctx: ViewerContext): Preview {
  const { el, root, scroll } = ctx;
  const stopTrackingPresses = trackPresses();
  /** The translated titles: data attributes of the viewer's element (`shell()` in previewPanel.ts). */
  const titles = el.dataset;
  /** Removes the listeners on the window and the document. */
  const listeners = new AbortController();
  const { signal } = listeners;
  let destroyed = false;

  let lastHtml: string | undefined;
  /** The differences shown with `lastHtml`, if any. */
  let lastDiff: DiffView | undefined;
  /** The HTML of the wireframes the last update refers to by their IDs (`wireframes` of the `update` message). */
  let lastWireframes = new Map<string, string>();
  let splitMinWidth = 1000;
  let syncEditor = true;
  let tocEnabled = true;
  /** The ranges of the detailed design are open (the setting `showDetails`), else folded. */
  let showDetails = false;
  /**
   * The setting changed: the next render opens or folds all the ranges as it says, instead of keeping their states,
   * before it scrolls to a heading that may be in one.
   */
  let resetDetails = false;
  let diagramLook: DiagramLook = 'neo';
  let renderSeq = 0;
  let pinned: Active | undefined;
  let currentLine: number | undefined;
  /**
   * The editor's cursor moved (`markLine`) while the content of the last update was not shown yet (before the first, or
   * while it renders): its line is revealed once it is, rather than in the content about to be replaced.
   */
  let revealLineShown = false;
  /** The elements marked with the editor's cursor (`markLine`). */
  let currentElements: Element[] = [];
  /** `data-seqnotes-key` of the warnings the user closed. The panel is hidden while the warnings are the same. */
  let dismissedWarnings: string | undefined;
  /** `uri` of the last update. */
  let currentUri: string | undefined;
  /**
   * Where the next render scrolls to instead of keeping the position: set by an update that opens another document
   * (`newDocument`) or a destination in it. Kept until a render is not superseded by a newer one.
   */
  let pendingScroll: { newDocument: boolean; fragment?: string; headingId?: string } | undefined;

  // ---------------------------------------------------------------------------
  // Layout

  /**
   * The width of the preview: that of its viewport, less what the host puts at the left of it in the window
   * (`data-seqnotes-inset-left` on the viewer's element, in px: the sidebar of the desktop app).
   */
  function previewWidth(): number {
    return scroll.viewport().width - (Number(el.dataset.seqnotesInsetLeft) || 0);
  }

  /** Shows the diagrams and their steps side by side when the preview is wide enough (`mdDesignDoc.splitMinWidth`). */
  function applyLayout(): void {
    el.classList.toggle('seqnotes-wide', previewWidth() >= splitMinWidth);
  }

  const stopResize = scroll.onResize(applyLayout);

  /** Sets the width of the diagram columns (dragged with the boundary), kept with the state once it is `done`. */
  function setSplit(percent: number | undefined, done = true): void {
    const split = applySplit(el, percent);
    const state = ctx.getState();
    if (state && done) {
      ctx.setState({ ...state, split });
    }
  }

  setSplit(ctx.getState()?.split);

  /** The line numbers and the marks of the spaces of the code blocks, kept with the state. */
  const codeView = createCodeView(el, titles, ctx.getState()?.codeView, (changed) => {
    const state = ctx.getState();
    if (state) {
      ctx.setState({ ...state, codeView: { ...state.codeView, ...changed } });
    }
  });

  // ---------------------------------------------------------------------------
  // Rendering

  /** `mdDesignDoc.theme`: VS Code's theme, or always light / dark. preview.css applies its colors from data-seqnotes-theme. */
  let previewTheme: PreviewTheme = titles.seqnotesTheme === 'light' || titles.seqnotesTheme === 'dark' ? titles.seqnotesTheme : 'auto';

  function isVscodeDark(): boolean {
    return !el.classList.contains('vscode-light') && !el.classList.contains('vscode-high-contrast-light');
  }

  function isDarkTheme(): boolean {
    return previewTheme === 'auto' ? isVscodeDark() : previewTheme === 'dark';
  }

  let renderedDark = isDarkTheme();
  /**
   * What the content on screen was rendered from, once it is shown: an update of the same content changes only the
   * options of the view. Not set by a render that failed or was replaced, so that the same update renders it again.
   */
  let shownContent: { seq: number; html: string; diff: string; uri: string | undefined; look: DiagramLook; restricted: boolean; dark: boolean; font: string } | undefined;
  /** What the diagrams of the content on screen are drawn with (theme, look and font), once one is shown. */
  let shownSettings: string | undefined;
  /** The step pinned when the content on screen was shown (`markLine` re-pins only that while its diagrams are drawn). */
  let shownPinned: Active | undefined;

  /** SVGs of the previous render keyed by theme + source, so unchanged diagrams are not re-rendered on every edit. */
  let svgCache = new Map<string, string>();
  /** SVGs of the last render replaced before it was shown (keyed like `svgCache`), which the render after it can reuse. */
  let spareSvgs = new Map<string, string>();

  /**
   * The HTML of the wireframes of the last render sanitized, by their HTML from the host: a wireframe that did not change
   * is not sanitized again at each update of the document.
   */
  let sanitizedWireframes = new Map<string, string>();
  /** The pages of the wireframes of the last render, parsed with their styles (also for the zoom overlay). */
  const wireframePages = new PreparedPages();

  /** mermaid source of each rendered diagram (or HTML of a wireframe), so that the zoom overlay can follow its diagram across updates. */
  const diagramSources = new WeakMap<Element, string>();

  /**
   * What each diagram (`.seqnotes-diagram`) and wireframe (`.seqnotes-wireframe-frame`) rendered was drawn from: an
   * update that draws the same one takes the element shown into its content (`Reuse`), rather than parsing its SVG (or
   * its page) and annotating it again.
   */
  const shownKeys = new WeakMap<Element, string>();
  /** The SVG each diagram rendered was made from, whose ids it has: not to be in a content twice. */
  const shownSvgs = new WeakMap<Element, string>();
  /**
   * What each diagram rendered shows, whatever it was drawn with (its source and data, not the theme): shown in place of
   * the same diagram drawn with other settings until it is (`Reuse.stale`).
   */
  const staleKeys = new WeakMap<Element, string>();

  /**
   * The elements of the content shown that an update can take (`shownKeys`), and where it puts them once its content
   * is shown (`adopt`): until then, they stay where they are shown, and the update may be replaced by a newer one.
   */
  interface Reuse {
    shown: Map<string, Element[]>;
    /** The diagrams shown by their `staleKeys`: shown until the same diagrams with other settings are drawn. */
    stale: Map<string, Element[]>;
    /** Those of `shown` and `stale` taken, which another one cannot take. */
    taken: Set<Element>;
    moves: (() => Element)[];
    /** The SVGs in the content, taken from the content shown or from the cache, which another diagram cannot have. */
    svgs: Set<string>;
  }

  function reusable(): Reuse {
    const shown = new Map<string, Element[]>();
    const stale = new Map<string, Element[]>();
    const add = (map: Map<string, Element[]>, key: string | undefined, element: Element): void => {
      if (key !== undefined) {
        map.set(key, [...(map.get(key) ?? []), element]);
      }
    };
    for (const element of Array.from(root.querySelectorAll('.seqnotes-diagram, .seqnotes-wireframe-frame'))) {
      add(shown, shownKeys.get(element), element);
      add(stale, staleKeys.get(element), element);
    }
    return { shown, stale, taken: new Set(), moves: [], svgs: new Set() };
  }

  /** The first element of `elements` that `reuse` has not taken yet, if any, which it takes. */
  function take(reuse: Reuse, elements: Element[] | undefined, usable: (el: Element) => boolean = () => true): Element | undefined {
    const element = elements?.find((el) => !reuse.taken.has(el) && usable(el));
    if (element) {
      reuse.taken.add(element);
    }
    return element;
  }

  /** Puts the elements taken into the content of the update, which is about to be shown, without what was shown with them. */
  function adopt(reuse: Reuse | undefined): void {
    for (const move of reuse?.moves ?? []) {
      const element = move();
      element.querySelectorAll(':scope > .seqnotes-zoom-button, .seqnotes-jump-back').forEach((button) => button.remove());
      for (const name of SHOWN_STATES) {
        element.querySelectorAll(`.${name}`).forEach((el) => el.classList.remove(name));
      }
    }
  }

  /**
   * The mermaid theme of `diagramLook`: the look of a diagram comes with its theme since mermaid 13. `neo` is mermaid's
   * default theme (with shadows), `classic` the flat theme mermaid 12 had by default.
   */
  function themeOf(look: DiagramLook, dark: boolean): MermaidConfig['theme'] {
    return look === 'neo' ? (dark ? 'dark' : 'default') : dark ? 'classic-dark' : 'classic';
  }

  /**
   * Renders the mermaid blocks of `container` and returns the SVGs it used, keyed like `svgCache`. Stops (leaving the
   * remaining blocks as they are) once `isCurrent` is false: the render was replaced by a newer one, or the preview destroyed.
   */
  async function renderDiagrams(
    container: HTMLElement,
    idPrefix: string,
    dark: boolean,
    look: DiagramLook,
    isCurrent: () => boolean,
    reuse: Reuse | undefined,
    deferred?: PendingDiagram[],
  ): Promise<Map<string, string>> {
    const cache = new Map<string, string>();
    if (!isCurrent()) {
      return cache;
    }
    const fontFamily = getComputedStyle(el).fontFamily;
    // The SVGs are kept by what they are drawn with: the font of the page too, which a host may change.
    const settings = `${dark}\n${look}\n${fontFamily}`;
    let initialized = false;
    // Before the first diagram that is not kept, if any: resets the settings of the previous render (of any viewer),
    // as mermaid.initialize starts from its defaults.
    const initialize = (): void => {
      if (!initialized) {
        initialized = true;
        configureMermaid(settings, look, dark, fontFamily);
      }
    };
    const configure = (): void => configureMermaid(settings, look, dark, fontFamily);
    await renderBlocks(container, idPrefix, settings, cache, isCurrent, initialize, reuse, deferred && { items: deferred, configure });
    return cache;
  }

  /** Configures mermaid to draw the diagrams with these settings (`settings` is what tells them apart). */
  function configureMermaid(settings: string, look: DiagramLook, dark: boolean, fontFamily: string): void {
    mermaidSettings = settings;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: themeOf(look, dark),
      fontFamily,
      // The colors written out, not as CSS variables mixed with relative colors, which older browsers (the WebKit of
      // the desktop app, those exported HTML is opened in) do not draw. The SVGs are drawn again for another theme.
      output: { cssVariables: false },
    });
  }

  /**
   * Renders the mermaid blocks of `container`, and puts the SVGs it used in `cache`. Those shown already with the same
   * data are taken from the content shown (`reuse`). With `deferred`, those that mermaid would draw are not: they are
   * marked to be drawn once the content is shown (`drawPending`), with the same diagram drawn with other settings in
   * their place until then, if one is shown (`Reuse.stale`).
   */
  async function renderBlocks(
    container: HTMLElement,
    idPrefix: string,
    settings: string,
    cache: Map<string, string>,
    isCurrent: () => boolean,
    initialize: () => void,
    reuse: Reuse | undefined,
    deferred?: { items: PendingDiagram[]; configure: () => void },
  ): Promise<void> {
    const blocks = Array.from(container.querySelectorAll<HTMLElement>('.seqnotes-mermaid'));
    for (const [i, block] of blocks.entries()) {
      if (!isCurrent()) {
        return;
      }
      const pre = block.querySelector('.seqnotes-mermaid-src');
      const meta = metaOf(block);
      const id = `${idPrefix}-${i}`;
      const source = pre?.textContent ?? '';
      const key = `${settings}\n${source}`;
      try {
        // A cached SVG carries the element ids of its first render, so reuse it only once per document.
        const kept = cache.has(key) ? undefined : (svgCache.get(key) ?? spareSvgs.get(key));
        // Not one that the content has already (from the content shown).
        const cached = kept !== undefined && !reuse?.svgs.has(kept) ? kept : undefined;
        // Its annotations are those of its data. Also a diagram drawn again for another one with the same source (its
        // ids are its own), but not one whose SVG the content has already (from the cache).
        const staleKey = `${source}\n${block.getAttribute('data-seqnotes-meta') ?? ''}`;
        const shownKey = `${settings}\n${staleKey}`;
        const shown = pre && reuse ? take(reuse, reuse.shown.get(shownKey), (el) => !reuse.svgs.has(shownSvgs.get(el)!)) : undefined;
        if (shown && pre) {
          const svg = shownSvgs.get(shown)!;
          reuse!.svgs.add(svg);
          // So that another diagram of the source is drawn again, as the cached SVG would be used only once.
          if (!cache.has(key)) {
            cache.set(key, svg);
          }
          reuse!.moves.push(() => {
            pre.replaceWith(shown);
            return shown;
          });
          continue;
        }
        if (cached === undefined && deferred && pre) {
          const stale = reuse ? take(reuse, reuse.stale.get(staleKey)) : undefined;
          block.classList.add(PENDING);
          if (stale) {
            // Shown in its place until it is drawn, as it is (with the zoom button and states removed by `adopt`).
            reuse!.moves.push(() => {
              pre.before(stale);
              return stale;
            });
          } else {
            block.style.setProperty('--seqnotes-pending-height', `${pendingHeight(meta)}px`);
          }
          deferred.items.push({ block, pre, source, meta, id, key, shownKey, staleKey, stale, settings, configure: deferred.configure });
          continue;
        }
        if (cached === undefined) {
          initialize();
        }
        const svg = cached ?? (await mermaid.render(id, source)).svg;
        cache.set(key, svg);
        reuse?.svgs.add(svg);
        drawDiagram(pre, svg, source, meta, shownKey, staleKey);
      } catch (error) {
        showDiagramError(block, error);
      }
    }
  }

  /** Puts the SVG of a mermaid block in place of its source `pre`, annotated with its data (`meta`). */
  function drawDiagram(pre: Element | null, svg: string, source: string, meta: DiagramMeta | undefined, shownKey: string, staleKey: string): HTMLElement {
    const holder = document.createElement('div');
    holder.className = 'seqnotes-diagram';
    holder.innerHTML = svg;
    diagramSources.set(holder, source);
    pre?.replaceWith(holder);
    const svgEl = holder.querySelector('svg');
    if (meta && svgEl) {
      if (meta.kind === 'sequence') {
        annotateMessages(svgEl, meta);
        annotateNotes(svgEl, meta);
      } else {
        annotateNodes(svgEl, meta);
      }
    }
    shownKeys.set(holder, shownKey);
    shownSvgs.set(holder, svg);
    staleKeys.set(holder, staleKey);
    return holder;
  }

  /** Shows why mermaid could not draw the diagram of a block, above its source. */
  function showDiagramError(block: Element, error: unknown): void {
    const message = document.createElement('div');
    message.className = 'seqnotes-error-message';
    message.textContent = `Mermaid: ${error instanceof Error ? error.message : String(error)}`;
    block.classList.add('seqnotes-error');
    block.prepend(message);
  }

  /** A diagram of the content shown that is drawn after it is shown (`drawPending`). */
  interface PendingDiagram {
    block: HTMLElement;
    /** Its source, hidden until it is drawn (`PENDING`). */
    pre: Element;
    source: string;
    meta: DiagramMeta | undefined;
    /** The id of its SVG: that it would have been drawn with in its content. */
    id: string;
    key: string;
    shownKey: string;
    staleKey: string;
    /** The same diagram drawn with other settings, shown in its place until it is drawn. */
    stale?: Element;
    /** What mermaid draws it with (`mermaidSettings`), and what configures mermaid so. */
    settings: string;
    configure: () => void;
  }

  /** The diagrams of the content shown that are still to draw (`drawPending`). */
  interface PendingDraw {
    /** The update whose content they are in. */
    seq: number;
    items: PendingDiagram[];
    /** Those to draw before the others (`ensureDrawn`), and what waits for each. */
    first: PendingDiagram[];
    waiting: Map<PendingDiagram, ((drawn: boolean) => void)[]>;
    /** Resolved once they are drawn, or the content replaced. */
    done: Promise<void>;
  }

  /** The diagrams of the content shown that are not drawn yet, if any. */
  let pendingDraw: PendingDraw | undefined;
  /** Whether the browser keeps what is seen in place when the content above it changes size (scroll anchoring). */
  let anchorsScroll: boolean | undefined;

  /** Draws the diagrams of the content shown left to draw by its update (`seq`), then marks the preview rendered. */
  async function drawPending(seq: number, items: PendingDiagram[]): Promise<void> {
    let finish!: () => void;
    const draw: PendingDraw = { seq, items, first: [], waiting: new Map(), done: new Promise((resolve) => (finish = resolve)) };
    pendingDraw = draw;
    // Until another content is shown (not when an update starts, which may not show one: `wireframesMissing`).
    const current = (): boolean => pendingDraw === draw && !destroyed;
    try {
      while (draw.items.length > 0 && current()) {
        // The page is painted (with the content, then with the diagrams drawn), and handles the input, between the turns.
        await yieldToPage();
        if (!current()) {
          break;
        }
        // In its turn among the renders of the page, for a frame or so: an update or another viewer does not wait for all.
        await queueRender(async () => {
          const start = performance.now();
          // In the order of now: the document may have scrolled since the last turn.
          let drawn = 0;
          for (const item of pendingOrder(draw)) {
            // At least one in each turn, however long finding the order took.
            if (!current() || (drawn > 0 && performance.now() - start > TURN_MS)) {
              return;
            }
            drawn++;
            if (mermaidSettings !== item.settings) {
              item.configure();
            }
            let svg: string | undefined;
            let error: unknown;
            try {
              svg = (await mermaid.render(item.id, item.source)).svg;
            } catch (e) {
              error = e;
            }
            if (!current()) {
              return;
            }
            draw.items.splice(draw.items.indexOf(item), 1);
            placeDrawn(item, svg, error);
            draw.waiting.get(item)?.forEach((resolve) => resolve(true));
            draw.waiting.delete(item);
          }
        });
      }
      // Not while an update renders, whose content will have its own diagrams.
      if (current()) {
        pendingDraw = undefined;
        if (shownContent?.seq === renderSeq) {
          el.setAttribute(RENDERED, '');
        }
        // The diagram zoomed, which may have changed meanwhile (closed if it is no longer there, as after an update).
        if (zoom?.kind === 'diagram') {
          setZoomContent();
        }
      }
    } finally {
      // Not left as the diagrams to draw when drawing them failed.
      if (pendingDraw === draw) {
        pendingDraw = undefined;
      }
      // Replaced (or failed): nothing waits any more.
      draw.waiting.forEach((waiting) => waiting.forEach((resolve) => resolve(false)));
      draw.waiting.clear();
      finish();
    }
  }

  /**
   * The diagrams left to draw, in the order to draw them: those asked for first (`ensureDrawn`), then from the nearest to
   * the part of the document seen, then those hidden (in a folded range or another tab) in the order of the document.
   */
  function pendingOrder(draw: PendingDraw): PendingDiagram[] {
    const first = draw.first.filter((item, i) => draw.items.includes(item) && draw.first.indexOf(item) === i);
    const viewport = scroll.viewport();
    const distance = (item: PendingDiagram): number => {
      const r = item.block.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        return Infinity;
      }
      return r.bottom < viewport.top ? viewport.top - r.bottom : r.top > viewport.bottom ? r.top - viewport.bottom : 0;
    };
    const others = draw.items.filter((item) => !first.includes(item)).map((item) => ({ item, distance: distance(item) }));
    // Sorted in place, which keeps the order of the document between those at the same distance.
    others.sort((a, b) => (a.distance === b.distance ? 0 : a.distance < b.distance ? -1 : 1));
    return [...first, ...others.map(({ item }) => item)];
  }

  /** Shows a diagram drawn after its content was shown (or why it could not be drawn), as it would have been with it. */
  function placeDrawn(item: PendingDiagram, svg: string | undefined, error: unknown): void {
    const { block } = item;
    // What is seen moves by what the diagram adds when it is above the top of the view, unless the browser keeps it in
    // place: the block, or its pair when the block is in a column of the pair beside its steps (which may set its height).
    // Not one seen in part, as the scroll anchoring of the browsers keeps what follows it where it is.
    anchorsScroll ??= CSS.supports('overflow-anchor', 'auto');
    const col = block.closest('.seqnotes-seq-col');
    const measured = anchorsScroll ? undefined : col && isSideBySide(col) ? col.parentElement : block;
    const bottom = measured?.getBoundingClientRect().bottom;
    const above = bottom !== undefined && bottom <= scroll.viewport().top;
    // The diagram zoomed: this one shown before with other settings, or this one if the one zoomed is not shown.
    const zoomed = zoom?.kind === 'diagram' && ((item.stale !== undefined && zoom.element === item.stale) || (zoom.element !== undefined && !root.contains(zoom.element) && zoom.source === item.source));
    let holder: HTMLElement | undefined;
    block.classList.remove(PENDING);
    block.style.removeProperty('--seqnotes-pending-height');
    if (block.getAttribute('style') === '') {
      block.removeAttribute('style');
    }
    if (item.stale) {
      // Not the button that goes back to a note of it, nor its label.
      noteJumps.forget(item.stale);
      item.stale.remove();
    }
    if (svg === undefined) {
      showDiagramError(block, error);
    } else {
      try {
        holder = drawDiagram(item.pre, svg, item.source, item.meta, item.shownKey, item.staleKey);
        if (!svgCache.has(item.key)) {
          svgCache.set(item.key, svg);
        }
        addZoomButton(holder);
      } catch (e) {
        showDiagramError(block, e);
      }
    }
    lineIndex = undefined;
    if (above) {
      const moved = measured!.getBoundingClientRect().bottom - bottom;
      if (moved !== 0) {
        scroll.scrollBy(moved);
      }
    }
    // Its arrows of the step pinned, and of the line of the editor's cursor (whose step is pinned, as by the update, unless
    // another one was pinned since).
    if (pinned) {
      showActive(undefined);
      showActive(pinned);
    }
    if (currentLine !== undefined && item.meta?.messages.some((m) => m.line === currentLine)) {
      markLine(currentLine, false, pinned === shownPinned);
    }
    if (zoom?.kind === 'diagram') {
      if (zoomed && holder) {
        // Shown again as it is drawn now.
        zoom.index = zoomTargets('diagram').indexOf(holder);
        zoom.source = item.source;
        setZoomContent();
      } else {
        // Another diagram, maybe before it: what the overlay shows is found by its index.
        followZoomTarget();
      }
    }
  }

  /** The diagrams not drawn yet of the content shown, if any. */
  function pendingItems(): PendingDiagram[] {
    return pendingDraw?.items ?? [];
  }

  /**
   * Draws `items` (diagrams not drawn yet) before the others. Resolves with true once they are drawn, with false when
   * their content is replaced first; undefined when there are none.
   */
  function ensureDrawn(items: PendingDiagram[]): Promise<boolean> | undefined {
    const draw = pendingDraw;
    if (!draw || items.length === 0) {
      return undefined;
    }
    draw.first.unshift(...items);
    const waits = items.map((item) => new Promise<boolean>((resolve) => draw.waiting.set(item, [...(draw.waiting.get(item) ?? []), resolve])));
    return Promise.all(waits).then((drawn) => drawn.every(Boolean));
  }

  /** The diagram not drawn yet that has the arrow (or node) at the line `line` of the editor, if any. */
  const pendingAt = (line: number): PendingDiagram | undefined => pendingItems().find((item) => item.meta?.messages.some((m) => m.line === line));

  /** Raw HTML in Markdown is allowed, so sanitize like the built-in preview does (restricted further by `sanitizeRestricted`). */
  // DOMPurify returns null only for XHTML it cannot parse, which the HTML parser does not use: nothing is shown then.
  const sanitize = (html: string): DocumentFragment =>
    DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true }) ?? document.createDocumentFragment();

  /** Puts the HTML of the wireframes referred to by their IDs (`wireframeRefs` of `RenderEnv`) back into `fragment`. */
  function withWireframes(fragment: DocumentFragment, wireframes: ReadonlyMap<string, string>): DocumentFragment {
    for (const pre of Array.from(fragment.querySelectorAll('.seqnotes-wireframe-src[data-seqnotes-wireframe-ref]'))) {
      const html = wireframes.get(pre.getAttribute('data-seqnotes-wireframe-ref')!);
      if (html !== undefined) {
        pre.textContent = html;
        pre.removeAttribute('data-seqnotes-wireframe-ref');
      }
    }
    return fragment;
  }

  /** Whether the raw HTML is restricted now (`ctx.restrictHtml`). */
  const isRestricted = (): boolean => ctx.restrictHtml?.() === true;

  /** The data of a diagram's block for the webview, if any. */
  function metaOf(block: Element): DiagramMeta | undefined {
    const json = block.getAttribute('data-seqnotes-meta');
    return json ? (JSON.parse(json) as DiagramMeta) : undefined;
  }

  /**
   * Shows the wireframes of `container` with their HTML sanitized like the document's (webview/wireframe.ts), and their
   * styles kept from the page around them when the raw HTML is `restricted`.
   */
  function renderWireframes(container: HTMLElement, restricted: boolean, reuse: Reuse | undefined): void {
    const sanitized = new Map<string, string>();
    wireframePages.nextRender();
    for (const block of Array.from(container.querySelectorAll<HTMLElement>('.seqnotes-wireframe'))) {
      const pre = block.querySelector(':scope > .seqnotes-wireframe-src');
      if (!pre) {
        continue;
      }
      const source = pre.textContent ?? '';
      // Kept sanitized for an exported page, which shows it from there (`remountWireframes`).
      // Without `autofocus`, which would take the focus (and scroll to it) at each update.
      const html = sanitized.get(source) ?? sanitizedWireframes.get(source) ?? DOMPurify.sanitize(source, { WHOLE_DOCUMENT: true, FORBID_ATTR: ['autofocus'] });
      sanitized.set(source, html);
      pre.textContent = html;
      const key = [restricted, html, ...WIREFRAME_ATTRS.map((name) => block.getAttribute(name))].join('\n');
      const mount = (): HTMLElement => {
        const frame = mountWireframe(block, html, metaOf(block), { restricted, pages: wireframePages });
        diagramSources.set(frame, html);
        const shadow = frame.querySelector(':scope > .seqnotes-wireframe-screen')?.shadowRoot;
        // A preview update resets the state of its mock-up. Reuse untouched pages (even those with form controls),
        // but mount them afresh after interaction. Media can change state on its own.
        if (shadow && !shadow.querySelector('audio, video')) {
          shownKeys.set(frame, key);
          const forget = (): void => { shownKeys.delete(frame); };
          for (const type of ['pointerdown', 'keydown', 'focusin', 'input', 'change', 'toggle', 'scroll']) {
            shadow.addEventListener(type, forget, true);
          }
        }
        return frame;
      };
      const shown = reuse?.shown.get(key)?.shift();
      if (shown instanceof HTMLElement) {
        wireframePages.keep(html, restricted);
        reuse!.moves.push(() => {
          // It could have been interacted with while this update waited for its diagrams to render.
          if (shownKeys.get(shown) !== key) {
            return mount();
          }
          const notes = shown.parentElement ? Array.from(shown.parentElement.querySelectorAll(':scope > .seqnotes-wireframe-note')) : [];
          adoptWireframe(block, shown, notes, restricted);
          return shown;
        });
        continue;
      }
      mount();
    }
    // Those of this render only, which the next one likely has too.
    sanitizedWireframes = sanitized;
  }

  /**
   * Sanitizes the HTML from the extension host and renders its diagrams into a new element, in its turn (`queueRender`).
   * Not when `isCurrent` is false by then (undefined), and the diagrams are not all rendered once it is
   * (`renderDiagrams`): the render was replaced by a newer one, or by default, the preview destroyed. With `reuse`, the
   * diagrams and wireframes shown already are taken from the content shown when the content is (`reuse` of the result).
   * The wireframes the HTML refers to by their IDs are those of `wireframes`. With `progressive`, the diagrams that mermaid
   * would draw are left to be drawn once the content is shown (`deferred` of the result, `drawPending`).
   */
  function buildContent(
    html: string,
    idPrefix: string,
    dark: boolean,
    look: DiagramLook,
    diff: DiffView | undefined,
    isCurrent: () => boolean = () => !destroyed,
    { reuse = false, wireframes = new Map<string, string>(), progressive = false }: { reuse?: boolean; wireframes?: ReadonlyMap<string, string>; progressive?: boolean } = {},
  ): Promise<{ content: HTMLElement; cache: Map<string, string>; restricted: boolean; reuse?: Reuse; deferred: PendingDiagram[] } | undefined> {
    return queueRender(async () => {
      // Replaced while it waited for the renders before it, e.g. while typing: the newer one does it.
      if (!isCurrent()) {
        return undefined;
      }
      // As it is when the render starts, not when it was queued: a host that restricted the raw HTML meanwhile (e.g.
      // while the update that follows waits for its files) does not have the wireframes of this one add the rules
      // that only work in the document (`@font-face`, `@property`) to its page.
      const restricted = isRestricted();
      const sanitizeContent = (source: string): DocumentFragment => withWireframes((restricted ? sanitizeRestricted : sanitize)(source), wireframes);
      const content = document.createElement('div');
      content.append(sanitizeContent(html));
      if (diff) {
        markChanges(content, diff, sanitizeContent, titles);
        markDetailChanges(content, titles);
        markTabChanges(content);
      }
      // Not those of another theme or look, nor restricted otherwise, which the keys tell apart.
      const shown = reuse ? reusable() : undefined;
      renderWireframes(content, restricted, shown);
      const deferred: PendingDiagram[] = [];
      const cache = await renderDiagrams(content, idPrefix, dark, look, isCurrent, shown, progressive ? deferred : undefined);
      return { content, cache, restricted, reuse: shown, deferred };
    });
  }

  /**
   * Ties the SVG elements of each message (its group `g.message` holds the label, the line and the arrowheads) to the
   * parsed message data.
   */
  function annotateMessages(svg: SVGSVGElement, meta: DiagramMeta): void {
    const groups = Array.from(svg.querySelectorAll('g.message')).flatMap((group) => {
      const arrow = group.querySelector(':scope > :is(.messageLine0, .messageLine1)');
      return arrow ? [{ texts: Array.from(group.querySelectorAll(':scope > text.messageText')), arrow, heads: Array.from(group.querySelectorAll(':scope > .arrowhead')) }] : [];
    });

    let assigned: (DiagramMeta['messages'][number] | undefined)[];
    if (groups.length === meta.messages.length) {
      assigned = meta.messages;
    } else {
      // Parser and mermaid disagree on the message count: fall back to matching labels. Without their spaces when they
      // differ, as a label may be broken into lines anywhere (render.ts breaks the long ones).
      // Their labels normalized once, not for each group.
      const unused = meta.messages.map((message) => {
        const text = withoutLabelFormatting(message.text);
        return { message, label: normalizeLabel(text), compact: compactLabel(text) };
      });
      assigned = groups.map(({ texts }) => {
        const lines = texts.flatMap(textLines);
        const label = normalizeLabel(lines.join(' '));
        const compact = compactLabel(lines.join(''));
        let i = unused.findIndex((m) => m.label === label);
        if (i < 0) {
          i = unused.findIndex((m) => m.compact === compact);
        }
        return i >= 0 ? unused.splice(i, 1)[0].message : undefined;
      });
    }

    groups.forEach(({ texts, arrow, heads }, i) => {
      const message = assigned[i];
      if (!message) {
        return;
      }
      // A wider line to point at, without the dashes of a reply (which would leave gaps in it).
      const hit = arrow.cloneNode(false) as Element;
      for (const attr of ['style', 'class', 'data-id', 'stroke-dasharray']) {
        hit.removeAttribute(attr);
      }
      hit.classList.add('seqnotes-hit');
      arrow.after(hit);
      // The element that stands for the message, e.g. to scroll to.
      arrow.classList.add('seqnotes-item');
      for (const el of [...texts, arrow, ...heads, hit]) {
        el.classList.add('seqnotes-msg');
        el.setAttribute('data-seqnotes-line', String(message.line));
        if (message.target) {
          el.classList.add('seqnotes-linked');
          el.setAttribute('data-seqnotes-target', message.target);
        }
      }
      if (message.target && message.number !== undefined && !message.numberInHeading) {
        arrow.setAttribute('data-seqnotes-number', String(message.number));
      }
      if (message.unlinked) {
        texts.forEach((text) => text.classList.add('seqnotes-unlinked'));
      }
    });
  }

  /**
   * The node elements of each kind of diagram, by their `data-id` (the node id). The notes of a state diagram are not
   * nodes, nor the regions of a composite state (`--`), which is a cluster.
   */
  const NODE_ELEMENTS: Record<Exclude<DiagramMeta['kind'], 'sequence' | 'wireframe'>, string> = {
    flowchart: 'g.node[data-id]',
    er: 'g.node[data-id]',
    state: 'g.node[data-id]:not(.statediagram-note), g.statediagram-cluster[data-id]:not(.statediagram-region)',
  };

  /** Ties the node elements of a flowchart, an ER diagram or a state diagram to the parsed node data. */
  function annotateNodes(svg: SVGSVGElement, meta: DiagramMeta): void {
    const elements = new Map<string, Element>();
    for (const el of Array.from(svg.querySelectorAll(NODE_ELEMENTS[meta.kind as keyof typeof NODE_ELEMENTS]))) {
      const id = el.getAttribute('data-id')!;
      if (!elements.has(id)) {
        elements.set(id, el);
      }
    }
    for (const node of meta.messages) {
      const el = node.nodeId === undefined ? undefined : elements.get(node.nodeId);
      if (!el) {
        continue;
      }
      el.classList.add('seqnotes-node', 'seqnotes-item');
      el.setAttribute('data-seqnotes-line', String(node.line));
      if (node.target) {
        el.classList.add('seqnotes-linked');
        el.setAttribute('data-seqnotes-target', node.target);
      }
      if (node.unlinked) {
        el.classList.add('seqnotes-unlinked');
      }
    }
  }

  /** Wraps each linked heading and its content into a <section> so it can be highlighted as a whole. */
  function wrapSections(pair: Element): void {
    const overview = pair.querySelector('.seqnotes-overview-col');
    if (!overview) {
      return;
    }
    const targets = new Set<string>();
    const numbers = new Map<string, string[]>();
    const add = (target: string, number: string | null | undefined): void => {
      targets.add(target);
      if (number !== null && number !== undefined) {
        numbers.set(target, [...(numbers.get(target) ?? []), number]);
      }
    };
    for (const item of Array.from(pair.querySelectorAll(`[data-seqnotes-target], .${PENDING}`))) {
      const pending = item.closest(`.${PENDING}`);
      if (item === pending) {
        // Not drawn yet: the arrows (or nodes) it is drawn with (`annotateMessages`, `annotateNodes`).
        for (const message of metaOf(item)?.messages ?? []) {
          if (message.target) {
            add(message.target, message.number !== undefined && !message.numberInHeading ? String(message.number) : undefined);
          }
        }
      } else if (!pending) {
        add(item.getAttribute('data-seqnotes-target')!, item.getAttribute('data-seqnotes-number'));
      }
    }
    for (const heading of Array.from(overview.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
      if (!targets.has(heading.id)) {
        continue;
      }
      addStepBadge(heading, numbers.get(heading.id));
      const level = headingLevel(heading)!;
      const section = document.createElement('section');
      section.className = 'seqnotes-section';
      section.setAttribute('data-seqnotes-section', heading.id);
      heading.before(section);
      let el: Element | null = heading;
      while (el && !(el !== heading && endsSection(el, level))) {
        const next: Element | null = el.nextElementSibling;
        section.append(el);
        el = next;
      }
    }
  }

  /**
   * true when `el`, after a heading at `level`, ends its section: a heading at that level or above, or a `<details>` with
   * one (a range of the detailed design, or one written in the document, whose headings are steps too), whose steps are
   * sections of their own, ended with it.
   */
  function endsSection(el: Element, level: number): boolean {
    if ((headingLevel(el) ?? 7) <= level) {
      return true;
    }
    return el.tagName === 'DETAILS' && Array.from(el.querySelectorAll('h1, h2, h3, h4, h5, h6')).some((h) => headingLevel(h)! <= level);
  }

  /** Shows the `autonumber` numbers of the linked arrows in front of the heading (except those it is numbered with already). */
  function addStepBadge(heading: Element, numbers: string[] | undefined): void {
    if (!numbers) {
      return;
    }
    const badge = document.createElement('span');
    badge.className = 'seqnotes-step';
    badge.textContent = numbers.join(', ');
    heading.prepend(badge);
  }

  /** Adds a close button to the warnings panel, and keeps the panel hidden while the closed warnings stay the same. */
  function setUpWarnings(): void {
    // renderDocument puts the panel first; a `.seqnotes-warnings` written in the Markdown is not it.
    const panel = root.firstElementChild;
    if (!(panel instanceof HTMLElement) || !panel.matches('.seqnotes-warnings[data-seqnotes-key]')) {
      return;
    }
    const key = panel.dataset.seqnotesKey;
    // Not cleared when the warnings change for a moment while typing: the panel hides again when they come back.
    panel.hidden = key === dismissedWarnings;
    const close = document.createElement('button');
    close.className = 'seqnotes-warnings-close';
    // Translated by the extension host (`shell()` in previewPanel.ts).
    close.title = titles.seqnotesHideWarningsTitle ?? '';
    close.setAttribute('aria-label', close.title);
    close.textContent = '×';
    close.addEventListener('click', () => {
      // Keep what is below the panel where it is on the screen.
      const anchor = panel.nextElementSibling;
      const top = anchor?.getBoundingClientRect().top;
      dismissedWarnings = key;
      panel.hidden = true;
      if (anchor && top !== undefined) {
        scroll.scrollBy(anchor.getBoundingClientRect().top - top);
      }
    });
    panel.prepend(close);
  }

  function headingLevel(el: Element): number | undefined {
    const m = HEADING_RE.exec(el.tagName);
    return m ? Number(m[1]) : undefined;
  }

  function saveTabSelection(): void {
    const state = ctx.getState();
    if (state && state.uri === shownContent?.uri) {
      const groups = tabStates(root);
      if (groups.length || state.diagramTabs) {
        ctx.setState({ ...state, diagramTabs: groups.length ? { uri: state.uri, groups } : undefined });
      }
    }
  }

  /** The last update started (`update`), which resolves once shown or superseded. */
  let latestUpdate: Promise<void> = Promise.resolve();

  function update(html: string, diff: DiffView | undefined, wireframes: ReadonlyMap<string, string>): Promise<void> {
    const updated = updateContent(html, diff, wireframes);
    latestUpdate = updated.catch(() => undefined);
    return updated;
  }

  async function updateContent(html: string, diff: DiffView | undefined, wireframes: ReadonlyMap<string, string>): Promise<void> {
    lastHtml = html;
    lastDiff = diff;
    const seq = ++renderSeq;
    // Set before rendering, so that other class changes of the body do not start another update meanwhile.
    const dark = (renderedDark = isDarkTheme());
    // The font of the diagrams (`renderDiagrams`), which a host may change.
    const content = { seq, html, diff: JSON.stringify(diff), uri: currentUri, look: diagramLook, dark, font: getComputedStyle(el).fontFamily };
    const isCurrent = (): boolean => seq === renderSeq;
    el.removeAttribute(RENDERED);
    // Shown before its diagrams are drawn when they are not shown already: another document (or the first), another
    // theme (whose diagrams are shown until drawn again), or a content shown before all of its diagrams were drawn. Not
    // the same document edited, whose diagrams are drawn first, rather than shown blank while typing.
    const settings = `${dark}\n${diagramLook}\n${content.font}`;
    const progressive = pendingScroll?.newDocument === true || shownSettings !== settings || pendingDraw !== undefined;
    const built = await buildContent(html, `${ctx.idPrefix}-svg-${seq}`, dark, diagramLook, diff, isCurrent, { reuse: !pendingScroll?.newDocument, wireframes, progressive });
    if (!built || !isCurrent()) {
      // Not shown: the newer update can reuse the SVGs rendered before it stopped. Only those of the last one that
      // rendered any (with those it reused), so that they do not pile up while typing goes faster than the renders.
      if (built && built.cache.size > 0) {
        spareSvgs = built.cache;
      }
      return;
    }
    const { content: next, cache } = built;
    svgCache = cache;
    spareSvgs = new Map();

    const pending = pendingScroll;
    pendingScroll = undefined;
    // The state of the previous document does not apply to another one.
    const keep = !pending?.newDocument;
    const scrollY = keep ? scroll.top() : 0;
    const colScroll = keep ? Array.from(root.querySelectorAll('.seqnotes-seq-col'), (col) => col.scrollTop) : [];
    const pinnedState = keep && pinned && { diagram: pinned.pair.getAttribute('data-diagram'), target: pinned.target };
    // The search box of a list of documents keeps the focus while the list is updated (e.g. a file saved meanwhile).
    const filter = keep ? root.querySelector<HTMLInputElement>('.seqnotes-index-filter input') : null;
    const filterFocus = filter && document.activeElement === filter ? { start: filter.selectionStart, end: filter.selectionEnd } : undefined;
    // The folded metadata of the header stays open while the document is edited.
    const metadataOpen = keep && root.querySelector<HTMLDetailsElement>('.seqnotes-doc-more')?.open === true;
    // So do the folded groups and tree rows, and the tables shown as plain tables.
    const folded = keep ? foldedRows(root) : undefined;
    const plain = keep ? plainTables(root) : new Set<number>();
    // And the ranges of the detailed design opened or folded one by one, and the columns of it of the tables.
    const details = keep && !resetDetails ? detailStates(root) : undefined;
    const detailColumns = keep && !resetDetails ? detailColumnStates(root) : undefined;
    resetDetails = false;
    const savedTabs = ctx.getState()?.diagramTabs;
    const persistedTabs = savedTabs && savedTabs.uri === content.uri ? savedTabs.groups : undefined;
    const tabs = keep && shownContent ? tabStates(root) : persistedTabs;

    // Its reference is replaced.
    footnotePopup.hide();
    // So is the label the button that goes back is next to, which the button would keep (with the whole document).
    noteJumps.clear();
    if (!keep) {
      // The warnings of another document are shown even if they read the same, and its diagrams are not zoomed.
      dismissedWarnings = undefined;
      if (zoom) {
        closeZoom();
      }
    }
    unwatchWireframes(root);
    // Unknown until the content is set up (`shownContent`).
    shownContent = undefined;
    // Before the content shown is replaced, which has them.
    adopt(built.reuse);
    root.replaceChildren(...Array.from(next.childNodes));
    lineIndex = undefined;
    currentElements = [];
    const metadata = root.querySelector<HTMLDetailsElement>('.seqnotes-doc-more');
    if (metadata) {
      metadata.open = metadataOpen;
    }
    restoreFolded(root, folded);
    restorePlain(root, plain);
    initTabs(root, ctx.idPrefix, tabs);
    // A list of documents: its search and order are kept with the state, also when the list is shown again.
    const index = root.querySelector<HTMLElement>('.seqnotes-index');
    const input = index ? setUpIndexList(index, ctx.getState()?.indexList, (indexList) => ctx.setState({ ...ctx.getState()!, indexList })) : undefined;
    if (input && filterFocus) {
      input.focus();
      input.setSelectionRange(filterFocus.start, filterFocus.end);
    }
    root.querySelectorAll('.seqnotes-pair').forEach((pair) => {
      wrapSections(pair);
      if (!pair.classList.contains('seqnotes-pair-stacked')) {
        // Translated by the extension host (`shell()` in previewPanel.ts).
        addSplitter(pair, titles.seqnotesSplitterTitle ?? '', setSplit, signal);
      }
    });
    // Compare the range text after wrapping the steps, as in the previous preview.
    restoreDetails(root, details, showDetails);
    restoreDetailColumns(root, detailColumns, showDetails);
    setUpWarnings();
    // With the label it was given meanwhile (relabelDiff), if any.
    diffBar.show(lastDiff);
    watchWireframes(root);
    addZoomButtons();
    setUpCodeCopy(root, titles, codeView);
    markZoomableImages();
    // Not a diagram while some are not drawn yet (`placeDrawn` and `drawPending` show it then), which may be it: the
    // overlay is not closed meanwhile.
    if (zoom && !(zoom.kind === 'diagram' && built.deferred.length > 0)) {
      setZoomContent();
    }

    scroll.scrollTo(scrollY);
    root.querySelectorAll('.seqnotes-seq-col').forEach((col, i) => (col.scrollTop = colScroll[i] ?? 0));
    toc.build(tocEnabled);
    if (pending?.headingId) {
      const heading = elementById(root, pending.headingId);
      if (heading && headingLevel(heading) !== undefined) {
        revealHidden(heading);
        scroll.reveal(heading, 'start');
      }
    } else if (pending?.fragment) {
      scrollToFragment(root, `#${pending.fragment}`, scroll);
    }

    const pair = pinnedState && root.querySelector(`.seqnotes-pair[data-diagram="${pinnedState.diagram}"]`);
    pinned = pair && pair.querySelector(`[data-seqnotes-section="${CSS.escape(pinnedState.target)}"]`) ? { pair, target: pinnedState.target } : undefined;
    showActive(pinned);
    // Restricted or not as it was when the render started (`buildContent`).
    shownContent = { ...content, restricted: built.restricted };
    shownSettings = settings;
    if (built.deferred.length > 0) {
      void drawPending(seq, built.deferred);
    } else {
      pendingDraw = undefined;
      el.setAttribute(RENDERED, '');
    }
    // Once the diagrams not drawn yet are known (`pendingDraw`): the arrow of the line may be in one, which is waited for.
    if (currentLine !== undefined) {
      // Not when the update scrolls to a heading: the link followed is shown.
      markLine(currentLine, revealLineShown && !pending?.headingId && !pending?.fragment);
    }
    revealLineShown = false;
    shownPinned = pinned;
    saveTabSelection();
  }

  const toc = setupToc(root, { container: el, title: titles.seqnotesTocTitle ?? '', scroll });

  // ---------------------------------------------------------------------------
  // Message <-> heading highlighting

  function showActive(active: Active | undefined): void {
    showActiveIn(root, active);
  }

  root.addEventListener('mouseover', (e) => showActive(activeFor(linkTarget(e)) ?? pinned), { signal });
  root.addEventListener('mouseleave', () => showActive(pinned), { signal });

  root.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element;
      const link = target.closest('a[href], area[href]');
      if (link) {
        e.preventDefault();
        openLink(link.getAttribute('href')!);
        return;
      }
      if (openImageZoom(target)) {
        return;
      }
      const active = endsDrag(e) ? undefined : activeFor(linkTarget(e));
      if (active) {
        activate(active);
      }
    },
    { signal },
  );

  // The middle button opens a link as a click does, not in a new tab of the browser.
  root.addEventListener(
    'auxclick',
    (e) => {
      const link = (e.target as Element).closest('a[href], area[href]');
      if (link && e.button === 1) {
        e.preventDefault();
        openLink(link.getAttribute('href')!);
      }
    },
    { signal },
  );

  // The forms of the raw HTML do not leave the document, as those of the wireframes.
  root.addEventListener('submit', (e) => e.preventDefault(), { signal });

  // Images are focusable (`markZoomableImages`): open them with the keys of a button too.
  root.addEventListener(
    'keydown',
    (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && openImageZoom(e.target as Element)) {
        e.preventDefault();
      }
    },
    { signal },
  );

  /** Pins a clicked message or heading and scrolls its counterpart into view. */
  function activate(active: Active & { kind: 'message' | 'heading' }, reveal = true): void {
    pinned = { pair: active.pair, target: active.target };
    showActive(pinned);
    if (!reveal) {
      return;
    }
    // The arrows of a step are in its diagrams, which may not be drawn yet.
    const drawing = active.kind === 'heading' ? ensureDrawn(pendingItems().filter((item) => active.pair.contains(item.block))) : undefined;
    if (drawing) {
      void drawing.then((drawn) => {
        if (drawn && pinned?.pair === active.pair && pinned.target === active.target) {
          revealCounterpart(active, scroll);
        }
      });
    } else {
      revealCounterpart(active, scroll);
    }
  }

  const noteJumps = setupNoteJumps(root, { scroll, pin: activate, signal, ensureDrawn: ensureJumpDrawn });

  /**
   * Draws the diagrams that a note or label `from` jumps to, when they are not drawn yet: that of the label of a note
   * (in another diagram), or those with the notes that jump to a label.
   */
  function ensureJumpDrawn(from: Element): Promise<boolean> | undefined {
    const other = from.getAttribute('data-seqnotes-goto-diagram');
    const diagram = from.closest('svg')?.getAttribute('data-seqnotes-diagram');
    const items = pendingItems().filter(({ meta }) =>
      from.hasAttribute('data-seqnotes-goto')
        ? other !== null && String(meta?.id) === other
        : meta?.notes?.some((note) => note.goto !== undefined && note.gotoDiagram !== undefined && String(note.gotoDiagram) === diagram),
    );
    return ensureDrawn(items);
  }

  document.addEventListener(
    'keydown',
    (e) => {
      if (zoom) {
        // Typed into a form control of a wireframe, except Escape (unless it cancels a conversion).
        if (e.isComposing || (e.key !== 'Escape' && inFormControl(e))) {
          return;
        }
        zoomKey(e);
        return;
      }
      // Not a key pressed in another viewer of the page, which unpins its own steps.
      if (e.key === 'Escape' && (el.contains(e.target as Node) || e.target === document.body || e.target === document.documentElement)) {
        pinned = undefined;
        showActive(undefined);
        noteJumps.clear();
      }
    },
    { signal },
  );

  const footnotePopup = setupFootnotePopup(
    root,
    (href) => {
      openLink(href);
      return true;
    },
    { container: el, id: `${ctx.idPrefix}-footnote-popup` },
  );

  setupTableTree(root, signal);
  setupDetailColumns(root, signal);
  setUpDiagramTabs(root, signal, saveTabSelection);
  // The folded columns of the detailed design are printed (preview.css), as in exported HTML (webview/export.ts).
  window.addEventListener('beforeprint', () => spanDetailColumnsForPrint(root, true), { signal });
  window.addEventListener('afterprint', () => spanDetailColumnsForPrint(root, false), { signal });

  const diffBar = setupDiffBar(root, { onClose: () => ctx.post({ type: 'closeDiff' }) }, { container: el, titles, scroll });

  function openLink(href: string): void {
    if (href.startsWith('#')) {
      scrollToFragment(root, href, scroll);
    } else {
      ctx.post({ type: 'openLink', href });
    }
  }

  // ---------------------------------------------------------------------------
  // Export

  /**
   * Renders the HTML of an exported file (`renderDocument` with `forExport`, or `renderDiff` with `diff`) with the light theme,
   * and returns the body without the data only the preview script uses, and the errors of the diagrams.
   */
  async function exportBody(
    id: number,
    html: string,
    look: DiagramLook,
    diff: DiffView | undefined,
  ): Promise<{ body: string; diagramErrors: string[]; warnings: { line?: number; message: string }[] }> {
    const built = await buildContent(html, `${ctx.idPrefix}-export-${id}`, false, look, diff);
    if (!built) {
      throw new Error('The preview was closed.');
    }
    const { content } = built;
    content.querySelectorAll('.seqnotes-pair').forEach(wrapSections);
    // The selectors of the parts of the wireframes that match nothing: reported, not exported, like the other warnings.
    const warnings = Array.from(content.querySelectorAll<HTMLElement>('.seqnotes-wireframe-note')).flatMap((note) => {
      const line = note.parentElement?.dataset.seqnotesItemLine;
      const previous = note.closest('.seqnotes-diff-old-diagram, [data-seqnotes-diff="deleted"]');
      note.remove();
      return previous ? [] : [{ ...(line === undefined ? {} : { line: Number(line) }), message: note.textContent ?? '' }];
    });
    for (const attr of ['data-seqnotes-meta', 'data-seqnotes-line', 'data-seqnotes-diff-old', 'data-seqnotes-item-line']) {
      content.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    }
    const diagramErrors = Array.from(content.querySelectorAll('.seqnotes-error-message'), (el) => el.textContent ?? '');
    return { body: content.innerHTML, diagramErrors, warnings };
  }

  // ---------------------------------------------------------------------------
  // Diagram / image zoom

  const ZOOM_STEP = 1.25;
  const MIN_SCALE = 0.05;
  const MAX_SCALE = 20;
  /** Space kept around a diagram fitted to the overlay, in px. */
  const ZOOM_MARGIN = 24;
  /** A pointer that moves farther than this (px) pans instead of clicking. */
  const DRAG_THRESHOLD = 4;

  const ZOOM_ICON =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 10l4.5 4.5M4.5 6.5h4M6.5 4.5v4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  const FIT_ICON =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

  type ZoomKind = 'diagram' | 'image';

  interface Zoom {
    kind: ZoomKind;
    /** Index of the diagram or image among those of the document (`zoomTargets`). */
    index: number;
    /** Its `zoomSource` and the number of diagrams or images, to find it again after an update. */
    source: string | undefined;
    count: number;
    /** The element shown (`setZoomContent`), which tells apart those with the same source while diagrams are drawn. */
    element?: Element;
    /** true while the whole diagram or image is shown, so that it is fitted again when the window is resized. */
    fitted: boolean;
    scale: number;
    x: number;
    y: number;
    width: number;
    height: number;
  }

  /** The open zoom overlay, if any. */
  let zoom: Zoom | undefined;

  const zoomOverlay = document.createElement('div');
  zoomOverlay.className = 'seqnotes-zoom';
  zoomOverlay.hidden = true;
  zoomOverlay.tabIndex = -1;
  const zoomStage = document.createElement('div');
  zoomStage.className = 'seqnotes-zoom-stage';
  const zoomToolbar = document.createElement('div');
  zoomToolbar.className = 'seqnotes-zoom-toolbar';

  /** A toolbar button. Titles are translated by the extension host (`shell()` in previewPanel.ts). */
  function zoomButton(content: string, title: string | undefined, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = content;
    button.title = title ?? '';
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', onClick);
    return button;
  }

  const zoomCenter = (): [number, number] => [zoomOverlay.clientWidth / 2, zoomOverlay.clientHeight / 2];
  zoomToolbar.append(
    zoomButton('+', titles.seqnotesZoomInTitle, () => zoomAt(ZOOM_STEP, ...zoomCenter())),
    zoomButton('&minus;', titles.seqnotesZoomOutTitle, () => zoomAt(1 / ZOOM_STEP, ...zoomCenter())),
    zoomButton(FIT_ICON, titles.seqnotesZoomFitTitle, () => fitZoom()),
    zoomButton('&times;', titles.seqnotesZoomCloseTitle, () => closeZoom()),
  );
  zoomOverlay.append(zoomStage, zoomToolbar);
  // Outside the root, so the arrow / heading handlers on it do not see the events.
  el.append(zoomOverlay);

  /** The diagram holders (and the frames of the wireframes) or the images that open in the zoom overlay, in document order. */
  function zoomTargets(kind: ZoomKind): Element[] {
    return Array.from(root.querySelectorAll(kind === 'diagram' ? '.seqnotes-diagram, .seqnotes-wireframe-frame' : 'img.seqnotes-zoomable'));
  }

  /** What tells a diagram or image apart from the others across updates. */
  function zoomSource(kind: ZoomKind, el: Element | undefined): string | undefined {
    return kind === 'diagram' ? el && diagramSources.get(el) : (el as HTMLImageElement | undefined)?.src;
  }

  /** Adds a button that opens the diagram in the zoom overlay, shown when hovering it. */
  function addZoomButtons(): void {
    zoomTargets('diagram').forEach(addZoomButton);
  }

  /** Adds the button that zooms a diagram or wireframe (also one drawn after its content is shown: `placeDrawn`). */
  function addZoomButton(holder: Element): void {
    const button = zoomButton(ZOOM_ICON, titles.seqnotesZoomTitle, () => openZoom('diagram', zoomTargets('diagram').indexOf(holder)));
    button.className = 'seqnotes-zoom-button';
    // Not a jump to the source line.
    button.addEventListener('dblclick', (e) => e.stopPropagation());
    holder.prepend(button);
  }

  /**
   * Marks the images that open in the zoom overlay on click, and makes them buttons for the keyboard.
   * Not those in a link, which opens the link, in a heading, which is pinned instead (e.g. an icon), nor in a diagram.
   */
  function markZoomableImages(): void {
    for (const image of Array.from(root.querySelectorAll('img'))) {
      if (!image.closest('a[href], h1, h2, h3, h4, h5, h6, .seqnotes-diagram')) {
        image.classList.add('seqnotes-zoomable');
        image.tabIndex = 0;
        image.setAttribute('role', 'button');
        // As a button, the alt text is no longer read: keep it in the name.
        const title = titles.seqnotesZoomImageTitle ?? '';
        image.setAttribute('aria-label', image.alt ? `${title}: ${image.alt}` : title);
      }
    }
  }

  /** Opens the zoomable image `target` in the overlay. false when it is not one. */
  function openImageZoom(target: Element): boolean {
    const image = target.closest<HTMLImageElement>('img.seqnotes-zoomable');
    // Not one that failed to load: there is nothing to show.
    if (!image || (image.complete && image.naturalWidth === 0)) {
      return false;
    }
    openZoom('image', zoomTargets('image').indexOf(image));
    return true;
  }

  function openZoom(kind: ZoomKind, index: number): void {
    const targets = zoomTargets(kind);
    zoom = { kind, index, source: zoomSource(kind, targets[index]), count: targets.length, fitted: true, scale: 1, x: 0, y: 0, width: 0, height: 0 };
    zoomOverlay.hidden = false;
    if (setZoomContent()) {
      fitZoom();
      zoomOverlay.focus();
    }
  }

  function closeZoom(): void {
    // Back to what opened it, so that the keyboard goes on from there.
    const target = zoom && zoomOverlay.contains(document.activeElement) ? zoomTargets(zoom.kind)[zoom.index] : undefined;
    const opener = target?.matches('img') ? target : target?.querySelector(':scope > .seqnotes-zoom-button');
    zoom = undefined;
    zoomOverlay.hidden = true;
    unwatchWireframes(zoomStage);
    zoomStage.replaceChildren();
    zoomHovered = undefined;
    holdSpace(false);
    cancelZoomClick();
    (opener as HTMLElement | null | undefined)?.focus({ preventScroll: true });
  }

  /**
   * Puts a copy of the diagram or image into the overlay, keeping the scale and position.
   * Closes it when the diagram or image is gone.
   */
  /**
   * Finds the diagram zoomed again among those shown, after another one is added, without showing it again: the element
   * shown, else (no longer there) the first with its source.
   */
  function followZoomTarget(): void {
    if (!zoom) {
      return;
    }
    const targets = zoomTargets(zoom.kind);
    const shown = zoom.element ? targets.indexOf(zoom.element) : -1;
    const index = shown >= 0 ? shown : targets.findIndex((target) => zoomSource(zoom!.kind, target) === zoom!.source);
    if (index >= 0) {
      zoom.index = index;
      zoom.count = targets.length;
    }
  }

  function setZoomContent(): boolean {
    if (!zoom) {
      return false;
    }
    const { kind } = zoom;
    const targets = zoomTargets(kind);
    // The same one: still at its place (which tells apart those with the same source), or moved.
    // When it was edited, the one at the same place if none was added or removed.
    const unmoved = zoomSource(kind, targets[zoom.index]) === zoom.source;
    const index = unmoved ? zoom.index : targets.findIndex((target) => zoomSource(kind, target) === zoom!.source);
    zoom.index = index >= 0 ? index : targets.length === zoom.count ? zoom.index : -1;
    zoom.source = zoomSource(kind, targets[zoom.index]);
    zoom.count = targets.length;
    const target = targets[zoom.index];
    zoom.element = target;
    if (target instanceof HTMLImageElement) {
      setZoomImage(target);
      return true;
    }
    if (target?.matches('.seqnotes-wireframe-frame')) {
      setZoomWireframe(target as HTMLElement);
      return true;
    }
    const svg = target?.querySelector<SVGSVGElement>(':scope > svg');
    if (!svg) {
      closeZoom();
      return false;
    }
    const box = svg.viewBox.baseVal;
    const rect = svg.getBoundingClientRect();
    zoom.width = box?.width || rect.width;
    zoom.height = box?.height || rect.height;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    // mermaid sizes the SVG to its container with a max-width.
    copy.removeAttribute('style');
    copy.setAttribute('width', String(zoom.width));
    copy.setAttribute('height', String(zoom.height));
    unwatchWireframes(zoomStage);
    zoomStage.replaceChildren(copy);
    applyZoom();
    return true;
  }

  /** Puts a copy of a wireframe into the overlay, at the width it is laid out at (that of its options, or of its column). */
  function setZoomWireframe(frame: HTMLElement): void {
    const block = frame.parentElement!;
    const html = diagramSources.get(frame) ?? '';
    const width = `${Number(block.dataset.seqnotesWidth) || frame.offsetWidth}px`;
    const meta = metaOf(block);
    // Kept on updates that do not change it, with what was typed into it and selected: only the links of its parts count,
    // not their lines, which change with an edit above it.
    const restricted = isRestricted();
    const key = JSON.stringify([html, width, restricted, block.dataset.seqnotesItems, meta?.messages.map((m) => [m.nodeId, m.target, m.unlinked])]);
    const shown = zoomStage.firstElementChild;
    if (shown instanceof HTMLElement && shown.dataset.seqnotesZoomKey === key) {
      return;
    }
    const copy = block.cloneNode(false) as HTMLElement;
    // Not a line of the document, nor laid out at another width.
    copy.removeAttribute('data-line');
    copy.dataset.seqnotesZoomKey = key;
    copy.style.margin = '0';
    copy.style.padding = '0';
    copy.style.width = width;
    unwatchWireframes(zoomStage);
    zoomStage.replaceChildren(copy);
    zoomHovered = undefined;
    // Works as in the preview: its text can be selected, its form controls used. The overlay pans on drag around it.
    mountWireframe(copy, html, meta, { restricted, pages: wireframePages });
    watchWireframe(copy);
    if (zoom) {
      zoom.width = copy.offsetWidth;
      zoom.height = copy.offsetHeight;
    }
    applyZoom();
  }

  function setZoomImage(image: HTMLImageElement): void {
    // Kept on updates, so that the image is not loaded again while typing.
    const shown = zoomStage.firstElementChild;
    if (shown instanceof HTMLImageElement && shown.src === image.src) {
      return;
    }
    const copy = image.cloneNode(false) as HTMLImageElement;
    copy.removeAttribute('width');
    copy.removeAttribute('height');
    copy.removeAttribute('style');
    // The overlay pans on drag instead.
    copy.classList.remove('seqnotes-zoomable');
    for (const attr of ['tabindex', 'role', 'aria-label']) {
      copy.removeAttribute(attr);
    }
    copy.draggable = false;
    const measure = () => {
      if (!zoom) {
        return;
      }
      // An SVG image without a size of its own has no natural size: take the one it is shown with.
      const rect = image.getBoundingClientRect();
      zoom.width = copy.naturalWidth || image.naturalWidth || rect.width || zoom.width;
      zoom.height = copy.naturalHeight || image.naturalHeight || rect.height || zoom.height;
      copy.style.width = `${zoom.width}px`;
      copy.style.height = `${zoom.height}px`;
    };
    measure();
    if (!copy.complete) {
      // Still loading: fit it once its size is known.
      copy.addEventListener('load', () => {
        if (zoom && zoomStage.contains(copy)) {
          measure();
          if (zoom.fitted) {
            fitZoom();
          }
        }
      });
      // Failed after it was opened: there is nothing to show.
      copy.addEventListener('error', () => {
        if (zoom && zoomStage.contains(copy)) {
          closeZoom();
        }
      });
    }
    unwatchWireframes(zoomStage);
    zoomStage.replaceChildren(copy);
    applyZoom();
  }

  function applyZoom(): void {
    if (zoom) {
      zoomStage.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
    }
  }

  /** Shows the whole diagram or image in the middle of the overlay. */
  function fitZoom(): void {
    if (!zoom || zoom.width === 0 || zoom.height === 0) {
      return;
    }
    const width = zoomOverlay.clientWidth;
    const height = zoomOverlay.clientHeight;
    // An image is not enlarged beyond its own size, which would only blur it.
    const maxScale = zoom.kind === 'image' ? 1 : MAX_SCALE;
    zoom.scale = Math.min(maxScale, Math.max(MIN_SCALE, Math.min((width - 2 * ZOOM_MARGIN) / zoom.width, (height - 2 * ZOOM_MARGIN) / zoom.height)));
    zoom.x = (width - zoom.width * zoom.scale) / 2;
    zoom.y = (height - zoom.height * zoom.scale) / 2;
    zoom.fitted = true;
    applyZoom();
  }

  /** Scales by `factor` keeping the point (x, y) of the overlay where it is. */
  function zoomAt(factor: number, x: number, y: number): void {
    if (!zoom) {
      return;
    }
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, zoom.scale * factor));
    zoom.x = x - ((x - zoom.x) * scale) / zoom.scale;
    zoom.y = y - ((y - zoom.y) * scale) / zoom.scale;
    zoom.scale = scale;
    zoom.fitted = false;
    applyZoom();
  }

  function zoomKey(e: KeyboardEvent): void {
    const [x, y] = zoomCenter();
    switch (e.key) {
      case 'Escape':
        closeZoom();
        break;
      case '+':
      case '=':
        zoomAt(ZOOM_STEP, x, y);
        break;
      case '-':
        zoomAt(1 / ZOOM_STEP, x, y);
        break;
      case '0':
        fitZoom();
        break;
      case ' ':
        // Not on a button (of the toolbar, or of a wireframe), which Space presses.
        if ((e.composedPath()[0] as Element | undefined)?.closest?.('button, input')) {
          return;
        }
        holdSpace(true);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  zoomOverlay.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = zoomOverlay.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );

  /** true while the pointer pans, so that releasing it is not taken as a click. */
  let zoomDragged = false;

  /** true when `e` happened on the page of a wireframe, where a drag selects its text instead of panning (unless Space is held). */
  const onWireframePage = (e: Event): boolean => (e.target as Element).closest('.seqnotes-wireframe-screen') !== null;

  /** true while Space is held, which pans on drag over the page of a wireframe too, e.g. when it fills the overlay. */
  let zoomSpace = false;
  function holdSpace(held: boolean): void {
    zoomSpace = held;
    zoomOverlay.classList.toggle('seqnotes-zoom-space', held);
  }
  document.addEventListener(
    'keyup',
    (e) => {
      if (e.key === ' ') {
        holdSpace(false);
      }
    },
    { signal },
  );
  window.addEventListener('blur', () => holdSpace(false), { signal });

  // On the whole overlay, so that the empty space around a small diagram pans it too.
  zoomOverlay.addEventListener('pointerdown', (e) => {
    if (!zoom || e.button !== 0 || zoomToolbar.contains(e.target as Node)) {
      return;
    }
    zoomDragged = false;
    if (onWireframePage(e) && !zoomSpace) {
      return;
    }
    const start = { x: e.clientX, y: e.clientY, zoomX: zoom.x, zoomY: zoom.y };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (!zoomDragged && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        return;
      }
      if (!zoomDragged) {
        // Captured only now: a capture from the start would make a click on an arrow target the overlay.
        zoomDragged = true;
        zoomOverlay.setPointerCapture(ev.pointerId);
        zoomOverlay.classList.add('seqnotes-zoom-dragging');
      }
      if (zoom) {
        zoom.x = start.zoomX + dx;
        zoom.y = start.zoomY + dy;
        zoom.fitted = false;
        applyZoom();
      }
    };
    const up = () => {
      zoomOverlay.classList.remove('seqnotes-zoom-dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });

  zoomOverlay.addEventListener('dblclick', (e) => {
    // Not on the page of a wireframe, where it selects a word.
    if (!zoomToolbar.contains(e.target as Node) && !onWireframePage(e)) {
      fitZoom();
    }
  });

  /**
   * The form controls of a wireframe that take an input, which are used instead of following the link of their part. Not
   * its buttons, which do nothing in a mock-up.
   */
  const FORM_CONTROLS = 'input:not([type="button"], [type="submit"], [type="reset"], [type="image"]), select, textarea, label, [contenteditable]:not([contenteditable="false"])';

  /** true when `e` happened in a form control of a wireframe (in its shadow root, so seen in the composed path). */
  const inFormControl = (e: Event): boolean => {
    const inner = e.composedPath()[0];
    return inner instanceof Element && inner.closest(FORM_CONTROLS) !== null;
  };

  /** The linked arrow, node or part of a wireframe `e` happened on in the overlay. */
  const zoomLinked = (e: Event): Element | null | undefined => linkTarget(e)?.closest('[data-seqnotes-target]');

  /** How long a click on a part of a wireframe waits for a second one, which selects a word instead (ms). */
  const DOUBLE_CLICK_WAIT = 400;

  /** The click on a part of a wireframe waiting for a second one. */
  let zoomClickTimer: ReturnType<typeof setTimeout> | undefined;

  function cancelZoomClick(): void {
    clearTimeout(zoomClickTimer);
    zoomClickTimer = undefined;
  }

  /** SVG hyperlinks in the overlay use the same link handling as the preview. */
  function followZoomLink(e: MouseEvent): boolean {
    const link = (e.target as Element).closest('svg a[href]');
    if (!link) {
      return false;
    }
    e.preventDefault();
    // Only the left button pans (`zoomDragged`): a middle click after a pan still opens the link.
    const panned = e.button === 0 && zoomDragged;
    if (e.detail === 0 || (!panned && !endsDrag(e) && e.detail === 1)) {
      const href = link.getAttribute('href')!;
      if (href.startsWith('#')) {
        closeZoom();
      }
      openLink(href);
    }
    return true;
  }

  // A linked arrow in the overlay: close it and show the step, like a click on the arrow in the preview.
  // Not at the end of a selection of the text of a wireframe, nor on its form controls.
  zoomStage.addEventListener('click', (e) => {
    cancelZoomClick();
    if (followZoomLink(e)) {
      return;
    }
    const message = zoomLinked(e);
    const pair = zoom?.kind === 'diagram' && zoomTargets('diagram')[zoom.index]?.closest('.seqnotes-pair');
    if (zoomDragged || endsDrag(e) || inFormControl(e) || !message || !pair || e.detail > 1) {
      return;
    }
    const show = (): void => {
      closeZoom();
      activate({ pair, target: message.getAttribute('data-seqnotes-target')!, kind: 'message' });
    };
    // A part of a wireframe: not before it is clear that the text is not double-clicked to select a word.
    if (message.matches('.seqnotes-part') && e.detail === 1) {
      zoomClickTimer = setTimeout(show, DOUBLE_CLICK_WAIT);
    } else {
      show();
    }
  });
  zoomStage.addEventListener('auxclick', (e) => {
    if (e.button === 1) {
      followZoomLink(e);
    }
  });

  // The page of a wireframe takes the pointer, not the boxes of its parts: show the box of a linked part while hovering it.
  let zoomHovered: string | undefined;
  function showZoomHovered(target: string | undefined): void {
    if (target !== zoomHovered) {
      zoomHovered = target;
      showActiveIn(zoomStage, target === undefined ? undefined : { pair: zoomStage, target });
    }
  }
  zoomStage.addEventListener('mouseover', (e) => {
    const part = zoomLinked(e);
    showZoomHovered(part?.matches('.seqnotes-part') ? part.getAttribute('data-seqnotes-target')! : undefined);
  });
  zoomStage.addEventListener('mouseleave', () => showZoomHovered(undefined));

  // Not after the user zoomed or panned: they would lose their place, e.g. when a side bar is toggled.
  // The overlay covers the window.
  window.addEventListener(
    'resize',
    () => {
      if (zoom?.fitted) {
        fitZoom();
      }
    },
    { signal },
  );

  // ---------------------------------------------------------------------------
  // Editor sync

  function lineOf(el: Element): number {
    return Number(el.getAttribute('data-seqnotes-line') ?? el.getAttribute('data-seqnotes-jump') ?? el.getAttribute('data-line'));
  }

  /**
   * The block elements carrying source lines (`data-line`), in document order, with their lines: found once for the
   * content shown (`update` drops them), as the editor's cursor and scrolling are followed. `sorted` when their lines
   * are in order, as the renderer writes them: they are then searched by halves.
   */
  let lineIndex: { elements: HTMLElement[]; lines: number[]; sorted: boolean } | undefined;

  function lineIndexOf(): { elements: HTMLElement[]; lines: number[]; sorted: boolean } {
    if (!lineIndex) {
      const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-line]'));
      const lines = elements.map(lineOf);
      lineIndex = { elements, lines, sorted: lines.every((n, i) => i === 0 || lines[i - 1] <= n) };
    }
    return lineIndex;
  }

  /** How many of the sorted `lines` are at most `line`. */
  function countAtMost(lines: number[], line: number): number {
    let low = 0;
    let high = lines.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (lines[mid] <= line) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }

  /**
   * Whether an element carrying a source line is usable for page scrolling. Those of a folded range of the detailed
   * design are not, which its bar (with the line of its start) stands for.
   */
  function scrollsPage(el: HTMLElement): boolean {
    return !(el.closest('.seqnotes-seq-col') && isSideBySide(el)) && el.offsetParent !== null && !isHiddenByDetails(el);
  }

  /** The last element carrying a line at most `line`, and the first after it, of those `usable`; with the first of all. */
  function elementsAround(line: number, usable: (el: HTMLElement) => boolean): { prev?: HTMLElement; next?: HTMLElement; first?: HTMLElement } {
    const { elements, lines, sorted } = lineIndexOf();
    if (!sorted) {
      const shown = elements.filter(usable);
      const at = shown.findIndex((el) => !(lineOf(el) <= line));
      const end = at < 0 ? shown.length : at;
      return { prev: shown[end - 1], next: shown[end], first: shown[0] };
    }
    const at = countAtMost(lines, line);
    let prev: HTMLElement | undefined;
    for (let i = at - 1; i >= 0 && !prev; i--) {
      prev = usable(elements[i]) ? elements[i] : undefined;
    }
    let next: HTMLElement | undefined;
    for (let i = at; i < elements.length && !next; i++) {
      next = usable(elements[i]) ? elements[i] : undefined;
    }
    return { prev, next, first: prev && elements.find(usable) };
  }

  /** The arrow or node defined on `line`. */
  function messageAt(line: number): Element | undefined {
    // A flowchart line may define several nodes: prefer a linked one.
    const items = `.seqnotes-item[data-seqnotes-line="${line}"]`;
    return root.querySelector(`${items}[data-seqnotes-target]`) ?? root.querySelector(items) ?? undefined;
  }

  function scrollToLine(line: number): void {
    scrolledLine = line;
    const message = messageAt(line);
    // Aligned again once the diagram with the arrow is drawn, unless the editor scrolled meanwhile.
    void ensureDrawn([pendingAt(line)].filter((item) => item !== undefined))?.then((drawn) => {
      if (drawn && scrolledLine === line) {
        scrollToLine(line);
      }
    });
    // Not an arrow in a folded range (of a diagram not beside its steps): the bar of the range stands for it, as below.
    if (message && isSideBySide(message) && !isHiddenByDetails(message)) {
      scrollColumnTo(message, false, scroll);
      return;
    }
    const { prev, next, first } = elementsAround(line, scrollsPage);
    if (!prev) {
      scroll.scrollTo(0);
      return;
    }
    // The first element from the top of the page, so that the margin above it is not scrolled out of view.
    const offset = scroll.top() - scroll.viewport().top;
    const top = (element: Element): number => (element === first ? 0 : element.getBoundingClientRect().top + offset);
    let y = top(prev);
    const folded = prev instanceof HTMLDetailsElement && !prev.open && line <= Number(prev.dataset.seqnotesEndLine);
    if (!folded && next && lineOf(next) > lineOf(prev)) {
      y += ((line - lineOf(prev)) / (lineOf(next) - lineOf(prev))) * (top(next) - top(prev));
    }
    scroll.scrollTo(y);
  }

  /** The line the editor scrolled to last (`scrollToLine`). */
  let scrolledLine: number | undefined;

  function isVisible(element: Element): boolean {
    const r = element.getBoundingClientRect();
    const viewport = scroll.viewport();
    const col = element.closest('.seqnotes-seq-col');
    const bounds = col && isSideBySide(col) ? col.getBoundingClientRect() : viewport;
    return r.bottom > bounds.top && r.top < bounds.bottom && r.top >= viewport.top && r.bottom <= viewport.bottom;
  }

  /** Marks the elements of the line `line` of the editor's cursor, and pins the step of its arrow unless not `pin`. */
  function markLine(line: number, reveal: boolean, pin = true): void {
    currentLine = line;
    currentElements.forEach((el) => el.classList.remove(CURRENT));
    currentElements = [];

    const message = messageAt(line);
    if (message) {
      currentElements = Array.from(root.querySelectorAll(`[data-seqnotes-line="${line}"]`));
      currentElements.forEach((el) => el.classList.add(CURRENT));
      const active = pin ? activeFor(message) : undefined;
      if (active) {
        pinned = { pair: active.pair, target: active.target };
        showActive(pinned);
      }
      if (reveal) {
        // A diagram in a folded range of the detailed design is shown.
        revealHidden(message);
        if (!isVisible(message)) {
          // At once while diagrams are drawn: a smooth scroll would not end where the arrow is once they move it.
          scrollColumnTo(message, pendingItems().length === 0, scroll);
        }
      }
      return;
    }

    // An arrow of a diagram not drawn yet: marked and shown once it is (or the line around it, if mermaid could not draw
    // it), the line around it marked until then. Its step is pinned unless another one was meanwhile.
    const drawing = ensureDrawn([pendingAt(line)].filter((item) => item !== undefined));
    const pinnedThen = pinned;
    void drawing?.then((drawn) => {
      if (drawn && currentLine === line) {
        markLine(line, reveal, pin && pinned === pinnedThen);
      }
    });
    const show = reveal && !drawing;

    // One in a folded range of the detailed design, left folded when the preview is updated, is not: its bar is marked
    // instead. The cursor moved into it opens it (below).
    const { prev } = elementsAround(line, (el) => show || !isHiddenByDetails(el));
    // Highlight the group heading or tree parent if the row at the cursor is folded away.
    const found = prev && tableRowShownAt(prev);
    if (found) {
      currentElements = [found];
      found.classList.add(CURRENT);
      if (show) {
        revealHidden(found);
      }
      if (show && !isVisible(found)) {
        scroll.reveal(found, 'center', 'smooth');
      }
    }
  }

  root.addEventListener(
    'dblclick',
    (e) => {
      if (!syncEditor) {
        return;
      }
      const lined = (e.target as Element).closest('[data-seqnotes-line], [data-seqnotes-jump], [data-line]');
      if (lined) {
        ctx.post({ type: 'revealLine', line: lineOf(lined) });
      }
    },
    { signal },
  );

  // ---------------------------------------------------------------------------
  // Wiring

  async function handle(message: ToWebview): Promise<void> {
    if (destroyed) {
      return;
    }
    switch (message.type) {
      case 'update': {
        // The document as it is shown, with no render under way: only the options of the view may have changed.
        const shown = shownContent;
        const sameContent =
          shown !== undefined &&
          shown.seq === renderSeq &&
          message.html === shown.html &&
          JSON.stringify(message.diff) === shown.diff &&
          message.uri === shown.uri &&
          !message.fragment &&
          !message.headingId &&
          message.diagramLook === shown.look &&
          isRestricted() === shown.restricted;
        // Those this update refers to, including any newly received HTML even if other references are missing.
        const { wireframes, missing } = receivedWireframes(lastWireframes, message.wireframes);
        lastWireframes = wireframes;
        splitMinWidth = message.splitMinWidth;
        syncEditor = message.syncEditor;
        tocEnabled = message.toc;
        diagramLook = message.diagramLook;
        previewTheme = message.theme;
        el.dataset.seqnotesTheme = message.theme;
        el.classList.toggle('seqnotes-limit-width', message.limitContentWidth);
        el.classList.toggle('seqnotes-sticky-table-header', message.stickyTableHeader);
        el.classList.toggle('seqnotes-table-tree-highlight', message.tableTreeHighlight);
        // All the ranges of the detailed design follow the setting when it changes.
        const detailsChanged = message.showDetails !== showDetails;
        showDetails = message.showDetails;
        ctx.setState({ ...ctx.getState(), uri: message.uri });
        if ((currentUri !== undefined && message.uri !== currentUri) || message.fragment || message.headingId) {
          pendingScroll = {
            newDocument: pendingScroll?.newDocument === true || message.uri !== currentUri,
            fragment: message.fragment,
            headingId: message.headingId,
          };
        }
        currentUri = message.uri;
        applyLayout();
        if (missing) {
          // Leave the displayed content and pending scroll in place until all the HTML is available. Cancel any
          // earlier render and prevent theme changes from re-rendering with the incomplete wireframes.
          renderSeq++;
          lastHtml = undefined;
          resetDetails ||= detailsChanged;
          ctx.post({ type: 'wireframesMissing' });
          break;
        }
        if (sameContent && isDarkTheme() === shown.dark && getComputedStyle(el).fontFamily === shown.font) {
          // The classes and the layout set above: the diagrams and wireframes are not rendered again.
          if (detailsChanged) {
            setDetailsOpen(root, showDetails);
          }
          toc.build(tocEnabled);
          break;
        }
        // Applied by the render before it scrolls, not after it: it may open the range of the heading it scrolls to.
        resetDetails ||= detailsChanged;
        await update(message.html, message.diff, lastWireframes);
        break;
      }
      case 'scrollToLine':
        scrollToLine(message.line);
        break;
      case 'markLine':
        if (shownContent?.seq === renderSeq) {
          markLine(message.line, true);
        } else {
          // Marked and revealed by the update under way (`update`).
          currentLine = message.line;
          revealLineShown = true;
        }
        break;
      case 'export':
        exportBody(message.id, message.html, message.diagramLook, message.diff).then(
          ({ body, diagramErrors, warnings }) => !destroyed && ctx.post({ type: 'exported', id: message.id, body, diagramErrors, warnings }),
          (error: unknown) => !destroyed && ctx.post({ type: 'exported', id: message.id, error: error instanceof Error ? error.message : String(error) }),
        );
        break;
    }
  }

  // VS Code switches the body class when the color theme changes.
  const themeObserver = new MutationObserver(() => {
    if (lastHtml !== undefined && isDarkTheme() !== renderedDark) {
      void update(lastHtml, lastDiff, lastWireframes);
    }
  });
  themeObserver.observe(el, { attributes: true, attributeFilter: ['class'] });

  // The desktop app shows or resizes its sidebar.
  const insetObserver = new MutationObserver(applyLayout);
  insetObserver.observe(el, { attributes: true, attributeFilter: ['data-seqnotes-inset-left'] });

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    // The renders under way are not shown.
    renderSeq++;
    if (zoom) {
      closeZoom();
    }
    listeners.abort();
    stopTrackingPresses();
    stopResize();
    themeObserver.disconnect();
    insetObserver.disconnect();
    toc.dispose();
    footnotePopup.dispose();
    codeView.dispose();
    noteJumps.clear();
    unwatchWireframes(root);
    diffBar.dispose();
    zoomOverlay.remove();
    // What it wrote on the viewer's element.
    el.classList.remove('seqnotes-wide', 'seqnotes-limit-width', 'seqnotes-sticky-table-header', 'seqnotes-table-tree-highlight');
    el.style.removeProperty('--seqnotes-split');
    el.removeAttribute(RENDERED);
  }

  function relabelDiff(label: string): void {
    if (lastDiff) {
      lastDiff = { ...lastDiff, label };
      diffBar.setLabel(label);
    }
  }

  async function drawn(): Promise<void> {
    // Also those of a content that replaces it meanwhile, e.g. drawn again with another theme by the preview itself.
    for (;;) {
      const update = latestUpdate;
      await update;
      const draw = pendingDraw;
      if (draw) {
        await draw.done;
      }
      if (destroyed || (update === latestUpdate && pendingDraw === undefined)) {
        return;
      }
    }
  }

  return { handle, drawn, destroy, relabelDiff };
}
