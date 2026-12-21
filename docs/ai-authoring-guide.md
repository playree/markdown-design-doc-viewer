# Writing design documents for Markdown Design Doc Viewer

English | [日本語](ai-authoring-guide.ja.md)

Follow these rules when you write a design document in Markdown. The document is previewed with the VS Code extension "Markdown Design Doc Viewer". The preview shows a mermaid sequence diagram (or flowchart, ER diagram or state diagram) on the left and the step descriptions after it on the right. Each arrow of the diagram (each node of a flowchart, entity of an ER diagram or state of a state diagram) is linked to the heading with the same text. The goal is that every arrow (node, entity or state) is linked to a heading and every step heading is linked to one of them. A screen design can also show a wireframe of the screen (an HTML file) beside the descriptions of its numbered parts. Edge, relationship and transition labels are not linked, so do not write headings for them.

## Template

````markdown
---
type: design_doc
title: Login Feature Design
version: 1.0
product: <product name>
status: Draft
updated: 2026-10-10
---

# Login Feature Design

<details>
<summary>Change history</summary>

| Version | Date | Changes |
|---|---|---|
| 1.0 | 2026-10-10 | First version |

</details>

## Sequence

```mermaid
%% @link-headings
sequenceDiagram
    autonumber
    participant API
    participant Auth
    participant DB

    API->>Auth: Authenticate user
    Auth->>DB: Fetch user
    DB-->>Auth: User record
    %% @ref Issue token
    Auth-->>API: Return access token
```

## Steps

### Authenticate user

What happens, inputs, validation, errors.

### Fetch user

The query and the conditions under which authentication fails.

### User record

The columns returned.

### Issue token

The token's claims. It expires after 1 hour[^expiry].

<!-- link-headings:end -->

## Next section

[^expiry]: A shorter expiry is preferred, but it stays at 1 hour until refresh tokens are supported.
````

## Sequence diagram

- Write the flow as one ` ```mermaid ` block that starts with `sequenceDiagram`.
- Put `%% @link-headings` on a line of its own inside the block. Without it, the diagram is not shown side by side and nothing is linked.
- Put the diagram at the top level of the document, not inside a list or blockquote.
- Keep each arrow label (the text after `:`) short and unique within the diagram. It becomes the step heading.
- To number the steps, use `autonumber`. The preview then shows the arrow's number next to its heading (unless `mdDesignDoc.headingNumbers` is off), so do not write the numbers in the headings.
- Other mermaid diagrams (class diagrams, Gantt charts, diagrams without `%% @link-headings`…) are rendered normally. Do not put `%% @ref` or `%% @ref-pair` in them.
- Show the conditions and where processing resumes. Use `alt` / `else` for alternative paths and `opt` for a step that runs only when a condition holds. Put shared steps after `end` where the paths rejoin.
- If a path returns successfully early (for example, on a cache hit), put its response in its own `alt` / `else` branch and keep any remaining work in the branch that needs it. Use `break` when an error ends the sequence. If an `errorCodes` rule applies to the document, include an error code in each `break` (see Team rules).
- Avoid long runs of self-arrows (`S->>S`) that hide decisions inside a participant. If branching is the main part of an internal process, show it in a flowchart after the sequence diagram so the two appear in tabs (see Flowchart), or give it a section with its own diagram.
- When a step continues in another place of the diagram (for example an error found early that is answered in the error branch of an `alt` block), label that place with a circled letter and point to it from a note: `Note over S: Ⓒ` as the first line of the branch (or the letter at the start of its condition, `else Ⓒ Error`), and `Note over S: HNY90000 → 503 → Ⓒ Error response` where the processing leaves. Use `Ⓐ`–`Ⓩ`, and label only one place of a diagram with each letter (any number of notes may jump to it). For a label that is not a circled letter, write `%% @anchor <label>` on the line before the note or the branch (which needs a condition: not a bare `else`), and `%% @goto <label>` on the line before the note that jumps. A note is a label or a jump, not both. Notes are not steps: do not write headings for them.
- When a sequence is too long to read as one diagram (more than about 15–20 arrows), or has stages that can be read on their own (order, payment, shipping), split it into several diagrams. Give each part a section heading of its own (`## (2) Payment`), with its diagram, its `%% @link-headings`, its step headings and its `<!-- link-headings:end -->`. The step headings of a part are linked only to the arrows of its own diagram, so the same arrow label may be used in two parts. `autonumber` starts again from 1 in each part; to continue the numbers of the part before, start it with the number after the last arrow of that part (`autonumber 9` after a part numbered 1–8). Such a start number (above 1) is checked against the part before, so after adding or removing arrows in a part, fix the start numbers of the parts after it as the diagnostics tell.
- Connect the parts with notes that jump between the diagrams. A label the diagram does not have is looked for in the other sequence diagrams of the document that have `%% @link-headings` (at the top level), so name such a label with `%% @anchor <label>` and give it a name that only one diagram of the document has (not a circled letter). Labels are not arrow labels or headings: a label may have the same text as one of them.
  - To continue in the next part, write a note that jumps where the flow leaves the diagram (at its end, or at the end of a branch): `%% @goto Payment` on the line before `Note over API: → (2) Payment`. Start the next diagram with its label: `%% @anchor Payment` on the line before `Note over API: ← from (1) Order`.
  - To join another part in the middle (for example, a declined payment that ends with the error display of the order), put a note (`Note over FE: ← from (2) Payment`) just before the arrow where the flow joins, with `%% @anchor <label>` on the line before the note, and jump to it from the part that joins. To join at the start of a branch, make that note (after its `%% @anchor` line) the first in the branch. Join at a place that holds for the joining flow: when it is in a branch whose condition does not hold for it, write the condition so that it does (`else Out of stock or payment declined`). Any number of notes, in any of the diagrams, may jump to the same label.
  - Prefer such a note to labeling the branch itself, with `%% @anchor <label>` on the line just above its `alt` / `else` line: that labels the whole branch, but shows no note telling where the flow comes from.
  - Keep the text of these notes short: where the flow goes in a note that jumps (`→ (1) Show error`), and where it comes from in a note with `%% @anchor` (`← from (2) Payment`, naming every part that jumps to it), which is shown as a badge. Put them over the participant where the flow is. Their text is what a reader of the plain mermaid diagram (on GitHub, for instance) sees.

## Flowchart

A flowchart (`flowchart TD` / `graph TD`) can be linked instead of a sequence diagram, with its nodes in place of the arrows. The rules of the step descriptions apply with "node" for "arrow".

- Put `%% @link-headings` on a line of its own inside the block, as for a sequence diagram.
- Give every step node a short label that is unique within the diagram (`A[Validate order]`). The label becomes the step heading. Nodes without a label are not steps.
- Define each step node with its label on a line of its own before writing the edges, so that a `%% @ref <heading text>` on the line just before it applies to that node.
- Use `TD` (top to bottom) for flows with step descriptions. `LR` / `RL` flowcharts are shown above their steps, not beside them.
- Edge labels (`-->|Yes|`) are not linked to headings.
- For a process with many branches, you may write a flowchart of it right after its sequence diagram: two blocks with `%% @link-headings` and nothing but blank lines between them, before the step headings. The two diagrams share the steps and are shown in tabs. Name the tabs with a title in each diagram (the `title` statement of the sequence diagram, `title:` in the front matter of the flowchart, which comes before `%% @link-headings`). Label the nodes with the texts of the arrows of the same steps, and give the decisions (`B{Coupon valid?}`) headings of their own. A step heading needs a link from only one of the two diagrams.

## ER diagram and state diagram

An ER diagram (`erDiagram`) or a state diagram (`stateDiagram-v2`) can be linked the same way, with its entities or states in place of the arrows: for example a heading with the definition of each table after an ER diagram, or a heading with the description of each state after a state diagram. The rules of the step descriptions apply with "entity" or "state" for "arrow".

- Put `%% @link-headings` on a line of its own inside the block, as for a sequence diagram.
- An entity is linked to the heading with its alias (`LINE_ITEM["Line item"]`), or with its name when it has none. A state is linked to the heading with its description (`state "Paid" as S2`), or with its id when it has none. Every entity and every state needs a heading, labeled or not.
- Composite states (`state Fulfillment { … }`) and the states inside them are linked too. `[*]`, forks, joins, choices and notes are not.
- Relationship and transition labels are not linked to headings.
- To link an entity or a state to a heading with another text, define it on a line of its own (`ORDER {` with its attributes, `S2 : Paid`, `state "Paid" as S2`) with `%% @ref <heading text>` on the line just before it.
- Leave out `direction LR` / `RL` when the headings should be beside the diagram. Horizontal diagrams are shown above their headings.

## Wireframe

A screen design can show the wireframe of the screen beside the description of its parts. Write the screen as a static HTML file next to the document, and put it into the document like an image.

```markdown
<!-- wireframe: link-headings width=375 -->
[Sign-in screen](screens/login.html)

<!-- table: item=No merge=Item,Name -->
| No | Item | Name | Type | Required | Description |
|---|---|---|---|---|---|
| 1 | Member ID | `memberId` | Text box | Yes | |
| 2 | Password | `password` | Password box | Yes | |
| 3 | Sign in | `signIn` | Button | | |

### 3. Sign in
```

- Write the HTML as a mock-up: plain elements (`<input>`, `<button>`, `<a>`, lists, tables) and CSS in a `<style>` element or a local style sheet (`<link rel="stylesheet" href="wireframe.css">`). Scripts are not run and external style sheets are not loaded. Local images are relative to the HTML file.
- Number every part described in the document with `data-item="<number>"` on its element, from 1 in the reading order of the screen. Give elements that are one part (the options of a radio button, the rows of a list) the same number.
- Put the wireframe alone in its paragraph, at the top level (not in a list): `[text](file.html)`, `![text](file.html)`, or `[![text](file.png)](file.html)` with an image of the screen that GitHub shows instead. Write `<!-- wireframe: link-headings -->` on the line right before it to link its parts. Add `width=<pixels>` for a fixed-width screen (`375` for a phone, `1280` for a PC screen), and `stacked` for a wide screen, whose descriptions are then put below it.
- Describe the parts after the wireframe in an item table whose `No` column has the numbers, with `item=No` in its table options, and write a heading numbered like a part (`### 3. Sign in`) for a part that needs more than a row (the processing of a button, the rules of an input). A part may have both a row and a heading. To link a part to a heading without its number, write `data-ref="<heading text>"` on its element.
- Every part needs a row or a heading, and every row of the item table and every heading at the level of the numbered ones needs a part. End the descriptions with `<!-- link-headings:end -->`.
- When the screen exists in a web app that runs (for example a single-page app on its development server), do not imitate it in a mock-up: capture it with `npx markdown-design-doc-viewer capture <url> -o screens/<name>.html --width <pixels>` (see the command line's usage), which writes the page as it is shown with its styles, images and fonts. Capture each state that the description needs (an error message, a dialog) as its own file, after actions such as `--fill '#email=a@example.com' --click 'button[type=submit]' --wait-for '[role=alert]'`. Do not edit the captured HTML: number its parts in the options instead, with `item.<number>="<CSS selector>"` (one per line in the comment: `<!-- wireframe: link-headings width=375` then `item.1="#email"` and `-->` on lines of their own), choosing selectors that will match again when the screen is captured again (an id, a name, a role or a data attribute rather than the classes of a CSS framework). Write the quotes in a selector as `'`. Use the `--width` of the capture as the `width=` of the wireframe. The selectors are not checked in the diagnostics of VS Code: check them with `npx markdown-design-doc-viewer export <document> -o <folder> --strict`, which fails on a selector that matches nothing.

## Step descriptions

- Write the descriptions **after** the diagram, as headings in the order of the arrows, one heading per arrow.
- Use the same heading level for all steps, usually one level below the heading of the section that holds the diagram.
- Make the heading text equal to the arrow label. Whitespace is trimmed and collapsed before comparing, and `<br/>` in a label counts as a space.
- Long arrow labels are broken into lines by the viewer, so do not add `<br/>` to them only to keep the diagram narrow.
- Do not start the step headings with a number (`### 3. Fetch user`). Such a heading still links to the arrow `Fetch user`, but its number drifts from the arrow's when arrows are added or removed or when several arrows are linked to it, which the diagnostics report. Number the steps with `autonumber` instead, which shows the arrow numbers on the headings. When you edit a document whose step headings are numbered, remove the numbers that differ from their arrows'.
- When the heading has to differ from the arrow label, write `%% @ref <heading text>` on the line just before the arrow, inside the diagram. Several arrows may be linked to the same heading this way. For a request and response in a sequence diagram, write `%% @ref-pair <heading text>` before the request to link it and the first later arrow with its sender and receiver swapped.
- Do not add headings at the step level that no arrow links to. They are marked "no arrow" ("no node" for a flowchart, "no entity" for an ER diagram, "no state" for a state diagram). Write extra notes as paragraphs, as lower-level headings, or after the end marker.
- Headings inside lists or blockquotes are not steps.
- After the last step, write `<!-- link-headings:end -->` on a line of its own at the top level. Without it, the description column extends to the next diagram with `%% @link-headings` or to the end of the document.

## Front matter

- Start the design document with YAML front matter that contains `type: design_doc`. The first line of the document is `---`, the metadata follows as `key: value` lines, and a `---` line closes it (the line right after the opening `---` must be a `key: value` line, or the block is not treated as front matter).
- `title`, `version`, `product`, `status` and `updated` are shown in a row as the document's header. Other keys are shown in a table folded below the header (closed by default).
- Also write a `#` heading with the same text as `title` at the start of the body.

## Traceability

- If the document declares requirements, list their IDs in front matter as `requirements: [R-02, R-14]` or with one `- R-02` item per line.
- Write one standalone comment after the relevant top-level heading, for example `<!-- trace: req=R-02,R-14 src=A-1-3 change="Updated for checkout" -->`. Only blank lines may separate it from the heading. `req` and `src` take comma-separated IDs, and `change` takes one value. Enclose a value containing spaces, commas or quotes in double quotes, doubling any quote inside it. If the section is folded as detailed design, put `<!-- detail -->` before the heading.
- Write `> [!TODO]` on its own line, followed by a quoted line with what needs to be verified. To record an intentional omission, write `> [!OMIT]` and give the reason on the following quoted line. Use a separate heading with the corresponding `src` for a specific omitted process.
- Fix traceability warnings along with the other diagnostics. In the Problems panel, informational TODO diagnostics point to open questions, and unused declared requirements point to the front matter.

## Rewriting an existing design document

- Before rewriting, list the steps of the original in order, including input checks, reuse and duplicate checks, data retrieval and storage, calls to other systems, and error handling. Do this for sources in other formats too, such as spreadsheets. Account for each original step in the diagram and its step description or in the text of a related step.
- When combining steps, identify the original steps and explain in the text why they are grouped. When tracking source IDs, list all the IDs of the combined steps in `src` under the heading that covers them.
- For an intentional omission, use a dedicated heading and give the reason in a `> [!OMIT]` blockquote. Add `src` to that heading if the omitted step has a source ID. Within linked step descriptions, use a lower-level heading for the omission so it does not need a diagram link.
- Preserve the conditions, order and exceptions of complex processing. Keep the details needed for implementation in detailed design. Mark anything that needs verification with `> [!TODO]`.
- Compare the finished document with the original step by step to check coverage.

## Footnotes

- Write notes that would interrupt the text (reasons, background, history, minor caveats) as footnotes: `[^label]` where the note applies, and the definition `[^label]: note` gathered at the end of the document. Give the label a name that tells what the note is about (`[^expiry]`).
- The preview shows the footnotes at the end of the document, and hovering a reference shows its note in a popup.
- Do not put the specification itself (what happens, validation rules, errors) in footnotes. Write it in the text.
- A heading may have a footnote. Footnote references are ignored when matching headings with arrows.

## Folded sections

- Fold content that does not need to be read every time with `<details>`: for example the change history, alternatives considered and background, long lists (error codes and so on), and long samples (JSON, SQL). Do not fold the main points of the specification.
- Put the change history right after the `#` heading, as a folded table (see the template). Keep its latest version and date the same as `version` and `updated` in the front matter.
- Write `<details>`, `<summary>…</summary>` and `</details>` each on a line of its own at the top level, with a blank line after the `<summary>` line. Without it, the Markdown inside (tables, lists) is not rendered. Also put a blank line before the `</details>` line.
- Do not write headings inside a folded section. They are treated like the headings outside it, and count as steps inside the step descriptions. Use bold text for a subheading.
- For the detailed design, use the detail markers below instead of `<details>`.

## Detailed design

A design document is the input of its implementation, so it may hold parts of the detailed design along with the basic design. The preview folds the parts marked as detailed into bars, so that readers see the basic design first.

- Write the basic design (what each step does, its inputs and results, the rules a reviewer must agree on) as usual, and mark what only the implementation needs: detailed validation rules, SQL, the internal calls and their timeouts and retries, error codes, the full layouts of messages, and the like.
- Mark a part of a step with `<!-- detail -->` and `<!-- detail:end -->`, each on a line of its own at the top level. `<!-- detail: <label> -->` names its bar (for example `<!-- detail: SQL -->`); without a label, it reads "Details".
- To mark a whole section, put `<!-- detail -->` alone on the line right before its heading, without `<!-- detail:end -->`: the range ends at the next heading at its level or above. Its bar shows the heading. A whole step may be marked this way when the step itself belongs to the detailed design; its heading stays linked to its arrow.
- Unlike `<details>`, a range may hold headings, tables, lists, code blocks and diagrams, without blank lines around the markers.
- Do not nest ranges, do not write the markers in lists or blockquotes, and end a range in the step descriptions before `<!-- link-headings:end -->`. Such markers are reported as warnings, and their content is not folded.
- Use business terms in the basic design, including step headings, diagram labels and the displayed names of participants. Use the official names from the team vocabulary where it applies (see Team rules). Describe what is checked, retrieved or saved so that each step still makes sense with its details folded.
- Put identifiers such as class and method names, configuration keys, and database table names in `<!-- detail -->` ranges or `detail=` columns. Physical field names that are part of an interface can stay visible under their item names in a table of items (see `merge=`).
- To fold only some columns of a table of items (for example the detailed validation rules), use `detail=` in its table options (see Tables of items) rather than a range around the whole table.

## Tables of items

For tables of the items of a message, a file or a screen (item name, physical name, type, length…), write an HTML comment with table options on the line right before the table. Elsewhere it stays a plain table.

```markdown
<!-- table: level=Level merge=Item,"Physical name" -->
| No | Level | Item | Physical name | Type | Required | Description |
|---|---|---|---|---|---|---|
| 1 | 1 | Order | `order` | - | Yes | |
| 2 | 2 | Order ID | `orderId` | string | Yes | |
| 3 | 2 | Items | `items` | - | Yes | |
| 4 | 3 | SKU | `sku` | string | Yes | |
```

- `merge=A,B` shows column B under column A, in one cell. Use it for the item name and the physical name. More columns can follow (`merge=A,B,C`), `merge=` can be written more than once (`merge="Min length","Max length"`), and an empty cell adds no line.
- `level=L` takes the integers of column L (1 for the top) as the depth of each row, hides the column and shows the rows as a tree in the column right of it. For nested items (XML elements, JSON objects), add a level column right before the item name instead of describing the parent in the text. With `merge=`, the tree is drawn in the merged cell.
- Write the level of every row as an integer, and make a child one level deeper than its parent. A row more than one level deeper than the row above is also taken as its child, but do not skip levels.
- Write `group` without a value to divide one table into groups. Write each group heading in a row with exactly one nonempty cell, preferably in bold so it stands out on GitHub too. The viewer spans the heading across the table and shows the number of rows before the next heading. Click the heading to fold or expand the group. With `level=`, make a separate tree under each heading and leave its level cell empty.
- `item=N` links the rows to the parts of the wireframe before the table with the numbers of column N (see Wireframe).
- `detail=A,B` folds columns A and B as detailed design, like a detail range: use it for the columns only the implementation needs (detailed validation rules, internal notes), and keep the columns a reviewer must agree on (item, type, required) shown. A column of `detail=` cannot also be in `level=`, `merge=` or `item=`, nor be the column of the tree, and at least one column must stay shown.
- `kind=K` names the kind of the table (`kind=message`), whose required columns the team's `.mdddrc.json` may give (see Team rules). Use the kinds the rules have, and give the table all the columns they require.
- Name the columns with the text of their header. Quote a name with spaces or commas (`"Physical name"`).
- Options that cannot be applied (a column that does not exist, a level that is not an integer, a comment not followed by a table) are reported as warnings.

## Team rules

A project may have a `.mdddrc.json` (in the folder of the document or a folder above it) with the rules of its team: the keys and values of the front matter, the chapters (their names without numbers, their order and the form of their headings), the columns of the tables of each `kind=` and the cells that cannot be empty, the vocabulary of the names of the systems (`vocabulary.terms`: each `name` with its `aliases`), the values `change` of the traces can have, the error codes (`errorCodes`: their `pattern`, and the `table` of kind `kind=` that defines them in its `column`), and patterns of words to avoid (for example code words outside the detailed design). The schemas of the file apply to the documents whose front matter matches their `match`. Before writing a document of such a project, read its `.mdddrc.json`, and write the document to follow the rules that apply to it: the front matter keys and values, the chapters in their order, the tables of each kind with their required columns, the participants of the sequence diagrams named with the names of the vocabulary (after `as`; the id before it is free), the names (not their aliases) in the labels of the arrows and in the headings, the values of `change` the rules give, an error code in each `break` of the sequence diagrams (in its condition, as in `break E10001 Balance short`, or in a condition, an arrow or a note in it; a `break` nested in it needs its own), and, when the document has an error code table of the kind of `table`, only the codes of that table, each of which is used somewhere in the document (without such a table, or without `table` in the rules, only the breaks are checked). When replacing an alias in the label of an arrow, replace it in the heading linked to it by the same text as well, in all the other arrows linked to that heading by their labels (every arrow with the same label), and in the `%% @ref`s and `#fragment` links to the heading, so that the arrows stay linked. What breaks a rule is reported with the other diagnostics, with the rule as its code (`front-matter.required`, `heading.chapter`, `table.column`, `vocabulary.alias`, `error-code.break`, `pattern:<id>`…); do not change the `.mdddrc.json` to silence them unless asked. To start a new document of such a project, `npx markdown-design-doc-viewer new <file>` writes its front matter, chapters and tables from the rules (see the command line), with `--schema <name>` to choose the schema when the rules have several (leave it out when they have one or none); then fix what it warns of, filling in its placeholders.

## Other Markdown

- The diagrams are drawn with Mermaid 13. Break a label into lines with `<br/>`, and do not use Font Awesome icons (`fa:`), `click` callbacks, `look: handDrawn`, math (`$$...$$`), or `config: look:` / `config: themeCSS:` in the front matter of a diagram: Mermaid 13 does not draw them in the preview.
- Tables, code blocks with a language (` ```json `, ` ```sql `), GitHub alerts (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`) and task lists (`- [ ]`, `- [x]`) are rendered.
- A screen, a table or a figure drawn with box-drawing characters (`┌─┐│├┤└┘`) goes in a code block (` ```text `). Count two columns for each wide character (Japanese, fullwidth forms, emoji) and one for every other character, box-drawing characters included, and put the right border of every line of a box at the column of its top right corner (`┐`): pad with spaces (or `─`) before the border. Do not use characters that some fonts draw two columns wide, such as `※`, `○`, `→`, `◆`, `▼`, `…` in the text of a box: use ASCII (`->`, `*`) or `✓`, `✕`, `↻`. A line of a box whose border nearest to that column (by up to 4 columns) is at another column is reported; lines with a tab are not checked. The quick fix adds or removes spaces (or `─`) before the border only when one at least stays: otherwise, fix the line by hand, for instance by shortening its text.

## Check

When the file is open in VS Code, the extension reports link problems as diagnostics with the source `Markdown Design Doc`: arrows (nodes) without a heading, step headings without an arrow (node), heading targets of `@ref` or `@ref-pair` that do not exist, `@ref-pair` directives without a call or return, labels of notes defined twice, not found by `@goto` or found by it in more than one other diagram, `%% @link-headings` markers that have no effect, detail markers that do not make a range, table options that cannot be applied, right borders of the boxes drawn with box-drawing characters in code blocks that are not at the column of the top right corner, the parts of a wireframe without a row or heading (and rows and headings without a part), and what breaks the rules of the `.mdddrc.json` of the project. After writing or editing the document, read the diagnostics of the file and fix the document until none of them remain.
