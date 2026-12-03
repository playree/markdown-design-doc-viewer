/**
 * Folding of table groups, folding and highlighting of tree rows (`group` and `level=` in src/markdown/tables.ts),
 * and the button showing a table with options as a plain table, shared by the preview (`preview.ts`) and exported HTML
 * (`export.ts`).
 */

const TOGGLE = '.seqnotes-tree-toggle';
const FOLDED = 'seqnotes-tree-folded';
/** Class of the rows hidden under a folded row. */
const TREE_HIDDEN = 'seqnotes-tree-hidden';
const GROUP = '.seqnotes-table-group:not([data-seqnotes-diff="deleted"])';
const GROUP_TOGGLE = '.seqnotes-table-group-toggle';
const GROUP_FOLDED = 'seqnotes-table-group-folded';
const GROUP_HIDDEN = 'seqnotes-group-hidden';
const PLAIN_TOGGLE = '.seqnotes-table-plain-toggle';
/** Class of a table shown as a plain table: all its columns, without the tree (in preview.css). */
const PLAIN = 'seqnotes-table-plain';
const CURRENT = 'seqnotes-tree-current';
const RELATED = 'seqnotes-tree-related';
/** The group or outermost tree row that stands for each hidden row during diff navigation. */
const coveredRows = new WeakMap<Element, Element>();

/** The depth of a row: 0 for a value that is not one (of raw HTML, e.g. `-1`), which would break the tree. */
const depthOf = (row: Element): number => {
  const depth = Number(row.getAttribute('data-seqnotes-depth'));
  return Number.isInteger(depth) && depth >= 0 ? depth : 0;
};

interface Section {
  heading?: HTMLTableRowElement;
  rows: HTMLTableRowElement[];
}

/** Divides the body at its group headings, including deleted rows when comparing with a revision. */
function sectionsOf(table: Element): Section[] {
  const sections: Section[] = [];
  for (const body of table.querySelectorAll<HTMLTableSectionElement>(':scope > tbody')) {
    let section: Section = { rows: [] };
    sections.push(section);
    for (const row of body.rows) {
      if (row.matches(GROUP)) {
        section = { heading: row, rows: [] };
        sections.push(section);
      } else {
        section.rows.push(row);
      }
    }
  }
  return sections;
}

const treeRows = (rows: HTMLTableRowElement[]): HTMLTableRowElement[] =>
  rows.filter((row) => row.hasAttribute('data-seqnotes-depth'));

/** Updates the two kinds of folding independently, so expanding a group preserves its tree folds. */
function updateRows(table: Element): void {
  for (const { heading, rows } of sectionsOf(table)) {
    const foldedGroup = heading?.classList.contains(GROUP_FOLDED) ? heading : undefined;
    let foldedParent: Element | undefined;
    let foldedDepth = Infinity;
    for (const row of rows) {
      row.classList.toggle(GROUP_HIDDEN, foldedGroup !== undefined);
      let treeOwner: Element | undefined;
      if (row.hasAttribute('data-seqnotes-depth')) {
        const depth = depthOf(row);
        if (depth <= foldedDepth) {
          foldedParent = undefined;
          foldedDepth = Infinity;
        }
        treeOwner = foldedParent;
        row.classList.toggle(TREE_HIDDEN, treeOwner !== undefined);
        if (!treeOwner && row.classList.contains(FOLDED)) {
          foldedParent = row;
          foldedDepth = depth;
        }
      }
      const owner = foldedGroup ?? treeOwner;
      if (owner) {
        coveredRows.set(row, owner);
      } else {
        coveredRows.delete(row);
      }
    }
  }
}

const foldedClass = (row: Element): string => row.matches(GROUP) ? GROUP_FOLDED : FOLDED;

function setFolded(row: Element, folded: boolean): void {
  row.classList.toggle(foldedClass(row), folded);
  row.querySelector(row.matches(GROUP) ? GROUP_TOGGLE : TOGGLE)?.setAttribute('aria-expanded', String(!folded));
}

/** The ancestors and descendants of a row. */
function relatives(row: HTMLTableRowElement): HTMLTableRowElement[] {
  const table = row.closest('table');
  if (!table) {
    return [];
  }
  const section = sectionsOf(table).find(({ rows }) => rows.includes(row));
  const rows = treeRows(section?.rows ?? []);
  const index = rows.indexOf(row);
  const depth = depthOf(row);
  const related: HTMLTableRowElement[] = [];
  for (let i = index + 1; i < rows.length && depthOf(rows[i]) > depth; i++) {
    related.push(rows[i]);
  }
  let above = depth;
  for (let i = index - 1; i >= 0 && above > 0; i--) {
    if (depthOf(rows[i]) < above) {
      above = depthOf(rows[i]);
      related.push(rows[i]);
    }
  }
  return related;
}

function foldedRowOf(el: Element): HTMLTableRowElement | undefined {
  const row = el.closest<HTMLTableRowElement>(`tr.${TREE_HIDDEN}, tr.${GROUP_HIDDEN}`);
  return row && !row.closest('table')?.classList.contains(PLAIN) ? row : undefined;
}

/** The visible heading or tree parent that stands for a hidden row. */
export function tableRowShownAt(el: Element): Element {
  const row = foldedRowOf(el);
  return (row && coveredRows.get(row)) ?? el;
}

/** An anchor in a group's source cell leads to its rendered heading in the formatted view. */
export function tableCellShownAt(el: Element): Element {
  const cell = el.closest('.seqnotes-cell-hidden');
  const row = cell?.closest<HTMLTableRowElement>('tr') ?? null;
  return row?.matches(GROUP) && !row.closest('table')?.classList.contains(PLAIN) ? row : el;
}

export function revealTableRow(el: Element): void {
  const row = foldedRowOf(el);
  if (!row) {
    return;
  }
  const group = coveredRows.get(row);
  if (group?.matches(GROUP)) {
    setFolded(group, false);
  }
  if (row.classList.contains(TREE_HIDDEN)) {
    for (const other of relatives(row)) {
      if (depthOf(other) < depthOf(row) && other.classList.contains(FOLDED)) {
        setFolded(other, false);
      }
    }
  }
  const table = row.closest('table');
  if (table) {
    updateRows(table);
  }
}

function setPlain(table: Element, plain: boolean): void {
  table.classList.toggle(PLAIN, plain);
  table.querySelector(PLAIN_TOGGLE)?.setAttribute('aria-pressed', String(plain));
}

/** Sets up the groups, trees and plain-view buttons in `root`. Its listeners are removed when `signal` aborts. */
export function setupTableTree(root: HTMLElement, signal?: AbortSignal): void {
  // In the capture phase, so that the click on the buttons does not also go to the handlers of the preview
  // (e.g. a double click jumping to the editor).
  const onToggle = (e: Event): void => {
    const target = e.target as Element;
    const plainToggle = target.closest(PLAIN_TOGGLE);
    const table = plainToggle?.closest('table');
    if (table) {
      e.stopPropagation();
      if (e.type === 'click') {
        setPlain(table, !table.classList.contains(PLAIN));
      }
      return;
    }
    const group = target.closest(GROUP);
    const control = target.closest('a, button, input, label, select, textarea, summary, img.seqnotes-zoomable, [contenteditable]');
    const row = target.closest(TOGGLE)?.closest('tr') ?? (control && !control.matches(GROUP_TOGGLE) ? null : group);
    const rowTable = row?.closest('table');
    if (!row || !rowTable || rowTable.classList.contains(PLAIN)) {
      return;
    }
    e.stopPropagation();
    if (e.type === 'click') {
      setFolded(row, !row.classList.contains(foldedClass(row)));
      updateRows(rowTable);
    }
  };
  root.addEventListener('click', onToggle, { capture: true, signal });
  root.addEventListener('dblclick', onToggle, { capture: true, signal });

  let current: HTMLTableRowElement | undefined;
  const clear = (): void => {
    root.querySelectorAll(`.${CURRENT}, .${RELATED}`).forEach((el) => el.classList.remove(CURRENT, RELATED));
    current = undefined;
  };
  root.addEventListener(
    'mouseover',
    (e) => {
      // Only shown with mdDesignDoc.tableTreeHighlight (the class seqnotes-table-tree-highlight of the viewer, in preview.css).
      const row = (e.target as Element).closest<HTMLTableRowElement>('.seqnotes-tree-table > tbody > tr[data-seqnotes-depth]');
      if (row === current) {
        return;
      }
      clear();
      if (row) {
        current = row;
        row.classList.add(CURRENT);
        relatives(row).forEach((el) => el.classList.add(RELATED));
      }
    },
    { signal },
  );
  root.addEventListener('mouseleave', clear, { signal });
}

/** The tables in `root` matching `selector`, among those of the document: not the deleted ones shown by the comparison. */
const tablesOf = (root: HTMLElement, selector: string): Element[] =>
  Array.from(root.querySelectorAll(selector)).filter((table) => !table.closest('[data-seqnotes-diff="deleted"]'));

/** Groups with the same value in the same table, in source order. */
function keyedSections(root: HTMLElement): Map<string, { table: Element; section: Section }[]> {
  const keyed = new Map<string, { table: Element; section: Section }[]>();
  // All the tables with options (those with a tree or groups among them), so that the index of a table stays the same
  // when a table before it gets its first group heading or loses its last one.
  tablesOf(root, '.seqnotes-item-table').forEach((table, index) => {
    for (const section of sectionsOf(table)) {
      const { heading, rows } = section;
      // Skip the empty section before a table's first group.
      if (!heading && rows.length === 0) {
        continue;
      }
      const label = heading ? sourceText(heading.querySelector('.seqnotes-table-group-label')) : null;
      const key = JSON.stringify([index, label]);
      const runs = keyed.get(key) ?? [];
      runs.push({ table, section });
      keyed.set(key, runs);
    }
  });
  return keyed;
}

const sourceRows = (section: Section): HTMLTableRowElement[] =>
  section.rows.filter((row) => row.dataset.seqnotesDiff !== 'deleted');

/** Text that remains the same when a revision comparison adds visual annotations. */
function sourceText(el: Element | null): string {
  const annotations = 'del.seqnotes-diff-del, .footnote-ref';
  if (el?.querySelector(annotations)) {
    el = el.cloneNode(true) as Element;
    el.querySelectorAll(annotations).forEach((node) => node.remove());
  }
  return el?.textContent?.trim() ?? '';
}

function rowKeys(section: Section): { row: HTMLTableRowElement; key: string }[] {
  const keyed = section.heading ? [{ row: section.heading, key: '' }] : [];
  const path: { depth: number; name: string }[] = [];
  for (const row of treeRows(sourceRows(section))) {
    const depth = depthOf(row);
    while (path.length > 0 && path[path.length - 1].depth >= depth) {
      path.pop();
    }
    path.push({ depth, name: sourceText(row.querySelector('.seqnotes-tree-cell')) });
    if (row.classList.contains('seqnotes-tree-parent')) {
      keyed.push({ row, key: JSON.stringify(path.map((p) => p.name)) });
    }
  }
  return keyed;
}

interface SectionFolds {
  keys: Set<string>;
  texts: Set<string>;
}

type TableFolds = Map<string, SectionFolds[]>;

const rowTexts = (section: Section): Set<string> => new Set(sourceRows(section).map(sourceText));

/** Remembers folded rows and enough source text to distinguish repeated runs of the same group value. */
export function foldedRows(root: HTMLElement): TableFolds {
  const state: TableFolds = new Map();
  if (root.querySelector(`.${FOLDED}, .${GROUP_FOLDED}`)) {
    for (const [key, runs] of keyedSections(root)) {
      const keys = runs.map(({ section }) =>
        new Set(rowKeys(section).flatMap(({ row, key }) => row.classList.contains(foldedClass(row)) ? [key] : [])),
      );
      if (keys.some((folded) => folded.size > 0)) {
        state.set(key, runs.map(({ section }, i) => ({ keys: keys[i], texts: rowTexts(section) })));
      }
    }
  }
  return state;
}

/** Use heading order during ordinary edits, and surviving rows when a repeat was added or removed. */
function matchRuns(sections: Section[], previous: SectionFolds[]): (SectionFolds | undefined)[] {
  if (sections.length === previous.length) {
    return previous;
  }
  const byText = new Map<string, number[]>();
  previous.forEach(({ texts }, index) => {
    for (const text of texts) {
      const indexes = byText.get(text) ?? [];
      indexes.push(index);
      byText.set(text, indexes);
    }
  });
  const used = new Set<number>();
  const sameRows = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((text) => b.has(text));
  // First the groups whose rows are unchanged, so that a group added with some of their rows does not take their state.
  const exact = sections.map((section) => {
    const texts = rowTexts(section);
    const candidates = previous.flatMap((p, i) => (!used.has(i) && sameRows(texts, p.texts) ? [i] : []));
    if (candidates.length !== 1) {
      return undefined;
    }
    used.add(candidates[0]);
    return previous[candidates[0]];
  });
  return sections.map((section, i) => {
    if (exact[i]) {
      return exact[i];
    }
    const counts = new Map<number, number>();
    for (const text of rowTexts(section)) {
      for (const i of byText.get(text) ?? []) {
        if (!used.has(i)) {
          counts.set(i, (counts.get(i) ?? 0) + 1);
        }
      }
    }
    let best = 0;
    let index: number | undefined;
    for (const [candidate, count] of counts) {
      if (count > best) {
        best = count;
        index = candidate;
      } else if (count === best) {
        index = undefined;
      }
    }
    if (index !== undefined) {
      used.add(index);
      return previous[index];
    }
    return undefined;
  });
}

export function restoreFolded(root: HTMLElement, state: TableFolds | undefined): void {
  if (!state?.size) {
    return;
  }
  const changed = new Set<Element>();
  for (const [key, runs] of keyedSections(root)) {
    const previous = state.get(key);
    if (!previous) {
      continue;
    }
    const matches = matchRuns(runs.map(({ section }) => section), previous);
    runs.forEach(({ table, section }, i) => {
      const keys = matches[i]?.keys;
      if (keys?.size) {
        for (const { row, key } of rowKeys(section)) {
          if (keys.has(key)) {
            setFolded(row, true);
            changed.add(table);
          }
        }
      }
    });
  }
  changed.forEach(updateRows);
}

/** Indexes of the tables with options in `root` shown as plain tables, to show them so again after its content is replaced (`restorePlain`). */
export function plainTables(root: HTMLElement): Set<number> {
  return new Set(tablesOf(root, '.seqnotes-item-table').flatMap((table, index) => (table.classList.contains(PLAIN) ? [index] : [])));
}

export function restorePlain(root: HTMLElement, indexes: Set<number>): void {
  if (indexes.size === 0) {
    return;
  }
  tablesOf(root, '.seqnotes-item-table').forEach((table, index) => {
    if (indexes.has(index)) {
      setPlain(table, true);
    }
  });
}
