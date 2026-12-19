import * as vscode from 'vscode';
import { registerAuthoringProviders } from './authoringProviders';
import { DesignDocIndex } from './designDocs';
import { DesignDocsPanel } from './designDocsPanel';
import { DesignDocsView, nodeFolder, nodeUri, resetDesignDocsFolder, setDesignDocsFolder } from './designDocsView';
import { DiagnosticsManager } from './diagnostics';
import { DocumentAnalyzer } from './documentFiles';
import { exportAllHtml, exportHtml } from './exportHtml';
import { compareWithFile, compareWithRevision } from './history';
import { PreviewManager, readSettings } from './previewPanel';
import { registerSkillInstaller } from './skillInstall';
import { traceItemTarget, TraceView } from './traceView';

function targetUri(arg: unknown): vscode.Uri | undefined {
  if (arg instanceof vscode.Uri) {
    return arg;
  }
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.languageId === 'markdown') {
    return editor.document.uri;
  }
  return undefined;
}

export function activate(context: vscode.ExtensionContext): void {
  // Shared by the previews and the diagnostics, which parse each document and read its wireframes once.
  const analyzer = new DocumentAnalyzer();
  const manager = new PreviewManager(context.extensionUri, analyzer);

  const open = (column: vscode.ViewColumn) => (arg: unknown) => {
    const uri = targetUri(arg);
    if (!uri) {
      void vscode.window.showWarningMessage(vscode.l10n.t('Open a Markdown file to preview it.'));
      return;
    }
    manager.show(uri, column);
  };

  /** Export Design Doc as HTML, with or without the ranges of the detailed design. */
  const exportCommand = (arg: unknown, omitDetails: boolean): Promise<void> | undefined => {
    // From the preview's context menu, the argument is not the document but the preview has the focus. From the
    // Design Docs view's, it is the node of the document.
    const uri = arg instanceof vscode.Uri ? arg : (nodeUri(arg) ?? manager.activeUri() ?? targetUri(undefined));
    if (!uri) {
      void vscode.window.showWarningMessage(vscode.l10n.t('Open a Markdown file to export it.'));
      return;
    }
    return exportHtml(manager, context.extensionUri, uri, { omitDetails });
  };

  const designDocs = new DesignDocIndex();
  const designDocsPanel = new DesignDocsPanel(context.extensionUri, designDocs);

  context.subscriptions.push(
    manager,
    designDocs,
    designDocsPanel,
    new DesignDocsView(designDocs),
    new TraceView(designDocs, manager, analyzer),
    new DiagnosticsManager(analyzer),
    registerAuthoringProviders(analyzer),
    registerSkillInstaller(context),
    vscode.commands.registerCommand('mdDesignDoc.openPreview', open(vscode.ViewColumn.Active)),
    vscode.commands.registerCommand('mdDesignDoc.openPreviewToSide', open(vscode.ViewColumn.Beside)),
    vscode.commands.registerCommand('mdDesignDoc.exportHtml', (arg: unknown) => exportCommand(arg, false)),
    vscode.commands.registerCommand('mdDesignDoc.exportHtmlWithoutDetails', (arg: unknown) => exportCommand(arg, true)),
    // From a folder of the Design Docs view, its documents; otherwise all those of the view.
    vscode.commands.registerCommand('mdDesignDoc.exportAllHtml', async (node: unknown) => {
      const folder = nodeFolder(node);
      return exportAllHtml(manager, context.extensionUri, folder?.docs ?? (await designDocs.designDocs()), folder?.folder);
    }),
    vscode.commands.registerCommand('mdDesignDoc.compareWithRevision', (arg: unknown) => {
      // From the preview's title bar or context menu, the preview has the focus.
      const uri = arg instanceof vscode.Uri ? arg : (manager.activeUri() ?? targetUri(undefined));
      if (!uri) {
        void vscode.window.showWarningMessage(vscode.l10n.t('Open a Markdown file to compare it with its Git history.'));
        return;
      }
      return compareWithRevision(manager, uri);
    }),
    vscode.commands.registerCommand('mdDesignDoc.compareWithFile', (arg: unknown) => {
      const uri = arg instanceof vscode.Uri ? arg : (manager.activeUri() ?? targetUri(undefined));
      if (!uri) {
        void vscode.window.showWarningMessage(vscode.l10n.t('Open a Markdown file to compare it with another file.'));
        return;
      }
      return compareWithFile(manager, uri);
    }),
    vscode.commands.registerCommand('mdDesignDoc.showDesignDocs', () => designDocsPanel.show()),
    vscode.commands.registerCommand('mdDesignDoc.refreshDesignDocs', () => designDocs.refresh()),
    vscode.commands.registerCommand('mdDesignDoc.setDesignDocsFolder', setDesignDocsFolder),
    vscode.commands.registerCommand('mdDesignDoc.resetDesignDocsFolder', resetDesignDocsFolder),
    vscode.commands.registerCommand('mdDesignDoc.showTraceOfCurrentFile', () => updateSetting('traceabilityScope', 'currentFile')),
    vscode.commands.registerCommand('mdDesignDoc.showTraceOfWorkspace', () => updateSetting('traceabilityScope', 'workspace')),
    vscode.commands.registerCommand('mdDesignDoc.openTraceItemInPreview', (node: unknown) => {
      const target = traceItemTarget(node);
      if (!target) {
        return;
      }
      const preview = manager.show(target.uri, vscode.ViewColumn.Active);
      return target.headingId === undefined ? undefined : preview.revealHeading(target.headingId);
    }),
    vscode.commands.registerCommand('mdDesignDoc.openDesignDocInEditor', (node: unknown) => {
      const uri = nodeUri(node);
      return uri && vscode.commands.executeCommand('vscode.open', uri);
    }),
    // The commands of the Explorer, for the same paths (the separator of `explorer.copyRelativePathSeparator`, the
    // folder's name in a multi-root workspace).
    vscode.commands.registerCommand('mdDesignDoc.copyDesignDocPath', (node: unknown) => {
      const uri = nodeUri(node);
      return uri && vscode.commands.executeCommand('copyFilePath', uri);
    }),
    vscode.commands.registerCommand('mdDesignDoc.copyDesignDocRelativePath', (node: unknown) => {
      const uri = nodeUri(node);
      return uri && vscode.commands.executeCommand('copyRelativeFilePath', uri);
    }),
    vscode.commands.registerCommand('mdDesignDoc.useFullContentWidth', () => updateSetting('limitContentWidth', false)),
    vscode.commands.registerCommand('mdDesignDoc.limitContentWidth', () => updateSetting('limitContentWidth', true)),
    vscode.commands.registerCommand('mdDesignDoc.showDetails', () => updateSetting('showDetails', true)),
    vscode.commands.registerCommand('mdDesignDoc.hideDetails', () => updateSetting('showDetails', false)),
    vscode.commands.registerCommand('mdDesignDoc.toggleTheme', () => (themeUpdate = themeUpdate.then(toggleTheme, toggleTheme))),
    // After the previews and the diagnostics, which release its files when they are disposed.
    analyzer,
  );
}

/** Saves the choice of a title bar button to the setting. */
function updateSetting(key: string, value: unknown): Thenable<void> {
  const config = vscode.workspace.getConfiguration('mdDesignDoc');
  // A workspace value would hide a change of the user setting.
  const target = config.inspect(key)?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  return config.update(key, value, target);
}

/** Toggles one after another, so that a quick second click sees the value saved by the first. */
let themeUpdate: Thenable<void> = Promise.resolve();

/** Switches the previews to the other of light and dark; back to `auto` when that is VS Code's own. */
function toggleTheme(): Thenable<void> {
  const kind = vscode.window.activeColorTheme.kind;
  // Same as the webview, which takes any theme other than a light one as dark.
  const vscodeDark = kind !== vscode.ColorThemeKind.Light && kind !== vscode.ColorThemeKind.HighContrastLight;
  const { theme } = readSettings();
  const dark = theme === 'auto' ? vscodeDark : theme === 'dark';
  return updateSetting('theme', !dark === vscodeDark ? 'auto' : dark ? 'light' : 'dark');
}

export function deactivate(): void {}
