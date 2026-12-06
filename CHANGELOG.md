# Changelog

This changelog covers the extension, the command line and the embeddable viewer (npm package `markdown-design-doc-viewer-embed`). The desktop app has its own version and [changelog](desktop/CHANGELOG.md).

## Unreleased

- Team rules check the names of the systems with a vocabulary in the `.mdddrc.json` (`vocabulary.terms`, each with its `name` and `aliases`): the names drawn for the participants of the sequence diagrams (after `as`, not the ids before it; `vocabulary.participant`), and the aliases written in the labels of the arrows and in the headings (`vocabulary.alias`). In VS Code, a quick fix replaces an alias with its name, together with what is linked to it by the same text (the heading of the arrow, its other arrows, the `%% @ref`s to it and the `#fragment` links of the document), and is not offered when the links would change. `trace.change` gives the values `change` of `<!-- trace: … -->` can have (`trace.change`). See [Team rules](README.md#team-rules-mdddrcjson).
- Keep quoted values containing commas together in inline front matter lists, and decode the escaped quotes (`''` in single quotes, `\"` in double quotes) of quoted front matter values, also in block lists. Team rules check headings inside lists and quotes with `scope: "headings"` and require distinct headings in sequence with `order: true`.
- Check the design documents with the rules of the team in a `.mdddrc.json`, the nearest one to each document up to the workspace folder: the required keys and the values of the front matter, the chapters and their order, the columns of the tables of each kind (the new table option `kind=`) and their empty cells, and patterns of words (in the whole text, outside the detailed design, or in the headings), with schemas chosen by the front matter. What breaks them is shown at the top of the preview and in the Problems panel with the rule as the code of the problem, and reported by `md-design-doc export` (with `--strict`, it fails). `--config <file>` and `--no-config` choose the rules of the command line, and the `config` option gives them to the embeddable viewer. VS Code completes and checks the `.mdddrc.json` with its JSON Schema. See [Team rules](README.md#team-rules-mdddrcjson).
- Diagrams with `%% @link-headings` written one right after the other, such as a sequence diagram and a flowchart of the same process, are linked to the same steps after them and shown in tabs, also in exported HTML (printed one after the other). Clicking a step whose items are only in the diagram of another tab switches to it. Headings no diagram of the group is linked to get a "not in diagrams" mark. The guide for AI (and the Agent Skill) suggests it for processes with many branches. See [Sequence diagrams and flowcharts in tabs](README.md#sequence-diagrams-and-flowcharts-in-tabs).
- A node of a flowchart, an ER diagram or a state diagram that is highlighted (when it or its step is hovered) or at the cursor of the editor no longer has its label in bold, which could wrap the label again or cut it.
- In VS Code, a quick fix removes at once the numbers of all the step headings of a document that differ from the numbers of their arrows. It is offered with the quick fix of each heading when there are several. See [Writing linked documents](README.md#writing-linked-documents).
- The quick fixes that remove the numbers of headings rewrite the `#fragment` links of the document to the new anchors of the headings, instead of breaking them. They are not offered when the links cannot be kept, for example when a link to an `id` written in HTML would lead to a heading instead. Links from other documents are not rewritten.
- The table of contents marks the headings whose sections have a TODO, an OMIT or a `change`, also in exported HTML. In VS Code, the design doc list shows the numbers of TODOs and changes of each document, and the new **Traceability** view of the Explorer lists the TODOs, omissions, changes and requirements of the workspace, opening each in the editor or the preview. See [Finding open questions and omissions](README.md#finding-open-questions-and-omissions).
- Declare TSV or CSV source ledgers with `trace-sources` to check `src` IDs and see their descriptions by hovering over a heading. `md-design-doc trace` reports documented, omitted and uncovered processes across the input documents.

- Run `md-design-doc trace` to report requirements, open questions, changes and omissions with links across multiple design documents. The command writes Markdown, CSV or JSON and runs without Chrome. See [Traceability reports](docs/cli.md#traceability-reports).
- Add requirement, source process and change badges below headings with `<!-- trace: … -->`. `[!TODO]` and `[!OMIT]` blockquotes show open questions and reasons for omissions in the preview and exported HTML. Invalid annotations and undeclared requirement references are reported as warnings, including in the CLI. See [Traceability](README.md#traceability).
- In a sequence diagram, `%% @ref-pair <heading>` links a call and its return to the same heading. The preview warns when the call or return is missing. VS Code completes the directive and heading and offers quick fixes for a missing heading.
- The `detail=` table option folds some columns of a table, such as validation rules, as detailed design, shown with a button in the header. The columns follow **Show Details** / **Hide Details** (`mdDesignDoc.showDetails`), the button of exported HTML and `--details`, are printed, and are left out by `--no-details`. While comparing revisions, deleted text and rows follow the folding of the table's detail columns. See [Tables of items](README.md#tables-of-items).
- A sequence diagram of a long sequence split into several that starts with `autonumber N` (N above 1) is checked against the sequence diagram before it: when N does not continue its numbers, a warning is shown (in the Problems panel too, with a quick fix that changes N, and on the command line). In a document with such a diagram, the range of the numbers of each numbered sequence diagram is shown above it, in the preview and in exported HTML. See [Splitting a long sequence](README.md#splitting-a-long-sequence).
- `autonumber N` without a step numbers the arrows after it by 1 again, as mermaid does, also after `autonumber N S` with another step: the numbers of these arrows are no longer miscounted when checked against the numbers of their headings.
- The `group` table option makes rows with a single nonempty cell into foldable headings with row counts. It works with `level=` and `merge=` and in exported HTML. See [Tables of items](README.md#tables-of-items).
- The table of contents also lists h4 and h5 headings.
- The table of contents now excludes headings inside SVGs, including heading tags used in Mermaid diagram labels.
- Export only the basic design with **Export Design Doc as HTML without Details**, `--no-details` on the command line, or `omitDetails` of `exportHtml` in the embeddable viewer. The title and table of contents use the remaining headings. Arrows and Markdown links to omitted headings lose their links, and links to the remaining footnotes follow their new numbers. The CLI checks wireframe selectors throughout the document. See [Folding the detailed design](README.md#folding-the-detailed-design).

## 1.5.8

- The ranges of the detailed design are folded into bars, so that a design document that also holds parts of the detailed design for its implementation reads at the level of the basic design: `<!-- detail -->` … `<!-- detail:end -->`, or `<!-- detail -->` right before a heading for its section. `<!-- detail: label -->` names the bar, which also shows the number of lines folded. Click a bar to open its range; **Show Details** / **Hide Details** in the preview's title bar (the setting `mdDesignDoc.showDetails`) opens or folds them all. A range is opened when you go to what it holds (a linked arrow, the table of contents, a link to a heading). The ranges that cannot be told are reported as warnings. On GitHub, the whole text is shown. See [Folding the detailed design](README.md#folding-the-detailed-design).
- HTML export: the ranges of the detailed design are folded (open with `mdDesignDoc.showDetails`, or `--details` on the command line), with a button at the bottom right of the page that opens and folds them all. Printing prints them all. Embeddable viewer: `showDetails` (also for `exportHtml`).
- In the step descriptions beside a diagram, the highlighted section of a step ends before a `<details>` that holds the heading of another step, instead of taking it in.
- Detail markers inside raw HTML or ranges that split a raw HTML element produce a warning. The affected text is shown as written.
- While comparing with Git history, the bar of a folded range of the detailed design shows the numbers of the blocks added, changed and deleted in it, and the buttons that go to the next and previous changes open the range of the change they go to (also in exported HTML).
- The editor completes `detail`, `detail: label` and `detail:end` after `<!-- ` at the start of a line.
- Renaming a detail heading or label keeps its open or closed state. Deleted basic design stays visible outside folded ranges in Git comparisons. A labeled marker followed by text on the same line leaves that text in the document.
- The context menu of a document in the **Design Docs** view of the Explorer has **Export Design Doc as HTML**, and **Copy Path** and **Copy Relative Path** as in the Explorer.

## 1.5.7

- Embeddable viewer: `restrictHtml` restricts the raw HTML of the document to what does not reach the page of the app, for documents written by others than the user of the app: without `<style>`, `<link>`, `<meta>`, `<base>`, forms, image maps and `<dialog>`, with only the alignment of the table cells left of the `style` attributes and only the classes of the viewer left of the `class` attributes, with the other ids prefixed, and without adding the `@font-face` rules of the wireframes to the page. `exportHtml` takes it too. See [Options](docs/embed.md#options).
- The links of image maps (`<area href>`) in a document open as its other links do, a link clicked with the middle button opens as with the left one, and the forms in a document are no longer submitted.
- **Export Design Doc as HTML** no longer embeds an image that is a symbolic link to a file outside the folder of the document and the workspace (it is linked instead), as the command line does.
- The preview (and the embeddable viewer) no longer goes on rendering the diagrams of a version of the document replaced by a newer one while typing, so that the newer one shows sooner.
- While typing, the preview and the diagnostics share their work on the document: it is parsed twice instead of four times, and the files of its wireframes are read again only when they change. A hidden preview is updated when it is shown, and saving a document without a change no longer renders its preview again. The list of the design docs no longer parses the whole of the Markdown files that are not design docs.
- The preview (and the embeddable viewer) is lighter: a wireframe that did not change is not parsed and styled again at each update, moving the pointer over the same arrow or step no longer highlights it again, dragging the boundary of the columns updates them once a frame, and a change of the options of the view only (the table of contents, the width of the content…) no longer renders the diagrams again. The SVGs of the diagrams are also kept by the font of the page.
- Embeddable viewer: the files of the wireframes are read once, and not again when the Markdown changes, while `readFile`, `baseUrl` and `documentId` stay the same; give another `readFile` to read them again. The document is parsed once for each render. See [Options](docs/embed.md#options).

## 1.5.6

- The Agent Skill has a revision, raised each time it changes, in the front matter of its SKILL.md (`metadata.revision`), so that a copy installed in any way (by the extension, from the zip of a release, or by another tool) can be told older or newer.
- The extension also offers to update the older copies of the Agent Skill in `~/.claude/skills` and the `.claude/skills` of the workspace folders that it did not install (unzipped from a release, for example), once for each revision, and overwrites them after asking. It no longer offers to update a copy newer than its skill, and **Install Agent Skill for AI...** asks before replacing one.
- Embeddable viewer: the package has the Agent Skill (`markdown-design-doc-viewer-embed/skill`: its name, revision and files), for an app that installs it without a network, such as an MCP server. See [Agent Skill](docs/embed.md#agent-skill).

## 1.5.5

- Embeddable viewer: `createDesignDocList` and the React component `DesignDocList` show a list of design documents given by the app, the same as the list of the design docs of the extension and the desktop app: a table for each folder with the version, product, status and updated date of their front matter, a search box and sortable columns. The header of the file names, the texts and the order can be changed, and a click on a title goes to `onOpenLink`. See [Listing design documents](docs/embed.md#listing-design-documents).
- Embeddable viewer: `compareWith` (the Markdown of another version of the document) shows the document with its differences from that version, the same as the comparison with a Git revision of the extension: the blocks added, changed and deleted, the words changed, the diagrams before the change, and the bar with the number of changes and buttons to go from one to the next. `compareLabel` names the version on the bar, and `onCloseDiff` is called when the bar is closed. `exportHtml` takes them too. See [Showing the differences from a version](docs/embed.md#showing-the-differences-from-a-version).

## 1.5.4

- Embeddable viewer: `exportHtml` (`markdown-design-doc-viewer-embed/export`) exports a design document to a single HTML file, the same as the extension's **Export Design Doc as HTML** and the command line's, with its diagrams rendered in the page. See [Exporting to an HTML file](docs/embed.md#exporting-to-an-html-file).

## 1.5.3

- Long labels of the arrows of the sequence diagrams are now broken into lines at 40 characters by default (it was 30), a full-width one counting as 2. The width is set with `mdDesignDoc.messageWrapWidth` (`--message-wrap-width` of the command line, `messageWrapWidth` of the embeddable viewer).
- The labels of the arrows of the sequence diagrams that are linked to steps, and the text of the notes that jump with `%% @goto`, are no longer underlined with dots, which made them hard to read.

## 1.5.2

- Sequence diagrams marked with `%% @link-headings`: a note can jump to a label of another sequence diagram of the same document with `%% @goto <label>`, so that a long sequence can be split into several diagrams that point to where they continue. A label of the diagram itself comes first, and a jump to a label that more than one other diagram has is reported. The **↩** button and the label go back to the other diagram. See [Splitting a long sequence](README.md#splitting-a-long-sequence). The [authoring guide for AI assistants](docs/ai-authoring-guide.md) and the Agent Skill tell when to split a sequence, and how to continue in the next diagram or join another one in the middle.
- Long labels of the arrows of the sequence diagrams are broken into lines, so that they no longer widen the diagram and make it smaller. The width is set with `mdDesignDoc.messageWrapWidth` (`--message-wrap-width` of the command line, `messageWrapWidth` of the embeddable viewer) (30 characters by default, a full-width one counting as 2; 0 does not break them). A label with `<br>` is shown as written.

## 1.5.1

- Exported HTML files: the boundary between a diagram and its steps side by side can be dragged to resize the columns, and double-clicked to reset them, as in the preview. The width is not kept when the file is opened again.
- The boundary between a diagram and its steps side by side can be moved with the keyboard, in the preview and in exported HTML: focus it with Tab, move it with the arrow keys (Home and End to the narrowest and the widest), and press Enter to reset it.

## 1.5.0

- Sequence diagrams marked with `%% @link-headings`: a note that only has a circled letter (`Note over S: Ⓑ`), or a branch whose condition starts with one (`else Ⓒ Error`), labels that place, and a note with the letter in its text (`HNY90000 → 503 → Ⓒ Error response`) jumps to it. The label note is shown as a small badge and the jumping note like a link: hovering it highlights the branch, and clicking it scrolls the diagram there, flashes the branch and highlights the step of its first linked arrow, with a button next to the label to go back. `%% @anchor <label>` and `%% @goto <label>` name labels and jumps with any text. Labels defined twice and `@goto` to unknown labels are reported as warnings. See [Notes that jump to a branch](README.md#notes-that-jump-to-a-branch). The [authoring guide for AI assistants](docs/ai-authoring-guide.md) and the Agent Skill tell how to write them.
- The viewer can be embedded in a web app: the new npm package [markdown-design-doc-viewer-embed](https://www.npmjs.com/package/markdown-design-doc-viewer-embed) has a React component (`DesignDocViewer`) and a function for any page (`createViewer`) that show a design document in an element of the page, with the diagrams linked to their steps, the wireframes, the table of contents and the light and dark themes of the preview. It can be imported on a server (Next.js, for instance), and keeps its look on a page with a CSS reset in a cascade layer, such as the preflight of Tailwind CSS v4. See [Embedding in a web app](README.md#embedding-in-a-web-app).
- Diagrams no longer show half-drawn for a moment at the top left of the preview while they are rendered.

## 1.4.1

- The extension comes with the Agent Skill for AI assistants: GitHub Copilot in VS Code (1.109 or later) can use it as soon as the extension is installed, and the new command **Install Agent Skill for AI...** copies it into the skills folder of Claude Code (`~/.claude/skills` or a workspace folder's `.claude/skills`) or of another assistant. When an update of the extension has a newer skill, it offers to update the copies it installed. See [Writing with AI](README.md#writing-with-ai).
- A step heading numbered by hand (`### 3. Fetch user`) whose number differs from that of an arrow linked to it (with `autonumber`) is reported in the Problems panel, with a quick fix that removes the number. Numbering the steps with `autonumber` instead of in the headings is now recommended in the README and the guide for AI agents (Agent Skill).
- Updated the bundled mermaid (12.3.0), KaTeX (0.18.10, used by mermaid for math), markdown-it (15.0.3) and DOMPurify (3.4.17) for their security fixes: slow rendering of some Markdown (a long multi-line link reference definition, or inline HTML), and bypasses of the HTML sanitizer.

## 1.4.0

- ER diagrams (`erDiagram`) and state diagrams (`stateDiagram` / `stateDiagram-v2`) marked with `%% @link-headings` are linked to the headings after them like flowcharts: each entity (by its alias, or its name) and each state (by its description, or its id; composite states included) is linked to the heading with the same text, or to the one of a `%% @ref` above the line defining it, for example to put the definition of each table or the description of each state beside the diagram. Hovering and clicking highlight and scroll both ways, entities and states without a heading are faded, headings without one get a "no entity" / "no state" mark, and the Problems panel, quick fixes and `@ref` completion work as for flowcharts. With `direction LR` / `RL`, the headings are shown below the diagram. See [examples/er-diagram.md](examples/er-diagram.md) and [examples/state-diagram.md](examples/state-diagram.md).
- Wireframes: a screen mock-up written as an HTML file is put into a document like an image (`![Sign-in](screens/login.html)`, a link alone in a paragraph at the top level, or `[![Sign-in](screens/login.png)](screens/login.html)` with an image GitHub shows instead), and shown in a frame with its own styles as in a browser (its text can be selected and copied, also when it is shown full screen with the button at its top right, where the space around the page is dragged, or the page with Space held, to pan it), with the number of each part (`data-item="<number>"`). With `<!-- wireframe: link-headings -->` before it, it is put beside the headings and item tables after it, and its parts are linked to the headings numbered like them (or to the heading of `data-ref`) and to the rows with their number in the column of the new table option `item=`: hovering and clicking highlight and scroll both ways, and parts, headings and rows without a counterpart are marked and reported in the Problems panel. `width=<pixels>` lays the page out at a fixed width scaled to the column, and `stacked` puts the descriptions below it. Its local style sheets and images are embedded into exported HTML. See [examples/wireframe.md](examples/wireframe.md).
- Wireframes can be numbered without `data-item` in their HTML: `item.<number>="<CSS selector>"` in their options (which may span several lines) numbers the elements matching the selector, and a selector that matches nothing is noted below the wireframe (a warning of the command line's export, which fails with `--strict`). Their `:root` rules, `@font-face` and `@property` (e.g. of Tailwind CSS) work as in a browser.
- The command line's new `capture` command writes a screen of a running web app (on its development server, for example, also a single-page app that its scripts draw) as the HTML file of a wireframe: the page as headless Chrome shows it, without its scripts, with the styles that apply to it (also those added by scripts) laid out for the window it was captured in, and its images and fonts embedded. `--fill`, `--click`, `--hover` and `--press`, or a Playwright script (`--script`), prepare the page before it is captured, to show an error message or a dialog, and `--storage-state` opens it signed in. See [Capturing screens](docs/cli.md#capturing-screens).
- Fixed local images written as HTML `<img>` tags (for example `<img src="images/a.png" width="49%">`) not showing in the preview and not being embedded in exported HTML.
- Fixed the comparison with a Git revision (in the preview, exported HTML and `--diff-base`) taking a very long time on an HTML block of many comments followed by something else. Text after the end of a comment (`<!-- a --> b`) is no longer taken as part of it there.

## 1.3.0

- Exported HTML has the table of contents of the preview too: hover the short lines at the right edge of the page to open the headings (h1–h3) and jump to one. It follows `mdDesignDoc.toc`, can be left out with `--no-toc` on the command line, and is not printed. The `index.html` of `--index` has none.

## 1.2.0

- The margin at the top of the preview, above the box of the document header, is no longer scrolled out of view when the editor is scrolled to the top.
- The title bar of the design doc list (`Show Design Docs`) has the light / dark button too, and its search box takes the colors of the theme chosen with it instead of VS Code's. The search box of the exported `index.html` has the same colors as the one of the light theme.
- `Export Design Doc as HTML` exports the differences from a Git revision while the preview is compared with it (`Compare Design Doc with Git Revision...`), marked as in the preview. A bar at the bottom of the exported page tells the date of the revision ("Compared with the version of …", without its commit, which tells little to the readers), goes from one change to the next, and hides or shows them.
- The command line's `--diff-base <rev>` exports each document with its changes since the git revision `<rev>` (a tag, a commit or a branch); a document the revision does not have is shown as all added. The bar of the page tells the date of the revision. With `--index`, `index.html` has a column of the changes of each document (their numbers, new, or no changes).

## 1.1.0

- `Show Design Docs` lists the design documents of the workspace (`type: design_doc` in their front matter) in a table of their titles, file names, versions, products, statuses and update dates, by folder, with a search box and sortable columns. Clicking a title opens its preview, and the list follows the files added, changed and deleted. The **Design Docs** view of the Explorer shows them as a tree of their titles, with their version and status.
- The command line's `--index-design-docs` lists only the design documents in `index.html`, and `index.html` has the same search box and sortable columns.
- `Compare Design Doc with Git Revision...` (the history button in the preview's title bar, also in its context menu) lists the commits of the document and shows its differences from the one chosen in the preview: the blocks added, changed and deleted are marked with green, blue and red bands, the words changed are highlighted in the changed blocks, and the old version of a changed diagram is shown folded below it. The bar at the bottom goes from one change to the next, and closes the comparison. The differences follow the edits of the document, saved or not. It needs Git.
- The [website](https://playree.github.io/markdown-design-doc-viewer/) ([日本語](https://playree.github.io/markdown-design-doc-viewer/ja/)) on GitHub Pages introduces the extension, the app for Windows, macOS and Linux, the command line and the Agent Skill. The sample design document exported to HTML has moved to [/sample/](https://playree.github.io/markdown-design-doc-viewer/sample/) ([日本語](https://playree.github.io/markdown-design-doc-viewer/ja/sample/)).
- ThirdPartyNotices.txt, in the extension and the npm package, includes the licenses and copyright notices of the npm packages bundled into them (mermaid, markdown-it, DOMPurify, highlight.js and the packages they use).
- The top of the preview has a small margin, so that the first element (such as the box of the document header) does not touch the top edge.
- Tables of items: an HTML comment before a table (`<!-- table: level=Level merge=Item,"Physical name" -->`) shows two or more columns in one cell (such as the item name and the physical name), and the rows as a tree of the levels in a column, which is hidden: indented with lines, the rows with children emphasized and foldable, and the parents and children of the row under the pointer highlighted. Elsewhere, such as on GitHub, it stays a plain table. A button at the right of the header row shows the table as it is for a while (also in exported HTML). Options that cannot be applied are reported as warnings. The highlight can be turned off with `mdDesignDoc.tableTreeHighlight` (`--no-table-tree-highlight` on the command line). See [examples/message-definition.ja.md](examples/message-definition.ja.md) for a sample in Japanese. The [authoring guide for AI assistants](docs/ai-authoring-guide.md) and the Agent Skill tell how to write them.

## 1.0.0

- The [authoring guide for AI assistants](docs/ai-authoring-guide.md) and the usage of the command line are packaged as an Agent Skill, attached to each release: [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip). Upload it to Claude, or unzip it into the skills folder of Claude Code or another assistant, and it is used when the assistant is asked to write a design document, in English or in Japanese.
- The [authoring guide for AI assistants](docs/ai-authoring-guide.md) tells how to use footnotes for side notes, and folded `<details>` sections for content that does not need to be read every time, such as the change history.
- The command line can write a list of the exported documents with `--index`: `index.html` in the output folder, with a table for each folder of the documents' titles (linked), file names, and the `version`, `product`, `status` and `updated` of their front matter. Its title is set with `--index-title`.
- A sample design document exported to HTML is published on GitHub Pages ([English](https://playree.github.io/markdown-design-doc-viewer/), [Japanese](https://playree.github.io/markdown-design-doc-viewer/ja/)), to try the arrow ⇔ heading highlighting, sticky table headers and footnote popups in a browser.

## 0.5.0

- The HTML export runs from the command line too, to convert documents in CI or in a batch: `npx markdown-design-doc-viewer export docs -o site`. The diagrams are rendered with headless Chrome, link warnings are reported (as annotations in GitHub Actions), and `--strict` fails on them.
- Footnotes (`text[^1]` and `[^1]: note`) are rendered, with links between the references and the notes gathered at the end of the document. Hovering a reference shows its note in a popup.
- The header of a design document (`type: design_doc`) is a box with the title on the left and the main entries on the right, separated by lines.
- The preview can be shown in light or dark regardless of VS Code's color theme. The button in the preview's title bar switches it to the other of light and dark, and pressing it again makes it follow VS Code again. The choice is saved in `mdDesignDoc.theme` (`auto` / `light` / `dark`).

## 0.4.0

- With `type: design_doc` in the YAML front matter, the document's `title`, `version`, `product`, `status` and `updated` are shown as a header at the top of the preview, with the other entries in a table folded below it (closed by default).
- The header row of a long table stays at the top of the preview while scrolling through the table (also in exported HTML). It can be turned off with `mdDesignDoc.stickyTableHeader`.
- The arrow numbers shown at the start of linked headings with `autonumber` can be hidden with `mdDesignDoc.headingNumbers`.
- GitHub alerts show the icon of their kind before the title, as on GitHub.
- Images open full screen when clicked, to zoom and pan them like diagrams. Images in a link still open the link.
- In a wide preview, the text is kept in a centered column up to 1280px wide. Diagrams shown beside their steps still use the whole width. The button in the preview's title bar switches the text back to the full width, and the choice is saved in `mdDesignDoc.limitContentWidth` (also applied to exported HTML).

## 0.3.0

- Breaking: the marker is renamed to fit any diagram kind: `%% @seq-notes` → `%% @link-headings`, and `<!-- seq-notes:end -->` → `<!-- link-headings:end -->`. The old names are no longer recognized: diagrams with only the old marker are shown as plain diagrams, and the old markers are reported as warnings so that you can replace them.
- Flowcharts (`graph` / `flowchart`) can be linked to their step headings like sequence diagrams: each node is linked to the heading with the text of its label, or with `%% @ref` above the line defining it. Horizontal flowcharts (`LR` / `RL`) are always shown above their steps instead of beside them.
- `mdDesignDoc.diagramLook` switches the mermaid diagrams to the flat `classic` look, without the shadows of mermaid's default `neo` look.
- YAML front matter is shown at the top of the preview as a table of the document's metadata (title, version, status...). It can be hidden again with `mdDesignDoc.frontMatter`.
- `Ctrl+F` / `Cmd+F` searches the preview.
- In the editor, `%% @ref ` completes the headings of the overview, and the missing-link diagnostics have quick fixes: write a `@ref` to a heading without an arrow, add a heading for the arrow, or fix a broken `@ref`.
- `Export Design Doc as HTML` writes the document to a single HTML file to share or print to PDF from a browser, with the diagrams rendered, images embedded and the arrow ⇔ heading highlighting working.
- Collapsible `<details>` sections are shown in a box, with a chevron that turns when opened and a pointer cursor on the summary, so that they look clickable.
- Diagrams can be opened full screen with the button shown when hovering them, then zoomed with the wheel and panned by dragging.
- Link warnings, arrows without a heading and headings without an arrow are reported in the Problems panel for open Markdown files, even when no preview is open. It can be turned off with `mdDesignDoc.diagnostics`.
- Added an [authoring guide for AI assistants](docs/ai-authoring-guide.md) to copy into `CLAUDE.md`, `AGENTS.md` or similar instructions files.

## 0.2.0

- Renamed to **Markdown Design Doc Viewer** (extension ID `playree.markdown-design-doc-viewer`). It is published as a new extension, so uninstall Markdown Sequence Side Notes and install this one.
- Breaking: settings, commands and the custom editor are renamed from `seqNotes.*` to `mdDesignDoc.*` (for example `seqNotes.splitMinWidth` → `mdDesignDoc.splitMinWidth`, and `seqNotes.editor` → `mdDesignDoc.editor` in `workbench.editorAssociations`). Update your settings accordingly. The document syntax (`%% @seq-notes`, `%% @ref`, `<!-- seq-notes:end -->`) is unchanged.
- Hovering the right edge of the preview opens a table of contents (h1–h3) that jumps to the heading on click. It can be turned off with `mdDesignDoc.toc`.
- The × button temporarily hides the warnings at the top of the preview; they are shown again when they change.
- Warnings, marks and tooltips in the preview follow the VS Code display language (English and Japanese).
- YAML front matter is hidden instead of being rendered as a heading. Code blocks are syntax highlighted, and GitHub alerts and task lists are rendered.
- With `autonumber`, linked headings show the arrow's number. Numbered headings such as `## 3. Fetch user` link to the arrow `Fetch user`.
- Arrows without a linked heading are shown faded, and headings at the level of the linked ones without an arrow get a "no arrow" mark.

## 0.1.0

Initial release.

- Side-by-side preview of mermaid sequence diagrams marked with `%% @seq-notes` and the step descriptions (headings) that follow them, with a line between linked steps. Falls back to the normal vertical layout on narrow panes.
- Arrow ⇔ heading links by matching arrow labels with headings, or explicitly with `%% @ref`. `<!-- seq-notes:end -->` ends the description column. Unresolved links and `@ref` in unmarked diagrams are reported as warnings.
- Editor sync: the preview follows the editor's scroll position and cursor, and double-clicking in the preview jumps to the source line.
- The preview can also be opened as a custom editor from "Reopen Editor With..." and set as the default editor for Markdown files.
