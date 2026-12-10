import { chmod, mkdtemp, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Replaces an existing export only after the updated page has been saved on the same filesystem. */
export async function replaceLocalExport(target: string, html: string): Promise<void> {
  const file = await realpath(target);
  const { mode } = await stat(file);
  const folder = await mkdtemp(join(dirname(file), '.mddv-export-'));
  try {
    const temporary = join(folder, 'page.html');
    await writeFile(temporary, html, { mode: mode & 0o777 });
    // With the permissions of the page replaced, which the umask may have narrowed.
    await chmod(temporary, mode & 0o777);
    await rename(temporary, file);
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
