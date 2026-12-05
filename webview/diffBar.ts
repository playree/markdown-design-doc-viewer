/**
 * The bar of the differences from a revision (diff.ts): what the document is compared with, the number of blocks
 * changed, and buttons to go from one change to the next. In the preview, it closes the differences; in an exported
 * file (export.ts), it hides and shows them.
 */
import type { DiffView } from '../src/shared/protocol';
import { revealHidden, shownAt } from './details';
import { tabShownAt } from './diagramTabs';
import { tableRowShownAt } from './tableTree';
import type { ScrollHost } from './viewerContext';

/** Where a change is put on the screen when the bar's buttons go to it (also `scroll-margin` in preview.css). */
const FOCUS_RATIO = 0.25;
const FOCUS_MS = 1500;

/** Fills in the `{0}` of a text from the viewer's data attributes. */
export const format = (text: string | undefined, value: number): string => (text ?? '{0}').replace('{0}', String(value));

const CHEVRON_UP = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 10l4.5-4.5 4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const CHEVRON_DOWN = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 6l4.5 4.5 4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const EYE =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';
const EYE_CLOSED =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.3"/></svg>';

/** What the bar shows: the label and the numbers of a `DiffView`. */
export type DiffSummary = Pick<DiffView, 'label' | 'stats'>;

export interface DiffBar {
  /** Shows the bar for the differences rendered in the root, or hides it without. */
  show(diff: DiffSummary | undefined): void;
  /** Changes the label of what the document is compared with, keeping the rest as it is. */
  setLabel(text: string): void;
  /** Removes it. */
  dispose(): void;
}

/** Where the bar is: the viewer's element, its translated titles, and what scrolls the document. */
export interface DiffBarPlace {
  /** The viewer's element, to which it is added. */
  container: HTMLElement;
  /** The translated titles of the viewer (`data-seqnotes-diff-*` of its element). */
  titles: DOMStringMap;
  scroll: ScrollHost;
}

/**
 * What the bar's last button does: `onClose` closes the differences (the preview), `onToggle` hides or shows them
 * (an exported file), called with whether they are shown.
 */
export type DiffBarAction = { onClose: () => void } | { onToggle: (shown: boolean) => void };

/** Sets up the bar for the changes in `root`. */
export function setupDiffBar(root: HTMLElement, action: DiffBarAction, { container, titles, scroll }: DiffBarPlace): DiffBar {
  const bar = document.createElement('div');
  bar.className = 'seqnotes-diff-bar';
  bar.setAttribute('role', 'toolbar');
  bar.hidden = true;
  const label = document.createElement('span');
  label.className = 'seqnotes-diff-label';
  const counts = document.createElement('span');
  counts.className = 'seqnotes-diff-counts';
  const buttons = document.createElement('span');
  buttons.className = 'seqnotes-diff-buttons';
  const button = (content: string, title: string | undefined, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = content;
    b.title = title ?? '';
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', onClick);
    return b;
  };
  const previous = button(CHEVRON_UP, titles.seqnotesDiffPreviousTitle, () => go(-1));
  const next = button(CHEVRON_DOWN, titles.seqnotesDiffNextTitle, () => go(1));
  buttons.append(previous, next);

  let current: HTMLElement | undefined;
  /** Where the page was scrolled to by going to `current`. */
  let currentScroll: number | undefined;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;

  let changes = 0;
  /** Whether the changes are shown (always, unless hidden by the toggle button). */
  let shown = true;
  const updateButtons = (): void => {
    previous.disabled = next.disabled = changes === 0 || !shown;
  };
  if ('onClose' in action) {
    buttons.append(button('&times;', titles.seqnotesDiffCloseTitle, action.onClose));
  } else {
    const toggle = button(EYE, titles.seqnotesDiffHideTitle, () => {
      shown = !shown;
      current?.classList.remove('seqnotes-diff-focus');
      toggle.innerHTML = shown ? EYE : EYE_CLOSED;
      toggle.title = (shown ? titles.seqnotesDiffHideTitle : titles.seqnotesDiffShowTitle) ?? '';
      toggle.setAttribute('aria-label', toggle.title);
      updateButtons();
      action.onToggle(shown);
    });
    buttons.append(toggle);
  }
  bar.append(label, counts, buttons);
  // Outside the root, so the arrow / heading handlers on it do not see the clicks.
  container.append(bar);

  /**
   * The changed blocks displayed, in document order, with what shows them: themselves, or the bar of the folded range of
   * the detailed design (or the summary of a closed `<details>`) they are in, which is opened when one of them is gone to.
   * Not those of the old version of a diagram, shown with the changed one.
   */
  const targets = (): { el: HTMLElement; at: Element }[] =>
    Array.from(root.querySelectorAll<HTMLElement>('[data-seqnotes-diff]')).flatMap((el) => {
      if (el.closest('.seqnotes-diff-old-diagram')) {
        return [];
      }
      const row = tableRowShownAt(el);
      const at = shownAt(row);
      // In a closed `<details>`, check the summary's boxes. Chromium may still give the hidden target its own boxes.
      // A target in the diagram of a tab not selected is displayed when its tab is.
      const details = at.closest('details');
      const displayed = at.getClientRects().length > 0 && (at === row || !details || displayedIn(tabShownAt(row) ?? row, details));
      return displayed ? [{ el, at }] : [];
    });

  function go(direction: 1 | -1): void {
    const list = targets();
    if (list.length === 0) {
      return;
    }
    const viewport = scroll.viewport();
    const line = viewport.top + viewport.height * FOCUS_RATIO;
    const index = current ? list.findIndex(({ el }) => el === current) : -1;
    const top = ({ at }: { at: Element }): number => at.getBoundingClientRect().top;
    let found: { el: HTMLElement } | undefined;
    // From the one gone to last while the page stays where it went (which may not be at `line` near the end of the
    // page); else from what is on the screen, where those of a folded range are at its bar.
    if (index >= 0 && currentScroll !== undefined && Math.abs(scroll.top() - currentScroll) < 2) {
      found = list[(index + direction + list.length) % list.length];
    } else if (direction > 0) {
      found = list.find((t) => top(t) > line + 1) ?? list[0];
    } else {
      found = [...list].reverse().find((t) => top(t) < line - 1) ?? list[list.length - 1];
    }
    const target = found.el;
    current?.classList.remove('seqnotes-diff-focus');
    current = target;
    revealHidden(target);
    // The changed words of a row in its folded columns of the detailed design, or the text there of a row added or deleted.
    const kind = target.dataset.seqnotesDiff;
    const inColumns =
      target.querySelector('.seqnotes-cell-detail :is(.seqnotes-diff-ins, .seqnotes-diff-del)') ??
      (target.matches('tr') && (kind === 'added' || kind === 'deleted')
        ? Array.from(target.querySelectorAll('.seqnotes-cell-detail')).find((cell) => cell.textContent?.trim())
        : undefined);
    if (inColumns) {
      revealHidden(inColumns);
    }
    target.classList.add('seqnotes-diff-focus');
    scroll.reveal(target, 'start');
    currentScroll = scroll.top();
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => target.classList.remove('seqnotes-diff-focus'), FOCUS_MS);
  }

  /** true when no element from `el` up to `ancestor` is left out of the layout (display: none). */
  function displayedIn(el: Element, ancestor: Element): boolean {
    for (let node: Element | null = el; node && node !== ancestor; node = node.parentElement) {
      if (getComputedStyle(node).display === 'none') {
        return false;
      }
    }
    return true;
  }

  function setLabel(text: string): void {
    label.textContent = text;
    label.title = text;
  }

  return {
    setLabel,
    show(diff) {
      bar.hidden = !diff;
      current = undefined;
      currentScroll = undefined;
      if (!diff) {
        return;
      }
      setLabel(diff.label);
      const { added, changed, deleted } = diff.stats;
      const items: [string, number, string | undefined][] = [
        ['added', added, titles.seqnotesDiffAdded],
        ['changed', changed, titles.seqnotesDiffChanged],
        ['deleted', deleted, titles.seqnotesDiffDeleted],
      ];
      counts.replaceChildren(
        ...items
          .filter(([, count]) => count > 0)
          .map(([kind, count, text]) => {
            const span = document.createElement('span');
            span.className = 'seqnotes-diff-count';
            span.dataset.kind = kind;
            span.textContent = format(text, count);
            return span;
          }),
      );
      changes = added + changed + deleted;
      if (changes === 0) {
        counts.textContent = titles.seqnotesDiffNoChanges ?? '';
      }
      updateButtons();
    },
    dispose() {
      clearTimeout(focusTimer);
      bar.remove();
    },
  };
}
