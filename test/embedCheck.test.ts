import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import { checkDesignDoc } from '../embed/check';
import { createMarkdown, renderChecks } from '../src/markdown/render';
import { parseRulesConfig, RULES_CONFIG_FILE } from '../src/rules/config';
// @ts-expect-error A script without types.
import { buildOptions } from '../scripts/build-options.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const doc = (...lines: string[]): string => lines.join('\n');

describe('checkDesignDoc', () => {
  const source = doc(
    '```mermaid',
    'sequenceDiagram',
    '    %% @link-headings',
    '    A->>B: One',
    '    A->>B: Two',
    '```',
    '',
    '## One',
    '',
    '<!-- table: merge=a,b -->',
  );

  it('returns the warnings and the missing links, sorted by line', () => {
    expect(checkDesignDoc(source)).toEqual([
      { line: 4, severity: 'info', message: expect.stringContaining('"Two"') },
      { line: 9, severity: 'warning', message: 'The table options are not followed by a table.' },
    ]);
    expect(checkDesignDoc('# Title\n\nText')).toEqual([]);
  });

  it('translates the messages', () => {
    expect(checkDesignDoc(source, { lang: 'ja' }).at(-1)?.message).toBe('表のオプションの直後に表がありません。');
  });

  it('checks the rules of the config, given as an object or as text', () => {
    const config = { rules: { patterns: [{ id: 'tbd', pattern: 'TBD', message: 'No TBD.' }] } };
    const expected = [{ line: 2, severity: 'warning', message: expect.stringContaining('No TBD.'), rule: 'pattern:tbd' }];
    expect(checkDesignDoc('# Title\n\nTBD', { config })).toEqual(expected);
    expect(checkDesignDoc('# Title\n\nTBD', { config: JSON.stringify(config) })).toEqual(expected);
    expect(checkDesignDoc('# Title\n\nTBD')).toEqual([]);
  });

  it('reports an invalid config on the first line', () => {
    expect(checkDesignDoc('# Title', { config: '{' })).toEqual([{ line: 0, severity: 'warning', message: expect.any(String), rule: 'config' }]);
  });

  const md = createMarkdown();
  const examples = globSync('examples/**/*.md', { cwd: ROOT }).sort();

  it('finds the examples', () => {
    expect(examples).toContain(join('examples', 'link-checks.md'));
    expect(examples).toContain(join('examples', 'rules', 'basic-design.md'));
  });

  // What the viewer shows above the document, without the files of the wireframes and ledgers. With the rules of the
  // example of the team rules, which most of the documents break.
  it.each(examples)('returns the warnings the viewer shows for %s', (path) => {
    const markdown = readFileSync(join(ROOT, path), 'utf8');
    for (const config of [undefined, readFileSync(join(ROOT, 'examples/rules', RULES_CONFIG_FILE), 'utf8')]) {
      const env = { rules: config === undefined ? undefined : parseRulesConfig(config, RULES_CONFIG_FILE) };
      const shown = renderChecks(md.parse(markdown, env), env).warnings;
      const warnings = checkDesignDoc(markdown, { config })
        .filter((issue) => issue.severity === 'warning')
        .map(({ line, message, rule }) => ({ line, message: rule === undefined ? message : `${message} [${rule}]` }));
      expect(warnings).toEqual(shown);
    }
  });
});

describe('check.js', () => {
  it('imports nothing: neither mermaid nor the viewer', async () => {
    const options = (buildOptions({ production: true, embed: true }) as esbuild.BuildOptions[]).find((o) => 'check' in (o.entryPoints as object));
    const result = await esbuild.build({ ...options, absWorkingDir: ROOT, write: false, metafile: true, logLevel: 'silent' });
    const [output] = Object.values(result.metafile.outputs);
    expect(output.entryPoint).toBe('embed/check.ts');
    expect(output.imports).toEqual([]);
    expect(Object.keys(output.inputs).filter((input) => /^webview\/|^embed\/viewer\.ts$|\/node_modules\/mermaid\//.test(input))).toEqual([]);
  });
});
