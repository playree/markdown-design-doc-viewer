---
name: markdown-design-doc
description: Write, edit, review and export design documents in the Markdown format of Markdown Design Doc Viewer, where a mermaid sequence diagram, flowchart, ER diagram or state diagram marked with %% @link-headings is linked arrow by arrow (node by node) to the step headings after it, and a wireframe of a screen written in HTML is linked part by part to its item table and headings, with type design_doc front matter. Use when writing or editing a design document or specification in Markdown (設計書, 基本設計, 詳細設計, 仕様書, シーケンス図, フローチャート, ER 図, 状態遷移図, 処理概要, 処理フロー, 画面設計書, ワイヤーフレーム) or a table of the items of a message, a file or a screen (電文定義, 項目定義, インターフェース定義, ファイルレイアウト, 画面項目定義), when a Markdown file has type design_doc front matter or %% @link-headings, or when exporting design documents to HTML (HTML エクスポート, HTML 出力) with the markdown-design-doc-viewer or md-design-doc command line, also for traceability (トレーサビリティ, 要件, 要確認) and the team rules of a .mdddrc.json (チームの規則).
---

# Markdown design documents

Write the document, and reply to the user, in the user's language: a request in Japanese gets a document with Japanese headings, arrow labels and text. Only the syntax stays as written below: the mermaid keywords, `%% @link-headings`, `%% @ref`, `%% @ref-pair`, `%% @anchor` / `%% @goto` (the label after them may be in the user's language) and the circled letters `Ⓐ`–`Ⓩ` of the labels of notes, `<!-- link-headings:end -->`, `<details>` / `<summary>`, `<!-- detail -->` / `<!-- detail:end -->` (the label after `<!-- detail: ` may be in the user's language), the front matter keys and `type: design_doc`, `<!-- table: level=… merge=… item=… detail=… group kind=… -->` (the column names in it are the headers of the table, in the user's language: `<!-- table: level=階層 merge=項目名,物理名 -->`; a `kind=` is written exactly as in the `.mdddrc.json`), `<!-- trace: req=… src=… change=… -->` (its IDs and values as the document and its rules give them), `> [!TODO]` / `> [!OMIT]`, and `<!-- wireframe: … -->` with the `data-item` / `data-ref` attributes of a wireframe. The names of the vocabulary of a `.mdddrc.json` are written exactly as it gives them.

<!-- include: docs/ai-authoring-guide.md -->

## Check without VS Code

When the diagnostics of VS Code cannot be read, check the document yourself after writing or editing it:

- Every arrow (node) of a diagram with `%% @link-headings` has a step heading with the same text after the diagram, or a `%% @ref` on the line just before it that names one of those headings.
- Every heading at the step level, between the diagram and `<!-- link-headings:end -->`, is linked to an arrow (node).
- The step headings of a sequence diagram do not start with a number of their own (`### 3. Fetch user`); `autonumber` numbers them.
- In a sequence diagram, every label of a note (a circled letter alone in a note or at the start of the condition of a branch, or the name of an `%% @anchor`) is defined at one place only (any number of notes may jump to it), and every note that jumps names a label of the same diagram (with a circled letter in its text, or after an `%% @goto`) or, after an `%% @goto`, a label that exactly one other sequence diagram of the document (with `%% @link-headings`) has. An `%% @anchor` is on the line just before a note or a branch with a condition, an `%% @goto` on the line just before a note, and no note has both.
- Every `%% @ref-pair` is on the line just before a call, and a later arrow of the same diagram goes back from its receiver to its sender (the return).
- A sequence diagram that continues the numbers of the one before with `autonumber N` starts with the number after the last arrow of that diagram.
- Every column named in a `<!-- table: … -->` comment is a header of the table right after it, and the level column has an integer in every row.
- Every `<!-- detail -->` is at the top level and either has a `<!-- detail:end -->` after it (before the next `<!-- detail -->` and, in step descriptions, before `<!-- link-headings:end -->`) or is right before a heading; every `<!-- detail:end -->` closes one.
- Every part (`data-item`) of a wireframe with `link-headings` has a row with its number in the `item=` column of an item table, a heading numbered like it, or the heading its `data-ref` names, after the wireframe; and every such row and heading has a part.
- If the command line can run (see [Export to HTML](#export-to-html)), export the document with `--strict`. It fails on `@ref` targets that do not exist, labels of notes defined twice, not found by a jump or found by it in more than one other diagram, markers that have no effect, detail markers that do not make a range, table options that cannot be applied, selectors of the parts of a wireframe that match nothing, `@ref-pair` directives without a call or return, `autonumber N` (in a sequence diagram with `%% @link-headings`) that does not continue the one with `%% @link-headings` before, invalid `<!-- trace: … -->` comments, a `req` ID missing from a declared `requirements:` list, TODO and OMIT alerts without an explanation, and the warnings of the rules of the `.mdddrc.json` that applies to the document (not those whose severity is `info`), but it does not report arrows and headings that are only not linked.

## Export to HTML

When the user asks for HTML (to share, publish or print to PDF), export the documents with the command line of the extension:

```sh
npx markdown-design-doc-viewer export docs/login.md -o out   # out/docs/login.html
npx markdown-design-doc-viewer export docs -o site --index   # every Markdown file under docs/, and site/index.html listing them
```

- Add `--lang ja` for Japanese documents.
- Before running it, read [references/cli.md](references/cli.md) for what it needs (Node.js, Chrome or Chromium, and a font for Japanese), its options, its exit status and an example for GitHub Actions. It also describes `new` (a new document from the schema of a `.mdddrc.json`), `trace` (a report of the requirements, open questions, changes and omissions of several documents) and `--diff-with` (the differences from another file, such as the document before a rewrite).
