import * as vscode from 'vscode';
import { detailMarkerCompletions, gotoCandidates, linkableDiagramAt, quickFixesByLine, refCandidates, type TextEdit } from '../authoring/authoring';
import { DIAGNOSTIC_SOURCE } from './diagnostics';
import { diagramWording, noteJumpWording } from '../diagrams/diagramWording';
import { createMarkdown } from '../markdown/render';

const SELECTOR: vscode.DocumentSelector = { language: 'markdown' };

const REF_PREFIX_RE = /^\s*%%\s*@ref(-pair)?\s+/;
const GOTO_PREFIX_RE = /^\s*%%\s*@goto\s+/;
const DIRECTIVE_PREFIX_RE = /^\s*%%\s*(@[\w-]*)$/;

const toRange = (edit: TextEdit): vscode.Range => new vscode.Range(edit.start.line, edit.start.character, edit.end.line, edit.end.character);

/**
 * Editor support for writing the links: completion of the `%% @ref` headings, the `%% @goto` labels, the directives and
 * the markers of the detailed design (`<!-- detail -->`), and quick fixes for the problems reported by the diagnostics.
 */
export function registerAuthoringProviders(): vscode.Disposable {
  const md = createMarkdown();

  const completion: vscode.CompletionItemProvider = {
    provideCompletionItems(document, position) {
      const line = document.lineAt(position.line).text;
      const before = line.slice(0, position.character);

      const ref = REF_PREFIX_RE.exec(before);
      if (ref) {
        const result = refCandidates(md, document.getText(), position.line);
        if (!result || (ref[1] && result.kind !== 'sequence')) {
          return undefined;
        }
        const wording = diagramWording(result.kind, vscode.l10n.t);
        // The heading replaces the rest of the line.
        const range = new vscode.Range(position.line, ref[0].length, position.line, line.length);
        return result.candidates.map((c, i) => {
          const item = new vscode.CompletionItem(c.text, vscode.CompletionItemKind.Reference);
          item.range = range;
          item.sortText = String(i).padStart(4, '0');
          item.detail = c.linked ? wording.linkedCandidate : wording.unlinkedCandidate;
          return item;
        });
      }

      const goto = GOTO_PREFIX_RE.exec(before);
      if (goto) {
        // The label replaces the rest of the line.
        const range = new vscode.Range(position.line, goto[0].length, position.line, line.length);
        return gotoCandidates(md, document.getText(), position.line)?.map((name, i) => {
          const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Reference);
          item.range = range;
          item.sortText = String(i).padStart(4, '0');
          return item;
        });
      }

      const directive = DIRECTIVE_PREFIX_RE.exec(before);
      const kind = directive && linkableDiagramAt(md, document.getText(), position.line);
      if (directive && kind) {
        const range = new vscode.Range(position.line, position.character - directive[1].length, position.line, position.character);
        const item = (label: string, insertText: string, documentation: string, retrigger: boolean): vscode.CompletionItem => {
          const it = new vscode.CompletionItem(label, vscode.CompletionItemKind.Keyword);
          it.range = range;
          it.insertText = insertText;
          it.documentation = documentation;
          if (retrigger) {
            it.command = { command: 'editor.action.triggerSuggest', title: '' };
          }
          return it;
        };
        const wording = diagramWording(kind, vscode.l10n.t);
        const items = [item('@link-headings', '@link-headings', wording.markerDoc, false), item('@ref', '@ref ', wording.refDoc, true)];
        if (wording.refPairDoc) {
          items.push(item('@ref-pair', '@ref-pair ', wording.refPairDoc, true));
        }
        if (kind === 'sequence') {
          const notes = noteJumpWording(vscode.l10n.t);
          items.push(item('@anchor', '@anchor ', notes.anchorDoc, false), item('@goto', '@goto ', notes.gotoDoc, true));
        }
        return items;
      }

      const detail = detailMarkerCompletions(md, line, position, () => document.getText(), vscode.l10n.t);
      if (detail) {
        const range = new vscode.Range(position.line, detail.start, position.line, detail.end);
        return detail.items.map((d, i) => {
          const item = new vscode.CompletionItem(d.label, vscode.CompletionItemKind.Keyword);
          item.range = range;
          item.insertText = new vscode.SnippetString(d.snippet);
          item.documentation = d.documentation;
          item.sortText = String(i);
          return item;
        });
      }
      return undefined;
    },
  };

  const codeActions: vscode.CodeActionProvider = {
    provideCodeActions(document, _range, context) {
      // Not those of the rules of a `.mdddrc.json` (with their rule as the code), which these fixes do not fix.
      const diagnostics = context.diagnostics.filter((d) => d.source === DIAGNOSTIC_SOURCE && d.code === undefined);
      if (diagnostics.length === 0) {
        return [];
      }
      const lines = [...new Set(diagnostics.map((d) => d.range.start.line))];
      const fixes = quickFixesByLine(md, document.getText(), lines, vscode.l10n.t);
      return lines.flatMap((line) =>
        (fixes.get(line) ?? []).map((fix) => {
          const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
          action.edit = new vscode.WorkspaceEdit();
          action.edit.replace(document.uri, toRange(fix.edit), fix.edit.text);
          action.diagnostics = diagnostics.filter((d) => d.range.start.line === line);
          for (const edit of fix.otherEdits ?? []) {
            action.edit.replace(document.uri, toRange(edit), edit.text);
          }
          if (fix.fixedLines) {
            // The problems of the other lines it fixes too.
            const others = new Set(fix.fixedLines);
            action.diagnostics.push(
              ...vscode.languages.getDiagnostics(document.uri).filter((d) => d.source === DIAGNOSTIC_SOURCE && d.code === undefined && others.has(d.range.start.line)),
            );
          }
          return action;
        }),
      );
    },
  };

  return vscode.Disposable.from(
    vscode.languages.registerCompletionItemProvider(SELECTOR, completion, ' ', '@'),
    vscode.languages.registerCodeActionsProvider(SELECTOR, codeActions, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  );
}
