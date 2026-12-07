import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launchChrome } from '../src/cli/headless';

vi.mock('playwright-core', () => ({ chromium: { executablePath: vi.fn(), launch: vi.fn() } }));

describe('launchChrome', () => {
  let cache: string;

  beforeEach(() => {
    cache = mkdtempSync(join(tmpdir(), 'mddv-chromium-'));
    vi.clearAllMocks();
    vi.stubEnv('CHROME_PATH', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(cache, { recursive: true, force: true });
  });

  function browserFile(revision: string, layout: string): string {
    const file = join(cache, revision, ...layout.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '');
    return file;
  }

  it.each([
    ['Linux', 'chrome-linux64/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell'],
    ['Intel Mac', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-headless-shell-mac-x64/chrome-headless-shell'],
    ['Apple Silicon', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-headless-shell-mac-arm64/chrome-headless-shell'],
    ['Windows', 'chrome-win64/chrome.exe', 'chrome-headless-shell-win64/chrome-headless-shell.exe'],
  ])('uses older Chromium revisions on %s', async (_platform, full, shell) => {
    const current = join(cache, 'chromium-1255', ...full.split('/'));
    vi.mocked(chromium.executablePath).mockReturnValue(current);
    const older = browserFile('chromium-1248', full);

    await launchChrome();
    expect(chromium.launch).toHaveBeenLastCalledWith({ executablePath: older });

    const newerShell = browserFile('chromium_headless_shell-1252', shell);
    await launchChrome();
    expect(chromium.launch).toHaveBeenLastCalledWith({ executablePath: newerShell });

    browserFile('chromium-1255', full);
    await launchChrome();
    expect(chromium.launch).toHaveBeenLastCalledWith({ executablePath: current });
  });

  it('keeps recognizing the older Linux cache layout', async () => {
    vi.mocked(chromium.executablePath).mockReturnValue(join(cache, 'chromium-1255', 'chrome-linux64', 'chrome'));
    const older = browserFile('chromium-1230', 'chrome-linux/chrome');

    await launchChrome();
    expect(chromium.launch).toHaveBeenLastCalledWith({ executablePath: older });
  });

  it('finds browsers in symlinked cache entries', async () => {
    vi.mocked(chromium.executablePath).mockReturnValue(join(cache, 'chromium-1255', 'chrome-linux64', 'chrome'));
    browserFile('shared', 'chrome-linux64/chrome');
    symlinkSync(join(cache, 'shared'), join(cache, 'chromium-1248'), 'junction');

    await launchChrome();
    expect(chromium.launch).toHaveBeenLastCalledWith({ executablePath: join(cache, 'chromium-1248', 'chrome-linux64', 'chrome') });
  });
});
