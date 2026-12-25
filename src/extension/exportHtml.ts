import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as vscode from 'vscode';
import { controlTitles, documentTitle, exportDiff, exportFileName, exportPage, imagePath, imageType, parseForExport, renderDiffForExport, renderForExport, stripSourceMap } from '../export/exportPage';
import { embeddableFile, readComparedFile, readTokenTraceSources, readTokenWireframes, readTraceSources, readWireframes, realEmbeddableFolders, resolveDocumentPath } from './documentFiles';
import { attachTraceSources } from '../markdown/traceability';
import { attachWireframes } from '../markdown/wireframe';
import { readSettings, type Comparison, type Preview, type PreviewManager, type Settings } from './previewPanel';
import type { DesignDoc } from './designDocs';
import { indexBody, isDesignDocSource, type IndexEntry } from '../export/exportIndex';
import { exportLinks, hasExportLinkUpdates, updateExportLinks, type ExportLinkUpdate } from '../export/exportLinks';
import { replaceLocalExport } from '../export/replaceLocalExport';
import { markdownLinkPaths } from '../shared/documentLinks';
import { WEBVIEW_TITLES, type DiffView } from '../shared/protocol';
import { createMarkdown, type RenderEnv } from '../markdown/render';

/** A link to `image` from the exported file: relative to it when possible, so that it works next to it. */
function linkFrom(target: vscode.Uri, image: vscode.Uri): string {
  return relativeLink(target, image) ?? image.toString();
}

/** A link from `target` to `file`: relative when possible, or a file URL across local drives or shares. */
function relativeLink(target: vscode.Uri, file: vscode.Uri): string | undefined {
  if (file.scheme === 'file' && target.scheme === 'file') {
    const relative = path.relative(path.dirname(target.fsPath), file.fsPath);
    return path.isAbsolute(relative) ? pathToFileURL(file.fsPath).href : relative.split(path.sep).map(encodeURIComponent).join('/') || './';
  }
  if (file.scheme !== target.scheme || file.authority !== target.authority) {
    return undefined;
  }
  return path.posix.relative(path.posix.dirname(target.path), file.path).split('/').map(encodeURIComponent).join('/') || './';
}

/**
 * Renders the document for the exported file, with its local images embedded as data URIs and its differences, if any.
 * The links to local files are rewritten by `resolveLink`.
 */
async function renderWithImages(
  md: ReturnType<typeof createMarkdown>,
  source: string,
  uri: vscode.Uri,
  target: vscode.Uri,
  settings: Settings,
  comparison: Comparison | undefined,
  omitDetails: boolean,
  resolveLink: RenderEnv['resolveLink'],
): Promise<{ html: string; title: string; diff?: DiffView }> {
  const before = comparison?.source;
  const folders = await realEmbeddableFolders(uri);
  const options = {
    t: vscode.l10n.t,
    frontMatter: settings.frontMatter,
    headingNumbers: settings.headingNumbers,
    messageWrapWidth: settings.messageWrapWidth,
    resolveLink,
  };
  const resolveImage = async (src: string): Promise<string> => {
    const image = resolveDocumentPath(uri, imagePath(src));
    try {
      // Compared by their real paths, so that a symbolic link in the folders does not embed a file outside them.
      const type = imageType(image.path);
      const real = type && (await embeddableFile(image, folders));
      if (real) {
        return `data:${type};base64,${Buffer.from(await vscode.workspace.fs.readFile(real)).toString('base64')}`;
      }
    } catch {
      // Linked instead, see below.
    }
    // An image of an unknown type, outside those folders or that cannot be read is linked instead,
    // which works as long as the files stay where they are.
    return linkFrom(target, image);
  };
  if (!comparison || before === undefined) {
    // Parsed once: the files it uses are found in its tokens, and given to them.
    const parsed = parseForExport(md, source, { ...options, omitDetails });
    const [{ files: wireframes }, traceSources] = await Promise.all([readTokenWireframes(md, uri, parsed.tokens), readTokenTraceSources(uri, parsed.tokens)]);
    attachWireframes(md, parsed.tokens, wireframes);
    attachTraceSources(parsed.tokens, traceSources, vscode.l10n.t);
    return renderForExport(md, parsed, { ...options, omitDetails, wireframes, traceSources }, resolveImage);
  }
  const sources = comparison.file ? [source, before] : [source];
  const [{ files: wireframes }, traceSources] = await Promise.all([readWireframes(md, uri, ...sources), readTraceSources(md, uri, source)]);
  const env = { ...options, wireframes, traceSources };
  const { html, old, stats } = await renderDiffForExport(md, before, source, env, resolveImage);
  return { html, title: documentTitle(md, source, ''), diff: { label: comparison.exportLabel, old, stats } };
}

async function readDist(extensionUri: vscode.Uri, name: string): Promise<string> {
  return stripSourceMap(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(extensionUri, 'dist', name))));
}

/** The style sheets and the script of the exported pages, read once for all the documents exported together. */
interface ExportAssets {
  styles: string[];
  script: string;
}

async function readAssets(extensionUri: vscode.Uri): Promise<ExportAssets> {
  const [style, exportStyle, script] = await Promise.all([
    readDist(extensionUri, 'webview.css'),
    readDist(extensionUri, 'export.css'),
    readDist(extensionUri, 'export.js'),
  ]);
  return { styles: [style, exportStyle], script };
}

/** The file name of a URI. */
function fileName(uri: vscode.Uri): string {
  return uri.path.split('/').pop() ?? '';
}

/**
 * The exported page of the document `uri` (its text `source`) to be written to `target`, and its title: rendered by the
 * webview of `preview` (of this document or of another one), with the differences of `comparison`, if any.
 */
async function exportDocumentPage(
  md: ReturnType<typeof createMarkdown>,
  preview: Preview,
  uri: vscode.Uri,
  source: string,
  target: vscode.Uri,
  settings: Settings,
  assets: ExportAssets,
  { comparison, omitDetails, resolveLink }: { comparison?: Comparison; omitDetails: boolean; resolveLink: RenderEnv['resolveLink'] },
): Promise<{ page: string; title: string }> {
  const { html, title, diff } = await renderWithImages(md, source, uri, target, settings, comparison, omitDetails, resolveLink);
  const body = await preview.renderForExport(html, settings.diagramLook, diff);
  const pageTitle = title || fileName(uri);
  const page = exportPage({
    lang: vscode.env.language,
    title: pageTitle,
    body,
    styles: assets.styles,
    script: assets.script,
    settings,
    tocTitle: vscode.l10n.t(WEBVIEW_TITLES['toc-title']),
    splitterTitle: vscode.l10n.t(WEBVIEW_TITLES['splitter-title']),
    controlTitles: controlTitles(vscode.l10n.t),
    ...(diff ? { diff: exportDiff(diff, vscode.l10n.t) } : {}),
  });
  return { page, title: pageTitle };
}

/** The real path of a local file (its case and symbolic links resolved); undefined for another file system or a missing file. */
function realFile(uri: vscode.Uri): string | undefined {
  if (uri.scheme !== 'file') {
    return undefined;
  }
  try {
    return realpathSync.native(uri.fsPath);
  } catch {
    return undefined;
  }
}

/** The default file to export a document to: next to it, with `.html` instead of `.md`. */
function exportedNextTo(uri: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(uri, '..', exportFileName(fileName(uri) || 'document'));
}

/** The text of a document: that of its editor, if open, with the edits not saved. */
async function readSource(uri: vscode.Uri): Promise<string> {
  return (await vscode.workspace.openTextDocument(uri)).getText();
}

/**
 * The paths of the links of a document (its text and that of the version it is compared with, whose deleted blocks are
 * exported too) to other design docs (`type: design_doc`) that exist, which are exported with the default name next to
 * them (`exportedNextTo`) when the document is exported alone.
 */
async function linkedDesignDocs(md: ReturnType<typeof createMarkdown>, uri: vscode.Uri, ...sources: string[]): Promise<Set<string>> {
  const paths = [...new Set(sources.flatMap((source) => markdownLinkPaths(md.parse(source, {}))))];
  const designDocs = await Promise.all(
    paths.map(async (linked) => {
      try {
        return isDesignDocSource(md, new TextDecoder().decode(await vscode.workspace.fs.readFile(resolveDocumentPath(uri, linked))));
      } catch {
        return false;
      }
    }),
  );
  return new Set(paths.filter((_, i) => designDocs[i]));
}

/** The default file to save to: next to the document, with `.html` instead of `.md`. */
function defaultTarget(uri: vscode.Uri): vscode.Uri | undefined {
  if (uri.scheme === 'file') {
    return exportedNextTo(uri);
  }
  const folder = vscode.workspace.workspaceFolders?.[0];
  return folder && vscode.Uri.joinPath(folder.uri, exportFileName(fileName(uri) || 'document'));
}

/**
 * Exports the document to a single HTML file: the diagrams as rendered by the preview (light theme),
 * the images embedded, and a small script for the side-by-side layout and the arrow ⇔ step highlighting.
 * While the preview compares the document with a revision or another file, its differences are exported with it.
 * Leaving out the detailed design (`omitDetails`) also leaves out the differences. The links to other design docs lead
 * to the files they would be exported to by default (next to them), and the other local links to their files.
 */
export async function exportHtml(manager: PreviewManager, extensionUri: vscode.Uri, uri: vscode.Uri, { omitDetails = false } = {}): Promise<void> {
  // The preview it was run from, rather than another one of the same document.
  const active = manager.activePreview();
  const shown = active?.uri.toString() === uri.toString() ? active : undefined;
  const target = await vscode.window.showSaveDialog({
    defaultUri: defaultTarget(uri),
    filters: { HTML: ['html', 'htm'] },
    title: omitDetails ? vscode.l10n.t('Export Design Doc as HTML without Details') : vscode.l10n.t('Export Design Doc as HTML'),
  });
  if (!target) {
    return;
  }

  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Exporting {0}...', fileName(uri)) },
      async () => {
        const settings = readSettings();
        // Another one if it was closed meanwhile, with the differences it showed.
        const preview = shown && !shown.closed ? shown : await manager.readyPreview(uri);
        const comparison = omitDetails ? undefined : (shown ?? preview).comparison;
        const md = createMarkdown();
        const source = await readSource(uri);
        const designDocs = await linkedDesignDocs(md, uri, source, ...(comparison?.source === undefined ? [] : [comparison.source]));
        const links = exportLinks((linked) => {
          const file = resolveDocumentPath(uri, linked);
          return relativeLink(target, designDocs.has(linked) ? exportedNextTo(file) : file);
        });
        const { page } = await exportDocumentPage(md, preview, uri, source, target, settings, await readAssets(extensionUri), {
          comparison,
          omitDetails,
          resolveLink: links.resolveLink,
        });
        await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(links.finish(page)));
      },
    );
  } catch (error) {
    void vscode.window.showErrorMessage(vscode.l10n.t('Could not export the design doc: {0}', error instanceof Error ? error.message : String(error)));
    return;
  }

  const open = vscode.l10n.t('Open in Browser');
  if ((await vscode.window.showInformationMessage(vscode.l10n.t('Exported to {0}.', fileName(target)), open)) === open) {
    await vscode.env.openExternal(target);
  }
}

/**
 * The path of the exported file of a design doc under the folder chosen, from its path in the list (`DesignDoc.path`,
 * with `/`) without the folder `base` it was exported from: the same folders, with `.html` instead of `.md`.
 */
function exportedPath(path: string, base: string): string[] {
  const relative = base !== '' && path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
  const parts = relative.split('/').filter((part) => part !== '' && part !== '.' && part !== '..');
  return [...parts.slice(0, -1), exportFileName(parts.at(-1) ?? 'document')];
}

/** true when the file exists. */
async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/** Replaces a saved page via a temporary file so a write failure leaves the original intact. */
async function replaceExport(target: vscode.Uri, html: string): Promise<void> {
  if (target.scheme === 'file') {
    return replaceLocalExport(target.fsPath, html);
  }
  const id = randomUUID();
  const temporary = vscode.Uri.joinPath(target, '..', `.mddv-export-${id}.html`);
  const backup = vscode.Uri.joinPath(target, '..', `.mddv-export-${id}.backup.html`);
  try {
    await vscode.workspace.fs.writeFile(temporary, new TextEncoder().encode(html));
    const stat = await vscode.workspace.fs.stat(target);
    if (!(stat.type & vscode.FileType.File)) {
      throw vscode.FileSystemError.FileIsADirectory(target);
    }
    if (stat.permissions === vscode.FilePermission.Readonly) {
      throw vscode.FileSystemError.NoPermissions(target);
    }
    // An overwriting rename through the VS Code file service can delete the destination before moving the source.
    await vscode.workspace.fs.rename(target, backup);
    try {
      await vscode.workspace.fs.rename(temporary, target);
    } catch (error) {
      try {
        await vscode.workspace.fs.rename(backup, target);
      } catch {
        throw new Error(vscode.l10n.t('The previous export is saved at {0}. {1}', backup.path, error instanceof Error ? error.message : String(error)));
      }
      throw error;
    }
    await vscode.workspace.fs.delete(backup);
  } finally {
    await Promise.resolve(vscode.workspace.fs.delete(temporary)).catch(() => undefined);
  }
}

/**
 * Exports design docs (those of the "Design Docs" view, or of one of its folders, `base`) to a folder chosen, in the same
 * folders as in the list, with a list of them (`index.html`), as the command line does with `--out-dir` and `--index`.
 * The links of the documents to one another lead to their exported files. Whether to leave out the detailed design is
 * asked first.
 */
export async function exportAllHtml(manager: PreviewManager, extensionUri: vscode.Uri, docs: DesignDoc[], base = ''): Promise<void> {
  if (docs.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('There are no design docs to export.'));
    return;
  }
  const title = vscode.l10n.t('Export Design Docs as HTML');
  const choice = await vscode.window.showQuickPick(
    [
      { label: vscode.l10n.t('Export with the detailed design'), omitDetails: false },
      { label: vscode.l10n.t('Export without the detailed design'), omitDetails: true },
    ],
    { title, placeHolder: vscode.l10n.t('{0} design docs', docs.length) },
  );
  if (!choice) {
    return;
  }
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const [outDir] =
    (await vscode.window.showOpenDialog({
      title,
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: vscode.l10n.t('Export Here'),
      ...(folder ? { defaultUri: folder } : {}),
    })) ?? [];
  if (!outDir) {
    return;
  }

  // Each to its own file, other than the list: compared without case, as a file system may not tell them apart.
  const index = vscode.Uri.joinPath(outDir, 'index.html');
  const targets = docs.map((doc) => vscode.Uri.joinPath(outDir, ...exportedPath(doc.path, base)));
  const seen = new Set([index.toString().toLowerCase()]);
  for (const target of targets) {
    const key = target.toString().toLowerCase();
    if (seen.has(key)) {
      void vscode.window.showErrorMessage(vscode.l10n.t('Two design docs would be exported to the same file: {0}', vscode.workspace.asRelativePath(target)));
      return;
    }
    seen.add(key);
  }
  const existing = (await Promise.all([...targets, index].map(exists))).filter(Boolean).length;
  if (existing > 0) {
    const overwrite = vscode.l10n.t('Overwrite');
    const answer = await vscode.window.showWarningMessage(
      vscode.l10n.t('{0} files in {1} will be overwritten.', existing, fileName(outDir)),
      { modal: true },
      overwrite,
    );
    if (answer !== overwrite) {
      return;
    }
  }

  // The documents linked to, by their exact URI, or another spelling of the same file (case, symbolic link) by its real path.
  const planned = new Map(docs.map((doc, i) => [doc.uri.toString(), targets[i]]));
  const plannedByRealPath = new Map(docs.flatMap((doc, i) => {
    const real = realFile(doc.uri);
    return real === undefined ? [] : [[real, targets[i]] as const];
  }));
  const plannedOutput = (file: vscode.Uri): vscode.Uri | undefined => {
    const exact = planned.get(file.toString());
    if (exact) {
      return exact;
    }
    const real = realFile(file);
    return real === undefined ? undefined : plannedByRealPath.get(real);
  };
  const exported = new Set<vscode.Uri>();
  const forwardLinks: { target: vscode.Uri; docPath: string; updates: ExportLinkUpdate<vscode.Uri>[] }[] = [];
  const entries: IndexEntry[] = [];
  const failed: string[] = [];
  const linkFailures: string[] = [];
  let canceled = false;
  const settings = readSettings();
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (progress, token) => {
      const md = createMarkdown();
      const assets = await readAssets(extensionUri);
      // One webview renders the documents one after another (the HTML it is given has its images and wireframes):
      // that of the preview that has the focus, if any.
      let preview: Preview | undefined;
      // A preview opened for the export is closed after it, unless it was shown meanwhile (`Preview.exportOnly`).
      let opened: Preview | undefined;
      for (const [i, doc] of docs.entries()) {
        if (token.isCancellationRequested) {
          // With the list of those exported so far.
          canceled = true;
          break;
        }
        progress.report({ message: `${i + 1}/${docs.length} ${doc.file}`, increment: 100 / docs.length });
        const target = targets[i];
        if (!preview || preview.closed) {
          const uri = manager.activeUri() ?? doc.uri;
          if (!manager.isShown(uri)) {
            // Before it is ready: also closed when it does not respond.
            opened = manager.show(uri, vscode.ViewColumn.Beside, { exportOnly: true });
          }
          try {
            preview = await manager.readyPreview(uri, { exportOnly: true });
          } catch (error) {
            // Not waited for again for each of the others.
            const message = error instanceof Error ? error.message : String(error);
            failed.push(...docs.slice(i).map((rest) => `${rest.path}: ${message}`));
            break;
          }
        }
        try {
          // A forward link points to its source until the linked document has been saved.
          const links = exportLinks((linked, originalPath) => {
            const file = resolveDocumentPath(doc.uri, linked);
            const output = plannedOutput(file);
            if (output === target || (output && exported.has(output))) {
              return linkFrom(target, output);
            }
            const fallback = relativeLink(target, file) ?? originalPath;
            return output ? { destinations: [{ href: linkFrom(target, output), target: output }], fallback } : fallback;
          });
          // Not opened as a text document, which would have the diagnostics analyze it too.
          const source = await readComparedFile(doc.uri);
          const { page, title: docTitle } = await exportDocumentPage(md, preview, doc.uri, source, target, settings, assets, {
            omitDetails: choice.omitDetails, resolveLink: links.resolveLink,
          });
          const { html, updates } = links.prepare(page);
          await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(html));
          exported.add(target);
          if (updates.length > 0) {
            forwardLinks.push({ target, docPath: doc.path, updates });
          }
          const parts = exportedPath(doc.path, base);
          entries.push({ title: docTitle, meta: doc.meta, href: linkFrom(index, target), folder: parts.slice(0, -1).join('/'), file: doc.file });
        } catch (error) {
          failed.push(`${doc.path}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (opened && !opened.closed && opened.exportOnly) {
        opened.panel.dispose();
      }
      for (const { target, docPath, updates } of forwardLinks) {
        if (hasExportLinkUpdates(updates, exported)) {
          try {
            const page = new TextDecoder().decode(await vscode.workspace.fs.readFile(target));
            const updated = updateExportLinks(page, updates, exported);
            if (updated !== page) {
              await replaceExport(target, updated);
            }
          } catch (error) {
            linkFailures.push(`${docPath}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      // Without the documents that could not be exported, and none when none was.
      if (entries.length > 0) {
        const indexTitle = vscode.l10n.t('Design Docs');
        // Its only headings are the folders of the documents.
        const page = exportPage({
          lang: vscode.env.language,
          title: indexTitle,
          body: indexBody(indexTitle, entries, vscode.l10n.t),
          styles: assets.styles,
          script: assets.script,
          settings: { ...settings, toc: false },
        });
        await vscode.workspace.fs.writeFile(index, new TextEncoder().encode(page));
      }
    });
  } catch (error) {
    void vscode.window.showErrorMessage(vscode.l10n.t('Could not export the design docs: {0}', error instanceof Error ? error.message : String(error)));
    return;
  }

  if (failed.length > 0) {
    void vscode.window.showWarningMessage(vscode.l10n.t('Could not export {0} design docs: {1}', failed.length, failed.join(', ')));
  }
  if (linkFailures.length > 0) {
    void vscode.window.showWarningMessage(vscode.l10n.t('Could not update links in {0} exported design docs: {1}', linkFailures.length, linkFailures.join(', ')));
  }
  if (entries.length === 0) {
    return;
  }
  const open = vscode.l10n.t('Open in Browser');
  const message = canceled
    ? vscode.l10n.t('Canceled after exporting {0} of {1} design docs to {2}.', entries.length, docs.length, fileName(outDir))
    : vscode.l10n.t('Exported {0} design docs to {1}.', entries.length, fileName(outDir));
  if ((await vscode.window.showInformationMessage(message, open)) === open) {
    await vscode.env.openExternal(index);
  }
}
