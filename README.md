# Markdown Design Doc Viewer

[![CI](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml)
[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version/playree.markdown-design-doc-viewer.svg)](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)
[![Visual Studio Marketplace Installs](https://vsmarketplacebadges.dev/installs/playree.markdown-design-doc-viewer.svg)](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer)
[![Open VSX Version](https://img.shields.io/open-vsx/v/playree/markdown-design-doc-viewer)](https://open-vsx.org/extension/playree/markdown-design-doc-viewer)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English | [日本語](README.ja.md) | [Website](https://playree.github.io/markdown-design-doc-viewer/)

A viewer for design documents written in Markdown. Its main feature shows **mermaid sequence diagrams and flowcharts side by side with their step descriptions**.
Each arrow (or flowchart node) in the diagram is linked to a heading in the description, so you can jump back and forth between them. ER diagrams and state diagrams can be linked to their headings too.

![Hovering an arrow of the sequence diagram highlights its step on the right, clicking it scrolls to the step, and hovering a heading highlights its arrow](images/demo.gif)

**[Live sample](https://playree.github.io/markdown-design-doc-viewer/sample/)**: a design document exported to HTML ([examples/screenshot.md](examples/screenshot.md)). Hover the arrows and headings to try the highlighting in your browser.

## Quick start with AI

1. Install the extension from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer), or from [Open VSX](https://open-vsx.org/extension/playree/markdown-design-doc-viewer) in Cursor, Windsurf, VSCodium and other editors based on VS Code.
2. Run **Markdown Design Doc Viewer: Install Agent Skill for AI...** from the Command Palette, and choose `~/.claude/skills` (for Claude Code). GitHub Copilot in VS Code needs no setup: the extension comes with the skill.
3. Ask the AI assistant to write a design document, for example "Write a design document of the login feature". Open it in the preview to see its diagrams beside their steps.

For other assistants, or without VS Code, see [Writing with AI](#writing-with-ai).

## Features

- **Side-by-side layout** — in a wide preview, the diagram stays on the left while its step descriptions scroll on the right.
- **Arrow / node ⇔ heading links** — hover or click an arrow (or a flowchart node, an ER diagram entity, a state or a part of a wireframe) to highlight its step, or a heading to find it in the diagram. A sequence diagram and a flowchart of the same process can share their steps in tabs.
- **Missing links reported** — arrows without a step are faded and steps without an arrow are marked, in the preview and in the Problems panel, with quick fixes.
- **Notes that jump** — a note like "503 → Ⓒ" in a sequence diagram jumps to the branch labeled Ⓒ, also in another diagram of the document.
- **Plain Markdown** — the link syntax is made of mermaid comments and HTML comments, so the same file still renders correctly on GitHub and in the built-in Markdown preview.
- **Wireframes** — screen mock-ups written as HTML files (or screens of a running app captured with the command line) are numbered part by part and linked to their item tables and headings.
- **Tables of items** — tables of the items of a message, a file or a screen show two columns in one cell and their levels as a foldable tree.
- **Folding the detailed design** — the parts written for the implementation fold into bars, so that the document reads at the level of the basic design.
- **Traceability** — badges of the requirements, source processes and changes of each section, and open questions and omissions, listed in a view of the Explorer and reported by the command line.
- **Team rules** — a `.mdddrc.json` checks the front matter, the chapters, the columns of the tables, the names of the systems, the error codes and the words of the documents.
- **Design document friendly** — front matter as the document's header, syntax highlighting, GitHub alerts, task lists, footnotes and sticky table headers.
- **Preview tools** — editor sync, table of contents, find, zoom of diagrams and images, copying, line numbers and visible spaces of code blocks, resizable columns and a light / dark switch.
- **Compare with Git history or another file** — the blocks added, changed and deleted are marked in the preview, with the words changed highlighted.
- **Design doc list** — the design documents of the workspace in a table of their metadata, and in the **Design Docs** view of the Explorer.
- **HTML export** — a single HTML file with the same layout and links, for one document or all of them, from VS Code or the command line.

![Task lists, GitHub alerts and a collapsible section in the preview](images/screenshot-markdown.png)

## Guides

The README shows each feature in short. Their syntax and rules in detail are in these guides:

| Guide | Contents |
|---|---|
| [Linking diagrams and headings](docs/diagrams.md) | The syntax and the rules of the links, the warnings and quick fixes, notes that jump, splitting a long sequence, flowcharts, ER diagrams, state diagrams and diagrams in tabs |
| [Wireframes](docs/wireframes.md) | Screen mock-ups in HTML, their parts and options, and screens of a running app |
| [Tables of items](docs/tables.md) | The table options: `merge=`, `level=`, `group`, `item=`, `kind=` and `detail=` |
| [Folding the detailed design](docs/detailed-design.md) | The `<!-- detail -->` markers, and the detailed design in exported HTML |
| [Traceability](docs/traceability.md) | `trace:` comments, TODOs and OMITs, the **Traceability** view and source ledgers |
| [Team rules (.mdddrc.json)](docs/team-rules.md) | All the rules of a `.mdddrc.json`, their schemas and severities |
| [Preview features](docs/preview.md) | The layout, editor sync, table of contents, zoom, themes, comparison, HTML export and the design doc list |
| [Command line](docs/cli.md) · [Desktop app](docs/desktop.md) · [Embedding in a web app](docs/embed.md) | The other ways to use the viewer |
| [Authoring guide for AI](docs/ai-authoring-guide.md) | The guide for AI assistants (see [Writing with AI](#writing-with-ai)) |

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

- `%% @link-headings` in a mermaid block (a sequence diagram, a flowchart, an ER diagram or a state diagram) shows it side by side with the headings after it, up to `<!-- link-headings:end -->`, the next linked diagram or the end of the document.
- An arrow is linked to the heading with the same text (a number at the start of the heading, such as `### 3.`, is ignored). `%% @ref <heading>` links the next arrow to another heading, and `%% @ref-pair <heading>` a call and its return.
- Arrows without a linked heading are shown faded, and headings without an arrow get a "no arrow" mark. These and the warnings are also reported in the Problems panel, with quick fixes.
- With `autonumber`, linked headings show the arrow's number. Write the headings without numbers.
- Front matter is optional: with `type: design_doc`, it is shown as the document's header (see [Design document header](#design-document-header)).
- The diagrams are drawn with Mermaid 13, which comes with the extension, the desktop app and the command line. A few features of earlier Mermaid versions, such as Font Awesome icons, are not drawn (see [Mermaid version](docs/diagrams.md#mermaid-version)).

See [Linking diagrams and headings](docs/diagrams.md) for all the syntax and rules.

![The arrow "Refund ID" without a heading is faded, and the heading "Restock items" without an arrow gets a "no arrow" mark](images/screenshot-link-checks.png)

### Notes that jump to a branch

In a sequence diagram, label a place (such as a branch of `alt`) with a circled letter, and a note with that letter in its text (`503 → Ⓒ`) jumps to it: hover it to highlight the branch, click it to scroll there, and go back with **↩**. `%% @anchor` and `%% @goto` name labels freely, also to continue a long sequence split into several diagrams. See [Notes that jump to a branch](docs/diagrams.md#notes-that-jump-to-a-branch).

![A note that jumps to Ⓑ is hovered, which highlights the badge Ⓑ and its branch](images/screenshot-note-jumps.png)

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

Horizontal flowcharts (`LR` / `RL`) show their steps below them. See [Flowcharts](docs/diagrams.md#flowcharts).

### ER diagrams and state diagrams

ER diagrams (`erDiagram`) and state diagrams (`stateDiagram` / `stateDiagram-v2`) are linked like flowcharts, with their **entities** and **states** in place of nodes, for example to put the definition of each table or the description of each state beside the diagram. See [ER diagrams and state diagrams](docs/diagrams.md#er-diagrams-and-state-diagrams).

### Sequence diagrams and flowcharts in tabs

Diagrams with `%% @link-headings` written one right after the other (with only blank lines between them) are linked to the same steps after them, and shown in tabs in the left column: for example a sequence diagram (who calls whom) and a flowchart of the same process (where it branches and joins). See [Sequence diagrams and flowcharts in tabs](docs/diagrams.md#sequence-diagrams-and-flowcharts-in-tabs).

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

A part is linked to the heading numbered like it and to the rows of the item table with its number. GitHub and other viewers show the image (or the link) instead. A screen of a running web app can also be captured as a wireframe with the [command line](docs/cli.md#capturing-screens). See [Wireframes](docs/wireframes.md).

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

`Markdown Design Doc Viewer: Show Design Docs` lists the documents with `type: design_doc` in the workspace, in a table of their titles, versions, statuses and update dates, with a search box and sortable columns. The **Design Docs** view of the Explorer shows them as a tree, and exports them all to HTML at once. See [Design doc list](docs/preview.md#design-doc-list).

## Traceability

Place a `trace:` comment after a top-level heading to show the requirements (`req`), source process IDs (`src`) and kind of change (`change`) of its section as badges, and write open questions and reasons for omissions in `> [!TODO]` and `> [!OMIT]`:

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

The table of contents marks them, the **Traceability** view of the Explorer lists them across the workspace or in the current file, and the command line reports them for several documents. Requirement IDs can be checked against the `requirements:` of the front matter, and source processes against ledgers of an earlier design. See [Traceability](docs/traceability.md) and the [traceability example](examples/traceability.md).

## Folding the detailed design

A design document that is the input of its implementation holds parts of the detailed design along with the basic design. To let readers see the basic design first, mark the detailed parts with HTML comments: the preview folds them into bars.

````markdown
### Verify password

Hashes the password entered and compares it with the stored hash.

<!-- detail -->
- bcrypt, cost 12. If no user matches, a dummy hash is compared so that the time does not tell.
- Five failures in a row lock the account for 30 minutes.
<!-- detail:end -->
````

A bar opens when clicked, and the button in the preview's title bar opens and folds them all. Exported HTML can leave them out, for a file of the basic design only. On GitHub, the whole text is shown. See [Folding the detailed design](docs/detailed-design.md).

## Tables of items

Tables of the items of a message, a file or a screen tend to have many columns, and their nesting is hard to read. Write the table options in an HTML comment right before the table:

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

`merge=` shows several columns in one cell, `level=` shows the rows as a tree of their levels, `group` folds the rows under a heading row, and `detail=` folds the columns of the detailed design. Without the comment (and on GitHub), the table is shown as it is. See [Tables of items](docs/tables.md).

## Team rules (.mdddrc.json)

Write the rules of your team in a `.mdddrc.json` to check the design documents with them, instead of a script of your own: the keys and values of the front matter, the chapters and their order, the columns of the tables of each kind, the names of the systems, the values of `change` of the traces, the error codes and words to avoid. Breaking a rule is reported with the other warnings: at the top of the preview, in the Problems panel and by the [command line](#command-line-ci) (`--strict` fails), which also writes a new document from them.

```json
{
  "rules": {
    "frontMatter": {
      "required": ["title", "version", "status", "updated"],
      "properties": { "status": { "enum": ["Draft", "Review", "Approved"] } }
    },
    "vocabulary": {
      "terms": [{ "name": "Order API", "aliases": ["Order service"] }]
    }
  }
}
```

See [Team rules](docs/team-rules.md) for all the rules, and [examples/rules](examples/rules) for an example.

## Writing with AI

To have an AI assistant (Claude Code, GitHub Copilot, Cursor and so on) write documents in this format, give it the [authoring guide for AI](docs/ai-authoring-guide.md) ([日本語](docs/ai-authoring-guide.ja.md)). Copy it into your project's instructions file (`CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md` and so on), or tell the assistant to read it.

The guide is also packaged with the usage of the [command line](#command-line-ci) as an [Agent Skill](https://agentskills.io/). The assistant then uses it when asked to write a design document, without copying the guide into the instructions file. The skill is in English, and writes in the language of the request.

- **GitHub Copilot in VS Code**: the extension comes with the skill, so Copilot can use it as soon as the extension is installed (VS Code 1.109 or later).
- **Claude Code and other assistants**: run **Install Agent Skill for AI...** from the Command Palette, and choose `~/.claude/skills` (Claude Code, for all projects), the `.claude/skills` of a workspace folder (Claude Code, for that project; commit it to share it with the team), or the skills folder of another assistant. The skill is copied into its folder `markdown-design-doc` there.
- **Claude (claude.ai), and without VS Code**: download [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip), and upload it to the skills of Claude, or unzip it into the skills folder of the assistant (`~/.claude/skills/` or the project's `.claude/skills/` for Claude Code).

<details>
<summary>Updating the skill</summary>

- When an update of the extension has a newer skill, the extension offers once (when it starts, for example when a Markdown file is opened) to update the copies it installed (those in a project, in a window with that project), unless their files were changed, and the older copies in `~/.claude/skills` and the `.claude/skills` of the workspace folders that it did not install (unzipped from the release, for example), which it overwrites after asking. Running the command again updates them, after asking before overwriting changed files. A copy newer than the skill of the extension (from a later release) is not replaced without asking.
- The revision of the skill, raised each time it changes, is in the front matter of its SKILL.md (`metadata.revision`): a copy with a lower one is older. The skill is also in the [npm package of the embeddable viewer](docs/embed.md#agent-skill), for tools that install it without a network.

</details>

The guide also tells the assistant to read the diagnostics of the file. Agents that can read VS Code diagnostics (for example Copilot agent mode, or Claude Code connected to VS Code) can then find and fix arrows and headings that are not linked.

## Desktop app

The preview also comes as a desktop app for Windows, macOS and Linux, to read design documents without VS Code. It shows a document like the preview of the extension, updates it when the file is saved, exports it to the same HTML file as the extension, and compares it with its Git history or another file. It has its own version and releases. On Windows, install it from the [Microsoft Store](https://apps.microsoft.com/detail/9p9n1qj43tvr), which also keeps it up to date. On macOS and Linux, or on Windows without the Store, download the installer from the [releases of the desktop app](https://github.com/playree/markdown-design-doc-viewer/releases?q=desktop&expanded=true).

The installers of the releases are not signed yet (the app of the Store is). See [the desktop app's guide](docs/desktop.md) for the warnings of the system on their first launch, and the usage of the app.

## Command line (CI)

The HTML export also runs from the command line, to convert documents in CI or in a batch, without VS Code. It writes the same HTML file as the `Export Design Doc as HTML` command, with the diagrams rendered by the preview in headless Chrome. It needs Node.js 22 or later, and Chrome or Chromium.

```sh
npx markdown-design-doc-viewer export docs -o site     # all the Markdown files under docs/ to site/docs/*.html
npx markdown-design-doc-viewer export docs -o site --index --diff-base v1.0   # with their changes since the tag v1.0, and a list of them
```

It also captures a screen of a running web app as the HTML file of a wireframe (`capture`, see [Screens of a running app](docs/wireframes.md#screens-of-a-running-app)).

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
| `mdDesignDoc.traceabilityScope` | `workspace` | Show the workspace's design documents (`workspace`) or the active Markdown tab (`currentFile`) in the [Traceability view](docs/traceability.md#finding-open-questions-and-omissions). Also switched with the button in the view's title bar. |
| `mdDesignDoc.stickyTableHeader` | `true` | Keep the header row of a long table at the top while scrolling through it (preview and exported HTML). |
| `mdDesignDoc.tableTreeHighlight` | `true` | In a table shown as a tree (`level=` of the [table options](#tables-of-items)), highlight the parents and children of the row under the pointer (preview and exported HTML). |
| `mdDesignDoc.syncEditor` | `true` | Sync the preview with the editor and enable double-click to jump to the source. |
| `mdDesignDoc.toc` | `true` | Show the table of contents at the right edge of the preview (preview and exported HTML). |
| `mdDesignDoc.headingNumbers` | `true` | With `autonumber`, show the arrow's number at the start of its linked heading (preview and exported HTML). |
| `mdDesignDoc.messageWrapWidth` | `40` | Break the labels of the arrows of the sequence diagrams into lines at this many characters (a full-width one counts as 2), so that long labels do not shrink the diagram (preview and exported HTML). A label with `<br>` is left as written. `0` does not break them. |
| `mdDesignDoc.diagramLook` | `neo` | Look of the mermaid diagrams: `neo` (mermaid's default, rounder shapes with shadows) or `classic` (the flat look and colors of mermaid 12 and earlier). A diagram with `config: theme:` in its front matter keeps its own theme. |
| `mdDesignDoc.theme` | `auto` | Color theme of the preview: `auto` (VS Code's), `light` or `dark`. Also switched with the button in the preview's title bar. Exported HTML is always light. |
| `mdDesignDoc.frontMatter` | `true` | Show the YAML front matter at the top as a table of metadata, or as a header with `type: design_doc`. When off, it is hidden. |
| `mdDesignDoc.diagnostics` | `true` | Report link warnings and missing links of open Markdown files in the Problems panel. |
