# Linking diagrams and headings

English | [日本語](diagrams.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail how a diagram is linked to the headings of its steps: the syntax, the rules and the warnings, notes that jump, flowcharts, ER diagrams and state diagrams, diagrams in tabs, and the version of Mermaid that draws them.

## Syntax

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
| Front matter | Optional. The metadata between the `---` lines is shown at the top as a table, or as the document's header with `type: design_doc` (see [Design document header](../README.md#design-document-header)). |

## Rules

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

![The arrow "Refund ID" without a heading is faded, and the heading "Restock items" without an arrow gets a "no arrow" mark](../images/screenshot-link-checks.png)

## Notes that jump to a branch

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

![A note that jumps to Ⓑ is hovered, which highlights the badge Ⓑ and its branch](../images/screenshot-note-jumps.png)

| Syntax | Meaning |
|---|---|
| A note with only a circled letter (`Note over S: Ⓑ`) | Labels the place of the note, from it to the end of its branch. It is shown as a small badge. |
| A circled letter at the start of the condition of a branch (`else Ⓒ Error`) | Labels the whole branch. Works for the branches of `alt` / `else`, `opt`, `loop`, `par` / `and`, `critical` / `option` and `break`. |
| A note with a label of the diagram in its text (`… → Ⓒ Error response`) | Jumps to the label (the first one when it has several). It is shown like a link. |
| `%% @anchor <label>` | Makes the **next** note, or the next branch with a condition (not a bare `else`), a label with any name (not only a circled letter). |
| `%% @goto <label>` | Makes the **next** note jump to `<label>`, whatever its text. A note is a label or a jump, not both. |

- The circled letters `Ⓐ`–`Ⓩ` and `ⓐ`–`ⓩ` work without the directives. A circled letter that no label of the diagram has is plain text.
- Hover a note that jumps to highlight its label and branch. Click it to scroll the diagram to the label and flash the branch; the step of the first linked arrow of the branch is highlighted (and, side by side, shown in the description column). The **↩** button next to the label goes back to the note. Clicking a label goes to the notes that jump to it, one after another. Esc removes the button. If a note or label contains a hyperlink, clicking the hyperlink opens it and clicking the rest of the note or label follows the jump within the diagram.
- A label defined twice in a diagram, an `@goto` to a label no diagram of the document has (or that more than one other diagram has), an `@anchor` / `@goto` not followed by a note (or a branch with a condition, for `@anchor`), and an `@goto` on a note made a label by `@anchor` are reported as warnings. The jumps do not work in a diagram inside a list or blockquote, like `@ref`. In the editor, `@anchor` and `@goto` are completed after `%% @`, and the labels of the diagram (then those of the other diagrams of the document) after `%% @goto `.
- Notes are not linked to headings and do not change the numbers of `autonumber`. The jumps work in exported HTML too.

### Splitting a long sequence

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

## Flowcharts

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

![Flowchart on the left, linked step descriptions on the right](../images/screenshot-flowchart.png)

- A node is linked to the heading with the text of its label (`A[Validate order]` → `Validate order`). A node without a label (`A`) uses its id and is not reported as missing a heading. Edge labels are not linked.
- `%% @ref <heading>` links the node defined on the next line: the first node labeled on it, else the first node appearing there for the first time, else its first node.
- Horizontal flowcharts (`LR` / `RL`) are too wide to put beside their steps, so the steps are always shown below them. The links work the same.
- Nodes without a linked heading are shown faded, and step headings without a node get a "no node" mark.
- Flowcharts have no `autonumber`, so no numbers are shown on the headings.

## ER diagrams and state diagrams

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

See [examples/er-diagram.md](../examples/er-diagram.md) and [examples/state-diagram.md](../examples/state-diagram.md).

## Sequence diagrams and flowcharts in tabs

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

See [examples/diagram-tabs.md](../examples/diagram-tabs.md).

## Mermaid version

The diagrams are drawn with Mermaid 13: the extension, the desktop app and the command line come with it, and the embeddable viewer takes it as a peer dependency (`^13.0.0`). Mermaid 13 is a rewrite of Mermaid, and a few features of earlier versions work differently:

- Labels are drawn as SVG text. `<br/>` breaks a label into lines, `<b>`, `<i>`, `<u>`, `<s>`, `<sub>` and `<sup>` (and `<strong>`, `<em>`, `<ins>`, `<del>`, `<strike>`) are drawn, and links (`<a href="…">`) work. Other HTML tags are shown as text.
- Font Awesome icons (`fa:fa-car`), `click` callbacks and `look: handDrawn` are not drawn, as they need plugins of Mermaid that the viewer does not include. Math (`$$...$$`) is shown as plain text.
- `config: look:` and `config: themeCSS:` in the front matter of a diagram are ignored. The look of all the diagrams is chosen with `mdDesignDoc.diagramLook` (`neo`, Mermaid's default theme, or `classic`, the flat look and colors of Mermaid 12), and a diagram can still choose its own theme with `config: theme:`.
