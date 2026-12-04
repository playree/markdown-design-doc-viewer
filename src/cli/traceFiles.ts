import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { traceSourceExtension, parseTraceSource, type TraceSourceFiles } from '../markdown/traceSources';
import { isInFolder } from './cliOptions';

/** Reads only ledgers within the document folder or the CLI root, including after following symlinks. */
export function readTraceFiles(
  paths: string[], document: string, root: string, cache = new Map<string, ReturnType<typeof parseTraceSource>>(),
): TraceSourceFiles {
  if (paths.length === 0) {
    return new Map();
  }
  const folders = [dirname(document), root].flatMap((folder) => {
    try {
      return [realpathSync(folder)];
    } catch {
      return [];
    }
  });
  return new Map(paths.map((path) => {
    try {
      const real = realpathSync(resolve(dirname(document), path));
      if (traceSourceExtension(real) === traceSourceExtension(path) && folders.some((folder) => isInFolder(real, folder))) {
        if (!cache.has(real) && statSync(real).isFile()) {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(real));
          cache.set(real, parseTraceSource(path, text, real));
        }
        return [path, cache.get(real)];
      }
    } catch {
      // A file that cannot be resolved, read or decoded is reported on the document.
    }
    return [path, undefined];
  }));
}
