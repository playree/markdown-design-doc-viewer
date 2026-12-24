/** The manifest of the MSIX package of the desktop app (scripts/desktop-msix.mjs), without side effects for the tests. */

/** The identity in the manifest until the app is reserved in Partner Center: the Store takes no package with it. */
export const PLACEHOLDER_IDENTITY = { name: 'Placeholder.MarkdownDesignDocViewer', publisher: 'CN=Placeholder' };

/** The version in the template, replaced by that of the app. */
const TEMPLATE_VERSION = 'Version="0.0.0.0"';

/**
 * The version of the package for the version of the app: `1.2.3` → `1.2.3.0`. The Store keeps the fourth number for itself
 * and does not take 0 as the first one, and a package has no pre-releases.
 * The same condition decides in .github/workflows/desktop-build.yml whether to make the package.
 */
export function msixVersion(version) {
  const match = /^([1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match || match.slice(1).some((part) => Number(part) > 65535)) {
    throw new Error(`The Microsoft Store takes only versions X.Y.Z from 1.0.0 (each number up to 65535), not ${version}.`);
  }
  return `${version}.0`;
}

/** The manifest of the package, from the template (desktop/src-tauri/windows/msix/AppxManifest.xml). */
export function msixManifest(template, version) {
  if (template.split(TEMPLATE_VERSION).length !== 2) {
    throw new Error(`The template of the manifest must have ${TEMPLATE_VERSION} once.`);
  }
  return template.replace(TEMPLATE_VERSION, `Version="${msixVersion(version)}"`);
}

/** Whether the manifest does not have the identity of Partner Center yet, or only a part of it. */
export function hasPlaceholderIdentity(manifest) {
  return manifest.includes(`Name="${PLACEHOLDER_IDENTITY.name}"`) || manifest.includes(`Publisher="${PLACEHOLDER_IDENTITY.publisher}"`);
}
