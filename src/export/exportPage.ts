/**
 * The parts of an HTML export that do not depend on VS Code, shared by the export command (exportHtml.ts)
 * and the command line (cli.ts).
 */
import type { MarkdownIt, Token } from 'markdown-it';
import { renderDiff, type DiffRender, type DiffStats } from '../diff/diffRender';
import type { Translate } from '../shared/l10n';
import { headingText } from '../markdown/linker';
import { frontMatterValue, parseFrontMatter, type FrontMatterEntry } from '../markdown/markdownExtras';
import { WEBVIEW_TITLES, type DiffView } from '../shared/protocol';
import { escapeHtml, renderTokenContent, type ParsedDocument, type RenderChecks, type RenderEnv } from '../markdown/render';
import { wireframeOf } from '../markdown/wireframe';
import { safeDecode, SCHEME_RE } from '../shared/documentLinks';

export { safeDecode, SCHEME_RE };

export const IMAGE_TYPES: Record<string, string> = {
  apng: 'image/apng',
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

/** MIME type of an image embedded as a data URI, from the extension of its path; undefined for other files. */
export function imageType(path: string): string | undefined {
  return IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? ''];
}


/** true for a URL that is not a path relative to the document (`https:`, `data:`, `//host`, `#id`). */
export const isExternalUrl = (src: string): boolean => SCHEME_RE.test(src) || src.startsWith('//') || src.startsWith('#');

/** The path of a local image `src`, without its query and fragment and with its escapes decoded. */
export function imagePath(src: string): string {
  const [path] = src.split(/[?#]/, 1);
  return safeDecode(path);
}

/** The entries of the YAML front matter at the top of the parsed document. */
export function frontMatterEntries(tokens: Token[]): FrontMatterEntry[] {
  return tokens[0]?.type === 'front_matter' ? parseFrontMatter(tokens[0].content) : [];
}

/** `documentTitle` of the parsed document. */
export function titleOf(tokens: Token[], fallback: string, omitted?: ReadonlySet<number>): string {
  const title = frontMatterValue(frontMatterEntries(tokens), 'title')?.trim();
  if (title) {
    return title;
  }
  const h1 = tokens.findIndex((t, i) => t.type === 'heading_open' && t.tag === 'h1' && !omitted?.has(i));
  return (h1 >= 0 && headingText(tokens[h1 + 1]).trim()) || fallback;
}

/** Title of the exported page: the `title` of the front matter, the first h1, or `fallback` (the file name). */
export function documentTitle(md: MarkdownIt, source: string, fallback: string): string {
  return titleOf(md.parse(source, {}), fallback);
}

/** The file name of the exported file: `.html` instead of `.md`. */
export function exportFileName(name: string): string {
  return `${name.replace(/\.(md|markdown)$/i, '')}.html`;
}

/** Stands for a local image in the rendered HTML until it is resolved. */
const RESOURCE_PLACEHOLDER = 'seqnotes-export-resource:';
const PLACEHOLDER_RE = new RegExp(`${RESOURCE_PLACEHOLDER}(\\d+)`, 'g');

/** The local images of the HTML rendered with `resolveResource`, resolved by `resolveImage` (see `renderForExport`). */
async function withImages<T>(
  render: (resolveResource: (src: string) => string) => T,
  resolveImage: (src: string) => Promise<string>,
): Promise<{ result: T; resolve: (html: string) => string }> {
  const images: string[] = [];
  // Synchronous, so the images are only collected here and resolved below.
  const result = render((src) => {
    if (isExternalUrl(src)) {
      return src;
    }
    images.push(src);
    return `${RESOURCE_PLACEHOLDER}${images.length - 1}`;
  });
  const resolved = await Promise.all(
    images.map(async (src) => {
      const url = await resolveImage(src);
      const suffix = /[?#].*$/s.exec(src)?.[0] ?? '';
      return url.startsWith('data:') ? url : url + suffix;
    }),
  );
  return { result, resolve: (html) => html.replace(PLACEHOLDER_RE, (_, i: string) => escapeHtml(resolved[Number(i)])) };
}

/**
 * Parses a document to be rendered by `renderForExport` with `env` (the same options, `omitDetails` among them), e.g. to
 * read the files it uses from its tokens and attach them (`attachWireframes`, `attachTraceSources`) before.
 */
export function parseForExport(md: MarkdownIt, source: string, env: Omit<RenderEnv, 'forExport' | 'resolveResource'>): ParsedDocument {
  const exportEnv: RenderEnv = { ...env, forExport: true };
  return { tokens: md.parse(source, exportEnv), env: exportEnv };
}

/**
 * Renders the document (or the one `parseForExport` parsed with the same `env`) and finds its title among the tokens kept. The local images (not `isExternalUrl`) are given to
 * `resolveImage`, which returns their data URI or a link to them. A link keeps the query and fragment of `src`
 * (such as `icons.svg#save`). The CLI can also request the omitted wireframes with part selectors for validation, and
 * give what it found in the tokens parsed (`checks`, `renderTokenContent`), which are not found again.
 */
export async function renderForExport(
  md: MarkdownIt,
  source: string | ParsedDocument,
  env: Omit<RenderEnv, 'forExport' | 'resolveResource'>,
  resolveImage: (src: string) => Promise<string>,
  { checkOmittedWireframes = false, checks }: { checkOmittedWireframes?: boolean; checks?: RenderChecks } = {},
): Promise<{ html: string; title: string; omittedWireframes: string }> {
  const { result, resolve } = await withImages((resolveResource) => {
    // With what the parse added to its env (the footnotes, the reference definitions).
    const exportEnv: RenderEnv = { ...(typeof source === 'string' ? {} : source.env), ...env, forExport: true, resolveResource };
    const tokens = typeof source === 'string' ? md.parse(source, exportEnv) : source.tokens;
    const { html, omitted } = renderTokenContent(md, tokens, exportEnv, checks);
    const title = titleOf(tokens, '', omitted);
    const wireframes = checkOmittedWireframes && omitted?.size
      ? tokens.filter((token, i) => {
          if (!omitted.has(i)) {
            return false;
          }
          const wireframe = wireframeOf(token);
          return wireframe?.file && wireframe.options.items?.length;
        })
      : [];
    return { html, title, omittedWireframes: md.renderer.render(wireframes, md.options, exportEnv) };
  }, resolveImage);
  return { ...result, html: resolve(result.html), omittedWireframes: resolve(result.omittedWireframes) };
}

/**
 * Renders the document with its differences from a revision (`renderDiff`) for an exported file, like
 * `renderForExport`: the images of the revision's blocks are resolved from the document's folder too.
 */
export async function renderDiffForExport(
  md: MarkdownIt,
  beforeSource: string,
  afterSource: string,
  env: Omit<RenderEnv, 'forExport' | 'resolveResource' | 'omitDetails'>,
  resolveImage: (src: string) => Promise<string>,
): Promise<DiffRender> {
  const { result, resolve } = await withImages(
    (resolveResource) => renderDiff(md, beforeSource, afterSource, { ...env, forExport: true, resolveResource }),
    resolveImage,
  );
  return { html: resolve(result.html), old: result.old.map(resolve), stats: result.stats };
}

/** Removes the source map comment of a development build, as source maps are not exported. */
export function stripSourceMap(text: string): string {
  return text.replace(/\n?(?:\/\/# sourceMappingURL=.*|\/\*# sourceMappingURL=.*\*\/)\s*$/, '');
}

/** The settings that apply to an exported page. */
export interface ExportSettings {
  limitContentWidth: boolean;
  stickyTableHeader: boolean;
  tableTreeHighlight: boolean;
  /** Opens the ranges of the detailed design (`<!-- detail -->`) when the page is opened, else folded. */
  showDetails?: boolean;
  splitMinWidth: number;
  /** The table of contents at the right edge of the page (webview/toc.ts). */
  toc: boolean;
}

/** The styles and the script of an exported page, inlined in it. */
interface InlineAssets {
  /** dist/webview.css and dist/export.css. */
  styles: string[];
  /** dist/export.js. */
  script: string;
  assets?: undefined;
}

/** The styles and the script of an exported page, in files written once for all the pages (`sharedAssets`). */
interface LinkedAssets {
  /** The URLs of the files from the page. */
  assets: { css: string; js: string };
  styles?: undefined;
  script?: undefined;
}

/** The styles and the script of an exported page. */
export type ExportAssets = InlineAssets | LinkedAssets;

export type ExportPage = ExportAssets & {
  /** `lang` of the page. */
  lang: string;
  title: string;
  /** The body rendered by the webview (`exportBody` in webview/main.ts). */
  body: string;
  settings: ExportSettings;
  /** The title of the table of contents, in the language of the page (`WEBVIEW_TITLES['toc-title']`), with `settings.toc`. */
  tocTitle?: string;
  /** The title of the boundary of the diagrams beside their steps, in the language of the page (`WEBVIEW_TITLES['splitter-title']`). */
  splitterTitle?: string;
  /** The differences from a revision rendered in the body (`renderDiffForExport`), shown with a bar (webview/export.ts). */
  diff?: ExportDiff;
  /** The texts of the buttons of the document, by their attribute name (`controlTitles`). */
  controlTitles?: Record<string, string>;
};

/** A file of the styles or the script of exported pages: its name, which changes with its content, and its content. */
export interface SharedAsset {
  name: string;
  text: string;
}

/**
 * The styles and the script of exported pages as files to write once, which the pages refer to (`assets` of
 * `exportPage`): their names have `hash` (a hex digest) of their content, so that pages of another version do not take
 * those of this one.
 */
export function sharedAssets(styles: string[], script: string, hash: (text: string) => string): { css: SharedAsset; js: SharedAsset } {
  const asset = (text: string, extension: string): SharedAsset => ({ name: `md-design-doc.${hash(text).slice(0, 12)}.${extension}`, text });
  return { css: asset(styles.join('\n'), 'css'), js: asset(script, 'js') };
}

/** The differences of an exported page: what it is compared with, the number of blocks changed, and the bar's texts. */
export interface ExportDiff {
  label: string;
  stats: DiffStats;
  /** The texts of the bar, by their attribute name. */
  titles: Record<string, string>;
}

/** The texts of the bar of the differences in an exported page (webview/diffBar.ts), in `WEBVIEW_TITLES`. */
const DIFF_TITLES = ['diff-added', 'diff-changed', 'diff-deleted', 'diff-no-changes', 'diff-previous-title', 'diff-next-title', 'diff-hide-title', 'diff-show-title'];

/** The differences of an exported page, from those the webview renders, with the texts of the bar in the language of `t`. */
export function exportDiff({ label, stats }: DiffView, t: Translate): ExportDiff {
  return { label, stats, titles: Object.fromEntries(DIFF_TITLES.map((name) => [`data-seqnotes-${name}`, t(WEBVIEW_TITLES[name])])) };
}

/**
 * The texts of the buttons of an exported page (webview/export.ts), in the language of `t`: that opens and folds the
 * ranges of the detailed design, and those of the code blocks.
 */
export function controlTitles(t: Translate): Record<string, string> {
  return Object.fromEntries(['details-show-title', 'details-hide-title', 'copy-code-title', 'copy-code-done-title', 'code-line-numbers-title', 'code-whitespace-title'].map((name) => [`data-seqnotes-${name}`, t(WEBVIEW_TITLES[name])]));
}

/** The exported HTML file: a single page with its styles and script inlined, or with `assets`, referring to their files. */
export function exportPage({ lang, title, body, styles, script, assets, settings, tocTitle, splitterTitle, diff, controlTitles: controls }: ExportPage): string {
  const classes = [
    'seqnotes-viewer',
    'seqnotes-export',
    ...(settings.limitContentWidth ? ['seqnotes-limit-width'] : []),
    ...(settings.stickyTableHeader ? ['seqnotes-sticky-table-header'] : []),
    ...(settings.tableTreeHighlight ? ['seqnotes-table-tree-highlight'] : []),
  ];
  const splitMinWidth = Number.isFinite(Number(settings.splitMinWidth)) ? Number(settings.splitMinWidth) : 1000;
  const tocAttrs = settings.toc ? ` data-seqnotes-toc data-seqnotes-toc-title="${escapeHtml(tocTitle ?? '')}"` : '';
  const splitterAttrs = splitterTitle ? ` data-seqnotes-splitter-title="${escapeHtml(splitterTitle)}"` : '';
  const controlAttrs = Object.entries({ ...controls, ...(settings.showDetails ? { 'data-seqnotes-show-details': '' } : {}) })
    .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
    .join('');
  const diffAttrs = diff
    ? Object.entries({
        'data-seqnotes-diff-label': diff.label,
        'data-seqnotes-diff-stats': `${diff.stats.added},${diff.stats.changed},${diff.stats.deleted}`,
        ...diff.titles,
      })
        .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
        .join('')
    : '';
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
${assets ? `<link rel="stylesheet" href="${escapeHtml(assets.css)}">` : `<style>
${styles.join('\n').replace(/<\/style/gi, '<\\/style')}
</style>`}
</head>
<body data-seqnotes-theme="light" class="${classes.join(' ')}" data-seqnotes-split-min-width="${splitMinWidth}"${splitterAttrs}${tocAttrs}${controlAttrs}${diffAttrs}>
<div id="seqnotes-root" class="seqnotes-viewer-root">${body}</div>
${assets ? `<script src="${escapeHtml(assets.js)}"></script>` : `<script>
${script.replace(/<\/script/gi, '<\\/script')}
</script>`}
</body>
</html>
`;
}
