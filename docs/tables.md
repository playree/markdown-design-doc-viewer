# Tables of items

English | [日本語](tables.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail how the table options show the tables of the items of a message, a file or a screen.

Tables of the items of a message, a file or a screen tend to have many columns, and their nesting is hard to read. Write the table options in an HTML comment right before the table (on the line before it, or with a blank line between):

```markdown
<!-- table: level=Level merge=Item,"Physical name" -->
| No | Level | Item | Physical name | Type | Length | Required | Description |
|---|---|---|---|---|---|---|---|
| 1 | 1 | Order | `order` | - | - | Yes | |
| 2 | 2 | Order ID | `orderId` | string | 12 | Yes | Assigned by the Order API. |
| 3 | 2 | Customer | `customer` | - | - | Yes | |
| 4 | 3 | Customer ID | `customerId` | string | 10 | Yes | |
| 5 | 2 | Total | `total` | integer | 1–9 | Yes | Tax included. |
```

![A table of the fields of a request body: the physical names under the field names, the nested fields as a tree with "Payment" folded, and the parent and children of "Items" highlighted](../images/screenshot-tables.png)

- `merge=A,B` shows the cells of column B under those of column A, smaller, in one column (the header too). More columns can follow (`merge=A,B,C`), an empty cell adds no line, and `merge=` can be written more than once.
- `level=L` takes the integers in column L as the depth of each row (the lowest is the top; full-width digits are accepted) and hides the column. The rows are shown as a tree in the column right of it (left of it when it is the last column; with `merge=`, the merged cell): indented with lines, and the rows with children emphasized. Click ▾ before a row to fold its children (they are all printed), and point to a row to highlight its parents and children (`mdDesignDoc.tableTreeHighlight` turns this off). A row more than one level deeper than the row above is taken as its child. A tree has up to 50 levels, counting the top as the first: the deeper rows are shown side by side at the 50th, with a warning.
- Write `group` and put a heading in a row with exactly one nonempty cell. Bold text makes the heading easier to see, including on GitHub. The viewer spans the heading across the table and shows the number of rows up to the next heading. Click to fold or expand the group. The state is kept while editing, and all rows are printed. Rows before the first heading are not in a group. With `level=`, each group has its own tree; leave the level cell of a heading row empty, or the row has two cells filled and is not a heading.
- `item=N` takes the numbers in column N as those of the parts of the wireframe before the table, to link the rows to them (see [Wireframes](wireframes.md)).
- `kind=K` names the kind of the table (for example `kind=message`), whose columns the rules of a [`.mdddrc.json`](team-rules.md) may require. The name is free, and does nothing without such rules.
- `detail=A,B` folds columns A and B as [detailed design](detailed-design.md), for example the validation rules of the items, while the items themselves stay shown. Click the button at the right of the header row to show or fold them. They follow the button in the preview's title bar (`mdDesignDoc.showDetails`), the button at the bottom right of exported HTML and `--details`. All columns are printed. **Export Design Doc as HTML without Details** (`--no-details`) leaves them out. A column of `detail=` cannot also be in `level=`, `merge=` or `item=`, nor be the column of the tree, and at least one column must stay shown.
- Columns are named by the text of their header. Quote a name with spaces or commas (`"Physical name"`).
- To see the original table with all its columns and rows, point to it and click the button at the right of its header row; click it again to go back. This is kept while the document is edited, but not saved: the table is shown with its options again when the document is reopened. It works in exported HTML too.
- Options that cannot be applied (a column that does not exist, a level that is not an integer, a tree deeper than 50 levels, a comment not followed by a table) are reported as warnings at the top of the preview and in the Problems panel.
- Without the comment (and on GitHub or in other viewers), the table is shown as it is.
