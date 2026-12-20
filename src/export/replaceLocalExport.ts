import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Replaces an existing export only after the updated page has been saved on the same filesystem. */
export async function replaceLocalExport(target: string, html: string): Promise<void> {
  const file = await realpath(target);
  const { mode } = await stat(file);
  await writeLocalExport(file, html, mode & 0o777);
}

/** Reuses a shared asset with the same content, or publishes a complete file without truncating an existing asset. */
export async function writeSharedAsset(file: string, text: string): Promise<void> {
  let mode: number | undefined;
  try {
    if ((await readFile(file)).equals(Buffer.from(text))) {
      return;
    }
    mode = (await stat(file)).mode & 0o777;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  await mkdir(dirname(file), { recursive: true });
  await writeLocalExport(file, text, mode);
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
    await rename(temporary, file);
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
