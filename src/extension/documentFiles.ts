/**
 * The files a Markdown document uses besides itself, for its preview, its export and its diagnostics: the paths of its
 * images and links, wireframes and source ledgers.
 */
import type { MarkdownIt, Token } from 'markdown-it';
import { realpath } from 'node:fs/promises';
import { posix } from 'node:path';
import * as vscode from 'vscode';
import { parseRulesConfig, RULES_CONFIG_FILE, unreadableRulesConfig, type RulesConfig } from '../rules/config';
import { documentConfigFolders } from '../rules/configSearch';
import { checkDocument, type DocumentChecks } from '../authoring/issues';
import { createMarkdown, type ParsedDocument } from '../markdown/render';
import { attachTraceSources, traceSourcePaths } from '../markdown/traceability';
import { loadTraceSources, traceSourceExtension, type TraceSourceFiles } from '../markdown/traceSources';
import { attachWireframes, loadWireframes, wireframeDependencies, wireframeSources, type WireframeFiles } from '../markdown/wireframe';
import { DocumentCache, FreshComputations, RetainedFiles } from './documentCache';

/** Resolves a link or image path of a Markdown document: relative to it, or to its workspace folder with a leading `/`. */
export function resolveDocumentPath(document: vscode.Uri, path: string): vscode.Uri {
  if (path.startsWith('/')) {
    const folder = vscode.workspace.getWorkspaceFolder(document);
    return vscode.Uri.joinPath(folder?.uri ?? vscode.Uri.joinPath(document, '..'), path);
  }
  return vscode.Uri.joinPath(document, '..', path);
}

/** true when `uri` is in `folder` (or is it). */
export function isIn(uri: vscode.Uri, folder: vscode.Uri): boolean {
  const dir = folder.path.endsWith('/') ? folder.path : `${folder.path}/`;
  return uri.scheme === folder.scheme && uri.authority === folder.authority && (uri.path === folder.path || uri.path.startsWith(dir));
}

/**
 * The folders whose files a document may show: those the preview can load (`localResourceRoots`), so that an export
 * does not put other local files into a file to be shared.
 */
export function embeddableFolders(document: vscode.Uri): vscode.Uri[] {
  return [vscode.Uri.joinPath(document, '..'), ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)];
}

/**
 * `uri` with its symbolic links resolved when it is a local file (undefined when it cannot be), so that a link in a
 * folder does not let a file out of it be read, as in the CLI and the desktop app.
 */
async function realUri(uri: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (uri.scheme !== 'file') {
    return uri;
  }
  try {
    return vscode.Uri.file(await realpath(uri.fsPath));
  } catch {
    return undefined;
  }
}

/** The folders of `embeddableFolders`, with their symbolic links resolved (those that cannot be are left out). */
export async function realEmbeddableFolders(document: vscode.Uri): Promise<vscode.Uri[]> {
  return (await Promise.all(embeddableFolders(document).map(realUri))).filter((folder) => folder !== undefined);
}

/**
 * `uri` with its symbolic links resolved when it is in one of `folders` (from `realEmbeddableFolders`), else undefined:
 * compared by their real paths, so that a link in the folders does not let a file out of them be read.
 */
export async function embeddableFile(uri: vscode.Uri, folders: vscode.Uri[]): Promise<vscode.Uri | undefined> {
  const real = await realUri(uri);
  return real && folders.some((folder) => isIn(real, folder)) ? real : undefined;
}

/** The text of a file: that of its editor when it is open (with the changes not saved yet), or else read. */
async function readText(uri: vscode.Uri, strictUtf8 = false): Promise<string | undefined> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) {
    return open.getText();
  }
  try {
    return new TextDecoder('utf-8', { fatal: strictUtf8 }).decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return undefined;
  }
}

/**
 * The text of a Markdown file a document is compared with, or exported with others: that of its editor when it is open
 * (with the changes not saved yet), or else read in its encoding (`files.encoding`), without a BOM, as the text of a
 * document opened (`openTextDocument`) would be, but without opening one (which the diagnostics would analyze).
 * Rejected when it cannot be read.
 */
export async function readComparedFile(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  const text = open ? open.getText() : await vscode.workspace.decode(await vscode.workspace.fs.readFile(uri), { uri });
  return text.replace(/^﻿/, '');
}

export interface DocumentWireframes {
  files: WireframeFiles;
  /** The files read (or that could not be read), by their URI: the wireframes change with them. */
  dependencies: Set<string>;
}

/**
 * Reads the wireframes `srcs` of `document` and their style sheets with `read`, from the folders of `embeddableFolders`.
 * Without wireframes, nothing is looked at.
 */
async function loadDocumentWireframes(
  md: MarkdownIt,
  document: vscode.Uri,
  srcs: string[],
  read: (uri: vscode.Uri) => Promise<string | undefined>,
): Promise<DocumentWireframes> {
  if (srcs.length === 0) {
    return { files: {}, dependencies: new Set() };
  }
  const folders = await realEmbeddableFolders(document);
  const files = await loadWireframes(md, srcs, async (path) => {
    const uri = resolveDocumentPath(document, path);
    return (await embeddableFile(uri, folders)) ? read(uri) : undefined;
  });
  const dependencies = new Set(
    srcs.flatMap((src) => wireframeDependencies(md, src, files[src]).map((path) => resolveDocumentPath(document, path).toString())),
  );
  return { files, dependencies };
}

/** Reads the wireframes in `sources` and their style sheets, relative to `document` and within `embeddableFolders`. */
export function readWireframes(md: MarkdownIt, document: vscode.Uri, ...sources: string[]): Promise<DocumentWireframes> {
  return readTokenWireframes(md, document, ...sources.map((source) => md.parse(source, {})));
}

/** `readWireframes` of documents parsed. */
export function readTokenWireframes(md: MarkdownIt, document: vscode.Uri, ...documents: Token[][]): Promise<DocumentWireframes> {
  return loadDocumentWireframes(md, document, wireframeSources(...documents), readText);
}

/** For virtual providers there is no realpath API, so only read through paths they report as ordinary files and directories. */
async function isTraceFile(uri: vscode.Uri, folders: vscode.Uri[]): Promise<boolean> {
  const stat = await vscode.workspace.fs.stat(uri);
  if (!(stat.type & vscode.FileType.File)) {
    return false;
  }
  if (uri.scheme === 'file') {
    return true;
  }
  if (stat.type & vscode.FileType.SymbolicLink) {
    return false;
  }
  let parent = vscode.Uri.joinPath(uri, '..');
  while (folders.some((folder) => isIn(parent, folder))) {
    if ((await vscode.workspace.fs.stat(parent)).type !== vscode.FileType.Directory) {
      return false;
    }
    const next = vscode.Uri.joinPath(parent, '..');
    if (next.path === parent.path) {
      break;
    }
    parent = next;
  }
  return true;
}

async function loadDocumentTraceSources(
  document: vscode.Uri, paths: string[], read: (uri: vscode.Uri) => Promise<string | undefined>,
): Promise<{ traceSources: TraceSourceFiles; dependencies: Set<string> }> {
  const dependencies = new Set<string>();
  const folders = paths.length ? await realEmbeddableFolders(document) : [];
  const traceSources = await loadTraceSources(paths, async (path) => {
    const uri = resolveDocumentPath(document, path);
    dependencies.add(uri.toString());
    const real = await embeddableFile(uri, folders);
    if (!real || traceSourceExtension(real.path) !== traceSourceExtension(path)) {
      return undefined;
    }
    dependencies.add(real.toString());
    return (await isTraceFile(real, folders)) ? read(real) : undefined;
  });
  return { traceSources, dependencies };
}

export function readTraceSources(md: MarkdownIt, document: vscode.Uri, source: string): Promise<TraceSourceFiles> {
  return readTokenTraceSources(document, md.parse(source, {}));
}

/** `readTraceSources` of a document parsed. */
export async function readTokenTraceSources(document: vscode.Uri, tokens: Token[]): Promise<TraceSourceFiles> {
  const { traceSources } = await loadDocumentTraceSources(document, traceSourcePaths(tokens), (uri) => readText(uri, true));
  return traceSources;
}

/** Whether two paths of local files are the same, without the case on Windows (a real path may differ in it). */
function samePath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * The candidates of the `.mdddrc.json` of `document`, the nearest first: from its folder up to its workspace folder
 * (only its folder outside the workspace, none when it is untitled). For a local file, the folders are those of the
 * real path of its folder (as the command line looks for them), under the path of the workspace folder, that of the
 * editors of the files.
 */
async function rulesConfigCandidates(document: vscode.Uri): Promise<vscode.Uri[]> {
  let folder = vscode.Uri.joinPath(document, '..');
  let workspace = vscode.workspace.getWorkspaceFolder(document)?.uri;
  if (workspace && document.scheme === 'file') {
    const [realFolder, realRoot] = await Promise.all([realUri(folder), realUri(workspace)]);
    if (realFolder && realRoot && isIn(realFolder, realRoot)) {
      // E.g. a link in the workspace folder to a folder of it: the folders above the one it leads to.
      const real = posix.relative(realRoot.path, realFolder.path);
      if (!samePath(real, posix.relative(workspace.path, folder.path))) {
        folder = workspace.with({ path: posix.join(workspace.path, real) });
      }
    } else {
      workspace = undefined;
    }
  }
  return documentConfigFolders(document.scheme, folder.path, workspace?.path, posix).map((path) => folder.with({ path: posix.join(path, RULES_CONFIG_FILE) }));
}

/**
 * Reads the nearest `.mdddrc.json` of `document` with `read`. All the candidates looked at are dependencies, also those
 * that do not exist: creating one nearer to the document switches to it, and deleting it goes back to the one above.
 */
async function loadDocumentRules(
  document: vscode.Uri, read: (uri: vscode.Uri) => Promise<string | undefined>,
): Promise<{ rules?: RulesConfig; dependencies: Set<string> }> {
  const dependencies = new Set<string>();
  for (const uri of await rulesConfigCandidates(document)) {
    dependencies.add(uri.toString());
    let stat: vscode.FileStat;
    try {
      stat = await vscode.workspace.fs.stat(uri);
    } catch {
      continue;
    }
    if (!(stat.type & vscode.FileType.File)) {
      continue;
    }
    // The nearest one, also when it cannot be read: not that of a folder above.
    const name = vscode.workspace.asRelativePath(uri);
    const real = await realUri(uri);
    if (real && posix.basename(real.path) !== RULES_CONFIG_FILE) {
      // A symbolic link to another file is not read: its text could be shown in the messages.
      return { rules: unreadableRulesConfig(name, (t) => t('It cannot be read: {0}', t('Not a file named .mdddrc.json.'))), dependencies };
    }
    // A link to the file of another folder: its changes and its editor are those of the file it leads to.
    const file = real && !samePath(real.path, uri.path) ? real : uri;
    dependencies.add(file.toString());
    const text = await read(file);
    if (text !== undefined) {
      return { rules: parseRulesConfig(text, name), dependencies };
    }
    let reason: string | undefined;
    try {
      await vscode.workspace.fs.readFile(file);
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    return { rules: unreadableRulesConfig(name, (t) => (reason === undefined ? t('It is not UTF-8 text.') : t('It cannot be read: {0}', reason))), dependencies };
  }
  return { dependencies };
}

/** What the preview and the diagnostics need of a version of a document (`DocumentAnalyzer`). */
export interface DocumentAnalysis extends DocumentWireframes {
  traceSources: TraceSourceFiles;
  /** The rules of its `.mdddrc.json`, if it has one. */
  rules?: RulesConfig;
  /**
   * The document parsed with its wireframes and source ledgers, as with `{ t: vscode.l10n.t, wireframes: files,
   * traceSources }`. Shared: only to be read (e.g. by `issuesOf`), not rendered, which changes the tokens: a copy of
   * them is (`cloneParsed`).
   */
  tokens: Token[];
  /** The env the tokens were parsed with, which holds what the renderer needs of the parse (the footnotes). */
  env: ParsedDocument['env'];
  /** The problems of the document with its `rules` (`checkDocument`), found once for the diagnostics and the preview. */
  checks(): DocumentChecks;
}

/** The source parsed for its version, and the analysis with its files once requested. */
interface CachedAnalysis {
  parsed: ParsedDocument;
  analysis?: Promise<DocumentAnalysis>;
}

/**
 * Parses the documents and reads their wireframes and source ledgers once for the preview and the diagnostics.
 * Keeps the analyses until the document or a dependency changes. Keeps the text of those files too while something follows
 * their changes (`WireframeWatcher`), so that they are not read again at each edit of the document while they are
 * not modified.
 */
export class DocumentAnalyzer implements vscode.Disposable {
  private readonly md = createMarkdown();
  private readonly analyses = new DocumentCache<CachedAnalysis>();
  /** The analyses under way, done again when one of their files changes meanwhile. */
  private readonly computations = new FreshComputations();
  /**
   * The text of the files read from the disk, by their URI, with the time they were modified and
   * their size then: read again when those differ, also when the change was not seen by the watchers.
   */
  private readonly texts = new RetainedFiles<{ mtime: number; size: number; text: Promise<string | undefined> }>();
  /** Follow the changes of the files of `texts` on the disk. */
  private readonly watchers = new Map<string, vscode.Disposable>();
  private readonly fileChanged = new vscode.EventEmitter<string>();
  /** A file followed (`retain`), by its URI, was edited, saved, created or deleted. */
  readonly onDidChangeFile = this.fileChanged.event;
  private readonly listeners: vscode.Disposable;

  constructor() {
    this.listeners = vscode.Disposable.from(
      this.fileChanged,
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.contentChanges.length > 0) {
          this.changed(e.document.uri.toString());
        }
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        const key = document.uri.toString();
        // Opened again, its versions start over.
        this.analyses.delete(key);
        // Back to the file saved.
        this.changed(key);
      }),
      // The files a wireframe may be read from (`embeddableFolders`) and the folders of the `.mdddrc.json` changed:
      // the documents shown are analyzed again (their watchers follow at least one file, a candidate of the config).
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.analyses.clear();
        this.texts.files().forEach((file) => this.fileChanged.fire(file));
      }),
    );
  }

  /** The current version's tokens, for reading source information without waiting for its files. */
  parsedTokens(document: vscode.TextDocument): Token[] {
    const key = document.uri.toString();
    const { version } = document;
    const kept = this.analyses.get(key, version);
    if (kept) {
      return kept.parsed.tokens;
    }
    const parsed = this.parse(document.getText());
    this.analyses.set(key, version, { parsed });
    return parsed.tokens;
  }

  /** The analysis of `document` as it is now. */
  analyze(document: vscode.TextDocument): Promise<DocumentAnalysis> {
    const key = document.uri.toString();
    const { version } = document;
    const kept = this.analyses.get(key, version);
    const dependencies = this.analyses.dependencies(key, version);
    // Unless its files may have changed unseen: not all followed (e.g. those of an update that was replaced).
    if (kept?.analysis && (!dependencies || [...dependencies].every((file) => this.texts.isRetained(file)))) {
      return kept.analysis;
    }
    const source = document.getText();
    // Reuse the source tokens if only the trace view has parsed them. Parse afresh when analyzing a version again:
    // attaching its files changes the tokens, so the same tokens must not be attached twice.
    const entry: CachedAnalysis = { parsed: kept && !kept.analysis ? kept.parsed : this.parse(source) };
    let initial: ParsedDocument | undefined = entry.parsed;
    const analysis: Promise<DocumentAnalysis> = this.computations
      .run(() => {
        const parsed = initial ?? this.parse(source);
        initial = undefined;
        return this.read(document.uri, parsed);
      }, (result) => result.dependencies)
      .then(({ value, stale }) => {
        if (stale.length > 0) {
          // Its files kept changing: not kept, and its callers told once they follow the files of the result (after
          // their `await`), so that they analyze it again.
          this.analyses.delete(key, entry);
          setTimeout(() => stale.forEach((file) => this.fileChanged.fire(file)));
        }
        entry.parsed = { tokens: value.tokens, env: value.env };
        return value;
      });
    entry.analysis = analysis;
    this.analyses.set(key, version, entry);
    analysis.then(
      ({ dependencies }) => this.analyses.setDependencies(key, entry, dependencies),
      () => this.analyses.delete(key, entry),
    );
    return analysis;
  }

  /** Reads wireframes used only by a compared file, relative to the current document. */
  async readAdditionalWireframes(document: vscode.Uri, source: string, loaded: WireframeFiles): Promise<DocumentWireframes> {
    const srcs = wireframeSources(this.md.parse(source, {})).filter((src) => !Object.hasOwn(loaded, src));
    // Read again when its files change meanwhile, as they may not be followed yet (like `analyze`).
    const { value, stale } = await this.computations.run(
      () => loadDocumentWireframes(this.md, document, srcs, (uri) => this.readText(uri)),
      (result) => result.dependencies,
    );
    if (stale.length > 0) {
      // Its files kept changing: its callers told once they follow them (after their `await`).
      setTimeout(() => stale.forEach((file) => this.fileChanged.fire(file)));
    }
    return value;
  }

  /** Follows the changes of `files` (`onDidChangeFile`), and keeps their text meanwhile, for one more holder. */
  retain(files: Iterable<string>): void {
    for (const file of this.texts.retain(files)) {
      // It may have changed while it was not followed.
      this.analyses.invalidate(file);
      const uri = vscode.Uri.parse(file);
      // One file: also outside the workspace, unlike a glob. Its name as a glob: with the characters of the patterns in brackets.
      const name = (uri.path.split('/').pop() ?? '').replace(/[[{}*?]/g, '[$&]');
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), name));
      const changed = (): void => this.changed(file);
      this.watchers.set(file, vscode.Disposable.from(watcher, watcher.onDidChange(changed), watcher.onDidCreate(changed), watcher.onDidDelete(changed)));
    }
  }

  /** Undoes `retain` for one holder of `files`. */
  release(files: Iterable<string>): void {
    for (const file of this.texts.release(files)) {
      this.watchers.get(file)?.dispose();
      this.watchers.delete(file);
    }
  }

  dispose(): void {
    this.watchers.forEach((watcher) => watcher.dispose());
    this.watchers.clear();
    this.listeners.dispose();
  }

  /** The source parsed as the analyses are, with the env it was parsed with. */
  private parse(source: string): ParsedDocument {
    const env = { t: vscode.l10n.t };
    return { tokens: this.md.parse(source, env), env };
  }

  private async read(document: vscode.Uri, { tokens, env }: ParsedDocument): Promise<DocumentAnalysis> {
    const [wireframes, sources, rules] = await Promise.all([
      loadDocumentWireframes(this.md, document, wireframeSources(tokens), (uri) => this.readText(uri)),
      loadDocumentTraceSources(document, traceSourcePaths(tokens), (uri) => this.readText(uri, true)),
      loadDocumentRules(document, (uri) => this.readText(uri, true)),
    ]);
    attachWireframes(this.md, tokens, wireframes.files);
    attachTraceSources(tokens, sources.traceSources, vscode.l10n.t);
    let checks: DocumentChecks | undefined;
    return {
      tokens,
      env,
      checks: () => (checks ??= checkDocument(tokens, vscode.l10n.t, rules.rules)),
      files: wireframes.files,
      traceSources: sources.traceSources,
      rules: rules.rules,
      dependencies: new Set([...wireframes.dependencies, ...sources.dependencies, ...rules.dependencies]),
    };
  }

  /** `readText`, with the text read from the disk kept while the file is followed and not modified. */
  private async readText(uri: vscode.Uri, strictUtf8 = false): Promise<string | undefined> {
    const key = uri.toString();
    // An editor's text, with the changes not saved yet: not kept, as it is at hand.
    if (vscode.workspace.textDocuments.some((d) => d.uri.toString() === key)) {
      return readText(uri, strictUtf8);
    }
    let stat: vscode.FileStat;
    try {
      stat = await vscode.workspace.fs.stat(uri);
    } catch {
      return undefined;
    }
    const kept = this.texts.get(key);
    if (kept?.mtime === stat.mtime && kept.size === stat.size) {
      return kept.text;
    }
    const text = readText(uri, strictUtf8);
    const entry = { mtime: stat.mtime, size: stat.size, text };
    this.texts.set(key, entry);
    // Read again next time after a failure, which may not last (unless another reading replaced it).
    void text.then((value) => {
      if (value === undefined && this.texts.get(key) === entry) {
        this.texts.delete(key);
      }
    });
    return text;
  }

  /** A file changed: the analyses made with it are dropped, and those that follow it told. */
  private changed(file: string): void {
    this.computations.changed(file);
    this.analyses.invalidate(file);
    if (this.texts.isRetained(file)) {
      this.texts.delete(file);
      this.fileChanged.fire(file);
    }
  }
}

/**
 * Follows the files of the wireframes of a document (`DocumentWireframes.dependencies`): calls `changed` when one of
 * them is edited, saved, created or deleted, in the workspace or not.
 */
export class WireframeWatcher implements vscode.Disposable {
  private files = new Set<string>();
  private readonly listener: vscode.Disposable;

  constructor(
    private readonly analyzer: DocumentAnalyzer,
    changed: () => void,
  ) {
    this.listener = analyzer.onDidChangeFile((file) => {
      if (this.files.has(file)) {
        changed();
      }
    });
  }

  /** Follows `files` (their URIs) instead of those before. Returns those it did not follow before. */
  watch(files: Set<string>): string[] {
    if (files.size === this.files.size && [...files].every((file) => this.files.has(file))) {
      return [];
    }
    const added = [...files].filter((file) => !this.files.has(file));
    // Before releasing the others, so that the text of the files still used is kept.
    this.analyzer.retain(files);
    this.analyzer.release(this.files);
    this.files = files;
    return added;
  }

  dispose(): void {
    this.listener.dispose();
    this.analyzer.release(this.files);
    this.files = new Set();
  }
}
