/**
 * The ranges of the detailed design (`<!-- detail -->`), rendered as `<details class="seqnotes-detail">` (render.ts):
 * opened or folded all at once (the setting `showDetails`), and opened when what they hide is shown.
 */

export const DETAIL_SELECTOR = 'details.seqnotes-detail';

function detailsOf(root: ParentNode): HTMLDetailsElement[] {
  return Array.from(root.querySelectorAll<HTMLDetailsElement>(DETAIL_SELECTOR));
}

/**
 * The ranges of `root` with a key that stays the same while the document is edited around them: the text of their bar,
 * and how many ranges before them have the same.
 */
function keyedDetails(root: ParentNode): { details: HTMLDetailsElement; key: string }[] {
  const seen = new Map<string, number>();
  return detailsOf(root).map((details) => {
    const label = details.querySelector(':scope > summary > .seqnotes-detail-label')?.textContent ?? '';
    const n = seen.get(label) ?? 0;
    seen.set(label, n + 1);
    return { details, key: `${n}:${label}` };
  });
}

/** Whether each range of `root` is open, to open them so again after its content is replaced (`restoreDetails`). */
export function detailStates(root: ParentNode): Map<string, boolean> {
  return new Map(keyedDetails(root).map(({ details, key }) => [key, details.open]));
}

/** Opens the ranges of `root` as they were (`detailStates`), and the others (all of them without `states`) as `open` says. */
export function restoreDetails(root: ParentNode, states: Map<string, boolean> | undefined, open: boolean): void {
  for (const { details, key } of keyedDetails(root)) {
    details.open = states?.get(key) ?? open;
  }
}

/** Opens or folds all the ranges of `root`. */
export function setDetailsOpen(root: ParentNode, open: boolean): void {
  restoreDetails(root, undefined, open);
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
