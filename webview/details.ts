/**
 * The ranges of the detailed design (`<!-- detail -->`), rendered as `<details class="seqnotes-detail">` (render.ts):
 * opened or folded all at once (the setting `showDetails`), and opened when what they hide is shown.
 */
import { revealTableRow } from './tableTree';

export const DETAIL_SELECTOR = 'details.seqnotes-detail';

function detailsOf(root: ParentNode): HTMLDetailsElement[] {
  return Array.from(root.querySelectorAll<HTMLDetailsElement>(DETAIL_SELECTOR));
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

/** Opens or folds all the ranges of `root`. */
export function setDetailsOpen(root: ParentNode, open: boolean): void {
  detailsOf(root).forEach((details) => (details.open = open));
}

/** true when `root` has ranges of the detailed design. */
export function hasDetails(root: ParentNode): boolean {
  return root.querySelector(DETAIL_SELECTOR) !== null;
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

/** true when `el` is in a closed `<details>` (but not its summary), and so not displayed. */
export function isHiddenByDetails(el: Element): boolean {
  return closedAround(el).length > 0;
}

/** Opens the closed details and table rows that hide `el`, so it can be scrolled to. */
export function revealHidden(el: Element): void {
  closedAround(el).forEach((details) => (details.open = true));
  revealTableRow(el);
}

/**
 * What shows `el` on the screen: itself, or the summary of the outermost closed `<details>` that hides it (the bar of a
 * folded range of the detailed design, or one written in the document), which `revealHidden` opens.
 */
export function shownAt(el: Element): Element {
  const outer = closedAround(el).at(-1);
  return outer ? (outer.querySelector(':scope > summary') ?? outer) : el;
}
