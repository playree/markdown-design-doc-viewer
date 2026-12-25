import { describe, expect, it } from 'vitest';
import { renderDiff } from '../src/diff/diffRender';
import { collectIssues } from '../src/authoring/issues';
import { translator } from '../embed/translator';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { itemRows, MAX_TREE_LEVELS, parseTableOptions, rowDepths, treeGuides } from '../src/markdown/tables';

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
      { key: 'level', values: ['階層'], assigned: true },
      { key: 'merge', values: ['項目名', '物理名'], assigned: true },
      { key: 'merge', values: ['桁 最小', '桁 最大'], assigned: true },
    ]);
  });

  it('keeps a word without a value as an option without values', () => {
    expect(parseTableOptions('tree level=')).toEqual([
      { key: 'tree', values: [] },
      { key: 'level', values: [], assigned: true },
    ]);
  });
});

describe('rowDepths and treeGuides', () => {
  it('takes the lowest level as the top, and a row deeper than a child as a child', () => {
    expect(rowDepths([2, 3, 5, 3, undefined, 4])).toEqual([0, 1, 2, 1, 0, 1]);
    // The rows after a skipped level are compared with the levels of the rows above, not their depths.
    expect(rowDepths([1, 3, 4, 3, 2])).toEqual([0, 1, 2, 1, 1]);
    expect(rowDepths([undefined, undefined])).toEqual([0, 0]);
    // A level of hundreds of digits is the lowest one when it is the only one.
    expect(rowDepths([undefined, Number('9'.repeat(309))])).toEqual([0, 0]);
  });

  it('reads any number of rows', () => {
    expect(rowDepths(Array.from({ length: 300_000 }, () => 2)).every((depth) => depth === 0)).toBe(true);
  });

  it('draws the lines of the levels above and the row itself', () => {
    const { guides, parent } = treeGuides([0, 1, 2, 1, 2, 0, 1]);
    expect(guides).toEqual([[], ['tee'], ['pipe', 'elbow'], ['elbow'], ['blank', 'elbow'], [], ['elbow']]);
    expect(parent).toEqual([true, true, false, true, false, true, false]);
  });
});

describe('the limit of the levels of a tree', () => {
  const treeOf = (levels: (number | string)[], options = 'level=L'): string => doc(`<!-- table: ${options} -->`, '| L | N |', '|---|---|', ...levels.map((level) => `| ${level} | x |`));
  const deeper = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);
  const depths = (source: string): number[] => Array.from(renderDocument(md, source).matchAll(/data-seqnotes-depth="(\d+)"/g), (m) => Number(m[1]));
  const message = 'The tree of the rows is deeper than 50 levels: the deeper rows are shown at level 50.';

  it('shows the rows deeper than 50 levels at the last one, with one warning', () => {
    const source = treeOf([...deeper(53), 51, 2, 3]);
    expect(depths(source)).toEqual([...Array.from({ length: 50 }, (_, i) => i), 49, 49, 49, 49, 1, 2]);
    // At the first row too deep: the three lines before the rows, and its 50 rows above.
    expect(collectIssues(md, source)).toEqual([{ line: 53, severity: 'warning', message }]);
    expect(collectIssues(md, source, translator('ja')).map((issue) => issue.message)).toEqual([
      '表の階層が 50 段を超えています。50 段より深い行は 50 段目に表示します。',
    ]);
  });

  it('counts the levels of the rows, not their numbers', () => {
    expect(collectIssues(md, treeOf(deeper(50)))).toEqual([]);
    expect(depths(treeOf([1, 100, 200]))).toEqual([0, 1, 2]);
    expect(collectIssues(md, treeOf([1, 100, 200]))).toEqual([]);
  });

  it('warns once for the tree of each group', () => {
    const source = doc(treeOf([], 'level=L group'), '|  | One |', ...deeper(52).map((l) => `| ${l} | x |`), '|  | Two |', '| 1 | x |', '|  | Three |', ...deeper(51).map((l) => `| ${l} | x |`));
    expect(collectIssues(md, source).map((issue) => issue.message)).toEqual([message, message]);
  });

  it('draws a number of guides proportional to the rows', () => {
    const rows = 5000;
    const guides = renderDocument(md, treeOf(deeper(rows))).match(/seqnotes-tree-(?:pipe|blank|tee|elbow)/g)!;
    expect(guides.length).toBeLessThanOrEqual(rows * (MAX_TREE_LEVELS - 1));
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
      'Unknown table option "tree". Write "level=<column>", "merge=<column>,<column>", "item=<column>", "detail=<column>,<column>", "kind=<name>" or "group".',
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

describe('group', () => {
  const table = (...rows: string[]): string => doc('<!-- table: group -->', '| No | Item |', '|---|---|', ...rows);

  it('adds a single spanning cell to each written heading and keeps the source lines', () => {
    const html = renderDocument(md, table(
      '| 0 | Back |',
      '| **Order** | |',
      '| 1 | Name |',
      '| 2 | Total |',
      '| | Payment |',
      '| 3 | Status |',
    ));
    expect(html).toContain('class="seqnotes-item-table"');
    expect(html.match(/<tr class="seqnotes-table-group" data-line="\d+">/g)).toEqual([
      '<tr class="seqnotes-table-group" data-line="4">',
      '<tr class="seqnotes-table-group" data-line="7">',
    ]);
    expect(html.match(/<td colspan="2" class="seqnotes-table-group-cell">/g)).toHaveLength(2);
    expect(html.match(/<td class="seqnotes-cell-hidden">/g)).toHaveLength(4);
    expect(html.match(PLAIN_TOGGLE)).toHaveLength(1);
    expect(html).toMatch(/<tr data-line="3">\s*<td>0<\/td>\s*<td>Back<\/td>\s*<\/tr>/);
    expect(html).toMatch(/<strong>Order<\/strong><\/span><span class="seqnotes-table-group-count">2<\/span>/);
    expect(html).toMatch(/>Payment<\/span><span class="seqnotes-table-group-count">1<\/span>/);
    expect(html).toContain('aria-expanded="true" aria-label="Rows of the group"');
  });

  it('keeps fully empty and multi-cell rows as data and counts them under their heading', () => {
    const html = renderDocument(md, table('| Order | |', '| | |', '| 1 | Name |'));
    expect(html.match(/seqnotes-table-group-cell/g)).toHaveLength(1);
    expect(html).toContain('seqnotes-table-group-count">2</span>');
    expect(html).toMatch(/<tr data-line="4">\s*<td><\/td>\s*<td><\/td>\s*<\/tr>/);
  });

  it('keeps the original heading when the directive is omitted', () => {
    const markdown = table('| **Order** | |', '| 1 | Name |').split('\n').slice(1).join('\n');
    const html = renderDocument(md, markdown, { forExport: true });
    expect(cells(html)[1]).toEqual(['<strong>Order</strong>', '']);
    expect(html).not.toContain('seqnotes-table-group');
  });

  it('applies the same heading rule to a table with just one column', () => {
    const html = render('<!-- table: group -->', '| Item |', '|---|', '| Order |', '| Payment |');
    expect(html.match(/seqnotes-table-group-count">0<\/span>/g)).toHaveLength(2);
    expect(html.match(PLAIN_TOGGLE)).toHaveLength(1);
    expect(html.match(/<td colspan="1" class="seqnotes-table-group-cell">/g)).toHaveLength(2);
  });

  it('resolves the original image path in the group heading and source cell', () => {
    const html = renderDocument(md, table('| ![Order](order.png) | |', '| 1 | Name |'), { resolveResource: (path) => `preview/${path}` });
    expect(html.match(/src="preview\/order\.png"/g)).toHaveLength(2);
  });

  it('keeps anchor IDs on the source cell when copying the formatted group name', () => {
    const html = renderDocument(md, table('| <span id="checkout" title="Checkout">Order</span> | |', '| 1 | Name |'));
    expect(html.match(/id="checkout"/g)).toHaveLength(1);
    expect(html).toMatch(/seqnotes-table-group-cell">[^]*?<span\s+title="Checkout">Order<\/span>/);
  });

  it('normalizes entities and escapes in both copies of the heading', () => {
    const html = renderDocument(md, table('| A &amp; B \\* C | |', '| 1 | Name |'));
    expect(html.match(/A &amp; B \* C/g)).toHaveLength(2);
  });

  it('shows the heading footnote link in both views with just one reference anchor', () => {
    const html = renderDocument(md, doc(table('| Order[^order] | |', '| 1 | Name |'), '', '[^order]: Includes tax.'));
    expect(html.match(/href="#fn1"/g)).toHaveLength(2);
    expect(html.match(/id="fnref1"/g)).toHaveLength(1);
    expect(html).toContain('href="#fnref1"');
  });

  it('formats the trees separately and keeps group headings outside merge, level and item processing', () => {
    const source = doc(
      '<!-- table: item=No group level=L merge=Item,Name -->',
      '| No | L | Item | Name | Required |',
      '|---|---|---|---|---|',
      '| 10 | | | | |',
      '| 1 | 1 | Address | address | Yes |',
      '| 2 | 2 | Street | street | Yes |',
      '| | | | Payment | |',
      '| 3 | 2 | Card | card | Yes |',
      '| 4 | 3 | Number | number | Yes |',
    );
    expect(collectIssues(md, source)).toEqual([]);
    const html = renderDocument(md, source);
    expect(guidesOf(html)).toEqual(['stem', 'elbow', 'stem', 'elbow']);
    expect(html.match(/data-seqnotes-depth="\d"/g)).toEqual([
      'data-seqnotes-depth="0"', 'data-seqnotes-depth="1"', 'data-seqnotes-depth="0"', 'data-seqnotes-depth="1"',
    ]);
    expect(html.match(/<td colspan="3" class="seqnotes-table-group-cell">/g)).toHaveLength(2);
    expect(html).toContain('class="seqnotes-table-group-label">Payment</span>');
    expect(html).toContain('<th class="seqnotes-tree-head"><span class="seqnotes-cell-main">Item</span><span class="seqnotes-cell-sub">Name</span>');
    const tokens = md.parse(source, {});
    expect(itemRows(tokens, 0, tokens.length).map(({ item }) => item)).toEqual(['1', '2', '3', '4']);
  });

  it.each([
    ['group=Screen', 'Write "group" without a column: the rows with only one cell filled are the group headings.'],
    ['group=', 'Write "group" without a column: the rows with only one cell filled are the group headings.'],
    ['group=""', 'Write "group" without a column: the rows with only one cell filled are the group headings.'],
    ['group group', 'Write "group" only once in the table options.'],
  ])('warns about %s', (options, message) => {
    const source = doc(`<!-- table: ${options} -->`, '| No | Item |', '|---|---|', '| Order | |', '| 1 | Name |');
    expect(collectIssues(md, source)).toEqual([{ line: 0, message, severity: 'warning' }]);
    const html = renderDocument(md, source);
    expect(html).toContain('⚠ Line 1:');
    expect(html.includes('seqnotes-table-group-cell')).toBe(options === 'group group');
  });

  it('places a deleted last row before the following source heading', () => {
    const before = table('| Order | |', '| 1 | Name |', '| 2 | Total |', '| Payment | |', '| 3 | Status |');
    const after = table('| Order | |', '| 1 | Name |', '| Payment | |', '| 3 | Status |');
    const { html, stats } = renderDiff(md, before, after);
    expect(stats).toEqual({ added: 0, changed: 0, deleted: 1 });
    expect(html).toMatch(/data-seqnotes-diff="deleted">\s*<td>2<\/td>\s*<td>Total<\/td>\s*<\/tr>\s*<tr [^>]*seqnotes-table-group/);
  });

  it('compares source headings as added, changed or deleted table rows', () => {
    const order = table('| Order confirmation | |', '| 1 | Name |', '| 2 | Status |');
    const payment = table('| Order confirmation | |', '| 1 | Name |', '| Payment | |', '| 2 | Status |');
    const added = renderDiff(md, order, payment);
    expect(added.stats).toEqual({ added: 1, changed: 0, deleted: 0 });
    expect(added.html).toMatch(/<tr class="seqnotes-table-group" data-line="\d+" data-seqnotes-diff="added">/);
    const deleted = renderDiff(md, payment, order);
    expect(deleted.stats).toEqual({ added: 0, changed: 0, deleted: 1 });
    expect(deleted.html).toContain('<tr class="seqnotes-table-group" data-seqnotes-diff="deleted">');
    const edited = renderDiff(md, order, order.replace('Order confirmation', 'Order summary'));
    expect(edited.stats).toEqual({ added: 0, changed: 1, deleted: 0 });
    expect(edited.html).toMatch(/<tr class="seqnotes-table-group" data-line="\d+" data-seqnotes-diff="changed"/);
    expect(edited.old[0]).toContain('Order confirmation');
  });
});

describe('detail', () => {
  const table = (options: string, ...rows: string[]): string =>
    doc(`<!-- table: ${options} -->`, '| No | Item | Name | Rule |', '|---|---|---|---|', ...rows, '| 1 | a | `a` | 1-9 |');
  /** The button showing the columns of the detailed design. */
  const DETAIL_TOGGLE = /<button type="button" class="seqnotes-table-detail-toggle" aria-pressed="false" aria-label="([^"]*)" title="\1"><svg [^]*?<\/svg><\/button>/g;
  const withoutButtons = (html: string): string => withoutToggle(html).replace(DETAIL_TOGGLE, '');

  it('folds the columns with a button in the header of the last column left', () => {
    const html = render(table('detail=Rule,Name'));
    expect(html).toContain('<table class="seqnotes-detail-table seqnotes-item-table">');
    expect(cells(withoutButtons(html))).toEqual([
      ['No', 'Item', 'Name', 'Rule'],
      ['1', 'a', '<code>a</code>', '1-9'],
    ]);
    expect(html.match(/<t[hd] class="seqnotes-cell-detail">/g)).toHaveLength(4);
    expect(html).toContain('<th class="seqnotes-table-plain-cell">Item<button type="button" class="seqnotes-table-detail-toggle"');
    expect(html.match(DETAIL_TOGGLE)).toHaveLength(1);
    // Nothing else to show as a plain table.
    expect(html).not.toContain('seqnotes-table-plain-toggle');
  });

  it('puts the button with the one showing the table as it is, and spans the group headings over the folded columns', () => {
    const html = render(table('group merge=Item,Name detail=Rule', '| Head | | | |'));
    expect(html).toContain('<th class="seqnotes-table-plain-cell seqnotes-table-buttons-2"><span class="seqnotes-cell-main">Item</span>');
    expect(html).toMatch(/<button type="button" class="seqnotes-table-detail-toggle"[^]*<\/button><button type="button" class="seqnotes-table-plain-toggle"/);
    // Taken out of the span by the webview while they are folded.
    expect(html).toContain('<td colspan="3" data-seqnotes-detail-columns="1" class="seqnotes-table-group-cell">');
    expect(html).toContain('<td class="seqnotes-cell-detail seqnotes-cell-hidden"></td>');
  });

  it('does not take a row with only a cell of the columns as a group heading', () => {
    const html = render(table('group detail=Rule', '| **Head** | | | |', '| | | | More rules |'));
    expect(html.match(/class="seqnotes-table-group"/g)).toHaveLength(1);
    expect(html).toContain('<span class="seqnotes-table-group-count">2</span>');
    expect(html).toContain('<td class="seqnotes-cell-detail">More rules</td>');
    expect(renderDocument(md, table('group detail=Rule', '| | | | More rules |'), { forExport: true, omitDetails: true })).not.toContain('More rules');
  });

  it('leaves the columns out with omitDetails, and the footnotes only they refer to', () => {
    const source = doc(
      table('group detail=Rule', '| Head | | | |').replace('| Rule |', '| Rule[^r] |').replace('| 1-9 |', '| 1-9[^n] |'),
      '',
      'Text[^n].',
      '',
      '[^r]: Only in the rule.',
      '[^n]: Also in the text.',
    );
    const html = renderDocument(md, source, { forExport: true, omitDetails: true });
    expect(cells(withoutButtons(html))).toEqual([
      ['No', 'Item', 'Name'],
      ['Head', '', '', expect.stringContaining('Head')],
      ['1', 'a', '<code>a</code>'],
    ]);
    expect(html).not.toContain('seqnotes-detail');
    expect(html).not.toContain('seqnotes-cell-detail');
    expect(html).toContain('<td colspan="3" class="seqnotes-table-group-cell">');
    expect(html).not.toContain('Only in the rule.');
    // Numbered again from 1, with one reference.
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Also in the text.');
    expect(html).not.toContain('fnref1:1');
  });

  it('leaves out with omitDetails the footnotes only the columns of a table in a footnote refer to', () => {
    const source = doc('Text[^a].', '', '[^a]: Note.', '', '    <!-- table: detail=Rule -->', '    | Item | Rule |', '    |---|---|', '    | x | y[^b] |', '', '[^b]: Only in the rule.');
    const html = renderDocument(md, source, { forExport: true, omitDetails: true });
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Note.</p>');
    expect(html).not.toContain('Only in the rule.');
    expect(html).not.toContain('id="fn2"');
  });

  it('warns of the columns it cannot fold', () => {
    const messages = (options: string): string[] =>
      collectIssues(md, table(options)).map((issue) => issue.message);
    expect(messages('detail=Missing')).toEqual(['No column "Missing" in the table.']);
    expect(messages('merge=Item,Name detail=Name')).toEqual(['Column "Name" is given twice in the table options.']);
    expect(messages('detail=Item level=Item')).toEqual(['Column "Item" is given twice in the table options.']);
    expect(messages('item=No detail=No')).toEqual(['Column "No" is given twice in the table options.']);
    expect(messages('detail=Rule detail=Name')).toEqual(['Write "detail=" only once in the table options.']);
    expect(messages('detail')).toEqual(['Write the columns to fold as the detailed design: "detail=<column>,<column>".']);
    expect(messages('detail=No,Item,Name,Rule')).toEqual([
      'Leave at least one column of the table shown: not all of them can be folded as the detailed design.',
    ]);
    expect(render(table('detail=No,Item,Name,Rule'))).not.toContain('seqnotes-');
    const tree = collectIssues(md, doc('<!-- table: level=L detail=Name -->', '| L | Name | Rule |', '|---|---|---|', '| 1 | a | x |'));
    expect(tree.map((issue) => issue.message)).toEqual([
      'Column "Name" shows the tree of the rows: it cannot be folded as the detailed design.',
    ]);
    // The columns it can fold are folded.
    expect(render(table('detail=Missing,Rule'))).toContain('<th class="seqnotes-cell-detail">Rule</th>');
  });

  it('translates the label of the button', () => {
    const t = (message: string): string => `[${message}]`;
    expect(renderDocument(md, table('detail=Rule'), { t })).toContain('aria-label="[Show the columns of the detailed design]"');
  });
});
