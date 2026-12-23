/**
 * Packs the built desktop app (`pnpm desktop:bundle` first, on Windows) in an MSIX package for the Microsoft Store, in
 * .work/msix. Tauri makes no MSIX. The package is not signed: the Store signs it, so it cannot be installed as it is.
 *
 *   pnpm desktop:msix                   # the version of tauri.conf.json, from 1.0.0
 *   pnpm desktop:msix --version 1.0.0   # another version, to try it: also with the placeholder identity of the manifest
 *
 * To try it, register the folder .work/msix/layout (docs/desktop.md).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { hasPlaceholderIdentity, msixManifest } from './msix-manifest.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TAURI = join(ROOT, 'desktop/src-tauri');
const SOURCE = join(TAURI, 'windows/msix');
const OUT = join(ROOT, '.work/msix');
const LAYOUT = join(OUT, 'layout');

/** The index of the logos in their sizes (`….scale-200.png`), in one resources.pri: the config of makepri splits it by scale. */
const PRI_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<resources targetOsVersion="10.0.0" majorVersion="1">
  <index root="\\" startIndexAt="\\">
    <default>
      <qualifier name="Language" value="en-US" />
      <qualifier name="Contrast" value="standard" />
      <qualifier name="Scale" value="200" />
      <qualifier name="HomeRegion" value="001" />
      <qualifier name="TargetSize" value="256" />
      <qualifier name="LayoutDirection" value="LTR" />
      <qualifier name="DXFeatureLevel" value="DX9" />
      <qualifier name="Configuration" value="" />
      <qualifier name="AlternateForm" value="" />
      <qualifier name="Platform" value="UAP" />
    </default>
    <indexer-config type="folder" foldernameAsQualifier="true" filenameAsQualifier="true" qualifierDelimiter="." />
  </index>
</resources>
`;

/** The folder of makeappx and makepri in the newest Windows SDK that has both. */
function sdkTools() {
  const bin = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits/10/bin');
  const versions = existsSync(bin) ? readdirSync(bin).filter((name) => /^\d+(\.\d+){3}$/.test(name)) : [];
  versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  const dir = versions.map((version) => join(bin, version, 'x64')).find((path) => ['makeappx.exe', 'makepri.exe'].every((tool) => existsSync(join(path, tool))));
  if (!dir) {
    throw new Error(`makeappx.exe and makepri.exe of the Windows SDK are not in ${bin}.`);
  }
  return dir;
}

function run(tool, args) {
  try {
    execFileSync(tool, args, { encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    throw new Error(`${tool} failed:\n${error.stdout ?? ''}${error.stderr ?? ''}`, { cause: error });
  }
}

if (process.platform !== 'win32') {
  throw new Error('The MSIX package is made on Windows.');
}
const { values } = parseArgs({ options: { version: { type: 'string' } } });
const config = JSON.parse(readFileSync(join(TAURI, 'tauri.conf.json'), 'utf8'));
const version = values.version ?? config.version;
const manifest = msixManifest(readFileSync(join(SOURCE, 'AppxManifest.xml'), 'utf8'), version);
if (hasPlaceholderIdentity(manifest)) {
  const message = 'desktop/src-tauri/windows/msix/AppxManifest.xml has a placeholder identity: set Name and Publisher to those of the app in Partner Center.';
  if (values.version === undefined) {
    throw new Error(message);
  }
  console.warn(`Warning: ${message}`);
}
const exe = `${config.mainBinaryName}.exe`;
const built = join(TAURI, 'target/release', exe);
if (!existsSync(built)) {
  throw new Error(`${built} does not exist: run pnpm desktop:bundle first.`);
}
const tools = sdkTools();

rmSync(OUT, { recursive: true, force: true });
mkdirSync(LAYOUT, { recursive: true });
const manifestFile = join(OUT, 'AppxManifest.xml');
writeFileSync(manifestFile, manifest);
const priConfig = join(OUT, 'priconfig.xml');
writeFileSync(priConfig, PRI_CONFIG);
// Only the logos are in the layout yet, so that no other file is indexed. (With startIndexAt="\Assets", the index would
// have their names without the folder, and the logos of the manifest would not be found.)
cpSync(join(SOURCE, 'Assets'), join(LAYOUT, 'Assets'), { recursive: true });
run(join(tools, 'makepri.exe'), ['new', '/pr', LAYOUT, '/cf', priConfig, '/mn', manifestFile, '/of', join(LAYOUT, 'resources.pri'), '/o']);

cpSync(manifestFile, join(LAYOUT, 'AppxManifest.xml'));
cpSync(built, join(LAYOUT, exe));
// The licenses, where the installers put them: next to the app.
for (const [source, target] of Object.entries(config.bundle.resources)) {
  cpSync(join(TAURI, source), join(LAYOUT, target));
}
const output = join(OUT, `${config.mainBinaryName}_${version}_x64.msix`);
run(join(tools, 'makeappx.exe'), ['pack', '/d', LAYOUT, '/p', output, '/o']);
console.log(`MSIX package made: ${output}`);
