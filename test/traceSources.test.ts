import { describe, expect, it, vi } from 'vitest';
import { issuesOf } from '../src/authoring/issues';
import { renderDiff } from '../src/diff/diffRender';
import { createMarkdown, renderDocument } from '../src/markdown/render';
import { loadTraceSources, parseTraceSource } from '../src/markdown/traceSources';
import { attachTraceSources, traceSourcePaths } from '../src/markdown/traceability';

const md = createMarkdown();
const document = (paths: string, body = ''): string => `---\ntrace-sources: ${paths}\n---\n${body}`;

describe('source ledgers in the preview', () => {
  it('recognizes quoted relative paths and reports malformed or duplicate declarations', () => {
    expect(traceSourcePaths(md.parse(document('\n  - "../legacy/A, B.csv"\n  - sub/jobs.tsv # List of jobs'), {})))
      .toEqual(['../legacy/A, B.csv', 'sub/jobs.tsv']);
    for (const invalid of ['a.csv', '[/a.csv]', '[https://example.test/a.csv]', '[C:/a.csv]', '[a.txt]', '[a.csv]\ntrace-sources: [b.tsv]']) {
      const tokens = md.parse(document(invalid), {});
      expect(traceSourcePaths(tokens)).toEqual([]);
      expect(issuesOf(tokens).map(({ message }) => message)).toEqual([expect.stringContaining('trace-sources')]);
    }
  });

  it('parses UTF-8 TSV and single-line CSV, including quoted commas and doubled quotes', () => {
    expect(parseTraceSource('jobs.CSV', '\uFEFF"A,1","First, then ""second""",Last\r\n\r\nB,\r\n')).toMatchObject({
      processes: new Map([
        ['A,1', { id: 'A,1', description: ['First, then "second"', 'Last'], line: 0 }],
        ['B', { id: 'B', description: [], line: 2 }],
      ]),
    });
    expect(parseTraceSource('jobs.tsv', 'A\t工程\t確認')).toMatchObject({
      processes: new Map([['A', { id: 'A', description: ['工程', '確認'], line: 0 }]]),
    });
    expect(parseTraceSource('jobs.csv', 'A,ok\nB,"unclosed')).toEqual({ invalidLine: 1 });
    expect(parseTraceSource('jobs.tsv', 'A\n\tNo ID')).toEqual({ invalidLine: 1 });
    expect(parseTraceSource('jobs.csv', 'A\n"A"')).toEqual({ invalidLine: 1 });
  });

  it('adds only matching data to the heading tooltip, and warns about unknown IDs without checking coverage', async () => {
    const source = '\uFEFF' + document('[jobs.tsv, other.csv]', '## Apply\n<!-- trace: src=A,MISSING -->');
    const read = vi.fn(async (path: string) => path === 'jobs.tsv' ? 'A\t"<first>"\nNOT_IN_THIS_DOC\tUnused here' : 'A,Second ledger');
    const tokens = md.parse(source, {});
    const traceSources = await loadTraceSources(traceSourcePaths(tokens), read);
    expect(read.mock.calls).toEqual([['jobs.tsv'], ['other.csv']]);
    const html = renderDocument(md, source, { traceSources });
    expect(html).toContain('title="Source A (jobs.tsv): &quot;&lt;first&gt;&quot;\nSource A (other.csv): Second ledger"');
    expect(html).toContain('Source process &quot;MISSING&quot; was not found in the declared ledgers.');
    expect(html).not.toContain('NOT_IN_THIS_DOC');
    attachTraceSources(tokens, traceSources);
    expect(issuesOf(tokens)).toEqual([
      { line: 4, severity: 'warning', message: 'Source process "MISSING" was not found in the declared ledgers.' },
    ]);
    expect(renderDiff(md, source, source, { traceSources }).html).toContain('title="Source A (jobs.tsv)');
  });

  it('warns about unreadable and malformed ledgers while showing matches from readable ledgers', async () => {
    const source = document('[jobs.tsv, gone.csv, bad.csv]', '## Apply\n<!-- trace: src=A,UNKNOWN -->');
    const traceSources = await loadTraceSources(traceSourcePaths(md.parse(source, {})), async (path) => {
      if (path === 'gone.csv') {
        throw new Error('Cannot read ledger');
      }
      return path === 'jobs.tsv' ? 'A\tDescription' : 'A,"';
    });
    const html = renderDocument(md, source, { traceSources });
    expect(html).toContain('title="Source A (jobs.tsv): Description"');
    expect(html).toContain('Could not read source ledger &quot;gone.csv&quot;.');
    expect(html).toContain('Invalid source ledger &quot;bad.csv&quot; at line 1.');
    expect(html).not.toContain('was not found in the declared ledgers');
  });
});
