import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { replaceLocalExport } from '../src/export/replaceLocalExport';

describe('replaceLocalExport', () => {
  it.skipIf(process.platform === 'win32')('keeps the permissions of the page replaced, whatever the umask', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-replace-'));
    const umask = process.umask(0o077);
    try {
      const page = join(folder, 'a.html');
      writeFileSync(page, 'old');
      chmodSync(page, 0o644);
      await replaceLocalExport(page, 'new');
      expect(readFileSync(page, 'utf8')).toBe('new');
      expect(statSync(page).mode & 0o777).toBe(0o644);
    } finally {
      process.umask(umask);
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
