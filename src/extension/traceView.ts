/**
 * The tree of the traceability of the workspace in the Explorer: the open questions (`[!TODO]`), the omissions with
 * their reasons (`[!OMIT]`), the changes (`change` of `trace` comments) and the requirements (`req`, and those declared
 * in `requirements` that no heading references) of the design documents (designDocs.ts), as `md-design-doc trace`
 * reports them. Choosing an item opens its line in the Markdown; its inline action opens the preview at its heading.
 */
import * as vscode from 'vscode';
import type { DesignDoc, DesignDocIndex } from './designDocs';
import type { TraceHeading } from '../markdown/traceability';
import { HEADING_ID_PREFIX } from '../shared/slug';

export const TRACE_VIEW_ID = 'mdDesignDoc.traceability';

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
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];

  constructor(private readonly index: DesignDocIndex) {
    this.disposables.push(
      vscode.window.createTreeView(TRACE_VIEW_ID, { treeDataProvider: this, showCollapseAll: true }),
      index.onDidChange(() => this.changed.fire()),
    );
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      const docs = await this.index.designDocs();
      const groups = (['todo', 'omit', 'change'] as const).map((group): Node => {
        const children = docNodes(group, docs);
        return { kind: 'group', group, count: children.reduce((sum, child) => sum + child.items.length, 0), children };
      });
      const requirements = requirementNodes(docs);
      groups.push({ kind: 'group', group: 'requirement', count: requirements.length, children: requirements });
      // Nothing but the welcome text in a workspace without any.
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
            description: node.references.length > 0 ? place.doc.title : vscode.l10n.t('Declared'),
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
    this.disposables.forEach((d) => d.dispose());
  }
}

/** The document of an item of the tree and the fragment of its heading, for the command that opens it in the preview. */
export function traceItemTarget(node: unknown): { uri: vscode.Uri; fragment?: string } | undefined {
  const item = (node as Partial<Extract<Node, { kind: 'item' }>> | undefined)?.item;
  if (!item?.doc) {
    return undefined;
  }
  return { uri: item.doc.uri, ...(item.heading ? { fragment: item.heading.id.slice(HEADING_ID_PREFIX.length) } : {}) };
}
