/**
 * The folders the `.mdddrc.json` of a document is looked for in (by VS Code and the command line, with Node's paths):
 * from the folder of the document up to its root (the workspace folder, `--root`), the nearest first. The desktop app
 * looks up to the root of the file system in Rust (`read_rules_config`), and the embeddable viewer is given its config.
 */
import nodePath from 'node:path';

type PathApi = Pick<typeof nodePath, 'dirname' | 'relative' | 'isAbsolute' | 'sep'>;

/** Whether `path` is `folder` or inside it. */
export function isInside(path: string, folder: string, api: PathApi = nodePath): boolean {
  const rel = api.relative(folder, path);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${api.sep}`) && !api.isAbsolute(rel));
}

/**
 * The folders from `folder` up to `root`, or `folder` alone when it is not inside `root` (or without one). Both are
 * to be real paths (symbolic links resolved), so that the boundary is that of the files.
 */
export function configSearchFolders(folder: string, root: string | undefined, api: PathApi = nodePath): string[] {
  if (root === undefined || !isInside(folder, root, api)) {
    return [folder];
  }
  const folders: string[] = [];
  for (let current = folder; ; current = api.dirname(current)) {
    folders.push(current);
    if (api.relative(root, current) === '' || api.dirname(current) === current) {
      return folders;
    }
  }
}

/**
 * The folders of a document of VS Code: none for an untitled one (it has no folder), else from its folder up to its
 * workspace folder (`root`, undefined outside the workspace), with real paths for the local files.
 */
export function documentConfigFolders(scheme: string, folder: string, root: string | undefined, api: PathApi = nodePath): string[] {
  return scheme === 'untitled' ? [] : configSearchFolders(folder, root, api);
}
