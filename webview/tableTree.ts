/**
 * Folding of table groups, folding and highlighting of tree rows (`group=` and `level=` in src/markdown/tables.ts),
 * and the button showing a table with options as a plain table, shared by the preview (`preview.ts`) and exported HTML
 * (`export.ts`).
 */

const TOGGLE = '.seqnotes-tree-toggle';
const FOLDED = 'seqnotes-tree-folded';
/** Class of the rows hidden under a folded row. */
const TREE_HIDDEN = 'seqnotes-tree-hidden';
const GROUP = '.seqnotes-table-group';
const GROUP_TOGGLE = '.seqnotes-table-group-toggle';
const GROUP_FOLDED = 'seqnotes-table-group-folded';
const GROUP_HIDDEN = 'seqnotes-group-hidden';
const PLAIN_TOGGLE = '.seqnotes-table-plain-toggle';
/** Class of a table shown as a plain table: all its columns, without the tree (in preview.css). */
const PLAIN = 'seqnotes-table-plain';
const CURRENT = 'seqnotes-tree-current';
const RELATED = 'seqnotes-tree-related';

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
    if (heading) {
      const folded = heading.classList.contains(GROUP_FOLDED);
      rows.forEach((row) => row.classList.toggle(GROUP_HIDDEN, folded));
    }
    let foldedDepth = Infinity;
    for (const row of treeRows(rows)) {
      const depth = depthOf(row);
      if (depth <= foldedDepth) {
        foldedDepth = Infinity;
      }
      const hidden = depth > foldedDepth;
      row.classList.toggle(TREE_HIDDEN, hidden);
      if (!hidden && row.classList.contains(FOLDED)) {
        foldedDepth = depth;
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

/** Whether `el` is in a row hidden under a folded row (shown in a plain table). */
export function isFoldedAway(el: Element): boolean {
  const row = el.closest(`.${TREE_HIDDEN}, .${GROUP_HIDDEN}`);
  return row !== null && !row.closest('table')?.classList.contains(PLAIN);
}

/** Folded ancestors, from the innermost tree row to the group heading. */
function foldedOwnersOf(el: Element): Element[] {
  const row = el.closest<HTMLTableRowElement>(`tr.${TREE_HIDDEN}, tr.${GROUP_HIDDEN}`);
  const table = row?.closest('table');
  if (!row || !table || table.classList.contains(PLAIN)) {
    return [];
  }
  const owners = row.classList.contains(TREE_HIDDEN)
    ? relatives(row).filter((other) => depthOf(other) < depthOf(row) && other.classList.contains(FOLDED))
    : [];
  if (row.classList.contains(GROUP_HIDDEN)) {
    const heading = sectionsOf(table).find(({ rows }) => rows.includes(row))?.heading;
    if (heading) {
      owners.push(heading);
    }
  }
  return owners;
}

/** The visible heading or tree parent that stands for a hidden row. */
export function tableRowShownAt(el: Element): Element {
  return foldedOwnersOf(el).at(-1) ?? el;
}

export function revealTableRow(el: Element): void {
  const owners = foldedOwnersOf(el);
  if (owners.length > 0) {
    owners.forEach((row) => setFolded(row, false));
    updateRows(owners[0].closest('table')!);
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
    const control = target.closest('a, button, input, label, select, textarea, summary, [contenteditable]');
    const row = target.closest(TOGGLE)?.closest('tr') ?? (control && !control.matches(GROUP_TOGGLE) ? null : group);
    const rowTable = row?.closest('table');
    if (!row || !rowTable) {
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

/**
 * Group headings and the rows of the trees with their keys: the table, the group and the names of the row and its ancestors.
 */
function keyedRows(root: HTMLElement): { table: Element; row: HTMLTableRowElement; key: string }[] {
  return tablesOf(root, '.seqnotes-item-table').flatMap((table, index) => {
    const occurrences = new Map<string, number>();
    return sectionsOf(table).flatMap(({ heading, rows }) => {
      if (heading?.classList.contains('seqnotes-table-group-deleted')) {
        return [];
      }
      const value = heading?.getAttribute('data-seqnotes-group') ?? '';
      const occurrence = (occurrences.get(value) ?? 0) + 1;
      const group = heading ? [value, occurrence] : null;
      if (heading) {
        occurrences.set(value, occurrence);
      }
      const keyed = heading ? [{ table, row: heading, key: JSON.stringify([index, group]) }] : [];
      const path: { depth: number; name: string }[] = [];
      for (const row of treeRows(rows)) {
        if (row.dataset.seqnotesDiff === 'deleted') {
          continue;
        }
        const depth = depthOf(row);
        while (path.length > 0 && path[path.length - 1].depth >= depth) {
          path.pop();
        }
        path.push({ depth, name: nameOf(row) });
        keyed.push({ table, row, key: JSON.stringify([index, group, ...path.map((p) => p.name)]) });
      }
      return keyed;
    });
  });
}

/** The text of the tree cell of a row, without the words deleted from it (marked by the comparison). */
function nameOf(row: Element): string {
  const cell = row.querySelector('.seqnotes-tree-cell')?.cloneNode(true) as Element | undefined;
  cell?.querySelectorAll('del').forEach((el) => el.remove());
  return cell?.textContent?.trim() ?? '';
}

/** Keys of the folded rows in `root`, to fold them again after its content is replaced (`restoreFolded`). */
export function foldedRows(root: HTMLElement): Set<string> {
  return new Set(keyedRows(root).flatMap(({ row, key }) => (row.classList.contains(foldedClass(row)) ? [key] : [])));
}

export function restoreFolded(root: HTMLElement, keys: Set<string>): void {
  if (keys.size === 0) {
    return;
  }
  const changed = new Set<Element>();
  for (const { table, row, key } of keyedRows(root)) {
    if (row.matches(`${GROUP}, .seqnotes-tree-parent`) && keys.has(key)) {
      setFolded(row, true);
      changed.add(table);
    }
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
