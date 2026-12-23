import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasPlaceholderIdentity, msixManifest, msixVersion, PLACEHOLDER_IDENTITY } from '../scripts/msix-manifest.mjs';

const TAURI = new URL('../desktop/src-tauri/', import.meta.url);
const template = readFileSync(new URL('windows/msix/AppxManifest.xml', TAURI), 'utf8');
const config = JSON.parse(readFileSync(new URL('tauri.conf.json', TAURI), 'utf8'));

describe('the version of the MSIX package', () => {
  it('is the version of the app with a fourth number', () => {
    expect(msixVersion('1.0.0')).toBe('1.0.0.0');
    expect(msixVersion('12.34.65535')).toBe('12.34.65535.0');
  });

  it.each(['0.6.1', '1.0.0-rc.1', '1.0.0+build.1', '1.0', '1.0.0.0', '01.0.0', '1.0.65536', ''])('cannot be %j', (version) => {
    expect(() => msixVersion(version)).toThrow('The Microsoft Store takes only versions');
  });
});

describe('the manifest of the MSIX package', () => {
  it('has the version of the package in its identity', () => {
    const manifest = msixManifest(template, '1.2.3');
    expect(manifest).toMatch(/<Identity [^>]*Version="1\.2\.3\.0"/);
    expect(manifest).not.toContain('Version="0.0.0.0"');
    expect(() => msixManifest(manifest, '1.2.3')).toThrow('The template');
  });

  it('has the names of the app in tauri.conf.json', () => {
    expect(template).toContain(`<DisplayName>${config.productName}</DisplayName>`);
    expect(template).toContain(` DisplayName="${config.productName}"`);
    expect(template).toContain(`Description="${config.bundle.shortDescription}"`);
    expect(template).toContain(`<PublisherDisplayName>${config.bundle.publisher}</PublisherDisplayName>`);
    const executables = [...template.matchAll(/ (?:Executable|Alias)="([^"]*)"/g)].map((match) => match[1]);
    expect(executables).toEqual(Array(3).fill(`${config.mainBinaryName}.exe`));
  });

  it('has a file for each of its logos', () => {
    const files = readdirSync(new URL('windows/msix/Assets/', TAURI));
    const logos = [...template.matchAll(/Assets\\(\w+)\.png/g)].map((match) => match[1]);
    expect(logos).toHaveLength(3);
    for (const logo of logos) {
      expect(files).toContain(`${logo}.scale-100.png`);
    }
  });

  it('is known to have a placeholder identity until both values are those of Partner Center', () => {
    const { name, publisher } = PLACEHOLDER_IDENTITY;
    const identity = (n: string, p: string) => `<Identity Name="${n}" Publisher="${p}" />`;
    expect(hasPlaceholderIdentity(identity(name, publisher))).toBe(true);
    expect(hasPlaceholderIdentity(identity('12345playree.App', publisher))).toBe(true);
    expect(hasPlaceholderIdentity(identity('12345playree.App', 'CN=0000'))).toBe(false);
  });
});
