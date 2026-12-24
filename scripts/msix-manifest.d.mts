/** The types of scripts/msix-manifest.mjs, for the tests. */

export const PLACEHOLDER_IDENTITY: { name: string; publisher: string };

export function msixVersion(version: string): string;
export function msixManifest(template: string, version: string): string;
export function hasPlaceholderIdentity(manifest: string): boolean;
