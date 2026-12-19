/** The documents of examples/, with the files they use, for the tests that compare two ways of rendering the same document. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { MarkdownIt } from 'markdown-it';
import { traceSourcePaths } from '../src/markdown/traceability';
import { loadTraceSources, type TraceSourceFiles } from '../src/markdown/traceSources';
import { loadWireframes, wireframeSources, type WireframeFiles } from '../src/markdown/wireframe';
import { parseRulesConfig, type RulesConfig } from '../src/rules/config';

export interface ExampleDocument {
  name: string;
  source: string;
  wireframes: WireframeFiles;
  traceSources: TraceSourceFiles;
  /** The rules of the `.mdddrc.json` of its folder, if it has one. */
  rules?: RulesConfig;
}

const EXAMPLES = resolve(__dirname, '..', 'examples');

function read(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

/** The Markdown documents of examples/ (and of its folder rules/), with their wireframes and source ledgers read. */
export async function exampleDocuments(md: MarkdownIt): Promise<ExampleDocument[]> {
  const files = [
    ...readdirSync(EXAMPLES).filter((name) => name.endsWith('.md')),
    ...readdirSync(join(EXAMPLES, 'rules')).filter((name) => name.endsWith('.md')).map((name) => `rules/${name}`),
  ];
  return Promise.all(
    files.map(async (name) => {
      const path = join(EXAMPLES, name);
      const source = readFileSync(path, 'utf8');
      const tokens = md.parse(source, {});
      const from = (relative: string): string => resolve(dirname(path), relative);
      const wireframes = await loadWireframes(md, wireframeSources(tokens), async (src) => read(from(src)));
      const traceSources = await loadTraceSources(traceSourcePaths(tokens), async (src) => read(from(src)));
      const config = read(join(dirname(path), '.mdddrc.json'));
      const rules = config === undefined ? undefined : parseRulesConfig(config, '.mdddrc.json');
      return { name, source, wireframes, traceSources, rules };
    }),
  );
}
