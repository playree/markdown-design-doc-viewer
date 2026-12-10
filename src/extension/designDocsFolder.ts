/**
 * The folder the design documents are listed from (`mdDesignDoc.designDocsFolder`), a path from a workspace folder.
 * Without `vscode`, for the tests.
 */

export const MARKDOWN_GLOB = '**/*.{md,markdown}';

/**
 * The folder of the setting as a path from the workspace folder with `/` and no `/` at its ends; `''` for the whole
 * workspace folder, also when the value is not a path inside it (absolute, or with `..`).
 */
export function normalizeDesignDocsFolder(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const path = value.trim().replace(/\\/g, '/');
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) {
    return '';
  }
  const names = path.split('/').filter((name) => name !== '' && name !== '.');
  return names.includes('..') ? '' : names.join('/');
}

/** A glob from the workspace folder. Filter literal names containing glob characters after the search. */
export function designDocsSearchGlob(base: string): string {
  if (base === '' || /[*?[\]{}!]/.test(base)) {
    return MARKDOWN_GLOB;
  }
  return `${base}/${MARKDOWN_GLOB}`;
}

/** A path from the workspace folder as a path from the folder `base` (from `normalizeDesignDocsFolder`), if inside it. */
export function relativeToFolder(path: string, base: string): string | undefined {
  if (base === '') {
    return path;
  }
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : undefined;
}
