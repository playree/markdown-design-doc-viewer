# Folding the detailed design

English | [日本語](detailed-design.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail how to fold the parts of the detailed design of a document.

A design document that is the input of its implementation holds parts of the detailed design along with the basic design. To let readers see the basic design first, mark the detailed parts with HTML comments: the preview folds them into bars.

````markdown
### Verify password

Hashes the password entered and compares it with the stored hash.

<!-- detail -->
- bcrypt, cost 12. If no user matches, a dummy hash is compared so that the time does not tell.
- Five failures in a row lock the account for 30 minutes.
<!-- detail:end -->

<!-- detail: SQL -->
```sql
SELECT user_id, password_hash FROM users WHERE login_id = $1;
```
<!-- detail:end -->

<!-- detail -->
#### Error codes

| Code | Meaning |
|---|---|
| AUTH-001 | The ID or password is incorrect. |
````

- `<!-- detail -->` … `<!-- detail:end -->` (each on a line of its own, at the top level) folds what is between them. `<!-- detail: label -->` names the bar (`Details` by default).
- `<!-- detail -->` right before a heading, without `<!-- detail:end -->` after it, folds the section of that heading: up to the next heading at its level or above, the next marker, the end of the step descriptions or of the document. Its bar shows the text of the heading.
- The bar shows its label and the number of lines folded. Click it to open the range, and again to fold it. The button in the preview's title bar (`Markdown Design Doc Viewer: Show Details` / `Hide Details`) opens or folds them all, and is saved in `mdDesignDoc.showDetails`. A range opened or folded by hand stays so while the document is edited.
- A range is opened when you go to what it holds: by clicking a linked arrow, a heading of the table of contents or a link to a heading, or with the buttons that go to the next and previous changes while comparing with Git history or another file.
- While the document is compared with Git history or another file, the bar of a folded range shows the numbers of the blocks added, changed and deleted in it, with a band at its left.
- In the editor, `<!-- ` at the start of a line completes `detail`, `detail: label` and `detail:end`.
- In the step descriptions beside a diagram, a range may fold a part of a step, or whole steps (their headings stay linked to the arrows). It must end in its column: before `<!-- link-headings:end -->` or the next diagram with `%% @link-headings`.
- To fold only some columns of a table (for example its validation rules), write `detail=` in its [table options](tables.md) rather than a range around the table.
- In exported HTML, a button at the bottom right of the page opens and folds them all; the ranges are folded when the page opens, unless `mdDesignDoc.showDetails` is on (`--details` on the command line). Printing prints them all.
- **Export Design Doc as HTML without Details** (`--no-details` on the command line) leaves the ranges out of the exported file, for a file of the basic design only: their headings are not in its table of contents, and the arrows and Markdown links to them are no longer linked. It is exported without the differences from a revision.
- A range that is not closed, a range inside another one, an end marker without its start, a range across the end of its column, and a marker in a list, blockquote, or raw HTML element are reported as warnings, and their content is shown as it is. Keep each raw HTML element wholly inside or outside the detail range.
- On GitHub and in other viewers, the markers are comments, and the whole text is shown.
