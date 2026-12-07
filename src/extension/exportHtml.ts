import * as path from 'node:path';
import * as vscode from 'vscode';
import { detailsTitles, documentTitle, exportDiff, exportFileName, exportPage, imagePath, imageType, renderDiffForExport, renderForExport, stripSourceMap } from '../export/exportPage';
import { embeddableFile, readTraceSources, readWireframes, realEmbeddableFolders, resolveDocumentPath } from './documentFiles';
import { readSettings, type Comparison, type PreviewManager, type Settings } from './previewPanel';
import { WEBVIEW_TITLES, type DiffView } from '../shared/protocol';
import { createMarkdown } from '../markdown/render';

/** A link to `image` from the exported file: relative to it when possible, so that it works next to it. */
function linkFrom(target: vscode.Uri, image: vscode.Uri): string {
  if (image.scheme !== target.scheme || image.authority !== target.authority) {
    return image.toString();
  }
  return path.posix.relative(path.posix.dirname(target.path), image.path).split('/').map(encodeURIComponent).join('/');
}

/**
 * Renders the document for the exported file, with its local images embedded as data URIs and its differences, if any.
 */
async function renderWithImages(
  md: ReturnType<typeof createMarkdown>,
  source: string,
  uri: vscode.Uri,
  target: vscode.Uri,
  settings: Settings,
  comparison: Comparison | undefined,
  omitDetails: boolean,
): Promise<{ html: string; title: string; diff?: DiffView }> {
  const before = comparison?.source;
  const sources = comparison?.file && before !== undefined ? [source, before] : [source];
  const folders = await realEmbeddableFolders(uri);
  const [{ files: wireframes }, traceSources] = await Promise.all([readWireframes(md, uri, ...sources), readTraceSources(md, uri, source)]);
  const env = { t: vscode.l10n.t, frontMatter: settings.frontMatter, headingNumbers: settings.headingNumbers, messageWrapWidth: settings.messageWrapWidth, wireframes, traceSources };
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
    return renderForExport(md, source, { ...env, omitDetails }, resolveImage);
  }
  const { html, old, stats } = await renderDiffForExport(md, before, source, env, resolveImage);
  return { html, title: documentTitle(md, source, ''), diff: { label: comparison.exportLabel, old, stats } };
}

async function readDist(extensionUri: vscode.Uri, name: string): Promise<string> {
  return stripSourceMap(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(extensionUri, 'dist', name))));
}

/** The default file to save to: next to the document, with `.html` instead of `.md`. */
function defaultTarget(uri: vscode.Uri): vscode.Uri | undefined {
  const name = exportFileName(uri.path.split('/').pop() ?? 'document');
  if (uri.scheme === 'file') {
    return vscode.Uri.joinPath(uri, '..', name);
  }
  const folder = vscode.workspace.workspaceFolders?.[0];
  return folder && vscode.Uri.joinPath(folder.uri, name);
}

/**
 * Exports the document to a single HTML file: the diagrams as rendered by the preview (light theme),
 * the images embedded, and a small script for the side-by-side layout and the arrow ⇔ step highlighting.
 * While the preview compares the document with a revision or another file, its differences are exported with it.
 * Leaving out the detailed design (`omitDetails`) also leaves out the differences.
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
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Exporting {0}...', uri.path.split('/').pop() ?? '') },
      async () => {
        const md = createMarkdown();
        const settings = readSettings();
        const source = (await vscode.workspace.openTextDocument(uri)).getText();
        // Another one if it was closed meanwhile, with the differences it showed.
        const preview = shown && !shown.closed ? shown : await manager.readyPreview(uri);
        const comparison = omitDetails ? undefined : (shown ?? preview).comparison;
        const { html, title, diff } = await renderWithImages(md, source, uri, target, settings, comparison, omitDetails);
        const [body, style, exportStyle, script] = await Promise.all([
          preview.renderForExport(html, settings.diagramLook, diff),
          readDist(extensionUri, 'webview.css'),
          readDist(extensionUri, 'export.css'),
          readDist(extensionUri, 'export.js'),
        ]);
        const page = exportPage({
          lang: vscode.env.language,
          title: title || (uri.path.split('/').pop() ?? ''),
          body,
          styles: [style, exportStyle],
          script,
          settings,
          tocTitle: vscode.l10n.t(WEBVIEW_TITLES['toc-title']),
          splitterTitle: vscode.l10n.t(WEBVIEW_TITLES['splitter-title']),
          detailsTitles: detailsTitles(vscode.l10n.t),
          ...(diff ? { diff: exportDiff(diff, vscode.l10n.t) } : {}),
        });
        await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(page));
      },
    );
  } catch (error) {
    void vscode.window.showErrorMessage(vscode.l10n.t('Could not export the design doc: {0}', error instanceof Error ? error.message : String(error)));
    return;
  }

  const open = vscode.l10n.t('Open in Browser');
  if ((await vscode.window.showInformationMessage(vscode.l10n.t('Exported to {0}.', target.path.split('/').pop() ?? ''), open)) === open) {
    await vscode.env.openExternal(target);
  }
}
