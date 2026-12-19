import * as vscode from 'vscode';
import { detailMarkerCompletions, gotoCandidates, linkableDiagramAt, prepareQuickFixes, quickFixesByLine, refCandidates, type QuickFix, type QuickFixDocument, type TextEdit } from '../authoring/authoring';
import { vocabularyFixesByLine, type AliasFix } from '../authoring/vocabularyFixes';
import { DIAGNOSTIC_SOURCE } from './diagnostics';
import type { DocumentAnalyzer } from './documentFiles';
import { DocumentCache } from './documentCache';
import { diagramWording, noteJumpWording } from '../diagrams/diagramWording';
import { createMarkdown } from '../markdown/render';

const SELECTOR: vscode.DocumentSelector = { language: 'markdown' };

const REF_PREFIX_RE = /^\s*%%\s*@ref(-pair)?\s+/;
const GOTO_PREFIX_RE = /^\s*%%\s*@goto\s+/;
const DIRECTIVE_PREFIX_RE = /^\s*%%\s*(@[\w-]*)$/;

/** The rule of the aliases of the vocabulary of a `.mdddrc.json`, which the quick fixes replace. */
const ALIAS_RULE = 'vocabulary.alias';

const toRange = (edit: TextEdit): vscode.Range => new vscode.Range(edit.start.line, edit.start.character, edit.end.line, edit.end.character);

/** The action of `fix`, for the problems `diagnostics` of its line. */
function codeAction(document: vscode.TextDocument, fix: QuickFix, diagnostics: vscode.Diagnostic[]): vscode.CodeAction {
  const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
  action.edit = new vscode.WorkspaceEdit();
  action.edit.replace(document.uri, toRange(fix.edit), fix.edit.text);
  action.diagnostics = diagnostics;
  for (const edit of fix.otherEdits ?? []) {
    action.edit.replace(document.uri, toRange(edit), edit.text);
  }
  return action;
}

/**
 * Editor support for writing the links: completion of the `%% @ref` headings, the `%% @goto` labels, the directives and
 * the markers of the detailed design (`<!-- detail -->`), and quick fixes for the problems reported by the diagnostics.
 */
export function registerAuthoringProviders(analyzer: DocumentAnalyzer): vscode.Disposable {
  const md = createMarkdown();
  /**
   * What the quick fixes of each version of a document are found from, parsed once: VS Code asks for the actions of the
   * line of the cursor each time it moves, which would parse the whole document each time.
   */
  const quickFixDocuments = new DocumentCache<QuickFixDocument>();
  const quickFixDocument = (document: vscode.TextDocument): QuickFixDocument => {
    const key = document.uri.toString();
    const kept = quickFixDocuments.get(key, document.version);
    if (kept) {
      return kept;
    }
    const prepared = prepareQuickFixes(md, document.getText(), vscode.l10n.t);
    quickFixDocuments.set(key, document.version, prepared);
    return prepared;
  };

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
    async provideCodeActions(document, _range, context) {
      const ours = context.diagnostics.filter((d) => d.source === DIAGNOSTIC_SOURCE);
      // Not those of the other rules of a `.mdddrc.json` (with their rule as the code), which these fixes do not fix.
      const diagnostics = ours.filter((d) => d.code === undefined);
      const aliases = ours.filter((d) => d.code === ALIAS_RULE);
      const actions: vscode.CodeAction[] = [];
      if (diagnostics.length > 0) {
        const lines = [...new Set(diagnostics.map((d) => d.range.start.line))];
        const fixes = quickFixesByLine(md, quickFixDocument(document), lines);
        for (const line of lines) {
          for (const fix of fixes.get(line) ?? []) {
            const action = codeAction(document, fix, diagnostics.filter((d) => d.range.start.line === line));
            if (fix.fixedLines) {
              // The problems of the other lines it fixes too.
              const others = new Set(fix.fixedLines);
              action.diagnostics!.push(
                ...vscode.languages.getDiagnostics(document.uri).filter((d) => d.source === DIAGNOSTIC_SOURCE && d.code === undefined && others.has(d.range.start.line)),
              );
            }
            actions.push(action);
          }
        }
      }
      if (aliases.length > 0) {
        const { version } = document;
        const { rules, files } = await analyzer.analyze(document);
        if (document.version !== version) {
          return actions;
        }
        const lines = [...new Set(aliases.map((d) => d.range.start.line))];
        const fixes = vocabularyFixesByLine(md, document.getText(), lines, rules, vscode.l10n.t, files);
        // The problems of an alias name it first in their messages, quoted as in English or in Japanese.
        const names = (d: vscode.Diagnostic, alias: string): boolean => d.message.startsWith(`"${alias}"`) || d.message.startsWith(`「${alias}」`);
        const alsoFixed = (fix: AliasFix): vscode.Diagnostic[] => {
          const others = new Set(fix.fixedLines);
          return vscode.languages.getDiagnostics(document.uri).filter(
            (d) => d.source === DIAGNOSTIC_SOURCE && d.code === ALIAS_RULE && others.has(d.range.start.line) && names(d, fix.alias),
          );
        };
        for (const line of lines) {
          for (const fix of fixes.get(line) ?? []) {
            const own = aliases.filter((d) => d.range.start.line === line && names(d, fix.alias));
            actions.push(codeAction(document, fix, [...own, ...alsoFixed(fix)]));
          }
        }
      }
      return actions;
    },
  };

  return vscode.Disposable.from(
    // Opened again, its versions start over.
    vscode.workspace.onDidCloseTextDocument((document) => quickFixDocuments.delete(document.uri.toString())),
    vscode.languages.registerCompletionItemProvider(SELECTOR, completion, ' ', '@'),
    vscode.languages.registerCodeActionsProvider(SELECTOR, codeActions, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
  );
}
