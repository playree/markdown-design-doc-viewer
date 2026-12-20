# markdown-design-doc-viewer

[![npm](https://img.shields.io/npm/v/markdown-design-doc-viewer.svg)](https://www.npmjs.com/package/markdown-design-doc-viewer)
[![CI](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/playree/markdown-design-doc-viewer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/playree/markdown-design-doc-viewer/blob/main/LICENSE)

English | [日本語](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/cli.ja.md)

The command line of [Markdown Design Doc Viewer](https://github.com/playree/markdown-design-doc-viewer), to export design documents written in Markdown to single HTML files, in CI or in a batch, without VS Code.

The HTML is the same as the VS Code extension's `Export Design Doc as HTML` command writes: **mermaid sequence diagrams and flowcharts are shown side by side with their step descriptions**, and each arrow (or flowchart node) is linked to its heading, highlighted when hovered or clicked. The diagrams are rendered with headless Chrome and local images are embedded, so the file can be opened in any browser or printed to PDF.

![Hovering an arrow of the sequence diagram highlights its step on the right, clicking it scrolls to the step, and hovering a heading highlights its arrow](https://raw.githubusercontent.com/playree/markdown-design-doc-viewer/main/images/demo.gif)

**[Live sample](https://playree.github.io/markdown-design-doc-viewer/sample/)**: an HTML file written by this command from [examples/screenshot.md](https://github.com/playree/markdown-design-doc-viewer/blob/main/examples/screenshot.md).

## Usage

```sh
npx markdown-design-doc-viewer export docs -o site     # all the Markdown files under docs/ to site/docs/*.html
npx markdown-design-doc-viewer export docs -o site --index   # plus site/index.html, a list of the documents
npx markdown-design-doc-viewer export docs -o site --diff-base v1.0   # with their changes since the tag v1.0
npx markdown-design-doc-viewer export docs/order.md --diff-with drafts/order.md   # with its changes since another file
npx markdown-design-doc-viewer export README.md        # README.html next to it
npx markdown-design-doc-viewer capture http://localhost:5173/signin -o docs/screens/signin.html --width 375   # a screen as a wireframe
npx markdown-design-doc-viewer trace docs > trace-report.md
npx markdown-design-doc-viewer new docs/order.md --schema "Basic design"   # a new design doc from the rules of .mdddrc.json
```

Installed in a project (`npm install --save-dev markdown-design-doc-viewer`), the command is `md-design-doc`:

```sh
md-design-doc export docs -o site
```

## Requirements

- Node.js 22 or later.
- Chrome or Chromium for `export` and `capture`: `--chrome <path>` or `$CHROME_PATH`, else a Chromium installed with `npx playwright-core install chromium`, else the Google Chrome installed on the system (GitHub Actions' Ubuntu runners have one).
- For documents in Japanese or other CJK languages, a font for them (`fonts-noto-cjk` on Debian / Ubuntu), or their diagrams are drawn with boxes.

## Options

| Option | Description |
|---|---|
| `-o`, `--out-dir <dir>` | Write the HTML files to this folder, in the same subfolders as the documents under `--root`. By default, each one is written next to its document. |
| `--root <dir>` | Folder that image paths starting with `/` are relative to (the workspace in VS Code). Images in it or in the document's folder are embedded; others stay links. Default: the current folder. |
| `--lang <lang>` | Language of the texts added to the document and of the link warnings: `en` (default) or `ja`. |
| `--diagram-look <look>` | Look of the diagrams: `neo` (default, mermaid's, rounder shapes with shadows) or `classic` (the flat look and colors of mermaid 12 and earlier). |
| `--split-min-width <px>` | Minimum window width (px) for the diagrams beside their steps. Default: `1000`. |
| `--full-width` | Do not keep the text in a centered column up to 1280px wide. |
| `--no-heading-numbers` | Do not show the arrow numbers (`autonumber`) at the start of the linked headings. |
| `--message-wrap-width <n>` | Break the labels of the arrows of the sequence diagrams into lines at `<n>` characters (a full-width one counts as 2). `0` does not break them. Default: `40`. |
| `--no-front-matter` | Hide the YAML front matter (shown as a table of metadata, or as a header with `type: design_doc`). |
| `--no-sticky-table-header` | Do not keep the header row of a long table at the top while scrolling. |
| `--no-table-tree-highlight` | Do not highlight the parents and children of the row under the pointer in the tables shown as trees (`level=` of the table options). |
| `--no-toc` | Do not show the table of contents (headings h1-h5) that opens when hovering the right edge of the page. |
| `--details` | Open the ranges of the detailed design (`<!-- detail -->`), and show the columns of tables with `detail=`, when the page is opened. By default, each of them is folded into a bar that opens it when clicked; a button at the bottom right of the page opens and folds them all. |
| `--no-details` | Export only the basic design, for example for submission: without the ranges of the detailed design nor the columns of tables with `detail=`. The page title and index use the front matter title, the first remaining `#` heading, or the file name. The table of contents lists the remaining headings. Arrows and parts pointing into the omitted ranges lose their links. Footnotes referenced only in those ranges are omitted. Markdown links to omitted headings and footnotes keep their text, and links to remaining footnotes follow their new numbers. Links written in raw HTML stay as written. Warnings, including wireframe selector warnings, cover the whole document. Mermaid renders only the diagrams in the export. Incompatible with `--details`, `--diff-base` and `--diff-with`. |
| `--chrome <path>` | Chrome or Chromium to render the diagrams with. |
| `--strict` | Fail when a document has a warning: a link warning (a broken `@ref`, a misplaced marker, or a label of a note defined twice or not found by a jump), table options that cannot be applied, a selector of the parts of a wireframe (`item.<number>=`) that matches nothing, an `%% @ref-pair` without a call or return, an `autonumber N` (N above 1) of a sequence diagram with `%% @link-headings` that does not continue the numbers of the previous sequence diagram with `%% @link-headings`, a traceability warning (an invalid `<!-- trace: … -->`, a `req` ID missing from a declared `requirements:` list, an alert without an explanation, a source ledger of `trace-sources` that cannot be read or is invalid, and, only when the document declares `trace-sources` and all its ledgers are read, a `src` ID missing from them), or a warning of the rules of its `.mdddrc.json` (see below). Arrows and headings that are only not linked do not fail. |
| `--config <file>` | Check all the documents with the rules of this file, instead of the `.mdddrc.json` of each document. The exit status is 2 when the file does not exist. |
| `--no-config` | Do not check the documents with the rules of a `.mdddrc.json`. |
| `--diff-base <rev>` | Show the changes of each document since the git revision `<rev>` (a tag, a commit or a branch), as the VS Code extension shows its differences from a revision: the blocks added, changed and deleted are marked with green, blue and red bands, the words changed are highlighted, and the old version of a changed diagram is shown folded below it. A bar at the bottom of the page goes from one change to the next, and hides or shows them. A document the revision does not have at its path (added or renamed since) is shown as all added. Requires git, and the history of the revision in the clone (see [GitHub Actions](#github-actions)). With `--index`, the list has a column of the changes of each document. |
| `--diff-with <file>` | Show the changes of the document since the Markdown file `<file>`, such as an earlier design document, one written by AI or a revised copy, as the VS Code extension compares a document with another file. The changes are marked like with `--diff-base`, and the bar shows the name of the file. Only with one file to export (not a folder) other than `<file>`, and incompatible with `--diff-base`. The images and wireframes of the deleted and old blocks are looked up from the folder of the exported document. |
| `--index` | Also write `index.html` in `--out-dir` (required), a list of the exported documents: a table for each folder, with their title (linked), file name, and the `version`, `product`, `status` and `updated` of their front matter. The page has a search box that filters the documents, and its column headers sort them. |
| `--index-title <title>` | Title of `index.html`. Default: `Design Docs` (`設計書一覧` with `--lang ja`). |
| `--index-design-docs` | List only the design docs (`type: design_doc` in their front matter) in `index.html`. The other documents are still exported. |
| `--shared-assets` | Write the styles and the script of the pages once, to `assets/` in `--out-dir` (required), instead of in each HTML file (about 85 KB each), and refer to them from the pages and `index.html`. Their file names have a digest of their content (`md-design-doc.<hash>.css` and `.js`), so pages exported by another version keep theirs. The pages then need that folder at the same place beside them, so copy or publish the whole `--out-dir`. The files of an earlier export are not deleted. |
| `-h`, `--help` | Show the help. |
| `-v`, `--version` | Show the version. |

Folders are searched for `*.md` and `*.markdown` files, including their subfolders, except `node_modules` and folders starting with a dot. Link warnings and the warnings of table options are written to the standard error (as annotations in GitHub Actions).

The Markdown links of the documents to one another (`[Order](order.md#register-order)`) lead to their exported files (`order.html#register-order`), and their other Markdown links to local files (such as other documents or `spec.pdf`) lead to those files from the folder of the HTML file, so that they still work with `--out-dir`. Their paths are relative to the folder of the document (or with a leading `/` to `--root`, as the images). Links written in HTML are left as they are. An exported file opened at a heading (`order.html#register-order`) scrolls to it.

The rules of the team in the `.mdddrc.json` nearest to each document are checked too: the one in its folder, or in a folder above it up to `--root` (only in its folder for a document outside `--root`), compared by their real paths. Only that one applies, not merged with those above it, and when it has errors (not JSON, a regular expression that is wrong…), they are reported on the first line of the document (rule `config`) and no rule applies. The warnings of the rules end with their rule in brackets, e.g. `docs/order.md:12: warning: The table of kind "message" has no column "Length". [table.column]`; those whose severity is `info` are not reported. See [Team rules](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/team-rules.md) for the rules.

The exit status is 1 when a document could not be exported (also when git fails with `--diff-base`, e.g. for an unknown revision) or has a diagram mermaid cannot render (its HTML is written anyway), or with `--strict` a warning, and 2 for a wrong command line (also for `--diff-with` with more than one file or a folder to export, with the file to export itself or with a file that does not exist, for `--no-details` with `--details`, `--diff-base` or `--diff-with`, and for `--config` with `--no-config`).

## Traceability reports

`trace` reads one or more Markdown files or folders and writes one report for the whole input. It uses the `trace:` comments and `[!TODO]` and `[!OMIT]` alerts from [Traceability](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/traceability.md). Chrome is unnecessary.

```sh
md-design-doc trace docs design/checkout.md --root . > trace-report.md
md-design-doc trace docs --format csv > trace-report.csv
md-design-doc trace docs --format json > trace-report.json
```

- A folder is searched the same way as for `export`. The report lists the documents and headings that refer to each requirement ID. It also lists IDs declared in `requirements:` across the input that no input document refers to.
- The report lists open questions, changes and omissions with reasons. Each entry links to its heading, or to the document if it has no heading. Heading fragments use the viewer's IDs, with a suffix for repeated headings. Paths are relative to the directory you run the command in. Save the Markdown report there so that its links open the source files.
- `--format` defaults to `md`. CSV has columns `kind,requirement,document,path,heading,line,href,text`. Its row kinds are `requirement` (one per reference), `unused_requirement`, `todo`, `change` and `omission`. The `text` column holds the open question, kind of change or reason for omission. JSON groups entries under `requirements`, `unusedRequirements`, `todos`, `changes` and `omissions`. Each referenced requirement has an `id` and `references`. In both formats, `line` is the one-based source line of the comment or alert.
- `trace` and `export` read `trace-sources` paths relative to the document. They permit its folder and `--root` (the current directory by default), including subfolders. A symlink must resolve inside one of these folders to a file of the same format.
- Source coverage combines the input documents that declare the same resolved ledger path. A process can have multiple rows, one for each documented heading or heading with a reasoned omission. A heading whose only OMIT alerts have empty reasons supplies no coverage. Omissions without a `src` still appear in the omissions list. A process with no valid match is reported as uncovered at its line in the ledger.
- When the report includes ledger coverage, CSV adds the `ledger`, `process` and `status` columns and rows of kind `source` (the omission reason is in `text`). JSON adds a `sources` array with `ledger`, `process`, `status` and, where applicable, `location` and `reason`. Status values are `documented`, `omitted` and `uncovered`.
- CSV source cells that could be interpreted as spreadsheet formulas start with an apostrophe. Use JSON when you need the original values.
- The report goes to stdout and traceability warnings go to stderr. Exit status is 0 when the report was written, including when there are warnings, 1 when a Markdown input could not be read and 2 for invalid arguments or an empty search result.

## Creating a document from the rules

`new` writes a new design document from a schema of the [team rules](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/team-rules.md) (`.mdddrc.json`), with the values the rules give. What they do not give, and what the document written still breaks of them (even with all its values given, a `default` not in its `enum` for example), is warned of. Chrome is unnecessary.

```sh
md-design-doc new docs/order.md --schema "Basic design"
md-design-doc new docs/order.md --config rules/.mdddrc.json
```

| Option | Description |
|---|---|
| `--schema <name>` | The schema to follow, by its `name`. It can be left out when the rules have only one schema (or none: then only `rules` apply). |
| `--config <file>` | The rules to follow, instead of the `.mdddrc.json` nearest to the new file, in its folder or a folder above it up to `--root`. |
| `--root <dir>` | Where to stop looking for the `.mdddrc.json`. Default: the current folder. |

- **Front matter**: the keys of the `match` of the schema, and the keys `required` by `rules` and by the schema. The value of a key is that of `match` (the first one of a list, from the chosen schema first), else the `default` of the key in `properties` (the last one when several of the rules that apply give one, in the order of `rules`, then of the schemas in `schemas`, the chosen one and the others that apply), else the first value of its `enum` that all its enums have (for `[a, b]` in `rules` and `[b, c]` in the schema, `b`).
- **Title and chapters**: a `#` title (the value of `title`, else the name of the file), and the heading of each chapter of `headings.chapters` using its `template` (for example, `"1. Overview"`), or its `text`. Shared headings follow the chapter orders of the applicable rules where those orders agree.
- **Tables**: for each kind of `tables` with configured columns, a table with a header row after `<!-- table: kind=… -->`. It uses `requiredColumns`, or `nonEmpty` when there are no required columns. The table of `errorCodes.table` also includes the code column.
- The other schemas whose `match` the front matter matches also apply. The values that already match them are kept.
- A value or a chapter heading the rules do not give (a key without `match`, `default` nor `enum`, a chapter of a `pattern` without `template`) is written with a placeholder (`"<owner>"`, the pattern itself), and warned of. The template is then checked with the rules, and what still breaks one (a `template` that does not match its chapter, a `default` not in `enum`…) is warned of as by `export`, e.g. `docs/order.md:13: warning: Number the chapters. [heading.pattern]`.
- The folder of the file is made when it does not exist. An existing file is not overwritten.
- The exit status is 0 when the file was written (warnings are allowed), 1 when the file exists, no `.mdddrc.json` was found or it has errors, and 2 for a wrong command line (also for an unknown schema, or without `--schema` when the rules have several).

## Capturing screens

`capture` writes a screen of a running web app (on its development server, for example; a `file:` URL works too) as the HTML file of a [wireframe](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/wireframes.md): the page as it is shown in headless Chrome, also when its scripts draw it (a single-page app), without its scripts and with the styles that apply to it, so that the preview shows it as in a browser. Its images and the fonts it uses are embedded, so the file stands alone (for a `file:` page, only local files in its folder or the current folder).

```sh
md-design-doc capture http://localhost:5173/signin -o docs/screens/signin.html --width 375
```

- The style sheets are taken in with the rules that scripts added (CSS-in-JS), and the page is laid out as in the window it was captured in: the `@media` rules are kept or left out for its width and height, and the lengths relative to the window (`100vh`) are in pixels. Write the `--width` as the `width=` of the wireframe.
- The state of the form controls (the text typed, the boxes checked, the options selected) is kept. The text of a password is masked, and the hidden fields and the `<meta>` elements (which may have tokens of the session) are left out. Dialogs and popovers open in the top layer are kept where they are shown.
- What the first view does not show, such as an error message, a dialog or another tab, is captured after actions on the page: `--fill`, `--click`, `--hover` and `--press`, done in their order. Wait with `--wait-for` for what they show:

  ```sh
  md-design-doc capture http://localhost:5173/signin -o docs/screens/signin-error.html --width 375 \
    --fill '#email=a@example.com' --fill 'input[name=password]=wrong' --click 'button[type=submit]' --wait-for '[role=alert]'
  ```

- For more, a Playwright script given with `--script` prepares the page: its default export is called with the [page](https://playwright.dev/docs/api/class-page) once it is open, and its export `setup` before it is opened, for example to give the answers of the API that the screen needs:

  ```js
  // error.mjs
  export async function setup(page) {
    await page.route('**/api/signin', (route) => route.fulfill({ status: 401, json: { message: 'Wrong password.' } }));
  }
  export default async function (page) {
    await page.getByLabel('Email').fill('a@example.com');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('alert').waitFor();
  }
  ```

- The parts of the screen are numbered in the options of the wireframe, which stay when it is captured again: `<!-- wireframe: link-headings width=375 item.1="#email" item.2="button[type=submit]" -->`.
- Not captured: the looks of `:hover` and `:focus` (the elements that hovering shows are), the backdrop of a modal `<dialog>` (`::backdrop`), the content of frames and of the shadow roots of web components, and videos.

| Option | Description |
|---|---|
| `-o`, `--out <file.html>` | Write the HTML file here (required). Its folder is created if needed. |
| `--width <px>` | Width of the window. Default: `1280`. |
| `--height <px>` | Height of the window, which `100vh` is. Default: `800`. The whole page is captured, however long. |
| `--color-scheme <scheme>` | `light` (default) or `dark`, for the pages that follow the color scheme of the system. |
| `--storage-state <file>` | Cookies and local storage to open the page with: a [storage state](https://playwright.dev/docs/auth) of Playwright, for example of a signed-in user. |
| `--script <file.mjs>` | Playwright script that prepares the page (see above). It runs as your code, with the access of the command. |
| `--fill <selector>=<text>` | Types the text into the field. The selector ends at the first `=` outside brackets and quotes (`input[name=email]=a@example.com`). |
| `--click <selector>` | Clicks the element. |
| `--hover <selector>` | Moves the pointer over the element. |
| `--press <key>` | Presses the key, for example `Enter` or `Escape`. |
| `--wait-for <selector>` | Waits for the element to be shown before capturing the page. |
| `--wait <ms>` | Waits this long before capturing the page, for example for an animation. |
| `--chrome <path>` | Chrome or Chromium to open the page with. |

The selectors are those of Playwright: CSS selectors, and its own ones such as `text=Sign in`. The page is opened when the network is idle, and an action waits up to 30 seconds for its element. The exit status is 1 when the page could not be opened or an action failed (no file is written), and 2 for a wrong command line. The images and fonts that could not be fetched are left as links, and the style sheets left out, with a warning.

## GitHub Actions

For example, to publish the documents of a repository as an artifact of each build:

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npx markdown-design-doc-viewer export docs -o site
- uses: actions/upload-artifact@v4
  with:
    name: design-docs
    path: site
```

To show the changes since the last release with `--diff-base`, check out the history, which `actions/checkout` leaves out by default:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0   # the tags and commits to compare with
- run: npx markdown-design-doc-viewer export docs -o site --index --diff-base v1.0
```

## Writing linked documents

A diagram is linked to the headings after it with `%% @link-headings` in the diagram; arrows and nodes are matched with the headings by their text, or with `%% @ref`. See [Linking diagrams and headings](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/diagrams.md) for the syntax, and the [authoring guide for AI](https://github.com/playree/markdown-design-doc-viewer/blob/main/docs/ai-authoring-guide.md) to have an AI assistant write documents in this format. The guide and the usage of this command are also packaged as an Agent Skill: [markdown-design-doc-skill.zip](https://github.com/playree/markdown-design-doc-viewer/releases/latest/download/markdown-design-doc-skill.zip).

To preview the documents while writing them, with the editor and the preview in sync, use the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=playree.markdown-design-doc-viewer).

## License

[MIT](https://github.com/playree/markdown-design-doc-viewer/blob/main/LICENSE)
