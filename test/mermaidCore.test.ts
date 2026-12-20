import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const readJson = (path: string): { version: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } =>
  JSON.parse(readFileSync(path, 'utf8'));

describe('@mermaid-js/core', () => {
  // The titles and the aliases are read with Mermaid's own YAML reader (src/diagrams/diagramTitle.ts, sequence.ts): the
  // same version as Mermaid's, or the bundles take in a second copy that may read them differently.
  it('is the version Mermaid depends on (update it with mermaid)', () => {
    const mermaid = readJson(require.resolve('mermaid/package.json'));
    const ours = readJson('package.json').devDependencies?.['@mermaid-js/core'];
    expect(ours).toBe(mermaid.dependencies?.['@mermaid-js/core']);
    expect(readJson(require.resolve('@mermaid-js/core/package.json')).version).toBe(ours);
  });
});
