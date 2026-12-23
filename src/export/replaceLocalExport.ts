import type { Stats } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/** Replaces an existing export only after the updated page has been saved on the same filesystem. */
export async function replaceLocalExport(target: string, html: string): Promise<void> {
  const file = await realpath(target);
  const { mode } = await stat(file);
  await writeLocalExport(file, html, mode & 0o777);
}

/**
 * Writes the shared asset `name` in `folder` (the assets folder of the output), or reuses the file there with the same
 * content, without truncating an existing asset. Never through a link, so that the pages depend only on files of the
 * output: a link as the folder is refused, and a link as the file is replaced with the file itself.
 */
export async function writeSharedAsset(folder: string, name: string, text: string): Promise<void> {
  const entry = await lstatIfAny(folder);
  if (entry?.isSymbolicLink()) {
    throw new Error(`${folder} is a link: the shared assets are written only in the output folder.`);
  }
  if (!entry) {
    await mkdir(folder, { recursive: true });
  }
  const file = join(folder, name);
  const existing = await lstatIfAny(file);
  let mode: number | undefined;
  if (existing?.isFile()) {
    if ((await readFile(file)).equals(Buffer.from(text))) {
      return;
    }
    mode = existing.mode & 0o777;
  }
  await writeLocalExport(file, text, mode);
}

/** The entry of `path` itself (not what a link points to), or undefined when there is none. */
async function lstatIfAny(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/** The waits before each new attempt to rename a file in use, in milliseconds. */
const RENAME_RETRY_DELAYS = [10, 20, 50, 100, 200, 400];

/**
 * Renames `from` to `to`, trying again for a while when a file is in use: on Windows, it fails while another process
 * renames a file to `to` (e.g. another export to the same folder) or has it open.
 */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (const wait of RENAME_RETRY_DELAYS) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        throw error;
      }
      await delay(wait);
    }
  }
  await rename(from, to);
}

/** Publishes a complete file by renaming a temporary file on the same filesystem. */
async function writeLocalExport(file: string, text: string, mode?: number): Promise<void> {
  const folder = await mkdtemp(join(dirname(file), '.mddv-export-'));
  try {
    const temporary = join(folder, 'file');
    await writeFile(temporary, text, { mode });
    if (mode !== undefined) {
      // With the permissions of the page replaced, which the umask may have narrowed.
      await chmod(temporary, mode);
    }
    await renameWithRetry(temporary, file);
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
