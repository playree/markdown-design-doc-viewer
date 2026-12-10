# Team rules (.mdddrc.json)

English | [日本語](team-rules.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail how to check design documents with the rules of a team written in a `.mdddrc.json`.

Write the rules of your team in a `.mdddrc.json` to check the design documents with them, instead of a script of your own: the keys and values of the front matter, the chapters and their order, the columns of the tables of each kind, the names of the systems in the sequence diagrams and the headings, the values of `change` of the traces, the error codes of the breaks and of the error code tables, and words to avoid. Breaking a rule is reported with the other warnings: at the top of the preview, in the Problems panel (with the rule as the code of the problem) and by the [command line](cli.md) (`--strict` fails). What is of the severity info (as `error-code.unused` by default) is shown in the Problems panel only. See [examples/rules](../examples/rules) for an example.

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
- `frontMatter`: `required` keys need a value (`front-matter.required`), and `properties` give the values of a key with `enum` or `pattern` (`front-matter.value`), each item of a list by itself. `default` gives the value of a key that [`md-design-doc new`](cli.md#creating-a-document-from-the-rules) writes in a new document, when `match` does not give one (it is not checked).
- `headings`: `chapters` are found by their level and their name (`text`, or a `pattern`), without a number written in them (`3.`, `(3)`, `①`…; `heading.chapter`). `order: true` checks their order (`heading.order`). `format` gives the form of the headings of a level as written, with their numbers (`heading.pattern`). Only the headings outside lists and quotes are chapters. `template` gives the heading that `md-design-doc new` writes for a chapter, instead of its `text` (for example with its number, `"1. Overview"`; it is not checked); a chapter of a `pattern` without it is written with the pattern itself, with a warning.
- `tables`: the columns of the tables of each kind, written with the table option `kind=` (`<!-- table: kind=message -->`): `requiredColumns` (`table.column`) and the columns whose cells cannot be empty (`nonEmpty`, `table.empty-cell`), named by their headers as written. The cells are checked as written, before `merge=` and `group` show them otherwise, and the group headings are not checked. When the rules that apply give at least one kind in `tables`, a kind that none of them has is warned of (`table.kind`; not with only `"tables": {}`).
- `vocabulary`: the `terms` to write, each with its `name` and the `aliases` to be replaced by it. The participants of the sequence diagrams are named with the names of the terms (`vocabulary.participant`): the name drawn, after `as` (`participant api as Order API`; `api` is only the id used in the diagram, not checked) or the id without it, including the participants created by arrows and notes. The aliases written in the labels of the arrows of the sequence diagrams (with `%% @link-headings` or not) and in the headings are warned of (`vocabulary.alias`), anywhere in the text but not where they are part of a name (`Stock` in `Stock System` when both are terms) or, for an alias that starts (ends) with a letter or digit, of an English word (`API` in `CAPITAL`), the longest first. An alias that contains a whole name (`Old Order API` of `Order API`) is found. The names of the participants are compared with the names, and the names are found in the texts, with a `<br>` and a run of whitespace taken as a space. The terms of all the rules that apply are put together. If an alias matches a term name or is assigned to different terms in the combined vocabulary, the document reports a configuration error (`config`).
- In VS Code, a quick fix replaces an alias with its name. Arrows and headings are linked by their texts, so it also replaces the alias where the same text links them: the heading of an arrow linked by its label, the other arrows linked to that heading by their labels, the values of the `%% @ref`s to it in Mermaid diagrams, and the `#fragment` links of the document to it (as when [removing the numbers of headings](diagrams.md#rules)). An arrow linked by `%% @ref` has only its label replaced. In a heading, the fix edits the displayed text and preserves link destinations and HTML attributes. It is available when it can locate the alias in the source and preserve the existing links, including links from wireframe parts.
- `trace`: `change` gives the values `change` of `<!-- trace: … -->` can have ([Traceability](traceability.md); `trace.change`). When several rules that apply give them, a value is to be in each list.
- `errorCodes`: the error codes, written as `pattern` matches them (`E\d{5}`, not matching an empty text). A code is not found as part of a longer text: right after or before a letter or digit of ASCII or `_` (`E123456`, `XE12345`). Each `break` of the sequence diagrams (with `%% @link-headings` or not) is to have a code in its condition, or in a condition (of `alt`, `else`, `opt`…), an arrow or a note in it (`error-code.break`), including those in the blocks nested in it but not those in a `break` nested in it, which needs a code of its own. `table` gives the tables that define the codes: those of the table option `kind=` of its `kind`, in their column `column` (named as `requiredColumns` are; `table.column` without it). When the document has such a table, a code used in it (in the paragraphs, lists and quotes, the cells of the tables, the headings, the diagrams and the code blocks; not in the column of the codes) that the tables do not have is warned of (`error-code.undefined`), and a code of the tables used nowhere is told of (`error-code.unused`, info unless `severity` changes it). A document without such a table (its codes defined in another document) has only its breaks checked. In a sequence diagram, the pattern is matched against each participant identifier and display name, condition, arrow label and note. The color and grouping arguments of `rect` and `box` are excluded. Mermaid comments (comment lines, and what follows a `#` on the line of a block) are excluded from the checks. Codes are compared as written (`E10001` and `e10001` are two codes). The `kind` of `table` is known as a kind of table even when `tables` does not have it. Each `errorCodes` needs its `pattern`; a later one replaces the pattern of the rules applied before, and their `table` too when it has one.
- `patterns`: a regular expression to warn of (`pattern:<id>`), with `message`. `scope` is `body` (each line of the paragraphs, lists and quotes, and each cell of the tables, without code blocks, diagrams or HTML), `basic` (the same without the [detailed design](detailed-design.md): its ranges and the cells of the columns of `detail=`) or `headings` (the headings as written, with their numbers, including headings inside lists and quotes).
- The regular expressions are those of RE2 (without lookahead, lookbehind nor backreferences), matched anywhere unless anchored with `^` and `$`, in linear time whatever the pattern.
- **Severity**: a rule is a warning (`error-code.unused` is info) unless `severity` changes it, by the ID of the rule: `warning`, `info` (shown in the Problems panel only) or `off`. Write it in `rules` and in each schema (the last one that applies wins), or in a pattern for itself. The errors of the file (`config`) are always warnings. The IDs are `front-matter.required`, `front-matter.value`, `heading.chapter`, `heading.order`, `heading.pattern`, `table.kind`, `table.column`, `table.empty-cell`, `vocabulary.participant`, `vocabulary.alias`, `trace.change`, `error-code.break`, `error-code.undefined`, `error-code.unused`, `pattern:<id>` and `config`.
- The command line uses `--config <file>` instead, or no rules with `--no-config`. The embeddable viewer is given the rules with its `config` option.
