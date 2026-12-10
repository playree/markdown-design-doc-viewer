/**
 * The tree of the design documents of the workspace in the Explorer ("Design Docs"): their titles by folder, with
 * their version and status. Choosing one opens its preview; the full list is "Show Design Docs" (designDocsPanel.ts).
 */
import * as vscode from 'vscode';
import { designDocsFolder, rootNames, type DesignDoc, type DesignDocIndex } from './designDocs';
import { normalizeDesignDocsFolder } from './designDocsFolder';
import { groupByFolder } from '../export/exportIndex';
import { DESIGN_DOC_META } from '../markdown/markdownExtras';

export const VIEW_ID = 'mdDesignDoc.designDocs';
/** The context key telling whether a workspace folder lists the documents of one of its folders, for the messages of the views. */
const FOLDER_CONTEXT = 'mdDesignDoc.designDocsFolderSet';

type Node = { kind: 'folder'; folder: string; docs: DesignDoc[] } | { kind: 'doc'; doc: DesignDoc };

export class DesignDocsView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];
  private readonly view: vscode.TreeView<Node>;

  constructor(private readonly index: DesignDocIndex) {
    this.view = vscode.window.createTreeView(VIEW_ID, { treeDataProvider: this, showCollapseAll: true });
    this.showFolder();
    this.disposables.push(
      this.view,
      index.onDidChange(() => this.changed.fire()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('mdDesignDoc.designDocsFolder')) {
          this.showFolder();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.showFolder()),
    );
  }

  /** Shows the folder the documents are listed from (`mdDesignDoc.designDocsFolder`) next to the name of the view. */
  private showFolder(): void {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const roots = rootNames();
    const description = folders
      .flatMap((folder) => {
        const base = designDocsFolder(folder);
        return base === '' ? [] : [folders.length > 1 ? `${roots.get(folder.uri.toString()) ?? folder.name}/${base}` : base];
      })
      .join(', ');
    this.view.description = description || undefined;
    void vscode.commands.executeCommand('setContext', FOLDER_CONTEXT, description !== '');
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (node) {
      return node.kind === 'folder' ? node.docs.map((doc) => ({ kind: 'doc', doc })) : [];
    }
    // The documents at the top of the workspace first, then a node for each folder.
    return groupByFolder(await this.index.designDocs()).flatMap(({ folder, entries }): Node[] =>
      folder === '' ? entries.map((doc) => ({ kind: 'doc', doc })) : [{ kind: 'folder', folder, docs: entries }],
    );
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'folder') {
      const item = new vscode.TreeItem(node.folder, vscode.TreeItemCollapsibleState.Expanded);
      item.id = `folder:${node.folder}`;
      item.iconPath = vscode.ThemeIcon.Folder;
      item.contextValue = 'designDocFolder';
      return item;
    }
    const { doc } = node;
    const item = new vscode.TreeItem(doc.title, vscode.TreeItemCollapsibleState.None);
    item.id = `doc:${doc.uri.toString()}`;
    item.resourceUri = doc.uri;
    item.iconPath = vscode.ThemeIcon.File;
    item.description = [doc.meta.version, doc.meta.status].filter((value) => value !== undefined).join(' · ');
    item.contextValue = 'designDoc';
    const tooltip = new vscode.MarkdownString();
    tooltip.appendMarkdown('**').appendText(doc.title).appendMarkdown('**\n\n');
    for (const { key, label } of DESIGN_DOC_META) {
      if (doc.meta[key] !== undefined) {
        tooltip.appendText(`${vscode.l10n.t(label)}: ${doc.meta[key]}`).appendMarkdown('  \n');
      }
    }
    const { todos, changes } = doc.trace;
    if (todos.length > 0) {
      tooltip.appendText(`${vscode.l10n.t('To verify')}: ${todos.length}`).appendMarkdown('  \n');
    }
    if (changes.length > 0) {
      tooltip.appendText(`${vscode.l10n.t('Change')}: ${changes.length}`).appendMarkdown('  \n');
    }
    tooltip.appendMarkdown('\n').appendText(doc.path);
    item.tooltip = tooltip;
    item.command = { command: 'mdDesignDoc.openPreview', title: vscode.l10n.t('Open Preview'), arguments: [doc.uri] };
    return item;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}

/** The document of a node of the tree, for the commands of its context menu. */
export function nodeUri(node: unknown): vscode.Uri | undefined {
  const doc = (node as Partial<Extract<Node, { kind: 'doc' }>> | undefined)?.doc;
  return doc?.uri;
}

/** The folder of a node of the tree and its documents, for the commands of its context menu. */
export function nodeFolder(node: unknown): { folder: string; docs: DesignDoc[] } | undefined {
  const folder = node as Partial<Extract<Node, { kind: 'folder' }>> | undefined;
  return folder?.kind === 'folder' && folder.folder !== undefined && folder.docs ? { folder: folder.folder, docs: folder.docs } : undefined;
}

/** Lists the design documents from a folder of the Explorer (its context menu), saved for its workspace folder. */
export async function setDesignDocsFolder(arg: unknown): Promise<void> {
  const uri = arg instanceof vscode.Uri ? arg : undefined;
  const folder = uri && vscode.workspace.getWorkspaceFolder(uri);
  const root = folder?.uri.path.replace(/\/$/, '');
  const relative = !uri || root === undefined ? undefined : uri.path.replace(/\/$/, '') === root ? '' : uri.path.startsWith(`${root}/`) ? uri.path.slice(root.length + 1) : undefined;
  if (!folder || relative === undefined) {
    void vscode.window.showWarningMessage(vscode.l10n.t('Choose a folder of the workspace to list the design docs from.'));
    return;
  }
  // A name the setting would read as another folder (with `\\` or a drive letter).
  if (normalizeDesignDocsFolder(relative) !== relative) {
    void vscode.window.showWarningMessage(vscode.l10n.t('The design docs cannot be listed from the folder "{0}" because of the characters of its name.', relative));
    return;
  }
  await saveDesignDocsFolder(folder, relative);
  await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
}

/** Lists the design documents of the whole workspace again. */
export async function resetDesignDocsFolder(): Promise<void> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (vscode.workspace.workspaceFile === undefined) {
    await Promise.all(folders.map((folder) => saveDesignDocsFolder(folder, '')));
    return;
  }
  // In a multi-root workspace, the values of the workspace folders are removed, and the user's one is replaced in the
  // .code-workspace file rather than in each folder.
  for (const folder of folders) {
    const config = vscode.workspace.getConfiguration('mdDesignDoc', folder.uri);
    if (config.inspect('designDocsFolder')?.workspaceFolderValue !== undefined) {
      await config.update('designDocsFolder', undefined, vscode.ConfigurationTarget.WorkspaceFolder);
    }
  }
  const config = vscode.workspace.getConfiguration('mdDesignDoc');
  if (config.inspect('designDocsFolder')?.workspaceValue !== undefined) {
    await config.update('designDocsFolder', undefined, vscode.ConfigurationTarget.Workspace);
  }
  if (folders.some((folder) => designDocsFolder(folder) !== '')) {
    await config.update('designDocsFolder', '', vscode.ConfigurationTarget.Workspace);
  }
}

/**
 * Saves the folder of the list in the settings of a workspace folder (those of the workspace in a single-folder
 * workspace): removes the value there when the folder is the one inherited (e.g. none), and replaces it otherwise.
 */
async function saveDesignDocsFolder(folder: vscode.WorkspaceFolder, base: string): Promise<void> {
  const multiRoot = vscode.workspace.workspaceFile !== undefined;
  const target = multiRoot ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.ConfigurationTarget.Workspace;
  const config = () => vscode.workspace.getConfiguration('mdDesignDoc', folder.uri);
  const inspected = config().inspect('designDocsFolder');
  if ((multiRoot ? inspected?.workspaceFolderValue : inspected?.workspaceValue) !== undefined) {
    await config().update('designDocsFolder', undefined, target);
  }
  if (designDocsFolder(folder) !== base) {
    await config().update('designDocsFolder', base, target);
  }
}
