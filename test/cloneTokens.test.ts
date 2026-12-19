import { describe, expect, it } from 'vitest';
import { checkDocument, issuesOf } from '../src/authoring/issues';
import { cloneParsed, cloneTokens, createMarkdown, renderDocument, renderTokenContent, type RenderEnv } from '../src/markdown/render';
import { formatMessage, type Translate } from '../src/shared/l10n';
import { attachTraceSources } from '../src/markdown/traceability';
import { attachWireframes } from '../src/markdown/wireframe';
import { exampleDocuments, type ExampleDocument } from './exampleDocuments';

const md = createMarkdown();
const t: Translate = (message, ...args) => `[${formatMessage(message, ...args)}]`;

/** Footnotes, reference definitions, raw HTML and a table option, which the parse leaves in its env or the render changes. */
const OTHERS: ExampleDocument[] = [
  {
    name: 'footnotes',
    source: [
      '# Title[^t]', '', 'Text[^1] and ^[an inline note], a [reference][ref] and <span>raw</span>.', '', '[ref]: https://example.com',
      '', '<!-- table: tree=1 -->', '| Level | Name |', '| --- | --- |', '| 1 | A[^1] |', '| 2 | B |', '', '[^1]: The note.', '[^t]: Of the title.',
    ].join('\n'),
    wireframes: {},
    traceSources: new Map(),
  },
];

/** The document parsed as `DocumentAnalyzer` does: with `t`, and its files attached after. */
function analyze({ source, wireframes, traceSources }: ExampleDocument): { tokens: ReturnType<typeof md.parse>; env: RenderEnv } {
  const env: RenderEnv = { t };
  const tokens = md.parse(source, env);
  attachWireframes(md, tokens, wireframes);
  attachTraceSources(tokens, traceSources, t);
  return { tokens, env };
}

describe('cloneTokens', () => {
  it('renders a copy of the tokens of an analysis as the document parsed again, as many times, without changing them', async () => {
    for (const doc of [...(await exampleDocuments(md)), ...OTHERS]) {
      const { name, source, wireframes, traceSources, rules } = doc;
      const options: RenderEnv = { t, rules, frontMatter: true, headingNumbers: true, messageWrapWidth: 30, resolveResource: (src) => `res:${src}` };
      const expected = renderDocument(md, source, { ...options, wireframes, traceSources });
      const analysis = analyze(doc);
      const checks = checkDocument(analysis.tokens, t, rules);
      const issues = JSON.stringify(checks.issues);
      expect(issues, name).toBe(JSON.stringify(issuesOf(md.parse(source, { t, wireframes, traceSources }), t, rules)));
      for (let i = 0; i < 2; i++) {
        const parsed = cloneParsed(analysis);
        expect(renderTokenContent(md, parsed.tokens, { ...parsed.env, ...options, wireframes, traceSources }, checks).html, name).toBe(expected);
      }
      // Without the checks, found from the copy.
      const parsed = cloneParsed(analysis);
      expect(renderTokenContent(md, parsed.tokens, { ...parsed.env, ...options }).html, name).toBe(expected);
      // The tokens of the analysis are as they were.
      expect(JSON.stringify(checkDocument(analysis.tokens, t, rules).issues), name).toBe(issues);
      expect(JSON.stringify(analysis.tokens), name).toBe(JSON.stringify(analyze(doc).tokens));
    }
  });

  it('copies the attributes, the children and the meta, keeping the class of the tokens', () => {
    const tokens = md.parse('# A\n\nText *b*', {});
    const [copy] = [cloneTokens(tokens)];
    expect(copy[0]).toBeInstanceOf(tokens[0].constructor);
    copy[0].attrSet('id', 'other');
    copy[4].children![0].content = 'changed';
    expect(tokens[0].attrGet('id')).not.toBe('other');
    expect(tokens[4].children![0].content).toBe('Text ');
    expect(copy[0].meta).not.toBe(tokens[0].meta);
    expect(copy[0].meta).toEqual(tokens[0].meta);
  });
});
