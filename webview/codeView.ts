/**
 * The line numbers and the marks of the spaces and line breaks of the code blocks, each shown and hidden in all the code
 * blocks of the viewer at once with a button next to the one that copies the code (codeCopy.ts). They are drawn by
 * preview.css on elements without text, or around it: the text of the code stays as it is, to be copied, found and
 * compared.
 */
import type { CodeViewState } from '../src/shared/protocol';

/** Classes of the viewer's element while they are shown. */
const LINES_SHOWN = 'seqnotes-code-lines';
const WHITESPACE_SHOWN = 'seqnotes-code-whitespace';
/** Classes of the code blocks that have the elements for them: added when they are first shown. */
const LINES_ADDED = 'seqnotes-code-lines-added';
const WHITESPACE_ADDED = 'seqnotes-code-whitespace-added';
/** The words a comparison put back in the code (diff.ts), which are not in its lines. */
const DELETED = 'del.seqnotes-diff-del';
/** What only the previous version has in a comparison (diffRender.ts, diff.ts): its code has no line in the current one. */
const PREVIOUS = '[data-seqnotes-diff="deleted"], .seqnotes-diff-old-diagram';
/** Put numbers before fixed-width runs and before spaces, whose relative positioning would anchor the number inside the code. */
const LINE_ANCHORS = '.seqnotes-cols, .seqnotes-box, .seqnotes-code-space';

const LINES_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M7 3.5h7M7 8h7M7 12.5h7M2 2.5l1.5-.7v3.7M2 10.8c.3-1 2-1 2 .1 0 .8-2 1.5-2 2.6h2.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';
const WHITESPACE_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M12.5 13.5v-11h-6a3 3 0 0 0 0 6H9M9 2.5v11" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

export type CodePart = { kind: 'text' | 'space' | 'wide' | 'tab' | 'break'; text: string };

const PART_RE = /( )|(\u3000)|(\t)|(\r\n|\n)|[^ \u3000\t\n\r]+|\r/g;

/** Splits code into its spaces, fullwidth spaces, tabs and line breaks one by one, and the text between them. */
export function codeParts(code: string): CodePart[] {
  return Array.from(code.matchAll(PART_RE), ([text, space, wide, tab, br]) => ({
    kind: space ? 'space' : wide ? 'wide' : tab ? 'tab' : br ? 'break' : 'text',
    text,
  }));
}

/**
 * Where the lines of code start in its pieces (its text nodes, and `\n` for a `<br>`): the piece and the offset of the
 * first character of each line, its line break when it is empty. A `deleted` piece is not in the lines: a line starts
 * after it. No line starts after the last line break.
 */
export function lineStarts(pieces: readonly { text: string; deleted: boolean }[]): { piece: number; offset: number }[] {
  const starts: { piece: number; offset: number }[] = [];
  let atStart = true;
  pieces.forEach(({ text, deleted }, piece) => {
    if (deleted) {
      return;
    }
    for (let offset = 0; offset < text.length; ) {
      if (atStart) {
        starts.push({ piece, offset });
      }
      const end = text.indexOf('\n', offset);
      atStart = end >= 0;
      offset = atStart ? end + 1 : text.length;
    }
  });
  return starts;
}

/** The text nodes and the `<br>` of a code block, in order. */
function nodesOf(pre: HTMLElement): (Text | HTMLBRElement)[] {
  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const nodes: (Text | HTMLBRElement)[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text || node instanceof HTMLBRElement) {
      nodes.push(node);
    }
  }
  return nodes;
}

const isDeleted = (node: Node): boolean => node.parentElement?.closest(DELETED) != null;

function mark(kind: string, text = ''): HTMLElement {
  const span = document.createElement('span');
  span.className = `seqnotes-code-${kind}`;
  span.textContent = text;
  return span;
}

/** Puts an element with its number at the start of each line. */
function addLineNumbers(pre: HTMLElement): void {
  const nodes = nodesOf(pre);
  const starts = lineStarts(nodes.map((node) => ({ text: node instanceof Text ? node.data : '\n', deleted: isDeleted(node) })));
  const lineMark = (index: number): HTMLElement => {
    const number = mark('line');
    number.dataset.seqnotesNumber = String(index + 1);
    return number;
  };
  // Each text is replaced once with all its lines: splitting it at each of them would copy the rest of it every time.
  for (let i = 0; i < starts.length; ) {
    const { piece } = starts[i];
    const node = nodes[piece];
    const anchor = node.parentElement?.closest(LINE_ANCHORS);
    if (anchor || !(node instanceof Text)) {
      // None of these spans contains a line break.
      (anchor ?? node).before(lineMark(i));
      i++;
      continue;
    }
    const fragment = document.createDocumentFragment();
    let pos = 0;
    for (; i < starts.length && starts[i].piece === piece; i++) {
      const { offset } = starts[i];
      if (offset > pos) {
        fragment.append(node.data.slice(pos, offset));
      }
      fragment.append(lineMark(i));
      pos = offset;
    }
    fragment.append(node.data.slice(pos));
    node.replaceWith(fragment);
  }
  pre.style.setProperty('--seqnotes-line-digits', String(String(starts.length).length));
}

/** Wraps the spaces and the tabs, and puts an element before each line break but the last one, which is not copied. */
function addWhitespace(pre: HTMLElement): void {
  const nodes = nodesOf(pre);
  const last = nodes.filter((node) => !isDeleted(node)).at(-1);
  for (const node of nodes) {
    if (!(node instanceof Text)) {
      if (node !== last) {
        node.before(mark('break'));
      }
      continue;
    }
    const parts = codeParts(node.data);
    if (parts.every((part) => part.kind === 'text')) {
      continue;
    }
    const fragment = document.createDocumentFragment();
    parts.forEach(({ kind, text }, i) => {
      if (kind === 'text') {
        fragment.append(text);
      } else if (kind === 'break') {
        if (node !== last || i < parts.length - 1) {
          fragment.append(mark('break'));
        }
        fragment.append(text);
      } else {
        fragment.append(mark(kind, text));
      }
    });
    node.replaceWith(fragment);
  }
}

export interface CodeView {
  /** The buttons that show and hide them, for a code block. */
  buttons(): HTMLButtonElement[];
  /** Adds what is shown to the code blocks added to the viewer. */
  update(blocks: Iterable<HTMLElement>): void;
  /** Removes what it wrote on the viewer's element. */
  dispose(): void;
}

/**
 * The line numbers and the marks of the code blocks in the viewer `el`, shown as in `saved`; `onChange` is told of what a
 * button shows or hides, and only of that: another window may have saved the other one. `titles` are the translated titles of the viewer (`data-seqnotes-code-*`).
 */
export function createCodeView(el: HTMLElement, titles: DOMStringMap, saved?: CodeViewState, onChange?: (state: CodeViewState) => void): CodeView {
  const state: Required<CodeViewState> = { lineNumbers: saved?.lineNumbers === true, whitespace: saved?.whitespace === true };
  const toggles = [
    { key: 'lineNumbers', icon: LINES_ICON, title: titles.seqnotesCodeLineNumbersTitle, shown: LINES_SHOWN, added: LINES_ADDED, add: addLineNumbers },
    { key: 'whitespace', icon: WHITESPACE_ICON, title: titles.seqnotesCodeWhitespaceTitle, shown: WHITESPACE_SHOWN, added: WHITESPACE_ADDED, add: addWhitespace },
  ] as const;
  /** The code blocks of the content shown, and their buttons. */
  let blocks: HTMLElement[] = [];
  let buttons: { key: keyof CodeViewState; button: HTMLButtonElement }[] = [];
  /** Those made since the last update. */
  let newButtons: typeof buttons = [];

  function show(): void {
    for (const { key, shown, added, add } of toggles) {
      if (state[key]) {
        for (const pre of blocks) {
          if (!pre.classList.contains(added) && !(key === 'lineNumbers' && pre.closest(PREVIOUS))) {
            pre.classList.add(added);
            add(pre);
          }
        }
      }
      el.classList.toggle(shown, state[key]);
    }
    for (const { key, button } of buttons) {
      button.setAttribute('aria-pressed', String(state[key]));
    }
  }

  return {
    buttons: () =>
      toggles.map(({ key, icon, title = '' }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'seqnotes-code-toggle';
        button.innerHTML = icon;
        button.title = title;
        button.setAttribute('aria-label', title);
        button.addEventListener('click', (e) => {
          // Not a click on the row or the step the code is in.
          e.stopPropagation();
          state[key] = !state[key];
          show();
          onChange?.({ [key]: state[key] });
        });
        newButtons.push({ key, button });
        return button;
      }),
    update(added) {
      // Those of the content replaced are not kept. The new ones are even if the viewer is not in the page yet.
      blocks = [...blocks.filter((pre) => pre.isConnected), ...added];
      buttons = [...buttons.filter(({ button }) => button.isConnected), ...newButtons];
      newButtons = [];
      show();
    },
    dispose() {
      blocks = [];
      buttons = [];
      newButtons = [];
      el.classList.remove(LINES_SHOWN, WHITESPACE_SHOWN);
    },
  };
}
