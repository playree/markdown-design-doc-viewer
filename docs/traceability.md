# Traceability

English | [日本語](traceability.ja.md)

This page of [Markdown Design Doc Viewer](../README.md) tells in detail how to write the requirements, the source processes and the changes of the sections of a design document, its open questions and omissions, and how to find them.

Place a `trace:` comment on its own after a top-level heading. Only blank lines may intervene. The preview and exported HTML show badges below the heading for the requirements (`req`), source process IDs (`src`) and kind of change (`change`).

![The badges of the requirements, source processes and changes below the headings of the states, a TODO and an OMIT, and the table of contents opened with the marks Change, To verify and Omitted beside their headings](../images/screenshot-traceability.png)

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

See the [traceability example](../examples/traceability.md).

## Finding open questions and omissions

- The table of contents marks the headings whose sections have a TODO, an OMIT or a `change` with **To verify**, **Omitted** and **Change**. The marks follow the heading text and do not change it, and clicking an entry still scrolls to its heading. They also appear in exported HTML and in the desktop app. Alerts with empty explanations are not marked.
- The [design doc list](preview.md#design-doc-list) of VS Code shows the number of TODOs (**To verify**) and of headings with a `change` (**Change**) of each document when a document has any. Hover over a **Change** cell to see the numbers by value. Click a column header to sort by it.
- The **Traceability** view of the Explorer lists the TODOs, the OMITs with their reasons, the changes and the requirements of all the design documents of the workspace. Expand **To verify**, **Omitted**, **Change** or **Requirements** to see their items by document. Each requirement lists the headings that reference it, or the documents that declare it when no heading does (**Not referenced**). Click an item to open its line in the editor, or use the button at its right (**Open in Preview**) to open the preview at its heading. The view follows the files saved, renamed and deleted, as the design doc list does.
- Use **Show Current File** or **Show Entire Workspace** in the view's title bar to switch scopes. **Show Current File** shows the file name and lists the items of the active Markdown tab directly under each group or requirement. It follows the text editor, the modified side of a diff, the preview custom editor and the preview panel, including unsaved edits. It also works with a single file opened without a workspace folder and with Markdown without `type: design_doc`. The choice is saved in `mdDesignDoc.traceabilityScope`.

## Source ledgers

To check `src` against a list of processes from an earlier design, declare the UTF-8 TSV or CSV files in the front matter. Use a one-line list or one path per line.

```yaml
trace-sources:
  - legacy/order-processes.tsv
  - legacy/cookies.csv
```

- Paths are relative to the document and use `/` and literal file names. In VS Code the files can be in the document's folder or an open workspace folder. The CLI permits the document's folder and `--root`. The desktop app permits the document's folder and its subfolders. These checks apply to the resolved paths of symbolic links as well. VS Code rejects links it cannot resolve on virtual file systems. An embedded viewer uses the host's `readFile` to read allowed paths, or fetches the files in the `baseUrl` folder and its subfolders when `readFile` is omitted.
- Use one process per line, with a unique, nonempty, case-sensitive process ID in the first column and optional descriptions in later columns. Leave out the header row. CSV fields can use double quotes, with doubled quotes for a literal quote. TSV uses literal fields separated by tabs.
- Hover over a heading to see the process IDs, ledger paths and descriptions that match its `src`. Invalid or unreadable ledgers produce warnings. When every declared ledger is valid and readable, an ID absent from all of them produces a warning. Documents without `trace-sources` can still display `src` badges.
- Use [the CLI report](cli.md#traceability-reports) to find uncovered processes across all input documents. A valid `OMIT` applies to every `src` on its heading. To omit specific processes, give them their own child heading and reason.
