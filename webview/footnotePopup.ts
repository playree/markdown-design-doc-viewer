/**
 * Shows the note of a footnote reference (`[^1]`) in a popup while the pointer is on it or it has the focus,
 * shared by the preview (`preview.ts`) and exported HTML (`export.ts`).
 */
import { CODE_BUTTONS } from './codeCopy';
import { elementById } from './linking';

/** Delay before showing the popup on hover, so that passing over a reference does not flash it. */
const SHOW_DELAY = 150;
/** Delay before hiding it, so that the pointer can move from the reference onto the popup. */
const HIDE_DELAY = 200;
/** Space between the reference and the popup, and between the popup and the edges of the window, in px. */
const GAP = 6;
const EDGE = 8;

const REF = '.footnote-ref a[href^="#"]';

export interface FootnotePopup {
  hide(): void;
  /** Removes it, and its listeners. */
  dispose(): void;
}

/** Where the popup is: the viewer's element, to which it is added, and its id, which differs from those of the other viewers. */
export interface FootnotePopupPlace {
  container: HTMLElement;
  id: string;
}

/**
 * Sets up the popup for the references in `root`. `handleLink` opens a link clicked in the popup
 * and returns true, or returns false to leave it to the browser.
 */
export function setupFootnotePopup(root: HTMLElement, handleLink: (href: string) => boolean, { container, id: popupId }: FootnotePopupPlace): FootnotePopup {
  const popup = document.createElement('div');
  popup.className = 'seqnotes-footnote-popup';
  popup.id = popupId;
  popup.setAttribute('role', 'tooltip');
  popup.hidden = true;
  // Outside the root, so the arrow / heading handlers on it do not see the pointer and the clicks.
  container.append(popup);
  /** Removes the listeners. */
  const listeners = new AbortController();
  const { signal } = listeners;

  let current: Element | undefined;
  let timer: number | undefined;

  const schedule = (fn: () => void, delay: number): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(fn, delay);
  };

  function hide(): void {
    window.clearTimeout(timer);
    current?.removeAttribute('aria-describedby');
    current = undefined;
    popup.hidden = true;
    popup.replaceChildren();
  }

  function show(ref: Element): void {
    window.clearTimeout(timer);
    if (ref === current) {
      return;
    }
    let id = ref.getAttribute('href')!.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // keep the raw fragment
    }
    const item = elementById(root, id);
    if (!item || !item.matches('.footnote-item')) {
      hide();
      return;
    }
    hide();
    const note = item.cloneNode(true) as Element;
    // A copy without its listeners: no zoom buttons or buttons of the code blocks, nor images that look zoomable.
    note.querySelectorAll(`.footnote-backref, .seqnotes-zoom-button, .${CODE_BUTTONS}`).forEach((el) => el.remove());
    note.querySelectorAll('.seqnotes-zoomable').forEach((image) => {
      image.classList.remove('seqnotes-zoomable');
      for (const attr of ['tabindex', 'role', 'aria-label']) {
        image.removeAttribute(attr);
      }
    });
    // The note stays in the document: no element ids twice, except inside a diagram, whose styles refer to them.
    note.querySelectorAll('[id]').forEach((el) => {
      if (!el.closest('svg')) {
        el.removeAttribute('id');
      }
    });
    popup.replaceChildren(...Array.from(note.childNodes));
    popup.hidden = false;
    current = ref;
    ref.setAttribute('aria-describedby', popup.id);
    place(ref);
  }

  /** Below the reference, or above it when it does not fit below and there is more room above. Within the window. */
  function place(ref: Element): void {
    popup.style.left = '0';
    popup.style.top = '0';
    const anchor = ref.getBoundingClientRect();
    const { width, height } = popup.getBoundingClientRect();
    const below = window.innerHeight - anchor.bottom - GAP - EDGE;
    const above = anchor.top - GAP - EDGE;
    const top = height > below && above > below ? Math.max(EDGE, anchor.top - GAP - height) : anchor.bottom + GAP;
    const left = Math.max(EDGE, Math.min(anchor.left - 16, window.innerWidth - EDGE - width));
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
  }

  root.addEventListener(
    'mouseover',
    (e) => {
      const ref = (e.target as Element).closest(REF);
      if (ref) {
        schedule(() => show(ref), ref === current ? 0 : SHOW_DELAY);
      }
    },
    { signal },
  );
  root.addEventListener(
    'mouseout',
    (e) => {
      const ref = (e.target as Element).closest(REF);
      if (ref && !ref.contains(e.relatedTarget as Node | null)) {
        schedule(hide, HIDE_DELAY);
      }
    },
    { signal },
  );
  popup.addEventListener('mouseenter', () => window.clearTimeout(timer), { signal });
  popup.addEventListener('mouseleave', () => schedule(hide, HIDE_DELAY), { signal });

  // From the keyboard only: a click focuses the reference too, and then jumps to the note.
  root.addEventListener(
    'focusin',
    (e) => {
      const ref = (e.target as Element).closest(REF);
      if (ref?.matches(':focus-visible')) {
        show(ref);
      }
    },
    { signal },
  );
  root.addEventListener(
    'focusout',
    (e) => {
      // Not when a link in the popup takes the focus on a click: it would be removed before the click.
      if ((e.target as Element).closest(REF) && !popup.contains(e.relatedTarget as Node | null)) {
        schedule(hide, HIDE_DELAY);
      }
    },
    { signal },
  );
  // The reference jumps to the note.
  root.addEventListener(
    'click',
    (e) => {
      if ((e.target as Element).closest(REF)) {
        hide();
      }
    },
    { signal },
  );

  // Also with the middle button (`auxclick`), which would open the link in a new tab of the browser.
  const onLinkClick = (e: MouseEvent): void => {
    const link = (e.target as Element).closest('a[href], area[href]');
    if (link && (e.type === 'click' || e.button === 1) && handleLink(link.getAttribute('href')!)) {
      e.preventDefault();
      hide();
    }
  };
  popup.addEventListener('click', onLinkClick, { signal });
  popup.addEventListener('auxclick', onLinkClick, { signal });
  // A copy of the note: its forms do not leave the document, as those of the preview.
  popup.addEventListener('submit', (e) => e.preventDefault(), { signal });

  // Captured, and not passed on: Escape closes only the popup, and keeps the pinned step of the preview.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && current) {
      e.stopImmediatePropagation();
      hide();
    }
  };
  document.addEventListener('keydown', onKeyDown, { capture: true, signal });
  // Captured, to see the scrolling of the diagram columns (and of an embedded viewer) too. The popup itself may scroll.
  const onScroll = (e: Event): void => {
    if (current && !popup.contains(e.target as Node)) {
      hide();
    }
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true, signal });

  window.addEventListener('resize', hide, { signal });
  // Placed again when its content changes size, e.g. an image that loads.
  const observer = new ResizeObserver(() => {
    if (current) {
      place(current);
    }
  });
  observer.observe(popup);

  return {
    hide,
    dispose() {
      hide();
      listeners.abort();
      observer.disconnect();
      popup.remove();
    },
  };
}
