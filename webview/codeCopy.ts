/**
 * The button at the top right corner of each code block that copies its code: in the preview (preview.ts) and in an
 * exported HTML file (export.ts).
 */

/** What a code block is wrapped in, with its button: in the <pre>, the button would scroll with the code. */
const WRAPPER = 'seqnotes-code';
export const COPY_BUTTON = 'seqnotes-copy-button';
const COPIED = 'seqnotes-copied';
/** How long the button shows that the code was copied, in ms. */
const COPIED_MS = 2000;

const COPY_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const COPIED_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 8.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

/**
 * Adds the button to the code blocks of `root`, once they are shown. `titles` are the translated titles of the viewer
 * (`data-seqnotes-copy-code-*`). Not to a <pre> of the raw HTML with its own style, which may lay it out in its parent
 * (`flex`, `width`), and would not in the wrapper.
 */
export function setUpCodeCopy(root: Element, titles: DOMStringMap): void {
  // Not `pre:has(> code)`, which throws in the older browsers that exported HTML may be opened in.
  const blocks = new Set(Array.from(root.querySelectorAll('pre > code'), (code) => code.parentElement!));
  for (const pre of blocks) {
    if (pre.hasAttribute('style')) {
      continue;
    }
    const wrapper = document.createElement('div');
    wrapper.className = WRAPPER;
    pre.replaceWith(wrapper);
    wrapper.append(pre, copyButton(pre, titles));
  }
}

function copyButton(pre: HTMLElement, titles: DOMStringMap): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = COPY_BUTTON;
  let timer: number | undefined;
  const show = (copied: boolean): void => {
    button.classList.toggle(COPIED, copied);
    button.innerHTML = copied ? COPIED_ICON : COPY_ICON;
    button.title = (copied ? titles.seqnotesCopyCodeDoneTitle : titles.seqnotesCopyCodeTitle) ?? '';
    button.setAttribute('aria-label', button.title);
  };
  show(false);
  button.addEventListener('click', (e) => {
    // Not a click on the row or the step the code is in.
    e.stopPropagation();
    void copyText(codeOf(pre), button).then((copied) => {
      window.clearTimeout(timer);
      show(copied);
      if (copied) {
        timer = window.setTimeout(() => show(false), COPIED_MS);
      } else {
        // To be copied with the keyboard.
        window.getSelection()?.selectAllChildren(pre);
      }
    });
  });
  // Not a jump to the source line.
  button.addEventListener('dblclick', (e) => e.stopPropagation());
  return button;
}

/** The code of a block as it is written, without its last line break, nor the words a comparison put back in it (diff.ts). */
function codeOf(pre: HTMLElement): string {
  const code = pre.cloneNode(true) as HTMLElement;
  code.querySelectorAll('del.seqnotes-diff-del').forEach((deleted) => deleted.remove());
  // The line breaks of raw HTML, such as those of a code block in a cell of a table.
  code.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (code.textContent ?? '').replace(/\n$/, '');
}

/** Copies `text` for a click on `button`. Resolves with false when the browser does not let it. */
async function copyText(text: string, button: HTMLElement): Promise<boolean> {
  try {
    // Undefined in a page that is not secure (exported HTML served with http:), for which TypeScript has no type.
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Not allowed, such as in an <iframe> without the permission: as without it.
  }
  return copyWithSelection(text, button);
}

/** Copies `text` from a text area next to `button`, selected for the time of the copy. */
function copyWithSelection(text: string, button: HTMLElement): boolean {
  const focused = document.activeElement;
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.className = 'seqnotes-copy-source';
  button.after(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    // Not copied.
  }
  area.remove();
  if (focused instanceof HTMLElement) {
    focused.focus({ preventScroll: true });
  }
  return copied;
}
