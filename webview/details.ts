/**
 * The ranges of the detailed design (`<!-- detail -->`), rendered as `<details class="seqnotes-detail">` (render.ts):
 * opened or folded all at once (the setting `showDetails`), and opened when what they hide is shown.
 */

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
 * Opens the ranges of `root` as they were (`detailStates`), and the others (all of them without `states`) as `open` says.
 * Match unchanged ranges first, preferring their original marker line when they share a label and text. Then match
 * labels in document order. A renamed range can match by text without its heading, preferably at the same marker line.
 */
export function restoreDetails(root: ParentNode, states: DetailState[] | undefined, open: boolean): void {
  if (!states?.length) {
    setDetailsOpen(root, open);
    return;
  }
  const ranges = detailsOf(root).map((details) => ({ details, state: stateOf(details) }));
  const matched = new Map<HTMLDetailsElement, boolean>();
  const used = new Set<number>();
  const match = (same: (previous: DetailState, next: DetailState) => boolean): void => {
    for (const { details, state } of ranges) {
      if (!matched.has(details)) {
        const i = states.findIndex((previous, i) => !used.has(i) && same(previous, state));
        if (i >= 0) {
          used.add(i);
          matched.set(details, states[i].open);
        }
      }
    }
  };
  const sameLine = (a: DetailState, b: DetailState): boolean => b.line !== undefined && a.line === b.line;
  const unchanged = (a: DetailState, b: DetailState): boolean => a.label === b.label && a.content === b.content;
  match((a, b) => sameLine(a, b) && unchanged(a, b));
  match(unchanged);
  match((a, b) => a.label === b.label);
  match((a, b) => sameLine(a, b) && (a.content === b.content || (b.body !== undefined && a.body === b.body)));
  match((a, b) => (a.content === b.content && /\S/.test(b.content)) || (b.body !== undefined && a.body === b.body && /\S/.test(b.body)));
  for (const { details } of ranges) {
    details.open = matched.get(details) ?? open;
  }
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

/** Opens the closed `<details>` that hide `el` (`closedAround`), so that it can be scrolled to. */
export function revealHidden(el: Element): void {
  closedAround(el).forEach((details) => (details.open = true));
}

/**
 * What shows `el` on the screen: itself, or the summary of the outermost closed `<details>` that hides it (the bar of a
 * folded range of the detailed design, or one written in the document), which `revealHidden` opens.
 */
export function shownAt(el: Element): Element {
  const outer = closedAround(el).at(-1);
  return outer ? (outer.querySelector(':scope > summary') ?? outer) : el;
}
