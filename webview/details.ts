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
  open: boolean;
}

/** Generated step numbers can change between renders, like the ids in the diagrams' styles. */
const SKIPPED = '.seqnotes-step, style, script';

function contentOf(details: HTMLDetailsElement): string {
  const summary = details.querySelector(':scope > summary');
  const walker = document.createTreeWalker(details, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node instanceof Element ? (node === summary || node.matches(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT,
  });
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    text += node.nodeValue;
  }
  return text;
}

function stateOf(details: HTMLDetailsElement): DetailState {
  const label = details.querySelector(':scope > summary > .seqnotes-detail-label')?.textContent ?? '';
  return { label, content: contentOf(details), open: details.open };
}

/** Whether each range of `root` is open, to open them so again after its content is replaced (`restoreDetails`). */
export function detailStates(root: ParentNode): DetailState[] {
  return detailsOf(root).map(stateOf);
}

/**
 * Opens the ranges of `root` as they were (`detailStates`), and the others (all of them without `states`) as `open` says.
 * A range is the one before with the same bar and text, else (its text edited) the next one before with the same bar, in
 * order: a range added before one with the same bar does not take its state. A copy of a range (the same bar and text)
 * added next to it cannot be told from it, as the document is the same before or after it: the first one takes its state.
 */
export function restoreDetails(root: ParentNode, states: DetailState[] | undefined, open: boolean): void {
  const ranges = detailsOf(root).map((details) => ({ details, state: stateOf(details) }));
  const matched = new Map<HTMLDetailsElement, boolean>();
  if (states) {
    const used = new Set<number>();
    const take = (same: (state: DetailState) => boolean): boolean | undefined => {
      const i = states.findIndex((state, i) => !used.has(i) && same(state));
      if (i < 0) {
        return undefined;
      }
      used.add(i);
      return states[i].open;
    };
    for (const { details, state } of ranges) {
      const was = take((s) => s.label === state.label && s.content === state.content);
      if (was !== undefined) {
        matched.set(details, was);
      }
    }
    for (const { details, state } of ranges) {
      if (!matched.has(details)) {
        const was = take((s) => s.label === state.label);
        if (was !== undefined) {
          matched.set(details, was);
        }
      }
    }
  }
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
