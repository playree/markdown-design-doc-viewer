/**
 * Shows the differences of the document from a revision (`renderDiff` in diffRender.ts): the words changed in each
 * changed block, and the diagram of the revision under a changed diagram. The bar to go from one change to the next is
 * in diffBar.ts.
 */
import type { DiffView } from '../src/shared/protocol';
import { diffWordLists, groupChanges, splitWords, wordSegmenter } from '../src/diff/textDiff';
import { DETAIL_CELL_CLASS, DETAIL_COLUMN_ATTR } from '../src/markdown/tables';
import { DETAIL_SELECTOR } from './details';
import { format } from './diffBar';

/** Splits the texts into words, made on first use: not when the module is imported (on a server, without a document). */
let segmenter: ReturnType<typeof wordSegmenter> | undefined;

/** The diagrams and wireframes are compared as a whole. */
const WIREFRAME = '.seqnotes-wireframe';
const AVAILABLE_WIREFRAME = `${WIREFRAME}:not(.seqnotes-wireframe-missing)`;
const DIAGRAMS = `.seqnotes-mermaid, ${WIREFRAME}`;
const CODE_BLOCK = 'pre:has(> code)';
const CODE_COLUMNS = 'pre:has(.seqnotes-cols, .seqnotes-box)';
const DIFF_CODE = 'seqnotes-diff-code';
const SKIPPED = `${DIAGRAMS}, .${DIFF_CODE}, .seqnotes-diff-old-diagram, .seqnotes-table-group-count, script, style`;
/**
 * The cells hidden by the table options (src/markdown/tables.ts), shown in a plain table, and their text merged into another
 * cell, shown otherwise. Only one of them is compared at a time, so that the words are not changed twice.
 */
const HIDDEN = '.seqnotes-cell-hidden';
const FORMATTED_COPY = '.seqnotes-cell-sub, .seqnotes-table-group-cell';
const DETAIL_CELL = `.${DETAIL_CELL_CLASS}`;
/** Beyond this many words, a changed block is only marked as a whole. */
const MAX_WORDS = 20_000;

/**
 * Marks the changes in `content` (the sanitized HTML of `renderDiff`), before its diagrams and wireframes are rendered.
 */
export function markChanges(content: HTMLElement, diff: DiffView, sanitize: (html: string) => DocumentFragment, titles: DOMStringMap): void {
  for (const block of Array.from(content.querySelectorAll<HTMLElement>('[data-seqnotes-diff="changed"][data-seqnotes-diff-old]'))) {
    const html = diff.old[Number(block.dataset.seqnotesDiffOld)];
    if (html === undefined) {
      continue;
    }
    const before = document.createElement('div');
    // A row is parsed in a table: outside of it, its cells would be dropped, with the classes of the hidden ones.
    before.append(sanitize(block.matches('tr') ? `<table>${html}</table>` : html));
    if (block.matches(DIAGRAMS)) {
      const previous = before.querySelector(`.seqnotes-mermaid, ${AVAILABLE_WIREFRAME}`);
      if (previous) {
        block.after(oldBlock(previous, titles));
      }
    } else {
      preserveCodeColumns(block, before, titles);
      const detailCells = block.querySelectorAll<HTMLTableCellElement>(`:scope > ${DETAIL_CELL}`);
      const beforeCells = Array.from(before.querySelector('tr')?.cells ?? []);
      for (const cell of detailCells) {
        // The cell of the same column in the previous row (`alignDetailCells`), which may have been moved; none in a new column.
        const previous = beforeCells.find((old) => old.getAttribute(DETAIL_COLUMN_ATTR) === String(cell.cellIndex));
        markWords(cell, previous ?? null, SKIPPED);
      }
      const skipped = detailCells.length ? `${SKIPPED}, ${DETAIL_CELL}` : SKIPPED;
      if (block.querySelector(HIDDEN)) {
        // As shown in a plain table (webview/tableTree.ts), marked in the hidden cells only: the others are marked next.
        markWords(block, before, `${skipped}, ${FORMATTED_COPY}`, HIDDEN);
      }
      markWords(block, before, `${skipped}, ${HIDDEN}`);
      addOldWireframes(block, before, titles);
    }
  }
}

/**
 * Compares code blocks laid on columns as a whole. Inserting deleted words into a box drawn with text would move its
 * borders. Keep both versions on their columns and show the previous code below the changed one, as with diagrams.
 * Match unchanged code first, including code in a changed list item, so its layout and text are preserved.
 */
function preserveCodeColumns(block: HTMLElement, before: HTMLElement, titles: DOMStringMap): void {
  const current = block.matches(CODE_BLOCK) ? [block] : Array.from(block.querySelectorAll<HTMLElement>(CODE_BLOCK));
  const previous = Array.from(before.querySelectorAll<HTMLElement>(CODE_BLOCK));
  if (![...current, ...previous].some((code) => code.matches(CODE_COLUMNS))) {
    return;
  }

  const changed = current.filter((code) => {
    const same = previous.findIndex((old) => old.textContent === code.textContent);
    if (same === -1) {
      return true;
    }
    const [old] = previous.splice(same, 1);
    if (code.matches(CODE_COLUMNS) || old.matches(CODE_COLUMNS)) {
      code.classList.add(DIFF_CODE);
      old.classList.add(DIFF_CODE);
    }
    return false;
  });

  // The remaining blocks are compared in their order within the changed block. A block that starts or stops needing
  // columns is also compared as a whole, so the text of its other version does not enter the surrounding word diff.
  changed.forEach((code, index) => {
    const old = previous[index];
    if (code.matches(CODE_COLUMNS) || old?.matches(CODE_COLUMNS)) {
      code.classList.add(DIFF_CODE);
      if (old) {
        code.after(oldBlock(withoutIds(old), titles));
      }
    }
  });
  for (const old of previous.slice(changed.length)) {
    if (old.matches(CODE_COLUMNS)) {
      block.append(oldBlock(withoutIds(old), titles));
    }
  }
}

/**
 * A code block of the revision without the ids of its elements (raw HTML in the Markdown may have some), so that the
 * links of the document still go to the elements of the current version, not to those of the previous one shown with it.
 */
function withoutIds(code: HTMLElement): HTMLElement {
  for (const element of [code, ...Array.from(code.querySelectorAll('[id]'))]) {
    element.removeAttribute('id');
  }
  return code;
}

/** Folds a diagram, wireframe or code block of the revision below the current one. */
function oldBlock(previous: Element, titles: DOMStringMap): HTMLDetailsElement {
  const details = document.createElement('details');
  details.className = 'seqnotes-diff-old-diagram';
  const summary = document.createElement('summary');
  summary.textContent = (previous.matches(WIREFRAME) ? titles.seqnotesDiffOldWireframe :
    previous.matches('pre') ? titles.seqnotesDiffOldCodeBlock : titles.seqnotesDiffOldDiagram) ?? '';
  details.append(summary, previous);
  return details;
}

/** Changes marked on a containing block, such as a list item, can have their own wireframes. */
function addOldWireframes(block: HTMLElement, before: HTMLElement, titles: DOMStringMap): void {
  const previous = Array.from(before.querySelectorAll(AVAILABLE_WIREFRAME));
  if (previous.length === 0) {
    return;
  }
  const label = (wireframe: Element): string | null => wireframe.getAttribute('aria-label');
  const source = (wireframe: Element): string | null | undefined => wireframe.querySelector('.seqnotes-wireframe-src')?.textContent;
  // Match exact copies first so that additions or moves do not shift the other wireframes.
  const changed = Array.from(block.querySelectorAll(WIREFRAME)).filter((wireframe) => {
    const same = previous.findIndex((old) => label(old) === label(wireframe) && source(old) === source(wireframe));
    if (same === -1) {
      return true;
    }
    previous.splice(same, 1);
    return false;
  });
  for (const wireframe of changed) {
    const sameLabel = previous.findIndex((old) => label(old) === label(wireframe));
    if (sameLabel !== -1) {
      const [old] = previous.splice(sameLabel, 1);
      wireframe.after(oldBlock(old, titles));
    }
  }
  for (const old of previous) {
    block.append(oldBlock(old, titles));
  }
}

function textNodes(root: Node, skipped: string): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    // The spaces between the elements are not part of the text, and an <ins> could not be put there (e.g. in a <tr>).
    if (text.data.trim() !== '' && !text.parentElement?.closest(skipped)) {
      nodes.push(text);
    }
  }
  return nodes;
}

interface Word {
  text: string;
  /** Index of its text node. */
  node: number;
  offset: number;
}

/** The words of the text nodes, each in a node: a word cut by an element (e.g. part of it in bold) is two words. */
function wordsOf(nodes: Text[]): Word[] {
  const words: Word[] = [];
  nodes.forEach((node, index) => {
    let offset = 0;
    for (const text of splitWords(node.data, (segmenter ??= wordSegmenter(document.documentElement.lang || navigator.language)))) {
      words.push({ text, node: index, offset });
      offset += text.length;
    }
  });
  return words;
}

/** An `<ins>` around the text `[at, end)` of a node, or a `<del>` with `text` at `at`. */
type Edit = { at: number; end: number; text?: undefined } | { at: number; end?: undefined; text: string };

/**
 * Marks the words added to a block with `<ins>`, and puts those removed from it back in `<del>`, comparing the texts
 * outside `skipped`. With `only`, only the texts in it are marked.
 */
function markWords(after: HTMLElement, before: HTMLElement | null, skipped: string, only?: string): void {
  const afterNodes = textNodes(after, skipped);
  const afterWords = wordsOf(afterNodes);
  const beforeWords = before ? wordsOf(textNodes(before, skipped)) : [];
  if (afterWords.length + beforeWords.length > MAX_WORDS) {
    return;
  }
  const changes = diffWordLists(
    beforeWords.map((w) => w.text),
    afterWords.map((w) => w.text),
  );
  if (!changes) {
    return;
  }
  // A deletion from a now-empty detail cell still belongs to that cell.
  if (afterNodes.length === 0 && after.matches(DETAIL_CELL)) {
    afterNodes.push(after.appendChild(document.createTextNode('')));
  }
  const edits = new Map<number, Edit[]>();
  const edit = (node: number, e: Edit): void => {
    edits.set(node, [...(edits.get(node) ?? []), e]);
  };
  let a = 0;
  let b = 0;
  for (const change of groupChanges(changes)) {
    const count = change.tokens.length;
    if (change.type === 'equal') {
      a += count;
      b += count;
    } else if (change.type === 'added') {
      // An <ins> per node of the words added.
      for (let start = a; start < a + count; ) {
        let end = start;
        while (end < a + count && afterWords[end].node === afterWords[start].node) {
          end++;
        }
        const last = afterWords[end - 1];
        if (afterWords.slice(start, end).some((w) => w.text.trim() !== '')) {
          edit(afterWords[start].node, { at: afterWords[start].offset, end: last.offset + last.text.length });
        }
        start = end;
      }
      a += count;
    } else {
      let text = '';
      for (let i = b; i < b + count; i++) {
        // The words of other elements (e.g. other cells) are apart.
        if (i > b && beforeWords[i].node !== beforeWords[i - 1].node && !/\s$/.test(text) && !/^\s/.test(beforeWords[i].text)) {
          text += ' ';
        }
        text += beforeWords[i].text;
      }
      b += count;
      // Before the word that took their place, or after the last one.
      const next = afterWords[a];
      const last = afterNodes.length - 1;
      if (text.trim() !== '' && (next || last >= 0)) {
        edit(next ? next.node : last, { at: next ? next.offset : afterNodes[last].data.length, text });
      }
    }
  }
  for (const [index, list] of edits) {
    const node = afterNodes[index];
    if (only && !node.parentElement?.closest(only)) {
      continue;
    }
    // A deletion goes before an insertion at the same place: the old words, then the new ones.
    list.sort((x, y) => x.at - y.at || (x.text === undefined ? 1 : 0) - (y.text === undefined ? 1 : 0));
    const fragment = document.createDocumentFragment();
    let pos = 0;
    for (const e of list) {
      fragment.append(node.data.slice(pos, e.at));
      if (e.text !== undefined) {
        const del = document.createElement('del');
        del.className = 'seqnotes-diff-del';
        del.textContent = e.text;
        fragment.append(del);
        pos = e.at;
      } else {
        const ins = document.createElement('ins');
        ins.className = 'seqnotes-diff-ins';
        ins.textContent = node.data.slice(e.at, e.end);
        fragment.append(ins);
        pos = e.end;
      }
    }
    fragment.append(node.data.slice(pos));
    node.replaceWith(fragment);
  }
}

const KINDS = ['added', 'changed', 'deleted'] as const;

/**
 * Puts on the bar of each range of the detailed design (`<!-- detail -->`) the numbers of the blocks added, changed and
 * deleted in it, so that a change is seen while the range is folded (preview.css shows them then). `titles` are the
 * translated titles of the viewer (`data-seqnotes-diff-*`).
 */
export function markDetailChanges(content: HTMLElement, titles: DOMStringMap): void {
  for (const details of Array.from(content.querySelectorAll<HTMLDetailsElement>(DETAIL_SELECTOR))) {
    const summary = details.querySelector(':scope > summary');
    if (!summary) {
      continue;
    }
    const counts = { added: 0, changed: 0, deleted: 0 };
    for (const block of Array.from(details.querySelectorAll('[data-seqnotes-diff]'))) {
      const kind = block.getAttribute('data-seqnotes-diff');
      if ((kind === 'added' || kind === 'changed' || kind === 'deleted') && !block.closest('.seqnotes-diff-old-diagram')) {
        counts[kind]++;
      }
    }
    const kinds = KINDS.filter((kind) => counts[kind] > 0);
    if (kinds.length === 0) {
      continue;
    }
    const marks = document.createElement('span');
    marks.className = 'seqnotes-detail-changes';
    const title = { added: titles.seqnotesDiffAdded, changed: titles.seqnotesDiffChanged, deleted: titles.seqnotesDiffDeleted };
    marks.append(
      ...kinds.map((kind) => {
        const span = document.createElement('span');
        span.className = 'seqnotes-diff-count';
        span.dataset.kind = kind;
        span.textContent = format(title[kind], counts[kind]);
        return span;
      }),
    );
    summary.append(marks);
    // The band at its left, in the color of its changes (those of a block changed when they are of several kinds).
    summary.setAttribute('data-seqnotes-detail-diff', kinds.length === 1 ? kinds[0] : 'changed');
  }
}
