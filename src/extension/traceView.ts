/**
 * The traceability tree in the Explorer shows the open questions, omissions, changes and requirements of the
 * workspace's design documents or of the Markdown in the active tab. Choosing an item opens its line in the
 * Markdown; its inline action opens the preview at its heading.
 */
import * as vscode from 'vscode';
import { designDocOf, rootNames, type DesignDoc, type DesignDocIndex } from './designDocs';
import type { DocumentAnalyzer } from './documentFiles';
import { EDITOR_VIEW_TYPE, PREVIEW_VIEW_TYPE, type PreviewManager } from './previewPanel';
import { createMarkdown } from '../markdown/render';
import type { TraceHeading } from '../markdown/traceability';

export const TRACE_VIEW_ID = 'mdDesignDoc.traceability';
const SCOPE_SETTING = 'mdDesignDoc.traceabilityScope';
const EDIT_DELAY_MS = 300;

type Group = 'todo' | 'omit' | 'change' | 'requirement';

/** A place in a document: what the items and the references of a requirement open. */
interface Place {
  doc: DesignDoc;
  /** Zero-based line. */
  line: number;
  heading?: TraceHeading;
}

type Item = Place & { label: string; description?: string; text?: string; requirement?: string };

type Node =
  | { kind: 'group'; group: Group; count: number; children: Node[] }
  | { kind: 'doc'; group: Group; doc: DesignDoc; items: Item[] }
  | { kind: 'item'; group: Group; item: Item }
  | { kind: 'requirement'; id: string; references: Place[]; declarations: Place[] };

const GROUP_ICONS: Record<Group, string> = {
  todo: 'question',
  omit: 'circle-slash',
  change: 'diff-modified',
  requirement: 'checklist',
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function groupLabel(group: Group): string {
  const t = vscode.l10n.t;
  switch (group) {
    case 'todo':
      return t('To verify');
    case 'omit':
      return t('Omitted');
    case 'change':
      return t('Change');
    case 'requirement':
      return t('Requirements');
  }
}

/** The label of an item: its heading, or the document as a whole before its first heading. */
function headingLabel(heading: TraceHeading | undefined): string {
  return heading?.text || vscode.l10n.t('(Whole document)');
}

/** The active editor tab keeps its identity when focus moves into the sidebar. */
function activeMarkdownUri(previews: PreviewManager): vscode.Uri | undefined {
  const group = vscode.window.tabGroups.activeTabGroup;
  const input = group.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputTextDiff) {
    // The modified side is the current file, regardless of focus within the diff editor.
    const uri = input instanceof vscode.TabInputText ? input.uri : input.modified;
    const key = uri.toString();
    const document = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === key);
    const markdown = document ? document.languageId === 'markdown' : /\.(md|markdown)$/i.test(uri.path);
    return markdown ? uri : undefined;
  }
  if (input instanceof vscode.TabInputCustom && input.viewType === EDITOR_VIEW_TYPE) {
    return input.uri;
  }
  // VS Code can expose the internal, prefixed view type of a webview panel on its tab.
  if (input instanceof vscode.TabInputWebview &&
    (input.viewType === PREVIEW_VIEW_TYPE || input.viewType === `mainThreadWebview-${PREVIEW_VIEW_TYPE}`)) {
    const preview = previews.activePreview();
    if (preview?.kind === 'panel' && preview.panel.viewColumn === group.viewColumn) {
      return preview.uri;
    }
  }
  return undefined;
}

/** The items of a group by document, the documents in the order of the list (by path). */
function docNodes(group: Exclude<Group, 'requirement'>, docs: DesignDoc[]): Extract<Node, { kind: 'doc' }>[] {
  return docs.flatMap((doc) => {
    const { todos, omissions, changes } = doc.trace;
    const items: Item[] =
      group === 'todo'
        ? todos.map(({ line, heading, text }) => ({ doc, line, heading, label: headingLabel(heading), description: text, text }))
        : group === 'omit'
          ? omissions.map(({ line, heading, reason }) => ({ doc, line, heading, label: headingLabel(heading), description: reason, text: reason }))
          : changes.map(({ line, heading, change }) => ({ doc, line, heading, label: headingLabel(heading), description: change }));
    return items.length > 0 ? [{ kind: 'doc' as const, group, doc, items }] : [];
  });
}

/** The requirements of all the documents, as the command line gathers them: referenced, or declared only. */
function requirementNodes(docs: DesignDoc[]): Extract<Node, { kind: 'requirement' }>[] {
  const nodes = new Map<string, Extract<Node, { kind: 'requirement' }>>();
  const node = (id: string) => {
    let found = nodes.get(id);
    if (!found) {
      found = { kind: 'requirement', id, references: [], declarations: [] };
      nodes.set(id, found);
    }
    return found;
  };
  for (const doc of docs) {
    const { requirements, references } = doc.trace;
    for (const id of requirements?.ids ?? []) {
      node(id).declarations.push({ doc, line: requirements!.line });
    }
    for (const { id, line, heading } of references) {
      node(id).references.push({ doc, line, heading });
    }
  }
  return [...nodes.values()].sort((a, b) => collator.compare(a.id, b.id));
}

export class TraceView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly md = createMarkdown();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];
  private readonly view: vscode.TreeView<Node>;
  private currentFileOnly = false;
  private currentUri: vscode.Uri | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly index: DesignDocIndex,
    previews: PreviewManager,
    private readonly analyzer: DocumentAnalyzer,
  ) {
    this.view = vscode.window.createTreeView(TRACE_VIEW_ID, { treeDataProvider: this, showCollapseAll: true });
    const updateTarget = (scopeChanged = false) => {
      const uri = this.currentFileOnly ? activeMarkdownUri(previews) : undefined;
      if (!scopeChanged && uri?.toString() === this.currentUri?.toString()) {
        return;
      }
      clearTimeout(this.timer);
      this.currentUri = uri;
      this.view.description = uri?.path.split('/').pop();
      this.changed.fire();
    };
    const updateScope = () => {
      const currentFileOnly = vscode.workspace.getConfiguration().get(SCOPE_SETTING) === 'currentFile';
      if (currentFileOnly !== this.currentFileOnly) {
        this.currentFileOnly = currentFileOnly;
        updateTarget(true);
      }
    };
    this.disposables.push(
      this.view,
      index.onDidChange(() => {
        if (!this.currentFileOnly) {
          this.changed.fire();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(SCOPE_SETTING)) {
          updateScope();
        } else if (this.currentFileOnly && e.affectsConfiguration('mdDesignDoc.designDocsFolder')) {
          // The path of the current file, from the folder of the list.
          this.changed.fire();
        }
      }),
      vscode.window.tabGroups.onDidChangeTabs(() => updateTarget()),
      vscode.window.tabGroups.onDidChangeTabGroups(() => updateTarget()),
      vscode.window.onDidChangeActiveTextEditor(() => updateTarget()),
      previews.onDidChangeActivePreview(() => updateTarget()),
      // Opening a text document (including a language mode change) may identify it as Markdown.
      vscode.workspace.onDidOpenTextDocument(() => updateTarget()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.contentChanges.length > 0 && this.currentUri?.toString() === e.document.uri.toString()) {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => this.changed.fire(), EDIT_DELAY_MS);
        }
      }),
    );
    updateScope();
  }

  private async currentFileDocs(): Promise<DesignDoc[]> {
    const uri = this.currentUri;
    if (!uri) {
      return [];
    }
    // Uses the same source as the preview, including unsaved changes and VS Code's file encoding.
    let document: vscode.TextDocument;
    try {
      document = await vscode.workspace.openTextDocument(uri);
    } catch {
      return [];
    }
    // The tokens of the preview or the diagnostics when they analyzed it, else parsed here.
    const tokens = (await this.analyzer.analyzed(document)?.catch(() => undefined))?.tokens;
    const doc = designDocOf(this.md, uri, document.getText(), rootNames(), { requireDesignDoc: false, tokens });
    return doc ? [doc] : [];
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      const currentFileOnly = this.currentFileOnly;
      const docs = currentFileOnly ? await this.currentFileDocs() : await this.index.designDocs();
      const groups = (['todo', 'omit', 'change'] as const).map((group): Node => {
        const documents = docNodes(group, docs);
        const children = currentFileOnly
          ? documents.flatMap((doc) => doc.items.map((item): Node => ({ kind: 'item', group, item })))
          : documents;
        return { kind: 'group', group, count: documents.reduce((sum, doc) => sum + doc.items.length, 0), children };
      });
      const requirements = requirementNodes(docs);
      groups.push({ kind: 'group', group: 'requirement', count: requirements.length, children: requirements });
      // Show the welcome text when the selected scope has no trace items.
      return groups.some((group) => group.kind === 'group' && group.count > 0) ? groups : [];
    }
    switch (node.kind) {
      case 'group':
        return node.children;
      case 'doc':
        return node.items.map((item) => ({ kind: 'item', group: node.group, item }));
      case 'requirement':
        // The documents that declare one that no heading references.
        return (node.references.length > 0 ? node.references : node.declarations).map((place) => ({
          kind: 'item',
          group: 'requirement',
          item: {
            ...place,
            requirement: node.id,
            label: node.references.length > 0 ? headingLabel(place.heading) : place.doc.title,
            description: node.references.length > 0
              ? (this.currentFileOnly ? undefined : place.doc.title)
              : vscode.l10n.t('Declared'),
          },
        }));
      case 'item':
        return [];
    }
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const t = vscode.l10n.t;
    switch (node.kind) {
      case 'group': {
        const item = new vscode.TreeItem(groupLabel(node.group), node.count > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        item.id = `group:${node.group}`;
        item.description = String(node.count);
        item.iconPath = new vscode.ThemeIcon(GROUP_ICONS[node.group]);
        return item;
      }
      case 'doc': {
        const item = new vscode.TreeItem(node.doc.title, vscode.TreeItemCollapsibleState.Expanded);
        item.id = `doc:${node.group}:${node.doc.uri.toString()}`;
        item.description = String(node.items.length);
        item.iconPath = vscode.ThemeIcon.File;
        item.tooltip = node.doc.path;
        return item;
      }
      case 'requirement': {
        const unused = node.references.length === 0;
        const item = new vscode.TreeItem(node.id, vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `requirement:${node.id}`;
        item.description = unused ? t('Not referenced') : String(node.references.length);
        item.iconPath = new vscode.ThemeIcon(unused ? 'circle-large-outline' : 'pass');
        return item;
      }
      case 'item': {
        const { doc, line, label, description, text, requirement } = node.item;
        const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
        // A line has one item of a kind, but may reference several requirements.
        item.id = `item:${node.group}:${requirement ?? ''}:${doc.uri.toString()}:${line}`;
        item.description = description;
        item.iconPath = new vscode.ThemeIcon(GROUP_ICONS[node.group]);
        const tooltip = new vscode.MarkdownString();
        tooltip.appendMarkdown('**').appendText(label).appendMarkdown('**\n\n');
        if (text) {
          tooltip.appendText(text).appendMarkdown('\n\n');
        }
        tooltip.appendText(t('{0}, line {1}', doc.path, line + 1));
        item.tooltip = tooltip;
        item.contextValue = 'traceItem';
        const position = new vscode.Position(line, 0);
        item.command = {
          // In the text editor, also when the preview is the default editor of Markdown files.
          command: 'vscode.openWith',
          title: t('Open'),
          arguments: [doc.uri, 'default', { selection: new vscode.Range(position, position) } satisfies vscode.TextDocumentShowOptions],
        };
        return item;
      }
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
  }
}

/** The document of an item of the tree and the ID of its heading in the preview. */
export function traceItemTarget(node: unknown): { uri: vscode.Uri; headingId?: string } | undefined {
  const item = (node as Partial<Extract<Node, { kind: 'item' }>> | undefined)?.item;
  if (!item?.doc) {
    return undefined;
  }
  return { uri: item.doc.uri, headingId: item.heading?.id };
}
