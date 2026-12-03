import { describe, expect, it } from 'vitest';
import { renderDiff } from '../src/diff/diffRender';
import { collectIssues } from '../src/authoring/issues';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { parseTableOptions, rowDepths, treeGuides } from '../src/markdown/tables';

const md = createMarkdown();
const doc = (...lines: string[]): string => lines.join('\n');
const render = (...lines: string[]): string => renderDocument(md, doc(...lines), { forExport: true });

/** The cells of each row, as their inner HTML. */
const cells = (html: string): string[][] =>
  Array.from(html.matchAll(/<tr[^>]*>([^]*?)<\/tr>/g), (row) => Array.from(row[1].matchAll(/<t[hd][^>]*>([^]*?)<\/t[hd]>/g), (cell) => cell[1]));

/** The button showing a table with options as a plain table. */
const PLAIN_TOGGLE = /<button type="button" class="seqnotes-table-plain-toggle" aria-pressed="false" aria-label="([^"]*)" title="\1"><svg [^]*?<\/svg><\/button>/g;
const withoutToggle = (html: string): string => html.replace(PLAIN_TOGGLE, '');

const guidesOf = (html: string): string[] =>
  Array.from(html.matchAll(/<span class="seqnotes-tree-guides" aria-hidden="true">([^]*?)<\/span>(?=<button|<span class="seqnotes-cell|[^<])/g), (m) =>
    Array.from(m[1].matchAll(/seqnotes-tree-(\w+)/g), (g) => g[1]).join(' '),
  );

describe('parseTableOptions', () => {
  it('reads keys and comma separated values, quoted or not', () => {
    expect(parseTableOptions(' level=階層 merge=項目名, 物理名 merge="桁 最小","桁 最大" ')).toEqual([
      { key: 'level', values: ['階層'] },
      { key: 'merge', values: ['項目名', '物理名'] },
      { key: 'merge', values: ['桁 最小', '桁 最大'] },
    ]);
  });

  it('keeps a word without a value as an option without values', () => {
    expect(parseTableOptions('tree level=')).toEqual([
      { key: 'tree', values: [] },
      { key: 'level', values: [] },
    ]);
  });
});

describe('rowDepths and treeGuides', () => {
  it('takes the lowest level as the top, and a row deeper than a child as a child', () => {
    expect(rowDepths([2, 3, 5, 3, undefined, 4])).toEqual([0, 1, 2, 1, 0, 1]);
    // The rows after a skipped level are compared with the levels of the rows above, not their depths.
    expect(rowDepths([1, 3, 4, 3, 2])).toEqual([0, 1, 2, 1, 1]);
  });

  it('draws the lines of the levels above and the row itself', () => {
    const { guides, parent } = treeGuides([0, 1, 2, 1, 2, 0, 1]);
    expect(guides).toEqual([[], ['tee'], ['pipe', 'elbow'], ['elbow'], ['blank', 'elbow'], [], ['elbow']]);
    expect(parent).toEqual([true, true, false, true, false, true, false]);
  });
});

describe('table options', () => {
  const table = (options: string): string[] => [
    `<!-- table: ${options} -->`,
    '| No | 階層 | 項目名 | 物理名 | 説明 |',
    '|---|---|---|:-:|---|',
    '| 11 | 1 | リクエスト | `requestParameter` | 親 |',
    '| 12 | 2 | ID | `xxId` | 子 |',
    '| 13 | 1 | 情報 |  | 親 |',
  ];

  it('leaves a table without options as it is', () => {
    const source = table('merge=項目名,物理名').slice(1);
    expect(render(...source)).not.toContain('seqnotes-');
  });

  it('shows the merged columns in the cell of the first one, and hides the others', () => {
    const html = render(...table('merge=項目名,物理名'));
    expect(cells(withoutToggle(html))).toEqual([
      ['No', '階層', '<span class="seqnotes-cell-main">項目名</span><span class="seqnotes-cell-sub">物理名</span>', '物理名', '説明'],
      ['11', '1', '<span class="seqnotes-cell-main">リクエスト</span><span class="seqnotes-cell-sub"><code>requestParameter</code></span>', '<code>requestParameter</code>', '親'],
      ['12', '2', '<span class="seqnotes-cell-main">ID</span><span class="seqnotes-cell-sub"><code>xxId</code></span>', '<code>xxId</code>', '子'],
      // An empty cell adds no line.
      ['13', '1', '<span class="seqnotes-cell-main">情報</span>', '', '親'],
    ]);
    // Kept to show the table as it is.
    expect(html.match(/<t[hd] style="text-align:center" class="seqnotes-cell-hidden">/g)).toHaveLength(4);
    expect(html).toContain('<table class="seqnotes-item-table">');
    expect(html).not.toContain('seqnotes-tree');
  });

  it('adds the button showing the table as it is to the last header cell shown', () => {
    expect(render(...table('merge=項目名,物理名')).match(PLAIN_TOGGLE)).toHaveLength(1);
    expect(render(...table('merge=項目名,物理名'))).toContain('<th class="seqnotes-table-plain-cell">説明<button ');
    // Not to the hidden level when it is the last column.
    const html = render('<!-- table: level=L -->', '| Name | L |', '|---|---|', '| a | 1 |', '| b | 2 |');
    expect(html).toContain('<th class="seqnotes-tree-head seqnotes-table-plain-cell">Name<button ');
    // Nor to a table whose options are not applied.
    expect(render('<!-- table: merge=a,x -->', '| a | b |', '|---|---|', '| 1 | 2 |')).not.toContain('seqnotes-');
  });

  it('shows the rows as a tree in the column right of the level, which is hidden', () => {
    const html = render(...table('level=階層 merge=項目名,物理名'));
    expect(html).toContain('<table class="seqnotes-tree-table seqnotes-item-table">');
    expect(cells(html).map((row) => row.length)).toEqual([5, 5, 5, 5]);
    expect(html.match(/<t[hd] class="seqnotes-cell-hidden">/g)).toHaveLength(4);
    expect(html).toContain('<th class="seqnotes-tree-head"><span class="seqnotes-cell-main">項目名</span>');
    expect(html).toContain('<tr data-seqnotes-depth="0" class="seqnotes-tree-parent">');
    expect(html).toContain('<tr data-seqnotes-depth="1">');
    expect(html).toContain('<td class="seqnotes-tree-cell" style="--seqnotes-depth:1">');
    expect(guidesOf(html)).toEqual(['stem', 'elbow', '']);
    expect(html.match(/<button type="button" class="seqnotes-tree-toggle" aria-expanded="true" aria-label="Child rows" title="Child rows"><\/button>/g)).toHaveLength(1);
  });

  it('draws the tree in the column left of the level when it is the last one', () => {
    const html = render('<!-- table: level=L -->', '| Name | L |', '|---|---|', '| a | 1 |', '| b | 2 |');
    expect(cells(html).map((row) => row.length)).toEqual([2, 2, 2]);
    expect(html).toContain('<th class="seqnotes-cell-hidden">L</th>');
    expect(guidesOf(html)).toEqual(['stem', 'elbow']);
  });

  it('keeps the alignment of a tree cell, and accepts full-width digits', () => {
    const html = render('<!-- table: level=L -->', '| L | Name |', '|---|:-:|', '| １ | a |', '| ２ | b |');
    expect(html).toContain('<td style="text-align:center;--seqnotes-depth:1" class="seqnotes-tree-cell">');
  });

  it('applies the options written right before the table without a blank line', () => {
    const html = render('<!-- table: merge=a,b -->', '| a | b |', '|---|---|', '| 1 | 2 |');
    expect(cells(html)[1]).toEqual(['<span class="seqnotes-cell-main">1</span><span class="seqnotes-cell-sub">2</span>', '2']);
  });

  it('warns of the options it cannot apply, at their lines', () => {
    const source = doc(
      '<!-- table: level=Lv merge=a,x merge=a tree -->',
      '| a | b | Lv |',
      '|---|---|---|',
      '| 1 | 2 | 1 |',
      '| 3 | 4 | two |',
      '',
      '<!-- table: merge=a,b -->',
      '',
      'Not a table.',
    );
    const messages = [
      'No column "x" in the table.',
      'Write two or more columns to merge: "merge=<column>,<column>".',
      'Unknown table option "tree". Write "level=<column>", "merge=<column>,<column>", "group=<column>" or "item=<column>".',
    ];
    expect(collectIssues(md, source)).toEqual([
      ...messages.map((message) => ({ line: 0, message, severity: 'warning' })),
      { line: 4, message: 'The level "two" is not an integer.', severity: 'warning' },
      { line: 6, message: 'The table options are not followed by a table.', severity: 'warning' },
    ]);
    expect(renderDocument(md, source)).toContain('⚠ Line 5: The level &quot;two&quot; is not an integer.');
  });

  it('warns of a column or a level given twice', () => {
    const issues = collectIssues(md, doc('<!-- table: level=a merge=a,b level=b -->', '| a | b |', '|---|---|', '| 1 | 2 |'));
    expect(issues.map((issue) => issue.message)).toEqual(['Column "a" is given twice in the table options.', 'Write "level=" only once in the table options.']);
  });

  it('names a column by the source of its header or by its text', () => {
    const html = render('<!-- table: merge=Item,"`Physical name`" -->', '| **Item** | `Physical name` |', '|---|---|', '| a | b |');
    expect(cells(html)[1]).toEqual(['<span class="seqnotes-cell-main">a</span><span class="seqnotes-cell-sub">b</span>', 'b']);
  });

  it('translates the warnings and the label of the button', () => {
    const t = (message: string): string => `[${message}]`;
    expect(collectIssues(md, doc('<!-- table: merge=a,b -->'), t)[0].message).toBe('[The table options are not followed by a table.]');
    const html = renderDocument(md, doc(...table('level=階層')), { t });
    expect(html).toContain('aria-label="[Child rows]"');
    expect(html).toContain('aria-label="[Show as a plain table]"');
  });

  it('builds the tree of the rows compared with a revision', () => {
    const before = doc(...table('level=階層 merge=項目名,物理名'));
    const after = doc(...table('level=階層 merge=項目名,物理名').filter((line) => !line.startsWith('| 12 ')), '| 14 | 2 | 追加 | `added` | 子 |');
    const { html } = renderDiff(md, before, after);
    // The deleted row keeps its depth and its line, and the added row is a child of the row above it.
    expect(html).toMatch(/<tr data-seqnotes-depth="1" data-seqnotes-diff="deleted">\n<td>12<\/td>\n<td class="seqnotes-cell-hidden">2<\/td>\n<td class="seqnotes-tree-cell"/);
    expect(html).toMatch(/<tr data-seqnotes-depth="1" data-line="\d+" data-seqnotes-diff="added">\n<td>14<\/td>/);
    expect(html).not.toContain('<td>1</td>');
  });
});

describe('group=', () => {
  const table = (...rows: string[]): string => doc('<!-- table: group=Screen -->', '| Screen | Item |', '|---|---|', ...rows);

  it('groups consecutive values in order without adding source lines', () => {
    const html = renderDocument(md, table('| **Order** | Name |', '| **Order** | Total |', '| | Note |', '| **Order** | Status |'));
    expect(html).toContain('class="seqnotes-item-table seqnotes-group-table"');
    expect(html.match(/<tr class="seqnotes-table-group" data-seqnotes-group="[^"]*">/g)).toEqual([
      '<tr class="seqnotes-table-group" data-seqnotes-group="**Order**">',
      '<tr class="seqnotes-table-group" data-seqnotes-group="">',
      '<tr class="seqnotes-table-group" data-seqnotes-group="**Order**">',
    ]);
    expect(html.match(/<td colspan="1" class="seqnotes-table-group-cell">/g)).toHaveLength(3);
    expect(html.match(/seqnotes-table-group-count">\d/g)).toEqual(['seqnotes-table-group-count">2', 'seqnotes-table-group-count">1', 'seqnotes-table-group-count">1']);
    expect(html.match(/<t[hd] class="seqnotes-cell-hidden">/g)).toHaveLength(5);
    expect(html.match(PLAIN_TOGGLE)).toHaveLength(1);
    expect(html).toMatch(/<strong>Order<\/strong><span class="seqnotes-table-group-count">2<\/span>[^]*?<tr data-line="3">/);
    expect(html).toContain('aria-expanded="true" aria-label="Rows of the group"');
  });

  it('keeps the plain-table button even if the group is the only column', () => {
    const html = render('<!-- table: group=Screen -->', '| Screen |', '|---|', '| Order |');
    expect(html).toContain('<th class="seqnotes-cell-hidden seqnotes-table-plain-cell seqnotes-group-only-head"><span class="seqnotes-group-only-label">Screen</span>');
    expect(html.match(PLAIN_TOGGLE)).toHaveLength(1);
    expect(html).toContain('<td colspan="1"');
  });

  it('resolves the original image path in the group heading and source cell', () => {
    const html = renderDocument(md, table('| ![Order](order.png) | Name |'), { resolveResource: (path) => `preview/${path}` });
    expect(html.match(/src="preview\/order\.png"/g)).toHaveLength(2);
  });

  it('keeps anchor IDs on the source cell when copying the formatted group name', () => {
    const html = renderDocument(md, table('| <span id="checkout" title="Checkout">Order</span> | Name |'));
    expect(html.match(/id="checkout"/g)).toHaveLength(1);
    expect(html).toMatch(/seqnotes-table-group-cell">[^]*?<span\s+title="Checkout">Order<\/span>/);
  });

  it('lays out each tree independently and draws it in the merged column beside the hidden group column', () => {
    const html = render(
      '<!-- table: group=Screen level=L merge=Item,Name -->',
      '| L | Screen | Item | Name | Required |',
      '|---|---|---|---|---|',
      '| 1 | Order | Address | address | Yes |',
      '| 2 | Order | Street | street | Yes |',
      '| 2 | Payment | Card | card | Yes |',
      '| 3 | Payment | Number | number | Yes |',
    );
    expect(guidesOf(html)).toEqual(['stem', 'elbow', 'stem', 'elbow']);
    expect(html.match(/data-seqnotes-depth="\d"/g)).toEqual([
      'data-seqnotes-depth="0"', 'data-seqnotes-depth="1"', 'data-seqnotes-depth="0"', 'data-seqnotes-depth="1"',
    ]);
    expect(html.match(/<td colspan="2" class="seqnotes-table-group-cell">/g)).toHaveLength(2);
    expect(html).toContain('<th class="seqnotes-tree-head"><span class="seqnotes-cell-main">Item</span><span class="seqnotes-cell-sub">Name</span>');
  });

  it('draws the tree to the left if the group and level occupy the final columns', () => {
    const html = render('<!-- table: group=Screen level=L -->', '| Item | Screen | L |', '|---|---|---|', '| Order | A | 1 |', '| Total | A | 2 |');
    expect(html).toContain('<th class="seqnotes-tree-head seqnotes-table-plain-cell">Item');
    expect(guidesOf(html)).toEqual(['stem', 'elbow']);
  });

  it.each([
    ['group=Missing', 'No column "Missing" in the table.'],
    ['group=Screen level=Screen', 'Column "Screen" is given twice in the table options.'],
    ['merge=Item,Screen group=Screen', 'Column "Screen" is given twice in the table options.'],
    ['group=Screen item=Screen', 'Column "Screen" is given twice in the table options.'],
    ['group=Screen group=Item', 'Write "group=" only once in the table options.'],
    ['group=', 'Write one column for the groups: "group=<column>".'],
    ['group=Screen,Item', 'Write one column for the groups: "group=<column>".'],
  ])('warns about %s', (option, message) => {
    const source = doc(`<!-- table: ${option} -->`, '| Screen | Item |', '|---|---|', '| 1 | Total |');
    expect(collectIssues(md, source)).toEqual([{ line: 0, message, severity: 'warning' }]);
    expect(renderDocument(md, source)).toContain('⚠ Line 1:');
  });

  it('keeps the last deleted row of a surviving group before the next group heading', () => {
    const before = table('| Order | Name |', '| Order | Total |', '| Payment | Status |');
    const after = table('| Order | Name |', '| Payment | Status |', '| Payment | Error |');
    const { html, stats } = renderDiff(md, before, after);
    expect(stats).toEqual({ added: 1, changed: 0, deleted: 1 });
    expect(html.match(/class="seqnotes-table-group"/g)).toHaveLength(2);
    expect(html).toMatch(/data-seqnotes-group="Order"[^]*?data-seqnotes-diff="deleted">\s*<td class="seqnotes-cell-hidden">Order<\/td>\s*<td>Total<\/td>[^]*?data-seqnotes-group="Payment"/);
    expect(html).toMatch(/data-seqnotes-group="Payment"[^]*?seqnotes-table-group-count">2<[^]*?data-seqnotes-diff="added"/);
  });

  it('records the old and new group values on a changed row that moves groups', () => {
    const { html, stats } = renderDiff(md, table('| Order | Total price |'), table('| Payment | Total price |'));
    expect(stats).toEqual({ added: 0, changed: 1, deleted: 0 });
    expect(html).toMatch(/data-seqnotes-diff="changed"[^>]*data-seqnotes-group-from="Order" data-seqnotes-group-to="Payment"/);
  });

  it('shows a deleted group with its own heading before the next group', () => {
    const before = table('| Order | Name |', '| Payment | Status |', '| Payment | Error |', '| Review | Rating |');
    const after = table('| Order | Name |', '| Review | Rating |');
    const { html, stats } = renderDiff(md, before, after);
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 2 });
    expect(html).toMatch(/seqnotes-table-group-deleted" data-seqnotes-group="Payment"[^]*?seqnotes-table-group-count">2<[^]*?data-seqnotes-diff="deleted"[^]*?data-seqnotes-diff="deleted"[^]*?data-seqnotes-group="Review"/);
  });

  it('keeps deleted group headings and rows in the table body when all rows are deleted', () => {
    const before = table('| Order | Name |');
    const { html, stats } = renderDiff(md, before, table());
    expect(stats.deleted).toBe(1);
    expect(html).toMatch(/<\/thead>\s*<tbody>\s*<tr class="seqnotes-table-group seqnotes-table-group-deleted"[^]*?data-seqnotes-diff="deleted"[^]*?<\/tbody>/);
  });

  it('keeps a deleted run separate from a surviving run of the same value', () => {
    const before = table('| Order | Name |', '| Payment | Status |', '| Order | Total |');
    const { html } = renderDiff(md, before, table('| Order | Total |'));
    expect(html).toMatch(/seqnotes-table-group-deleted" data-seqnotes-group="Order"[^]*?<td>Name<\/td>[^]*?seqnotes-table-group-deleted" data-seqnotes-group="Payment"/);
    expect(html).toMatch(/class="seqnotes-table-group" data-seqnotes-group="Order"[^]*?<td>Total<\/td>/);
  });

  it('groups deleted rows when grouping is turned on in the new revision', () => {
    const before = table('| Order | Name |', '| Payment | Total |').split('\n').slice(1).join('\n');
    const { html } = renderDiff(md, before, table('| Payment | Total |'));
    expect(html).toMatch(/seqnotes-table-group-deleted" data-seqnotes-group="Order"[^]*?<td class="seqnotes-cell-hidden">Order<\/td>\s*<td>Name<\/td>/);
  });

  it('shows the former group cell of a deleted row when grouping is turned off', () => {
    const before = table('| Order | Name |', '| Payment | Total |');
    const after = table('| Payment | Total |').split('\n').slice(1).join('\n');
    const { html } = renderDiff(md, before, after);
    expect(html).not.toContain('seqnotes-table-group');
    expect(html).toMatch(/data-seqnotes-diff="deleted">\s*<td>Order<\/td>\s*<td>Name<\/td>/);
  });

  it('finds the grouping column in the old revision by its header when columns move', () => {
    const before = doc('| Item | Screen |', '|---|---|', '| Name | Order |');
    const { html } = renderDiff(md, before, table());
    expect(html).toMatch(/seqnotes-table-group-deleted" data-seqnotes-group="Order"[^]*?<td>Name<\/td>\s*<td class="seqnotes-cell-hidden">Order<\/td>/);
  });
});
