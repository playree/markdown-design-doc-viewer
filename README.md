# Markdown Design Doc Viewer

[![CI](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml)
[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version/playree.markdown-design-doc-viewer.svg)](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)
[![Visual Studio Marketplace Installs](https://vsmarketplacebadges.dev/installs/playree.markdown-design-doc-viewer.svg)](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English | [日本語](README.ja.md) | [Website](https://playree.github.io/markdown-design-doc-viewer/)

A viewer for design documents written in Markdown. Its main feature shows **mermaid sequence diagrams and flowcharts side by side with their step descriptions**.
Each arrow (or flowchart node) in the diagram is linked to a heading in the description, so you can jump back and forth between them. ER diagrams and state diagrams can be linked to their headings too.

![Hovering an arrow of the sequence diagram highlights its step on the right, clicking it scrolls to the step, and hovering a heading highlights its arrow](images/demo.gif)

**[Live sample](https://playree.github.io/markdown-design-doc-viewer/sample/)**: a design document exported to HTML ([examples/screenshot.md](examples/screenshot.md)). Hover the arrows and headings to try the highlighting in your browser.

## Quick start with AI

1. Install the extension from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer).
2. Run **Markdown Design Doc Viewer: Install Agent Skill for AI...** from the Command Palette, and choose `~/.claude/skills` (for Claude Code). GitHub Copilot in VS Code needs no setup: the extension comes with the skill.
3. Ask the AI assistant to write a design document, for example "Write a design document of the login feature". Open it in the preview to see its diagrams beside their steps.

For other assistants, or without VS Code, see [Writing with AI](#writing-with-ai).

## Features

- **Side-by-side layout** — when the preview is wide enough, the diagram stays on the left (sticky) while the descriptions scroll on the right, with a line between linked steps. On narrow panes it falls back to the normal vertical layout.
- **Arrow / node ⇔ heading links** — hover or click an arrow (or a flowchart node, an ER diagram entity, a state or a part of a wireframe) to highlight its description, or click a heading to find it in the diagram. A sequence diagram and a flowchart written one right after the other can share their steps, shown in tabs (see [Sequence diagrams and flowcharts in tabs](#sequence-diagrams-and-flowcharts-in-tabs)).
- **Notes that jump** — in a sequence diagram, a note like "503 → Ⓒ" that points to a branch labeled Ⓒ is shown like a link: hover it to highlight the branch, click it to scroll there (and to its step), and go back with the button next to the label (see [Notes that jump to a branch](#notes-that-jump-to-a-branch)).
- **Editor sync** — the preview follows the editor's scroll position and cursor (an arrow or node is highlighted when the cursor is on its line). Double-click in the preview to jump to the source line.
- **Plain Markdown** — the link syntax is made of mermaid comments and HTML comments, so the same file still renders correctly on GitHub and in the built-in Markdown preview.
- **Design document friendly** — YAML front matter is shown as a table of the document's metadata (title, version, status...), or as a header with `type: design_doc` (see below), code blocks are syntax highlighted, and GitHub alerts (`> [!NOTE]`), task lists (`- [ ]`) and footnotes (`[^1]`, whose note pops up when hovering the reference) are rendered.
- **Sticky table headers** — when scrolling through a long table, its header row stays at the top of the preview, so you can always see which column is which. It works in exported HTML too, and can be turned off with `mdDesignDoc.stickyTableHeader`.
- **Tables of items** — in tables of the items of a message, a file or a screen, a comment before the table shows two columns (such as the item name and the physical name) in one cell, and the rows as a tree of their levels: indented with lines, the parents emphasized and foldable, and the parents and children of the row under the pointer highlighted. Elsewhere, such as on GitHub, it stays a plain table (see [Tables of items](#tables-of-items)).
- **Folding the detailed design** — the parts of a design document written for its implementation (validation rules, SQL, error codes…) can be marked with comments, and are folded into bars that open them when clicked, so that the document reads at the level of the basic design. Columns of a table can be folded the same way. A button in the preview's title bar opens and folds them all. On GitHub, the whole text is shown (see [Folding the detailed design](#folding-the-detailed-design)).
- **Team rules** — a `.mdddrc.json` checks the design documents with the rules of a team: the keys and values of the front matter, the chapters and their order, the columns of the tables of each kind (such as the items of a message), patterns of words, the names of the systems (a vocabulary with their aliases) and the error codes, with schemas chosen by the front matter. What breaks them is shown with the other warnings, in the Problems panel and by the command line, which also writes a new document from them (see [Team rules](#team-rules-mdddrcjson)).
- **Traceability** — a comment after a heading shows the requirements, source processes and change of its section as badges, and `> [!TODO]` / `> [!OMIT]` show open questions and reasons for omissions. The table of contents marks them, the **Traceability** view of the Explorer lists them across the workspace or in the current file, and the command line reports them for several documents (see [Traceability](#traceability)).
- **Wireframes** — screen mock-ups written as HTML files (or screens of a running app captured with the command line) are put into the document like images, with a number on each of their parts. Beside the headings and the rows of an item table numbered like them, their parts are linked to them like the arrows of a diagram (see [Wireframes](#wireframes)). On GitHub, an image you choose (or a link to the HTML file) stands for them.
- **Resizable** — drag the boundary between the columns to resize them; double-click it to reset. It can also be focused with Tab and moved with the arrow keys (Enter resets it). It works in exported HTML too. In a wide preview, the text is kept in a centered column up to 1280px wide; the button in the preview's title bar switches it to the full width and back.
- **Light / dark theme** — the preview follows VS Code's color theme by default. The button in the preview's title bar switches it to the other of light and dark (for example, to read a document in light while the editor stays dark), and pressing it again makes it follow VS Code again. The choice is saved in `mdDesignDoc.theme`.
- **Table of contents** — hover the short lines at the right edge of the preview to open a table of contents (h1–h5) and jump to a heading. The highlighted line shows where you are. It works in exported HTML too.
- **Diagram and image zoom** — hover a mermaid diagram and click the button at its top right to show it full screen. Scroll the wheel to zoom, drag to pan, double-click to fit it again and press Esc to close. Clicking a linked arrow closes it and shows the step. Images open the same way when clicked (except images in a link, which open the link).
- **Compare with Git history or another file** — `Markdown Design Doc Viewer: Compare Design Doc with Git Revision...` lists the commits of the document and shows its differences from the one you choose in the preview, and `Markdown Design Doc Viewer: Compare Design Doc with Another File...` shows its differences from another Markdown file you choose, such as an earlier design document, one written by AI or a revised copy. Both are in the menu of the history button in the preview's title bar and in its context menu. The blocks added, changed and deleted are marked with green, blue and red bands, the words changed are highlighted in the changed blocks, and the previous version of a changed diagram or wireframe is shown folded below it when available. Only Markdown changes appear in the diff. Both versions use the current HTML when they reference a wireframe at the same path. The bar at the bottom shows what the document is compared with (the commit, or the name of the file), goes from one change to the next, and closes the comparison. The differences follow the edits of the document and of the other file, saved or not. The comparison with Git history needs Git (the one of the setting `git.path`, or on the PATH). The images and wireframes of the deleted and old blocks are looked up from the folder of the document: those of a file in another folder may not be shown when their paths are relative. In the desktop app, use the **History** tab of the sidebar to compare with Git history.
- **Design doc list** — `Markdown Design Doc Viewer: Show Design Docs` lists the design documents of the workspace (`type: design_doc` in their front matter) in a table of their titles, versions, statuses and update dates, with a search box and sortable columns. The **Design Docs** view of the Explorer shows them as a tree (see [Design doc list](#design-doc-list)).
- **Find** — press `Ctrl+F` (`Cmd+F` on macOS) in the preview to search it.
- **HTML export** — `Markdown Design Doc Viewer: Export Design Doc as HTML` (also in the context menus of the preview and of the **Design Docs** view) writes the document to a single HTML file, with the diagrams rendered in the light theme and local images embedded (like the preview, only images in the document's folder and the workspace; others stay links). The side-by-side layout and the arrow ⇔ heading highlighting work in the browser too, and printing lays it out vertically, so you can print it to PDF from the browser. Warnings and missing-link marks are left out. While the preview is compared with a Git revision or another file, the differences are exported too, marked as in the preview, with a bar to go from one change to the next and to hide or show them, so that the readers of the latest version can see what changed. It also runs from the command line for CI and batch conversions (see [Command line (CI)](#command-line-ci)), where `--diff-base <revision>` exports the differences from a tag or a commit, and `--diff-with <file>` those from another file. `Markdown Design Doc Viewer: Export Design Docs as HTML...` (also in the `…` menu of the **Design Docs** view and in the context menu of its folders) exports all the design documents of the list, or of a folder, at once to a folder you choose (see [Design doc list](#design-doc-list)). The Markdown links to other design documents (`[Order](order.md#register-order)`) lead to their HTML files: exported one by one, to the file each one is exported to by default (next to it, with `.html` instead of `.md`); exported together (also on the command line), to the files of the documents exported with it. The other Markdown links to local files lead to them from where the HTML file is written. Links written in HTML are left as they are. Opened at a heading (`order.html#register-order`), an exported file scrolls to it.

![Task lists, GitHub alerts and a collapsible section in the preview](images/screenshot-markdown.png)

## Usage

Open a Markdown file and click the preview icon in the editor title bar, or run one of these commands from the Command Palette:

- `Markdown Design Doc Viewer: Open Design Doc Preview to the Side`
- `Markdown Design Doc Viewer: Open Design Doc Preview`

It can also be opened in place of the text editor: choose **Design Doc Preview** from **Reopen Editor With...** (the editor picker at the top right of the tab bar). To always open Markdown files with it, pick "Configure default editor for '*.md'" in that list, or add this to your settings:

```json
"workbench.editorAssociations": { "*.md": "mdDesignDoc.editor", "*.markdown": "mdDesignDoc.editor" }
```

A link to another Markdown document (`[Order](order.md#register-order)`) opens its preview in the same editor group (or shows the one already open), at the heading of the fragment, if any. A link to a line (`order.md#L10`) or to a file that does not exist opens in the editor, as before.

## Writing linked documents

````markdown
---
type: design_doc
title: Login Feature Design
version: 1.0
product: Example
status: Draft
updated: 2026-10-11
---

# Login Feature Design

## Sequence

```mermaid
%% @link-headings
sequenceDiagram
    Auth->>DB: Fetch user
    %% @ref Issue token
    Auth-->>API: Return access token
```

## Steps

### Fetch user

Look up the user by id.

### Issue token

Issue a JWT valid for one hour.

<!-- link-headings:end -->
````

| Syntax | Meaning |
|---|---|
| `%% @link-headings` | Required. Marks the diagram (a sequence diagram, a flowchart, an ER diagram or a state diagram) to be linked to and shown side by side with its descriptions. Write it anywhere inside the mermaid block. |
| Arrow label equals a heading | `Auth->>DB: Fetch user` links to the heading `Fetch user` automatically. |
| Numbered heading | `### 3. Fetch user` also links to `Fetch user` (`3.`, `3)`, `(3)`, `③`, `1.2.3` and similar prefixes are ignored when no heading matches exactly). To number the steps, `autonumber` is recommended instead (see below). |
| `%% @ref <heading>` | Links the **next** arrow to `<heading>` when its label differs from the heading. |
| `%% @ref-pair <heading>` | Links the **next** arrow and the first later arrow with its sender and receiver swapped to the same heading. Sequence diagrams only. |
| `<!-- link-headings:end -->` | Optional. Ends the description column. Without it, the column extends to the next diagram with `%% @link-headings` or the end of the document. |
| Front matter | Optional. The metadata between the `---` lines is shown at the top as a table, or as the document's header with `type: design_doc` (see [Design document header](#design-document-header)). |

Rules:

- Only headings **after** the diagram (up to the end of the description column) are linked.
- Labels and headings are compared after trimming and collapsing whitespace; `<br/>` in a label counts as a space.
- Long arrow labels are broken into lines, so that they do not widen the diagram and make it smaller (in all sequence diagrams). They are broken at `mdDesignDoc.messageWrapWidth` characters, a full-width one counting as 2 (40 by default; 0 does not break them). A label with `<br>` is shown as written.
- Only diagrams with `%% @link-headings` are shown side by side (even if no arrow is linked). Other diagrams are rendered normally, and an `@ref` or `@ref-pair` in them is reported as a warning.
- `%% @link-headings` has no effect on a diagram inside a list or blockquote; this is reported as a warning.
- If several calls are waiting for a return, the return matches the most recent call with the sender and receiver swapped. An `@ref` or `@ref-pair` on the return itself takes precedence and still completes the earlier pair.
- A missing heading named by `@ref` or `@ref-pair`, or an `@ref-pair` with no call or return, is reported at the top of the preview. The × button hides the warnings temporarily until they change.
- With `autonumber`, linked headings show the arrow's number, unless the heading already starts with it (`### 3. Fetch user`). Turn `mdDesignDoc.headingNumbers` off to hide them.
- To number the steps, use `autonumber` and write the headings without numbers. Numbers written in the headings drift from the arrows' when arrows are added or removed, or when several arrows are linked to one heading. A numbered heading whose number differs from that of an arrow linked to it is reported in the Problems panel, with a quick fix that removes the number. When the numbers of two or more such headings of the document can be removed, another quick fix removes them all at once (only one heading of the document is not enough, even when the quick fixes are opened for a range of lines). These quick fixes are not offered for a heading when the number is not plain text at the start of the heading (for example in bold), when the heading without it would have the text of another heading, or when an arrow or a `%% @ref` names the heading with its number. Removing all the numbers at once leaves such a heading unchanged.
- Removing a number changes the anchor of the heading (and may shift the `-1` suffix of a later heading with the same text). These quick fixes also rewrite the `#fragment` Markdown links of the document (inline links and reference definitions) to the new anchors, so that they lead to the same headings. Links from other documents (`other.md#…`) and links written in HTML are not rewritten. A quick fix is not offered when the links of the document cannot be kept: when a link written in HTML would lead elsewhere, when a link to an `id` written in HTML would lead to a heading instead, or when a rewritten link would change the text of a heading or lead to an `id` written in HTML.
- To help spot missing descriptions, arrows without a linked heading are shown faded, and headings at the same level as the linked ones but without an arrow get a "no arrow" mark. Diagrams with no links at all get no marks.
- The same warnings and missing links are also reported in the Problems panel for open Markdown files, even when no preview is open. A diagram with `%% @link-headings` but no links at all is reported there too.
- In the editor, type `%% @` in a sequence diagram to complete `@ref-pair`. The editor completes overview headings after `%% @ref ` and `%% @ref-pair `, listing headings without an arrow first. Use the quick fixes for missing links (light bulb, `Ctrl+.`) to write an `@ref` to a heading without an arrow, add a heading to the overview, point a broken `@ref` or `@ref-pair` to an existing heading, or remove a heading number that differs from its arrow's number (or all of them at once).
- Warnings, marks and tooltips are shown in English or Japanese, following the VS Code display language.

![The arrow "Refund ID" without a heading is faded, and the heading "Restock items" without an arrow gets a "no arrow" mark](images/screenshot-link-checks.png)

### Notes that jump to a branch

In a sequence diagram with `%% @link-headings`, a note can point to another place of the diagram, such as the branch of an `alt` block where the processing continues. Label the place with a circled letter, and write the letter in the note:

````markdown
```mermaid
%% @link-headings
sequenceDiagram
    S->>S: Check request
    Note over S: HNY90000 → 503 → Ⓒ Error response
    alt OK
        Note over S: Ⓑ
        S-->>C: 200 OK
    else Ⓒ Error
        S-->>C: 503 Service Unavailable
    end
```
````

![A note that jumps to Ⓑ is hovered, which highlights the badge Ⓑ and its branch](images/screenshot-note-jumps.png)

| Syntax | Meaning |
|---|---|
| A note with only a circled letter (`Note over S: Ⓑ`) | Labels the place of the note, from it to the end of its branch. It is shown as a small badge. |
| A circled letter at the start of the condition of a branch (`else Ⓒ Error`) | Labels the whole branch. Works for the branches of `alt` / `else`, `opt`, `loop`, `par` / `and`, `critical` / `option` and `break`. |
| A note with a label of the diagram in its text (`… → Ⓒ Error response`) | Jumps to the label (the first one when it has several). It is shown like a link. |
| `%% @anchor <label>` | Makes the **next** note, or the next branch with a condition (not a bare `else`), a label with any name (not only a circled letter). |
| `%% @goto <label>` | Makes the **next** note jump to `<label>`, whatever its text. A note is a label or a jump, not both. |

- The circled letters `Ⓐ`–`Ⓩ` and `ⓐ`–`ⓩ` work without the directives. A circled letter that no label of the diagram has is plain text.
- Hover a note that jumps to highlight its label and branch. Click it to scroll the diagram to the label and flash the branch; the step of the first linked arrow of the branch is highlighted (and, side by side, shown in the description column). The **↩** button next to the label goes back to the note. Clicking a label goes to the notes that jump to it, one after another. Esc removes the button.
- A label defined twice in a diagram, an `@goto` to a label no diagram of the document has (or that more than one other diagram has), an `@anchor` / `@goto` not followed by a note (or a branch with a condition, for `@anchor`), and an `@goto` on a note made a label by `@anchor` are reported as warnings. The jumps do not work in a diagram inside a list or blockquote, like `@ref`. In the editor, `@anchor` and `@goto` are completed after `%% @`, and the labels of the diagram (then those of the other diagrams of the document) after `%% @goto `.
- Notes are not linked to headings and do not change the numbers of `autonumber`. The jumps work in exported HTML too.

#### Splitting a long sequence

A long sequence can be written as several diagrams, each with `%% @link-headings` and its own steps. To show where one continues, jump with `%% @goto` to a label of the next diagram: a label the diagram does not have is looked for in the other sequence diagrams (with `%% @link-headings`) of the same document. Write the connection in the text of the notes too, so that it can be read on GitHub as well.

````markdown
```mermaid
%% @link-headings
sequenceDiagram
    C->>API: Register order
    %% @goto Payment
    Note over C,API: → continued in (2) Payment
```

### Register order
…

```mermaid
%% @link-headings
sequenceDiagram
    %% @anchor Payment
    Note over API: continued from (1) Order
    API->>Pay: Authorize payment
```

### Authorize payment
…
````

- A label of the diagram itself comes first. Name the labels jumped to from another diagram with `@anchor` so that only one diagram of the document has them: a jump to a label that more than one other diagram has is reported. A note with a circled letter in its text only jumps within its diagram; use `%% @goto Ⓑ` for the Ⓑ of another one.
- Clicking the note scrolls to the label in the other diagram, and **↩** goes back. Clicking the label goes to the notes that jump to it, in this and the other diagrams, so the parts can be followed both ways.

To continue the numbers of `autonumber` from the diagram before, start the diagram with the number that comes next: `autonumber 6` after a diagram numbered 1–5 (`autonumber 6 2` keeps a step of 2). GitHub shows the same numbers.

- A diagram that starts its numbers with `autonumber N` (N above 1, before its first numbered arrow) is checked against the sequence diagram before it with `%% @link-headings`: when N is not the last displayed number plus the step used for that arrow, a warning is shown in the preview, the Problems panel and the command line, with a quick fix that changes N. Adding or removing an arrow thus reports the diagrams after it, all at once (each one is checked as if the ones before were fixed).
- `autonumber` and `autonumber 1` number the arrows again from 1 and are not checked, nor is a diagram after one with no numbered arrows or with numbering turned off at its end (`autonumber off`). A diagram that numbers its arrows again in the middle (`autonumber 20` after an arrow) is continued from its last numbers.
- When a numbered sequence diagram with `%% @link-headings` continues the numbers of another one (starts with `autonumber N`, N above 1), the range of the numbers of each numbered one of the document (`Numbers 6–10`) is shown above it, in the preview and in exported HTML (not for a diagram that numbers its arrows again in the middle).

### Flowcharts

Flowcharts (`graph` / `flowchart`) are linked the same way, with their **nodes** in place of arrows:

````markdown
```mermaid
%% @link-headings
flowchart TD
    A[Validate order] --> B{In stock?}
    %% @ref Reserve stock
    B -->|Yes| C[Allocate items]
```

## Validate order

## In stock?

## Reserve stock
````

![Flowchart on the left, linked step descriptions on the right](images/screenshot-flowchart.png)

- A node is linked to the heading with the text of its label (`A[Validate order]` → `Validate order`). A node without a label (`A`) uses its id and is not reported as missing a heading. Edge labels are not linked.
- `%% @ref <heading>` links the node defined on the next line: the first node labeled on it, else the first node appearing there for the first time, else its first node.
- Horizontal flowcharts (`LR` / `RL`) are too wide to put beside their steps, so the steps are always shown below them. The links work the same.
- Nodes without a linked heading are shown faded, and step headings without a node get a "no node" mark.
- Flowcharts have no `autonumber`, so no numbers are shown on the headings.

### ER diagrams and state diagrams

ER diagrams (`erDiagram`) and state diagrams (`stateDiagram` / `stateDiagram-v2`) are linked like flowcharts, with their **entities** and **states** in place of nodes, for example to put the definition of each table or the description of each state beside the diagram:

````markdown
```mermaid
%% @link-headings
erDiagram
    CUSTOMER ||--o{ ORDER : places
    %% @ref Order lines
    LINE_ITEM["Line item"] {
        int line_no PK
    }
    ORDER ||--|{ LINE_ITEM : contains
```

## CUSTOMER

## ORDER

## Order lines
````

- An entity is linked to the heading with the text of its alias (`LINE_ITEM["Line item"]` → `Line item`), or of its name when it has no alias. A state is linked to the heading with its description (`state "Paid" as S2`, or `S2 : Paid`; the first one when it has several), or with its id when it has none. Unlike flowchart nodes, entities and states without a label are reported when no heading is linked to them.
- Composite states (`state Fulfillment { … }`) and the states inside them are linked too. The start and end (`[*]`), forks, joins, choices and notes are not.
- Relationship and transition labels are not linked.
- `%% @ref <heading>` links the entity or state defined on the next line: the first one defined on it (with its attributes, its alias or its description, or on its own), else the first one appearing there for the first time, else its first one.
- With `direction LR` / `RL`, the headings are always shown below the diagram, as for horizontal flowcharts.
- Entities and states without a linked heading are shown faded, and headings without one get a "no entity" or "no state" mark.

See [examples/er-diagram.md](examples/er-diagram.md) and [examples/state-diagram.md](examples/state-diagram.md).

### Sequence diagrams and flowcharts in tabs

Diagrams with `%% @link-headings` written one right after the other (with only blank lines between them) are linked to the same steps after them, and shown in tabs in the left column. For a process with many branches, write a flowchart of it (where it branches and joins) right after its sequence diagram (who calls whom). GitHub and other viewers show the two diagrams one after the other.

````markdown
```mermaid
%% @link-headings
sequenceDiagram
    title Calls
    User->>API: Apply coupon
    API->>DB: Look up coupon
```

```mermaid
---
title: Branches
---
%% @link-headings
flowchart TD
    A[Apply coupon] --> B[Look up coupon]
    B --> C{Coupon valid?}
```

### Apply coupon
### Look up coupon
### Coupon valid?
````

- Grouped are the top-level mermaid diagrams (sequence diagrams, flowcharts, ER diagrams and state diagrams) with `%% @link-headings` and nothing but blank lines between them. With a paragraph or `<!-- link-headings:end -->` between them, each diagram is linked to the headings after it as before. Wireframes are not grouped. Write the text about the diagrams before them.
- A tab is named after the title of its diagram (`title:` in the front matter of the mermaid diagram, or the `title` statement of a sequence diagram), or else after its kind ("Sequence diagram", "Flowchart", …). Tabs with the same name are numbered.
- Hovering or clicking a heading highlights its items in all the diagrams of the group. The tab of a hidden diagram with such items shows a dot, and clicking a heading whose items are only in a hidden diagram switches to its tab. So does going to an item of a hidden diagram with the editor cursor, a note that jumps, or the previous / next change. The tab selected stays selected while the document is edited. When diagrams are added to or removed from the group and tabs with the same name are renumbered (as when a second flowchart numbers both "Flowchart" tabs), the diagram selected cannot always be told from the names: the first tab, or another tab with the same name, may be selected instead.
- Headings no diagram of the group is linked to get a "not in diagrams" mark. A heading linked to only one of the diagrams is not marked, as a decision node of a flowchart may have no arrow in the sequence diagram. Arrows and nodes without a heading are still shown faded in each diagram. A diagram of the group none of whose arrows or nodes is linked has none of them faded: it is reported as a whole in the Problems panel instead (or, when they all have `%% @ref`s to missing headings, by the warnings of those). When no diagram of the group has a link, no heading is marked.
- When one of the diagrams is horizontal (`LR` / `RL`), the steps of the group are shown below the diagrams.
- Exported HTML has the tabs too. Printed, all the diagrams of the group are shown one after the other under the names of their tabs. While the document is compared with its Git history or another file, the tab of a changed diagram shows a dot.
- Searching the preview (`Ctrl+F`) does not find text in the diagrams of hidden tabs.

See [examples/diagram-tabs.md](examples/diagram-tabs.md).

### Wireframes

Screen designs can have their wireframe beside the description of its parts. Write the screen as an HTML file (a static mock-up), number its parts with `data-item`, and put it into the document like an image:

````markdown
<!-- wireframe: link-headings width=375 -->
[![Sign-in screen](screens/login.png)](screens/login.html)

<!-- table: item=No merge=Item,Name -->
| No | Item | Name | Type |
|---|---|---|---|
| 1 | Member ID | `memberId` | Text box |
| 2 | Password | `password` | Password box |
| 4 | Sign in | `signIn` | Button |

### 4. Sign in

Calls the sign-in API with the member ID and the password.
````

```html
<!-- screens/login.html -->
<link rel="stylesheet" href="wireframe.css">
<label>Member ID <input type="text" data-item="1"></label>
<label>Password <input type="password" data-item="2"></label>
<button data-item="4">Sign in</button>
```

![The wireframe of an order confirmation screen with a number on each part, beside the table of its items: the two rows of the items list are highlighted with the row of their number](images/screenshot-wireframe.png)

- A paragraph made of an image of a local `.html` (or `.htm`) file, of a link to one, or of an image in such a link is shown as a wireframe: `![Sign-in screen](screens/login.html)`, `[Sign-in screen](screens/login.html)` or `[![Sign-in screen](screens/login.png)](screens/login.html)`. The links are taken only at the top level, not in a list or a blockquote, and a link in a sentence stays a link. The image of the last one is optional: GitHub and other viewers show it in place of the wireframe (the others show the text, or the link).
- The HTML is shown in a frame as in a browser, with its own styles, which do not apply to the document (nor those of the document to it). Its local style sheets (`<link rel="stylesheet">`) and images are read relative to it, from the document's folder and the workspace like images, and embedded into exported HTML. Its text can be selected and copied, and its form controls used (they are reset when the preview is updated), but its links and forms do not leave the document. Scripts are not run and external style sheets are not loaded: write a static page, or capture a screen of a running app (see [Screens of a running app](#screens-of-a-running-app)). The preview follows the changes of its files.
- Number the parts with `data-item="<number>"` (full-width digits too). The number is shown at the top left of each part. Elements with the same number are one part (for example the options of a radio button).
- Parts can also be numbered in the options, without changing the HTML: `item.<number>="<CSS selector>"` numbers the elements matching the selector (`item.1="#email"`, `item.4="form button[type=submit]"`) as if they had `data-item`. Write the quotes of the selector as `'`; the options may span several lines. A selector that matches nothing, or is not a valid one, is noted below the wireframe (and reported as a warning by the command line's export). An element matched by the selectors of two parts is part of the first one.
- The options are written in an HTML comment right before it (on the line before it, or with a blank line between): `link-headings` puts it beside the headings and the item tables after it and links its parts to them, like `%% @link-headings` for a diagram (up to `<!-- link-headings:end -->`, the next linked diagram or wireframe, or the end of the document). `width=<pixels>` lays the page out at that width (for example `375` for a phone) and scales it down to fit the column; without it, the page is as wide as the column. `stacked` always puts the headings below it, for wide screens.
- A part is linked to the first heading after it numbered like it (`### 4. Sign in`, `### (4) Sign in`, `### ④ Sign in`...), or to the heading of `data-ref="<heading>"` on its element, and to the rows of the item tables with its number in the column of `item=` (see [Tables of items](#tables-of-items)). Hovering and clicking a part, a heading or a row highlight and scroll both ways.
- Parts linked to no heading nor row have a faded number, and the headings at the level of the linked ones and the rows without a part get a "no part" mark; the Problems panel reports them too. A file that cannot be read, a `data-item` that is not a number and a `data-ref` to a missing heading are reported as warnings.
- Hover a wireframe and click the button at its top right to show it full screen, as for diagrams. There too, its text can be selected and its form controls used: drag the space around the page, or hold Space and drag, to pan it.

See [examples/wireframe.md](examples/wireframe.md).

#### Screens of a running app

Instead of writing a mock-up, a screen of a web app that runs (on its development server, for example, also a single-page app that its scripts draw) can be captured as the HTML file of a wireframe with the [command line](docs/cli.md#capturing-screens): the page as it is shown, with the styles that apply to it and its images and fonts embedded, without its scripts. Actions before it is captured show what the first view does not, such as an error message or a dialog. Its parts are numbered with `item.<number>=` in the options, which stay when it is captured again.

```sh
npx markdown-design-doc-viewer capture http://localhost:5173/signin -o screens/signin-error.html --width 375 \
  --fill '#email=a@example.com' --click 'button[type=submit]' --wait-for '[role=alert]'
```

````markdown
<!-- wireframe: link-headings width=375
  item.1="#email"
  item.2="input[name='password']"
  item.3="button[type=submit]"
  item.4="[role=alert]"
-->
[Sign-in screen with an error](screens/signin-error.html)
````

The page is laid out as in the window it was captured in: write its `--width` as the `width=` of the wireframe.

## Design document header

Writing `type: design_doc` in the YAML front matter of design documents is recommended. The main metadata is then shown as the document's header instead of a table:

```markdown
---
type: design_doc
title: Checkout Design
version: 2.1
product: Example
status: In review
updated: 2026-10-01
owner: commerce-team
reviewers:
  - payments-team
  - inventory-team
---

# Checkout Design
```

![The title, version, product, status and updated date in the header, and the other metadata in a table opened below it](images/screenshot-header.png)

- The header is a box with `title` in bold on the left, and `version`, `product`, `status` and `updated` on the right (in this order, leaving out those not written), separated by lines.
- The other entries (`owner` and `reviewers` here) are shown in a table folded below the header (closed by default). `type` itself is not shown.

### Design doc list

The documents with `type: design_doc` can be listed with their metadata:

- `Markdown Design Doc Viewer: Show Design Docs` (also the list button in the title bar of the **Design Docs** view) opens a page with a table of the design documents of the workspace, by folder: their title, file name, `version`, `product`, `status` and `updated`, and the numbers of open questions and changes ([traceability](#finding-open-questions-and-omissions)). The search box filters them (by title, file name or metadata; words separated by spaces must all match), and clicking a column header sorts them by that column (again for the reverse order, a third time for the order of the list). Clicking a title opens its preview. The list follows the files added, changed and deleted. The light / dark button in its title bar switches the theme, as in the preview.
- The **Design Docs** view of the Explorer shows the same documents as a tree of their titles by folder, with their version and status. Click one to open its preview, or use the button at its right to open it in the editor. Its context menu also exports it to HTML (**Export Design Doc as HTML**), and copies its path (**Copy Path**) and its path relative to the workspace (**Copy Relative Path**), as in the Explorer.
- **Export Design Docs as HTML...** in the `…` menu of the view (or the Command Palette) exports all the documents of the list at once, and in the context menu of a folder of the view, those of that folder. Choose whether to leave out the [detailed design](#folding-the-detailed-design), then the folder to write to: the documents are written in the same folders as in the list, with a list of them (`index.html`, as `--index` of the command line), and their links to one another lead to their exported files (the other local links, to their files). Files already there are overwritten after a confirmation. You can cancel the export from its notification. The index lists the documents saved so far, and links to unsaved documents lead to their original Markdown files.
- To list only the documents of one folder, such as `docs/design`, choose **List Design Docs from This Folder** in the context menu of the folder in the Explorer, or set `mdDesignDoc.designDocsFolder` to its path from the workspace folder. The list, the **Design Docs** view and the **Traceability** view (for the workspace) then show only the documents in that folder and its subfolders, with their folders from it, and the view shows the folder next to its name. **List Design Docs from the Whole Workspace** in the `…` menu of the view lists the whole workspace again. In a multi-root workspace, each workspace folder has its own folder.
- The files excluded by `files.exclude`, those in `node_modules` and in folders starting with a dot (below the listed folder) are not listed.
- In the desktop app, **View** > **Design Docs** shows the list of the folder of the sidebar in place of the document. On the command line, `--index-design-docs` lists only the design documents in `index.html` (see [the command line's README](docs/cli.md)).

## Traceability

Place a `trace:` comment on its own after a top-level heading. Only blank lines may intervene. The preview and exported HTML show badges below the heading for the requirements (`req`), source process IDs (`src`) and kind of change (`change`).

![The badges of the requirements, source processes and changes below the headings of the states, a TODO and an OMIT, and the table of contents opened with the marks Change, To verify and Omitted beside their headings](images/screenshot-traceability.png)

```markdown
---
type: design_doc
requirements: [R-02, R-14]
---

## Fetch pending order
<!-- trace: req=R-02,R-14 src=A-1-3 change="Updated for checkout" -->

> [!TODO]
> Confirm the timeout with the operations team.

## Set cookie
<!-- trace: src=A-1-4 -->

> [!OMIT]
> The UI layer sets the cookie, so this document omits it.
```

- Use one comment per heading. Separate IDs with commas. Enclose values containing spaces, commas or quotes in double quotes, and double any quote inside the value. The `change` key takes one value. If you also fold the section as detailed design, put its `<!-- detail -->` marker before the heading.
- Write each TODO or OMIT in a top-level blockquote. Put the marker on its own line and start the explanation on the next quoted line. On GitHub, both the marker and the explanation are readable as a quote. A separate heading lets you give a reason for omitting a particular source process.
- To check requirement IDs, declare `requirements:` in the front matter as a list, either `[R-02, R-14]` on one line or one `- R-02` item per line. Use `[]` to declare an empty list. Invalid comments, out-of-list requirement IDs and alerts with empty explanations produce warnings. `export --strict` fails on those warnings. VS Code's Problems panel also lists TODOs and unused declared requirements as information.

See the [traceability example](examples/traceability.md).

### Finding open questions and omissions

- The table of contents marks the headings whose sections have a TODO, an OMIT or a `change` with **To verify**, **Omitted** and **Change**. The marks follow the heading text and do not change it, and clicking an entry still scrolls to its heading. They also appear in exported HTML and in the desktop app. Alerts with empty explanations are not marked.
- The [design doc list](#design-doc-list) of VS Code shows the number of TODOs (**To verify**) and of headings with a `change` (**Change**) of each document when a document has any. Hover over a **Change** cell to see the numbers by value. Click a column header to sort by it.
- The **Traceability** view of the Explorer lists the TODOs, the OMITs with their reasons, the changes and the requirements of all the design documents of the workspace. Expand **To verify**, **Omitted**, **Change** or **Requirements** to see their items by document. Each requirement lists the headings that reference it, or the documents that declare it when no heading does (**Not referenced**). Click an item to open its line in the editor, or use the button at its right (**Open in Preview**) to open the preview at its heading. The view follows the files saved, renamed and deleted, as the design doc list does.
- Use **Show Current File** or **Show Entire Workspace** in the view's title bar to switch scopes. **Show Current File** shows the file name and lists the items of the active Markdown tab directly under each group or requirement. It follows the text editor, the modified side of a diff, the preview custom editor and the preview panel, including unsaved edits. It also works with a single file opened without a workspace folder and with Markdown without `type: design_doc`. The choice is saved in `mdDesignDoc.traceabilityScope`.

### Source ledgers

To check `src` against a list of processes from an earlier design, declare the UTF-8 TSV or CSV files in the front matter. Use a one-line list or one path per line.

```yaml
trace-sources:
  - legacy/order-processes.tsv
  - legacy/cookies.csv
```

- Paths are relative to the document and use `/` and literal file names. In VS Code the files can be in the document's folder or an open workspace folder. The CLI permits the document's folder and `--root`. The desktop app permits the document's folder and its subfolders. These checks apply to the resolved paths of symbolic links as well. VS Code rejects links it cannot resolve on virtual file systems. An embedded viewer uses the host's `readFile` to read allowed paths, or fetches the files in the `baseUrl` folder and its subfolders when `readFile` is omitted.
- Use one process per line, with a unique, nonempty, case-sensitive process ID in the first column and optional descriptions in later columns. Leave out the header row. CSV fields can use double quotes, with doubled quotes for a literal quote. TSV uses literal fields separated by tabs.
- Hover over a heading to see the process IDs, ledger paths and descriptions that match its `src`. Invalid or unreadable ledgers produce warnings. When every declared ledger is valid and readable, an ID absent from all of them produces a warning. Documents without `trace-sources` can still display `src` badges.
- Use [the CLI report](docs/cli.md#traceability-reports) to find uncovered processes across all input documents. A valid `OMIT` applies to every `src` on its heading. To omit specific processes, give them their own child heading and reason.

## Folding the detailed design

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
- To fold only some columns of a table (for example its validation rules), write `detail=` in its [table options](#tables-of-items) rather than a range around the table.
- In exported HTML, a button at the bottom right of the page opens and folds them all; the ranges are folded when the page opens, unless `mdDesignDoc.showDetails` is on (`--details` on the command line). Printing prints them all.
- **Export Design Doc as HTML without Details** (`--no-details` on the command line) leaves the ranges out of the exported file, for a file of the basic design only: their headings are not in its table of contents, and the arrows and Markdown links to them are no longer linked. It is exported without the differences from a revision.
- A range that is not closed, a range inside another one, an end marker without its start, a range across the end of its column, and a marker in a list, blockquote, or raw HTML element are reported as warnings, and their content is shown as it is. Keep each raw HTML element wholly inside or outside the detail range.
- On GitHub and in other viewers, the markers are comments, and the whole text is shown.

## Tables of items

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

![A table of the fields of a request body: the physical names under the field names, the nested fields as a tree with "Payment" folded, and the parent and children of "Items" highlighted](images/screenshot-tables.png)

- `merge=A,B` shows the cells of column B under those of column A, smaller, in one column (the header too). More columns can follow (`merge=A,B,C`), an empty cell adds no line, and `merge=` can be written more than once.
- `level=L` takes the integers in column L as the depth of each row (the lowest is the top; full-width digits are accepted) and hides the column. The rows are shown as a tree in the column right of it (left of it when it is the last column; with `merge=`, the merged cell): indented with lines, and the rows with children emphasized. Click ▾ before a row to fold its children (they are all printed), and point to a row to highlight its parents and children (`mdDesignDoc.tableTreeHighlight` turns this off). A row more than one level deeper than the row above is taken as its child.
- Write `group` and put a heading in a row with exactly one nonempty cell. Bold text makes the heading easier to see, including on GitHub. The viewer spans the heading across the table and shows the number of rows up to the next heading. Click to fold or expand the group. The state is kept while editing, and all rows are printed. Rows before the first heading are not in a group. With `level=`, each group has its own tree; leave the level cell of a heading row empty, or the row has two cells filled and is not a heading.
- `item=N` takes the numbers in column N as those of the parts of the wireframe before the table, to link the rows to them (see [Wireframes](#wireframes)).
- `kind=K` names the kind of the table (for example `kind=message`), whose columns the rules of a [`.mdddrc.json`](#team-rules-mdddrcjson) may require. The name is free, and does nothing without such rules.
- `detail=A,B` folds columns A and B as [detailed design](#folding-the-detailed-design), for example the validation rules of the items, while the items themselves stay shown. Click the button at the right of the header row to show or fold them. They follow the button in the preview's title bar (`mdDesignDoc.showDetails`), the button at the bottom right of exported HTML and `--details`. All columns are printed. **Export Design Doc as HTML without Details** (`--no-details`) leaves them out. A column of `detail=` cannot also be in `level=`, `merge=` or `item=`, nor be the column of the tree, and at least one column must stay shown.
- Columns are named by the text of their header. Quote a name with spaces or commas (`"Physical name"`).
- To see the original table with all its columns and rows, point to it and click the button at the right of its header row; click it again to go back. This is kept while the document is edited, but not saved: the table is shown with its options again when the document is reopened. It works in exported HTML too.
- Options that cannot be applied (a column that does not exist, a level that is not an integer, a comment not followed by a table) are reported as warnings at the top of the preview and in the Problems panel.
- Without the comment (and on GitHub or in other viewers), the table is shown as it is.

## Team rules (.mdddrc.json)

Write the rules of your team in a `.mdddrc.json` to check the design documents with them, instead of a script of your own: the keys and values of the front matter, the chapters and their order, the columns of the tables of each kind, the names of the systems in the sequence diagrams and the headings, the values of `change` of the traces, the error codes of the breaks and of the error code tables, and words to avoid. Breaking a rule is reported with the other warnings: at the top of the preview, in the Problems panel (with the rule as the code of the problem) and by the [command line](#command-line-ci) (`--strict` fails). What is of the severity info (as `error-code.unused` by default) is shown in the Problems panel only. See [examples/rules](examples/rules) for an example.

```json
{
  "rules": {
    "frontMatter": {
      "required": ["title", "version", "status", "updated"],
      "properties": {
        "status": { "enum": ["Draft", "Review", "Approved"] },
        "updated": { "pattern": "^\\d{4}-\\d{2}-\\d{2}$" }
      }
    },
    "vocabulary": {
      "terms": [
        { "name": "Order API", "aliases": ["Order service"] },
        { "name": "Inventory System", "aliases": ["Stock server", "Inventory DB"] }
      ]
    },
    "trace": { "change": ["New", "Modified", "Removed"] },
    "errorCodes": { "pattern": "E\\d{5}", "table": { "kind": "error", "column": "Code" } }
  },
  "schemas": [
    {
      "name": "Basic design",
      "match": { "type": "design_doc", "phase": "basic" },
      "headings": {
        "chapters": [{ "level": 2, "text": "Overview" }, { "level": 2, "pattern": "^Process" }],
        "order": true,
        "format": [{ "level": 2, "pattern": "^\\d+\\. ", "message": "Number the chapters." }]
      },
      "tables": {
        "message": { "requiredColumns": ["Item", "Type", "Length", "Required"], "nonEmpty": ["Item", "Type"] }
      },
      "patterns": [
        { "id": "code-word", "pattern": "`[^`]+`", "scope": "basic", "message": "Leave the code words to the detailed design." }
      ],
      "severity": { "heading.order": "info" }
    }
  ]
}
```

- **Which file**: the `.mdddrc.json` nearest to the document, in its folder or a folder above it up to the workspace folder (`--root` for the command line, the root of the disk for the desktop app). Only that one applies, not merged with those above it. A document outside the workspace uses only the one in its folder, and an untitled document none. In VS Code, the rules follow the changes of the file, and creating one nearer to a document or deleting it switches to the other one. The desktop app reads the file again each time it shows the document again, not when only the file changes. VS Code completes and checks the file with its JSON Schema.
- **Errors of the file** (not JSON, a key or a value it does not take, a regular expression that is wrong or uses lookahead, lookbehind or backreferences) are reported on the first line of the document (rule `config`), and then no rule applies: not even those of a file above it.
- `rules` apply to every document. Each of `schemas` applies to the documents whose front matter has the values of its `match` (one of them for a list of values; an item of a list in the front matter matches by itself), after `rules`, in their order. All the schemas that match apply: the required keys and the columns of a kind add up, the conditions of a key all apply, the chapters of each schema are checked by themselves, and a pattern replaces an earlier one with the same `id`.
- `frontMatter`: `required` keys need a value (`front-matter.required`), and `properties` give the values of a key with `enum` or `pattern` (`front-matter.value`), each item of a list by itself. `default` gives the value of a key that [`md-design-doc new`](#command-line-ci) writes in a new document, when `match` does not give one (it is not checked).
- `headings`: `chapters` are found by their level and their name (`text`, or a `pattern`), without a number written in them (`3.`, `(3)`, `①`…; `heading.chapter`). `order: true` checks their order (`heading.order`). `format` gives the form of the headings of a level as written, with their numbers (`heading.pattern`). Only the headings outside lists and quotes are chapters. `template` gives the heading that `md-design-doc new` writes for a chapter, instead of its `text` (for example with its number, `"1. Overview"`; it is not checked); a chapter of a `pattern` without it is written with the pattern itself, with a warning.
- `tables`: the columns of the tables of each kind, written with the table option `kind=` (`<!-- table: kind=message -->`): `requiredColumns` (`table.column`) and the columns whose cells cannot be empty (`nonEmpty`, `table.empty-cell`), named by their headers as written. The cells are checked as written, before `merge=` and `group` show them otherwise, and the group headings are not checked. When the rules that apply give at least one kind in `tables`, a kind that none of them has is warned of (`table.kind`; not with only `"tables": {}`).
- `vocabulary`: the `terms` to write, each with its `name` and the `aliases` to be replaced by it. The participants of the sequence diagrams are named with the names of the terms (`vocabulary.participant`): the name drawn, after `as` (`participant api as Order API`; `api` is only the id used in the diagram, not checked) or the id without it, including the participants created by arrows and notes. The aliases written in the labels of the arrows of the sequence diagrams (with `%% @link-headings` or not) and in the headings are warned of (`vocabulary.alias`), anywhere in the text but not where they are part of a name (`Stock` in `Stock System` when both are terms) or, for an alias that starts (ends) with a letter or digit, of an English word (`API` in `CAPITAL`), the longest first. An alias that contains a whole name (`Old Order API` of `Order API`) is found. The names of the participants are compared with the names, and the names are found in the texts, with a `<br>` and a run of whitespace taken as a space. The terms of all the rules that apply are put together. If an alias matches a term name or is assigned to different terms in the combined vocabulary, the document reports a configuration error (`config`).
- In VS Code, a quick fix replaces an alias with its name. Arrows and headings are linked by their texts, so it also replaces the alias where the same text links them: the heading of an arrow linked by its label, the other arrows linked to that heading by their labels, the values of the `%% @ref`s to it in Mermaid diagrams, and the `#fragment` links of the document to it (as when [removing the numbers of headings](#writing-linked-documents)). An arrow linked by `%% @ref` has only its label replaced. In a heading, the fix edits the displayed text and preserves link destinations and HTML attributes. It is available when it can locate the alias in the source and preserve the existing links, including links from wireframe parts.
- `trace`: `change` gives the values `change` of `<!-- trace: … -->` can have ([Traceability](#traceability); `trace.change`). When several rules that apply give them, a value is to be in each list.
- `errorCodes`: the error codes, written as `pattern` matches them (`E\d{5}`, not matching an empty text). A code is not found as part of a longer text: right after or before a letter or digit of ASCII or `_` (`E123456`, `XE12345`). Each `break` of the sequence diagrams (with `%% @link-headings` or not) is to have a code in its condition, or in a condition (of `alt`, `else`, `opt`…), an arrow or a note in it (`error-code.break`), including those in the blocks nested in it but not those in a `break` nested in it, which needs a code of its own. `table` gives the tables that define the codes: those of the table option `kind=` of its `kind`, in their column `column` (named as `requiredColumns` are; `table.column` without it). When the document has such a table, a code used in it (in the paragraphs, lists and quotes, the cells of the tables, the headings, the diagrams and the code blocks; not in the column of the codes) that the tables do not have is warned of (`error-code.undefined`), and a code of the tables used nowhere is told of (`error-code.unused`, info unless `severity` changes it). A document without such a table (its codes defined in another document) has only its breaks checked. In a sequence diagram, the pattern is matched against each participant identifier and display name, condition, arrow label and note. The color and grouping arguments of `rect` and `box` are excluded. Mermaid comments (comment lines, and what follows a `#` on the line of a block) are excluded from the checks. Codes are compared as written (`E10001` and `e10001` are two codes). The `kind` of `table` is known as a kind of table even when `tables` does not have it. Each `errorCodes` needs its `pattern`; a later one replaces the pattern of the rules applied before, and their `table` too when it has one.
- `patterns`: a regular expression to warn of (`pattern:<id>`), with `message`. `scope` is `body` (each line of the paragraphs, lists and quotes, and each cell of the tables, without code blocks, diagrams or HTML), `basic` (the same without the [detailed design](#folding-the-detailed-design): its ranges and the cells of the columns of `detail=`) or `headings` (the headings as written, with their numbers, including headings inside lists and quotes).
- The regular expressions are those of RE2 (without lookahead, lookbehind nor backreferences), matched anywhere unless anchored with `^` and `$`, in linear time whatever the pattern.
- **Severity**: a rule is a warning (`error-code.unused` is info) unless `severity` changes it, by the ID of the rule: `warning`, `info` (shown in the Problems panel only) or `off`. Write it in `rules` and in each schema (the last one that applies wins), or in a pattern for itself. The errors of the file (`config`) are always warnings. The IDs are `front-matter.required`, `front-matter.value`, `heading.chapter`, `heading.order`, `heading.pattern`, `table.kind`, `table.column`, `table.empty-cell`, `vocabulary.participant`, `vocabulary.alias`, `trace.change`, `error-code.break`, `error-code.undefined`, `error-code.unused`, `pattern:<id>` and `config`.
- The command line uses `--config <file>` instead, or no rules with `--no-config`. The embeddable viewer is given the rules with its `config` option.

## Writing with AI

To have an AI assistant (Claude Code, GitHub Copilot, Cursor and so on) write documents in this format, give it the [authoring guide for AI](docs/ai-authoring-guide.md) ([日本語](docs/ai-authoring-guide.ja.md)). Copy it into your project's instructions file (`CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md` and so on), or tell the assistant to read it.

The guide is also packaged with the usage of the [command line](#command-line-ci) as an [Agent Skill](https://agentskills.io/). The assistant then uses it when asked to write a design document, without copying the guide into the instructions file. The skill is in English, and writes in the language of the request.

- **GitHub Copilot in VS Code**: the extension comes with the skill, so Copilot can use it as soon as the extension is installed (VS Code 1.109 or later).
- **Claude Code and other assistants**: run **Install Agent Skill for AI...** from the Command Palette, and choose `~/.claude/skills` (Claude Code, for all projects), the `.claude/skills` of a workspace folder (Claude Code, for that project; commit it to share it with the team), or the skills folder of another assistant. The skill is copied into its folder `markdown-design-doc` there. When an update of the extension has a newer skill, the extension offers once (when it starts, for example when a Markdown file is opened) to update the copies it installed (those in a project, in a window with that project), unless their files were changed, and the older copies in `~/.claude/skills` and the `.claude/skills` of the workspace folders that it did not install (unzipped from the release, for example), which it overwrites after asking. Running the command again updates them, after asking before overwriting changed files. A copy newer than the skill of the extension (from a later release) is not replaced without asking.
- **Claude (claude.ai), and without VS Code**: download [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip), and upload it to the skills of Claude, or unzip it into the skills folder of the assistant (`~/.claude/skills/` or the project's `.claude/skills/` for Claude Code). The revision of the skill, raised each time it changes, is in the front matter of its SKILL.md (`metadata.revision`): a copy with a lower one is older. The skill is also in the [npm package of the embeddable viewer](docs/embed.md#agent-skill), for tools that install it without a network.

The guide also tells the assistant to read the diagnostics of the file. Agents that can read VS Code diagnostics (for example Copilot agent mode, or Claude Code connected to VS Code) can then find and fix arrows and headings that are not linked.

## Desktop app

The preview also comes as a desktop app for Windows, macOS and Linux, to read design documents without VS Code. It shows a document like the preview of the extension, updates it when the file is saved, exports it to the same HTML file as the extension, and compares it with its Git history. It has its own version and releases: download the installer from the [releases of the desktop app](https://github.com/playree/markdown-design-doc-viewer/releases?q=desktop&expanded=true).

The installers are not signed yet. See [the desktop app's guide](docs/desktop.md) for the warnings of the system on the first launch, and its usage.

## Command line (CI)

The HTML export also runs from the command line, to convert documents in CI or in a batch, without VS Code. It writes the same HTML file as the `Export Design Doc as HTML` command, with the diagrams rendered by the preview in headless Chrome. It needs Node.js 22 or later, and Chrome or Chromium.

```sh
npx markdown-design-doc-viewer export docs -o site     # all the Markdown files under docs/ to site/docs/*.html
npx markdown-design-doc-viewer export docs -o site --index --diff-base v1.0   # with their changes since the tag v1.0, and a list of them
```

It also captures a screen of a running web app as the HTML file of a wireframe (`capture`, see [Screens of a running app](#screens-of-a-running-app)).

`trace` reports requirements, open questions, changes and reasons for omissions across documents, with links to the source headings. It runs without Chrome.

`new` writes a new design document with front matter, chapters and tables from a schema of the [team rules](#team-rules-mdddrcjson). It warns if the rules leave values to fill in or the template violates a rule.

See [the command line's README](docs/cli.md) for its options and an example of GitHub Actions.

## Embedding in a web app

The viewer also comes as an npm package, [markdown-design-doc-viewer-embed](https://www.npmjs.com/package/markdown-design-doc-viewer-embed), to show design documents in a web app, such as a wiki or a review tool: a React component (`DesignDocViewer`), or a function for any page (`createViewer`), with the same diagrams, links and themes as the preview. It can also show a list of design documents (`DesignDocList`), the same as the list of the design docs of the extension.

```tsx
import { DesignDocViewer } from 'markdown-design-doc-viewer-embed/react';
import 'markdown-design-doc-viewer-embed/viewer.css';

<DesignDocViewer markdown={markdown} baseUrl="https://example.com/docs/" style={{ height: 600 }} />
```

See [the package's README](docs/embed.md) for its options.

## Settings

| Setting | Default | Description |
|---|---|---|
| `mdDesignDoc.splitMinWidth` | `1000` | Minimum preview width (px) for the side-by-side layout. |
| `mdDesignDoc.limitContentWidth` | `true` | In a wide preview, keep the text in a centered column up to 1280px wide (diagrams beside their steps still use the whole width). Also switched with the button in the preview's title bar, and applied to exported HTML. |
| `mdDesignDoc.showDetails` | `false` | Open the ranges of the [detailed design](#folding-the-detailed-design) (`<!-- detail -->`) and show the columns of tables with `detail=`; when off, the ranges are folded into bars and the columns are hidden. Also switched with the button in the preview's title bar, and applied to exported HTML. |
| `mdDesignDoc.designDocsFolder` | `""` | The folder to list the design documents from in the [design doc list](#design-doc-list), the **Design Docs** view and the Traceability view, as a path from the workspace folder (such as `docs/design`). Empty for the whole workspace folder. Also set with **List Design Docs from This Folder** in the context menu of a folder in the Explorer. |
| `mdDesignDoc.traceabilityScope` | `workspace` | Show the workspace's design documents (`workspace`) or the active Markdown tab (`currentFile`) in the [Traceability view](#finding-open-questions-and-omissions). Also switched with the button in the view's title bar. |
| `mdDesignDoc.stickyTableHeader` | `true` | Keep the header row of a long table at the top while scrolling through it (preview and exported HTML). |
| `mdDesignDoc.tableTreeHighlight` | `true` | In a table shown as a tree (`level=` of the [table options](#tables-of-items)), highlight the parents and children of the row under the pointer (preview and exported HTML). |
| `mdDesignDoc.syncEditor` | `true` | Sync the preview with the editor and enable double-click to jump to the source. |
| `mdDesignDoc.toc` | `true` | Show the table of contents at the right edge of the preview (preview and exported HTML). |
| `mdDesignDoc.headingNumbers` | `true` | With `autonumber`, show the arrow's number at the start of its linked heading (preview and exported HTML). |
| `mdDesignDoc.messageWrapWidth` | `40` | Break the labels of the arrows of the sequence diagrams into lines at this many characters (a full-width one counts as 2), so that long labels do not shrink the diagram (preview and exported HTML). A label with `<br>` is left as written. `0` does not break them. |
| `mdDesignDoc.diagramLook` | `neo` | Look of the mermaid diagrams: `neo` (mermaid's default, with shadows on flowchart nodes) or `classic` (flat, without shadows). A diagram with `config: look:` in its front matter keeps its own. |
| `mdDesignDoc.theme` | `auto` | Color theme of the preview: `auto` (VS Code's), `light` or `dark`. Also switched with the button in the preview's title bar. Exported HTML is always light. |
| `mdDesignDoc.frontMatter` | `true` | Show the YAML front matter at the top as a table of metadata, or as a header with `type: design_doc`. When off, it is hidden. |
| `mdDesignDoc.diagnostics` | `true` | Report link warnings and missing links of open Markdown files in the Problems panel. |
