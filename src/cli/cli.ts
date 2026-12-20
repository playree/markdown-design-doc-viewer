/**
 * Command line of the HTML export (`md-design-doc export`), for CI and batch conversions: the same HTML file as
 * the "Export Design Doc as HTML" command, with the diagrams rendered by the preview webview in headless Chrome.
 * Also captures a screen of a web app as a wireframe (`md-design-doc capture`, capture.ts), and writes a new design doc
 * from the rules of a `.mdddrc.json` (`md-design-doc new`, newDocument.ts).
 *
 * Built to dist/cli.js, next to the webview files it loads (webview.js, webview.css, export.js, export.css).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { capture } from './capture';
import { collectDocuments, fileHref, linkResolver, indexPath, isInFolder, outputPath, parseCommandLine, readDiffWith, sharedAssetsDir, UsageError, USAGE, type CaptureOptions, type ExportOptions } from './cliOptions';
import { collectTraceReport, formatTraceReport } from './trace';
import { readTraceFiles } from './traceFiles';
import { RulesConfigFiles } from './rulesConfigFiles';
import { writeNewDocument } from './newDocument';
import { documentInfoOf, indexBody, type IndexEntry } from '../export/exportIndex';
import { exportLinks, hasExportLinkUpdates, updateExportLinks, type ExportLinkUpdate, type PendingExportLink } from '../export/exportLinks';
import { replaceLocalExport, writeSharedAsset } from '../export/replaceLocalExport';
import { detailsTitles, exportDiff, exportPage, imagePath, imageType, parseForExport, renderDiffForExport, renderForExport, sharedAssets, stripSourceMap, type ExportAssets } from '../export/exportPage';
import { GitError, gitFilesAt, gitRevision, gitShowAt } from '../git/gitCli';
import { formatRevisionDate, type Revision } from '../git/gitLog';
import { HeadlessRenderer } from './headless';
import { checkDocument } from '../authoring/issues';
import { formatMessage, translatorFor, type Translate } from '../shared/l10n';
import { WEBVIEW_TITLES, type DiffView } from '../shared/protocol';
import { createMarkdown, type RenderEnv } from '../markdown/render';
import { attachTraceSources, traceSourcePaths } from '../markdown/traceability';
import { attachWireframes, loadWireframes, wireframeSources } from '../markdown/wireframe';

/** dist/, where the script runs from. */
const DIST = __dirname;
const L10N = join(DIST, '..', 'l10n');

/** `vscode.l10n.t` in `lang`, from l10n/bundle.l10n.<lang>.json. */
function translator(lang: string): Translate {
  if (lang === 'en') {
    return formatMessage;
  }
  const bundle = join(L10N, `bundle.l10n.${lang}.json`);
  if (!/^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(lang) || !existsSync(bundle)) {
    throw new UsageError(`Unsupported language: ${lang}`);
  }
  return translatorFor(JSON.parse(readFileSync(bundle, 'utf8')) as Record<string, string>);
}

/** A path shown in the messages: relative to `base` (the current folder) when it is in it. */
function display(path: string, base = process.cwd()): string {
  return isInFolder(path, base) ? relative(base, path).split(sep).join('/') || '.' : path;
}

const inGitHubActions = process.env.GITHUB_ACTIONS === 'true';
/** The files of the annotations are relative to the repository, wherever the command runs from. */
const workspace = process.env.GITHUB_WORKSPACE || process.cwd();

/** Escapes a GitHub Actions workflow command: its message, and with `property` its parameters. */
function escapeCommand(text: string, property = false): string {
  const escaped = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return property ? escaped.replace(/:/g, '%3A').replace(/,/g, '%2C') : escaped;
}

/** Reports a problem of a document on stderr, as an annotation in GitHub Actions. */
function report(severity: 'warning' | 'error', file: string, message: string, line?: number): void {
  if (inGitHubActions) {
    const params = [`file=${escapeCommand(display(file, workspace), true)}`, ...(line === undefined ? [] : [`line=${line}`])].join(',');
    console.error(`::${severity} ${params}::${escapeCommand(message)}`);
  } else {
    console.error(`${display(file)}${line === undefined ? '' : `:${line}`}: ${severity}: ${message}`);
  }
}

/**
 * The image `src` of `document` for the file `target`: embedded as a data URI when it is in the document's folder
 * or in `root` (like the preview, which shows only the images of the document's folder and the workspace),
 * else linked.
 */
function resolveImage(src: string, document: string, target: string, root: string): string {
  const path = imagePath(src);
  // As in the preview, a leading `/` is the root of the workspace.
  const image = path.startsWith('/') ? join(root, path) : resolve(dirname(document), path);
  try {
    // Compared by their real paths, so that a symbolic link in the folders does not embed a file outside them.
    const real = realpathSync(image);
    const type = imageType(real);
    if (type && [dirname(document), root].some((folder) => isInFolder(real, realpathSync(folder)))) {
      return `data:${type};base64,${readFileSync(real).toString('base64')}`;
    }
  } catch {
    // Linked instead.
  }
  return fileHref(dirname(target), image);
}

/** The file of `path` of a wireframe of `document` (as in `loadWireframes`): relative to it, or to `root` with a leading `/`. */
function wireframeFile(path: string, document: string, root: string): string {
  return path.startsWith('/') ? join(root, path) : resolve(dirname(document), path);
}

/**
 * The text of a file of a wireframe of `document` (`path` as in `loadWireframes`), when it is in the document's folder or
 * in `root`, like the images embedded.
 */
function readWireframeFile(path: string, document: string, root: string): string | undefined {
  const file = wireframeFile(path, document, root);
  try {
    const real = realpathSync(file);
    if ([dirname(document), root].some((folder) => isInFolder(real, realpathSync(folder)))) {
      return readFileSync(real, 'utf8').replace(/^\uFEFF/, '');
    }
  } catch {
    // Not read.
  }
  return undefined;
}

/** git, run for `--diff-base`: the one on the PATH. */
const GIT = 'git';

/** What a failure of git says, for the problems of a document. */
function gitErrorMessage(error: unknown): string {
  if (error instanceof GitError && error.kind === 'notFound') {
    return 'Git was not found: --diff-base requires git on the PATH.';
  }
  if (error instanceof GitError && error.kind === 'notRepository') {
    return '--diff-base: the document is not in a git repository.';
  }
  return `--diff-base: ${error instanceof Error ? error.message : String(error)}`;
}

/** The differences of a document from the revision of `--diff-base`, rendered for its exported file. */
interface DocumentDiff {
  html: string;
  view: DiffView;
  /** The revision did not have the document. */
  isNew: boolean;
}

/** Exports the documents. Returns true when all of them were exported without a problem that fails the run. */
async function exportDocuments(options: ExportOptions): Promise<boolean> {
  const documents = collectDocuments(options.inputs);
  if (documents.length === 0) {
    throw new UsageError('No Markdown file found.');
  }
  // Before opening the browser, like the other mistakes of the command line.
  const diffWith = options.diffWith === undefined ? undefined : { name: basename(options.diffWith), source: readDiffWith(options.diffWith, options.inputs, documents) };
  const targets = documents.map((document) => outputPath(document, options.outDir, options.root));
  const twice = targets.find((target, i) => targets.indexOf(target) !== i);
  if (twice !== undefined) {
    throw new UsageError(`Two documents would be exported to the same file: ${display(twice)}`);
  }
  const index = options.index && options.outDir !== undefined ? indexPath(options.outDir) : undefined;
  const links = linkResolver(documents, targets, options.root);
  // Compared without case, as a file system may not tell them apart.
  if (index !== undefined && targets.some((target) => target.toLowerCase() === index.toLowerCase())) {
    throw new UsageError(`A document would be exported to the file of --index: ${display(index)}`);
  }

  const readDist = (name: string): string => stripSourceMap(readFileSync(join(DIST, name), 'utf8'));
  const styles = [readDist('webview.css'), readDist('export.css')];
  const script = readDist('export.js');
  // With --shared-assets, the files of the styles and the script, written once before the first page.
  const assetsDir = options.sharedAssets && options.outDir !== undefined ? sharedAssetsDir(options.outDir) : undefined;
  const assetFiles = assetsDir === undefined ? undefined : sharedAssets(styles, script, (text) => createHash('sha256').update(text).digest('hex'));
  const shared = assetFiles && [assetFiles.css, assetFiles.js].map((asset) => ({ ...asset, path: join(assetsDir!, asset.name) }));
  let sharedWritten = false;
  /** The styles and the script of a page written to `file`: inlined, or its links to the files of --shared-assets. */
  const assetsFor = async (file: string): Promise<ExportAssets> => {
    if (!shared || assetsDir === undefined) {
      return { styles, script };
    }
    if (!sharedWritten) {
      for (const { name, text } of shared) {
        await writeSharedAsset(assetsDir, name, text);
      }
      sharedWritten = true;
    }
    const [css, js] = shared.map(({ path }) => fileHref(dirname(file), path));
    return { assets: { css, js } };
  };

  const t = translator(options.lang);
  const md = createMarkdown();
  const tocTitle = t(WEBVIEW_TITLES['toc-title']);
  const splitterTitle = t(WEBVIEW_TITLES['splitter-title']);

  let ok = true;
  const indexEntries: IndexEntry[] = [];
  const exported = new Set<string>();
  const forwardLinks: { target: string; document: string; updates: ExportLinkUpdate<string>[] }[] = [];
  // Before opening the browser: a wrong --config is a mistake of the command line.
  const rulesConfigs = new RulesConfigFiles(options.root, options.config);
  const renderer = await HeadlessRenderer.open(DIST, { lang: options.lang, chrome: options.chrome, t });

  /** The commit of `--diff-base` and the files it has in each folder of documents, looked up once. */
  const baseFolders = new Map<string, Promise<{ commit: Omit<Revision, 'path'>; files: Set<string> }>>();
  const baseFolder = (revision: string, dir: string): Promise<{ commit: Omit<Revision, 'path'>; files: Set<string> }> => {
    let folder = baseFolders.get(dir);
    if (!folder) {
      folder = gitRevision(GIT, dir, revision).then(async (commit) => ({ commit, files: await gitFilesAt(GIT, dir, commit.hash) }));
      baseFolders.set(dir, folder);
    }
    return folder;
  };
  /** Renders the document with its differences from the revision `revision`. */
  const renderWithDiff = async (
    revision: string,
    document: string,
    source: string,
    env: Omit<RenderEnv, 'forExport' | 'resolveResource'>,
    image: (src: string) => Promise<string>,
  ): Promise<DocumentDiff> => {
    let commit: Omit<Revision, 'path'>;
    let content: Uint8Array | undefined;
    try {
      const folder = await baseFolder(revision, dirname(document));
      commit = folder.commit;
      content = folder.files.has(basename(document)) ? await gitShowAt(GIT, document, commit.hash) : undefined;
    } catch (error) {
      throw new Error(gitErrorMessage(error));
    }
    // Without a BOM, like the document (TextDecoder leaves it out).
    const before = content === undefined ? '' : new TextDecoder().decode(content);
    const date = formatRevisionDate(commit.date, options.lang);
    const label = content === undefined ? t('New since the version of {0}', date) : t('Compared with the version of {0}', date);
    const { html, old, stats } = await renderDiffForExport(md, before, source.replace(/^\uFEFF/, ''), env, image);
    return { html, view: { label, old, stats }, isNew: content === undefined };
  };
  /** Renders the document with its differences from the file of `--diff-with`. */
  const renderWithFileDiff = async (
    file: { name: string; source: string },
    source: string,
    env: Omit<RenderEnv, 'forExport' | 'resolveResource'>,
    image: (src: string) => Promise<string>,
  ): Promise<DocumentDiff> => {
    const { html, old, stats } = await renderDiffForExport(md, file.source, source.replace(/^\uFEFF/, ''), env, image);
    return { html, view: { label: t('Compared with {0}', file.name), old, stats }, isNew: false };
  };
  /** A problem of a document, reported when its turn comes (in the order of the documents). */
  type Problem = { severity: 'warning' | 'error'; message: string; line?: number };
  /** What is done for a document before its turn: up to its body rendered in the browser, or the problem that stopped it. */
  type Rendered = {
    problems: Problem[];
    result?: { title: string; body: string; diff?: DocumentDiff; info: ReturnType<typeof documentInfoOf>; documentLinks: ReturnType<typeof exportLinks<string>> };
    error?: unknown;
  };
  /**
   * Renders the `i`-th document, with its problems kept for its turn. It is read once the renders of the documents
   * before it are asked for (`previous`), and calls `asked` once its own are: their ids, and so the body, are those of
   * the documents rendered one by one. A file of a document before it that it reads is read once that one is saved.
   */
  const renderDocument = async (i: number, previous: Promise<void>, asked: () => void): Promise<Rendered> => {
    const document = documents[i];
    const target = targets[i];
    const problems: Problem[] = [];
    await previous;
    try {
      const source = readFileSync(document, 'utf8');
      // Parsed once, for its problems and its exported page (which has the same problems), unless with its differences.
      const parsed = parseForExport(md, source, { t, omitDetails: options.omitDetails });
      const { tokens } = parsed;
      const beforeTokens = diffWith ? md.parse(diffWith.source, { t }) : [];
      const wireframes = await loadWireframes(md, wireframeSources(tokens, beforeTokens), async (path) => {
        // A file exported before it (e.g. a page used as a wireframe): read once it is written, as one by one.
        const before = exportedBefore(wireframeFile(path, document, options.root), i);
        if (before !== undefined) {
          await saving[before].promise;
        }
        return readWireframeFile(path, document, options.root);
      });
      const traceSources = readTraceFiles(traceSourcePaths(tokens), document, options.root);
      attachWireframes(md, tokens, wireframes);
      attachTraceSources(tokens, traceSources, t);
      const rules = rulesConfigs.configOf(document);
      const checks = checkDocument(tokens, t, rules);
      for (const issue of checks.issues.filter((issue) => issue.severity === 'warning')) {
        problems.push({ severity: 'warning', message: issue.rule ? `${issue.message} [${issue.rule}]` : issue.message, line: issue.line + 1 });
      }
      // Without the rules: their warnings are reported above, and the exported page has none.
      const resolveLink = links(document, target);
      const documentLinks = exportLinks((path) => {
        const link = resolveLink(path);
        if (typeof link === 'string') {
          return link;
        }
        // When the page is saved, in its turn: with the documents saved before it, as when they are rendered one by one.
        const decide = (): string | PendingExportLink<string> => {
          const available = link.destinations.find((destination) => destination.target === target || exported.has(destination.target));
          return available && available === link.destinations[0] ? available.href : { ...link, fallback: available?.href ?? link.fallback };
        };
        return { ...link, decide };
      });
      const env = { t, frontMatter: options.frontMatter, headingNumbers: options.headingNumbers, messageWrapWidth: options.messageWrapWidth, wireframes, traceSources,
        resolveLink: documentLinks.resolveLink };
      const image = async (src: string): Promise<string> => resolveImage(src, document, target, options.root);
      const info = documentInfoOf(tokens, basename(document), options.frontMatter);
      const diff = diffWith
        ? await renderWithFileDiff(diffWith, source, env, image)
        : options.diffBase === undefined ? undefined : await renderWithDiff(options.diffBase, document, source, env, image);
      const { html, title, omittedWireframes } = diff
        ? { html: diff.html, title: info.title, omittedWireframes: '' }
        : await renderForExport(md, parsed, { ...env, omitDetails: options.omitDetails }, image, { checkOmittedWireframes: true, checks });
      const rendering = renderer.render(html, options.diagramLook, diff?.view);
      if (!omittedWireframes) {
        asked();
      }
      const { body, diagramErrors, warnings } = await rendering;
      if (omittedWireframes) {
        // Use the same browser and wireframe renderer to check the selectors of the excluded blocks: once the body is
        // rendered, as one by one (not when it fails), before the documents after it ask for theirs.
        const checking = renderer.render(omittedWireframes, options.diagramLook);
        asked();
        warnings.push(...(await checking).warnings);
      }
      for (const warning of warnings) {
        problems.push({ severity: 'warning', message: warning.message, line: warning.line === undefined ? undefined : warning.line + 1 });
      }
      for (const error of diagramErrors) {
        problems.push({ severity: 'error', message: error });
      }
      return { problems, result: { title, body, diff, info, documentLinks } };
    } catch (error) {
      return { problems, error };
    } finally {
      asked();
    }
  };

  /** Until each document is saved (or could not be), in its turn. */
  const saving = documents.map(() => {
    let done!: () => void;
    const promise = new Promise<void>((resolve) => (done = resolve));
    return { promise, done };
  });
  /** The documents by the file they are exported to, compared without case, as a file system may not tell them apart. */
  const byTarget = new Map(targets.map((target, i) => [resolve(target).toLowerCase(), i]));
  /** The document before the `i`-th one that is exported to `file`, if any. */
  const exportedBefore = (file: string, i: number): number | undefined => {
    const j = byTarget.get(resolve(file).toLowerCase());
    return j !== undefined && j < i ? j : undefined;
  };

  /** Reports the problems of a rendered document and saves it, in its turn. */
  const save = async ({ problems, result, error }: Rendered, document: string, target: string): Promise<void> => {
    for (const problem of problems) {
      report(problem.severity, document, problem.message, problem.line);
      ok &&= problem.severity === 'warning' && !options.strict;
    }
    try {
      if (error !== undefined) {
        throw error;
      }
      const { title: renderedTitle, body, diff, info, documentLinks } = result!;
      const file = basename(document);
      const title = renderedTitle || file;
      const page = exportPage({ lang: options.lang, title, body, ...await assetsFor(target), settings: options.settings, tocTitle, splitterTitle, detailsTitles: detailsTitles(t), ...(diff ? { diff: exportDiff(diff.view, t) } : {}) });
      const saved = documentLinks.prepare(page);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, saved.html);
      exported.add(target);
      if (saved.updates.length > 0) {
        forwardLinks.push({ target, document, updates: saved.updates });
      }
      console.log(`${display(document)} -> ${display(target)}`);
      if (index !== undefined && (info.designDoc || !options.indexDesignDocs)) {
        const folder = relative(dirname(index), dirname(target)).split(sep).join('/');
        const changes = diff && { stats: diff.view.stats, isNew: diff.isNew };
        indexEntries.push({ title, meta: info.meta, href: fileHref(dirname(index), target), folder, file, ...(changes ? { changes } : {}) });
      }
    } catch (error) {
      report('error', document, error instanceof Error ? error.message : String(error));
      ok = false;
    }
  };

  try {
    // The documents are rendered by the pages of the browser at the same time, a few ahead of the one whose turn it is,
    // and saved one by one in their order: with the same messages and links as when they are rendered one by one.
    const ahead = renderer.size * 2;
    const rendering: Promise<Rendered>[] = [];
    /** Until the renders of the documents started are asked for. */
    let turn = Promise.resolve();
    const start = (i: number): void => {
      if (i < documents.length) {
        const previous = turn;
        let asked!: () => void;
        turn = new Promise<void>((resolve) => (asked = resolve));
        rendering[i] = renderDocument(i, previous, asked);
      }
    };
    for (let i = 0; i < ahead; i++) {
      start(i);
    }
    for (const [i, document] of documents.entries()) {
      const rendered = await rendering[i];
      delete rendering[i];
      start(i + ahead);
      await save(rendered, document, targets[i]);
      saving[i].done();
    }
  } finally {
    await renderer.close();
  }

  for (const { target, document, updates } of forwardLinks) {
    if (hasExportLinkUpdates(updates, exported)) {
      try {
        const page = readFileSync(target, 'utf8');
        const updated = updateExportLinks(page, updates, exported);
        if (updated !== page) {
          await replaceLocalExport(target, updated);
        }
      } catch (error) {
        report('error', document, t('Could not update links in {0}: {1}', display(target), error instanceof Error ? error.message : String(error)));
        ok = false;
      }
    }
  }

  // The documents that could not be exported are left out, and the index too when none was.
  if (index !== undefined && indexEntries.length > 0) {
    const title = options.indexTitle || t('Design Docs');
    mkdirSync(dirname(index), { recursive: true });
    // Its only headings are the folders of the documents.
    const settings = { ...options.settings, toc: false };
    writeFileSync(index, exportPage({ lang: options.lang, title, body: indexBody(title, indexEntries, t), ...await assetsFor(index), settings }));
    console.log(`-> ${display(index)}`);
  } else if (index !== undefined && options.indexDesignDocs) {
    console.error(`No design doc (type: design_doc) was exported: ${display(index)} is not written.`);
  }
  return ok;
}

/** Captures the screen of `options.url` as a wireframe. */
async function captureScreen(options: CaptureOptions): Promise<number> {
  for (const warning of await capture(options)) {
    console.error(`warning: ${warning}`);
  }
  console.log(`-> ${display(options.out)}`);
  return 0;
}

async function main(args: string[]): Promise<number> {
  try {
    const cwd = process.cwd();
    const command = parseCommandLine(args, cwd);
    switch (command.command) {
      case 'help':
        console.log(USAGE);
        return 0;
      case 'version':
        console.log((JSON.parse(readFileSync(join(DIST, '..', 'package.json'), 'utf8')) as { version: string }).version);
        return 0;
      case 'export':
        return (await exportDocuments(command)) ? 0 : 1;
      case 'capture':
        return await captureScreen(command);
      case 'new': {
        const { warnings } = writeNewDocument(command, cwd);
        for (const warning of warnings) {
          report('warning', command.file, warning.rule ? `${warning.message} [${warning.rule}]` : warning.message, warning.line === undefined ? undefined : warning.line + 1);
        }
        console.log(`-> ${display(command.file)}`);
        return 0;
      }
      case 'trace': {
        const summary = collectTraceReport(command.inputs, cwd, (file, issue) => report('warning', file, issue.message, issue.line + 1), command.root);
        process.stdout.write(formatTraceReport(summary, command.format));
        return 0;
      }
    }
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`md-design-doc: ${error.message}\n\n${USAGE}`);
      return 2;
    }
    console.error(`md-design-doc: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
