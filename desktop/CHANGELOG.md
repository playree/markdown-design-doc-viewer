# Changelog of the desktop app

The desktop app has its own version, apart from the extension and the command line (their changes are in [CHANGELOG.md](../CHANGELOG.md)). For Windows, it is on the [Microsoft Store](https://apps.microsoft.com/detail/9p9n1qj43tvr). Its installers are attached to the [releases of the desktop app](https://github.com/playree/markdown-design-doc-viewer/releases?q=desktop&expanded=true) (tagged `desktop-vX.Y.Z`).

## Unreleased

- **File** > **Compare with Another File...** compares the document with another Markdown file, such as an earlier design document, one written by AI or a revised copy: the differences are shown as those from a commit of the **History** tab, with the name of the file in the bar at the bottom, and follow the changes of both files. While comparing, **File** > **Export as HTML...** writes the differences too. See [Usage](../docs/desktop.md#usage).
- Code blocks have a button that copies their code, shown at the top right corner while hovering them, also in exported HTML. If automatic copying fails, the code is selected for manual copying.
- Two more buttons on the code blocks show and hide the line numbers, and the marks of the spaces, tabs and line breaks (also of the fullwidth spaces), in all the code blocks of the document at once, also in exported HTML. They are not copied with the code. The app remembers what is shown for the next launch.
- Documents with thousands of headings of the same text are no longer slow to show (it took seconds). The ids of the headings are unchanged.
- Some unusual documents no longer take seconds or minutes to show, or use up the memory: tables with `level=` whose rows go thousands of levels deep, long runs of spaces in a line of a sequence diagram, thousands of links in a line of a flowchart, and thousands of footnotes or `alt` sections.
- The tree of a table with `level=` has up to 50 levels. The deeper rows are shown at the 50th, with a warning.
- Updated `notify`, which follows the changes of the files, to 9.0.1 (with a later fix of a crash on macOS). On Windows, the changes are still followed after too many of them at once, instead of no longer being followed.
- The app tells that the document is missing also when its whole folder is removed (e.g. by git in a terminal).

## 1.0.0

- The first version on the [Microsoft Store](https://apps.microsoft.com/detail/9p9n1qj43tvr), for Windows: the Store signs the app and updates it. The installers attached to the release stay, and are still not signed.
- Updated Tauri to 2.13 and the other Rust dependencies.
- The MSI installer writes its registry values for the computer (`HKEY_LOCAL_MACHINE`) instead of the user who installs it, so that they are removed when another user uninstalls the app.

## 0.6.1

- In code blocks with Japanese (or other wide) characters, each wide character takes the width of two other characters and the other non-ASCII characters the width of one, so that screens and tables drawn with box-drawing characters line up, also with a Japanese font. A line of such a box whose right border is not at the column of its top right corner is warned of. Code blocks have a tighter line height. See [CHANGELOG.md](../CHANGELOG.md).
- Code blocks laid on columns keep their alignment in a comparison, with the previous version of a changed block folded below it.

## 0.6.0

- Updated Mermaid to 13.0.0, a rewrite of Mermaid. The diagrams look different: **Diagram Look** chooses a theme of Mermaid, as Mermaid 13 has no `look` any more: `neo`, the default, draws with Mermaid's new default theme (rounder shapes with shadows, and a color for each participant of a sequence diagram), and `classic` with the colors and flat shapes of Mermaid 12. Labels are drawn as SVG text with support for `<br/>`, `<b>`, `<i>` and links (`<a href="…">`). Unsupported HTML tags and math labels (`$$...$$`) are shown as text. Font Awesome icons (`fa:fa-car`), `config: look:` and `config: themeCSS:` in the front matter of a diagram no longer work. The names of participants (`alias`) and the titles of diagrams are read as Mermaid 13 draws them: an `alias` that is not a string is ignored. See [CHANGELOG.md](../CHANGELOG.md).
- Performance improvements: HTML exported with **File** > **Export as HTML...** is about 45 KB smaller, as its script no longer bundles a YAML parser it does not use. A paragraph with many inline HTML tags is no longer slow to render, and the preview keeps the diagrams it has drawn when the document changes again while it draws them. When the document changes, the preview reuses unchanged diagrams and untouched wireframes, while resetting the state of wireframes that have been interacted with. The preview shows a document before its diagrams are drawn when it opens it and when the theme changes, and draws them from those nearest to the part seen.

## 0.5.1

- The marks of the headings in the table of contents (TODO, OMIT, change) are in larger text, and the open table of contents is wider, so that long headings are cut less often.
- **File** > **Export as HTML...** rewrites the Markdown links to other design docs to the HTML files they would be exported to by default (next to them), and the other Markdown links to local files to lead to them from the HTML file, and an exported file opened at a heading (`order.html#register-order`) scrolls to it. See [Usage](../docs/desktop.md#usage).
- Local links work when the HTML is saved on another Windows drive.

## 0.5.0

- Updated Mermaid to 12.4.1 for grid layout and fixes for rendering hangs with certain nested containers.
- Updated the viewer's js-yaml dependency to 4.3.3 to limit the work of parsing large YAML array keys when reading diagram titles and sequence message settings.
- Updated the WebView's Rust dependency `cookie` to 0.18.3 for a security fix.
- Updated `notify` to 8.2.2 to fix a possible deadlock when stopping a file watch on Windows.
- When a comparison includes a changed wireframe and both files are available, the wireframe before the change is shown folded below the current one, also in exported HTML.
- Updated the bundled DOMPurify (3.5.1), which sanitizes the raw HTML and the wireframes of the documents, for its security fixes: bypasses of its option `SAFE_FOR_TEMPLATES` (not used by the viewer).
- Team rules check the error codes with `errorCodes` in the `.mdddrc.json`: a `break` of a sequence diagram without a code, and a code used in the document that its error code tables do not have, warned of at the top of the preview. The checks skip Mermaid comments and match sequence conditions, arrow labels and notes individually. See [Team rules](../README.md#team-rules-mdddrcjson).
- Team rules check the names of the systems with a vocabulary in the `.mdddrc.json` (`vocabulary.terms`): the names drawn for the participants of the sequence diagrams and the aliases written in the labels of the arrows and in the headings, warned of at the top of the preview. `trace.change` gives the values `change` of `<!-- trace: … -->` can have. See [Team rules](../README.md#team-rules-mdddrcjson).
- Quoted values containing commas are kept together in inline front matter lists, and the escaped quotes (`''` in single quotes, `\"` in double quotes) of quoted front matter values are decoded, also in block lists.
- The preview checks the document with the rules of the team in the `.mdddrc.json` nearest to it (in its folder or a folder above it): the front matter, the chapters, the columns of the tables of each kind (the new table option `kind=`) and patterns of words (also in the headings inside lists and quotes). `order: true` checks the order of the chapters. What breaks them is shown with the other warnings at the top of the preview. The file is read again each time the document is shown. See [Team rules](../README.md#team-rules-mdddrcjson).
- Diagrams with `%% @link-headings` written one right after the other, such as a sequence diagram and a flowchart of the same process, are linked to the same steps after them and shown in tabs, also in exported files (printed one after the other). Headings no diagram of the group is linked to get a "not in diagrams" mark. See [Sequence diagrams and flowcharts in tabs](../README.md#sequence-diagrams-and-flowcharts-in-tabs).
- A node of a flowchart, an ER diagram or a state diagram that is highlighted (when it or its step is hovered) no longer has its label in bold, which could wrap the label again or cut it.
- The table of contents marks the headings whose sections have a TODO, an OMIT or a `change`, also in exported files. See [Finding open questions and omissions](../docs/traceability.md#finding-open-questions-and-omissions).
- The preview checks the `src` IDs of the document against the TSV or CSV source ledgers declared in `trace-sources` (in the folder of the document), and hovering over a heading shows the descriptions of its processes. See [Source ledgers](../docs/traceability.md#source-ledgers).
- The preview and exported HTML show requirement, source process and change badges below headings, plus alerts for open questions and reasons for omissions. The preview warns about invalid annotations and undeclared requirement references. See [Traceability](../README.md#traceability).
- In a sequence diagram, `%% @ref-pair <heading>` links a call and its return to the same heading. The preview warns when the call or return is missing. See [Writing linked documents](../README.md#writing-linked-documents).
- The `detail=` table option folds some columns of a table, such as validation rules, as detailed design, shown with a button in the header. The columns follow **View** > **Show Details** and the button of exported files, are printed, and are left out by **File** > **Export as HTML without Details...**. While comparing revisions, deleted text and rows follow the folding of the table's detail columns. See [Tables of items](../README.md#tables-of-items).
- **File** > **Export as HTML without Details...** exports the basic design. The title and table of contents use the remaining headings. Arrows and Markdown links to omitted headings lose their links, and links to the remaining footnotes follow their new numbers. See [Folding the detailed design](../README.md#folding-the-detailed-design).
- A sequence diagram of a long sequence split into several that starts with `autonumber N` (N above 1) is checked against the sequence diagram before it: when N does not continue its numbers, a warning is shown. In a document with such a diagram, the range of the numbers of each numbered sequence diagram is shown above it, also in exported files. See [Splitting a long sequence](../docs/diagrams.md#splitting-a-long-sequence).
- `autonumber N` without a step numbers the arrows after it by 1 again, as Mermaid does, also after `autonumber N S` with another step: the numbers of these arrows are no longer miscounted when checked against the numbers of their headings.
- The `group` table option makes rows with a single nonempty cell into foldable headings with row counts. It works with `level=` and `merge=` and in exported HTML. See [Tables of items](../README.md#tables-of-items).
- The table of contents also lists h4 and h5 headings.
- The table of contents now excludes headings inside SVGs, including heading tags used in Mermaid diagram labels.

## 0.4.5

- The ranges of the detailed design are folded into bars, so that a design document that also holds parts of the detailed design for its implementation reads at the level of the basic design: `<!-- detail -->` … `<!-- detail:end -->`, or `<!-- detail -->` right before a heading for its section. Click a bar to open its range; **View** > **Show Details** (also in the settings) opens or folds them all. An exported file has a button that opens and folds them all, and prints them all. See [Folding the detailed design](../README.md#folding-the-detailed-design).
- In the step descriptions beside a diagram, the highlighted section of a step ends before a `<details>` that holds the heading of another step, instead of taking it in.
- Detail markers inside raw HTML or ranges that split a raw HTML element produce a warning. The affected text is shown as written.
- While comparing with Git history, the bar of a folded range of the detailed design shows the numbers of the blocks added, changed and deleted in it, and the buttons that go to the next and previous changes open the range of the change they go to (also in exported files).
- Renaming a detail heading or label keeps its open or closed state. Deleted basic design stays visible outside folded ranges in Git comparisons. A labeled marker followed by text on the same line leaves that text in the document.

## 0.4.4

- The links of image maps (`<area href>`) in a document open as its other links do, a link clicked with the middle button opens as with the left one, and the forms in a document are no longer submitted.
- The page of a window reads only Markdown files (and the file given to the app), and a window closed while it was opening a document or a folder no longer keeps following its changes, which kept a folder from being renamed on Windows.
- The page no longer goes on rendering the diagrams of a version of the document replaced by a newer one.
- The page is lighter: a wireframe that did not change is not parsed and styled again at each update, moving the pointer over the same arrow or step no longer highlights it again, dragging the boundary of the columns updates them once a frame, and a change of the settings of the view only (the table of contents, the width of the content…) no longer renders the diagrams again.
- Changes of the folder of the sidebar in a short time (switching the branch, for instance) list it and render the document once or twice instead of once for each, saving a document with an editor that replaces the file no longer lists the folder again, and the list of the design docs is made from the folder as the sidebar listed it. A file added while the folder is being listed is no longer missed (on Linux, in its top folder only), the list of the design docs follows the documents saved by such an editor, File > Reload lists the folder again, and the sidebar and the document are read again when the changes of the folder could not all be followed. Switching documents keeps the list of the sidebar, whose folders are made when they are opened first. Listing a folder and choosing where to export no longer keep the other commands of the app waiting.

## 0.4.3

- Long labels of the arrows of the sequence diagrams are now broken into lines at 40 characters by default (it was 30), a full-width one counting as 2. The width is set with **Arrow Label Width** of the settings.
- The labels of the arrows of the sequence diagrams that are linked to steps, and the text of the notes that jump with `%% @goto`, are no longer underlined with dots, which made them hard to read.

## 0.4.2

- Sequence diagrams marked with `%% @link-headings`: a note can jump to a label of another sequence diagram of the same document with `%% @goto <label>`, so that a long sequence can be split into several diagrams that point to where they continue. A label of the diagram itself comes first, and a jump to a label that more than one other diagram has is reported. The **↩** button and the label go back to the other diagram. See [Splitting a long sequence](../docs/diagrams.md#splitting-a-long-sequence).
- Long labels of the arrows of the sequence diagrams are broken into lines, so that they no longer widen the diagram and make it smaller. The width is set with **Arrow Label Width** of the settings (30 characters by default, a full-width one counting as 2; 0 does not break them). A label with `<br>` is shown as written.

## 0.4.1

- Exported HTML files: the boundary between a diagram and its steps side by side can be dragged to resize the columns, and double-clicked to reset them, as in the preview. The width is not kept when the file is opened again.
- The boundary between a diagram and its steps side by side can be moved with the keyboard, in the preview and in exported HTML: focus it with Tab, move it with the arrow keys (Home and End to the narrowest and the widest), and press Enter to reset it.

## 0.4.0

- Sequence diagrams marked with `%% @link-headings`: a note that only has a circled letter (`Note over S: Ⓑ`), or a branch whose condition starts with one (`else Ⓒ Error`), labels that place, and a note with the letter in its text (`HNY90000 → 503 → Ⓒ Error response`) jumps to it. The label note is shown as a small badge and the jumping note like a link: hovering it highlights the branch, and clicking it scrolls the diagram there, flashes the branch and highlights the step of its first linked arrow, with a button next to the label to go back. `%% @anchor <label>` and `%% @goto <label>` name labels and jumps with any text. Labels defined twice and `@goto` to unknown labels are reported as warnings. See [Notes that jump to a branch](../README.md#notes-that-jump-to-a-branch).
- Diagrams no longer show half-drawn for a moment at the top left of the preview while they are rendered.

## 0.3.1

- ER diagrams (`erDiagram`) and state diagrams (`stateDiagram` / `stateDiagram-v2`) marked with `%% @link-headings` are linked to the headings after them like flowcharts: each entity (by its alias, or its name) and each state (by its description, or its id; composite states included) is linked to the heading with the same text, or to the one of a `%% @ref` above the line defining it, for example to put the definition of each table or the description of each state beside the diagram. Hovering and clicking highlight and scroll both ways, entities and states without a heading are faded, headings without one get a "no entity" / "no state" mark. With `direction LR` / `RL`, the headings are shown below the diagram. See [examples/er-diagram.md](../examples/er-diagram.md) and [examples/state-diagram.md](../examples/state-diagram.md).
- Wireframes: a screen mock-up written as an HTML file is put into a document like an image (`![Sign-in](screens/login.html)`, a link alone in a paragraph at the top level, or `[![Sign-in](screens/login.png)](screens/login.html)` with an image GitHub shows instead), and shown in a frame with its own styles as in a browser (its text can be selected and copied, also when it is shown full screen with the button at its top right, where the space around the page is dragged, or the page with Space held, to pan it), with the number of each part (`data-item="<number>"`). With `<!-- wireframe: link-headings -->` before it, it is put beside the headings and item tables after it, and its parts are linked to the headings numbered like them (or to the heading of `data-ref`) and to the rows with their number in the column of the new table option `item=`. `width=<pixels>` lays the page out at a fixed width scaled to the window, and `stacked` puts the descriptions below it. The files of a wireframe are read from the folder of the document, again with **File** > **Reload** after they change. See [examples/wireframe.md](../examples/wireframe.md).
- Wireframes can be numbered without `data-item` in their HTML: `item.<number>="<CSS selector>"` in their options (which may span several lines) numbers the elements matching the selector, and a selector that matches nothing is noted below the wireframe. Their `:root` rules, `@font-face` and `@property` (e.g. of Tailwind CSS) work as in a browser. A screen of a running web app can be captured as a wireframe with the command line's `capture` (see [Capturing screens](../docs/cli.md#capturing-screens)).
- **File** > **Export as HTML...** adds the table of contents of the window to the exported page (hover its right edge), unless it is turned off in **View** > **Settings...**. It is not printed.
- Fixed local images written as HTML `<img>` tags (for example `<img src="images/a.png" width="49%">`) not showing in the window and not being embedded in exported HTML.
- Fixed the comparison with a commit in the **History** tab (also in exported HTML) taking a very long time on an HTML block of many comments followed by something else. Text after the end of a comment (`<!-- a --> b`) is no longer taken as part of it there.
- Updated the bundled mermaid (12.3.0), KaTeX (0.18.10, used by mermaid for math), markdown-it (15.0.3) and DOMPurify (3.4.17) for their security fixes: slow rendering of some Markdown (a long multi-line link reference definition, or inline HTML), and bypasses of the HTML sanitizer.

## 0.3.0

- **View** > **Settings...** (Ctrl+,; on macOS in the app menu, ⌘,) opens the settings of the extension (`mdDesignDoc.*`) in the app: the theme, the diagram look, the width for the side-by-side layout, the table of contents, the heading numbers, the front matter, the text width, the sticky table headers and the highlight of table trees. A change applies at once to all the windows, and is kept for the next launch. Before, the app used the defaults of the extension.
- **File** > **Open Recent** and the screen shown when no file is open list the files opened recently (up to 10, the last one first), to open them again. The files opened from the sidebar or a link are not listed. A file no longer found is removed from the list when it is chosen, and the list can be cleared.
- **File** > **Export as HTML...** exports the differences from the commit the document is compared with in the **History** tab, marked as in the window, with a bar that tells the date of the commit ("Compared with the version of …", without its hash and message, which tell little to the readers), goes from one change to the next, and hides or shows them.

## 0.2.0

- **View** > **Design Docs** (Ctrl+Shift+D, ⌘⇧D) lists the design documents of the sidebar's folder (`type: design_doc` in their front matter) in place of the document: a table of their titles, file names, versions, products, statuses and update dates, by folder, with a search box and sortable columns. Clicking a title opens the document.
- The installers add the app to the apps that open `.md` and `.markdown` files (Open with in the Explorer and the Finder), without making it their default app.
- A file opened while the app is running opens in a new window, or brings to the front the window that shows it already. **File** > **Close** (Ctrl+W, ⌘W) closes the window, and **File** > **Exit** all the windows.
- **File** > **Export as HTML...** saves the document to a single HTML file, the same as the extension's **Export Design Doc as HTML**: the diagrams, the images of the document's folder embedded, and the side-by-side layout and highlighting in the browser.
- **View** > **Sidebar** (Ctrl+B, ⌘B) shows the Markdown files of the document's folder and of its subfolders as a tree, to switch between the documents. It follows the files added, deleted or renamed, and **File** > **Open Folder...** lists another folder. Whether it is shown, and its width, are kept for the next launch.
- The sidebar has a **History** tab, which lists the Git commits of the document and compares it with the one chosen, like the extension's **Compare Design Doc with Git Revision**: the blocks added, changed and deleted marked in the preview, the words changed highlighted, and a bar at the bottom to go from one change to the next. Choosing the commit again, or closing the bar, shows the document alone again. Git runs only once the tab is shown.
- The **History** tab also shows the branch of the document's repository: choosing another one (a local branch, or a branch of a remote, which creates a local branch that tracks it) switches the repository to it after asking, and shows the document, the files and the history of that branch. Its pull button pulls the branch when it can be fast-forwarded. When Git fails (changes not committed, diverged branches, no upstream…), a dialog tells why and the repository stays as it was.
- The top of the preview has a small margin, so that the first element (such as the box of the document header) does not touch the top edge.
- Tables of items: an HTML comment before a table (`<!-- table: level=Level merge=Item,"Physical name" -->`) shows two or more columns in one cell (such as the item name and the physical name), and the rows as a tree of the levels in a column, which is hidden: indented with lines, the rows with children emphasized and foldable, and the parents and children of the row under the pointer highlighted. A button at the right of the header row shows the table as it is for a while. Elsewhere, such as on GitHub, it stays a plain table.

## 0.1.0

- The preview is also a desktop app for Windows, macOS and Linux, to read design documents without VS Code. It opens a Markdown file from its menu, by drag and drop or from the command line, shows it like the extension's preview, and updates it when the file is saved. Links to other Markdown files open in the app, and web links in the browser. The installers are not signed yet; see [the desktop app's guide](../docs/desktop.md) for the warnings of the system on the first launch.
- The installers include the licenses and copyright notices of the npm packages bundled into the app (ThirdPartyNotices.txt) and of its Rust crates (ThirdPartyLicenses.txt).
