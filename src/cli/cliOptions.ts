/**
 * Command line (cli.ts): the arguments of the HTML export, the files to export and where to write them, and the
 * arguments of the capture of a screen as a wireframe (capture.ts).
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { exportFileName, type ExportSettings } from '../export/exportPage';
import type { PendingExportLink } from '../export/exportLinks';
import type { DiagramLook } from '../shared/protocol';
import { DEFAULT_MESSAGE_WRAP_WIDTH, isWrapWidth } from '../diagrams/sequenceWrap';

export const USAGE = `Usage: md-design-doc export <file|folder>... [options]
       md-design-doc capture <url> -o <file.html> [options]
       md-design-doc trace <file|folder>... [--format md|csv|json] [--root <dir>]
       md-design-doc new <file> [--schema <name>] [--config <file>] [--root <dir>]

Exports Markdown design docs to single HTML files, like the "Export Design Doc as HTML" command.
Folders are searched for *.md and *.markdown files (except in node_modules and folders starting with a dot).

Options:
  -o, --out-dir <dir>          Write the HTML files here, in the same folders as the documents under --root.
                               By default, each one is written next to its document.
      --root <dir>             Folder of the images whose path starts with "/", and from which local images are
                               embedded besides the document's folder. Default: the current folder.
      --lang <lang>            Language of the texts added to the document (en, ja). Default: en.
      --diagram-look <look>    Look of the diagrams: neo or classic. Default: neo.
      --split-min-width <px>   Minimum window width for diagrams beside their steps. Default: 1000.
      --full-width             Do not keep the text in a centered column.
      --no-heading-numbers     Do not show the arrow numbers (autonumber) on the linked headings.
      --message-wrap-width <n> Break the labels of the arrows of the sequence diagrams into lines at <n> characters
                               (a full-width one counts as 2). 0: do not break them. Default: 40.
      --no-front-matter        Hide the YAML front matter.
      --no-sticky-table-header Do not keep the header row of long tables at the top.
      --no-table-tree-highlight
                               Do not highlight the parents and children of the row under the pointer in the
                               tables shown as trees.
      --no-toc                 Do not show the table of contents at the right edge of the page.
      --details                Open the ranges of the detailed design (<!-- detail -->), else folded.
      --no-details             Leave the ranges of the detailed design out, with the links to their headings
                               (not with --details, --diff-base or --diff-with).
      --chrome <path>          Chrome or Chromium to render the diagrams with. Default: $CHROME_PATH, a Chromium of
                               the Playwright cache, or the Google Chrome installed on the system.
      --strict                 Fail when a document has a warning (a broken @ref, a misplaced marker, a note
                               label defined twice or not found, table options that cannot be applied, a selector
                               of a wireframe part that matches nothing, or a rule of its .mdddrc.json).
      --config <file>          Check the documents with the rules of this file, instead of the .mdddrc.json found
                               from the folder of each document up to --root.
      --no-config              Do not check the documents with the rules of a .mdddrc.json.
      --diff-base <rev>        Show the changes of each document since the git revision <rev> (a tag, a commit or a
                               branch), as the preview compares a document with a revision. Requires git.
      --diff-with <file>       Show the changes of the document since the Markdown file <file>, as the preview
                               compares a document with another file. Only with one file to export, and not with
                               --diff-base.
      --index                  Also write index.html, a list of the exported documents, in --out-dir.
      --index-title <title>    Title of index.html. Default: "Design Docs" in --lang.
      --index-design-docs      List only the design docs (type: design_doc in their front matter) in index.html.
      --shared-assets          Write the styles and the script of the pages once, in the assets folder of --out-dir,
                               instead of in each HTML file. The pages then need that folder beside them.
  -h, --help                   Show this help.
  -v, --version                Show the version.

Exit status: 0 when all the files were exported, 1 when one failed (or with --strict, had a warning),
2 for a wrong command line.

md-design-doc capture <url> -o <file.html> [options]

Captures a screen of a running web app (e.g. on its development server, or a file: URL) as the HTML file of a
wireframe: the page as rendered, with the styles that apply to it, its images and fonts embedded, and without its
scripts.

Options:
  -o, --out <file.html>        Write the HTML file here (required).
      --width <px>             Width of the window, to write as the width= of the wireframe. Default: 1280.
      --height <px>            Height of the window (of 100vh). Default: 800.
      --color-scheme <scheme>  light or dark. Default: light.
      --storage-state <file>   Cookies and storage to open the page with (a Playwright storage state), e.g. signed in.
      --script <file.mjs>      Playwright script that prepares the page: its default export is called with the page
                               once it is open, and its export setup before it is opened (e.g. to mock the API).
      --fill <selector>=<text> Types the text into the field. The selector ends at the first "=" outside brackets
                               and quotes.
      --click <selector>       Clicks the element.
      --hover <selector>       Moves the pointer over the element.
      --press <key>            Presses the key (e.g. Enter, Escape).
                               --fill, --click, --hover and --press are done in their order, after --script.
      --wait-for <selector>    Waits for the element to be shown before capturing the page.
      --wait <ms>              Waits this long before capturing the page.
      --chrome <path>          Chrome or Chromium to open the page with.

Exit status: 0 when the file was written, 1 when the page could not be captured (e.g. a selector not found),
2 for a wrong command line.

md-design-doc trace <file|folder>... [--format md|csv|json] [--root <dir>]

Collects requirements, open questions, changes and omissions from Markdown files, without Chrome.
Writes the report to stdout and traceability warnings to stderr. The default format is md.
Source ledgers may be read from the document folder or --root (default: the current directory).
Exit status: 0 when the report was written (warnings are allowed), 1 when a file could not be read,
2 for a wrong command line or when no Markdown file was found.

md-design-doc new <file> [--schema <name>] [--config <file>] [--root <dir>]

Writes a new design doc from a schema of the rules of a .mdddrc.json: the front matter keys of its match and those
required (with the value of match, the default, or the first value of enum), the chapters (their template or text),
and a table of each kind with its required columns (or nonEmpty columns when none are required). What the rules do
not give is written with a placeholder, and warned of on stderr. An existing file is not overwritten.

Options:
      --schema <name>          The schema to follow. Required when the rules have more than one.
      --config <file>          The rules to follow, instead of the .mdddrc.json found from the folder of the file up
                               to --root.
      --root <dir>             Where to stop looking for the .mdddrc.json. Default: the current folder.

Exit status: 0 when the file was written (warnings are allowed), 1 when it exists, no rules were found or they have
errors, 2 for a wrong command line (e.g. an unknown schema).`;

/** A mistake in the command line: reported with the usage, exit status 2. */
export class UsageError extends Error {}

export interface ExportOptions {
  /** The files and folders given, as absolute paths. */
  inputs: string[];
  outDir?: string;
  root: string;
  lang: string;
  diagramLook: DiagramLook;
  headingNumbers: boolean;
  messageWrapWidth: number;
  frontMatter: boolean;
  /** Leave the ranges of the detailed design out (`--no-details`). */
  omitDetails: boolean;
  settings: ExportSettings;
  chrome?: string;
  strict: boolean;
  /**
   * The rules config (`.mdddrc.json`) to check the documents with (`--config`), or false not to check them (`--no-config`).
   * By default, that of each document, found from its folder up to `root`.
   */
  config?: string | false;
  /** The git revision whose content each document is compared with (`--diff-base`). */
  diffBase?: string;
  /** The Markdown file the document is compared with (`--diff-with`), as an absolute path. */
  diffWith?: string;
  /** Write a list of the documents (`indexPath`). */
  index: boolean;
  indexTitle?: string;
  /** List only the design documents (`type: design_doc`). */
  indexDesignDocs: boolean;
  /** Write the styles and the script of the pages once, in `sharedAssetsDir`, instead of in each page (`--shared-assets`). */
  sharedAssets: boolean;
}

/** An action on the page before it is captured (`--fill`, `--click`, `--hover`, `--press`). */
export type CaptureAction =
  | { action: 'fill'; selector: string; text: string }
  | { action: 'click' | 'hover'; selector: string }
  | { action: 'press'; key: string };

export interface CaptureOptions {
  url: string;
  /** The HTML file to write, as an absolute path. */
  out: string;
  width: number;
  height: number;
  colorScheme: 'light' | 'dark';
  storageState?: string;
  script?: string;
  actions: CaptureAction[];
  waitFor?: string;
  wait?: number;
  chrome?: string;
}

export interface TraceOptions {
  inputs: string[];
  format: 'md' | 'csv' | 'json';
  root: string;
}

export interface NewOptions {
  /** The file to write, as an absolute path. */
  file: string;
  /** The name of the schema to follow (`--schema`). */
  schema?: string;
  /** The rules config to follow (`--config`), instead of the `.mdddrc.json` found from the folder of `file` up to `root`. */
  config?: string;
  root: string;
}

export type Command =
  | { command: 'help' }
  | { command: 'version' }
  | ({ command: 'export' } & ExportOptions)
  | ({ command: 'capture' } & CaptureOptions)
  | ({ command: 'trace' } & TraceOptions)
  | ({ command: 'new' } & NewOptions);

/** A command name (without a folder) is looked up in PATH. */
const chromePath = (chrome: string | undefined, cwd: string): string | undefined => (chrome === undefined || !/[\\/]/.test(chrome) ? chrome : resolve(cwd, chrome));

/** Parses the arguments after `md-design-doc`, with relative paths resolved from `cwd`. */
export function parseCommandLine(args: string[], cwd: string): Command {
  if (args[0] === 'capture') {
    return parseCapture(args.slice(1), cwd);
  }
  if (args[0] === 'trace') {
    return parseTrace(args.slice(1), cwd);
  }
  if (args[0] === 'new') {
    return parseNew(args.slice(1), cwd);
  }
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        'out-dir': { type: 'string', short: 'o' },
        root: { type: 'string' },
        lang: { type: 'string' },
        'diagram-look': { type: 'string' },
        'split-min-width': { type: 'string' },
        'full-width': { type: 'boolean' },
        'no-heading-numbers': { type: 'boolean' },
        'message-wrap-width': { type: 'string' },
        'no-front-matter': { type: 'boolean' },
        'no-sticky-table-header': { type: 'boolean' },
        'no-table-tree-highlight': { type: 'boolean' },
        'no-toc': { type: 'boolean' },
        details: { type: 'boolean' },
        'no-details': { type: 'boolean' },
        chrome: { type: 'string' },
        strict: { type: 'boolean' },
        config: { type: 'string' },
        'no-config': { type: 'boolean' },
        'diff-base': { type: 'string' },
        'diff-with': { type: 'string' },
        index: { type: 'boolean' },
        'index-title': { type: 'string' },
        'index-design-docs': { type: 'boolean' },
        'shared-assets': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (values.help) {
    return { command: 'help' };
  }
  if (values.version) {
    return { command: 'version' };
  }
  const [command, ...inputs] = positionals;
  if (command === undefined) {
    throw new UsageError('No command given.');
  }
  if (command !== 'export') {
    throw new UsageError(`Unknown command: ${command}`);
  }
  if (inputs.length === 0) {
    throw new UsageError('No file or folder to export.');
  }

  const diagramLook = values['diagram-look'] ?? 'neo';
  if (diagramLook !== 'neo' && diagramLook !== 'classic') {
    throw new UsageError(`--diagram-look must be neo or classic: ${diagramLook}`);
  }
  const splitMinWidth = Number(values['split-min-width'] ?? 1000);
  if (!Number.isFinite(splitMinWidth) || splitMinWidth < 0) {
    throw new UsageError(`--split-min-width must be a number of pixels: ${values['split-min-width']}`);
  }
  const wrapWidth = values['message-wrap-width'];
  const messageWrapWidth = wrapWidth === undefined ? DEFAULT_MESSAGE_WRAP_WIDTH : /^\d+$/.test(wrapWidth) ? Number(wrapWidth) : NaN;
  if (!isWrapWidth(messageWrapWidth)) {
    throw new UsageError(`--message-wrap-width must be a whole number of characters: ${values['message-wrap-width']}`);
  }
  if (values['diff-base'] !== undefined && values['diff-base'].trim() === '') {
    throw new UsageError('--diff-base must be a git revision.');
  }
  if (values['no-details'] && values.details) {
    throw new UsageError('--no-details cannot be used with --details.');
  }
  if (values['no-details'] && values['diff-base'] !== undefined) {
    throw new UsageError('--no-details cannot be used with --diff-base.');
  }
  if (values['diff-with'] !== undefined) {
    if (values['diff-with'].trim() === '') {
      throw new UsageError('--diff-with must be a Markdown file.');
    }
    if (values['diff-base'] !== undefined) {
      throw new UsageError('--diff-with cannot be used with --diff-base.');
    }
    if (values['no-details']) {
      throw new UsageError('--no-details cannot be used with --diff-with.');
    }
    if (inputs.length !== 1) {
      throw new UsageError('--diff-with requires one file to export.');
    }
  }
  if (values.config !== undefined && values['no-config']) {
    throw new UsageError('--config cannot be used with --no-config.');
  }
  if (values.config !== undefined && values.config.trim() === '') {
    throw new UsageError('--config must be a file.');
  }
  if (values.index && values['out-dir'] === undefined) {
    throw new UsageError('--index requires --out-dir.');
  }
  if (values['shared-assets'] && values['out-dir'] === undefined) {
    throw new UsageError('--shared-assets requires --out-dir.');
  }
  if (values['index-title'] !== undefined && !values.index) {
    throw new UsageError('--index-title requires --index.');
  }
  if (values['index-design-docs'] && !values.index) {
    throw new UsageError('--index-design-docs requires --index.');
  }
  return {
    command: 'export',
    inputs: inputs.map((input) => resolve(cwd, input)),
    outDir: values['out-dir'] === undefined ? undefined : resolve(cwd, values['out-dir']),
    root: resolve(cwd, values.root ?? '.'),
    lang: values.lang ?? 'en',
    diagramLook,
    headingNumbers: !values['no-heading-numbers'],
    messageWrapWidth,
    frontMatter: !values['no-front-matter'],
    omitDetails: values['no-details'] ?? false,
    settings: {
      limitContentWidth: !values['full-width'],
      stickyTableHeader: !values['no-sticky-table-header'],
      tableTreeHighlight: !values['no-table-tree-highlight'],
      splitMinWidth,
      toc: !values['no-toc'],
      showDetails: values.details ?? false,
    },
    chrome: chromePath(values.chrome, cwd),
    strict: values.strict ?? false,
    config: values['no-config'] ? false : values.config === undefined ? undefined : resolve(cwd, values.config),
    diffBase: values['diff-base'],
    diffWith: values['diff-with'] === undefined ? undefined : resolve(cwd, values['diff-with']),
    index: values.index ?? false,
    indexTitle: values['index-title'],
    indexDesignDocs: values['index-design-docs'] ?? false,
    sharedAssets: values['shared-assets'] ?? false,
  };
}

function parseTrace(args: string[], cwd: string): Command {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        format: { type: 'string' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (values.help) {
    return { command: 'help' };
  }
  if (values.version) {
    return { command: 'version' };
  }
  if (positionals.length === 0) {
    throw new UsageError('No file or folder to trace.');
  }
  const format = values.format ?? 'md';
  if (format !== 'md' && format !== 'csv' && format !== 'json') {
    throw new UsageError(`--format must be md, csv or json: ${format}`);
  }
  return { command: 'trace', inputs: positionals.map((input) => resolve(cwd, input)), format, root: resolve(cwd, values.root ?? '.') };
}

/** Parses the arguments after `md-design-doc new`. */
function parseNew(args: string[], cwd: string): Command {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        schema: { type: 'string' },
        config: { type: 'string' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (values.help) {
    return { command: 'help' };
  }
  if (values.version) {
    return { command: 'version' };
  }
  if (positionals.length !== 1) {
    throw new UsageError(positionals.length === 0 ? 'No file to write.' : 'Give one file to write.');
  }
  if (values.schema !== undefined && values.schema.trim() === '') {
    throw new UsageError('--schema must be the name of a schema.');
  }
  if (values.config !== undefined && values.config.trim() === '') {
    throw new UsageError('--config must be a file.');
  }
  return {
    command: 'new',
    file: resolve(cwd, positionals[0]),
    schema: values.schema,
    config: values.config === undefined ? undefined : resolve(cwd, values.config),
    root: resolve(cwd, values.root ?? '.'),
  };
}

/**
 * The selector and the text of `--fill <selector>=<text>`: split at the first `=` outside brackets, parentheses and
 * quotes, so that the selector may have attributes (`input[name=email]=a@example.com`). undefined without one.
 */
export function splitFill(value: string): { selector: string; text: string } | undefined {
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      if (c === '\\') {
        i++;
      } else if (c === quote) {
        quote = undefined;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '[' || c === '(') {
      depth++;
    } else if (c === ']' || c === ')') {
      depth = Math.max(0, depth - 1);
    } else if (c === '=' && depth === 0 && i > 0) {
      return { selector: value.slice(0, i), text: value.slice(i + 1) };
    }
  }
  return undefined;
}

/** A number of pixels (or milliseconds) of the option `name`, at least `min`. */
function positiveNumber(name: string, value: string | undefined, fallback: number, min = 1): number {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(number) || number < min) {
    throw new UsageError(`--${name} must be a whole number of ${name === 'wait' ? 'milliseconds' : 'pixels'}: ${value}`);
  }
  return number;
}

/** Parses the arguments after `md-design-doc capture`. */
function parseCapture(args: string[], cwd: string): Command {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      tokens: true,
      options: {
        out: { type: 'string', short: 'o' },
        width: { type: 'string' },
        height: { type: 'string' },
        'color-scheme': { type: 'string' },
        'storage-state': { type: 'string' },
        script: { type: 'string' },
        fill: { type: 'string', multiple: true },
        click: { type: 'string', multiple: true },
        hover: { type: 'string', multiple: true },
        press: { type: 'string', multiple: true },
        'wait-for': { type: 'string' },
        wait: { type: 'string' },
        chrome: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals, tokens } = parsed;
  if (values.help) {
    return { command: 'help' };
  }
  if (values.version) {
    return { command: 'version' };
  }
  if (positionals.length !== 1) {
    throw new UsageError(positionals.length === 0 ? 'No URL to capture.' : 'Give one URL to capture.');
  }
  const [url] = positionals;
  if (!/^(?:https?|file):/i.test(url)) {
    throw new UsageError(`The URL must start with http:, https: or file: ${url}`);
  }
  if (values.out === undefined) {
    throw new UsageError('--out is required.');
  }
  const colorScheme = values['color-scheme'] ?? 'light';
  if (colorScheme !== 'light' && colorScheme !== 'dark') {
    throw new UsageError(`--color-scheme must be light or dark: ${colorScheme}`);
  }
  // In the order written.
  const actions: CaptureAction[] = [];
  for (const token of tokens) {
    if (token.kind !== 'option' || token.value === undefined) {
      continue;
    }
    if (token.name === 'fill') {
      const fill = splitFill(token.value);
      if (!fill) {
        throw new UsageError(`--fill must be <selector>=<text>: ${token.value}`);
      }
      actions.push({ action: 'fill', ...fill });
    } else if (token.name === 'click' || token.name === 'hover') {
      actions.push({ action: token.name, selector: token.value });
    } else if (token.name === 'press') {
      actions.push({ action: 'press', key: token.value });
    }
  }
  return {
    command: 'capture',
    url,
    out: resolve(cwd, values.out),
    width: positiveNumber('width', values.width, 1280),
    height: positiveNumber('height', values.height, 800),
    colorScheme,
    storageState: values['storage-state'] === undefined ? undefined : resolve(cwd, values['storage-state']),
    script: values.script === undefined ? undefined : resolve(cwd, values.script),
    actions,
    waitFor: values['wait-for'],
    wait: values.wait === undefined ? undefined : positiveNumber('wait', values.wait, 0, 0),
    chrome: chromePath(values.chrome, cwd),
  };
}

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);

function isMarkdown(path: string): boolean {
  return MARKDOWN_EXTENSIONS.has(extname(path).toLowerCase());
}

/**
 * The Markdown files of `folder` and its subfolders, except node_modules and the folders starting with a dot.
 * Symbolic links are followed, each folder searched once (`visited`: their real paths).
 */
function markdownFiles(folder: string, visited = new Set<string>()): string[] {
  const real = realpathSync(folder);
  if (visited.has(real)) {
    return [];
  }
  visited.add(real);
  const files: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(folder, entry.name);
    let stats: { isDirectory(): boolean; isFile(): boolean } = entry;
    if (entry.isSymbolicLink()) {
      try {
        stats = statSync(path);
      } catch {
        // A broken link.
        continue;
      }
    }
    if (stats.isDirectory()) {
      if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
        files.push(...markdownFiles(path, visited));
      }
    } else if (stats.isFile() && isMarkdown(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

/**
 * The documents to export: the files given (whatever their extension), and the Markdown files in the folders given.
 * Each one once, in the order given.
 */
export function collectDocuments(inputs: string[]): string[] {
  const documents = new Set<string>();
  for (const input of inputs) {
    let stats;
    try {
      stats = statSync(input);
    } catch {
      throw new UsageError(`No such file or folder: ${input}`);
    }
    for (const file of stats.isDirectory() ? markdownFiles(input) : [input]) {
      documents.add(file);
    }
  }
  return [...documents];
}

/**
 * The content of the file of `--diff-with` (without a BOM, like the document), checking that `documents` (from
 * `collectDocuments`) is the one file given in `inputs`, not a folder.
 */
export function readDiffWith(file: string, inputs: string[], documents: string[]): string {
  if (inputs.length !== 1 || documents.length !== 1 || documents[0] !== inputs[0]) {
    throw new UsageError('--diff-with requires one file to export.');
  }
  let stats;
  try {
    stats = statSync(file);
  } catch {
    throw new UsageError(`No such file: ${file}`);
  }
  if (stats.isDirectory()) {
    throw new UsageError(`--diff-with must be a Markdown file, not a folder: ${file}`);
  }
  if (realpathSync(file) === realpathSync(documents[0])) {
    throw new UsageError(`--diff-with must be another file than the one exported: ${file}`);
  }
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

/** A link to a local file from a directory, relative when both are on the same drive. */
export function fileHref(from: string, file: string): string {
  const rel = relative(from, file);
  return isAbsolute(rel) ? pathToFileURL(file).href : rel.split(sep).map(encodeURIComponent).join('/') || './';
}

/** true when `path` is `folder` or in it. */
export function isInFolder(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Where the document is exported: next to it, or with `outDir` in the same folders as under `root`
 * (directly in `outDir` for a document outside `root`).
 */
export function outputPath(document: string, outDir: string | undefined, root: string): string {
  const name = exportFileName(basename(document));
  if (outDir === undefined) {
    return join(dirname(document), name);
  }
  return isInFolder(document, root) ? join(outDir, dirname(relative(root, document)), name) : join(outDir, name);
}

/** The list of the documents written with `--index`. */
export function indexPath(outDir: string): string {
  return join(outDir, 'index.html');
}

/** The folder of `--out-dir` the styles and the script of the pages are written in with `--shared-assets`. */
export function sharedAssetsDir(outDir: string): string {
  return join(outDir, 'assets');
}

/**
 * The local links of a document from its output folder. A link to another document in the batch includes both its
 * planned output and the source to use if it is not saved. A leading `/` is relative to `root`, as for images.
 */
export function linkResolver(documents: string[], targets: string[], root: string):
  (document: string, target: string) => (path: string) => string | PendingExportLink<string> {
  // By the exact path; another spelling of the same file (case, symbolic link) is found by its real path.
  const exported = new Map<string, { output: string; real: string | undefined }>();
  const byRealPath = new Map<string, string[]>();
  for (const [i, document] of documents.entries()) {
    const real = realLinkPath(document);
    const output = targets[i];
    exported.set(resolve(document), { output, real });
    if (real !== undefined) {
      const outputs = byRealPath.get(real);
      if (outputs) {
        outputs.push(output);
      } else {
        byRealPath.set(real, [output]);
      }
    }
  }
  return (document, target) => (path) => {
    const file = path.startsWith('/') ? join(resolve(root), path) : resolve(dirname(document), path);
    const exact = exported.get(file);
    const real = exact ? exact.real : realLinkPath(file);
    const aliases = real === undefined ? [] : byRealPath.get(real) ?? [];
    const outputs = exact ? [exact.output, ...aliases.filter((output) => output !== exact.output)] : aliases;
    const fallback = fileHref(dirname(target), file);
    return outputs.length === 0 ? fallback : {
      destinations: outputs.map((output) => ({ target: output, href: fileHref(dirname(target), output) })),
      fallback,
    };
  };
}

function realLinkPath(file: string): string | undefined {
  try {
    return realpathSync.native(file);
  } catch {
    return undefined;
  }
}
