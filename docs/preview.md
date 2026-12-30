# Preview features

English | [日本語](preview.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail what the preview does besides linking the diagrams to their steps. Most of it works in exported HTML and in the desktop app too.

## Layout

- **Side-by-side layout**: when the preview is wide enough, the diagram stays on the left (sticky) while the descriptions scroll on the right, with a line between linked steps. On narrow panes it falls back to the normal vertical layout.
- **Resizable**: drag the boundary between the columns to resize them; double-click it to reset. It can also be focused with Tab and moved with the arrow keys (Enter resets it). It works in exported HTML too.
- **Content width**: in a wide preview, the text is kept in a centered column up to 1280px wide; the button in the preview's title bar switches it to the full width and back.

## Editor sync

The preview follows the editor's scroll position and cursor (an arrow or node is highlighted when the cursor is on its line). Double-click in the preview to jump to the source line.

## Markdown of design documents

- YAML front matter is shown as a table of the document's metadata (title, version, status...), or as a header with `type: design_doc` (see [Design document header](../README.md#design-document-header)).
- Code blocks are syntax highlighted. In a code block with Japanese (or other wide) characters, each of them takes the width of two other characters and the other non-ASCII characters (box-drawing characters, `…` and the like) the width of one, so that screens and tables drawn with box-drawing characters line up whatever font draws them. Box-drawing characters are centered on one column and cut where the font draws them wider, as Japanese fonts do, also in code blocks without wide characters (see [examples/box-drawing.ja.md](../examples/box-drawing.ja.md)). GitHub alerts (`> [!NOTE]`), task lists (`- [ ]`) and footnotes (`[^1]`, whose note pops up when hovering the reference) are rendered.
- **Copy button**: hover a code block and click the button at its top right corner to copy its code, as it is written in the Markdown. While the document is compared with another version, the current code is copied, without the words deleted. It works in exported HTML and the desktop app too. If automatic copying fails, the code is selected in a read-only field. Press Ctrl+C (Command+C on macOS) to copy it and Escape to close the field.
- **Line numbers, spaces and line breaks**: the two buttons to the left of the copy button show and hide the line numbers, and the marks of the spaces and line breaks (`␣` a space, a dotted `□` a fullwidth space, `→` a tab, `↵` a line break), in all the code blocks of the document at once. Both are hidden at first. The numbers and the marks are not part of the code: they are not copied. While the document is compared with another version, the numbers are those of the current lines, and the deleted lines have none. The preview remembers what is shown while its tab exists (also when VS Code restores it), and the desktop app also for the next launch. An exported HTML file opens without them, and prints them while they are shown.
- **Boxes drawn with box-drawing characters**: in a code block, the right border of each line of a box (from a line ending with a top right corner such as `┐`, after a top left one such as `┌`, to the line with a bottom right corner such as `┘` at its right border) should be at the column of its top right corner, counting two columns for a wide character (such as Japanese) and one for the others, box-drawing characters included. A line of the box whose border nearest to that column (by up to 4 columns) is at another column is warned of in the preview and the Problems panel (and on the command line, where `--strict` fails), with a quick fix that moves its border by adding or removing the spaces (or `─`) before it, and one that aligns all those of the code block. A line is fixed only when there are enough of them to remove (one at least stays): the others keep their warning, and the fix of the code block says how many of its lines it aligns. Lines with a tab are not checked, and with boxes side by side, only the rightmost one (from the line of its top). Characters such as `※`, `○`, `→` and `◆`, which some fonts draw two columns wide, are counted as one and may overlap the next one in Japanese fonts: `↻`, `✓` or `✕` are safer.
- **Sticky table headers**: when scrolling through a long table, its header row stays at the top of the preview, so you can always see which column is which. It works in exported HTML too, and can be turned off with `mdDesignDoc.stickyTableHeader`.

## Table of contents, find and zoom

- **Table of contents**: hover the short lines at the right edge of the preview to open a table of contents (h1–h5) and jump to a heading. The highlighted line shows where you are. It works in exported HTML too.
- **Find**: press `Ctrl+F` (`Cmd+F` on macOS) in the preview to search it.
- **Diagram and image zoom**: hover a mermaid diagram and click the button at its top right to show it full screen. Scroll the wheel to zoom, drag to pan, double-click to fit it again and press Esc to close. Clicking a linked arrow closes it and shows the step. Clicking a hyperlink in a diagram opens the hyperlink. Images open the same way when clicked (except images in a link, which open the link).

## Light / dark theme

The preview follows VS Code's color theme by default. The button in the preview's title bar switches it to the other of light and dark (for example, to read a document in light while the editor stays dark), and pressing it again makes it follow VS Code again. The choice is saved in `mdDesignDoc.theme`.

## Compare with Git history or another file

`Markdown Design Doc Viewer: Compare Design Doc with Git Revision...` lists the commits of the document and shows its differences from the one you choose in the preview, and `Markdown Design Doc Viewer: Compare Design Doc with Another File...` shows its differences from another Markdown file you choose, such as an earlier design document, one written by AI or a revised copy. Both are in the menu of the history button in the preview's title bar and in its context menu.

- The blocks added, changed and deleted are marked with green, blue and red bands, and the words changed are highlighted in the changed blocks. The previous version of a changed diagram, wireframe or code block laid on columns is shown folded below it when available, keeping the figures in both versions aligned: the words changed in such a code block are not highlighted.
- Only Markdown changes appear in the diff. Both versions use the current HTML when they reference a wireframe at the same path.
- The bar at the bottom shows what the document is compared with (the commit, or the name of the file), goes from one change to the next, and closes the comparison.
- The differences follow the edits of the document and of the other file, saved or not.
- The comparison with Git history needs Git (the one of the setting `git.path`, or on the PATH).
- The images and wireframes of the deleted and old blocks are looked up from the folder of the document: those of a file in another folder may not be shown when their paths are relative.
- In the desktop app, use the **History** tab of the sidebar to compare with Git history, and **File** > **Compare with Another File...** to compare with another file.

## HTML export

`Markdown Design Doc Viewer: Export Design Doc as HTML` (also in the context menus of the preview and of the **Design Docs** view) writes the document to a single HTML file, with the diagrams rendered in the light theme and local images embedded (like the preview, only images in the document's folder and the workspace; others stay links).

- The side-by-side layout and the arrow ⇔ heading highlighting work in the browser too, and printing lays it out vertically, so you can print it to PDF from the browser. Warnings and missing-link marks are left out.
- While the preview is compared with a Git revision or another file, the differences are exported too, marked as in the preview, with a bar to go from one change to the next and to hide or show them, so that the readers of the latest version can see what changed.
- It also runs from the command line for CI and batch conversions (see [the command line's README](cli.md)), where `--diff-base <revision>` exports the differences from a tag or a commit, and `--diff-with <file>` those from another file.
- `Markdown Design Doc Viewer: Export Design Docs as HTML...` (also in the `…` menu of the **Design Docs** view and in the context menu of its folders) exports all the design documents of the list, or of a folder, at once to a folder you choose (see [Design doc list](#design-doc-list)).
- The Markdown links to other design documents (`[Order](order.md#register-order)`) lead to their HTML files: exported one by one, to the file each one is exported to by default (next to it, with `.html` instead of `.md`); exported together (also on the command line), to the files of the documents exported with it. The other Markdown links to local files lead to them from where the HTML file is written. Links written in HTML are left as they are.
- Opened at a heading (`order.html#register-order`), an exported file scrolls to it.

## Design doc list

The documents with `type: design_doc` can be listed with their metadata:

- `Markdown Design Doc Viewer: Show Design Docs` (also the list button in the title bar of the **Design Docs** view) opens a page with a table of the design documents of the workspace, by folder: their title, file name, `version`, `product`, `status` and `updated`, and the numbers of open questions and changes ([traceability](traceability.md#finding-open-questions-and-omissions)). The search box filters them (by title, file name or metadata; words separated by spaces must all match), and clicking a column header sorts them by that column (again for the reverse order, a third time for the order of the list). Clicking a title opens its preview. The list follows the files added, changed and deleted. The light / dark button in its title bar switches the theme, as in the preview.
- The **Design Docs** view of the Explorer shows the same documents as a tree of their titles by folder, with their version and status. Click one to open its preview, or use the button at its right to open it in the editor. Its context menu also exports it to HTML (**Export Design Doc as HTML**), and copies its path (**Copy Path**) and its path relative to the workspace (**Copy Relative Path**), as in the Explorer.
- **Export Design Docs as HTML...** in the `…` menu of the view (or the Command Palette) exports all the documents of the list at once, and in the context menu of a folder of the view, those of that folder. Choose whether to leave out the [detailed design](detailed-design.md), then the folder to write to: the documents are written in the same folders as in the list, with a list of them (`index.html`, as `--index` of the command line), and their links to one another lead to their exported files (the other local links, to their files). Files already there are overwritten after a confirmation. You can cancel the export from its notification. The index lists the documents saved so far, and links to unsaved documents lead to their original Markdown files.
- To list only the documents of one folder, such as `docs/design`, choose **List Design Docs from This Folder** in the context menu of the folder in the Explorer, or set `mdDesignDoc.designDocsFolder` to its path from the workspace folder. The list, the **Design Docs** view and the **Traceability** view (for the workspace) then show only the documents in that folder and its subfolders, with their folders from it, and the view shows the folder next to its name. **List Design Docs from the Whole Workspace** in the `…` menu of the view lists the whole workspace again. In a multi-root workspace, each workspace folder has its own folder.
- The files excluded by `files.exclude`, those in `node_modules` and in folders starting with a dot (below the listed folder) are not listed.
- In the desktop app, **View** > **Design Docs** shows the list of the folder of the sidebar in place of the document. On the command line, `--index-design-docs` lists only the design documents in `index.html` (see [the command line's README](cli.md)).
