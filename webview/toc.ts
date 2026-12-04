/**
 * The table of contents at the right edge of the page: a short line per heading (h1-h5), opened into the list on
 * hover by the CSS. Shared by the preview (`preview.ts`) and exported HTML (`export.ts`).
 */
import { TRACE_MARKS } from '../src/shared/protocol';
import { isHiddenByDetails, revealHidden } from './details';
import type { ScrollHost } from './viewerContext';

const TOC_CURRENT = 'seqnotes-toc-current';
/** A heading becomes the current one once its top is above this part of the window. */
const TOC_CURRENT_RATIO = 0.2;

export interface Toc {
  /** Lists the headings of the root again, or none when `enabled` is false. */
  build(enabled: boolean): void;
  /** Removes it, and stops following the scrolling. */
  dispose(): void;
}

/** Where the table of contents is: the viewer's element, its title, and what scrolls the document. */
export interface TocPlace {
  /** The viewer's element, to which it is added. */
  container: HTMLElement;
  title: string;
  scroll: ScrollHost;
}

/** The heading text without the `autonumber` badge added by `addStepBadge`, nor the footnote references. */
function headingText(heading: Element): string {
  const clone = heading.cloneNode(true) as Element;
  clone.querySelectorAll('.seqnotes-step, .footnote-ref, .seqnotes-diff-del').forEach((badge) => badge.remove());
  return (clone.textContent ?? '').trim();
}

/**
 * The marks of a heading whose section has an open question, an omission or a change (`TRACE_MARKS`): their names,
 * translated by the renderer, in its attributes.
 */
function traceMarks(heading: Element): { mark: string; name: string }[] {
  return TRACE_MARKS.flatMap((mark) => {
    const name = heading.getAttribute(`data-seqnotes-trace-${mark}`);
    return name === null ? [] : [{ mark, name }];
  });
}

function revealHeading(heading: Element, scroll: ScrollHost): void {
  // A heading in a closed <details> is not displayed and would not scroll.
  revealHidden(heading);
  scroll.reveal(heading, 'start');
}

/** Sets up the table of contents of the headings in `root`, empty until `build` is called. */
export function setupToc(root: HTMLElement, { container, title, scroll }: TocPlace): Toc {
  const toc = document.createElement('nav');
  toc.className = 'seqnotes-toc';
  toc.hidden = true;
  const tocTitle = document.createElement('div');
  tocTitle.className = 'seqnotes-toc-title';
  // Translated by the extension host (`shell()` in previewPanel.ts), or written in the exported page (`exportPage`).
  tocTitle.textContent = title;
  toc.setAttribute('aria-label', tocTitle.textContent);
  const tocList = document.createElement('ol');
  toc.append(tocTitle, tocList);
  // Outside the root, so the arrow / heading handlers on it do not see the clicks.
  container.append(toc);

  let tocHeadings: Element[] = [];
  /** Index of the current item in `tocHeadings`, -1 for none. */
  let tocCurrent = -1;

  function build(enabled: boolean): void {
    const entries: { heading: Element; level: number; text: string; marks: { mark: string; name: string }[] }[] = [];
    if (enabled) {
      /** The entry of the section the next h6 is in: none after a heading without text, which is not listed. */
      let owner: (typeof entries)[number] | undefined;
      // Diagram labels and headings deleted from the current revision are outside the document outline.
      for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
        if (heading.closest('svg, [data-seqnotes-diff="deleted"]')) {
          continue;
        }
        const marks = traceMarks(heading);
        const level = Number(heading.tagName[1]);
        if (level < 6) {
          const text = headingText(heading);
          owner = text ? { heading, level, text, marks } : undefined;
          if (owner) {
            entries.push(owner);
          }
        } else if (owner) {
          // An h6 is not listed: its section marks the entry it is in.
          const merged = owner.marks;
          owner.marks = TRACE_MARKS.flatMap((mark) => merged.find((m) => m.mark === mark) ?? marks.find((m) => m.mark === mark) ?? []);
        }
      }
    }
    const minLevel = Math.min(...entries.map((entry) => entry.level));
    const scrollTop = tocList.scrollTop;
    tocList.replaceChildren(
      ...entries.map(({ heading, level, text, marks }) => {
        const item = document.createElement('li');
        item.style.setProperty('--seqnotes-toc-depth', String(level - minLevel));
        const button = document.createElement('button');
        button.type = 'button';
        button.title = text;
        const label = document.createElement('span');
        label.className = 'seqnotes-toc-text';
        label.textContent = text;
        button.append(label);
        if (marks.length > 0) {
          // Beside the text, which stays the heading's own; the names are read with it.
          const badges = document.createElement('span');
          badges.className = 'seqnotes-toc-marks';
          badges.append(
            ...marks.map(({ mark, name }) => {
              const badge = document.createElement('span');
              badge.className = 'seqnotes-toc-mark';
              badge.dataset.mark = mark;
              badge.title = name;
              badge.textContent = name;
              return badge;
            }),
          );
          button.append(badges);
          item.classList.add('seqnotes-toc-marked');
          item.dataset.marks = marks.map(({ mark }) => mark).join(' ');
        }
        // Keeps mouse clicks from focusing the button: the list then closes when the mouse leaves, and keys still scroll the page.
        button.addEventListener('mousedown', (e) => e.preventDefault());
        button.addEventListener('click', () => revealHeading(heading, scroll));
        item.append(button);
        return item;
      }),
    );
    tocList.scrollTop = scrollTop;
    tocHeadings = entries.map((entry) => entry.heading);
    tocCurrent = -1;
    toc.hidden = entries.length === 0;
    updateTocCurrent();
  }

  function updateTocCurrent(): void {
    // The last headings may never reach the threshold; at the end of the page take the last one on the screen.
    // Not on a page that does not scroll: it is at the top, and everything on it is on the screen.
    const viewport = scroll.viewport();
    const top = scroll.top();
    const atEnd = top > 0 && top + viewport.height >= scroll.scrollHeight() - 1;
    const threshold = viewport.top + (atEnd ? viewport.height : viewport.height * TOC_CURRENT_RATIO);
    let current = -1;
    for (const [i, heading] of tocHeadings.entries()) {
      const r = heading.getBoundingClientRect();
      // A heading that is not displayed (e.g. in a closed <details>) has an empty rect, or should have.
      if (r.height === 0 || isHiddenByDetails(heading)) {
        continue;
      }
      if (r.top > threshold) {
        break;
      }
      current = i;
    }
    if (current === tocCurrent) {
      return;
    }
    setTocCurrent(tocCurrent, false);
    setTocCurrent(current, true);
    tocCurrent = current;
    // Not while open: the list would move under the mouse.
    if (!toc.matches(':hover')) {
      revealTocCurrent();
    }
  }

  function setTocCurrent(index: number, on: boolean): void {
    const item = tocList.children[index];
    if (!item) {
      return;
    }
    item.classList.toggle(TOC_CURRENT, on);
    // For screen readers, which do not see the highlighted line.
    const button = item.querySelector('button')!;
    if (on) {
      button.setAttribute('aria-current', 'location');
    } else {
      button.removeAttribute('aria-current');
    }
  }

  /** Scrolls the list (not the page, as scrollIntoView would) so that the current item is in it. */
  function revealTocCurrent(): void {
    const item = tocList.children[tocCurrent];
    if (!(item instanceof HTMLElement)) {
      return;
    }
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < tocList.scrollTop) {
      tocList.scrollTop = top;
    } else if (bottom > tocList.scrollTop + tocList.clientHeight) {
      tocList.scrollTop = bottom - tocList.clientHeight;
    }
  }

  // The closed and the open list are laid out differently, so bring the current item into view on switching.
  toc.addEventListener('pointerenter', revealTocCurrent);
  toc.addEventListener('pointerleave', revealTocCurrent);
  toc.addEventListener('focusin', (e) => {
    if (!toc.contains(e.relatedTarget as Node | null)) {
      revealTocCurrent();
    }
  });

  let tocFrame = 0;

  function scheduleTocCurrent(): void {
    if (!tocFrame) {
      tocFrame = requestAnimationFrame(() => {
        tocFrame = 0;
        updateTocCurrent();
      });
    }
  }

  const stopScroll = scroll.onScroll(scheduleTocCurrent);
  const stopResize = scroll.onResize(scheduleTocCurrent);
  // Headings also move without scrolling, e.g. when a <details> is toggled or an image is loaded.
  const observer = new ResizeObserver(scheduleTocCurrent);
  observer.observe(root);

  return {
    build,
    dispose() {
      stopScroll();
      stopResize();
      observer.disconnect();
      cancelAnimationFrame(tocFrame);
      toc.remove();
    },
  };
}
