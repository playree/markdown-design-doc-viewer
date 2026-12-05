/**
 * The ranges of the detailed design (`<!-- detail -->`), rendered as `<details class="seqnotes-detail">` (render.ts),
 * and the columns of the detailed design of the tables (`detail=` in src/markdown/tables.ts), shown with a button in
 * their header: opened or folded all at once (the setting `showDetails`), and opened when what they hide is shown.
 */
import { hiddenTabPanel, revealTab, tabShownAt } from './diagramTabs';
import { revealTableRow } from './tableTree';

export const DETAIL_SELECTOR = 'details.seqnotes-detail';
const DETAIL_TABLE_SELECTOR = 'table.seqnotes-detail-table';
/** Class of a table whose columns of the detailed design are shown (in preview.css). */
const DETAIL_TABLE_OPEN = 'seqnotes-detail-open';
const DETAIL_COLUMNS_TOGGLE = '.seqnotes-table-detail-toggle';
/** Fired (bubbling) on a table whose columns of the detailed design are shown or folded. */
export const DETAIL_COLUMNS_EVENT = 'seqnotes-detail-columns';

function detailsOf(root: ParentNode): HTMLDetailsElement[] {
  return Array.from(root.querySelectorAll<HTMLDetailsElement>(DETAIL_SELECTOR));
}

/** The tables with columns of the detailed design, also those of the deleted blocks of a comparison. */
function detailTablesOf(root: ParentNode): HTMLTableElement[] {
  return Array.from(root.querySelectorAll<HTMLTableElement>(DETAIL_TABLE_SELECTOR));
}

/** Makes the group headings of `table` span the columns of the detailed design (`all`), or only the other columns. */
function spanColumns(table: HTMLTableElement, all: boolean): void {
  for (const cell of Array.from(table.querySelectorAll<HTMLTableCellElement>('td[data-seqnotes-detail-columns]'))) {
    if (cell.closest('table') !== table) {
      continue;
    }
    // Rendered spanning them all.
    cell.dataset.seqnotesFullSpan ??= String(cell.colSpan);
    const full = Number(cell.dataset.seqnotesFullSpan);
    cell.colSpan = all ? full : Math.max(1, full - Number(cell.dataset.seqnotesDetailColumns));
  }
}

/** Shows or folds the columns of the detailed design of `table`: the group headings span the columns shown. */
export function setDetailColumns(table: HTMLTableElement, open: boolean): void {
  table.classList.toggle(DETAIL_TABLE_OPEN, open);
  table.querySelector(DETAIL_COLUMNS_TOGGLE)?.setAttribute('aria-pressed', String(open));
  spanColumns(table, open);
  table.dispatchEvent(new CustomEvent(DETAIL_COLUMNS_EVENT, { bubbles: true }));
}

/**
 * While printing (`printing`), the group headings of the tables of `root` span all their columns, which are printed
 * (preview.css) even when they are folded; then again only the columns shown. The tables stay folded or shown.
 */
export function spanDetailColumnsForPrint(root: ParentNode, printing: boolean): void {
  detailTablesOf(root).forEach((table) => spanColumns(table, printing || detailColumnsOpen(table)));
}

const detailColumnsOpen = (table: Element): boolean => table.classList.contains(DETAIL_TABLE_OPEN);

function tableStateOf(table: HTMLTableElement): DetailState {
  const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows));
  return {
    label: table.tHead?.textContent?.trim() ?? '',
    content: rows.filter((row) => row.dataset.seqnotesDiff !== 'deleted').map((row) => row.textContent?.trim()).join('\n'),
    line: table.dataset.line,
    open: detailColumnsOpen(table),
  };
}

/** Whether the columns of the detailed design of each table of `root` are shown, to show them so again (`restoreDetailColumns`). */
export function detailColumnStates(root: ParentNode): DetailState[] {
  return detailTablesOf(root).map(tableStateOf);
}

/** Restores the columns of the detailed design, matching table contents before falling back to the header. */
export function restoreDetailColumns(root: ParentNode, states: DetailState[] | undefined, open: boolean): void {
  const tables = detailTablesOf(root);
  const restored = states?.length ? matchDetailStates(states, tables.map(tableStateOf), open) : undefined;
  tables.forEach((table, index) => setDetailColumns(table, restored?.[index] ?? open));
}

/**
 * Shows and folds the columns of the detailed design of a table with the button in its header. Its listener is removed
 * when `signal` aborts.
 */
export function setupDetailColumns(root: HTMLElement, signal?: AbortSignal): void {
  // In the capture phase, as the buttons of webview/tableTree.ts, so that the click does not also go to the handlers of
  // the preview (e.g. a double click jumping to the editor).
  const onClick = (e: Event): void => {
    const table = (e.target as Element).closest(DETAIL_COLUMNS_TOGGLE)?.closest<HTMLTableElement>(DETAIL_TABLE_SELECTOR);
    if (table) {
      e.stopPropagation();
      if (e.type === 'click') {
        setDetailColumns(table, !detailColumnsOpen(table));
      }
    }
  };
  root.addEventListener('click', onClick, { capture: true, signal });
  root.addEventListener('dblclick', onClick, { capture: true, signal });
}

/** Whether a range was open, and what tells it from the others (`detailStates`). */
export interface DetailState {
  /** The text of its bar. */
  label: string;
  /**
   * Its text, with that of its diagrams (rendered before the content is shown, so the same for the same source), but not
   * that of their styles, which holds the ids of a render.
   */
  content: string;
  /** The text after the heading of a section range. Its heading also supplies the default label. */
  body?: string;
  /** The source line of the marker, available in previews. */
  line?: string;
  open: boolean;
}

/** Generated step numbers can change between renders, like the ids in the diagrams' styles. */
const SKIPPED = '.seqnotes-step, style, script';

function stateOf(details: HTMLDetailsElement): DetailState {
  const summary = details.querySelector(':scope > summary');
  const label = summary?.querySelector(':scope > .seqnotes-detail-label')?.textContent ?? '';
  const headingId = details.dataset.seqnotesDetailHeading;
  const heading = headingId === undefined ? null : details.querySelector(`#${CSS.escape(headingId)}`);
  const walker = document.createTreeWalker(details, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node instanceof Element ? (node === summary || node.matches(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT,
  });
  let content = '';
  let body = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    // Wrapping a linked step moves its elements but leaves the newlines between them here.
    if (node.parentNode === details && !/\S/.test(text)) {
      continue;
    }
    content += text;
    if (heading && !heading.contains(node)) {
      body += text;
    }
  }
  return { label, content, body: heading ? body : undefined, line: details.dataset.line, open: details.open };
}

/** Whether each range of `root` is open, to open them so again after its content is replaced (`restoreDetails`). */
export function detailStates(root: ParentNode): DetailState[] {
  return detailsOf(root).map(stateOf);
}

/**
 * Matches the open states of detail ranges across edits, using the default for new ranges. An unchanged body at the
 * same marker line can identify a renamed range unless its old label still has a candidate without that evidence.
 */
export function matchDetailStates(previous: DetailState[], next: DetailState[], open: boolean): boolean[] {
  const matched = new Map<number, boolean>();
  const used = new Set<number>();
  const match = (same: (a: DetailState, b: DetailState) => boolean): void => {
    for (const [index, state] of next.entries()) {
      if (!matched.has(index)) {
        const i = previous.findIndex((old, i) => !used.has(i) && same(old, state));
        if (i >= 0) {
          used.add(i);
          matched.set(index, previous[i].open);
        }
      }
    }
  };
  const sameLine = (a: DetailState, b: DetailState): boolean => b.line !== undefined && a.line === b.line;
  const sameText = (a: DetailState, b: DetailState): boolean => a.content === b.content || (b.body !== undefined && a.body === b.body);
  const unchanged = (a: DetailState, b: DetailState): boolean => a.label === b.label && a.content === b.content;
  match((a, b) => sameLine(a, b) && unchanged(a, b));
  match(unchanged);

  const previousByLine = new Map<string | undefined, DetailState>();
  for (const [index, state] of previous.entries()) {
    if (state.line !== undefined && !used.has(index)) {
      previousByLine.set(state.line, state);
    }
  }
  // A label without a same-line text match can still identify an existing range that moved or whose body changed.
  // Reserve it so an inserted range at the previous marker line cannot take its state by copying the old text.
  const reservedLabels = new Set<string>();
  for (const [index, state] of next.entries()) {
    const old = previousByLine.get(state.line);
    if (!matched.has(index) && (!old || !sameText(old, state))) {
      reservedLabels.add(state.label);
    }
  }
  match((a, b) => sameLine(a, b) && sameText(a, b) && !reservedLabels.has(a.label));
  match((a, b) => a.label === b.label);
  match((a, b) => sameLine(a, b) && sameText(a, b));
  match((a, b) => (a.content === b.content && /\S/.test(b.content)) || (b.body !== undefined && a.body === b.body && /\S/.test(b.body)));
  return next.map((_, index) => matched.get(index) ?? open);
}

/** Opens the ranges of `root` as they were (`detailStates`), using `open` for newly added ranges. */
export function restoreDetails(root: ParentNode, states: DetailState[] | undefined, open: boolean): void {
  if (!states?.length) {
    setDetailsOpen(root, open);
    return;
  }
  const ranges = detailsOf(root);
  const restored = matchDetailStates(states, ranges.map(stateOf), open);
  ranges.forEach((details, index) => (details.open = restored[index]));
}

/** Opens or folds all the ranges of `root`, and the columns of the detailed design of its tables. */
export function setDetailsOpen(root: ParentNode, open: boolean): void {
  detailsOf(root).forEach((details) => (details.open = open));
  detailTablesOf(root).forEach((table) => setDetailColumns(table, open));
}

/** true when all the ranges of `root`, and the columns of the detailed design of its tables, are open. */
export function allDetailsOpen(root: ParentNode): boolean {
  return detailsOf(root).every((details) => details.open) && detailTablesOf(root).every(detailColumnsOpen);
}

/** true when `root` has ranges of the detailed design, or tables with columns of it. */
export function hasDetails(root: ParentNode): boolean {
  return root.querySelector(DETAIL_SELECTOR) !== null || detailTablesOf(root).length > 0;
}

/** The table whose folded columns of the detailed design hide `el`. */
function foldedColumnsAround(el: Element): HTMLTableElement | undefined {
  const table = el.closest('.seqnotes-cell-detail')?.closest<HTMLTableElement>('table');
  // A table shown as a plain table shows all its columns (webview/tableTree.ts).
  return table?.matches(DETAIL_TABLE_SELECTOR) && !detailColumnsOpen(table) && !table.classList.contains('seqnotes-table-plain') ? table : undefined;
}

/**
 * The closed `<details>` (ranges of the detailed design, or those written in the document) that hide `el`, the outer
 * ones last. Told by the elements, not by the boxes: Chromium may give a box to an element in a closed one.
 */
function closedAround(el: Element): HTMLDetailsElement[] {
  const closed: HTMLDetailsElement[] = [];
  for (let child = el, details = el.parentElement?.closest('details'); details; child = details, details = details.parentElement?.closest('details')) {
    // Its summary is shown.
    const summary = details.querySelector(':scope > summary');
    if (!details.open && !(summary && summary.contains(child))) {
      closed.push(details);
    }
  }
  return closed;
}

/**
 * true when `el` is in a closed `<details>` (but not its summary), in a folded column of the detailed design, or in the
 * diagram of a tab not selected (webview/diagramTabs.ts), and so not displayed.
 */
export function isHiddenByDetails(el: Element): boolean {
  return closedAround(el).length > 0 || foldedColumnsAround(el) !== undefined || hiddenTabPanel(el) !== undefined;
}

/**
 * Opens the closed details, columns of the detailed design and table rows that hide `el`, and selects the tab of the
 * diagram it is in, so it can be scrolled to.
 */
export function revealHidden(el: Element): void {
  revealTab(el);
  closedAround(el).forEach((details) => (details.open = true));
  const table = foldedColumnsAround(el);
  if (table) {
    setDetailColumns(table, true);
  }
  revealTableRow(el);
}

/**
 * What shows `el` on the screen: itself, the summary of the outermost closed `<details>` that hides it (the bar of a
 * folded range of the detailed design, or one written in the document), the tab of the hidden diagram it is in, or the
 * row of the folded column of the detailed design it is in, which `revealHidden` opens.
 */
export function shownAt(el: Element): Element {
  // A closed `<details>` hides the tabs in it too.
  const outer = closedAround(el).at(-1);
  if (outer) {
    return outer.querySelector(':scope > summary') ?? outer;
  }
  return tabShownAt(el) ?? (foldedColumnsAround(el) && el.closest('tr')) ?? el;
}
