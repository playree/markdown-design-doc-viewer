import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replaceLocalExport, writeSharedAsset } from '../src/export/replaceLocalExport';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, writeFile: vi.fn(fs.writeFile), rename: vi.fn(fs.rename) };
});

afterEach(() => {
  // Back to the functions of node:fs/promises, given to vi.fn.
  vi.mocked(rename).mockReset();
  vi.mocked(writeFile).mockReset();
});

const fsError = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: rename`), { code });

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

  it.each(['EPERM', 'EACCES', 'EBUSY'])('tries again when the page is in use (%s)', async (code) => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-replace-'));
    try {
      const page = join(folder, 'a.html');
      writeFileSync(page, 'old');
      vi.mocked(rename).mockRejectedValueOnce(fsError(code));
      await replaceLocalExport(page, 'new');
      expect(readFileSync(page, 'utf8')).toBe('new');
      expect(readdirSync(folder)).toEqual(['a.html']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each([
    ['a page that stays in use, after some attempts', 'EPERM', 7],
    ['another error, at once', 'ENOSPC', 1],
  ])('fails for %s, and keeps the page unchanged', async (_, code, attempts) => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-replace-'));
    try {
      const page = join(folder, 'a.html');
      writeFileSync(page, 'old');
      vi.mocked(rename).mockRejectedValue(fsError(code));
      await expect(replaceLocalExport(page, 'new')).rejects.toThrow(code);
      expect(rename).toHaveBeenCalledTimes(attempts);
      expect(readFileSync(page, 'utf8')).toBe('old');
      expect(readdirSync(folder)).toEqual(['a.html']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('writeSharedAsset', () => {
  it('creates an asset once and reuses it without changing its modification time', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-assets-'));
    try {
      const asset = join(folder, 'assets', 'page.css');
      await Promise.all([writeSharedAsset(join(folder, 'assets'), 'page.css', 'a{}'), writeSharedAsset(join(folder, 'assets'), 'page.css', 'a{}')]);
      expect(readFileSync(asset, 'utf8')).toBe('a{}');
      utimesSync(asset, 1000, 1000);
      const mtime = statSync(asset).mtimeMs;
      await writeSharedAsset(join(folder, 'assets'), 'page.css', 'a{}');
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
      await expect(writeSharedAsset(assets, 'page.js', 'new')).rejects.toThrow('disk full');
      expect(existsSync(asset)).toBe(existing);
      if (existing) {
        expect(readFileSync(asset, 'utf8')).toBe('old');
      }
      expect(readdirSync(assets)).toEqual(existing ? ['page.js'] : []);
      await writeSharedAsset(assets, 'page.js', 'new');
      expect(readFileSync(asset, 'utf8')).toBe('new');
      expect(readdirSync(assets)).toEqual(['page.js']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('replaces a link with the same content with the file itself, leaving what it points to', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-assets-'));
    try {
      const outside = join(folder, 'outside.css');
      writeFileSync(outside, 'a{}');
      const assets = join(folder, 'out', 'assets');
      mkdirSync(assets, { recursive: true });
      symlinkSync(outside, join(assets, 'page.css'));
      await writeSharedAsset(assets, 'page.css', 'a{}');
      expect(lstatSync(join(assets, 'page.css')).isFile()).toBe(true);
      expect(readFileSync(join(assets, 'page.css'), 'utf8')).toBe('a{}');
      expect(lstatSync(outside).isFile()).toBe(true);
      expect(readFileSync(outside, 'utf8')).toBe('a{}');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('does not write through an assets folder that is a link', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mddv-assets-'));
    try {
      const outside = join(folder, 'outside');
      mkdirSync(outside);
      mkdirSync(join(folder, 'out'));
      symlinkSync(outside, join(folder, 'out', 'assets'));
      await expect(writeSharedAsset(join(folder, 'out', 'assets'), 'page.css', 'a{}')).rejects.toThrow('is a link');
      expect(readdirSync(outside)).toEqual([]);
      // Nor through a link to nowhere.
      symlinkSync(join(folder, 'missing'), join(folder, 'out', 'dangling'));
      await expect(writeSharedAsset(join(folder, 'out', 'dangling'), 'page.css', 'a{}')).rejects.toThrow('is a link');
      expect(existsSync(join(folder, 'missing'))).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
