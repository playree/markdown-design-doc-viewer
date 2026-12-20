import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { replaceLocalExport, writeSharedAsset } from '../src/export/replaceLocalExport';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, writeFile: vi.fn(fs.writeFile) };
});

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

describe('writeSharedAsset', () => {
  it('creates an asset once and reuses it without changing its modification time', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-assets-'));
    try {
      const asset = join(folder, 'assets', 'page.css');
      await Promise.all([writeSharedAsset(asset, 'a{}'), writeSharedAsset(asset, 'a{}')]);
      expect(readFileSync(asset, 'utf8')).toBe('a{}');
      utimesSync(asset, 1000, 1000);
      const mtime = statSync(asset).mtimeMs;
      await writeSharedAsset(asset, 'a{}');
      expect(statSync(asset).mtimeMs).toBe(mtime);
      expect(readdirSync(join(folder, 'assets'))).toEqual(['page.css']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each([false, true])('keeps the asset unchanged after a failed write and permits retry (existing: %s)', async (existing) => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-assets-'));
    try {
      const assets = join(folder, 'assets');
      mkdirSync(assets);
      const asset = join(assets, 'page.js');
      if (existing) {
        writeFileSync(asset, 'old');
      }
      vi.mocked(writeFile).mockImplementationOnce(async (file) => {
        writeFileSync(file as string, 'partial');
        throw new Error('disk full');
      });
      await expect(writeSharedAsset(asset, 'new')).rejects.toThrow('disk full');
      expect(existsSync(asset)).toBe(existing);
      if (existing) {
        expect(readFileSync(asset, 'utf8')).toBe('old');
      }
      expect(readdirSync(assets)).toEqual(existing ? ['page.js'] : []);
      await writeSharedAsset(asset, 'new');
      expect(readFileSync(asset, 'utf8')).toBe('new');
      expect(readdirSync(assets)).toEqual(['page.js']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
