/**
 * The design documents of the workspace (Markdown files with `type: design_doc` in their front matter), for their
 * list (designDocsPanel.ts) and the tree of the Explorer (designDocsView.ts). Read once one of them asks for them,
 * then only the files that changed; the workspace is looked through again when files are added, deleted or renamed,
 * reading only the files it did not have.
 */
import type { Token } from 'markdown-it';
import * as vscode from 'vscode';
import { documentInfoOf, isDesignDocSource, type DocumentInfo } from '../export/exportIndex';
import { createMarkdown } from '../markdown/render';
import { traceSummary, type TraceSummary } from '../markdown/traceability';
import { designDocsSearchGlob, MARKDOWN_GLOB, normalizeDesignDocsFolder, relativeToFolder } from './designDocsFolder';

/** The changes of the files are gathered for this long before the list is read again. */
const CHANGE_DELAY_MS = 300;
/** How many files are read at once. */
const READ_BATCH = 64;

export interface DesignDoc extends Omit<DocumentInfo, 'designDoc'> {
  uri: vscode.Uri;
  /**
   * Path from the folder of the list (`mdDesignDoc.designDocsFolder`, or the workspace folder; also for a file outside
   * it), with `/` (after the name of the workspace folder in a multi-root workspace).
   */
  path: string;
  /** Folder of `path` (`''` at the top). */
  folder: string;
  /** File name. */
  file: string;
  /** Its open questions, omissions, changes and requirements, for their list (traceView.ts) and their numbers. */
  trace: TraceSummary;
}

/** A Markdown file read: the design document it is (none for the others), and its modification time and size then. */
interface ReadFile {
  doc?: DesignDoc;
  mtime: number;
  size: number;
}

/** Whether a path from the folder of the list is in node_modules or in a folder starting with a dot, as the desktop app and the command line skip them. */
function isSkipped(path: string): boolean {
  return path
    .split('/')
    .slice(0, -1)
    .some((name) => name === 'node_modules' || name.startsWith('.'));
}

/** The folder of a workspace folder the design documents are listed from (`''` for the whole of it). */
export function designDocsFolder(folder: vscode.WorkspaceFolder): string {
  return normalizeDesignDocsFolder(vscode.workspace.getConfiguration('mdDesignDoc', folder.uri).get('designDocsFolder'));
}

/** The names of the workspace folders in the paths, by their URI: numbered when two have the same name. */
export function rootNames(): Map<string, string> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const twice = (name: string) => folders.filter((folder) => folder.name === name).length > 1;
  return new Map(folders.map((folder) => [folder.uri.toString(), twice(folder.name) ? `${folder.name} (${folder.index + 1})` : folder.name]));
}

/**
 * Parses the same document information and trace items for both the index and the current file: from `tokens`, when
 * the document was parsed (as `md` does; only read).
 */
export function designDocOf(
  md: ReturnType<typeof createMarkdown>,
  uri: vscode.Uri,
  source: string,
  roots: Map<string, string>,
  { requireDesignDoc, tokens }: { requireDesignDoc: boolean; tokens?: Token[] },
): DesignDoc | undefined {
  // Without parsing the whole of the other documents, which may be many.
  if (requireDesignDoc && !isDesignDocSource(md, source)) {
    return undefined;
  }
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  const fromFolder = vscode.workspace.asRelativePath(uri, false);
  const relative = (folder && relativeToFolder(fromFolder, designDocsFolder(folder))) ?? fromFolder;
  const path = folder && roots.size > 1 ? `${roots.get(folder.uri.toString()) ?? folder.name}/${relative}` : relative;
  const slash = path.lastIndexOf('/');
  const file = uri.path.slice(uri.path.lastIndexOf('/') + 1);
  // With the entries of the front matter even when the preview hides it (`mdDesignDoc.frontMatter`).
  tokens ??= md.parse(source, {});
  const { designDoc, ...info } = documentInfoOf(tokens, file);
  if (requireDesignDoc && !designDoc) {
    return undefined;
  }
  return { ...info, uri, path, folder: slash < 0 ? '' : path.slice(0, slash), file, trace: traceSummary(tokens) };
}

async function statOf(uri: vscode.Uri): Promise<vscode.FileStat | undefined> {
  try {
    return await vscode.workspace.fs.stat(uri);
  } catch {
    return undefined;
  }
}

/** `fn` of each item, `READ_BATCH` at a time. */
async function inBatches<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += READ_BATCH) {
    await Promise.all(items.slice(i, i + READ_BATCH).map(fn));
  }
}

export class DesignDocIndex implements vscode.Disposable {
  private readonly md = createMarkdown();
  private readonly changed = new vscode.EventEmitter<void>();
  /** The list of the design documents changed: read it again with `designDocs()`. */
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];
  /** The Markdown files of the workspace by URI; undefined until the workspace is looked through (again). */
  private files: Map<string, vscode.Uri> | undefined;
  /**
   * The Markdown files read, by URI: until the file changes, also when the workspace is looked through again, so that
   * only the files added or modified are read then.
   */
  private readonly docs = new Map<string, ReadFile>();
  /** Counts the changes of each file, so that a file read while it changed is not kept in `docs`. */
  private readonly changes = new Map<string, number>();
  /** Counts the times all the files are to be read again (`forgetDocs`), likewise. */
  private docsGeneration = 0;
  /** The list read, or being read; undefined once a file changed. */
  private reading: Promise<DesignDoc[]> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Counts the times the workspace is to be looked through again, so that an older search does not replace `files`. */
  private generation = 0;

  constructor() {
    const watcher = vscode.workspace.createFileSystemWatcher(MARKDOWN_GLOB);
    const lookAgain = () => {
      this.forgetFiles();
      this.scheduleChange();
    };
    // The paths of the documents change with the folder of the list and the workspace folders: read them all again.
    const readAgain = () => {
      this.forgetDocs();
      lookAgain();
    };
    this.disposables.push(
      watcher,
      watcher.onDidChange((uri) => {
        const key = uri.toString();
        this.forgetDoc(key);
        if (this.files?.has(key)) {
          this.scheduleChange();
        }
      }),
      // A file added may be one of `files.exclude`, which only a search tells.
      watcher.onDidCreate((uri) => {
        this.forgetDoc(uri.toString());
        lookAgain();
      }),
      watcher.onDidDelete((uri) => {
        const key = uri.toString();
        this.forgetDoc(key);
        if (this.files?.delete(key)) {
          this.scheduleChange();
        }
      }),
      // Also the folders deleted or renamed in VS Code, which the watcher of the Markdown files does not see.
      vscode.workspace.onDidDeleteFiles(lookAgain),
      vscode.workspace.onDidRenameFiles(lookAgain),
      vscode.workspace.onDidChangeWorkspaceFolders(readAgain),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('mdDesignDoc.designDocsFolder')) {
          readAgain();
        } else if (e.affectsConfiguration('files.exclude')) {
          lookAgain();
        }
      }),
    );
  }

  /** The design documents of the workspace, by path. */
  designDocs(): Promise<DesignDoc[]> {
    if (!this.reading) {
      const reading = this.read();
      // Read again next time after a failure.
      reading.catch(() => {
        if (this.reading === reading) {
          this.reading = undefined;
        }
      });
      this.reading = reading;
    }
    return this.reading;
  }

  /** Looks through the workspace again (the Refresh button), e.g. after changes not seen by the watcher. */
  refresh(): void {
    clearTimeout(this.timer);
    this.forgetFiles();
    this.forgetDocs();
    this.reading = undefined;
    this.changed.fire();
  }

  /** Looks through the workspace again at the next read, also when a search is under way. */
  private forgetFiles(): void {
    this.generation++;
    this.files = undefined;
  }

  /** Reads the file again when it is listed. */
  private forgetDoc(key: string): void {
    this.docs.delete(key);
    this.changes.set(key, (this.changes.get(key) ?? 0) + 1);
  }

  /** Reads all the files again. */
  private forgetDocs(): void {
    this.docs.clear();
    this.docsGeneration++;
  }

  /** Changes once the file changes, or all the files are to be read again. */
  private stampOf(key: string): string {
    return `${this.docsGeneration}:${this.changes.get(key) ?? 0}`;
  }

  private scheduleChange(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.reading = undefined;
      this.changed.fire();
    }, CHANGE_DELAY_MS);
  }

  private async read(): Promise<DesignDoc[]> {
    let files = this.files;
    const searched = !files;
    if (!files) {
      const generation = this.generation;
      // Search from each workspace folder so `files.exclude` matches paths relative to that folder.
      const found = await Promise.all(
        (vscode.workspace.workspaceFolders ?? []).map(async (folder) => {
          const base = designDocsFolder(folder);
          const root = folder.uri.toString();
          const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, designDocsSearchGlob(base)));
          return uris.filter((uri) => {
            // Nested workspace folders have their own search and settings.
            if (vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() !== root) {
              return false;
            }
            const relative = relativeToFolder(vscode.workspace.asRelativePath(uri, false), base);
            return relative !== undefined && !isSkipped(relative);
          });
        }),
      );
      files = new Map(found.flat().map((uri) => [uri.toString(), uri]));
      // Unless files were added or deleted meanwhile: they may be missing from this search, which the next read
      // (scheduled by that change) does again.
      if (generation === this.generation) {
        this.files = files;
        // The files no longer in the workspace (in a folder deleted, or excluded).
        for (const key of this.docs.keys()) {
          if (!files.has(key)) {
            this.docs.delete(key);
          }
        }
      }
    }
    // Those read before, as they are now: one that changes meanwhile is listed as it was, until the next read.
    const kept = [...files].flatMap(([key, uri]) => {
      const file = this.docs.get(key);
      return file ? [{ key, uri, file }] : [];
    });
    const listed = new Map(kept.map(({ key, file }) => [key, file.doc]));
    const toRead = [...files].filter(([key]) => !listed.has(key));
    if (searched) {
      // Also those modified since they were read, whose changes the watcher may not have told (`files.watcherExclude`,
      // changes made while VS Code was busy).
      await inBatches(kept, async ({ key, uri, file }) => {
        const stat = await statOf(uri);
        if (stat?.mtime !== file.mtime || stat.size !== file.size) {
          toRead.push([key, uri]);
        }
      });
    }
    const roots = rootNames();
    await inBatches(toRead, async ([key, uri]) => {
      const stamp = this.stampOf(key);
      const file = await this.readFile(uri, roots);
      listed.set(key, file?.doc);
      // Unless it changed meanwhile: read again then, by the read that change scheduled. One that could not be read is
      // read again by the next one.
      if (this.stampOf(key) === stamp) {
        if (file) {
          this.docs.set(key, file);
        } else {
          this.docs.delete(key);
        }
      }
    });
    return [...files.keys()].flatMap((key) => listed.get(key) ?? []).sort((a, b) => a.path.localeCompare(b.path));
  }

  /** The design document a file is, if any; undefined when it cannot be read. */
  private async readFile(uri: vscode.Uri, roots: Map<string, string>): Promise<ReadFile | undefined> {
    // Before reading it, so that a change made meanwhile is seen as one the next time.
    const stat = await statOf(uri);
    let source: string;
    try {
      source = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    } catch {
      // Deleted meanwhile, or not readable.
      return undefined;
    }
    // Without its time, it is read again whenever the workspace is looked through.
    return { doc: designDocOf(this.md, uri, source, roots, { requireDesignDoc: true }), mtime: stat?.mtime ?? NaN, size: stat?.size ?? NaN };
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
  }
}
